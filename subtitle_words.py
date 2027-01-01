"""The word list of a show: how the user wants its names written in Chinese. It stays on this PC, in .subtitles/words.

The other subtitle modules read it, so none of them is imported up here.
"""
from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path
import re
import threading
import uuid

from fastapi import HTTPException, Request

DIR = Path(__file__).resolve().parent / ".subtitles"
MOST, LONGEST = 200, 60
# "2027.01/Folder". Windows drops dots and spaces at the end of a name, so ".." and its like end here too
_SHOW = re.compile(r'\d{4}\.\d{2}/[^/\\:*?"<>|\x00-\x1f]*[^/\\:*?"<>|\x00-\x1f. ]',re.A)
_KANA = re.compile(r"[ぁ-ゖァ-ヺー・\s]*")
_lock = threading.Lock()
_last = (None,[],[],{})     # (the files and their times, lines, Bangumi's names, uses) of the show last looked at


def _known(show):
    return isinstance(show,str) and bool(_SHOW.fullmatch(show))


def _bare(ja):
    """A name without its spaces, which is how it is looked up: 見本 花子 and 見本花子 are one."""
    return re.sub(r"\s","",ja)


def _file(show):
    return DIR/"words"/(show+".json")


def _read(show):
    try:
        data = json.loads(_file(show).read_text("utf-8"))
    except FileNotFoundError:
        return []
    return [dict(ja=w["ja"],zh=w["zh"],read=w.get("read","")) for w in data]


def entries(show):
    """[{ja, zh, read}] of a show ("2027.01/Folder"), or [] when there is none or it cannot be read."""
    with contextlib.suppress(OSError,ValueError,KeyError,TypeError,AttributeError):
        with _lock:     # Windows lets nobody put a file in the place of one that is being read
            return _read(show) if _known(show) else []
    return []


def change(show, ja, zh, read="", was=""):
    """Add a pair or put it in the place of the one for `ja`, or for `was` when the Japanese changed too.
    Without `zh` it goes."""
    with _lock:
        have = _read(show)      # a list that cannot be read must not be written over, so this may raise
        at = next((i for i,w in enumerate(have) if _bare(w["ja"])==_bare(was or ja)),len(have))
        def others(part):
            return [w for w in part if _bare(w["ja"]) not in (_bare(ja),_bare(was))]
        new = others(have[:at])+([dict(ja=ja,zh=zh,read=read)] if zh else [])+others(have[at:])
        if len(new)>max(MOST,len(have)):
            raise HTTPException(409)
        file = _file(show)
        file.parent.mkdir(parents=True,exist_ok=True)
        temp = file.with_name(uuid.uuid4().hex+".tmp")
        try:
            temp.write_text(json.dumps(new,ensure_ascii=False,indent=0),"utf-8")
            os.replace(temp,file)
        finally:
            temp.unlink(missing_ok=True)


def _kept(show, library):
    """What is written down of each episode of a show that is there. One can have two, in two languages, and one whose
    video was replaced under another name leaves its own behind."""
    there = {p.stem for p in (Path(library)/show).rglob("*")} if _known(show) else set()
    found = {f.name.rsplit(".",2)[0]:f for f in sorted((DIR/"kept"/show).glob("*.json"))} if there else {}
    return [f for stem,f in found.items() if stem in there]


def _lines(files):
    """(all lines in these files, the Bangumi numbers they are of). An older file is the list of lines itself and has no
    number: then the numbers are None when no other file has one."""
    lines, numbers = [], None
    for file in files:
        with contextlib.suppress(OSError,ValueError,KeyError,TypeError):
            data = json.loads(file.read_text("utf-8"))
            lines += data if isinstance(data,list) else data["lines"]
            if isinstance(data,dict) and "bangumi" in data:
                numbers = [*(numbers or []),*([data["bangumi"]] if data["bangumi"] else [])]
    return lines, numbers and list(dict.fromkeys(numbers))


