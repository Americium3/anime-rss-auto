from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock
import os
import sys

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import anime_rss as rss
import subtitle_text as text
import subtitles as s


@pytest.fixture
def env(tmp_path,monkeypatch):
    monkeypatch.setattr(s,"DB",tmp_path/"jobs.sqlite3")
    monkeypatch.setattr(s,"DIR",tmp_path/"models")
    monkeypatch.setattr(s,"taken",lambda needs=None:None)
    monkeypatch.setattr(text,"loaded",lambda model:True)
    monkeypatch.setattr(text,"unload",Mock())
    monkeypatch.setattr(s.llm_judge,"running_game",lambda:None)
    core=SimpleNamespace(BANGUMI_LIBRARY=tmp_path/"library", JELLYFIN_MIRROR=tmp_path/"mirror",
                         CONFIG={}, MIRROR_VIDEO_EXT=(".mkv",".mp4"),
                         _mirror_show_subs=rss._mirror_show_subs, _jellyfin_refresh=Mock())
    def episode(i,show="A"):
        file=core.BANGUMI_LIBRARY/"2026.10"/show/f"Episode {i} (ABEMA).mkv"
        file.parent.mkdir(exist_ok=True,parents=True)
        file.write_bytes(b"video")
        return file
    core.episode=episode
    monkeypatch.setattr(s,"probe",lambda file:dict(streams=[
        dict(index=0,codec_type="audio",tags=dict(language="eng")),
        dict(index=1,codec_type="audio",tags=dict(language="jpn"))],format=dict(duration="8")))
    monkeypatch.setattr(s,"transcribe",lambda *args:[[0,2100,"東京",""],[2000,8500,"駅","液"]])
    monkeypatch.setattr(s,"model_name",lambda config:"local")
    monkeypatch.setattr(s,"translate",lambda batch,lang,model,*context:["Tokyo","Station"])
    return core


def rows(env):
    return sorted(s.Queue(env).status()["jobs"],key=lambda r:r["id"])


def test_scan_completed_only(env):
    file=env.episode(1)
    incomplete=env.episode(2)
    outside=file.parent.parent.parent.parent/"other.mkv"
    outside.write_bytes(b"other")
    torrents=[dict(hash="f"*40,save_path=str(file.parent),progress=1,completion_on=2100000000),
              dict(hash="a"*40,save_path=str(file.parent),progress=.9,completion_on=2100000001)]
    env.qb_get_json=Mock(side_effect=[torrents,[
        dict(name=file.name,progress=1,size=5),dict(name=incomplete.name,progress=.2,size=5),
        dict(name=str(outside),progress=1,size=5)],torrents])
    s.scan(env)
    s.scan(env)
    assert env.qb_get_json.call_count==3
    assert [r["file"] for r in rows(env)]==[file.name]
    file.with_suffix(".zh.ass").write_bytes(b"external")
    env.qb_get_json=Mock(return_value=[])
    s.scan(env)
    assert not rows(env)


def test_track_and_sidecar(env,monkeypatch):
    file=env.episode(1)
    assert s.inspect(file)==(1,"ja",8000)
    monkeypatch.setattr(s,"probe",lambda file:dict(streams=[dict(codec_type="subtitle")]))
    s.discover(env,file)
    assert not rows(env)
    other=env.episode(2)
    other.with_suffix(".en.srt").write_bytes(b"existing")
    monkeypatch.setattr(s,"probe",Mock(side_effect=AssertionError()))
    assert s.inspect(other) is None


def test_all_only_this_show_and_missing(env):
    for file in [env.episode(1),env.episode(2),env.episode(3),env.episode(4,"B")]:
        s.discover(env,file)
    s.change(2,"skip",None)
    assert s.change(1,"all","zh-Hans")=={"count":2}
    assert [r["state"] for r in rows(env)]==["queued","skipped","queued","missing"]
    with pytest.raises(HTTPException):
        s.change(1,"generate","en")
    s.change(1,"cancel",None)
    s.change(2,"restore",None)
    assert [r["state"] for r in rows(env)]==["missing","missing","queued","missing"]


