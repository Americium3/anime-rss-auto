"""Tests: the word list of a show is stored, checked and counted. Every name in here is made up."""
import json
import os
from types import SimpleNamespace
from unittest.mock import Mock

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
import pytest

import subtitle_names
import subtitle_words as w

SHOW = "2027.01/A Show [1]"
SENT = {"X-Subtitles": "1"}


def line(said, heard="", **more):
    return dict(start=0, end=900, said=said, heard=heard, shown="…") | more


def name(ja, zh, *short, **more):
    return dict(ja=ja, read=[], short=list(short), zh=zh, en="", zh_short={}, kind="person", lead=False, own=True, user=False,
                sound={}) | more


@pytest.fixture
def desk(tmp_path, monkeypatch):
    """The endpoints over a made-up show of four episodes."""
    monkeypatch.setattr(w, "DIR", tmp_path/"data")
    monkeypatch.setattr(w, "_last", (None,[],[],{}))
    monkeypatch.setattr(w, "_cast", Mock(wraps=w._cast))
    (tmp_path/"library"/SHOW).mkdir(parents=True)
    for i in range(1,5):
        (tmp_path/"library"/SHOW/f"0{i}.mkv").touch()
    def guard(request):
        if request.headers.get("x-subtitles")!="1":
            raise HTTPException(403)
    app = FastAPI()
    w.install(app, SimpleNamespace(BANGUMI_LIBRARY=tmp_path/"library"), guard)
    return TestClient(app, raise_server_exceptions=False)


def put(where, data):
    file = w.DIR/where
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(data, ensure_ascii=False), "utf-8")
    return file


def save(desk, **pair):
    return desk.post("/api/subtitles/words", headers=SENT, json=dict(show=SHOW) | pair)


def ask(desk, show=SHOW):
    return desk.get("/api/subtitles/words", params=dict(show=show))


def names(desk):
    return {n["ja"]:n["lines"] for n in ask(desk).json()["names"]}


def test_nothing_yet(desk):
    assert w.entries(SHOW)==[] and ask(desk).json()==dict(words=[],names=[])
    assert not w.DIR.exists()       # looking leaves nothing behind


def test_add_change_rename_remove(desk):
    assert save(desk, ja=" 見本 花子 ", zh="样本花子", read="みほん ハナコ").json()["words"]==[
        dict(ja="見本 花子",zh="样本花子",read="みほん ハナコ",lines=0)]
    save(desk, ja="空欄", zh="空栏")
    save(desk, ja="見本 花子", zh="样本 花子")
    assert w.entries(SHOW)==[dict(ja="見本 花子",zh="样本 花子",read=""),dict(ja="空欄",zh="空栏",read="")]
    save(desk, ja="見本 花", zh="样本 花", was="見本 花子")
    assert [e["ja"] for e in w.entries(SHOW)]==["見本 花","空欄"]
    save(desk, ja="空欄", zh="空栏", was="見本 花")       # renamed to one that is there already
    assert [e["ja"] for e in w.entries(SHOW)]==["空欄"]
    save(desk, ja="空 欄", zh="空栏")       # a space makes no other name of it
    assert w.entries(SHOW)==[dict(ja="空 欄",zh="空栏",read="")]
    assert save(desk, ja="空欄", zh=" ").json()["words"]==[] and w.entries(SHOW)==[]
    assert save(desk, ja="空欄", zh="").status_code==200
    assert json.loads((w.DIR/"words"/(SHOW+".json")).read_text("utf-8"))==[]
    assert [p.name for p in (w.DIR/"words"/"2027.01").iterdir()]==["A Show [1].json"]


@pytest.mark.parametrize("pair", [
    dict(ja=""), dict(ja=" "), dict(zh="x"), dict(ja=None, zh="x"), dict(ja="空", zh=3), dict(ja="空", zh="x", read=["か"]),
    dict(ja="空"*61, zh="x"), dict(ja="空", zh="x"*61), dict(ja="空", zh="x", read="kara"), dict(ja="空", zh="x", read="空"),
    dict(ja="空\n欄", zh="x"), dict(ja="空", zh="x", was=1)])
def test_what_is_not_a_pair(desk, pair):
    assert save(desk, **pair).status_code==400 and w.entries(SHOW)==[] and not w.DIR.exists()


@pytest.mark.parametrize("show", [
    "", "A Show", "2027.01", "2027.01/", "2027.01/..", "2027.01/...", "2027.01/.", "2027.01/A/B", "2027.01/A\\B", "2027.01/../A",
    "../2027.01/A", "2027.01\\A", "2027.1/A", "2027.01/A:b", "2027.01/A\n", "2027.01/A ", "/2027.01/A", "２０２７.01/A"])
def test_what_is_not_a_show(desk, show):
    assert ask(desk, show).status_code==400 and save(desk, show=show, ja="空", zh="x").status_code==400
    assert w.entries(show)==[] and not w.DIR.exists()


