"""Local-model second opinion for the calls the rules cannot settle alone.

Two questions go to the model, each asked once and cached:

  * show:<bgm_id>   what kind of release is this show: a movie, a season put out
                    all at once, a season split into drops, or a weekly run?
  * release:<hash>  what does this torrent carry: which subtitles, and is it a
                    single episode, a season pack or a movie?

The sync loop never waits for an answer. It queues a question and keeps
behaving as before; a worker thread in the watch daemon drains the queue and
the next pass reads the verdict. The model runs on the graphics card, except
while a game is running: then it runs on the CPU alone (num_gpu 0), slower but
leaving the card's ~22 GB to the game. It holds off only while Ollama is
unreachable.

This module knows nothing about bgm, mikan or qB. anime_rss passes in the
evidence builder, so the module stays importable from tests and from webui
without dragging the daemon in.
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any, Callable

HERE = Path(__file__).parent
VERDICTS_PATH = HERE / "llm_verdicts.json"
QUEUE_PATH = HERE / "llm_queue.json"

DEFAULTS: dict[str, Any] = {
    "enabled": True,
    "base_url": "http://127.0.0.1:11434",
    "model": "qwen4:35b-a3b",
    "think": True,
    "num_ctx": 8192,
    # Long enough that a batch of questions shares one load (~1-2 min), short
    # enough that the card is free again soon after the queue empties.
    "keep_alive": "2m",
    "timeout_s": 900,
    "min_confidence": 0.7,
    # A process whose executable sits under one of these is a game.
    "game_markers": ["\\steamapps\\common\\", "\\epic games\\", "\\gog galaxy\\games\\"],
    # ... unless its path also contains one of these.
    "game_ignore": ["wallpaper_engine", "\\epic games\\launcher\\",
                    "\\epic games\\epic online services\\"],
    "poll_s": 60,
}

SHOW_KINDS = ("movie", "one_shot_season", "split", "weekly", "unknown")
SUBS = ("simplified", "traditional", "both", "none", "unknown")
PACKS = ("single", "season", "movie", "batch", "unknown")

_lock = threading.RLock()


def settings(config: dict | None = None) -> dict:
    out = dict(DEFAULTS)
    out.update((config or {}).get("llm") or {})
    return out


# --------------------------------------------------------------------------- #
# Store
# --------------------------------------------------------------------------- #
def _read(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def _write(path: Path, data: dict) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def verdict(key: str, min_confidence: float | None = None) -> dict | None:
    """The cached verdict for a key, or None when there is none worth acting on."""
    with _lock:
        v = _read(VERDICTS_PATH).get(key)
    if not v or v.get("error"):
        return None
    floor = DEFAULTS["min_confidence"] if min_confidence is None else min_confidence
    if float(v.get("confidence") or 0) < floor:
        return None
    return v


def answer(key: str) -> dict | None:
    """The stored answer whatever its confidence; None if unasked or failed.

    has_verdict counts a low-confidence answer as answered, so it is never asked
    again. Callers that wait on verdict() use this to stop waiting.
    """
    with _lock:
        v = _read(VERDICTS_PATH).get(key)
    if not v or v.get("error"):
        return None
    return v


ERROR_RETRY_S = 6 * 3600


def has_verdict(key: str) -> bool:
    """Answered, or failed recently enough that asking again would fail again."""
    with _lock:
        v = _read(VERDICTS_PATH).get(key)
    if not v:
        return False
    if v.get("error"):
        return time.time() - float(v.get("at") or 0) < ERROR_RETRY_S
    return True


def enqueue(key: str, item: dict) -> bool:
    """Queue a question unless it is already queued or answered. True if added."""
    with _lock:
        if has_verdict(key):
            return False
        q = _read(QUEUE_PATH)
        if key in q:
            return False
        q[key] = dict(item, queued_at=int(time.time()))
        _write(QUEUE_PATH, q)
    return True


def pending() -> dict:
    with _lock:
        return _read(QUEUE_PATH)


def _finish(key: str, result: dict) -> None:
    with _lock:
        v = _read(VERDICTS_PATH)
        v[key] = result
        _write(VERDICTS_PATH, v)
        q = _read(QUEUE_PATH)
        q.pop(key, None)
        _write(QUEUE_PATH, q)


# --------------------------------------------------------------------------- #
# When the card is someone else's
# --------------------------------------------------------------------------- #
def running_game(cfg: dict | None = None) -> str | None:
    """Name of a running game's executable, or None."""
    cfg = cfg or DEFAULTS
    try:
        import psutil
    except ImportError:
        return None
    marks = [m.lower() for m in cfg["game_markers"]]
    ignore = [m.lower() for m in cfg["game_ignore"]]
    for p in psutil.process_iter(["exe"]):
        exe = (p.info.get("exe") or "").lower()
        if exe and any(m in exe for m in marks) and not any(i in exe for i in ignore):
            return Path(exe).name
    return None