@pytest.mark.parametrize("lang",["en","zh-Hans"])
def test_write_and_mirror(env,lang):
    file=env.episode(1)
    mirror=env.JELLYFIN_MIRROR/"2026.10"/"A"/rss._mirror_season(())
    mirror.mkdir(parents=True)
    os.link(file,mirror/file.name)
    s.discover(env,file)
    s.change(1,"generate",lang)
    assert s.work_once(env) and s.work_once(env) and not s.work_once(env)
    assert rows(env)[0]["state"]=="done"
    sub=file.with_suffix(f".{lang}.srt")
    assert sub.samefile(next(mirror.glob("*.srt")))
    text=sub.read_text(encoding="utf-8-sig")
    assert "00:00:00,000 --> 00:00:02,000\nTokyo" in text
    assert "00:00:02,000 --> 00:00:08,000\nStation" in text
    assert file.read_bytes()==b"video"
    env._jellyfin_refresh.assert_called_once()


def finished(env, i=1, lang="zh-Hans"):
    file = env.episode(i)
    s.discover(env, file)
    s.change(i, "generate", lang)
    assert s.work_once(env) and s.work_once(env)
    return file, file.with_suffix(f".{lang}.srt")


def test_redo_writes_into_the_same_file_and_keeps_a_copy(env, monkeypatch):
    file, sub = finished(env)
    link = sub.with_name("in the mirror.srt")
    os.link(sub, link)
    old = sub.read_bytes()
    monkeypatch.setattr(s, "translate", lambda *args: ["Edo", "Station"])
    assert s.change(1, "again", None) == {"count": 1}
    assert rows(env)[0]["redo"] and sub.read_bytes() == old
    s.work_once(env)
    assert sub.read_bytes() == old
    s.work_once(env)
    assert "Edo" in sub.read_text("utf-8-sig") and sub.samefile(link)
    row = rows(env)[0]
    assert (row["state"], row["redo"], row["lang"], row["progress"]) == ("done", False, "zh-Hans", 100)
    copies = list((s.DIR/"backup"/"2026.10"/"A").iterdir())
    assert [c.read_bytes() for c in copies] == [old]
    assert {p.name for p in file.parent.iterdir()} == {file.name, sub.name, link.name}
    trace = (s.DIR/"kept"/"2026.10"/"A"/(sub.stem+".json")).read_text("utf-8")
    assert "東京" in trace and "液" in trace


def test_redo_that_fails_or_is_cancelled_leaves_the_old_one(env, monkeypatch):
    _, sub = finished(env)
    old = sub.read_bytes()
    s.change(1, "again", None)
    s.change(1, "cancel", None)
    assert rows(env)[0]["state"] == "done" and not s.work_once(env)
    s.change(1, "again_all", None)
    monkeypatch.setattr(s, "transcribe", Mock(side_effect=s.Failure("speech")))
    s.work_once(env)
    row = rows(env)[0]
    assert (row["state"], row["error"], row["redo"], row["lang"]) == ("done", "speech", False, "zh-Hans")
    assert sub.read_bytes() == old and not (s.DIR/"backup").exists()


def test_redo_is_not_for_an_edited_subtitle(env):
    _, sub = finished(env)
    sub.write_text("my own wording", "utf-8")
    s.change(1, "again", None)
    s.work_once(env), s.work_once(env)
    assert rows(env)[0]["error"] == "edited" and sub.read_text("utf-8") == "my own wording"
    s.discover(env, env.episode(2))
    with pytest.raises(HTTPException):
        s.change(2, "again", None)


def test_the_card_is_free_again_after_an_episode(env):
    finished(env)
    text.unload.assert_called_once_with("local")


