"""What the translator is asked, and when it is asked again. The model is a stand-in, the dialogue made up."""
import pytest

import subtitle_names
import subtitle_text as text

NAMES = [dict(ja="山田リン", read=["やまだりん"], short=["山田", "リン"], zh="山田凛", en="Yamada Rin",
              zh_short={"リン": "凛"}, kind="person", lead=True, own=True, user=False),
         dict(ja="星ヶ丘", read=[], short=[], zh="星丘高中", en="", zh_short={}, kind="group", lead=False, own=True, user=False)]


@pytest.fixture(autouse=True)
def names(monkeypatch):
    """subtitle_names as its callers see it, without its dictionaries."""
    def held(said):
        return [n for n in NAMES if any(f in said for f in (n["ja"], *n["short"]))]
    def correct(lines, names):
        return [dict(said=a, heard=b, fixed=[], maybe=[["星が丘", "星ヶ丘"]] if "星が丘" in a else [],
                     names=[n["ja"] for n in held(a)]) for a, b in lines]
    def lacks(shown, line, names, lang):
        return [(n["ja"], n["zh"]) for n in held(line["said"])
                if not any(z in shown for z in (n["zh"], *n["zh_short"].values()))]
    monkeypatch.setattr(subtitle_names, "correct", correct)
    monkeypatch.setattr(subtitle_names, "lacks", lacks)
    monkeypatch.setattr(subtitle_names, "about", lambda names, lines, lang, most=40: {
        n["ja"]: n["zh"] for n in names if any(n in held(x["said"]) for x in lines)})


def segments(*said):
    return [[i*1000, i*1000+900, *(s if isinstance(s, tuple) else (s, ""))] for i, s in enumerate(said)]


def zh(said):
    return "译"+said.replace("の", "之").replace("、来て", "过来").replace("山田", "山田凛").replace("星が丘", "星丘高中")


@pytest.fixture
def model(monkeypatch):
    """Answers a line with `model.says` and keeps what it was asked."""
    class Model:
        def __init__(self):
            self.asked = []
        def says(self, said, body):
            return zh(said)
        def ask(self, model, system, body, schema):
            self.asked.append(body | dict(system=system))
            return {k: self.says(v["said"], body) for k, v in body["lines"].items()}
    model = Model()
    monkeypatch.setattr(text, "ask", model.ask)
    return model


def render(said, **more):
    return [x["shown"] for x in text.render(segments(*said), NAMES, "zh-Hans", "m", **more)]


SAID = [f"第{'一二三四五六七八九十'[i//10]}の{'一二三四五六七八九十'[i%10]}" for i in range(50)]


def test_an_episode_is_translated_a_few_lines_at_a_time(model):
    assert render(SAID) == [zh(s) for s in SAID]
    assert [len(b["lines"]) for b in model.asked] == [20, 20, 10]
    first, second, third = model.asked
    assert "before" not in first and "after" not in third and not any("names" in b for b in model.asked)
    assert [b["said"] for b in second["before"]] == SAID[14:20] and second["after"] == SAID[40:44]
    assert second["before"][-1]["shown"] == zh(SAID[19])


def test_names_close_by_are_told_too(model):
    said = [*SAID]
    said[22] = "山田、来て"
    render(said)
    assert [b.get("names") for b in model.asked] == [{"山田リン": "山田凛"}, {"山田リン": "山田凛"}, None]


def test_what_is_found_goes_with_every_line(model):
    found, = text.render([[0, 900, "山田、来て", "山だ、来て"]], NAMES, "zh-Hans", "m")
    assert found == dict(start=0, end=900, said="山田、来て", heard="山だ、来て", shown="译山田凛过来", names=["山田リン"], fixed=[])


def test_a_job_that_was_stopped_goes_on_where_it_was(model):
    steps = []
    shown = render(SAID, shown=["早"]*18, told=lambda shown: steps.append(len(shown)))
    assert shown == ["早"]*18+[zh(s) for s in SAID[18:]] and steps == [18, 38, 50]
    assert [b["lines"]["1"]["said"] for b in model.asked] == [SAID[18], SAID[38]]


def test_the_card_is_looked_at_before_every_request(model):
    class Busy(Exception):
        pass
    looks = []
    render(["山田、来て", *SAID[1:]], room=lambda: looks.append(1))
    assert len(looks) == len(model.asked) == 3
    def busy():
        raise Busy
    model.asked.clear()
    with pytest.raises(Busy):
        render(SAID, room=busy)
    assert not model.asked


@pytest.mark.parametrize("second,kept", [
    ("凛，你怎么看？", "凛，你怎么看？"), ("你怎么看？", "你觉得呢？"), ("リン，你怎么看？", "你觉得呢？"),
    ("凛 thinks 怎样？", "你觉得呢？"), ("凛，你怎么看？还有星期天的比赛到底该由谁去参加呢", "你觉得呢？"), ("", "你觉得呢？")])
def test_a_name_left_out_gets_one_more_try(model, second, kept):
    model.says = lambda said, body: second if "missing" in body else "你觉得呢？"
    assert render(["リンはどう思う?"]) == [kept]
    assert [b.get("missing") for b in model.asked] == [None, {"山田リン": "山田凛"}]
    assert "`missing`" in model.asked[1]["system"]


def test_no_line_is_asked_for_more_than_twice_again(model):
    answers = iter(["他们 seem 怪", "他们怪怪的", ""])
    model.says = lambda said, body: next(answers)
    assert render(["リンは変だな"]) == ["他们怪怪的"] and len(model.asked) == 3
    answers = iter(["凛 seems 怪", "", "凛很怪"])
    assert render(["リンは変だな"]) == ["凛 seems 怪"] and len(model.asked) == 5


def test_what_may_be_a_name_reaches_the_translator(model):
    model.says = lambda said, body: "译"
    render(["星が丘へ行く", ("病院へ", "美容院へ")])
    asked, = model.asked
    assert asked["lines"] == {"1": dict(said="星が丘へ行く", perhaps={"星が丘": "星丘高中"}), "2": {"said": "病院へ", "or": "美容院へ"}}
    assert "`perhaps`" in asked["system"]
    render(SAID[:3])
    assert "`perhaps`" not in model.asked[-1]["system"]


def test_a_model_that_answers_nothing_stops_the_job(model):
    model.says = lambda said, body: "" if int(SAID.index(said)) % 3 else "译"
    with pytest.raises(text.Failure, match="translation"):
        render(SAID)
