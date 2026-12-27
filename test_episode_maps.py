from types import SimpleNamespace
from unittest.mock import Mock
import json
import re

from fastapi.testclient import TestClient
import pytest

import anime_rss as core
import episode_maps as maps
import webui

LINK = "https://mikanani.me/Home/Bangumi/999999"
HEADERS = {"Origin": "http://127.0.0.1", "X-Episode-Map": "1"}


def fake(url, **kwargs):
    if "/RSS/" in url:
        return ("<rss><channel>" + "".join(
            f"<item><title>[Group] 海边列车 - {n:02d} (ABEMA 1920x1080 AVC AAC MKV)</title>"
            f"<link>https://mikanani.me/Home/Episode/{n:040x}</link></item>"
            for n in range(1, 13)) + "</channel></rss>").encode()
    bid = int(re.search(r"(?:subjects/|subject_id=)(\d+)", url)[1])
    if url.endswith("/subjects"):
        obj = [{"type": 2, "name": f"列車 第{n}幕", "relation": rel, "id": n}
               for n, rel in [(bid-1, "前传"), (bid+1, "续集")] if n in range(1, 5)]
        obj.append({"type": 2, "relation": "续集", "name": "外传", "id": 53})
    elif "episodes?" in url:
        obj = {"data": [{"ep": n, "sort": 3*(bid-1)+n, "id": bid*100+n} for n in (1, 2, 3)]}
    else:
        obj = {"type": 2, "name": f"列車 第{bid}幕", "name_cn": f"海边列车 第{bid}幕"}
    return json.dumps(obj).encode()


def stub(monkeypatch):
    states = {i: 0 for i in range(1, 5)}
    add = Mock()
    for name, value in dict(
        http_get=fake, bgm_token=lambda _: "fake", SOURCE_BLACKLIST=["ABEMA"],
        existing_rules=lambda: {}, qb_get_json=lambda _: [], qb_add_magnet=add,
        mikan_search_candidates=lambda _: [999999],
        mikan_bangumi_info=lambda mid: dict(bgm_id=1, subgroups=[77], title="海边列车"),
        bgm_set_collection_type=Mock(side_effect=lambda t, b, v: states.update({b:v}))
    ).items():
        monkeypatch.setattr(core, name, value)
    monkeypatch.setattr(maps, "status", lambda c, bid, token: states.get(bid))
    return states, add


def names(mid):
    return [dict(id=77, name="潮汐字幕组")]


@pytest.fixture
def scene(monkeypatch):
    states, add = stub(monkeypatch)
    item = maps.discover(core, LINK, names)
    return item, states, add


def test_walk(scene):
    item, _, _ = scene
    assert maps.ids([item]) == ({1,2,3,4},{999999})
    assert maps.routes(item)[999999,11] == (4,2,402)
    assert item["sources"][0]["numbers"] == list(range(1,13))
    assert item["sources"][0]["blocked"] == ["ABEMA"]
    assert not maps.DB.exists()
    assert maps.discover(core, "https://bgm.tv/subject/3", names)["rows"] == item["rows"]


@pytest.mark.parametrize("mask", range(16))
def test_exact_scope_and_idempotence(scene,mask):
    item, states, add = scene
    for n in states:
        states[n] = 3 if mask & (1 << (n-1)) else 4
    saved = maps.save(core,item)
    maps.sync(core,"token")
    assert not add.called
    saved["sources"][0]["allow"] = ["ABEMA"]
    maps.save(core,saved)
    maps.sync(core,"token")
    maps.sync(core,"token")
    expected = [n for n in range(1,13) if states[1+(n-1)//3]==3]
    assert [int(call.args[0].split(":")[-1],16) for call in add.call_args_list] == expected
    assert len({call.args[1] for call in add.call_args_list}) <= 1


def test_late_watch_status_and_resolution(scene):
    item, states, add = scene
    item["sources"][0]["allow"] = ["ABEMA"]
    m = maps.save(core,item)
    maps.change(core,m["id"],4,0,3)
    maps.change(core,m["id"],4,0,3)
    assert core.bgm_set_collection_type.call_count == 1
    maps.sync(core,"fake")
    assert add.call_count == 3
    states[1] = 3
    states[4] = 2
    maps.sync(core,"fake")
    assert add.call_count == 6
    t = {"hash": f"{11:040x}", "name":"episode unknown", "save_path":add.call_args.args[1], "progress":1}
    assert core.resolve_torrent_target(t, {},{},{},{}) == (4,402,"ok")
    assert core._jf_resolve_torrent(dict(t,name="海边列车 - 11.mkv"),"ep.mkv",{}, {},{},{},{})[:3] == (11,4,402)
    assert maps.progress(core,[t],maps.load()) == {4:{2:dict(progress=1,seeding=False)}}
    with pytest.raises(maps.Invalid,match='stale'):
        maps.change(core,m["id"],4,3,4)
    assert core.bgm_set_collection_type.call_count == 1
    states[1] = None
    maps.sync(core,'fake')
    assert maps.load()[0]["error"] == "offline"
    assert add.call_count == 6


def test_reverse_and_overlap(scene):
    item, _, _ = scene
    item["subjects"] = item["subjects"][:1]
    item["sources"].append(dict(item["sources"][0],mid=555))
    item["rows"] = [[999999,1,1,1,2],[555,1,1,3,1]]
    assert maps.routes(item)[555,1] == (1,3,103)
    for row in ([555,1,1,2,1],[555,1,1,4,1],[999999,1,1,3,1],[555,0,1,3,1]):
        item["rows"][-1] = row
        with pytest.raises(maps.Invalid):
            maps.routes(item)


def test_rule_protection_and_pause(scene,monkeypatch):
    item, states, add = scene
    states[4] = 3
    rule = core.make_rule_def("train","2026.10",core.feed_url(999999,77),"")
    monkeypatch.setattr(core,"existing_rules",lambda: {"train":rule})
    post = Mock()
    monkeypatch.setattr(core,"qb_post",post)
    with pytest.raises(maps.Invalid,match='conflict'):
        maps.save(core,item)
    assert not post.called
    item.update(rules=["train"], enabled=False)
    saved = maps.save(core,item,True)
    assert post.call_args.args == ("/api/v2/rss/removeRule", {"ruleName":"train"})
    maps.sync(core,"fake")
    assert not add.called
    ctx = SimpleNamespace(collection=lambda t:[{"bgm_id":4}],span={},rules=lambda:{})
    assert core.build_plan("test","2026.10",ctx=ctx) == []
    assert maps.target(core,dict(save_path=rule["savePath"],name="train - 11.mkv")) == ()
    with pytest.raises(maps.Invalid,match='overlap'):
        maps.save(core,dict(item,id='new'))
    with pytest.raises(maps.Invalid,match='stale'):
        maps.save(core,item)


def test_boundaries(scene,monkeypatch):
    client=TestClient(webui.app,base_url="http://127.0.0.1")
    assert client.post("/api/maps/preview",json={"links":LINK}).status_code == 403
    assert client.post("/api/maps/preview",json={"links":"http://localhost/"},headers=HEADERS).status_code == 409
    assert client.get("/api/maps").json()==[]
    assert client.post("/api/maps/save",headers=HEADERS,json=dict(key="invented",rev=0,rows=[[1,1,1,1,1]],enabled=True,allow={})).status_code==409
    assert client.post("/api/maps/watch",headers=HEADERS,json=dict(key="missing",bid=777,expected=0,desired=3)).status_code==409
    assert not core.bgm_set_collection_type.called
