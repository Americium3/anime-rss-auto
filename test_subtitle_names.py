"""Names from Bangumi and where they are misheard. Every show, name and line in here is made up."""
import json
import re
import shutil
import subprocess
from types import SimpleNamespace

import pytest

import subtitle_names as n

# -- a Bangumi of four shows --------------------------------------------------

PEOPLE = {
    11: ("真壁ひなた", "真壁日向", 1, dict(日文名="真壁 ひなた", 纯假名="まかべ ひなた", 罗马字="Makabe Hinata")),
    12: ("折戸紬", "", 1, dict(日文名="折戸 紬", 纯假名="おりと つむぎ", 罗马字="Orito Tsumugi")),
    13: ("ノエル", "诺埃尔", 1, dict(英文名="Noelle")),
    14: ("ポポロ", "", 1, {}),
    21: ("県立青波女子学園", "县立青波女子学园", 4, dict(纯假名="あおなみじょしがくえん", 英文名="Aonami Girls' Academy")),
    22: ("北嶺高校", "北岭高中", 4, dict(英文名="Hokurei High School")),
    23: ("リスさんチーム", "松鼠队", 4, {}),
    31: ("二式装甲車ガンバルガー", "二式装甲车", 2, {}),
    41: ("ミント / 薄井沙良", "薄荷 / 薄井沙良", 1, dict(日文名="薄井 沙良", 纯假名="うすい さら")),
}
SHOWS = {
    1: dict(people=[(13, "配角"), (11, "主角"), (21, "配角")],
            related=[(2, "续集", 2), (3, "主线故事", 2), (4, "片头曲", 3), (5, "角色出演", 2)]),
    2: dict(people=[(11, "主角"), (12, "主角"), (22, "配角")], related=[(1, "前传", 2), (3, "续集", 2)]),
    3: dict(people=[(31, "配角"), (41, "主角"), (23, "配角"), (99, "配角")], related=[(1, "总集篇", 2)]),
    5: dict(people=[(14, "主角")], related=[]),
    6: dict(people=[], related=[(1, "前传", 2)]),
}


class Bangumi:
    BGM_API = "https://bgm.test"

    def __init__(self):
        self.asked, self.down = [], False

    def http_get(self, url):
        path = url.removeprefix(self.BGM_API+"/v0/")
        self.asked.append(path)
        if self.down:
            raise OSError("no network")
        kind, number, *what = path.split("/")
        if kind == "characters":
            if int(number) not in PEOPLE:
                raise Gone()
            name, zh, _, known = PEOPLE[int(number)]
            box = [dict(key="简体中文名", value=zh), dict(key="别名", value=[dict(k=k, v=v) for k, v in known.items()])]
            return json.dumps(dict(name=name, infobox=box)).encode()
        show = SHOWS[int(number)]
        if what == ["characters"]:
            listed = [dict(id=i, type=PEOPLE[i][2] if i in PEOPLE else 1, relation=r) for i, r in show["people"]]
            return json.dumps(listed).encode()
        return json.dumps([dict(id=i, relation=r, type=t) for i, r, t in show["related"]]).encode()


class Gone(Exception):
    code = 404


@pytest.fixture
def bangumi(tmp_path, monkeypatch):
    monkeypatch.setattr(n, "NAMES", tmp_path/"names")
    monkeypatch.setattr(n.time, "sleep", lambda s: None)
    monkeypatch.setattr(n.subtitle_words, "entries", lambda show: [])
    return Bangumi()


def test_the_whole_franchise_is_listed_once_leads_first(bangumi):
    names = n.cast(bangumi, 1)
    assert [x["ja"] for x in names] == ["真壁ひなた", "ノエル", "県立青波女子学園", "折戸紬", "北嶺高校",
                                        "二式装甲車ガンバルガー", "ミント", "薄井沙良", "リスさんチーム"]
    assert [x["ja"] for x in names if x["lead"]] == ["真壁ひなた"]
    assert [x["ja"] for x in names if x["own"]] == ["真壁ひなた", "ノエル", "県立青波女子学園"]
    assert len(bangumi.asked) == len(set(bangumi.asked)), "each show and each person is asked for once"
    assert not {"subjects/4/characters", "subjects/5/characters"} & {*bangumi.asked}, "a song and a guest are not followed"


