"""Tests: the subtitle desk draws itself and answers the rest of the page, and its word list keeps what is typed.

Needs node on PATH, otherwise skipped. static/subtitles.js runs as shipped, with just enough of a page around it.
"""
import json
from pathlib import Path
import re
import shutil
import subprocess

import pytest

DESK = Path(__file__).with_name("static") / "subtitles.js"
NODE = shutil.which("node")
ESC = re.search(r"^const (esc = .*)$", DESK.with_name("index.html").read_text("utf-8"), re.M)[1]

PAGE = r"""
let html = "", drawn = 0, tick = null, active = null, held = null, jobs = %JOBS%, list = %LIST%, saved = null;
const parts = new Map(), asked = [];
// one stand-in for each selector, until the frame around it is drawn again
const stand = () => ({dataset: {}, value: "", textContent: "", innerHTML: "", scrollTop: 0, marks: {},
  setAttribute(k, v) { this.marks[k] = v; }, removeAttribute(k) { delete this.marks[k]; }, select() {},
  focus() { active = this; }, classList: {toggle() {}}});
const all = () => html + [...parts.values()].map(p => p.innerHTML).join("");
const desk = {open: true, close() { this.open = false; this.onclose(); }, setAttribute() {}, querySelectorAll: () => [],
  get innerHTML() { return html; }, set innerHTML(v) { html = v; drawn++; parts.clear(); },
  querySelector(what) {
    const last = what.match(/[\w-]+(="[^"]*")?(?=\]?$)/)[0];
    if (!parts.has(what) && !all().includes(last)) return null;
    if (!parts.has(what)) parts.set(what, Object.assign(stand(), {name: what.match(/name="(\w+)"/)?.[1]}));
    return parts.get(what);
  }};
const count = stand();
globalThis.window = globalThis;
globalThis.location = {search: ""};
globalThis.CSS = {escape: s => s};
globalThis.document = {createElement: () => desk, body: {append() {}}, hidden: false, get activeElement() { return active || stand(); },
                       getElementById: () => count, querySelectorAll: () => []};
globalThis.lang = "%LANG%";
globalThis.%ESC%
globalThis.renderCards = globalThis.sfx = () => {};
globalThis.setTimeout = f => { tick = f; };
globalThis.fetch = async (url, o) => {
  if (!url.startsWith("/api/subtitles/words")) return {ok: true, json: async () => ({scan: "ok", paused: false, jobs})};
  asked.push(o.body ? JSON.parse(o.body) : url);
  if (o.body && o.headers["X-Subtitles"] !== "1") return {ok: false, status: 403};
  if (!o.body) await held;
  const answer = o.body ? saved : list;
  return typeof answer === "number" ? {ok: false, status: answer} : {ok: true, status: 200, json: async () => answer};
};
const rest = () => new Promise(r => setImmediate(() => setImmediate(r)));
const press = data => desk.onclick({target: {closest: () => ({dataset: data, hasAttribute: k => k.slice(5) in data})}});
const part = name => desk.querySelector(`[data-part="${name}"]`);
const field = name => desk.querySelector(`.sub-entry [name="${name}"]`);
const open = async () => { await press({action: "words", id: "1", show: "2026.10/A"}); await rest(); };
const enter = async () => { active = field("zh"); await desk.onsubmit({preventDefault() {}}); };
const form = () => ({ja: field("ja").value, zh: field("zh").value, read: field("read").value, said: part("said").textContent,
                     mode: part("mode").textContent, put: part("put").textContent});
require(%DESK%);
(async () => {
  await rest();
  const out = {all: count.textContent, sign: subtitleSign(), own: subtitleWords("2026.10/A", 1), html};
  %STEPS%
  console.log(JSON.stringify(out));
})();
"""

pytestmark = pytest.mark.skipif(not NODE, reason="node is not installed")


def draw(jobs, lang="zh", steps="", words=None):
    script = PAGE.replace("%STEPS%", steps).replace("%ESC%", ESC)
    for name, value in (("%JOBS%", jobs), ("%LIST%", words), ("%DESK%", str(DESK))):
        script = script.replace(name, json.dumps(value))
    run = subprocess.run([NODE, "-"], input=script.replace("%LANG%", lang).encode(), capture_output=True, timeout=30)
    assert run.returncode == 0, run.stderr.decode("utf-8", "replace")
    return json.loads(run.stdout.decode("utf-8"))


