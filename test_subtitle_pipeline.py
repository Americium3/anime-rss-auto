"""The parts of subtitle making that need no model. All dialogue here is made up."""
import json
from types import SimpleNamespace

import numpy as np
import pytest

import subtitle_asr as asr
import subtitle_lines as lines
import subtitle_text as text


def words(at, *said, each=.3):
    return [[at+i*each, at+(i+1)*each, w] for i, w in enumerate(said)]


# -- what is heard ------------------------------------------------------------

def noise(seconds, seed, rate=8000):
    x = np.random.default_rng(seed).standard_normal(seconds*rate)
    return (np.convolve(x, np.hanning(9)/4, "same")*.2).astype(np.float32)


def test_an_opening_is_found_by_its_repeat():
    song = noise(60, 1)
    a = np.concatenate([noise(20, 2), song, noise(50, 3)])
    b = np.concatenate([noise(45, 4), song*.8, noise(30, 5)])
    (start, end), = asr.shared(a, b)
    assert abs(start-20) <= .5 and abs(end-80) <= .5
    assert asr.shared(a, noise(120, 6)) == [] and asr.shared(a, song[:8000]) == []


def test_a_recap_is_no_opening(monkeypatch):
    sounds = {"this": "this", "last": [(0, 50), (100, 190)], "next": [(100, 190)], "far": []}
    monkeypatch.setattr(asr, "decode", lambda job, file, track, rate: sounds[file])
    monkeypatch.setattr(asr, "shared", lambda mine, other: other)
    job = lambda *near: dict(file="this", track=1, neighbours=[[n, 1] for n in near])
    assert asr.songs(None, job("last", "next", "far")) == [(100, 190)]
    assert asr.songs(None, job("next")) == [(100, 190)]
    assert asr.songs(None, job()) == []


def test_a_long_speech_is_cut_where_it_is_quiet():
    x = np.ones(40*asr.RATE, np.float32)
    x[int(14.5*asr.RATE):int(14.8*asr.RATE)] = 0
    parts = asr.breathe(x, [(0, 30)])
    assert abs(parts[0][1]-14.6) < .2 and all(b-a <= 18 for a, b in parts)
    assert asr.missed([(0, 5), (8, 9)], [[0, 2, "a"], [4, 5, "b"]]) == [(2.2, 3.8), (8, 9)]


def test_pieces_are_whole_stretches_of_sound():
    speech = [(0, 8), (8.5, 15), (16.8, 24), (24.2, 30), (40, 41)]
    assert lines.pieces(speech) == [(0, 15), (16.8, 30), (40, 41)]
    assert lines.without([(0, 10)], [(2, 3), (9, 12)]) == [(0, 2), (3, 9)]


def test_punctuation_returns_to_the_words():
    assert lines.attach("「はい、行く。」そう!", [(0, 1, "はい"), (1, 2, "行く"), (3, 4, "そう")]) == [
        [0, 1, "「はい、"], [1, 2, "行く。」"], [3, 4, "そう!"]]
    assert lines.attach("Well, go on.", [(0, 1, "Well"), (1, 2, "go"), (2, 3, "on")])[1] == [1, 2, "go "]


def test_a_word_does_not_hold_a_silence():
    assert lines.settle([[0, 6, "え"], [6, 6.5, "行こう"]])[0][0] > 5
    assert lines.settle([[0, .5, "行こう"], [.5, 9, "ね"]])[1][1] < 2


def test_a_phrase_needs_a_voice_under_it():
    first = words(0, "おはよう") + words(5, "また", "明日")
    assert lines.said(lines.heard(first, [(0, 1)])) == "おはよう"
    assert lines.said(lines.heard(first, [(0, 1), (5, 5.4)])) == "おはようまた明日"


def test_a_breath_inside_a_sentence():
    got = lines.lines([*words(0, "朝", "の"), *words(2, "が", "遅い"), *words(4, "行く")])
    assert [g[2] for g in got] == ["朝のが遅い", "行く"]


def test_an_aligner_that_got_lost():
    own = words(10, "雨", "が", "降っ", "て", "きた", "ね")
    lost = [[10.1, 10.3, "雨"], [10.3, 10.5, "が"], [14, 14, "降っ"], [14, 14, "て"], [14, 14, "きた"], [14, 14, "ね。"]]
    got = lines.trust(lost, own)
    assert got[1][:2] == [10.3, 10.5] and [round(g[0], 1) for g in got[2:]] == [10.6, 10.9, 11.2, 11.5]
    assert lines.said(got) == "雨が降ってきたね。" and all(a[1] <= b[0] for a, b in zip(got, got[1:]))
    assert lines.trust(lost, own[:3]) == lost


