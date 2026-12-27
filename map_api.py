"""HTTP boundary for the episode matrix. Only server-resolved metadata is stored."""
from __future__ import annotations

import copy
import threading
import time
from urllib.parse import urlsplit

from fastapi import HTTPException, Request
from pydantic import BaseModel, Field, StrictInt

import episode_maps as maps


class Preview(BaseModel):
    links: str = Field(max_length=4096)
    groups: dict[str, StrictInt] = Field(default_factory=dict)


class Save(BaseModel):
    key: str
    rev: StrictInt
    rows: list[list[StrictInt]]
    allow: dict[str, list[str]]
    enabled: bool
    takeover: bool = False


class Watch(BaseModel):
    key: str
    bid: StrictInt
    expected: StrictInt
    desired: StrictInt


def install(app, c, names, invalidate):
    drafts = {}
    lock = threading.Lock()

    def guard(request):
        host = request.headers.get("host", "")
        if (request.headers.get("x-episode-map") != "1"
                or request.url.hostname not in {"localhost", "127.0.0.1", "::1"}
                or urlsplit(request.headers.get("origin", "")).netloc != host):
            raise HTTPException(403, "origin")

    def checked(func, *args):
        try:
            return func(*args)
        except maps.Invalid as ex:
            raise HTTPException(409, str(ex)) from ex
        except Exception as ex:
            raise HTTPException(502, "network") from ex

    def view(item):
        public = copy.deepcopy(item)
        for src in public["sources"]:
            src.pop("path", None)
            src.pop("seen", None)
        public["states"] = maps.statuses(c, item, c.bgm_token(None))
        public["rules"] = sorted(maps.matching_rules(c, item))
        return public

    def refresh(key):
        invalidate()
        threading.Thread(target=maps.sync, args=(c, c.bgm_token(None), key),
                         name="episode-map", daemon=True).start()

    @app.get("/api/maps")
    def listing():
        return [dict(id=m["id"], title=m["sources"][0]["title"], enabled=m["enabled"],
                     bids=sorted(maps.ids([m])[0]), error=m.get("error")) for m in maps.load()]

    @app.get("/api/maps/{key}")
    def detail(key: str):
        item = maps.by_key(maps.load(), "id").get(key)
        if not item:
            raise HTTPException(404, "missing")
        return checked(view, item)

    @app.post("/api/maps/preview")
    def preview(request: Request, body: Preview):
        guard(request)
        item = checked(maps.discover, c, body.links, names, body.groups)
        public = checked(view, item)
        with lock:
            now = time.monotonic()
            for key, (stamp, _) in list(drafts.items()):
                if now - stamp > 1800 or len(drafts) >= 32:
                    drafts.pop(key)
            drafts[item["id"]] = now, item
        return public

    @app.post("/api/maps/save")
    def save(request: Request, body: Save):
        guard(request)
        if not 1 <= len(body.rows) <= 256:
            raise HTTPException(400, "range")
        if body.rev:
            item = maps.by_key(maps.load(), "id").get(body.key)
        else:
            with lock:
                ts, draft = drafts.get(body.key, (0, None))
                item = copy.deepcopy(draft) if time.monotonic()-ts < 1800 else None
        if not item or item["rev"] != body.rev:
            raise HTTPException(409, "stale")
        item.update(enabled=body.enabled, rows=body.rows)
        for src in item["sources"]:
            src["allow"] = sorted(set(body.allow.get(str(src["mid"]), [])) & set(src["blocked"]))
        saved = checked(maps.save, c, item, body.takeover)
        with lock:
            drafts.pop(body.key, None)
        refresh(saved["id"])
        return {"id": saved["id"], "rev": saved["rev"]}

    @app.post("/api/maps/watch")
    def watch(request: Request, body: Watch):
        guard(request)
        state = checked(maps.change, c, body.key, body.bid, body.expected, body.desired)
        refresh(body.key)
        return {"state": state}

    @app.post("/api/maps/sync")
    def sync(request: Request, body: dict):
        guard(request)
        key = body.get("key")
        if not isinstance(key, str) or key not in maps.by_key(maps.load(), "id"):
            raise HTTPException(404, "missing")
        checked(maps.sync, c, c.bgm_token(None), key)
        return detail(key)