def job(i, state, **more):
    return dict(id=i, show="A", cour="2026.10", bgm_id=1, file=f"{i}.mkv", state=state, lang=None, error=None,
                progress=0, stage=None, redo=False, reuse=False) | more


def test_desk_with_every_state():
    jobs = [job(1, "done"), job(2, "done", error="speech"), job(3, "listening", progress=24, stage="second"),
            job(4, "queued"), job(5, "ready"), job(6, "missing"), job(7, "failed", error="speech"), job(8, "skipped"),
            job(9, "done", bgm_id=2)]
    seen = draw(jobs)
    assert seen["all"] == "正在生成 3 集，当前 24%，2 集待处理，3 集已生成" and seen["sign"] == "5"
    assert seen["own"] == "正在生成 3 集，当前 24%，2 集待处理，2 集已生成"
    assert seen["html"].count('data-action="again"') == 3 and "正在复听" in seen["html"]
    assert "听写稿" not in seen["html"] and seen["html"].count(">重新生成<") == 3
    assert draw(jobs, "en")["all"] == "generating 3, now 24%, 2 pending, 3 done"


def test_desk_with_nothing_to_do():
    assert draw([])["all"] == "" and "目前没有需要补字幕的集数" in draw([])["html"]
    assert 'data-action="again_all"' in draw([job(1, "done"), job(2, "done")])["html"]


@pytest.mark.parametrize("lang,names,uses,anew,every,some", [
    ("zh", "正在核对名字", "沿用留下的听写稿", "重新翻译", "已完成的 2 集都重新翻译", "已完成的 2 集都重新生成"),
    ("en", "Checking the names", "uses the kept transcript", "Translate again",
     "Translate all 2 finished again", "Redo all 2 finished")])
def test_stages_and_kept_transcripts(lang, names, uses, anew, every, some):
    html = draw([job(1, "translating", stage="names"), job(2, "translating", redo=True, reuse=True),
                 job(3, "queued", redo=True, reuse=True)], lang)["html"]
    assert names in html and html.count(uses) == 2 and anew not in html
    html = draw([job(1, "done", reuse=True), job(2, "done", reuse=True)], lang)["html"]
    assert html.count(f">{anew}<") == 2 and every in html and html.count("sub-aside") == 1 and uses not in html
    html = draw([job(1, "done", reuse=True), job(2, "done")], lang)["html"]
    assert html.count(f">{anew}<") == 1 and some in html


# -- the word list ------------------------------------------------------------

LIST = dict(words=[dict(ja="ダミー", zh="假人", read="だみー", lines=3), dict(ja="見本", zh="样本", read="", lines=0)],
            names=[dict(ja="仮名山", zh="假名山", kind="group", lines=12), dict(ja="例文", zh="", kind="person", lines=1)])
NONE = dict(words=[], names=[])
SHOW = 'out.frame = html; out.own = part("own").innerHTML; out.found = part("found").innerHTML; out.asked = asked;'


def test_every_show_has_the_key():
    html = draw([job(1, "done"), job(2, "missing", show='B "<i>"')])["html"]
    assert html.count('data-action="words"') == 2 and ">词表</button>" in html
    assert 'data-show="2026.10/B &quot;&lt;i&gt;&quot;"' in html and "<i>\"" not in html
    assert ">Names</button>" in draw([job(1, "done")], "en")["html"]


@pytest.mark.parametrize("lang,says", [
    ("zh", ("改动从下次生成或重新生成中文字幕起生效", "用在 3 句", "还没用到", "用在 12 句", "用在 1 句", "没有中文名", "团体", "修改", "删除")),
    ("en", ("Changes apply the next time", "in 3 lines", "not used yet", "in 12 lines", "in 1 line<", "No Chinese name", "Group",
            "Edit", "Remove"))])