def ollama_up(cfg: dict) -> bool:
    try:
        with urllib.request.urlopen(cfg["base_url"].rstrip("/") + "/api/version", timeout=5):
            return True
    except Exception:  # noqa: BLE001
        return False


# --------------------------------------------------------------------------- #
# Asking
# --------------------------------------------------------------------------- #
SHOW_SYSTEM = (
    "你替一个番剧自动下载程序判断一部番是怎么放出的。只依据给出的证据，不要凭记忆补充。"
    "kind 关心的是该怎么下载，不是作品的正式分类。kind 取值：movie（只有一集、一次放出的作品："
    "剧场版、电影，也包括单独上映或发售的一集 OVA、特别篇）；one_shot_season（整季在同一天全部上线）；"
    "split（整季分成几批上线，每批一次放出好几集）；weekly（按周逐集播出）；unknown（证据不足）。"
    "facts 里的数字是程序算好的，可以直接信。mikan_titles 是字幕组发布的标题："
    "全是 01-12 之类的合集说明只有整包；逐集编号说明在周更。两类证据冲突时说明冲突并降低 confidence。"
    "reason 用中文，不超过 60 字。"
)
SHOW_SCHEMA = {
    "type": "object", "required": ["kind", "confidence", "reason"],
    "properties": {"kind": {"type": "string", "enum": list(SHOW_KINDS)},
                   "confidence": {"type": "number"}, "reason": {"type": "string"}},
}
RELEASE_SYSTEM = (
    "你替一个番剧自动下载程序判断一个种子的内容。只依据给出的证据。"
    "subs：simplified（只有简体中文字幕）、traditional（只有繁体）、both（简繁都有）、"
    "none（没有中文字幕，例如 Netflix 原版或生肉）、unknown（看不出来）。"
    "简、简体、CHS、SC、GB、zh-Hans、JPSC 都表示简体；繁、CHT、TC、BIG5、zh-Hant、JPTC 表示繁体；"
    "Baha（巴哈姆特）自带繁体，CR 通常带简繁。NF / AMZN WEB-DL 而且标题没写中文的多半是 none。"
    "pack：single（单集）、season（一整季的合集）、movie（电影）、batch（跨季的大合集）、unknown。"
    "种子名可能丢了标题里的字幕说明，以 mikan_title 和文件名为准。reason 用中文，不超过 60 字。"
)
RELEASE_SCHEMA = {
    "type": "object", "required": ["subs", "pack", "confidence", "reason"],
    "properties": {"subs": {"type": "string", "enum": list(SUBS)},
                   "pack": {"type": "string", "enum": list(PACKS)},
                   "episodes": {"type": "string"},
                   "confidence": {"type": "number"}, "reason": {"type": "string"}},
}


