"""Explicit episode routing shared by the panel, the watch loop and Jellyfin."""
from __future__ import annotations

import concurrent.futures
import contextlib
import copy
import json
import os
from pathlib import Path
import re
import sqlite3
import time
import urllib.error
import urllib.request
import urllib.parse
import uuid
import xml.etree.ElementTree as ET

DB = Path(__file__).with_name("episode_maps.sqlite3")


class Invalid(ValueError):
    pass


@contextlib.contextmanager
def transaction():
    # The UI sync worker and the logon daemon are separate processes. A single
    # writer owns the check and the external effect, not just the final update.
    with contextlib.closing(sqlite3.connect(DB, timeout=45)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE IF NOT EXISTS maps (id TEXT PRIMARY KEY, data TEXT NOT NULL)")
        yield db


def load(db=None):
    if db is None:
        if not DB.exists():
            return []
        with contextlib.closing(sqlite3.connect(DB, timeout=8)) as conn:
            if not conn.execute("SELECT 1 FROM sqlite_master WHERE name='maps'").fetchone():
                return []
            return load(conn)
    return [json.loads(row[0]) for row in db.execute("SELECT data FROM maps ORDER BY rowid")]


def store(db, item):
    db.execute("INSERT OR REPLACE INTO maps VALUES(?,?)", (item["id"], json.dumps(item)))


def ids(items=None):
    items = load() if items is None else items
    return ({s["bid"] for m in items for s in m["subjects"]},
            {s["mid"] for m in items for s in m["sources"]})


def folders(items):
    """Subject ID -> the folder its first release is saved to."""
    out = {}
    for m in items:
        paths = {s["mid"]: s["path"] for s in m["sources"]}
        for mid, _, bid, *_ in m["rows"]:
            out.setdefault(bid, paths.get(mid))
    return out


def norm(p):
    return (p or "").replace("\\", "/").rstrip("/").lower()


def by_key(seq, field):
    return {i[field]: i for i in seq}


def routes(item):
    """(Mikan ID, release number) -> (subject ID, local number, episode ID)."""
    subjects = {s["bid"]: {e[0]: e[2] for e in s["episodes"]} for s in item["subjects"]}
    mids = {s["mid"] for s in item["sources"]}
    dest, used = {}, set()
    for row in item["rows"]:
        if len(row) != 5 or any(type(n) is not int or n < 1 for n in row):
            raise Invalid("range")
        mid, first, bid, local, count = row
        if mid not in mids or bid not in subjects or count > 999 or first + count > 1000:
            raise Invalid("range")
        for offset in range(count):
            key = mid, first + offset
            ep = local + offset
            if key in dest or (bid, ep) in used or ep not in subjects[bid]:
                raise Invalid("range")
            used.add((bid, ep))
            dest[key] = bid, ep, subjects[bid][ep]
    if {k[0] for k in dest} != mids or {k[0] for k in used} != set(subjects):
        raise Invalid("range")
    return dest


def subject(c, bid):
    def read(path):
        return json.loads(c.http_get(f"{c.BGM_API}/v0/{path}", retries=2))
    info = read(f"subjects/{bid}")
    if info.get("type") != 2:
        raise Invalid("subject")
    eps = []
    for offset in range(0, 1000, 100):
        data = read(f"episodes?subject_id={bid}&type=0&limit=100&offset={offset}")
        if data.get("total", 0) > 999:
            raise Invalid("range")
        for e in data["data"]:
            n = c._int_key(e.get("ep")) or c._int_key(e.get("sort"))
            if n and n > 0 and e.get("type", 0) == 0:
                eps.append([n, c._int_key(e.get("sort")) or n, int(e["id"])])
        if offset + len(data["data"]) >= data.get("total", 0) or not data["data"]:
            break
    if not eps or len({e[0] for e in eps}) != len(eps):
        raise Invalid("episodes")
    return dict(bid=bid, title=info.get("name_cn") or info["name"], jp=info["name"],
                cover=(info.get("images") or {}).get("large", ""), episodes=sorted(eps))


def family(c, seed):
    # Only walk numbered siblings with an identical title stem. A thematic
    # sequel or an ambiguous fork is something for the editor to settle.
    pat = re.compile(r"^(.+?)\s*第\s*(\d+)\s*(幕|章|部|期|編|篇)$")
    m = pat.match(seed["jp"].strip())
    if not m:
        return [seed]
    siblings = {int(m[2]): seed}
    for direction, label in ((-1, "前传"), (1, "续集")):
        n = int(m[2])
        while len(siblings) < 16 and n + direction > 0:
            bid = siblings[n]["bid"]
            related = json.loads(c.http_get(f"{c.BGM_API}/v0/subjects/{bid}/subjects", retries=2))
            candidates = []
            for link in related:
                x = pat.match((link.get("name") or "").strip())
                if (x and link.get("type") == 2 and link.get("relation") == label
                        and (x[1], int(x[2]), x[3]) == (m[1], n + direction, m[3])):
                    candidates.append(int(link["id"]))
            if len(candidates) != 1:
                break
            n += direction
            siblings[n] = subject(c, candidates[0])
    return [siblings[k] for k in sorted(siblings)]


def releases(c, mid, gid):
    raw = c.http_get(c.feed_url(mid, gid), retries=2)
    if len(raw) > 8_000_000 or b'<!DOCTYPE' in raw.upper():
        raise Invalid("feed")
    out = []
    for entry in ET.fromstring(raw).findall(".//item"):
        title = entry.findtext("title") or ""
        h = c._article_hash({"link": entry.findtext("link")})
        number = c.parse_episode(title + ".mkv")
        size = int(entry.findtext(".//{*}contentLength") or 0)
        if (not h or not number or c._is_batch_pack(title) or c._hard_reject(title)
                or re.search(r"\d+\s*[-~～&+至]\s*\d+|\b(?:batch|pack|ova|pv|sp|ncop|nced)\b|合集|全集", title, re.I)
                or size > int(c.CONFIG.get("max_episode_bytes", 2 * 1024**3))
                or any(k.lower() in title.lower() for k in c.CONFIG.get("advance_keywords", ["予告"]))):
            continue
        blocked = [tag for tag in c.SOURCE_BLACKLIST if tag.lower() in title.lower()]
        out.append((number, h, title, blocked))
    return out


def parse_links(value):
    mids, bids = [], []
    for text in value.split():
        m = re.fullmatch(r"https?://(?:www\.)?(mikanani\.me|mikanime\.tv|bgm\.tv|bangumi\.tv|chii\.in)/(Home/Bangumi|subject)/([1-9]\d{0,8})/?(?:[?#].*)?", text, re.I)
        if not m or (m[1].lower().startswith("mikan") != (m[2].lower() == "home/bangumi")):
            raise Invalid("link")
        dest = mids if m[2].lower() == "home/bangumi" else bids
        if int(m[3]) not in dest:
            dest.append(int(m[3]))
    if not (mids or bids) or len(mids) + len(bids) > 32:
        raise Invalid("link")
    return mids, bids


def discover(c, links, names, groups=None):
    mids, bids = parse_links(links)
    if not mids:
        seed = subject(c, bids[0])
        first = family(c, seed)[0]
        for title in dict.fromkeys([first["title"], first["jp"], re.sub(r"\s*第\d+幕$", "", first["title"])]):
            for mid in c.mikan_search_candidates(title)[:6]:
                try:
                    page = c.mikan_bangumi_info(mid)["bgm_id"]
                except Exception:  # noqa: BLE001 — one hit without a page is not the end of the search
                    continue
                if page in {first["bid"], seed["bid"]}:
                    mids.append(mid)
                    break
            if mids:
                break
        if not mids:
            raise Invalid("mikan")
        if len(bids) == 1:
            bids = []
    sources = []
    for mid in mids:
        info = c.mikan_bangumi_info(mid)
        roster = names(mid)
        choices = [g["id"] for g in roster] or info["subgroups"]
        gid = (groups or {}).get(str(mid)) or c.pick_subgroup(choices)
        if not gid or gid not in choices:
            raise Invalid("group")
        feed = releases(c, mid, gid)
        blocked = sorted({tag for *_, tags in feed for tag in tags})
        sources.append(dict(mid=mid, gid=gid, title=re.sub(r"^Mikan Project\s*-\s*", "", info["title"]),
                            anchor=info["bgm_id"], groups=roster or [dict(id=g,name=str(g)) for g in choices],
                            numbers=sorted({r[0] for r in feed}), blocked=blocked,
                            restricted=sorted({r[0] for r in feed if r[3]}), allow=[], seen={}))
    if not bids:
        anchor = sources[0]["anchor"]
        if not anchor:
            raise Invalid("anchor")
        seed = subject(c, anchor)
        subs = family(c, seed) if len(mids) == 1 else [seed]
    else:
        subs = [subject(c, b) for b in bids]
    rows = []
    if len(sources) == 1:
        running = 1
        sorts = [e[1] for sub in subs for e in sub["episodes"]]
        continuous = sorts == list(range(1, len(sorts)+1))
        for sub in subs:
            eps = sub["episodes"]
            rows.append([mids[0], eps[0][1] if continuous else running, sub["bid"], eps[0][0], len(eps)])
            running += len(eps)
    elif len(subs) == 1:
        ep = subs[0]["episodes"][0][0]
        for src in sources:
            first = min(src["numbers"], default=1)
            length = max(src["numbers"], default=first) - first + 1
            rows.append([src["mid"], first, subs[0]["bid"], ep, length])
            ep += length
    else:
        raise Invalid("shape")
    return dict(id=uuid.uuid4().hex, rev=0, enabled=True, subjects=subs, sources=sources, rows=rows)


def status(c, bid, token):
    if not token:
        return None
    user = urllib.parse.quote(str(c.CONFIG["bgm_user"]), safe="")
    req = urllib.request.Request(f"{c.BGM_API}/v0/users/{user}/collections/{bid}",
                                 headers={"User-Agent": c.UA, "Authorization": "Bearer " + token})
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            value = json.load(response)["type"]
            return value if value in (1, 2, 3, 4, 5) else None
    except urllib.error.HTTPError as err:
        return 0 if err.code == 404 else None
    except (OSError, ValueError, KeyError):
        return None


def statuses(c, item, token):
    bids = [s["bid"] for s in item["subjects"]]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        return dict(zip(bids, pool.map(lambda b: status(c, b, token), bids)))


def change(c, key, bid, expected, desired):
    if desired not in (3, 4) or expected not in (0, 1, 2, 3, 4, 5):
        raise Invalid("status")
    token = c.bgm_token(None)
    with transaction() as db:
        item = by_key(load(db), "id").get(key)
        if not item or bid not in ids([item])[0]:
            raise Invalid("missing")
        current = status(c, bid, token)
        if current is None:
            raise Invalid("offline")
        if current == desired:
            return current
        if current != expected:
            raise Invalid("stale")
        c.bgm_set_collection_type(token, bid, desired)
        for delay in (0, .35, .85):
            time.sleep(delay)
            if status(c, bid, token) == desired:
                return desired
        raise Invalid("pending")


def matching_rules(c, item):
    mids = ids([item])[1]
    result = {}
    for name, rule in c.existing_rules().items():
        if not (mids & set(c._feed_mikan_ids(rule))):
            continue
        if len(rule.get("affectedFeeds", [])) != 1:
            raise Invalid("conflict")
        result[name] = rule
    return result


def save(c, item, takeover=False):
    item = copy.deepcopy(item)
    routes(item)
    with transaction() as db:
        others = by_key(load(db), "id")
        old = others.pop(item["id"], None)
        if (old or {}).get("rev", 0) != item["rev"]:
            raise Invalid("stale")
        bids, mids = ids(others.values())
        own_bids, own_mids = ids([item])
        if bids & own_bids or mids & own_mids:
            raise Invalid("overlap")
        rules = matching_rules(c, item)
        if rules and not takeover:
            raise Invalid("conflict")
        paths = {norm(src["path"]) for m in others.values() for src in m["sources"]}
        prior = by_key(old["sources"], "mid") if old else {}
        for src in item["sources"]:
            mid = src["mid"]
            matches = [r for r in rules.values() if c.rule_mikan_id(r) == mid]
            if mid in prior:
                src.update({k:prior[mid][k] for k in ("path", "season", "seen")})
            else:
                season = c.current_season()
                name = c.clean_name(src["title"])[:110].strip(" .")
                if not name:
                    raise Invalid("folder")
                src.update(season=season, path=f"{c.BANGUMI_LIBRARY}\\{season}\\{name}", seen={})
            if matches:
                path = matches[0].get("savePath", "")
                root = norm(c.BANGUMI_LIBRARY) + "/"
                if (len(matches) != 1 or not norm(path).startswith(root)
                        or not re.fullmatch(r"\d{4}\.\d\d/[^/]+", norm(path)[len(root):])
                        or ".." in norm(path).split("/") or (mid in prior and norm(src["path"]) != norm(path))):
                    raise Invalid("conflict")
                src.update(path=path, season=norm(path).split("/")[-2])
            if norm(src["path"]) in paths:
                raise Invalid("folder")
            paths.add(norm(src["path"]))
        for name, rule in c.existing_rules().items():
            if name not in rules and norm(rule.get("savePath")) in paths:
                raise Invalid("folder")
        # The preview names the exact rules being retired. Never remove torrents,
        # feed history or media when taking over a rule.
        if rules and sorted(rules) != item.get("rules"):
            raise Invalid("stale")
        item["rev"] += 1
        item["rules"] = []
        item.pop("error", None)
        store(db, item)
        for name in rules:
            c.qb_post("/api/v2/rss/removeRule", {"ruleName": name})
    return item


def target(c, torrent, items=None):
    path = norm(torrent.get("save_path"))
    for item in load() if items is None else items:
        for src in item["sources"]:
            if norm(src["path"]) != path:
                continue
            if not item["enabled"]:
                return ()
            h = (torrent.get("hash") or "").lower()
            number = next((int(n) for n, hash_ in src["seen"].items() if h and hash_ == h), None)
            if number is None:
                number = c.parse_episode(torrent.get("name", ""))
            return routes(item).get((src["mid"], number), ())
    return None


def progress(c, torrents, items):
    result = {}
    if items:
        paths = {norm(src["path"]) for m in items for src in m["sources"]}
        for t in torrents:
            if norm(t.get("save_path")) not in paths:
                continue
            hit = target(c, t, items)
            if hit:
                bid, n, _ = hit
                result.setdefault(bid, {})[n] = {
                    "progress": round(float(t.get("progress", 0)), 4),
                    "seeding": t.get("state") in c._SEEDING_STATES}
    return result


def sync_one(c, key, token):
    # Fetch the public feeds before taking the write lock. Re-check the map
    # revision and the actual collection inside it, before admitting any hash.
    snap = by_key(load(), "id").get(key)
    if not snap or not snap["enabled"]:
        return
    feeds = {src["mid"]: releases(c, src["mid"], src["gid"]) for src in snap["sources"]}
    with transaction() as db:
        item = by_key(load(db), "id")[key]
        if item["rev"] != snap["rev"]:
            return
        if matching_rules(c, item):
            raise Invalid("conflict")
        state = statuses(c, item, token)
        if None in state.values():
            raise Invalid("offline")
        index = routes(item)
        torrents = c.qb_get_json("/api/v2/torrents/info")
        known = {t.get("hash", "").lower(): t for t in torrents}
        item.pop("error", None)
        for src in item["sources"]:
            path = norm(src["path"])
            local = {c.parse_episode(t.get("name", "")) for t in torrents if norm(t.get("save_path")) == path}
            feed = feeds[src["mid"]]
            src["numbers"] = sorted({r[0] for r in feed})
            src["blocked"] = sorted({tag for *_, tags in feed for tag in tags})
            src["restricted"] = sorted({r[0] for r in feed if r[3]})
            for n, h, title, blocked in sorted(feed, key=lambda r: c._variant_rank(r[2])):
                hit = index.get((src["mid"], n))
                if not hit or state[hit[0]] != 3 or str(n) in src["seen"] or n in local:
                    continue
                if set(blocked) - set(src["allow"]):
                    continue
                if h in known and norm(known[h].get("save_path")) != path:
                    item["error"] = "folder"
                    continue
                if h not in known:
                    c.qb_add_magnet("magnet:?xt=urn:btih:" + h, src["path"].replace("\\", "/"), src["season"])
                    known[h] = {"save_path": path}
                src["seen"][str(n)] = h
        item["checked"] = int(time.time())
        store(db, item)


def sync(c, token, only=None):
    for m in load():
        if (only and m["id"] != only) or not m["enabled"]:
            continue
        try:
            sync_one(c, m["id"], token)
        except Exception as ex:
            with transaction() as db:
                item = by_key(load(db), "id").get(m["id"])
                if item and item["rev"] == m["rev"]:
                    item["error"] = str(ex) if isinstance(ex, Invalid) else "sync"
                    store(db, item)