def test_names_in_short(bangumi):
    names = {x["ja"]: x for x in n.cast(bangumi, 1)}
    hinata = names["真壁ひなた"]
    assert (hinata["short"], hinata["read"], hinata["en"]) == (["真壁", "ひなた"], ["まかべひなた"], "Makabe Hinata")
    assert hinata["zh_short"] == {"真壁": "真壁", "ひなた": "日向"}
    school = names["県立青波女子学園"]
    assert (school["kind"], school["short"], school["zh_short"]) == ("group", ["青波"], {"青波": "青波"})
    assert names["北嶺高校"]["zh_short"] == {"北嶺": "北岭"}
    assert names["リスさんチーム"]["short"] == ["リスさん"]
    assert (names["二式装甲車ガンバルガー"]["kind"], names["二式装甲車ガンバルガー"]["short"]) == ("thing", ["ガンバルガー"])
    assert (names["ミント"]["zh"], names["薄井沙良"]["zh"], names["薄井沙良"]["short"]) == ("薄荷", "薄井沙良", ["薄井", "沙良"])


def test_a_name_without_a_chinese_one(bangumi):
    assert next(x for x in n.cast(bangumi, 1) if x["ja"] == "折戸紬")["zh"] == "折户紬"
    assert n.cast(bangumi, 5)[0]["zh"] == "", "kana has no characters to go by"


def test_a_new_season_goes_by_the_one_before(bangumi):
    names = n.cast(bangumi, 6)
    assert names[0]["ja"] == "真壁ひなた" and names[0]["lead"]


def test_the_walk_ends(bangumi, monkeypatch):
    monkeypatch.setattr(n, "SUBJECTS", 2)
    assert {x["ja"] for x in n.cast(bangumi, 1)} == {"真壁ひなた", "ノエル", "県立青波女子学園", "折戸紬", "北嶺高校"}


def test_a_list_is_kept_and_shared(bangumi):
    first = n.cast(bangumi, 1)
    bangumi.asked.clear()
    assert n.cast(bangumi, 1) == first and not bangumi.asked
    n.cast(bangumi, 2)
    assert bangumi.asked and not any(a.startswith("characters/1") for a in bangumi.asked), "the people are known already"


def test_a_list_from_before_is_made_anew(bangumi):
    n.NAMES.mkdir()
    (n.NAMES/"1.json").write_text('[{"ja": "ノエル", "zh": "旧", "en": "", "lead": false}]', "utf-8")
    assert len(n.cast(bangumi, 1)) == 9


def test_without_bangumi(bangumi):
    bangumi.down = True
    assert n.cast(bangumi, 1) == [] and n.cast(bangumi, None) == []
    bangumi.down = False
    names = n.cast(bangumi, 1)
    bangumi.down = True
    old = json.loads((n.NAMES/"1.json").read_text("utf-8"))
    (n.NAMES/"1.json").write_text(json.dumps(old | dict(at=0)), "utf-8")
    assert n.cast(bangumi, 1) == names, "last week's list is better than none"


def test_half_a_list_is_used_but_not_kept(bangumi):
    get = bangumi.http_get
    def flaky(url):
        if url.endswith("characters/22"):
            raise OSError("timeout")
        return get(url)
    bangumi.http_get = flaky
    assert "真壁ひなた" in {x["ja"] for x in n.cast(bangumi, 1)}
    bangumi.http_get = get
    assert len(n.cast(bangumi, 1)) == 9