def test_marks_come_from_the_one_that_writes_them():
    got = lines.punctuate(words(0, "行く", "よ", "早く"), words(0.05, "いく", "よ。", "はやく！"))
    assert lines.said(got) == "行くよ。早く！"


def test_what_the_recogniser_is_told():
    names = [dict(ja="北野", lead=True), dict(ja="星ヶ丘/星が丘", lead=False, group=True), dict(ja="長い"*60, lead=True)]
    assert text.hint(names).startswith("星ヶ丘、北野。はい") and text.hint([]).startswith("はい")


@pytest.mark.parametrize("line,invented", [
    ("ご視聴ありがとうございました", True), ("Thanks for watching!", True), ("チャンネル登録お願いします", True),
    ("ありがとうございました", False), ("字", False), ("今日の試合、見てくれた?", False)])
def test_invented_lines(line, invented):
    assert lines.phantom(line) == invented
    kept = lines.heard([[0, 2, line]], [(0, 2)])
    assert bool(kept) != invented


def test_lines_end_with_the_sentence():
    got = lines.lines(words(0, "今日は", "とても", "いい", "晴れ。", "明日は", "雨", "だって。") + words(4, "そう"))
    assert [g[2] for g in got] == ["今日はとてもいい晴れ。", "明日は雨だって。", "そう"]
    long = lines.lines(words(0, *["とても"]*9, "長い、", *["とても"]*9))
    assert len(long) > 1 and all(b-a <= lines.LONGEST and lines.width(t) <= lines.WIDE for a, b, t in long)
    scraps = lines.lines(words(0, "行くの", "だ") + [[.62, .8, "ね"]])
    assert len(scraps) == 1


def test_a_line_leaves_with_the_voice():
    shown = lines.timed([[1, 2, "a", ""], [2.1, 2.3, "b", ""], [9, 9.2, "c", ""]], 60, [(10, 100)])
    assert shown[0][1] <= 2.1 and shown[1][1] < 3.5 and shown[2][1] <= 10
    assert all(a[1] <= b[0] for a, b in zip(shown, shown[1:]))
    assert lines.squeeze("あははははははははは") == "あははは"


@pytest.mark.parametrize("number", ["10000円", "10000000円", "1,000,000,000,000", "１００００人", "一〇〇〇〇", "12121212番"])
def test_numbers_keep_every_digit(number):
    assert lines.squeeze(number) == number


def test_both_readings_are_kept():
    assert lines.compose([[*w, .9] for w in words(0, "橋。")], [], [(0, 1)], [], 5)[0][2:] == ["橋。", ""]
    got = lines.compose(words(0, "橋を", "渡る。"), [[*w, .9] for w in words(0, "箸を", "渡る。")], [(0, 1)], [], 5)
    assert got == [[0, got[0][1], "橋を渡る。", "箸を渡る。"]]


# -- what is shown ------------------------------------------------------------

NAMES = [dict(ja="山田リン", forms=["やまだ", "りん", "山田"], lead=False, zh="山田凛", en="Yamada Rin"),
         dict(ja="星ヶ丘", forms=["星ヶ丘"], lead=False, zh="星丘高中", en=""),
         dict(ja="北野", forms=["北野"], lead=True, zh="北野", en="Kitano")]


def test_names_in_any_script():
    assert text.about(NAMES, "リンさん!", "zh-Hans") == {"山田リン": "山田凛", "北野": "北野"}
    assert text.about(NAMES, "星ヶ丘へ", "en") == {"北野": "Kitano"}
    person = dict(name="山田リン", infobox=[dict(key="简体中文名", value="山田凛"), dict(key="别名", value=[
        dict(k="日文名", v="山田 リン"), dict(k="罗马字", v="Yamada Rin"), dict(k="昵称", v="星")])])
    entry = text._entry(person, True)
    assert entry["zh"] == "山田凛" and {"山田", "りん", "山田りん"} <= set(entry["forms"]) and "星" not in entry["forms"]


def test_the_cast_comes_from_the_series_too(tmp_path, monkeypatch):
    monkeypatch.setattr(text, "NAMES", tmp_path)
    monkeypatch.setattr(text.time, "sleep", lambda s: None)
    person = lambda i, kind=1: dict(id=i, type=kind, relation="配角")
    site = {"subjects/5/characters": [person(1)], "subjects/5/subjects": [dict(id=4, type=2, relation="前传"),
                                                                          dict(id=9, type=1, relation="书籍")],
            "subjects/4/characters": [person(1), person(2, 4), person(3, 2)], "subjects/4/subjects": [],
            "characters/1": dict(name="甲"), "characters/2": dict(name="乙校")}
    asked = []
    def get(url):
        asked.append(url)
        return json.dumps(site[url.split("/v0/")[1]]).encode()
    core = SimpleNamespace(BGM_API="https://bgm.test", http_get=get)
    assert [n["ja"] for n in text.cast(core, 5)] == ["甲", "乙校"]
    before = len(asked)
    assert len(text.cast(core, 5)) == 2 and len(asked) == before
    core.http_get = lambda url: (_ for _ in ()).throw(OSError())
    assert text.cast(core, 6) == [] and text.cast(core, None) == []