def test_show_has_to_be_there_and_be_text(desk):
    assert save(desk, show="2027.01/Another", ja="空", zh="x").status_code==404
    assert save(desk, show=7, ja="空", zh="x").status_code==400 and desk.get("/api/subtitles/words").status_code==422
    assert w.entries(None)==[] and not w.DIR.exists()


def test_guard(desk):
    assert desk.post("/api/subtitles/words", json=dict(show=SHOW,ja="空",zh="x")).status_code==403 and w.entries(SHOW)==[]


def test_the_panel_answers_under_this_address(desk):
    import subtitles
    app = FastAPI()
    subtitles.install(app, SimpleNamespace())
    api = TestClient(app, base_url="http://127.0.0.1")
    bad = dict(json=dict(show="nothing"))
    assert api.post("/api/subtitles/words", **bad).status_code==403     # and not 422, which is /{job_id} asking for a number
    assert api.post("/api/subtitles/words", headers=SENT|{"Origin":"http://elsewhere.test"}, **bad).status_code==403
    assert api.post("/api/subtitles/words", headers=SENT|{"Origin":"http://127.0.0.1"}, **bad).status_code==400


def test_two_hundred_at_most(desk):
    put(f"words/{SHOW}.json", [dict(ja=f"見本{i}",zh="x") for i in range(200)])
    assert save(desk, ja="空欄", zh="x").status_code==409 and len(w.entries(SHOW))==200
    assert save(desk, ja="見本7", zh="y").status_code==200 and w.entries(SHOW)[7]==dict(ja="見本7",zh="y",read="")
    assert save(desk, ja="空欄", zh="x", was="見本7").status_code==200


def test_a_broken_list_is_not_written_over(desk):
    file = put(f"words/{SHOW}.json", [])
    for broken in ("[{", '{"ja": "空"}', '[{"zh": "x"}]', "[1]"):
        file.write_text(broken, "utf-8")
        assert w.entries(SHOW)==[] and ask(desk).status_code==500
        assert save(desk, ja="空欄", zh="x").status_code==500 and file.read_text("utf-8")==broken


def test_a_failed_write_keeps_the_old_list(desk, monkeypatch):
    save(desk, ja="空欄", zh="空栏")
    monkeypatch.setattr(w.os, "replace", Mock(side_effect=PermissionError))
    assert save(desk, ja="見本", zh="样本").status_code==500 and [e["ja"] for e in w.entries(SHOW)]==["空欄"]
    assert len(list((w.DIR/"words"/"2027.01").iterdir()))==1


def test_lines_of_both_shapes(desk):
    put(f"kept/{SHOW}/01.zh-Hans.json", [line("空欄")])
    put(f"kept/{SHOW}/02.zh-Hans.json", dict(version=2,stamp="1:2",listen=1,lines=[line("空欄"),line("空欄")]))
    put(f"kept/{SHOW}/03.zh-Hans.json", dict(version=2))
    put("kept/2027.01/Another/01.zh-Hans.json", [line("空欄")])
    (w.DIR/"kept"/SHOW/"04.zh-Hans.json").write_text("[{", "utf-8")
    assert save(desk, ja="空欄", zh="空栏").json()["words"][0]["lines"]==3


def test_an_episode_counts_once(desk):
    """Not in both languages, and not when it is there no more because a better file took its place."""
    for stem in ("01.en","01.zh-Hans","01v0 [old].zh-Hans"):
        put(f"kept/{SHOW}/{stem}.json", [line("空欄")])
    assert save(desk, ja="空欄", zh="空栏").json()["words"][0]["lines"]==1


def test_names_found_most_used_first(desk):
    put(f"kept/{SHOW}/01.zh-Hans.json", [line("仮名山へ行く"),line("かめいやま","仮名山"),line("太郎"),line("空欄だ")])
    put("names/7.json", dict(version=2,names=[
        name("見本 太郎","样本太郎","太郎"),name("仮名山高校","假名山高中","仮名山",kind="group"),name("例文","")]))
    assert ask(desk).json()["names"]==[dict(ja="仮名山高校",zh="假名山高中",kind="group",lines=2),
                                       dict(ja="見本 太郎",zh="样本太郎",kind="person",lines=1)]
    # a name taken over into the user's own list is there and not here
    for ja in ("見本 太郎","見本太郎"):
        got = save(desk, ja=ja, zh="太郎").json()
        assert [n["ja"] for n in got["names"]]==["仮名山高校"]