def failing(bangumi, code, *paths):
    get = bangumi.http_get
    def http_get(url):
        if not paths or url.endswith(paths):
            raise type("Fault", (Exception,), dict(code=code))()
        return get(url)
    bangumi.http_get = http_get


def test_one_show_that_fails_costs_only_its_own_people(bangumi):
    failing(bangumi, 500, "subjects/2/characters")
    assert {"真壁ひなた", "ノエル"} <= {x["ja"] for x in n.cast(bangumi, 1)} and not (n.NAMES/"1.json").exists()


def test_a_person_who_is_refused_is_not_nobody(bangumi):
    failing(bangumi, 403, "characters/11")
    assert "ノエル" in {x["ja"] for x in n.cast(bangumi, 1)} and not (n.NAMES/"1.json").exists()


@pytest.mark.parametrize("code", [400, 403, 410, 429, 503])
def test_being_turned_away_is_no_answer(bangumi, code):
    names = n.cast(bangumi, 1)
    aged(1, 8)
    failing(bangumi, code)
    assert n.cast(bangumi, 1) == names and json.loads((n.NAMES/"1.json").read_text("utf-8"))["names"] == names


def aged(name, days):
    """Turns the clock of a cached list, or of every person in it, back."""
    data = json.loads((n.NAMES/f"{name}.json").read_text("utf-8"))
    for of in [data] if "at" in data else [p for p in data.values() if isinstance(p, dict)]:
        of["at"] = n.time.time()-days*86400
    (n.NAMES/f"{name}.json").write_text(json.dumps(data), "utf-8")


def test_a_list_lasts_a_week_and_a_person_a_month(bangumi):
    def asked(**days):
        for name, age in days.items():
            aged(name.strip("_"), age)
        bangumi.asked.clear()
        n.cast(bangumi, 1)
        return {path.split("/")[0] for path in bangumi.asked}
    assert asked() == {"subjects", "characters"}
    aged("characters", 29)
    assert asked(_1=6) == set() and asked(_1=8) == {"subjects", "characters"}, "99 is not there, and is asked for again"
    assert "characters/11" not in bangumi.asked
    asked(_1=8, characters=31)
    assert "characters/11" in bangumi.asked


def test_who_was_renewed_stays_renewed(bangumi):
    n.cast(bangumi, 1)
    aged(1, 8), aged("characters", 31)
    failing(bangumi, 500, "characters/41")
    n.cast(bangumi, 1)
    aged_still = [k for k, p in json.loads((n.NAMES/"characters.json").read_text("utf-8")).items()
                  if isinstance(p, dict) and n.time.time()-p["at"] > 86400]
    assert "11" not in aged_still and "41" in aged_still


def test_not_more_people_than_one_can_ask_for(bangumi, monkeypatch):
    monkeypatch.setattr(n, "PEOPLE", 2)
    assert [x["ja"] for x in n.cast(bangumi, 1)] == ["真壁ひなた", "ノエル"]


def test_an_odd_entry_costs_one_name_at_most(bangumi, monkeypatch):
    for i, odd in ((13, ("ノエル", [dict(k="", v="诺埃尔"), dict(v="小诺")], 1, {})), (12, ("折戸・", "", 1, dict(日文名="折戸 ="))),
                   (22, ("北嶺 /  / 高校", "", 1, {})), (41, ("", "", 1, {})), (23, ("リス", "", 1, dict(日文名=7)))):
        monkeypatch.setitem(PEOPLE, i, odd)
    names = {x["ja"]: x for x in n.cast(bangumi, 1)}
    assert {"真壁ひなた", "県立青波女子学園", "二式装甲車ガンバルガー"} < set(names) and "" not in names
    assert names["ノエル"]["zh"] == "诺埃尔" and all(isinstance(x["zh"], str) for x in names.values())


def test_a_cache_that_cannot_be_written(bangumi, monkeypatch):
    def refuse(*a):
        raise PermissionError("open elsewhere")
    monkeypatch.setattr(n.os, "replace", refuse)
    assert len(n.cast(bangumi, 1)) == 9 and list(n.NAMES.iterdir()) == []