def test_list_with_names(lang, says):
    seen = draw([job(1, "done")], lang, "await open();" + SHOW, LIST)
    assert seen["asked"] == ["/api/subtitles/words?show=2026.10%2FA"]
    page = seen["frame"] + seen["own"] + seen["found"]
    assert all(text in page for text in says)
    assert "<ruby>ダミー<rt>だみー</rt></ruby>" in seen["own"] and "样本" in seen["own"] and "假名山" in seen["found"]
    # one's own first, then the row to write in, then Bangumi's
    assert seen["frame"].index('data-part="own"') < seen["frame"].index("<form") < seen["frame"].index('data-part="found"')
    assert seen["frame"].count("<label>") == 3
    if lang == "en":
        assert not re.search("[一-鿿]", re.sub("假人|样本|見本|假名山|仮名山|例文", "", page))


def test_empty_list():
    seen = draw([job(1, "done")], "zh", "await open();" + SHOW, NONE)
    assert "还没有自己定的译名" in seen["own"] and "会列在这里" in seen["found"] and "<li>" not in seen["own"] + seen["found"]


def test_list_that_cannot_be_read():
    seen = draw([job(1, "done")], "zh", "await open();" + SHOW + f"list = {json.dumps(LIST)}; await press({{reread: ''}});"
                "await rest(); out.again = part('own').innerHTML;", 500)
    assert "词表没读出来" in seen["own"] and "data-reread" in seen["own"] and seen["found"] == "" and "假人" in seen["again"]


def test_names_are_escaped():
    bad = '<img src=x onerror="a()">'
    seen = draw([job(1, "done")], "zh", "await open();" + SHOW, dict(
        words=[dict(ja=bad, zh=bad, read=bad, lines=1)], names=[dict(ja=bad, zh=bad, kind="person", lines=1)]))
    assert "<img" not in seen["own"] + seen["found"] and 'onerror="' not in seen["own"] + seen["found"]
    assert (seen["own"] + seen["found"]).count("&lt;img") == 7


def test_typing_survives_a_poll():
    """The queue changes under the open list: nothing in the list is drawn again, and the queue is up to date behind it."""
    seen = draw([job(1, "done")], "zh", """
        await open();
        const ja = field("ja"), before = drawn;
        ja.value = "見"; ja.focus(); part("own").scrollTop = 7;
        jobs = [...jobs, {...jobs[0], id: 2, file: "new.mkv", state: "listening", progress: 5}];
        await tick(); await tick();
        out.same = field("ja") === ja && ja.value === "見" && active === ja && drawn === before && part("own").scrollTop === 7;
        out.count = count.textContent;
        await press({leave: ""});
        out.back = html; out.key = active === desk.querySelector('[data-action="words"][data-show="2026.10/A"]');""", LIST)
    assert seen["same"] and "当前 5%" in seen["count"] and "new.mkv" in seen["back"] and "<form" not in seen["back"] and seen["key"]


def test_escape_leaves_the_list_first():
    seen = draw([job(1, "done")], "zh", """
        let kept = 0;
        const escape = () => desk.oncancel({preventDefault() { kept++; }});
        await open(); escape();
        out.first = [kept, html.includes("<form")];
        escape();
        out.second = kept;""", LIST)
    assert seen["first"] == [1, False] and seen["second"] == 1


def test_the_desk_opens_on_the_queue_again():
    assert "<form" not in draw([job(1, "done")], "zh", """
        desk.showModal = () => { desk.open = true; };
        await open(); desk.close(); await openSubtitles(); await rest(); out.html = html;""", LIST)["html"]


def test_a_slow_first_answer_does_not_hide_what_was_saved():
    seen = draw([job(1, "done")], "zh", f"""
        let go;
        held = new Promise(r => {{ go = r; }});
        await open();
        field("ja").value = "空欄"; field("zh").value = "空栏";
        saved = {json.dumps(dict(words=[dict(ja="空欄", zh="空栏", read="", lines=0)], names=[]))};
        await enter();
        go(); await rest();
        out.own = part("own").innerHTML;""", NONE)
    assert "空栏" in seen["own"]


def test_an_answer_for_a_list_that_was_left_is_dropped():
    seen = draw([job(1, "done")], "zh", """
        let go;
        held = new Promise(r => { go = r; });
        await open(); await press({leave: ""});
        go(); await rest();
        out.html = html;""", LIST)
    assert "<form" not in seen["html"] and "1.mkv" in seen["html"]