def ask(cfg: dict, system: str, evidence: dict, schema: dict) -> dict:
    body = {
        "model": cfg["model"], "stream": False, "think": bool(cfg["think"]),
        "keep_alive": cfg["keep_alive"], "format": schema,
        "options": {"num_ctx": int(cfg["num_ctx"]), "temperature": 0,
                    **({"num_gpu": int(cfg["num_gpu"])} if cfg.get("num_gpu") is not None else {})},
        "messages": [{"role": "system", "content": system},
                     {"role": "user", "content": json.dumps(evidence, ensure_ascii=False)}],
    }
    req = urllib.request.Request(cfg["base_url"].rstrip("/") + "/api/chat",
                                 json.dumps(body).encode("utf-8"),
                                 {"Content-Type": "application/json"})
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=float(cfg["timeout_s"])) as r:
        d = json.loads(r.read())
    out = json.loads(d["message"]["content"])
    out["seconds"] = round(time.time() - t0)
    out["model"] = cfg["model"]
    return out


def judge(kind: str, evidence: dict, cfg: dict) -> dict:
    if kind == "show":
        out = ask(cfg, SHOW_SYSTEM, evidence, SHOW_SCHEMA)
        if out.get("kind") not in SHOW_KINDS:
            out["kind"] = "unknown"
    else:
        out = ask(cfg, RELEASE_SYSTEM, evidence, RELEASE_SCHEMA)
        out["subs"] = out.get("subs") if out.get("subs") in SUBS else "unknown"
        out["pack"] = out.get("pack") if out.get("pack") in PACKS else "unknown"
    try:
        out["confidence"] = max(0.0, min(1.0, float(out.get("confidence") or 0)))
    except (TypeError, ValueError):
        out["confidence"] = 0.0
    return out


# --------------------------------------------------------------------------- #
# Worker
# --------------------------------------------------------------------------- #
def drain_once(build_evidence: Callable[[str, dict], dict | None], cfg: dict,
               log: Callable[[str], None] = print) -> int:
    """Answer queued questions until the queue is empty or the card is taken.

    Returns how many were answered. A question whose evidence cannot be built
    is dropped from the queue (the next pass will queue it again if it still
    matters); a model failure is recorded so it is not retried every minute.
    """
    done = 0
    announced = None
    for key, item in list(pending().items()):
        game = running_game(cfg)
        run_cfg = dict(cfg, num_gpu=0) if game else cfg
        if game and announced != game:
            log(f"# llm: {game} 在运行，改用 CPU 判断（不占显卡）")
            announced = game
        if not ollama_up(cfg):
            log("# llm: Ollama 无响应，推迟")
            return done
        try:
            evidence = build_evidence(key, item)
        except Exception as ex:  # noqa: BLE001
            log(f"  ! llm evidence {key}: {ex}")
            evidence = None
        if evidence is None:
            with _lock:
                q = _read(QUEUE_PATH)
                q.pop(key, None)
                _write(QUEUE_PATH, q)
            continue
        label = evidence.pop("_label", None) or item.get("label") or key
        kind = key.split(":", 1)[0]
        try:
            out = judge(kind, evidence, run_cfg)
        except Exception as ex:  # noqa: BLE001
            log(f"  ! llm {key}: {type(ex).__name__}: {ex}")
            out = {"error": f"{type(ex).__name__}: {ex}"[:300], "model": cfg["model"]}
        out["device"] = "cpu" if game else "gpu"
        out["at"] = int(time.time())
        out["label"] = label
        _finish(key, out)
        done += 1
        if "error" not in out:
            what = out.get("kind") or f"{out.get('subs')}/{out.get('pack')}"
            log(f"  llm: {label} -> {what} "
                f"({out['confidence']:.2f}, {out.get('seconds')}s) {out.get('reason', '')}")
    return done


def start_worker(build_evidence: Callable[[str, dict], dict | None], config: dict,
                 log: Callable[[str], None] = print) -> threading.Thread | None:
    cfg = settings(config)
    if not cfg["enabled"]:
        return None

    def loop() -> None:
        while True:
            try:
                if pending():
                    drain_once(build_evidence, cfg, log)
            except Exception as ex:  # noqa: BLE001
                log(f"!!! llm worker: {type(ex).__name__}: {ex}")
            time.sleep(float(cfg["poll_s"]))

    th = threading.Thread(target=loop, name="llm-judge", daemon=True)
    th.start()
    return th