def test_the_word_list_comes_first(bangumi, monkeypatch):
    words = [dict(ja="ノエル", zh="诺艾尔", read=""), dict(ja="銀の鍵", zh="银钥匙", read="ぎんの かぎ"),
             dict(ja="真壁", zh="真壁君", read="")]
    monkeypatch.setattr(n.subtitle_words, "entries", lambda show: words if show == "2027.01/Show" else [])
    names = n.cast(bangumi, 1, "2027.01/Show")
    assert [(x["ja"], x["zh"]) for x in names if x["user"]] == [("ノエル", "诺艾尔"), ("銀の鍵", "银钥匙"), ("真壁", "真壁君")]
    assert names[1]["read"] == ["ぎんのかぎ"] and names[1]["kind"] == "word"
    assert [x["ja"] for x in names].count("ノエル") == 1
    assert next(x for x in names if x["ja"] == "真壁ひなた")["zh_short"]["真壁"] == "真壁君"
    bangumi.down = True
    assert [x["ja"] for x in n.cast(bangumi, 77, "2027.01/Show")] == ["ノエル", "銀の鍵", "真壁"]


# -- what Windows would say ---------------------------------------------------

WORDS = {w: (r, sort) for sort, words in {
    "family": "真壁 まかべ,真部 まかべ,間壁 まかべ,折戸 おりと,折田 おりた,青波 あおなみ,青並 あおなみ",
    "person": "紬 つむぎ,沙良 さら,紗羅 さら",
    "word": "雷鳥 らいちょう,行 い,紡 つむ,みな みな,はな はな,はなし はなし,娘 むすめ,青 あお,波 なみ,並 なみ,名 な,身 み,大波 おおなみ,日向 ひなた,更 さら,選手 せんしゅ,千 せん,町 まち,学園 がくえん,"
            "女子 じょし,県立 けんりつ,北 きた,来た きた,嶺 れい,北嶺 ほくれい,高校 こうこう,式 しき,教室 きょうしつ,皿 さら,ガラス がらす,リス りす,ホクレイ ほくれい",
}.items() for w, r in (pair.split(" ") for pair in words.split(","))}


def windows(texts):
    """The longest word it knows, else a run of katakana it doesn't, else a letter that belongs to the word before."""
    known = "|".join(sorted(map(re.escape, WORDS), key=len, reverse=True))
    out = {}
    for t in texts:
        words = []
        for w in re.findall(f"[ァ-ヺー]+|{known}|さん|ちゃん|.", t):
            read, sort = WORDS.get(w) or (n.kana(w), "unknown" if re.fullmatch("[ァ-ヺー]+", w) else "word")
            words.append((w, read, w in WORDS or sort == "unknown" or not words, sort))
        out[t] = words
    return out


@pytest.fixture
def names(bangumi, monkeypatch):
    monkeypatch.setattr(n, "_analyse", windows)
    return n.cast(bangumi, 1)


def one(names, said, heard="", *before):
    return n.correct([*before, (said, heard)], names)[-1]


@pytest.mark.parametrize("written, put, whose", [
    ("真部さん", "真壁さん", "真壁ひなた"),            # another surname of that sound
    ("マカベさん", "真壁さん", "真壁ひなた"),
    ("マッカベさん", "真壁さん", "真壁ひなた"),         # a stop too many
    ("アオナビが来た", "青波が来た", "県立青波女子学園"),     # a consonant off in four
    ("オリトツムギ", "折戸紬", "折戸紬"),
    ("ノエールさん", "ノエルさん", "ノエル"),
    ("青名身学園", "青波学園", "県立青波女子学園"),     # words that make no sense together
    ("ガンバルカーだ", "ガンバルガーだ", "二式装甲車ガンバルガー"),
])
def test_what_sounds_like_a_name_is_put_right(names, written, put, whose):
    line = one(names, written)
    assert (line["said"], line["names"], line["maybe"]) == (put, [whose], [])
    assert len(line["fixed"]) == 1