def test_translation_sees_what_surrounds_it(monkeypatch):
    sent = []
    def ask(model, system, body, schema, room=0):
        sent.append(body)
        return {k: "译"+k for k in body["lines"]}
    monkeypatch.setattr(text, "ask", ask)
    got = text.translate(["北野、来て", "はい"], "zh-Hans", "m", NAMES, [("誰?", "谁？")], ["行こう"])
    assert got == ["译1", "译2"]
    assert sent[0]["before"] == [dict(said="誰?", shown="谁？")] and sent[0]["after"] == ["行こう"]
    assert sent[0]["names"] == {"北野": "北野"}


def test_marks_are_those_of_the_language():
    assert text.tidy("不行,\n绝对不行!", "zh-Hans") == "不行，绝对不行！"
    assert text.tidy("什么?! 10:30, 1,000!", "zh-Hans") == "什么？！10:30, 1,000！"
    assert text.tidy("No, never!", "en") == "No, never!"


def test_a_page_with_a_line_from_before_is_asked_again_in_halves(monkeypatch):
    def ask(model, system, body, schema, room=0):
        if len(body["lines"]) > 1:
            return {k: "这是上一句的字幕" for k in body["lines"]}
        return {"1": "新的"}
    monkeypatch.setattr(text, "ask", ask)
    assert text.translate(["一つ", "二つ"], "zh-Hans", "m", (), [("前の", "这是上一句的字幕")]) == ["新的", "新的"]


def test_a_groan_does_not_stop_the_episode(monkeypatch):
    monkeypatch.setattr(text, "ask", lambda model, system, body, *a, **k: {
        n: "" if line["said"] == "うっ" else "译" for n, line in body["lines"].items()})
    assert text.translate(["行こう", "うっ", "はい"], "zh-Hans", "m") == ["译", "", "译"]


def test_a_stray_english_word_gets_one_more_try(monkeypatch):
    asked = []
    def ask(model, system, body, schema, *a, **k):
        asked.append((list(body["lines"].values()), body.get("before"), body.get("after")))
        limited = "pattern" in next(iter(schema["properties"].values()))
        known = {"変だな": "他们 seem 有点怪", "UFOだ": "是UFO", "うん": "嗯"}
        return {n: "他们有点怪" if limited else known[line["said"]] for n, line in body["lines"].items()}
    monkeypatch.setattr(text, "ask", ask)
    assert text.translate(["うん", "変だな", "UFOだ"], "zh-Hans", "m") == ["嗯", "他们有点怪", "是UFO"]
    assert asked[1:] == [([{"said": "変だな"}], [{"said": "うん", "shown": "嗯"}], ["UFOだ"])]


def test_what_counts_as_stray():
    assert text.strayed("今天朋友们 seem 有点不对劲", ["様子がおかしいですね"], "zh-Hans") == "word"
    assert text.strayed("是为了学校啊。话说回来，洗车这种特典呢？", ["学校のためだよ。"], "zh-Hans") == "long"
    assert not text.strayed("看到UFO了，还有DVD", ["UFOとDVD"], "zh-Hans")
    assert not text.strayed("他叫Ryan", ["ryanです"], "zh-Hans")
    assert not text.strayed("They seem off today", ["様子がおかしいですね"], "en")
    assert not text.strayed("是Oddball军曹", ["軍曹だ"], "zh-Hans", "Oddball 三岛")


def test_a_second_try_that_fails_changes_nothing(monkeypatch):
    monkeypatch.setattr(text, "ask", lambda model, system, body, schema, *a, **k: {
        n: "" if "pattern" in schema["properties"][n] else "他们 seem 怪" for n in body["lines"]})
    assert text.translate(["変だな", "変だね"], "zh-Hans", "m", before=[("前", "这是上一句的字幕")]) == ["他们 seem 怪"]*2


def test_lines_crowded_into_the_last_second_all_fit():
    shown = lines.timed([[7, 8, "a"], [9.7, 9.8, "b"], [9.9, 9.95, "c"], [9.99, 10.4, "d"]], 10)
    assert [r[2] for r in shown] == ["a", "b", "c", "d"] and shown[-1][1] <= 10 and shown[0][:2] == [6.95, 8.45]
    assert all(b-a > .29 for a, b, _ in shown) and all(x[1] <= y[0]+1e-9 for x, y in zip(shown, shown[1:]))
