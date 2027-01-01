"""Tests: the subtitle desk draws itself and answers the rest of the page.

Needs node on PATH, otherwise skipped. static/subtitles.js runs as shipped, with just enough of a page around it.
"""
import json
from pathlib import Path
import shutil
import subprocess

import pytest

DESK = Path(__file__).with_name("static") / "subtitles.js"
NODE = shutil.which("node")

PAGE = r"""
const box = {dataset: {}, focus() {}, scrollTop: 0};
const desk = {open: true, innerHTML: "", setAttribute() {}, querySelector: () => box, querySelectorAll: () => []};
globalThis.window = globalThis;
globalThis.location = {search: ""};
globalThis.document = {createElement: () => desk, body: {append() {}}, hidden: false, activeElement: box,
                       getElementById: () => box, querySelectorAll: () => []};
globalThis.lang = "%LANG%";
globalThis.esc = String;
globalThis.renderCards = () => {};
globalThis.setTimeout = () => {};
globalThis.fetch = async () => ({ok: true, json: async () => ({scan: "ok", paused: false, jobs: %JOBS%})});
require(%DESK%);
setImmediate(() => setImmediate(() => console.log(JSON.stringify(
  {all: box.textContent, sign: subtitleSign(), own: subtitleWords("2026.10/A", 1), html: desk.innerHTML}))));
"""


def draw(jobs, lang="zh"):
    script = PAGE.replace("%LANG%", lang).replace("%JOBS%", json.dumps(jobs)).replace("%DESK%", json.dumps(str(DESK)))
    run = subprocess.run([NODE, "-"], input=script.encode(), capture_output=True, timeout=30)
    assert run.returncode == 0, run.stderr.decode("utf-8", "replace")
    return json.loads(run.stdout.decode("utf-8"))


def job(i, state, **more):
    return dict(id=i, show="A", cour="2026.10", bgm_id=1, file=f"{i}.mkv", state=state, lang=None, error=None,
                progress=0, stage=None, redo=False) | more


@pytest.mark.skipif(not NODE, reason="node is not installed")
def test_desk_with_every_state():
    jobs = [job(1, "done"), job(2, "done", error="speech"), job(3, "listening", progress=24, stage="second"),
            job(4, "queued"), job(5, "ready"), job(6, "missing"), job(7, "failed", error="speech"), job(8, "skipped"),
            job(9, "done", bgm_id=2)]
    seen = draw(jobs)
    assert seen["all"] == "正在生成 3 集，当前 24%，2 集待处理，3 集已生成" and seen["sign"] == "5"
    assert seen["own"] == "正在生成 3 集，当前 24%，2 集待处理，2 集已生成"
    assert seen["html"].count('data-action="again"') == 3 and "正在复听" in seen["html"]
    assert draw(jobs, "en")["all"] == "generating 3, now 24%, 2 pending, 3 done"


@pytest.mark.skipif(not NODE, reason="node is not installed")
def test_desk_with_nothing_to_do():
    assert draw([])["all"] == "" and "目前没有需要补字幕的集数" in draw([])["html"]
    assert 'data-action="again_all"' in draw([job(1, "done"), job(2, "done")])["html"]