@pytest.mark.parametrize("said", ["選手の教室", "ガラスの皿", "大波が来た", "更に北", "サラダの皿", "みなさん", "ノベルを", "千の波"])
def test_common_words_are_left_alone(names, said):
    line = one(names, said)
    assert (line["said"], line["fixed"], line["maybe"], line["names"]) == (said, [], [], [])


def test_a_common_word_may_be_a_name(names):
    line = one(names, "日向で")
    assert (line["said"], line["fixed"], line["maybe"]) == ("日向で", [], [["日向", "ひなた"]])
    assert one(names, "日向さん")["said"] == "ひなたさん"
    line = one(names, "日向で", "ひなたちゃんで")
    assert line["said"] == "ひなたで" and line["names"] == ["真壁ひなた"], "the other transcript has the name there"


def test_the_word_behind_a_name_stays_whole(names):
    """Windows cuts 行く in two, and the 行 makes a name that is a word as well sound one vowel too long."""
    names = [*names, n._entry("雷鳥", "雷鸟", "", "らいちょう")]
    assert one(names, "雷鳥行くよ")["said"] == "雷鳥行くよ" and one(names, "ライチョー行くよ")["said"] == "雷鳥行くよ"
    line = one(names, "折戸紡ぐよ")
    assert (line["said"], line["names"]) == ("折戸紡ぐよ", ["折戸紬"])
    assert one(names, "オリト紡ぐよ")["said"] == "折戸紡ぐよ"
    assert one(names, "折戸ツムギちゃん")["said"] == "折戸紬ちゃん"


def test_kanji_are_not_read_without_the_kana_that_belong_to_them(names, monkeypatch):
    told = {"青並ぶ": [("青", "あお", True, "word"), ("並ぶ", "ならぶ", True, "word")]}
    monkeypatch.setattr(n, "_analyse", lambda texts: windows(texts) | told)
    assert one(names, "青並ぶ")["fixed"] == [] and one(names, "青並の")["said"] == "青波の"


def test_who_is_called_something_without_being_named(names):
    names = n.with_words(names, [dict(ja="結芽", zh="结芽", read="むすめ")])
    assert one(names, "娘さん")["said"] == "娘さん" and one(names, "ムスメさん")["said"] == "結芽さん"


def test_a_short_name_has_to_be_exact(names):
    assert one(names, "サラさん")["said"] == "沙良さん"
    assert one(names, "ソラさん")["said"] == "ソラさん"
    assert one(names, "マガベが来た")["fixed"] == [] and one(names, "マッカベが来た")["fixed"] == []


def test_a_name_that_is_right_needs_no_fix(names):
    line = one(names, "真壁さんと青波の紬ちゃん", "")
    assert line["fixed"] == [] and set(line["names"]) == {"真壁ひなた", "県立青波女子学園", "折戸紬"}


def test_the_longest_name_wins(names):
    assert one(names, "マカベヒナタ")["fixed"] == [["マカベヒナタ", "真壁ひなた"]]


def test_both_transcripts_are_put_right(names):
    line = one(names, "真部さん、間壁さん", "マカベさん")
    assert (line["said"], line["heard"]) == ("真壁さん、真壁さん", "真壁さん")
    assert line["names"] == ["真壁ひなた"] and len(line["fixed"]) == 3
    assert one(names, "ノエールさんとマカベさんとオリト")["said"] == "ノエルさんと真壁さんと折戸"     # each of another length


def test_a_spelling_is_known_once_it_was_a_name(names):
    assert one(names, "紗羅で")["fixed"] == []
    assert one(names, "紗羅で", "", ("紗羅ちゃん", ""))["fixed"] == [["紗羅", "沙良"]]
    assert one(names, "日向で", "", ("日向さん", ""))["fixed"] == [], "a common word stays one"