def test_names_of_the_first_shape(desk):
    put(f"kept/{SHOW}/01.zh-Hans.json", [line("太郎さん"),line("仮名山")])
    put("names/7.json", [dict(ja="見本 太郎 (みほん たろう)",forms=["太郎"],lead=True,group=False,zh="样本太郎",en=""),
                         dict(ja="仮名山",forms=["仮名山"],lead=False,group=True,zh="假名山",en="")])
    assert ask(desk).json()["names"]==[dict(ja="見本太郎",zh="样本太郎",kind="person",lines=1),
                                       dict(ja="仮名山",zh="假名山",kind="group",lines=1)]
    got = save(desk, ja="見本 太郎", zh="太郎").json()
    assert got["words"]==[dict(ja="見本 太郎",zh="太郎",read="",lines=1)] and [n["ja"] for n in got["names"]]==["仮名山"]


def test_the_list_of_the_number_that_is_noted(desk):
    """The others have more names in these lines, or the same ones under another number of the same folder."""
    put(f"kept/{SHOW}/01.zh-Hans.json", dict(version=2,bangumi=7,lines=[line("仮名山"),line("空が青い")]))
    put(f"kept/{SHOW}/02.zh-Hans.json", dict(version=2,bangumi=8,lines=[line("見本"),line("仮名山")]))
    put(f"kept/{SHOW}/03.zh-Hans.json", [line("空")])
    put("names/7.json", dict(version=2,names=[name("仮名山","假名山")]))
    put("names/8.json", dict(version=2,names=[name("仮名山","别的"),name("見本","样本")]))
    put("names/9.json", dict(version=2,names=[name("架空 空","架空空","空"),name("仮名山","不"),name("見本","不"),name("青","不")]))
    assert ask(desk).json()["names"]==[dict(ja="仮名山",zh="假名山",kind="person",lines=2),
                                       dict(ja="見本",zh="样本",kind="person",lines=1)]
    (w.DIR/"names"/"7.json").unlink()
    assert names(desk)=={"仮名山":2,"見本":1}


def test_a_show_without_a_number_has_no_list(desk):
    put(f"kept/{SHOW}/01.zh-Hans.json", dict(version=2,bangumi=None,lines=[line("仮名山")]))
    put("names/7.json", dict(version=2,names=[name("仮名山","假名山")]))
    assert names(desk)=={}


def test_one_character_is_no_sign_of_a_show(desk):
    put(f"kept/{SHOW}/01.zh-Hans.json", [line("仮名山"),line("空が青い"),line("花と海")])
    put("names/7.json", dict(version=2,names=[name("仮名山","假名山")]))
    put("names/8.json", dict(version=2,names=[name(f"架空 {c}","x",c) for c in "空青花海"]))
    assert names(desk)=={"仮名山":1}


def test_names_of_another_show_stay_out(desk):
    put(f"kept/{SHOW}/01.zh-Hans.json", [line("仮名山の太郎"),line("空が青い")])
    put("names/7.json", dict(version=2,names=[name("見本 太郎","样本太郎","太郎"),name("仮名山","假名山")]))
    put("names/8.json", dict(version=2,names=[name("架空 空","架空空","空")]))
    (w.DIR/"names"/"9.json").write_text("{", "utf-8")
    assert sorted(n["ja"] for n in ask(desk).json()["names"])==["仮名山","見本 太郎"]


def test_own_pairs_are_counted_in_the_text_and_in_the_names_noted(desk):
    put(f"kept/{SHOW}/01.zh-Hans.json", dict(version=2,lines=[
        line("空欄だ",names=[]),line("くうらん","空欄",names=["空欄"]),line("クウラン",names=["空欄"]),line("くうらんか",None),line("別")]))
    for read in ("","くうらん"):        # a reading is how it is found next time, and may be in any word
        assert save(desk, ja="空欄", zh="空栏", read=read).json()["words"][0]["lines"]==3


def test_a_name_taken_over_is_counted_as_before(desk):
    put(f"kept/{SHOW}/01.zh-Hans.json", [line("見本さん"),line("太郎"),line("別")])
    put("names/7.json", dict(version=2,names=[name("見本太郎","样本太郎","見本","太郎")]))
    assert names(desk)=={"見本太郎":2}
    got = save(desk, ja="見本 太郎", zh="太郎").json()
    assert got["words"][0]["lines"]==2 and got["names"]==[]


def test_the_list_is_not_read_while_it_is_replaced(desk):
    with w._lock:
        import threading
        seen = []
        reader = threading.Thread(target=lambda: seen.append(w.entries(SHOW)))
        reader.start()
        reader.join(.2)
        assert reader.is_alive() and not seen
    reader.join(5)
    assert seen==[[]]


def test_counted_again_only_when_a_file_changed(desk):
    file = put(f"kept/{SHOW}/01.zh-Hans.json", [line("太郎")])
    put("names/7.json", dict(version=2,names=[name("見本 太郎","样本太郎","太郎")]))
    ask(desk), ask(desk), save(desk, ja="空欄", zh="空栏")
    assert w._cast.call_count==1
    file.write_text(json.dumps([line("太郎"),line("太郎")]), "utf-8")
    os.utime(file, ns=(1,1))
    assert ask(desk).json()["names"][0]["lines"]==2 and w._cast.call_count==2