def test_the_card_goes_to_whoever_else_needs_it(env, monkeypatch):
    s.discover(env, env.episode(1))
    s.change(1, "generate", "en")
    s.work_once(env)
    monkeypatch.setattr(text, "BATCH", 1)
    monkeypatch.setattr(s, "translate", lambda batch, *rest: ["line"])
    monkeypatch.setattr(s, "taken", Mock(side_effect=[None, "render"]))
    with pytest.raises(s.Waiting, match="render"):
        s.work_once(env)
    text.unload.assert_called_once_with("local")
    with s.database() as db:
        row = db.execute("SELECT state,lines FROM jobs").fetchone()
    assert row["state"] == "ready" and s.json.loads(row["lines"]) == ["line"]
    monkeypatch.setattr(s, "taken", lambda needs=None: None)
    s.work_once(env)
    assert rows(env)[0]["state"] == "done"


@pytest.fixture
def clock(monkeypatch):
    now = SimpleNamespace(at=1000.)
    monkeypatch.setattr(s, "_quiet", {})
    monkeypatch.setattr(s.time, "time", lambda: now.at)
    monkeypatch.setattr(s.time, "sleep", lambda seconds: None)
    monkeypatch.setattr(s.llm_judge, "running_game", lambda: None)
    return now


@pytest.mark.parametrize("now,needs,why", [
    ((20, 5, {}), 9, None),
    ((20, 60, {}), 9, "busy"),
    ((20, 60, {}), None, None),      # the load is our own model
    ((20, 5, {77: 1.}), None, "render"),
    ((8, 5, {}), 9, "memory"),
    ((.5, 90, {}), None, "memory"),
    ("psutil", 9, "psutil"),
    ("reading", None, "reading"),
])
def test_taken(monkeypatch, clock, now, needs, why):
    monkeypatch.setattr(s, "card", lambda: now)
    assert s.taken(needs) == why
    monkeypatch.setattr(s.llm_judge, "running_game", lambda: "game.exe")
    assert s.taken(needs) == (now if isinstance(now, str) else "game")


def test_an_open_program_that_does_nothing_stops_counting(monkeypatch, clock):
    used, load = [50.], [5]
    monkeypatch.setattr(s, "card", lambda: (20, load[0], {77: used[0]}))
    def after(seconds, needs=9, cpu=0., gpu=5):
        clock.at += seconds
        used[0] += cpu
        load[0] = gpu
        return s.taken(needs)
    assert after(0) == after(300) == after(299) == "render"
    assert after(2) is None
    assert after(30, needs=None, gpu=95) is None                 # that is our model
    assert after(20, needs=None, cpu=15., gpu=95) == "render"    # back at work beside it
    assert after(590) == "render" and after(20) is None
    assert after(20, gpu=40) == "render" and after(601) is None
    monkeypatch.setattr(s, "card", lambda: (20, 5, {}))
    assert s.taken(9) is None and not s._quiet
    monkeypatch.setattr(s, "card", lambda: (20, 5, {78: 0.}))    # a new one, perhaps a render warming up
    assert s.taken(9) == "render"


def test_programs_that_count_as_a_render(monkeypatch):
    psutil = pytest.importorskip("psutil")
    listed = "1, C:\\Windows\\explorer.exe\n2, X:\\AI\\python.exe\n3, C:\\Blender\\blender.exe\n4, [N/A]\n"
    answer = lambda args, **kw: SimpleNamespace(stdout=(listed if "compute" in args[1] else "20480, 7\n").encode())
    monkeypatch.setattr(s.subprocess, "run", answer)
    process = lambda pid=0: SimpleNamespace(pid=pid, children=lambda recursive: [], cpu_times=lambda: (pid, 1., 9., 9.))
    monkeypatch.setattr(psutil, "Process", process)
    assert s.card() == (20, 7, {2: 3., 3: 4.})
    monkeypatch.setattr(s.subprocess, "run", Mock(side_effect=OSError))
    assert s.card() == "reading"


def test_without_psutil_it_says_so(monkeypatch):
    monkeypatch.setitem(sys.modules, "psutil", None)
    assert s.card() == "psutil"


def test_one_free_look_is_not_enough(env, monkeypatch):
    queue = s.Queue(env)
    assert queue.held(1000) == "look" and queue.held(1020) == "look" and queue.held(1045) is False
    monkeypatch.setattr(s, "taken", lambda needs=None: "render")
    queue.paused = queue.held(1060)
    monkeypatch.setattr(s, "taken", lambda needs=None: None)
    assert queue.paused == "render" and queue.held(1070) == "render" and queue.held(1120) is False