def test_a_word_of_the_user_may_be_heard_less_exactly(bangumi, monkeypatch):
    monkeypatch.setattr(n, "_analyse", windows)
    monkeypatch.setattr(n.subtitle_words, "entries", lambda show: [dict(ja="ギルダ", zh="吉尔达", read="")])
    names = n.cast(bangumi, None, "a show")
    assert one(names, "キルダ!")["said"] == "ギルダ!"
    assert one(names, "ピンダ!")["said"] == "ピンダ!"


def test_a_short_word_of_the_user_is_not_a_piece_of_another(names):
    names = n.with_words(names, [dict(ja="はな", zh="小花", read="")])
    assert one(names, "はなし!")["names"] == [] and one(names, "はな、来た")["names"] == ["はな"]


def test_a_name_in_latin_letters_keeps_its_space(names):
    words = [dict(ja="John Doe", zh="约翰·多伊", read=""), dict(ja="真壁 ひなた", zh="真壁阳向", read="")]
    names = n.with_words([*names, n._entry("John Doe", "约翰")], words)
    assert [(x["ja"], x["zh"]) for x in names[:2]] == [("John Doe", "约翰·多伊"), ("真壁ひなた", "真壁阳向")]
    assert [x["ja"] for x in names].count("John Doe") == 1 and one(names, "John Doe!")["names"] == ["John Doe"]


def test_common_words_together_have_to_sound_like_a_term_of_the_user(bangumi, monkeypatch):
    """A name of Bangumi's may be a syllable off there. Nobody is called by a term, so nothing else would give it away."""
    monkeypatch.setattr(n, "_analyse", windows)
    monkeypatch.setattr(n.subtitle_words, "entries", lambda show: [dict(ja="皿波式", zh="皿波式", read="さらなみしき")])
    names = n.cast(bangumi, None, "a show")
    assert one(names, "皿並式だ")["said"] == "皿波式だ"
    assert one(names, "皿身式だ") == dict(said="皿身式だ", heard="", fixed=[], maybe=[], names=[])


def test_without_windows_only_kana_is_compared(names, monkeypatch):
    monkeypatch.setattr(n, "_analyse", lambda texts: {})
    line = one(names, "マカベさんと真部さんを", "真壁さん")
    assert line["said"] == "真壁さんと真部さんを" and line["names"] == ["真壁ひなた"]
    assert one(names, "マガベが来た")["fixed"] == [], "only what is exact"


def test_nothing_to_do(names):
    assert n.correct([], names) == []
    assert n.correct([("真部さん", "")], []) == [dict(said="真部さん", heard="", fixed=[], maybe=[], names=[])]


def test_two_syllables_heard_as_one():
    def far(a, b):
        return n._far(n._morae(a), n._morae(b), 1.5)
    assert far("ちおこ", "ちょこ") == far("ちょこ", "ちおこ") == .2 and far("ちあこ", "ちょこ") > 1


# -- the process that reads ---------------------------------------------------

def test_windows_reads():
    probe = "[Windows.Globalization.JapanesePhoneticAnalyzer, Windows.Globalization, ContentType=WindowsRuntime]::GetWords('a')"
    if not shutil.which("powershell") or subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", probe],
                                                         capture_output=True, creationflags=n.FLAGS).returncode:
        pytest.skip("no Japanese readings on this computer")
    texts = ["駅に行く。", 'a "$x"\t`n\n駅', "駅"*200]
    got = n._analyse(texts)
    assert ("駅", "えき", True, "word") in got[texts[0]] and got[texts[0]][1][2] is False
    assert all("".join(w for w, *_ in got[t]) == t for t in got) and texts[2] in got