def test_one_save_at_a_time():
    seen = draw([job(1, "done")], "zh", f"""
        await open();
        field("ja").value = "空欄"; field("zh").value = "空栏";
        saved = {json.dumps(LIST)};
        await Promise.all([enter(), enter(), press({{remove: "0"}})]);
        out.asked = asked.length - 1;""", LIST)
    assert seen["asked"] == 1


def test_saving():
    new = dict(words=[dict(ja="空欄", zh="空栏", read="", lines=0)], names=[])
    seen = draw([job(1, "done")], "zh", f"""
        await open();
        field("ja").value = " 空欄\t 一 "; field("zh").value = "空栏";
        saved = {json.dumps(new)};
        const going = enter();
        out.during = [part("fields").disabled, part("said").textContent];
        await going;
        out.after = form(); out.own = part("own").innerHTML; out.next = active === field("ja"); out.on = part("fields").disabled;
        out.asked = asked.slice(1);""", LIST)
    assert seen["during"] == [True, "正在保存…"] and seen["on"] is False
    assert seen["asked"] == [dict(show="2026.10/A", ja="空欄 一", zh="空栏", read="", was="")]
    assert seen["after"] == dict(ja="", zh="", read="", said="已保存。", mode="添一条译名", put="添加")
    assert "空栏" in seen["own"] and seen["next"]


@pytest.mark.parametrize("lang,status,says", [("zh", 500, "没存上"), ("en", 403, "Couldn't save"), ("zh", 409, "已经满了"),
                                              ("zh", 400, "最多 60 个字")])
def test_a_failed_save_says_so_and_keeps_the_text(lang, status, says):
    seen = draw([job(1, "done")], lang, f"""
        await open();
        field("ja").value = "空欄"; field("zh").value = "空栏";
        saved = {status};
        await enter();
        out.after = form(); out.own = part("own").innerHTML; out.stay = active === field("zh");""", LIST)
    assert says in seen["after"]["said"] and seen["after"]["ja"] == "空欄" and seen["after"]["zh"] == "空栏"
    assert "假人" in seen["own"] and seen["stay"]


def test_what_cannot_be_saved_is_not_sent():
    seen = draw([job(1, "done")], "zh", """
        await open();
        out.said = [];
        for (const [ja, zh, read] of [["", "空栏", ""], ["空欄", " ", ""], ["空欄", "空栏", "kuuran"]]) {
          field("ja").value = ja; field("zh").value = zh; field("read").value = read;
          await enter();
          out.said.push([part("said").textContent, ["ja", "zh", "read"].filter(k => field(k).marks["aria-invalid"]).pop()]);
          for (const k of ["ja", "zh", "read"]) desk.oninput({target: field(k)});
        }
        out.asked = asked.length;""", LIST)
    assert seen["said"] == [["日文和中文都要填。", "ja"], ["日文和中文都要填。", "zh"], ["读音要写成假名。", "read"]] and seen["asked"] == 1


def test_taking_over_editing_and_removing():
    seen = draw([job(1, "done")], "zh", f"""
        await open();
        saved = {json.dumps(LIST)};
        await press({{take: "0"}});
        out.taken = form(); out.at = active === field("zh");
        await press({{edit: "0"}});
        out.edited = form();
        field("ja").value = "ダミ";
        await enter();
        await press({{take: "1"}}); await press({{drop: ""}});
        out.dropped = form();
        await press({{remove: "1"}});
        out.removed = part("said").textContent;
        out.near = active === desk.querySelector('[data-remove="1"]');
        await press({{edit: "1"}}); await press({{remove: "1"}});
        out.emptied = form().ja; out.asked = asked.slice(1, 3);""", LIST)
    assert seen["taken"] == dict(ja="仮名山", zh="假名山", read="", said="", mode="改「仮名山」", put="保存") and seen["at"]
    assert seen["edited"]["ja"] == "ダミー" and seen["edited"]["read"] == "だみー"
    assert seen["dropped"]["ja"] == "" and seen["dropped"]["put"] == "添加" and seen["removed"] == "已删除。"
    assert seen["near"] and seen["emptied"] == ""
    assert seen["asked"] == [dict(show="2026.10/A", ja="ダミ", zh="假人", read="だみー", was="ダミー"),
                             dict(show="2026.10/A", ja="見本", zh="")]