def _cast(file):
    """One cached list of Bangumi's names. An older file is the list itself, with the reading behind the name."""
    data = json.loads(file.read_text("utf-8"))
    if not isinstance(data,list):
        return data["names"]
    found = []
    for n in data:
        ja, _, read = n["ja"].partition(" (")
        found.append(dict(ja=_bare(ja) if re.search("[ぁ-ヺ一-鿿]",ja) else ja,read=[read.rstrip(")")] if read else [],
                          short=[p for p in re.split(r"[\s・=＝]+",ja) if len(p)>1],
                          zh=n["zh"],en=n["en"],zh_short={},kind="group" if n.get("group") else "person",
                          lead=n["lead"],own=False,user=False,sound={}))
    return found


def _names(lines, numbers):
    """Bangumi's names for a show. A folder can hold the seasons of several numbers."""
    casts = []
    for file in sorted((DIR/"names").glob("*.json")) if numbers is None else [DIR/"names"/f"{n}.json" for n in numbers]:
        with contextlib.suppress(OSError,ValueError,KeyError,TypeError,AttributeError):
            casts.append(_cast(file))
    if numbers is None and casts:
        # nothing says which list is this show's but the lines: it is the one that most names in them are from. A name of
        # one character is in the lines of any show.
        spoken = "\n".join([t for r in lines for t in (r.get("said"),r.get("heard")) if t])
        def held(names):
            return sum(any(len(f)>1 and f in spoken for f in (n["ja"],*n["short"])) for n in names)
        casts = [max(casts,key=held)]
    return list({n["ja"]:n for names in reversed(casts) for n in names}.values())


def listing(show, library):
    """What the desk shows: the user's pairs, and Bangumi's names in the subtitles so far. Reads files on this PC only."""
    import subtitle_names
    global _last
    kept = _kept(show,library)
    stamp = [(str(f),f.stat().st_mtime_ns) for f in (*kept,*sorted((DIR/"names").glob("*.json")))]
    last = _last
    if last[0]!=stamp:
        lines, numbers = _lines(kept)
        names = _names(lines,numbers)
        last = _last = (stamp,lines,names,subtitle_names.uses(names,lines))
    _, lines, names, used = last
    with _lock:
        words = _read(show)
    mine = subtitle_names.with_words(names,words)[:len(words)]
    count = subtitle_names.uses(mine,lines)
    for w,n in zip(words,mine):
        w["lines"] = count.get(n["ja"],0)
    own = {_bare(w["ja"]) for w in words}
    found = [dict(ja=n["ja"],zh=n["zh"],kind=n["kind"],lines=used[n["ja"]]) for n in names
             if n["ja"] in used and _bare(n["ja"]) not in own]
    return dict(words=words,names=sorted(found,key=lambda n: -n["lines"]))


def install(app, core, guard):
    """Goes before the route for /api/subtitles/{job_id}, which would take "words" for a number."""

    @app.get("/api/subtitles/words")
    def words(show: str):
        if not _known(show):
            raise HTTPException(400)
        return listing(show,core.BANGUMI_LIBRARY)

    @app.post("/api/subtitles/words")
    def save(request: Request, body: dict):
        guard(request)
        show, *given = (body.get(k,"") for k in ("show","ja","zh","read","was"))
        if not _known(show) or not all(isinstance(v,str) for v in given):
            raise HTTPException(400)
        ja, zh, read, was = (v.strip() for v in given)
        if (not ja or max(map(len,(ja,zh,read)))>LONGEST or re.search(r"[\x00-\x1f]",ja+zh) or
                not _KANA.fullmatch(read)):
            raise HTTPException(400)
        if not (Path(core.BANGUMI_LIBRARY)/show).is_dir():
            raise HTTPException(404)
        change(show,ja,zh,read,was)
        return listing(show,core.BANGUMI_LIBRARY)