def test_one_process_reads_an_episode(monkeypatch):
    runs = []
    def run(command, input, **more):
        runs.append((command, more))
        texts = json.loads(input)
        assert all(len(t) <= 100 for t in texts)
        return SimpleNamespace(stdout=json.dumps([f"{'od' if t == 'odd' else t}\tヨミ\t1\tword" for t in texts]).encode())
    monkeypatch.setattr(n.subprocess, "run", run)
    got = n._analyse(["真壁", "あ"*200, "odd"])
    assert got == {"真壁": [("真壁", "よみ", True, "word")], "あ"*200: [("あ"*k, "よみ", True, "word") for k in (90, 90, 20)]}
    (command, more), = runs
    assert command[0] == "powershell" and more["creationflags"] == n.FLAGS and more["timeout"]


@pytest.mark.parametrize("fault", [FileNotFoundError("powershell"), subprocess.TimeoutExpired("powershell", 120),
                                   subprocess.CalledProcessError(1, "powershell")])
def test_no_readings_are_no_failure(monkeypatch, fault):
    def run(*a, **k):
        raise fault
    monkeypatch.setattr(n.subprocess, "run", run)
    assert n._analyse(["真壁"]) == {}


# -- what the translator gets -------------------------------------------------

def test_the_recogniser_is_told_schools_first(names):
    assert n.hint(names).startswith("県立青波女子学園、北嶺高校、リスさんチーム、真壁ひなた、")
    assert n.hint(names, most=12).startswith("県立青波女子学園。はい") and n.hint([]).startswith("はい")


def test_the_names_a_dialogue_needs(names):
    lines = n.correct([("ノエルさん、日向で", "")], names)
    assert n.about(names, lines, "zh-Hans") == {
        "ノエル": "诺埃尔", "真壁ひなた (まかべひなた)": "真壁日向", "県立青波女子学園 (あおなみじょしがくえん)": "县立青波女子学园",
        "北嶺高校": "北岭高中", "リスさんチーム": "松鼠队"}
    assert list(n.about(names, lines, "zh-Hans", most=1)) == ["ノエル"]
    assert n.about(names, lines, "en")["ノエル"] == "Noelle"


def test_a_surname_may_be_anybodys_of_the_family(names):
    sister = next(x for x in names if x["ja"] == "薄井沙良")
    names = [*names, sister | dict(ja="薄井玄", short=["薄井", "玄"], read=[], zh="薄井玄", sound={})]
    assert {"薄井沙良 (うすいさら)", "薄井玄"} <= set(n.about(names, n.correct([("薄井さん", "")], names), "zh-Hans"))
    assert "薄井玄" not in n.about(names, n.correct([("薄井沙良さん", "")], names), "zh-Hans")


@pytest.mark.parametrize("shown, left", [("真壁日向来了。", []), ("日向来了。", []), ("真壁同学来了。", []),
                                         ("他来了。", [("真壁ひなた", "真壁日向")])])
def test_what_a_translation_leaves_out(names, shown, left):
    assert n.lacks(shown, one(names, "真部さん"), names, "zh-Hans") == left


def test_what_an_english_translation_leaves_out(names):
    line = one(names, "青波のマカベさん")
    assert n.lacks("Makabe from Aonami.", line, names, "en") == []
    assert n.lacks("Makabe from the academy.", line, names, "en") == [("県立青波女子学園", "Aonami Girls' Academy")]


def test_a_machine_is_not_asked_for_by_its_type(names):
    line = one(names, "ガンバルガーだ")
    assert line["names"] == ["二式装甲車ガンバルガー"] and n.lacks("是它！", line, names, "zh-Hans") == []


def test_names_are_counted(names):
    rows = [dict(said="真部さん", heard="", names=["真壁ひなた"]), dict(said="真壁さん、ノエル", heard="ノエル"),
            dict(said="はい", heard=None)]
    assert n.uses(names, rows) == {"真壁ひなた": 2, "ノエル": 1}
    # a word that was added after the row was written is not noted in it
    assert n.uses(n.with_words([], [dict(ja="はい", zh="好", read="")]), [rows[2], dict(said="はい", heard="", names=[])]) == {"はい": 2}
