#!/usr/bin/env python3
"""Local web control panel for anime-rss-auto.

Serves a single-page dashboard (static/index.html, with its scene in
static/station) plus a small JSON API that aggregates state from bangumi.tv, mikan, qBittorrent and Jellyfin by reusing
anime_rss.py directly. Read-mostly; the only mutating actions are:

  POST /api/sync            run one sync pass in a background thread
  POST /api/grace/expire    end a show's ANi grace period early (lock next pass)
  POST /api/rule/switch     re-point an existing qB rule at another subgroup
  POST /api/unresolved/resolve  bind an unmatched show to a pasted mikan link

Run:  python webui.py          (default http://127.0.0.1:8767)
Config keys (config.local.json): webui_port, webui_host.
"""
from __future__ import annotations

import contextlib
import datetime
import html
import io
import json
import mimetypes
import os
import re
import threading
import time
import traceback
import urllib.error
import urllib.request
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import anime_rss as core
import episode_maps as maps
import subtitles
import map_api

ROOT = Path(__file__).parent
HOST = str(core.CONFIG.get("webui_host", "127.0.0.1"))
PORT = int(os.environ.get("PORT") or core.CONFIG.get("webui_port", 8767))
WATCH_LOG = ROOT / "watch.log"

# The station's scene is made of ES modules, and a browser refuses to run a module
# that is not served as JavaScript. On Windows the type comes from the registry,
# where other programs have been known to set .js to text/plain.
for _type, _ext in (("text/javascript", ".js"), ("font/woff2", ".woff2"),
                    ("image/webp", ".webp"), ("application/manifest+json", ".webmanifest")):
    mimetypes.add_type(_type, _ext)

app = FastAPI(title="anime-rss-auto control panel", docs_url=None, redoc_url=None)

# Caches that survive between polls (mikan pages are slow-ish to fetch).
_mikan_bgm: dict[int, int | None] = {}          # mikan_id -> bgm_id
_group_names: dict[int, str] = dict(core.GROUP_NAME)  # subgroup id -> display name
_scanned_mids: set[int] = set()                 # mikan ids whose page we already parsed for group names
# A subgroup id is not one group everywhere: mikan 3887 lists #203 as 桜都字幕组 while
# GROUP_NAME (seeded from the config's priority list) calls #203 Skymoon. The page being
# asked about is the authority for its own ids, so its names are kept per (mikan id,
# subgroup id) and win over the static map. Persisted so a restart does not refetch
# every page just to learn names it already learned.
GROUP_NAMES_PATH = ROOT / "group_names_cache.json"
_page_names: dict[tuple[int, int], str] = {}


def _load_page_names() -> None:
    try:
        for k, v in json.loads(GROUP_NAMES_PATH.read_text(encoding="utf-8")).items():
            mid, gid = k.split(":")
            _page_names[(int(mid), int(gid))] = v
    except Exception:  # noqa: BLE001
        pass