def test_late_sidecar_and_cancellation(env,monkeypatch):
    file=env.episode(1)
    s.discover(env,file)
    s.change(1,"generate","en")
    s.work_once(env)
    sub=file.with_suffix(".en.srt")
    sub.write_text("existing")
    s.work_once(env)
    assert sub.read_text()=="existing" and not rows(env)
    other=env.episode(2)
    s.discover(env,other)
    s.change(2,"generate","zh-Hans")
    s.work_once(env)
    def cancel(*args):
        s.change(2,"cancel",None)
        return ["a","b"]
    monkeypatch.setattr(s,"translate",cancel)
    s.work_once(env)
    assert not s.sidecar(other) and rows(env)[0]["state"]=="missing"


def test_model_local_only(monkeypatch):
    monkeypatch.setattr(text,"local",lambda *args:dict(models=[dict(name="fake",remote_host="example.org")]))
    for name in ["fake","fake:cloud","missing"]:
        with pytest.raises(s.Failure):
            s.model_name(dict(subtitle_model=name))


def test_http(env):
    app=FastAPI()
    s.install(app,env)
    api=TestClient(app)
    s.discover(env,env.episode(1))
    url="/api/subtitles/1"
    action=dict(action="generate",lang="en")
    assert api.post(url,json=action).status_code==403
    api.headers.update({"X-Subtitles":"1"})
    assert api.post(url,json=action,headers={"Origin":"https://other.test"}).status_code==403
    assert api.post(url,json=dict(action="generate",lang="ja")).status_code==400
    assert api.post(url,json=action).status_code==200
    out=api.get("/api/subtitles").json()["jobs"][0]
    assert out["lang"]=="en" and out["state"]=="queued" and "path" not in out



def test_library_junction(env,monkeypatch):
    file=env.episode(1)
    root=env.BANGUMI_LIBRARY
    alias=root.parent/"junction"
    env.BANGUMI_LIBRARY=alias
    resolve=Path.resolve
    def resolved(self,*args,**kwargs):
        if self.is_relative_to(alias):
            return root / self.relative_to(alias)
        return resolve(self,*args,**kwargs)
    monkeypatch.setattr(Path,"resolve",resolved)
    env.qb_get_json=Mock(side_effect=[[
        dict(hash="f"*40,save_path=str(alias/file.parent.relative_to(root)),
             progress=1,completion_on=2100000000)], [dict(name=file.name,progress=1,size=5)]])
    s.scan(env)
    assert rows(env)[0]["state"]=="missing"


@pytest.mark.parametrize("name,allowed", [
    ("[ANi] episode [Baha][CHT].mp4",False),
    ("[Group] Show - 01 (ABEMA 1920x1080 AVC).mkv",True),
    ("pack[abematv]/episode.mkv",True),
    ("notABEMA.mkv",False),
    ("show [ABEMA][简日内嵌].mkv",False),
    ("show [ABEMA][CHT].mp4",False),
    ("show.ABEMA.hardsub.mkv",False),
    ("show.ABEMA.1080p.CHS.mkv",False),
    ("show.ABEMA.1080p.mkv",True),
])
def test_automatic_releases(name,allowed):
    assert s.automatic(Path("2027.01/ABEMA") / name) == allowed