def _save_page_names() -> None:
    try:
        tmp = GROUP_NAMES_PATH.with_suffix(".json.tmp")
        tmp.write_text(json.dumps({f"{m}:{g}": n for (m, g), n in _page_names.items()},
                                  ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, GROUP_NAMES_PATH)
    except Exception:  # noqa: BLE001
        pass


def _same_group(page_name: str, static_name: str) -> bool:
    """Whether the static map's label for an id agrees with the page's own name."""
    low = page_name.lower()
    return any(tok.strip().lower() in low for tok in static_name.split("/") if tok.strip())


_load_page_names()


def _seed_mikan_bgm() -> None:
    """Seed mikan_id -> bgm_id from the persistent resolve cache the sync pipeline
    maintains (mikan_resolve_cache.json), so the FIRST /api/overview after a webui
    restart doesn't refetch ~15 mikan pages via rule_bgm_id (~12s cold). Reverse of
    the bgm_id -> mikan_id entries; positives only. Best-effort."""
    try:
        for skey, v in core.load_resolve_cache().items():
            mid = v.get("mikan_id")
            if mid:
                _mikan_bgm.setdefault(int(mid), int(skey))
    except Exception:  # noqa: BLE001
        pass


_seed_mikan_bgm()


# --------------------------------------------------------------------------- #
# AniList airing time + English titles (self-maintaining; bgm has neither)
# --------------------------------------------------------------------------- #
# bgm 只有放送"日期"没有"时间"，故精确到分钟的开播时刻从 AniList 取——它给的是
# 绝对 unix 时间戳（ep 放送时刻），前端按浏览器本地时区渲染。同一个查询顺带取
# 英文/罗马字名（title{english romaji}），供英文界面显示番名。按标题搜、结果落
# airing_cache.json；在看/想看同步查，其余类型由后台线程慢速补全；搜不到就回退。
AIRING_CACHE_PATH = ROOT / "airing_cache.json"
_ANILIST_URL = "https://graphql.anilist.co"
_ANILIST_Q = ("query($s:String){Media(search:$s,type:ANIME){"
              " title{english romaji} status"
              " airingSchedule(perPage:8){nodes{episode airingAt}}"
              " nextAiringEpisode{episode airingAt}"
              " startDate{year month day} endDate{year month day}}}")
# Adjacent string literals concatenate silently, so a seam that loses its space
# fuses two fields into one that doesn't exist — "episodesairingSchedule" once
# made AniList 400 every lookup for three weeks without a peep. Continuation
# lines lead with a space, and this refuses to boot if a seam ever glues two
# field names together again.
assert all(re.search("[{ ]" + _f + "[({ ]", _ANILIST_Q) for _f in
           ("title", "status", "airingSchedule", "nextAiringEpisode",
            "startDate", "endDate")), f"_ANILIST_Q lost a seam space: {_ANILIST_Q}"

# A lookup that found a broadcast time is cached forever — slots don't move. A
# lookup AniList answered with "nothing scheduled" is retried this often, since it
# schedules shows days to weeks ahead of the premiere. (A lookup AniList never
# answered isn't cached at all; see _NO_ANSWER.)
_AIR_MISS_TTL = 6 * 3600


def _load_airing_cache() -> dict:
    try:
        cache = json.loads(AIRING_CACHE_PATH.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}
    # One-time migration. Entries written before the "date" key existed carried a
    # JST-midnight fallback in `at` when AniList only knew a start date — a
    # fabricated clock time the panel printed as a real slot on the wrong local
    # weekday. Those are demoted to "time unknown" here; their `t` is long past
    # _AIR_MISS_TTL, so the next fill pass asks AniList again, and a show whose
    # slot really is 24:00 JST comes back with its real `at` plus the "date" key
    # and is never touched again. Idempotent: a migrated entry has `at` None.
    for v in cache.values():
        if isinstance(v, dict) and "date" not in v and v.get("at") and (v["at"] + 32400) % 86400 == 0:
            v["at"] = None
    return cache


_airing_write_lock = threading.Lock()


def _save_airing_cache(c: dict) -> None:
    """Merge `c` into what's on disk, newest entry per show wins, then swap the file
    in atomically. Request threads and the fill thread each work on their own copy,
    so a plain overwrite would throw away whichever finished first — and the
    read-merge-write has to be serialised or two writers still lose each other's
    entries between the read and the write."""
    with _airing_write_lock:
        try:
            merged = _load_airing_cache()
            for k, v in c.items():
                old = merged.get(k)
                if not old or v.get("t", 0) >= old.get("t", 0):
                    merged[k] = v
            tmp = AIRING_CACHE_PATH.with_suffix(AIRING_CACHE_PATH.suffix + ".tmp")
            tmp.write_text(json.dumps(merged, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp, AIRING_CACHE_PATH)
        except Exception:  # noqa: BLE001
            pass


# Consecutive AniList faults, surfaced in /api/overview. A broken query or a rate
# limit degrades every show to "time TBA" identically, so the panel needs a way to
# say "AniList is refusing me" instead of quietly claiming nothing is scheduled.
_anilist_faults = 0
_anilist_fault_kinds: set[str] = set()
_anilist_fault_lock = threading.Lock()


def _anilist_fault(kind: str, detail: str) -> None:
    """Count a fault and log the first of each kind. Systemic breakage hits every
    lookup, so one loud line beats a hundred identical ones in webui.log."""
    global _anilist_faults
    with _anilist_fault_lock:  # request threads and the fill thread both report here
        _anilist_faults += 1
        first = kind not in _anilist_fault_kinds
        _anilist_fault_kinds.add(kind)
    if first:
        print(f"! anilist {kind}: {detail}", flush=True)


def _anilist_ok() -> None:
    """AniList answered — clear the fault state so the panel warning describes now
    and not a blip an hour ago, and so a recurrence gets logged again."""
    global _anilist_faults
    with _anilist_fault_lock:
        _anilist_faults = 0
        _anilist_fault_kinds.clear()


# AniList answers roughly 30 requests a minute. A cold cache has more shows than
# that, so every lookup claims a slot from one pacer shared by the request path and
# the fill thread — otherwise the first poll after a fresh install spends its whole
# budget and gets everything else 429'd.
_ANILIST_GAP = 2.2
_anilist_gate = threading.Lock()
_anilist_next_at = 0.0


def _anilist_slot(block: bool) -> bool:
    """Claim the next request slot. The fill thread blocks until one is due; the
    request path doesn't (block=False), so a cold cache leaves the panel prompt and
    lets the background thread work through the queue instead of stalling a poll.
    The wait happens outside the lock — sleeping while holding it would make the
    non-blocking callers queue up behind the fill thread, which is the whole thing
    this is meant to avoid."""
    global _anilist_next_at
    while True:
        with _anilist_gate:
            now = time.monotonic()
            wait = _anilist_next_at - now
            if wait <= 0:
                _anilist_next_at = now + _ANILIST_GAP
                return True
            if not block:
                return False
        time.sleep(min(wait, 1.0))


def _anilist_defer(seconds: float) -> None:
    """Push the next slot out — used to honour Retry-After when we do trip the limit."""
    global _anilist_next_at
    with _anilist_gate:
        _anilist_next_at = max(_anilist_next_at, time.monotonic() + seconds)


# Returned when AniList didn't answer at all (fault, or we're pacing ourselves).
# Distinct from None, which is AniList answering "no such anime": callers may cache
# a None as a fact, but must never write down a _NO_ANSWER as one.
_NO_ANSWER = object()


def _anilist_media(search: str, block: bool = True):
    """The AniList entry best matching `search`, None if AniList has no such anime,
    or _NO_ANSWER if it never told us.

    A 404 is AniList's "no match" and is routine — bgm's Chinese titles almost never
    resolve. Everything else (rate limit, GraphQL error, network) is a fault: it gets
    reported and returned as _NO_ANSWER rather than posing as a miss, because a miss
    is written into airing_cache.json and believed until _AIR_MISS_TTL is up.
    """
    if not _anilist_slot(block):
        return _NO_ANSWER
    body = json.dumps({"query": _ANILIST_Q, "variables": {"s": search}}).encode()
    req = urllib.request.Request(
        _ANILIST_URL, data=body,
        headers={"Content-Type": "application/json", "Accept": "application/json",
                 "User-Agent": core.UA},
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as r:
            d = json.loads(r.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as ex:
        if ex.code == 404:  # AniList's "no such anime" — a healthy answer
            _anilist_ok()
            return None
        if ex.code == 429:
            retry = 60.0  # Retry-After is normally a plain seconds count; if it
            with contextlib.suppress(TypeError, ValueError):  # isn't, back off anyway
                retry = float(ex.headers.get("Retry-After") or 60)
            _anilist_defer(retry)
        _anilist_fault(f"HTTP {ex.code}", ex.read().decode("utf-8", "replace")[:300])
        return _NO_ANSWER
    except Exception as ex:  # noqa: BLE001 — network, timeout, malformed body
        _anilist_fault(type(ex).__name__, str(ex)[:300])
        return _NO_ANSWER
    if d.get("errors"):
        _anilist_fault("graphql", json.dumps(d["errors"], ensure_ascii=False)[:300])
        return _NO_ANSWER
    _anilist_ok()
    return (d.get("data") or {}).get("Media")


def _air_needs_lookup(ent: dict | None) -> bool:
    """Whether show_air_info would actually go to AniList for this cache entry:
    never looked up, written before the 'en' field existed, or a miss whose retry
    window has lapsed. Callers use this to decide what to enqueue — a miss must
    not read as "filled in" just because its keys are present with null values."""
    if not ent or "en" not in ent:
        return True
    if ent.get("at") is not None:
        return False
    if ent.get("en") is None and ent.get("q", 1) < _AIR_QUERY_REV:
        return True   # missed before the short-title fallback existed: ask again now
    # A date-only show whose start date is months past is finished: AniList is
    # not going to schedule it now, and re-asking for dozens of them every TTL
    # would spend the pacer on shows that can never gain a slot. An upcoming one
    # keeps the retry — that is what finally delivers its real slot.
    d = ent.get("date")
    if d:
        with contextlib.suppress(ValueError):
            if (datetime.date.today() - datetime.date.fromisoformat(d)).days > 90:
                return False
    return int(time.time()) - ent.get("t", 0) >= _AIR_MISS_TTL


# Bumped when the search terms change, so a miss the old terms produced is
# retried at once instead of waiting out _AIR_MISS_TTL.
_AIR_QUERY_REV = 2
# A light-novel title on bgm carries its whole subtitle, and AniList's search
# will not find 「凶乱令嬢ニア・リストン 病弱令嬢に転生した神殺しの武人の華麗なる無双録」
# while it finds 「凶乱令嬢ニア・リストン」 at once. The head before the first
# space, 〜 or full-width colon is tried when the full titles found nothing.
_TITLE_HEAD_SPLIT = re.compile(r"[\s　〜～~：]")
# A head cut off a sequel's title names the first season, which AniList will
# happily return with a broadcast time years old.
_SEQUEL_MARK = re.compile(
    r"第\s*[0-9０-９一二三四五六七八九十]+\s*[期季部章]|season|\d+(?:st|nd|rd|th)|続|[ⅡⅢⅣ]|II+|[2-9２-９]期",
    re.I)


def _title_head(title: str) -> str | None:
    if not title or _SEQUEL_MARK.search(title):
        return None
    head = _TITLE_HEAD_SPLIT.split(title.strip(), 1)[0].strip()
    return head if len(head) >= 4 and head != title.strip() else None


def show_air_info(bgm_id: int, jp: str, cn: str, cache: dict, block: bool = True) -> dict:
    """{'at': unix ts of ep1's broadcast or None, 'en': English/romaji title or None,
    'date': AniList's start date ("YYYY-MM-DD") when only a date is known, else None}.

    Cached per bgm_id in airing_cache.json. A known time is kept indefinitely; a
    miss is retried once _AIR_MISS_TTL has passed, in case AniList adds the
    schedule later — or in case it was us that was broken. A lookup AniList never
    answered is not a miss and is not written down at all.

    A start date without a time is shipped as a date, never as a timestamp: the
    old JST-midnight fallback in `at` looked like a real slot to the panel, which
    printed it as 11:00 on the previous local day, filed it in a time band and
    counted down to it. The "date" key is always present in entries this code
    writes, so _load_airing_cache can tell them from the ones it has to migrate.
    """
    key = str(bgm_id)
    now = int(time.time())
    ent = cache.get(key)
    if ent and not _air_needs_lookup(ent):
        return ent
    at = en = date = None
    found = unanswered = False
    heads = [h for h in (_title_head(jp), _title_head(cn)) if h]
    for term, is_head in [(jp, False), (cn, False)] + [(h, True) for h in heads]:
        if not term or (is_head and found):
            continue
        m = _anilist_media(term, block)
        if m is _NO_ANSWER:
            unanswered = True
            continue
        if not m:
            continue
        # A shortened title can land on an older show of the same name; only a
        # show still to air or airing now is taken from one.
        if is_head and m.get("status") not in ("RELEASING", "NOT_YET_RELEASED"):
            continue
        found = True
        title = m.get("title") or {}
        en = en or title.get("english") or title.get("romaji")
        nodes = (m.get("airingSchedule") or {}).get("nodes") or []
        ep1 = next((n for n in nodes if n.get("episode") == 1), None)
        if ep1 and ep1.get("airingAt"):
            at = int(ep1["airingAt"]); break
        nx = m.get("nextAiringEpisode")
        if nx and nx.get("airingAt"):
            at = int(nx["airingAt"]); break
        sd = m.get("startDate") or {}
        if sd.get("year") and sd.get("month") and sd.get("day"):  # a date, not a time
            date = f"{sd['year']:04d}-{sd['month']:02d}-{sd['day']:02d}"; break
    if at is None and unanswered and not found:
        # Nothing was learned, so record nothing — writing a miss here would parrot a
        # rate limit back as "this show has no broadcast time" for the whole TTL. If
        # one term did resolve, the answer stands even though the other was throttled:
        # AniList has the show and simply hasn't scheduled it (and we keep its title).
        return ent or {"at": None, "en": None, "date": None, "t": 0}
    ent = {"at": at, "en": en, "date": date, "t": now, "q": _AIR_QUERY_REV}
    cache[key] = ent
    return ent


# English titles for finished/on-hold/dropped shows are filled lazily in the
# background — doing hundreds of AniList lookups inline would stall the panel.
_title_fill_running = False
_title_fill_lock = threading.Lock()


def _start_title_fill(items: list[tuple[int, str, str]]) -> None:
    global _title_fill_running
    with _title_fill_lock:
        if _title_fill_running or not items:
            return
        _title_fill_running = True

    def run() -> None:
        global _title_fill_running
        try:
            cache = _load_airing_cache()
            for i, (bid, jp, cn) in enumerate(items):
                if _air_needs_lookup(cache.get(str(bid))):
                    show_air_info(bid, jp, cn, cache)  # blocks on the pacer
                if i % 20 == 19:
                    _save_airing_cache(cache)
            _save_airing_cache(cache)
        finally:
            _title_fill_running = False

    threading.Thread(target=run, daemon=True).start()


# 半年番/年番 classification + still-airing come from the broadcast schedule
# (first->last episode airdate). bgm is authoritative and primary; AniList is a
# fallback only when bgm has no airdates scheduled yet. Spans are cached on disk
# per bgm_id — finished shows keep their airdates forever, so the big completed
# list is a one-time fill, warmed in the background so it never blocks a request.
_SPAN_CACHE_PATH = ROOT / "episode_span_cache.json"


def _load_span_cache() -> dict:
    try:
        raw = json.loads(_SPAN_CACHE_PATH.read_text(encoding="utf-8"))
        return {int(k): v for k, v in raw.items()}
    except Exception:  # noqa: BLE001
        return {}


def _save_span_cache() -> None:
    # Atomic temp+replace: anime_rss.py shares this file (loads it into its per-pass span
    # cache), so a torn half-write here would make its next sync drop the whole span cache
    # and refetch. os.replace is atomic on NTFS, so a concurrent reader never sees a partial.
    # Entries core.bgm_episode_span flagged as "bgm didn't answer" are dropped rather
    # than written: on disk they are indistinguishable from a real empty schedule and
    # would be believed for 24h by both processes. They exist only to stop a re-ask storm.
    try:
        keep = {k: v for k, v in _span_cache.items()
                if not v.get(core._SPAN_NO_ANSWER)}
        tmp = _SPAN_CACHE_PATH.with_suffix(_SPAN_CACHE_PATH.suffix + ".tmp")
        tmp.write_text(json.dumps(keep, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, _SPAN_CACHE_PATH)
    except Exception:  # noqa: BLE001
        pass


_span_cache: dict = _load_span_cache()


def _ani_ymd(d: dict | None) -> str | None:
    if d and d.get("year") and d.get("month") and d.get("day"):
        return f"{d['year']:04d}-{d['month']:02d}-{d['day']:02d}"
    return None


# AniList's answer for the handful of shows bgm has no schedule for, kept for the
# process lifetime. Broadcast status barely moves, and without this every poll
# re-asks the same questions — which the pacer would mostly turn down, flipping the
# 半年番/年番 badge on and off between refreshes.
_ani_status: dict[int, dict] = {}


def classify_broadcast(bgm_id: int, jp: str, cn: str, fetch: bool = True) -> tuple[str | None, bool]:
    """(cour_kind, still_airing) from the broadcast schedule. bgm episode airdates
    first; AniList (status / start-end dates) fills in only when bgm has nothing
    scheduled. fetch=False consults just the warm cache — used for the large
    completed list, which is warmed by a background thread instead of inline."""
    sp = core.bgm_episode_span(bgm_id, _span_cache) if fetch else _span_cache.get(bgm_id)
    first, last = (sp or {}).get("first"), (sp or {}).get("last")
    kind = core.cour_kind(first, last)
    airing = core.still_broadcasting(last) if last else False
    if fetch and not last:  # bgm has no schedule yet -> ask AniList
        m = _ani_status.get(bgm_id)
        if not m:
            for term in (jp, cn):  # JP first: AniList 404s on Chinese titles
                if not term:
                    continue
                got = _anilist_media(term, block=False)  # request path — never stall a poll
                if got and got is not _NO_ANSWER:
                    m = _ani_status[bgm_id] = got
                    break
        if m:
            airing = (m.get("status") == "RELEASING") or bool(m.get("nextAiringEpisode"))
            kind = core.cour_kind(_ani_ymd(m.get("startDate")), _ani_ymd(m.get("endDate")))
    return kind, airing


_span_fill_running = False
_span_fill_lock = threading.Lock()


def _start_span_fill(bgm_ids: list[int]) -> None:
    """Warm the episode-span cache for shows not yet known (e.g. the completed list),
    off the request path. bgm calls, so a shorter delay than AniList is fine."""
    global _span_fill_running
    todo = [b for b in bgm_ids if b not in _span_cache]
    with _span_fill_lock:
        if _span_fill_running or not todo:
            return
        _span_fill_running = True

    def run() -> None:
        global _span_fill_running
        try:
            for i, bid in enumerate(todo):
                core.bgm_episode_span(bid, _span_cache)
                time.sleep(0.3)
                if i % 20 == 19:
                    _save_span_cache()
            _save_span_cache()
        finally:
            _span_fill_running = False

    threading.Thread(target=run, daemon=True).start()


# --------------------------------------------------------------------------- #
# Aggregation helpers
# --------------------------------------------------------------------------- #
# The panel's reads of bgm are cached here and served stale while one background
# thread refreshes them. The opening fires overview, progress and collections at
# once; each used to make its own live bgm round trip, so the curtain was only as
# fast as bgm.tv on that particular second. When bgm answered slowly or needed a
# retry (1.2s + 2.4s of backoff in http_get), overview and progress took ~4.4s
# apiece and a 2-minute-old collections cache re-fetched all five lists inside the
# boot gate, holding the curtain to ~8.3s. The data only ever moves when a mark
# changes on bgm, so a reading a poll or two old is the same reading.
_reads: dict[str, tuple[float, object]] = {}
_reads_busy: set[str] = set()
_reads_lock = threading.Lock()


def cached_read(key: str, ttl: float, fetch):
    """fetch()'s last answer, refreshed behind the request once older than ttl.

    Only a key that has never been read blocks. After that a stale answer is
    returned at once and a single background refresh replaces it; a refresh that
    fails leaves the last good answer in place, which is what the panel would
    rather show than an error during a bgm hiccup.
    """
    with _reads_lock:
        hit = _reads.get(key)
        refresh = (hit is not None and time.time() - hit[0] >= ttl
                   and key not in _reads_busy)
        if refresh:
            _reads_busy.add(key)
    if hit is None:
        val = fetch()
        with _reads_lock:
            _reads[key] = (time.time(), val)
        return val
    if refresh:
        def run() -> None:
            try:
                val = fetch()
                with _reads_lock:
                    _reads[key] = (time.time(), val)
            except Exception:  # noqa: BLE001 — keep serving the last good answer
                pass
            finally:
                with _reads_lock:
                    _reads_busy.discard(key)

        threading.Thread(target=run, daemon=True).start()
    return hit[1]


def bgm_watching_rich(user: str) -> list[dict]:
    """The user's 在看 list with cover images, shared by overview and progress.

    Both used to page through it live on every request, twice per poll.
    """
    return cached_read(f"watching:{user}", 30,
                       lambda: core.bgm_collection_subjects(user, 3))


def rule_subgroup(rdef: dict) -> tuple[int | None, int | None]:
    """(mikan_id, subgroup_id) parsed from a rule's first mikan feed URL."""
    for f in rdef.get("affectedFeeds", []):
        m = re.search(r"bangumiId=(\d+)&subgroupid=(\d+)", f)
        if m:
            return int(m.group(1)), int(m.group(2))
    return None, None


def last_sync_time() -> str | None:
    """Timestamp of the newest '=== sync @ ...' line in watch.log."""
    try:
        raw = WATCH_LOG.read_bytes()[-20000:].decode("utf-8", "replace")
        stamps = re.findall(r"=== sync @ (\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})", raw)
        return stamps[-1] if stamps else None
    except Exception:  # noqa: BLE001
        return None


def mikan_subgroups_named(mikan_id: int) -> list[dict]:
    """[{id, name}] for every subtitle group on a mikan bangumi page."""
    html_txt = core.http_get(f"{core.MIKAN}/Home/Bangumi/{mikan_id}").decode("utf-8", "replace")
    # Each group renders as <div class="subgroup-text" id="{subgroupid}"> whose
    # inner text is the display name — either plain text (raw / unnamed groups
    # like "生肉/不明字幕") or a /Home/PublishGroup/<pubid> link. The PublishGroup
    # id is NOT the subgroupid, so the name must be keyed by the block's id (the
    # real subgroupid); the old link-only regex both mismatched those and missed
    # link-less groups entirely.
    for gid, inner in re.findall(
        r'<div class="subgroup-text" id="(\d+)">(.*?)<a[^>]*class="mikan-rss"',
        html_txt, re.S,
    ):
        name = html.unescape(re.sub(r"<[^>]+>", "", inner)).strip()
        if name:
            _page_names[(mikan_id, int(gid))] = name
            _group_names.setdefault(int(gid), name)
    _save_page_names()
    ids = sorted({int(x) for x in re.findall(r"subgroupid=(\d+)", html_txt)})
    # name=None for unknown groups: the label language is the frontend's call.
    out = []
    for i in ids:
        page, static = _page_names.get((mikan_id, i)), core.GROUP_NAME.get(i)
        out.append({"id": i, "name": page or _group_names.get(i),
                    # the configured priority list means a different group by this id
                    "conflict": bool(page and static and not _same_group(page, static))})
    return out


def ensure_group_name(mikan_id: int | None, gid: int | None) -> str | None:
    """Resolve gid -> display name, fetching the mikan page once if the cache
    misses. Non-priority groups (e.g. #202) aren't seeded at startup, so the
    overview would otherwise show a bare id until the user opens the dropdown."""
    if not gid:
        return None
    if mikan_id and (mikan_id, gid) in _page_names:
        return _page_names[(mikan_id, gid)]
    if mikan_id and mikan_id not in _scanned_mids:
        try:
            mikan_subgroups_named(mikan_id)  # fills _group_names as a side effect
        except Exception:  # noqa: BLE001 — network/parse failure degrades to "#id"
            pass
        finally:
            # Mark scanned regardless so a permanently-nameless group isn't
            # re-fetched on every single poll.
            _scanned_mids.add(mikan_id)
    return _page_names.get((mikan_id, gid)) or _group_names.get(gid)


# --------------------------------------------------------------------------- #
# API
# --------------------------------------------------------------------------- #
# The last thing qBittorrent said, kept on disk: a panel started while qBittorrent is down
# still knows which shows are subscribed and what had been downloaded.
_QB_LAST_PATH = ROOT / "qb_last.json"
_QB_FIELDS = ("hash", "name", "save_path", "content_path", "progress", "state", "size")
_QB_REST = 20           # seconds to leave qBittorrent alone after it failed to answer
_qb_last: dict = {}     # {"rules": {...}, "torrents": [...]}, empty when it never answered
_qb_down_at = 0.0
_qb_saved_at = 0.0


def _qb_read() -> tuple[dict, list[dict], bool, bool]:
    """qBittorrent's rules and torrents for the read-only pages: (rules, torrents,
    answered, known).

    Without an answer these are the last ones it gave, and `known` is False when there
    are none: the page has to open and name the fault, not fail along with qBittorrent.
    Never use this for a change. Everything that writes calls core.existing_rules()
    itself and stops when that raises, because an old or empty rule list there would be
    acted on as the truth.
    """
    global _qb_last, _qb_down_at, _qb_saved_at
    if time.time() - _qb_down_at >= _QB_REST:
        try:
            # One quick knock first: core's own calls try three times, which would hold
            # the page for the better part of a minute when nothing is there.
            try:
                with urllib.request.urlopen(f"{core.QB}/api/v2/app/version", timeout=3):
                    pass
            except urllib.error.HTTPError:
                pass        # it answered, if only to refuse; the calls below decide
            torrents = core.qb_get_json("/api/v2/torrents/info")
            rules = core.existing_rules()
        except Exception:  # noqa: BLE001 — refused, frozen, or not talking to us
            _qb_down_at = time.time()
        else:
            _qb_last = {"rules": rules,
                        "torrents": [{k: t.get(k) for k in _QB_FIELDS} for t in torrents]}
            if time.time() - _qb_saved_at > 300:
                _qb_saved_at = time.time()
                _save_qb_last()
            return rules, torrents, True, True
    if not _qb_last:
        try:
            _qb_last = json.loads(_QB_LAST_PATH.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
    return _qb_last.get("rules") or {}, _qb_last.get("torrents") or [], False, bool(_qb_last)


def _save_qb_last() -> None:
    try:
        tmp = _QB_LAST_PATH.with_suffix(".tmp")
        tmp.write_text(json.dumps(_qb_last, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, _QB_LAST_PATH)
    except OSError:
        pass


_LIBRARY_FOLDER = re.compile(r"(?:^|[\\/])(\d{4}\.\d{2})[\\/]([^\\/]+)")


def library_folder(path: str | None) -> str | None:
    """How the subtitle desk names a show: 2026.10/Show, out of its save path."""
    m = _LIBRARY_FOLDER.search(path or "")
    return f"{m[1]}/{m[2]}" if m else None


@app.get("/api/overview")
def api_overview():
    user = str(core.CONFIG.get("bgm_user"))
    season_now = core.current_season()
    shows = bgm_watching_rich(user)
    # qb_ok lets the panel tell "qBittorrent is down" from "empty feed".
    rules, torrents, qb_ok, qb_known = _qb_read()
    grace = core.load_grace()
    no_mikan = _no_mikan_ids()
    manual_sources = _manual_sources(torrents)
    manual_of = _manual_torrents(torrents)
    catalog = maps.load()
    routed = maps.progress(core, torrents, catalog)
    mapped_ids = maps.ids(catalog)[0]
    map_paths = maps.folders(catalog)

    # rule name -> bgm id (mikan page fetches are cached across polls)
    rule_of: dict[int, tuple[str, dict]] = {}
    for rname, rdef in rules.items():
        bid = core.rule_bgm_id(rdef, _mikan_bgm)
        if bid:
            rule_of[bid] = (rname, rdef)

    airing_cache = _load_airing_cache()
    out_shows = []
    cur_season = core.current_season()
    for s in shows:
        season = core.season_of(s["date"])
        pinned = s["bgm_id"] in core.PIN_CURRENT_BGM_IDS
        kind, airing = classify_broadcast(s["bgm_id"], s["name"], s["name_cn"])
        is_old = core.is_manual_old_show(s["date"], s["bgm_id"], airing)
        entry = {
            "bgm_id": s["bgm_id"],
            "title": s["name_cn"] or s["name"],
            "title_jp": s["name"],
            "date": s["date"],
            "season": season,
            "pinned": pinned,
            "cour_kind": kind,
            "long_current": airing and bool(season) and season < cur_season,
            # Whether the show still has a weekly slot. airing_at is episode
            # 1's timestamp, so only a still-airing show may have that slot
            # projected forward into an upcoming broadcast.
            "airing": airing,
            "image": s["image"],
            "score": s.get("score"),
            "status": "unresolved",
            # Distinct from status: status says "no qB rule yet" (a show added
            # minutes ago is that too), this says mikan itself has nothing to
            # subscribe to, which is the case only a human can settle.
            "no_mikan": s["bgm_id"] in no_mikan,
            "manual_sources": manual_sources.get(s["bgm_id"], []),
            "rule": None,
            "grace": None,
            "torrents": [],
            "folder": None,
        }
        if is_old:
            entry["status"] = "manual"
        hit = rule_of.get(s["bgm_id"])
        if hit:
            rname, rdef = hit
            mid, gid = rule_subgroup(rdef)
            save_path = rdef.get("savePath", "")
            entry["rule"] = {
                "name": rname,
                "mikan_id": mid,
                "subgroup": gid,
                "subgroup_name": ensure_group_name(mid, gid),
                "keyword": core.custom_keyword(s["bgm_id"], gid),
            }
            entry["status"] = "subscribed"
            entry["folder"] = library_folder(save_path)
            # The panel only shows an n/m-ready summary — ship progress alone.
            norm = save_path.replace("\\", "/").rstrip("/").lower()
            for t in torrents:
                sp = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
                if sp == norm:
                    entry["torrents"].append(
                        {"progress": round(float(t.get("progress", 0)), 4)})
        if not hit and any(m.get("progress") is not None
                           for m in entry["manual_sources"]):
            # A movie or season pack taken once: its rule and feed were removed
            # on purpose (retire_one_shot_rules) and the release is in qB.
            entry["status"] = "taken"
            files = _manual_episodes(manual_of.get(s["bgm_id"], []), qb_ok)
            entry["torrents"] = [{"progress": files[n]["progress"]} for n in sorted(files)]
            entry["folder"] = next(filter(None, (library_folder(t.get("save_path"))
                                                 for t in manual_of.get(s["bgm_id"], []))), None)
        if s["bgm_id"] in mapped_ids:
            entry.update(status="subscribed", no_mikan=False, rule=None, mapped=True,
                         folder=library_folder(map_paths.get(s["bgm_id"])),
                         torrents=list(routed.get(s["bgm_id"], {}).values()))
        g = grace.get(str(s["bgm_id"]))
        if g is not None and entry["status"] not in ("subscribed", "taken"):
            entry["status"] = "grace"
            entry["grace"] = {"expires": g + core.GRACE_HOURS * 3600}
        if entry["status"] == "unresolved" and not qb_known:
            # Whether it has a rule is something only qBittorrent can say.
            entry["status"] = "unknown"
        # Reuse the span cache classify_broadcast just warmed for this show (same
        # /v0/episodes data) instead of a throwaway dict — otherwise every overview
        # re-fetches all 在看 shows' episode schedules from bgm (~3.3s -> ~0s).
        entry["premiere_date"] = core.show_premiere_date(s["bgm_id"], s["date"], _span_cache)
        air = show_air_info(s["bgm_id"], s["name"], s["name_cn"], airing_cache, block=False)
        entry["airing_at"] = air["at"]
        entry["air_date"] = air.get("date")   # AniList's date when it has no time
        entry["title_en"] = air["en"]
        out_shows.append(entry)
    _save_airing_cache(airing_cache)

    return {
        "season": season_now,
        "grace_hours": core.GRACE_HOURS,
        "qb_ok": qb_ok,
        "anilist_faults": _anilist_faults,
        "group_priority": [
            {"id": gid, "name": core.GROUP_NAME[gid]} for gid in core.PRIORITY_IDS
        ],
        "last_sync": last_sync_time(),
        "sync_running": _sync_running,
        "shows": out_shows,
    }


# bgm collection type -> stable key used by the frontend filter.
_COLL_TYPES = {3: "watching", 1: "want", 2: "done", 4: "onhold", 5: "dropped"}


def _no_mikan_ids() -> set[int]:
    """bgm ids that currently match no mikan feed — dismissed ones included.

    /api/unresolved drops dismissed entries, which is right for a banner and
    wrong for everything else. The show still has no feed and the daemon still
    warns about it every pass; dismissing only ever meant "stop shouting at me".
    It used to also mean the paste box went with it, so the one control that can
    fix the show became unreachable the moment its banner was acknowledged —
    the state stayed and the cure disappeared. The cards read this instead.
    """
    try:
        return {int(e["bgm_id"]) for e in core.load_unresolved() if e.get("bgm_id")} - maps.ids()[0]
    except Exception:  # noqa: BLE001
        return set()


def _torrent_files(h: str) -> list[dict]:
    """qB's file list for one torrent; empty when qB does not answer."""
    if not h:
        return []
    try:
        return core.qb_get_json(f"/api/v2/torrents/files?hash={h}") or []
    except Exception:  # noqa: BLE001
        return []


def _manual_sources(torrents: list[dict]) -> dict[int, list[dict]]:
    """bgm id -> the releases bound to that show by hand (manual_imports.json),
    with qB's name and progress, for the card's replace-source box."""
    imports = core.load_manual_imports()
    if not imports:
        return {}
    live = {t["hash"].lower(): t for t in torrents}
    out: dict[int, list[dict]] = {}
    for h, v in imports.items():
        if not v.get("bgm_id"):
            continue
        t = live.get(h.lower())
        out.setdefault(int(v["bgm_id"]), []).append({
            "name": (t or {}).get("name") or v.get("name") or h[:8],
            "size": (t or {}).get("size"),
            "progress": round(float((t or {}).get("progress", 0)), 4) if t else None,
        })
    return out


def _mark_no_mikan(out: dict) -> dict:
    """Stamp the live no-mikan set onto a collections payload.

    Applied outside the 2-minute cache on purpose: resolving a show by hand has
    to clear its own marks immediately, and the cached lists themselves are
    unaffected by that (same shows, same order) — only this flag moves.
    """
    ids = _no_mikan_ids()
    sources = _manual_sources(_qb_read()[1])
    n = 0
    for lst in out.get("groups", {}).values():
        for e in lst:
            e["no_mikan"] = e["bgm_id"] in ids
            e["manual_sources"] = sources.get(e["bgm_id"], [])
            n += bool(e["no_mikan"])
    out.setdefault("counts", {})["no_mikan"] = n
    return out


@app.get("/api/collections")
def api_collections():
    """All anime the user has marked on bangumi, grouped by collection type.

    Basic fields for every show; 在看/想看 additionally get a precise airing time
    (AniList) + bgm premiere date so the panel can show local-timezone premieres.
    Cached ~2 min and rebuilt behind the request once older: a rebuild fans out to
    5 bgm list calls (the 看过 history alone is several pages) + a few cached
    AniList hits, which is seconds when bgm is slow and must not sit in the boot gate.
    """
    user = str(core.CONFIG.get("bgm_user"))
    return _mark_no_mikan(cached_read(f"collections:{user}", 120,
                                      lambda: _build_collections(user)))


def _build_collections(user: str) -> dict:
    airing_cache = _load_airing_cache()
    airing_cache = _load_airing_cache()
    groups: dict[str, list] = {}
    counts: dict[str, int] = {}
    backfill: list[tuple[int, str, str]] = []
    span_backfill: list[int] = []
    cur_season = core.current_season()
    for t in (3, 1, 2, 4, 5):
        try:
            shows = core.bgm_collection_subjects(user, t)
        except Exception:  # noqa: BLE001
            shows = []
        counts[_COLL_TYPES[t]] = len(shows)
        lst = []
        for s in shows:
            cached = airing_cache.get(str(s["bgm_id"])) or {}
            season = core.season_of(s["date"])
            # 在看/想看 classify inline (few, badges must show at once); the big
            # completed/on-hold/dropped lists read the warm cache and are filled
            # in the background so they never stall this request.
            inline = t in (3, 1)
            kind, airing = classify_broadcast(s["bgm_id"], s["name"], s["name_cn"], fetch=inline)
            if not inline and s["bgm_id"] not in _span_cache:
                span_backfill.append(s["bgm_id"])
            e = {
                "bgm_id": s["bgm_id"],
                "type": _COLL_TYPES[t],
                "title": s["name_cn"] or s["name"],
                "title_jp": s["name"],
                "title_en": cached.get("en"),
                "date": s["date"],
                "season": season,
                "pinned": s["bgm_id"] in core.PIN_CURRENT_BGM_IDS,
                "cour_kind": kind,
                "long_current": airing and bool(season) and season < cur_season,
                "airing": airing,   # see /api/overview — gates slot projection
                "image": s.get("image", ""),
                "score": s.get("score"),
                "updated_at": s.get("updated_at"),
                "airing_at": None,
                "air_date": None,
                "premiere_date": None,
            }
            if inline:  # 在看/想看：只对当前/即将播的番查精确开播时间
                # Reuse the span cache classify_broadcast just warmed (0 network) rather
                # than a throwaway dict that re-fetches every inline show's schedule (~7s).
                e["premiere_date"] = core.show_premiere_date(s["bgm_id"], s["date"], _span_cache)
                air = show_air_info(s["bgm_id"], s["name"], s["name_cn"], airing_cache, block=False)
                e["airing_at"] = air["at"]
                e["air_date"] = air.get("date")
                e["title_en"] = air["en"]
            if _air_needs_lookup(airing_cache.get(str(s["bgm_id"]))):
                # Either a big-list show, or an inline one the pacer made us skip.
                backfill.append((s["bgm_id"], s["name"], s["name_cn"]))
            lst.append(e)
        groups[_COLL_TYPES[t]] = lst
    _save_airing_cache(airing_cache)
    _save_span_cache()
    _start_title_fill(backfill)
    _start_span_fill(span_backfill)
    return {"groups": groups, "counts": counts}


# --------------------------------------------------------------------------- #
# Per-episode progress: the three tracks the depth gauge is drawn from
# --------------------------------------------------------------------------- #
# /api/overview deliberately ships each torrent as {progress} and nothing else,
# which is enough for an "n of m ready" line and for nothing else. The gauge
# needs to know *which* episode each of those numbers belongs to, and it needs
# two tracks the overview never had:
#
#   aired      bgm's per-episode airdates            -> the baseline
#   downloaded qB torrent names run through          -> what is on disk
#              core.parse_episode, plus their state
#   watched    the user's per-episode collection     -> where the viewer is
#
# One bgm call per show answers both aired and watched — the collection endpoint
# returns each episode's airdate alongside its collection status — so this costs
# one request per show plus one shared qB call, and it is read-only end to end.
#
# Reads are served from whatever is warm and a background thread refreshes what
# has gone stale, the same shape as the title and span fills above: eighteen bgm
# round-trips inline would turn a 30s poll into a stall, and a gauge that is a
# few minutes behind is honest as long as it is never blank.
_PROGRESS_TTL = 300
_progress: dict[int, dict] = {}            # bgm_id -> {"eps": [...], "t": unix}
_progress_lock = threading.Lock()
_progress_fill_running = False


def bgm_episode_ledger(token: str, subject_id: int) -> list[dict]:
    """[{'ep', 'airdate', 'watched', 'name'}] for a subject's 本篇, ascending.

    One paged read of GET /v0/users/-/collections/{id}/episodes, which is the
    only endpoint that carries the broadcast schedule and the user's own
    progress in the same record. episode.type 0 is 本篇, so SP/OP/ED never take a
    slot on the gauge; collection type 2 is 看过.

    Numbering follows core.bgm_subject_episodes: 'ep' is the per-season number
    and is what a fansub writes in a filename, so it is preferred; 'sort' (the
    whole-series running number) is the fallback for continuation seasons that
    have no per-season number at all. Getting this backwards would file every
    episode of a second season under numbers no torrent will ever match.
    """
    out: list[dict] = []
    offset = 0
    while True:
        url = (f"{core.BGM_API}/v0/users/-/collections/{subject_id}/episodes"
               f"?limit=100&offset={offset}")
        req = urllib.request.Request(
            url, headers={"User-Agent": core.UA, "Authorization": f"Bearer {token}"})
        with urllib.request.urlopen(req, timeout=15) as r:
            d = json.loads(r.read().decode("utf-8", "replace"))
        data = d.get("data", [])
        for x in data:
            ep = x.get("episode") or {}
            if ep.get("type") != 0:
                continue
            n = core._int_key(ep.get("ep"))
            if n is None:
                n = core._int_key(ep.get("sort"))
            if n is None:
                continue        # a fractional 5.5 is a special, not a rung
            out.append({
                "ep": n,
                "sort": core._int_key(ep.get("sort")),
                "airdate": ep.get("airdate") or None,
                "watched": x.get("type") == 2,
                "name": ep.get("name_cn") or ep.get("name") or "",
            })
        offset += len(data)
        if offset >= d.get("total", 0) or not data:
            break
    out.sort(key=lambda e: e["ep"])
    return out


def _manual_torrents(torrents: list[dict]) -> dict[int, list[dict]]:
    by_hash = {(t.get("hash") or "").lower(): t for t in torrents}
    manual_of: dict[int, list[dict]] = {}
    for h, v in core.load_manual_imports().items():
        t = by_hash.get(h.lower())
        if t and v.get("bgm_id"):
            manual_of.setdefault(int(v["bgm_id"]), []).append(t)
    return manual_of


def _manual_episodes(torrents: list[dict], qb_ok: bool,
                     only_ep: int | None = None) -> dict[int, dict]:
    """Count files, never expand the advertised range of an imported pack."""
    out: dict[int, dict] = {}
    for t in torrents:
        name = t.get("name") or ""
        content = t.get("content_path") or ""
        seeding = t.get("state") in core._SEEDING_STATES
        ep = core.parse_episode(name)
        if ep is None and re.search(r"(?i)\.S\d{1,2}E\d{1,3}$", name):
            ep = core.parse_episode(name + ".mkv")
        # S01E01-E07 parses as 1. The file list takes precedence over that
        # number, even for an incomplete pack or a selective download.
        folder = content and os.path.isdir(content)
        ranged = re.search(r"(?i)E\d+\s*[-~～]\s*(?:S\d+)?E?\d+", name)
        entries = {}
        if folder or ranged or ep is None:
            files = _torrent_files(t.get("hash") or "") if qb_ok else []
            selected = False
            for f in files:
                path = (f.get("name") or "").replace("\\", "/")
                if not path.lower().endswith(core.MIRROR_VIDEO_EXT) or core._is_pack_extra(path, t):
                    continue
                if f.get("priority", 1) == 0:
                    continue
                selected = True
                n = core.parse_episode(Path(path).name)
                if n is not None:
                    entries[n] = max(entries.get(n, 0), float(f.get("progress", 0)))
            if not files and folder and t.get("progress") == 1:
                entries = dict.fromkeys(core._pack_episodes(t).values(), 1.0)
            if files and not selected:
                continue
        if not entries and not ranged and (ep is not None or only_ep is not None):
            entries[ep if ep is not None else only_ep] = float(t.get("progress", 0))
        for n, value in entries.items():
            if n not in out or value > out[n]["progress"]:
                out[n] = {"progress": round(value, 4), "seeding": seeding}
    return out


def _torrent_episodes(torrents: list[dict], save_path: str,
                      only_ep: int | None = None) -> dict[int, dict]:
    """Episode number -> {'progress', 'seeding'} for the torrents living under a
    rule's save path. Later torrents win on a collision, which is what a
    re-download after a subgroup switch should look like.

    `only_ep`: the subject has exactly one episode (a movie), so a release whose
    name carries no number is that episode. A movie fetched through a rule used
    to read as "nothing on disk" and wore a missing tag while it sat finished."""
    norm = (save_path or "").replace("\\", "/").rstrip("/").lower()
    out: dict[int, dict] = {}
    if not norm:
        return out
    for t in torrents:
        sp = (t.get("save_path") or "").replace("\\", "/").rstrip("/").lower()
        if sp != norm:
            continue
        ep = core.parse_episode(t.get("name", "")) or only_ep
        if ep is None:
            continue
        out[ep] = {
            "progress": round(float(t.get("progress", 0)), 4),
            "seeding": t.get("state") in core._SEEDING_STATES,
        }
    return out


def _renumber_by_sort(have: dict[int, dict], eps: list[dict], today: str) -> dict[int, dict]:
    """Re-key `have` from the fansub's numbers to the ledger's 'ep' numbers.

    Some fansubs number straight through a series (Sakurato's Steel Ball Run:
    the first stage is [01], so this subject's first episode is [02]), which
    matches bgm 'sort', not the per-season 'ep'. A file on disk cannot be an
    episode that has not aired, so one number that fits no aired 'ep' but does
    fit an aired 'sort' gives the whole show away: every file is then read by
    'sort'. The mark-watched side reaches the same episodes through the
    borrowed-entry offset; without this the panel called the newest watched
    file unwatched and pointed it at next week's episode.
    """
    aired = lambda e: bool(e and e["airdate"] and e["airdate"] <= today)
    by_ep = {e["ep"]: e for e in eps}
    by_sort = {e["sort"]: e for e in eps if e.get("sort") is not None}
    if not any(not aired(by_ep.get(n)) and aired(by_sort.get(n)) for n in have):
        return have
    out: dict[int, dict] = {}
    for n, v in have.items():
        e = by_sort.get(n)
        if e is not None:
            out[e["ep"]] = v
    return out


def _start_progress_fill(want: list[int], token: str) -> None:
    """Refresh the ledgers that have gone stale, off the request path."""
    global _progress_fill_running
    now = time.time()
    todo = [b for b in want
            if now - (_progress.get(b) or {}).get("t", 0) >= _PROGRESS_TTL]
    with _progress_lock:
        if _progress_fill_running or not todo:
            return
        _progress_fill_running = True

    def run() -> None:
        global _progress_fill_running
        try:
            for bid in todo:
                try:
                    eps = bgm_episode_ledger(token, bid)
                except Exception:  # noqa: BLE001 — a show that fails keeps its
                    continue       # last good ledger rather than going blank
                _progress[bid] = {"eps": eps, "t": time.time()}
                time.sleep(0.3)
        finally:
            _progress_fill_running = False

    threading.Thread(target=run, daemon=True).start()


@app.get("/api/progress")
def api_progress():
    """Per-episode state for every 在看 show, for the depth gauge.

    Read-only: bgm collection reads, a qB torrent listing, and nothing else. No
    part of this touches a rule, a torrent, a file or a collection.

    Each episode carries one state, in descending precedence:

      watched      the user has marked it 看过 on bgm
      seeding      complete and uploading (qB has not been told to stop yet)
      downloaded   complete and stopped
      downloading  a torrent exists but is not finished
      aired        broadcast, nothing on disk
      unaired      scheduled, not broadcast yet

    `cold` is true for a show whose ledger has not been fetched yet, so the panel
    can draw a skeleton instead of a gauge reading zero — an empty gauge and a
    gauge that has not loaded look identical, and only one of them is true.
    """
    token = core.bgm_token(None)
    if not token:
        return {"shows": {}, "code": "no_token"}
    rules, torrents, qb_ok, qb_known = _qb_read()
    path_of: dict[int, str] = {}
    for rdef in rules.values():
        bid = core.rule_bgm_id(rdef, _mikan_bgm)
        if bid:
            path_of[bid] = rdef.get("savePath", "")

    user = str(core.CONFIG.get("bgm_user"))
    try:
        watching = [s["bgm_id"] for s in bgm_watching_rich(user)]
    except Exception:  # noqa: BLE001
        watching = list(_progress)

    today = datetime.date.today().isoformat()
    # Releases bound to a show by hand (a movie pasted as a magnet, a pack from
    # outside mikan) live outside any rule's save path, so the path match above
    # never sees them. Without this a finished movie read as "nothing on disk".
    manual_of = _manual_torrents(torrents)

    shows: dict[str, dict] = {}
    catalog = maps.load()
    routed = maps.progress(core, torrents, catalog)
    mapped_ids = maps.ids(catalog)[0]
    for bid in watching:
        hit = _progress.get(bid)
        only_ep = hit["eps"][0]["ep"] if hit and len(hit["eps"]) == 1 else None
        have = _torrent_episodes(torrents, path_of.get(bid, ""), only_ep)
        for ep, info in _manual_episodes(manual_of.get(bid, []), qb_ok, only_ep).items():
            if ep not in have or info["progress"] > have[ep]["progress"]:
                have[ep] = info
        if bid in mapped_ids:
            have = routed.get(bid, {})
        if not hit:
            # Nothing known about the episodes yet — still report the download
            # side, which needs no bgm call, so the card has something true to
            # say while the ledger warms.
            local = [{"ep": n, "airdate": None, "name": "", "progress": info["progress"],
                      "state": ("downloading" if info["progress"] < 1 else
                                "seeding" if info["seeding"] else "downloaded")}
                     for n, info in sorted(have.items())] if bid in manual_of else []
            shows[str(bid)] = {"cold": True, "episodes": local, "total": None,
                               "aired": 0, "downloaded": len(have),
                               "watched": 0, "ready": 0, "depth": 0,
                               "missing": 0, "fetching": 0}
            continue
        if bid not in mapped_ids:
            have = _renumber_by_sort(have, hit["eps"], today)
        eps = []
        aired = watched = downloaded = ready = missing = fetching = 0
        for e in hit["eps"]:
            tor = have.get(e["ep"])
            # Released is the floor, not bgm's airdate: an episode the fansub has
            # put out (on disk, downloading, or already watched) has aired, even
            # when bgm dates it next week.
            is_aired = (bool(e["airdate"]) and e["airdate"] <= today) or bool(tor) or bool(e["watched"])
            if e["watched"]:
                st = "watched"
            elif tor and tor["progress"] >= 1:
                st = "seeding" if tor["seeding"] else "downloaded"
            elif tor:
                st = "downloading"
            elif is_aired:
                st = "aired"
            else:
                st = "unaired"
            aired += is_aired
            watched += e["watched"]
            missing += st == "aired"
            fetching += st == "downloading"
            if tor:
                downloaded += 1
                if tor["progress"] >= 1 and not e["watched"]:
                    ready += 1
            eps.append({"ep": e["ep"], "airdate": e["airdate"], "state": st,
                        "name": e["name"],
                        "progress": tor["progress"] if tor else None})
        shows[str(bid)] = {
            "cold": False,
            "episodes": eps,
            "total": len(eps),
            "aired": aired,
            "downloaded": downloaded,
            "watched": watched,
            "ready": ready,
            # How many broadcast episodes the viewer has not watched. Never
            # negative: watching ahead of the schedule (a leak, a simulcast the
            # airdate has not caught up with) is being level, not being early.
            "depth": max(0, aired - watched),
            # bgm's list reaches past today and the fansub has put all of it out:
            # no broadcast is left to put the viewer behind.
            "all_out": aired == len(eps) and any(
                (e["airdate"] or "") > today for e in hit["eps"]),
            # The depth split by why: broadcast with nothing on disk, and
            # torrents still running. The wall's tag names the reason.
            "missing": missing,
            "fetching": fetching,
        }
    _start_progress_fill(watching, token)
    # qb_known False: nothing is known about the disk, so "missing" means nothing either.
    return {"shows": shows, "qb_ok": qb_ok, "qb_known": qb_known}


@app.get("/api/logs")
def api_logs(lines: int = 120):
    try:
        raw = WATCH_LOG.read_bytes()[-200000:].decode("utf-8", "replace")
        return {"lines": raw.splitlines()[-max(10, min(lines, 1000)):]}
    except Exception as ex:  # noqa: BLE001
        return {"lines": [f"(cannot read watch.log: {ex})"]}


@app.get("/api/subgroups/{mikan_id}")
def api_subgroups(mikan_id: int):
    try:
        return {"subgroups": mikan_subgroups_named(mikan_id)}
    except Exception as ex:  # noqa: BLE001
        # {"code": ...} details render localized in the panel (errText).
        raise HTTPException(502, {"code": "mikan_fetch_failed", "message": str(ex)})


@app.get("/api/notifications")
def api_notifications():
    """Premiere notifications (newest first) written by core.premiere_watch_pass."""
    items = list(reversed(core.load_notifications()))
    # The sign-in banner names the file for anyone fixing it by hand.
    return {"notifications": items, "config_path": str(core.CONFIG_PATH.resolve())}


@app.get("/api/events")
def api_events(after_seq: int = 0, limit: int = 200):
    """Automation event log, ascending by seq (see core.add_events).

    Cursor feed for external consumers (the Atrium message centre): pass the
    highest seq already consumed as after_seq. `seq` is the current maximum, so
    a consumer can tell it is caught up and can detect a reset (seq < cursor)
    after events.json is deleted. Unlike /api/notifications this log is
    append-only and has no read state — it is a ledger, not a banner queue.
    """
    limit = max(1, min(int(limit), 1000))
    data = core.load_events()
    fresh = sorted(
        (e for e in data.get("events") or [] if int(e.get("seq") or 0) > after_seq),
        key=lambda e: int(e.get("seq") or 0),
    )
    return {
        "events": fresh[:limit],
        "seq": int(data.get("seq") or 0),
        "hasMore": len(fresh) > limit,
    }


class NotifyRead(BaseModel):
    bgm_id: int | None = None  # None = mark every notification read


@app.post("/api/notifications/read")
def api_notifications_read(body: NotifyRead):
    items = core.load_notifications()
    for it in items:
        if body.bgm_id is None or it.get("bgm_id") == body.bgm_id:
            it["read"] = True
    core.save_notifications(items)
    return {"ok": True}


class MikanCookie(BaseModel):
    cookie: str


@app.post("/api/mikan-cookie")
def api_mikan_cookie(body: MikanCookie):
    """The sign-in banner's paste box: check the cookie against mikan, and only
    a working one is written to config.local.json. Queued subscription changes
    then drain in the background and the banner comes down with them."""
    value = core.clean_mikan_cookie(body.cookie)
    if len(value) < 40:
        raise HTTPException(400, {"code": "cookie_short", "message": "not a mikan login cookie"})
    ok = core.mikan_session_ok(value)
    if ok is core._NO_ANSWER:
        raise HTTPException(502, {"code": "mikan_unreachable", "message": "mikan did not answer"})
    if not ok:
        raise HTTPException(400, {"code": "cookie_rejected", "message": "mikan rejected this cookie"})
    try:
        core.write_mikan_cookie(value)
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(500, {"code": "config_write_failed", "message": str(ex)})
    pending = len(core.load_mikan_queue()["pending"])
    core._mikan_login_notice(True, 0)

    def drain():
        try:
            core.mikan_queue_pass(value)
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    threading.Thread(target=drain, daemon=True).start()
    return {"ok": True, "pending": pending}


@app.get("/api/unresolved")
def api_unresolved():
    """Shows that aired but couldn't be matched to a mikan feed (see
    core.scan_unresolved). Non-dismissed only — the panel shows these as a
    warning banner so a silent resolve miss can't hide anymore."""
    items = [e for e in core.load_unresolved() if not e.get("dismissed")]
    items.sort(key=lambda e: e.get("detected_at", ""), reverse=True)
    return {"unresolved": items}


class UnresolvedDismiss(BaseModel):
    bgm_id: int | None = None  # None = dismiss every unresolved banner


@app.post("/api/unresolved/dismiss")
def api_unresolved_dismiss(body: UnresolvedDismiss):
    items = core.load_unresolved()
    for it in items:
        if body.bgm_id is None or it.get("bgm_id") == body.bgm_id:
            it["dismissed"] = True
    core.save_unresolved(items)
    return {"ok": True}


@app.get("/api/held")
def api_held():
    """Deletions the rules asked for and the local model has not agreed to
    (core._model_agrees_to_delete). The torrents are stopped meanwhile."""
    held = core.load_held()
    rows = [dict(v, hash=h) for h, v in held.items() if v.get("state") != "kept"]
    rows.sort(key=lambda r: r.get("since") or 0)
    return {"held": rows}


class HeldDecision(BaseModel):
    hash: str
    action: str   # "delete" | "keep"


@app.post("/api/held/decide")
def api_held_decide(body: HeldDecision):
    h = body.hash.lower()
    held = core.load_held()
    ent = held.get(h)
    if not ent:
        raise HTTPException(404, {"code": "not_held"})
    if body.action == "delete":
        core.qb_post("/api/v2/torrents/delete", {"hashes": h, "deleteFiles": "true"})
        core.mirror_unlink(ent.get("save_path") or "", {ent.get("name") or ""} - {""})
        held.pop(h, None)
    elif body.action == "keep":
        core.resume_held(h, ent)
        ent["state"] = "kept"
    else:
        raise HTTPException(400, {"code": "bad_action"})
    core.save_held(held)
    return {"ok": True}


class UnresolvedResolve(BaseModel):
    bgm_id: int
    url: str
    replace: bool = False   # swap out the show's earlier hand-imported release


@app.post("/api/unresolved/resolve")
def api_unresolved_resolve(body: UnresolvedResolve):
    """Resolve an unmatched show from a pasted mikan link (see core.manual_resolve):
    a Bangumi link (or an Episode page with a bangumi backlink) subscribes through
    the normal pipeline; a backlink-less Episode page or raw magnet becomes a
    one-shot import that still lands in the show's library folder."""
    url = (body.url or "").strip()
    if not url:
        raise HTTPException(400, {"code": "bad_link"})
    try:
        r = core.manual_resolve(
            str(core.CONFIG.get("bgm_user")), body.bgm_id, url,
            token=core.bgm_token(None), cookie=core.config_mikan_cookie(),
            replace=body.replace,
        )
    except ValueError:
        raise HTTPException(400, {"code": "bad_link"})
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(502, {"code": "resolve_failed", "message": str(ex)})
    return r


# --- mutating actions ------------------------------------------------------ #
_sync_running = False
_sync_error = False
_sync_buf: io.StringIO | None = None


@app.post("/api/sync")
def api_sync():
    global _sync_running, _sync_error, _sync_buf
    if _sync_running:
        return {"started": False, "code": "already_running", "reason": "sync already running"}
    _sync_running = True
    _sync_error = False
    _sync_buf = io.StringIO()

    def run():
        global _sync_running, _sync_error
        try:
            with contextlib.redirect_stdout(_sync_buf):
                core.run_sync_once(
                    str(core.CONFIG.get("bgm_user")),
                    core.config_mikan_cookie(),
                    core.current_season(),
                    bool(core.CONFIG.get("purge_dropped_files")),
                    core.bgm_token(None),
                )
        except Exception:  # noqa: BLE001
            traceback.print_exc(file=_sync_buf)
            _sync_error = True  # the panel toasts a failure and opens the log
        finally:
            _sync_running = False

    threading.Thread(target=run, daemon=True).start()
    return {"started": True}


@app.get("/api/sync/status")
def api_sync_status():
    return {
        "running": _sync_running,
        "ok": not _sync_error,
        "output": _sync_buf.getvalue() if _sync_buf else "",
    }


class GraceExpire(BaseModel):
    bgm_id: int


@app.post("/api/grace/expire")
def api_grace_expire(body: GraceExpire):
    grace = core.load_grace()
    key = str(body.bgm_id)
    if key not in grace:
        raise HTTPException(404, {"code": "not_in_grace"})
    grace[key] = 0.0  # expired -> next sync pass locks the best available group
    core.save_grace(grace)
    return {"ok": True, "code": "grace_ended",
            "note": "grace ended; next sync pass (<=5 min) locks the best available group"}


def _rule_for_bgm(bgm_id: int) -> tuple[str, dict] | None:
    for rname, rdef in core.existing_rules().items():
        if core.rule_bgm_id(rdef, _mikan_bgm) == bgm_id:
            return rname, rdef
    return None


def _feed_titles(rdef: dict) -> list[str]:
    """Titles in the rule's feed, as qB holds them; mikan's own feed when qB has
    not read it yet (a rule created a moment ago)."""
    arts = core._rss_articles_by_feed()
    titles = [str(a.get("title") or "")
              for f in rdef.get("affectedFeeds", []) for a in arts.get(f, [])]
    if not titles:
        mid, gid = rule_subgroup(rdef)
        if mid and gid:
            xml = core.http_get(core.feed_url(mid, gid), retries=1).decode("utf-8", "replace")
            titles = [html.unescape(m) for m in
                      re.findall(r"<item>.*?<title>(.*?)</title>", xml, re.S)]
    return list(dict.fromkeys(t for t in titles if t))


@app.get("/api/rule/keyword")
def api_keyword_preview(bgm_id: int, keyword: str = ""):
    """What a keyword would take from the show's current group: every release in
    the feed marked hit or not, plus how many episodes that covers. An empty
    keyword previews the filter the rule runs on now."""
    hit = _rule_for_bgm(bgm_id)
    if not hit:
        raise HTTPException(404, {"code": "no_rule"})
    _rname, rdef = hit
    mid, gid = rule_subgroup(rdef)
    if not mid:
        raise HTTPException(400, {"code": "no_mikan_feed"})
    kw = core.normalize_keyword(keyword)
    saved = core.custom_keyword(bgm_id, gid)
    mnc = rdef.get("mustNotContain") or ""
    if kw:
        expr, mnc = kw, core.drop_keyword_conflicts(core.restore_must_not_contain(mnc), kw)
    else:
        expr = rdef.get("mustContain") or ""
    try:
        titles = _feed_titles(rdef)
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(502, {"code": "mikan_fetch_failed", "message": str(ex)})
    rows, eps, eps_hit = [], set(), {}
    for t in titles:
        take = core.qb_filter_match(expr, t) and not (mnc and core.qb_filter_match(mnc, t))
        ep = core._episode_key(t)
        if ep is not None:
            eps.add(ep)
            if take:
                eps_hit[ep] = eps_hit.get(ep, 0) + 1
        rows.append({"t": t, "hit": take})
    return {
        "keyword": kw, "saved": saved, "filter": expr,
        "total": len(rows), "matched": sum(r["hit"] for r in rows),
        "episodes": len(eps), "episodes_hit": len(eps_hit),
        "doubled": sum(1 for n in eps_hit.values() if n > 1),
        "titles": rows[:80],
    }


class KeywordSet(BaseModel):
    bgm_id: int
    keyword: str = ""   # empty clears it


@app.post("/api/rule/keyword")
def api_keyword_set(body: KeywordSet):
    """Save (or clear) the show's keyword for the group it follows now and put it
    on the qB rule at once. It outranks every automatic filter; see
    core.custom_keyword."""
    hit = _rule_for_bgm(body.bgm_id)
    if not hit:
        raise HTTPException(404, {"code": "no_rule"})
    rname, rdef = hit
    mid, gid = rule_subgroup(rdef)
    if not mid or gid is None:
        raise HTTPException(400, {"code": "no_mikan_feed"})
    before = core.custom_keyword(body.bgm_id, gid)
    kw = core.set_custom_keyword(body.bgm_id, gid, body.keyword)
    nd = dict(rdef)
    mnc = core.restore_must_not_contain(rdef.get("mustNotContain", ""))
    if kw:
        nd["mustContain"] = kw
        nd["mustNotContain"] = core.drop_keyword_conflicts(mnc, kw)
    else:
        nd["mustContain"] = core.switch_must_contain(mid, gid)
        nd["mustNotContain"] = mnc
    nd["useRegex"] = False
    # setRule makes qB re-run every unread article; one whose torrent is
    # already in qB comes back as a "merging trackers is disabled" popup.
    with contextlib.suppress(Exception):
        core.mark_present_articles_read(nd)
    try:
        core.qb_post("/api/v2/rss/setRule", {"ruleName": rname, "ruleDef": json.dumps(nd)})
    except Exception as ex:  # noqa: BLE001
        core.set_custom_keyword(body.bgm_id, gid, before)   # the rule did not change, so neither does the record
        raise HTTPException(502, {"code": "setrule_failed", "message": str(ex)})
    notes, added = [], []
    if kw:
        try:
            added = core.keyword_backfill(nd, kw)
        except Exception as ex:  # noqa: BLE001
            notes.append(f"backfill: {ex}")
    return {"ok": True, "code": "kw_saved" if kw else "kw_cleared", "keyword": kw,
            "added": len(added), "notes": notes}


class RuleSwitch(BaseModel):
    rule_name: str
    subgroup: int


@app.post("/api/rule/switch")
def api_rule_switch(body: RuleSwitch):
    """Re-point an existing rule at another subtitle group (feed + filter + mikan sub)."""
    rules = core.existing_rules()
    rdef = rules.get(body.rule_name)
    if not rdef:
        raise HTTPException(404, {"code": "no_rule", "message": body.rule_name})
    mid, old_gid = rule_subgroup(rdef)
    if not mid:
        raise HTTPException(400, {"code": "no_mikan_feed"})
    if old_gid == body.subgroup:
        return {"ok": True, "code": "switched",
                "group": _page_names.get((mid, body.subgroup))
                         or _group_names.get(body.subgroup, str(body.subgroup)),
                "note": "already on that subgroup"}

    notes = []
    old_feed = core.feed_url(mid, old_gid)
    new_feed = core.feed_url(mid, body.subgroup)
    season = (rdef.get("torrentParams", {}).get("tags") or [core.current_season()])[0]

    # 0) full-replace: nuke the OLD group's downloaded files so the NEW group
    #    replaces it episode for episode. mikan's per-subgroup RSS is full, so
    #    the swapped feed re-grabs the whole season into the emptied folder.
    #    Guarded by the season cutoff — pre-cutoff shows are hand-managed and are
    #    NEVER touched destructively (see SKIP_BEFORE_SEASON). Exception: a
    #    still-airing 半年番/年番 (or a pinned id) is exempt and full-replaces
    #    just like a current show, matching the backend's destructive passes.
    deleted = 0
    save_path = rdef.get("savePath", "")
    # The cour comes from savePath like the backend's destructive passes; tags
    # are absent on hand-made/qB 4.x rules and may not be a cour at all. No
    # cour found means we cannot prove the show is current, so keep the files.
    m = core._COUR_IN_PATH_RE.search(save_path.replace("\\", "/"))
    tag = str((rdef.get("torrentParams", {}).get("tags") or [""])[0])
    cour = m.group(1) if m else (tag if re.fullmatch(r"\d{4}\.\d{2}", tag) else None)
    try:
        exempt = (cour is not None and cour < core.SKIP_BEFORE_SEASON
                  and core._old_cour_exempt(
                      cour, core.rule_bgm_id(rdef, {}), _span_cache))
    except Exception:  # noqa: BLE001
        exempt = False
    if save_path and cour and (cour >= core.SKIP_BEFORE_SEASON or exempt):
        try:
            victims = core.qb_torrents_under(save_path)
            if victims:
                core.qb_post(
                    "/api/v2/torrents/delete",
                    {"hashes": "|".join(t["hash"] for t in victims),
                     "deleteFiles": "true"},
                )
                deleted = len(victims)
                # Hand-imported releases that just went with the folder: drop their
                # ledger rows so the card does not keep listing ghosts.
                gone = {t["hash"].lower() for t in victims}
                ledger = core.load_manual_imports()
                if gone & set(ledger):
                    core.save_manual_imports({h: v for h, v in ledger.items() if h not in gone})
        except Exception as ex:  # noqa: BLE001
            notes.append(f"delete old files: {ex}")
    elif save_path and not cour:
        notes.append(f"kept old files (no cour in savePath or tags: {save_path})")
    elif save_path:
        notes.append(f"kept old files (旧番 {cour} < {core.SKIP_BEFORE_SEASON})")

    # 1) swap RSS feed items (remove old first: same tree path)
    feed_paths = core.rss_feed_paths()
    old_path = feed_paths.get(old_feed)
    if old_path:
        try:
            core.qb_post("/api/v2/rss/removeItem", {"path": old_path})
        except Exception as ex:  # noqa: BLE001
            notes.append(f"removeItem: {ex}")
    try:
        title = core.mikan_bangumi_info(mid)["title"]
    except Exception:  # noqa: BLE001
        title = f"Mikan Project - {mid}"
    try:
        core.qb_post("/api/v2/rss/addFeed",
                     {"url": new_feed, "path": old_path or f"{season}\\{title}"})
    except Exception as ex:  # noqa: BLE001
        notes.append(f"addFeed: {ex}")

    # 2) rewrite the rule
    rdef["affectedFeeds"] = [new_feed]
    # A keyword set earlier for the new group comes back with it; the old
    # group's keyword stays filed under the old group and does not follow.
    kw = core.custom_keyword(core.rule_bgm_id(rdef, _mikan_bgm), body.subgroup)
    if kw:
        rdef["mustContain"] = kw
        rdef["mustNotContain"] = core.drop_keyword_conflicts(
            core.restore_must_not_contain(rdef.get("mustNotContain", "")), kw)
    else:
        rdef["mustContain"] = core.switch_must_contain(mid, body.subgroup)
        rdef["mustNotContain"] = core.restore_must_not_contain(rdef.get("mustNotContain", ""))
    rdef["useRegex"] = False
    # We just deleted the whole folder, so let qB re-match every episode of the
    # new feed instead of skipping ones it "already grabbed" under the old group.
    rdef["previouslyMatchedEpisodes"] = []
    try:
        core.qb_post("/api/v2/rss/setRule",
                     {"ruleName": body.rule_name, "ruleDef": json.dumps(rdef)})
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(502, {"code": "setrule_failed", "message": str(ex)})

    # 3) move the mikan subscription (best effort)
    cookie = core.config_mikan_cookie()
    if cookie:
        for fn, gid in ((core.mikan_unsubscribe, old_gid), (core.mikan_subscribe, body.subgroup)):
            try:
                fn(cookie, mid, gid)
            except Exception as ex:  # noqa: BLE001
                notes.append(f"mikan {fn.__name__}: {ex}")

    # 4) prune the Jellyfin mirror right away so the old group's hardlinks don't
    #    linger until the next watch cycle (源已在 step 0 删过 -> 现在把镜像对齐).
    try:
        core.mirror_prune_orphan_files()
    except Exception as ex:  # noqa: BLE001
        notes.append(f"mirror-prune: {ex}")

    grp = _page_names.get((mid, body.subgroup)) or _group_names.get(body.subgroup, str(body.subgroup))
    return {"ok": True, "code": "switched", "group": grp, "notes": notes,
            "deleted": deleted, "note": f"rule now follows {grp}"}


# --------------------------------------------------------------------------- #
# Serving the shell: freshness
# --------------------------------------------------------------------------- #
# Starlette's FileResponse and StaticFiles both send ETag + Last-Modified and no
# Cache-Control at all. That is not "no caching" — with a validator but no
# freshness directive a browser is free to invent one, and the usual heuristic is
# a tenth of the document's age. A page that has been on disk for a week is then
# considered fresh for most of a day, during which the browser does not even send
# the conditional request, so a reload can return code that shipped days ago.
# This panel is normally left open in a pinned tab, which is the exact shape of
# user that heuristic caching punishes.
#
# Two layers, because one is not enough:
#
#   1. no-cache (NOT no-store) on the shell and on /static. no-cache still
#      permits the copy on disk; it only requires the browser to revalidate
#      before using it, which over loopback is a 304 costing nothing.
#   2. every /static reference inside the shell is rewritten to carry the
#      referenced file's mtime (?v=...). Changing the URL is the only
#      deterministic cache bust — a header added today does nothing for a copy
#      already sitting in the cache under its old freshness lifetime.
#
# The shell also carries the build stamp on <html data-build>, so a tab that has
# been open across a deploy can notice (see /api/version) and offer a reload
# instead of quietly running last week's script against this week's API.
_STATIC_REF = re.compile(r'(?<=["\'(])(/static/[A-Za-z0-9._/\-]+)')
_INDEX = ROOT / "static" / "index.html"
_STATION = ROOT / "static" / "station"
_shell_cache: dict = {"stamp": None, "html": ""}


def _mtime(path: Path) -> int:
    try:
        return int(path.stat().st_mtime)
    except OSError:
        return 0


def build_stamp() -> int:
    """Version of the served panel: the newest of the shell and the scene's
    modules, which are the only files that carry its code."""
    return max(map(_mtime, (_INDEX, *_STATION.glob("*.js"), *_INDEX.parent.glob("subtitles.*"))))


def render_shell() -> str:
    """index.html with every /static reference version-stamped, cached until the
    file changes. Rewriting is a substitution over the raw text rather than any
    kind of templating: the shell has to stay a file that opens in a browser and
    renders, so nothing may be introduced that only a server can resolve."""
    stamp = build_stamp()
    if _shell_cache["stamp"] == stamp:
        return _shell_cache["html"]
    html_txt = _INDEX.read_text(encoding="utf-8")

    def stamp_ref(m: re.Match) -> str:
        ref = m.group(1)
        # A folder is only the first half of an address the script finishes, so
        # it must stay as it is.
        path = ROOT / ref.lstrip("/")
        v = _mtime(path) if path.is_file() else 0
        return f"{ref}?v={v}" if v else ref

    html_txt = _STATIC_REF.sub(stamp_ref, html_txt)
    html_txt = html_txt.replace("<html lang=\"en\">",
                                f"<html lang=\"en\" data-build=\"{stamp}\">", 1)
    _shell_cache["stamp"] = stamp
    _shell_cache["html"] = html_txt
    return html_txt


@app.middleware("http")
async def freshness(request, call_next):
    resp = await call_next(request)
    path = request.url.path
    if path.startswith("/api/"):
        # Readings, not documents. A stale one is always wrong, and none of them
        # carry a validator, so there is nothing to revalidate against.
        resp.headers["Cache-Control"] = "no-store"
    elif path == "/" or path.startswith("/static/"):
        resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.get("/")
def index(request: Request):
    """The shell, version-stamped and revalidated on every navigation.

    The ETag is the build, so the usual case is a 304 with no body: no-cache
    asks the browser to check, it does, and the answer is almost always "the
    copy you have is fine". Without a validator here the same header would mean
    re-sending 300KB on every load — correct, but pointlessly so.
    """
    tag = f'W/"{build_stamp()}"'
    if request.headers.get("if-none-match") == tag:
        return Response(status_code=304, headers={"ETag": tag})
    return HTMLResponse(render_shell(), headers={"ETag": tag})


@app.get("/api/version")
def api_version():
    """The build the server would serve right now. A tab compares this against
    the stamp baked into the shell it is running and offers a reload when they
    diverge — the one thing a version string in a URL cannot fix, since the stale
    document never asks for the new one."""
    return {"build": build_stamp()}


# --------------------------------------------------------------------------- #
# Cover art
# --------------------------------------------------------------------------- #
# The signs of the station are textures, and a browser will not read a picture
# from another site into one. So bangumi's covers come through here. The route
# can only ever ask for a cover: the host is fixed, the size is one of two, and
# the rest of the path has to look like bangumi's own. A cover's name changes
# when the picture does, so a copy on disk never goes stale; the folder is
# trimmed to its newest files now and then so it cannot grow for ever.
COVER_DIR = ROOT / "cover_cache"
COVER_KEEP = 1500
_COVER_PATH = re.compile(r"[0-9a-f]{2}/[0-9a-f]{2}/[0-9]+_[A-Za-z0-9_]+\.(?:jpg|jpeg|png|webp)")
_cover_lock = threading.Lock()


def _trim_covers() -> None:
    files = sorted(COVER_DIR.glob("*"), key=_mtime, reverse=True)
    for f in files[COVER_KEEP:]:
        with contextlib.suppress(OSError):
            f.unlink()


@app.get("/cover/{size}/{path:path}")
def cover(size: int, path: str):
    if size not in (400, 800) or not _COVER_PATH.fullmatch(path):
        raise HTTPException(404, {"code": "not_a_cover"})
    local = COVER_DIR / f"{size}_{path.replace('/', '_')}"
    if not local.is_file():
        req = urllib.request.Request(f"https://lain.bgm.tv/r/{size}/pic/cover/l/{path}",
                                     headers={"User-Agent": core.UA})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                kind = r.headers.get_content_type()
                data = r.read(8 << 20)
        except (OSError, urllib.error.URLError) as ex:
            raise HTTPException(502, {"code": "cover_unreachable", "message": str(ex)})
        if not kind.startswith("image/") or not data:
            raise HTTPException(502, {"code": "cover_unreachable", "message": kind})
        with _cover_lock:
            COVER_DIR.mkdir(exist_ok=True)
            tmp = local.with_suffix(f".{threading.get_ident()}.part")
            tmp.write_bytes(data)
            tmp.replace(local)
            _trim_covers()
    return FileResponse(local, headers={"Cache-Control": "public, max-age=2592000"})


# Brand assets (the favicon family + the web manifest) live on disk, so the browser tab, a pinned taskbar tile and an installed PWA all
# resolve the one canonical mark. Mounted last — a mount shadows every route
# that would otherwise match beneath its prefix.
def _invalidate_collections():
    with _reads_lock:
        user = str(core.CONFIG.get("bgm_user"))
        for key in ("collections:", "watching:"):
            _reads.pop(key + user, None)


subtitle_queue = subtitles.install(app, core)
map_api.install(app, core, mikan_subgroups_named, _invalidate_collections)
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


if __name__ == "__main__":
    print(f"=== anime-rss-auto webui on http://{HOST}:{PORT} ===", flush=True)

    def _warm() -> None:
        # The first page after a restart would otherwise pay every cold bgm read
        # inside the boot gate. Best-effort: a failure here just means the first
        # request does the read itself, as before.
        with contextlib.suppress(Exception):
            api_overview()
        with contextlib.suppress(Exception):
            api_collections()

    threading.Thread(target=_warm, daemon=True).start()
    subtitle_queue.start()
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