def test_manual_choice_and_mixed_folder(env, monkeypatch):
    auto = env.episode(1)
    other = env.episode(2).rename(auto.parent/"[ANi] episode [Baha][CHT].mp4")
    external = env.episode(3)
    external.with_suffix(".srt").write_bytes(b"existing")
    pack = dict(hash="b"*40, save_path=str(auto.parent), progress=1, completion_on=2100000000)
    env.qb_get_json = lambda path: ([pack] if "torrents/info" in path else
        [dict(name=f.name, size=5, progress=1) for f in (auto,other,external)])
    probe = Mock(wraps=s.probe)
    monkeypatch.setattr(s,"probe",probe)
    s.scan(env)
    probe.assert_called_once_with(auto)
    app=FastAPI()
    s.install(app,env)
    api=TestClient(app)
    assert api.get("/api/subtitles/shows").json()==["2026.10/A"]
    query=dict(selected="2026.10/A")
    assert api.post("/api/subtitles/check",json=query).status_code==403
    api.headers.update({"X-Subtitles":"1"})
    assert api.post("/api/subtitles/check",json=dict(selected="../../")).json()=={"ids":[]}
    api.post("/api/subtitles/check",json=query).raise_for_status()
    jobs=api.get("/api/subtitles",params=query).json()["jobs"]
    assert {j["file"] for j in jobs}=={auto.name,other.name}
    assert [j["file"] for j in rows(env)]==[auto.name]
    assert s.change(1,"all","en")=={"count":1}
    manual=next(j for j in jobs if j["file"]==other.name)
    url="/api/subtitles/"+str(manual["id"])
    assert api.post(url,json=dict(action="generate",lang="en")).status_code==409
    assert api.post(url,json=dict(action="generate",lang="en",**query)).json()=={"count":1}
    assert all(r["state"]=="queued" for r in rows(env))


def test_hide_previous_non_abema_and_probe_failures(env,monkeypatch):
    file=env.episode(1)
    file=file.rename(file.parent/"[ANi] [Baha] [CHT].mp4")
    s.discover(env,file)
    with s.database() as db:
        db.execute("INSERT INTO seen VALUES ('since',0)")
    assert not rows(env)
    monkeypatch.setattr(s,"probe",Mock(side_effect=OSError()))
    s.discover(env,env.episode(2))
    assert not rows(env)
    assert len(s.Queue(env).status("2026.10/A")["jobs"])==2


def test_desk_folder_of_a_show():
    import episode_maps
    import webui
    assert webui.library_folder("X:\\Lib\\2026.10\\Some Show") == "2026.10/Some Show"
    assert webui.library_folder("X:/Lib/2026.10/Some Show/Season 01") == "2026.10/Some Show"
    assert webui.library_folder("X:/Lib/Films/Some Show") is None and webui.library_folder(None) is None
    # two acts that share one release are both found in its folder
    item = dict(sources=[dict(mid=7, path="X:/Lib/2027.01/Acts")],
                rows=[[7, 1, 11, 1, 3], [7, 4, 12, 1, 3]])
    assert episode_maps.folders([item]) == {11: "X:/Lib/2027.01/Acts", 12: "X:/Lib/2027.01/Acts"}


def test_acts_in_one_folder_count_their_own_episodes(env, monkeypatch):
    env.parse_episode = rss.parse_episode
    files = [env.episode(f"- {n:02}", "Acts") for n in (1, 2, 3, 4)]
    episodes = lambda *ids: [[n, "", i] for n, i in enumerate(ids, 1)]
    item = dict(enabled=True, sources=[dict(mid=7, path=str(files[0].parent), seen={})],
                subjects=[dict(bid=11, episodes=episodes(1, 2)), dict(bid=12, episodes=episodes(3, 4))],
                rows=[[7, 1, 11, 1, 2], [7, 3, 12, 1, 2]])
    monkeypatch.setattr(s.episode_maps, "load", lambda: [item])
    for file in [*files, env.episode(1)]:
        s.discover(env, file)
    # a library behind a link: the map keeps the path in config, the queue the real one
    with s.database() as db:
        db.execute("UPDATE jobs SET folder=replace(folder, ?, ?)", (str(env.BANGUMI_LIBRARY.resolve()), str(Path("/disk"))))
    assert [r["bgm_id"] for r in rows(env)] == [11, 11, 12, 12, None]


def test_subtitles_stay_in_sight():
    """The only entry used to hide itself once every episode had subtitles."""
    static = Path(s.__file__).parent / "static"
    page = (static / "index.html").read_text(encoding="utf-8")
    assert "subtitleKey(show)" in page and 'name === "subs"' in page
    assert "pole.subs = hang(" in (static / "station" / "signs.js").read_text(encoding="utf-8")
