"""Local subtitle queue. No media or transcript is sent off this PC.

Listening is subtitle_asr.py and subtitle_lines.py, the wording is subtitle_text.py. This is the queue between
them, what it writes beside the video, and when it leaves the graphics card to somebody else.
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import threading
import time
import uuid

from fastapi import HTTPException, Request

import episode_maps
import llm_judge
import subtitle_lines
import subtitle_names
import subtitle_text
import subtitle_words
from subtitle_text import LANGUAGES, Failure, model_name

ROOT = Path(__file__).resolve().parent
DIR = ROOT / ".subtitles"
DB = ROOT / "subtitles.sqlite3"
_EXE = "Scripts/python.exe" if os.name == "nt" else "bin/python"
PYTHON, TORCH = DIR/"venv"/_EXE, DIR/"torch"/_EXE
# step, the Python it runs in, the graphics memory it needs (GiB), progress when it starts
STEPS = (("songs",PYTHON,0,1), ("voices",TORCH,6,4), ("first",PYTHON,6,12), ("second",TORCH,13,24))
TRANSLATOR = 23
FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)
WAKE = threading.Event()


class Waiting(Exception):
    """The card is somebody else's for now. Carries the reason."""


def tool(name):
    exe = Path(r"C:\Program Files\Jellyfin\Server") / (name+".exe")
    if exe.exists():
        return str(exe)
    found = shutil.which(name)
    if not found:
        raise Failure("tools")
    return found


def probe(file):
    args = [tool("ffprobe"), "-v", "error", "-show_entries",
            "stream=index,codec_type:stream_tags=language:format=duration", "-of", "json", str(file)]
    result = subprocess.run(args, capture_output=True, timeout=45, check=True, creationflags=FLAGS)
    return json.loads(result.stdout)


def sidecar(file):
    for p in file.parent.iterdir():
        if p.suffix.lower() not in {".sub",".srt",".ssa",".ass",".vtt",".idx",".sup",".smi",".ttml"}:
            continue
        if p.name.casefold().startswith(file.stem.casefold()+".") and p.is_file() and p.stat().st_size:
            return True
    return False


def audio(info):
    """(track, language, length in ms) of the sound to listen to, Japanese where there is a choice."""
    found = [s for s in info["streams"] if s["codec_type"]=="audio"]
    if not found:
        raise Failure("audio")
    langs = {"ja":"ja","jpn":"ja","eng":"en","en":"en","chi":"zh","zho":"zh","zh":"zh"}
    def lang(s):
        return langs.get(s.get("tags",{}).get("language","").lower(), "auto")
    stream = next((s for s in found if lang(s)=="ja"),found[0])
    return stream["index"], lang(stream), int(float(info["format"]["duration"])*1000)


def inspect(file):
    if sidecar(file):
        return None
    info = probe(file)
    if any(s["codec_type"]=="subtitle" for s in info["streams"]):
        return None
    return audio(info)


# -- the card -----------------------------------------------------------------

# A program that only keeps its models on the card (a ComfyUI left open) must not hold the queue for days. A film
# render has pauses too: in a week of its log the longest with the process alive and the load under 20% was 6.5 minutes.
IDLE, LOW = 600, 20
_quiet = {}     # other programs on the card: {pid: (last look, its processor seconds then, quiet since)}


def card():
    """(free GiB, load in percent, {pid: processor seconds} of other programs computing on it).

    Or a word for what keeps us from knowing: "psutil" when the package is missing, "reading" for anything else."""
    def smi(query):
        return subprocess.run(["nvidia-smi",query,"--format=csv,noheader,nounits"],capture_output=True,
                              timeout=10,check=True,creationflags=FLAGS).stdout.decode("utf-8","replace").splitlines()
    try:
        import psutil
    except ImportError:
        return "psutil"
    try:
        free, load = (float(x) for x in smi("--query-gpu=memory.free,utilization.gpu")[0].split(","))
        me = psutil.Process()
        ours = {me.pid, *(p.pid for p in me.children(recursive=True))}
        others = {}
        for row in smi("--query-compute-apps=pid,process_name"):
            pid, name = row.split(",")[:2]
            # every window on the desktop is in that list; Python and Blender are there to compute
            if re.fullmatch(r"(python\w*|blender)(\.exe)?",re.split(r"[\\/]",name.strip())[-1],re.I) and int(pid) not in ours:
                with contextlib.suppress(psutil.NoSuchProcess):
                    try:
                        others[int(pid)] = sum(psutil.Process(int(pid)).cpu_times()[:2])
                    except psutil.AccessDenied:
                        others[int(pid)] = None
    except Exception:  # noqa: BLE001
        return "reading"
    return free/1024, load, others


def working(others, load, now):
    """Is one of the other programs at work, or was it within the last ten minutes?

    `load` is the card's when nothing of ours is on it, else None. Then a program's own processor time tells:
    whoever drives a graphics card keeps a core busy with it."""
    for pid in [p for p in _quiet if p not in others]:
        del _quiet[pid]
    for pid, used in others.items():
        at, before, since = _quiet.get(pid,(now,used,now))
        if (load or 0)>=LOW or used is None or used-before > .1*(now-at):
            since = now
        _quiet[pid] = (now,used,since)
    return any(now-since<IDLE for _,_,since in _quiet.values())


def taken(needs=None):
    """Why the card is not ours: "game", "render", "busy", "memory", what we cannot see it without, or None.

    `needs` is the room for something about to be loaded. Without it our own model is on the card already, so
    the load says nothing; what counts then is whether anyone else is at work, or is running out of memory.
    """
    now = card()
    if isinstance(now,str):
        return now
    if llm_judge.running_game():
        return "game"
    if needs and now[1]>=LOW:       # the step of ours that has just ended can still be in the reading
        time.sleep(3)
        now = card()
        if isinstance(now,str):
            return now
    free, load, others = now
    if working(others,load if needs else None,time.time()):
        return "render"
    if needs and load>=50:
        return "busy"
    return "memory" if free < (needs or 1) else None


# -- listening ----------------------------------------------------------------

def neighbours(file):
    """The three episodes next to this one, with their sound: openings and endings repeat in them."""
    files = sorted(p for p in file.parent.iterdir() if p.suffix.lower()==file.suffix.lower() and p.is_file())
    here = files.index(file) if file in files else 0
    out = []
    for p in sorted((p for p in files if p!=file), key=lambda p: abs(files.index(p)-here))[:3]:
        with contextlib.suppress(Failure,OSError,ValueError,KeyError,subprocess.SubprocessError):
            out.append([str(p), audio(probe(p))[0]])
    return out


def listen(work, step, python, stop):
    """Run one step to its end, or end it as soon as `stop` raises: it may be a game that has started."""
    with open(work/(step+".log"),"wb") as log:
        run = subprocess.Popen([str(python),str(ROOT/"subtitle_asr.py"),step,str(work)],stdout=log,stderr=log,
                               stdin=subprocess.DEVNULL,creationflags=FLAGS)
        ends = time.time()+3600
        try:
            while True:
                try:
                    code = run.wait(3)
                    break
                except subprocess.TimeoutExpired:
                    stop()
                    if time.time() > ends:
                        raise Failure("speech") from None
        finally:
            if run.poll() is None:
                import psutil
                with contextlib.suppress(psutil.Error):
                    for child in psutil.Process(run.pid).children(recursive=True):
                        child.kill()
                run.kill()
                run.wait()
    if code or not (work/(step+".json")).exists():
        raise Failure("speech")


def transcribe(file, track, work, prompt="", told=lambda step,at: None, stop=lambda: None):
    """[[start ms, end ms, text, what the second recogniser wrote or ""]]. Finished steps in `work` are kept."""
    if not all(p.exists() for p in (PYTHON,TORCH,DIR/"large-v3/model.bin",DIR/"voices/MelBandRoformer.ckpt",
                                    DIR/"second/config.json",DIR/"aligner/config.json")):
        raise Failure("setup")
    index, language, duration = track
    near = neighbours(file)
    job = dict(file=str(file),track=index,language=language,ffmpeg=tool("ffmpeg"),models=str(DIR),
               neighbours=near,prompt=prompt,listen=subtitle_lines.LISTEN)
    have = {}
    with contextlib.suppress(OSError,ValueError):
        have = json.loads((work/"job.json").read_text("utf-8"))
    # a name more to listen for, added while the job waited, is no reason to begin anew
    if have!=job | dict(prompt=have.get("prompt")):
        shutil.rmtree(work,ignore_errors=True)
        work.mkdir(parents=True)
        (work/"job.json").write_text(json.dumps(job,ensure_ascii=False),"utf-8")
    for step,python,needs,at in STEPS:
        if (work/(step+".json")).exists():
            continue
        told(step,at)
        why = needs and taken(needs)
        if why:
            raise Waiting(why)
        listen(work,step,python,stop)
    songs, first, second = (json.loads((work/(step+".json")).read_text("utf-8")) for step in ("songs","first","second"))
    found = subtitle_lines.compose(second["first"],second["words"],first["speech"],songs,duration/1000)
    if not found:
        raise Failure("silent")
    return found


def timestamp(ms):
    s,m = divmod(int(ms),1000)
    minutes,s = divmod(s,60)
    h,minutes = divmod(minutes,60)
    return f"{h:02}:{minutes:02}:{s:02},{m:03}"


def srt(segments, lines, duration):
    entries=[]
    last=0
    for i,((start,end,*_),text) in enumerate(zip(segments,lines,strict=True)):
        if not text.strip():
            continue
        start=max(last,int(start))
        limit=segments[i+1][0] if i+1<len(segments) else duration
        end=min(duration,limit,max(start+700,int(end)))
        if end<=start:
            raise Failure("timing")
        last=end
        text=" ".join(text.split()).replace("-->", "→")
        entries.append(f"{len(entries)+1}\n{timestamp(start)} --> {timestamp(end)}\n{text}\n\n")
    if not entries:
        raise Failure("silent")
    return "".join(entries)


def write_sub(file, lang, body):
    dest=file.with_name(file.stem+"."+lang+".srt")
    temp=dest.with_name(dest.name+"."+uuid.uuid4().hex+".tmp")
    try:
        temp.write_text(body,encoding="utf-8-sig")
        if sidecar(file):
            raise Failure("exists")
        os.link(temp,dest)
    finally:
        temp.unlink(missing_ok=True)
    return dest


def mark(data):
    return hashlib.sha1(data).hexdigest()


def rewrite(file, lang, body, wrote):
    """Put a new subtitle into the file of the old one, once the old one is copied away.

    The same file, not a new one under its name: the Jellyfin mirror holds a hard link to it. The copy goes to
    .subtitles/backup, because Jellyfin would list anything beside the video."""
    dest = file.with_name(file.stem+"."+lang+".srt")
    if not dest.exists():
        return write_sub(file,lang,body)
    old, new = dest.read_bytes(), body.encode("utf-8-sig")
    if wrote and mark(old)!=wrote:
        raise Failure("edited")
    kept = DIR/"backup"/file.parent.parent.name/file.parent.name/f"{dest.stem}.{time.strftime('%Y%m%d-%H%M%S')}.srt"
    kept.parent.mkdir(parents=True,exist_ok=True)
    kept.write_bytes(old)
    with open(dest,"r+b") as f:
        try:
            f.write(new)
            f.truncate()
        except OSError:
            f.seek(0)
            f.write(old)
            f.truncate()
            raise
    return dest


@contextlib.contextmanager
def database():
    with contextlib.closing(sqlite3.connect(DB, timeout=10)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("""CREATE TABLE IF NOT EXISTS jobs (
            id INTEGER PRIMARY KEY, path TEXT UNIQUE COLLATE NOCASE, folder TEXT,
            stamp TEXT, state TEXT, lang TEXT, error TEXT, progress INTEGER DEFAULT 0,
            transcript TEXT, lines TEXT, duration INTEGER)""")
        have = {r["name"] for r in db.execute("PRAGMA table_info(jobs)")}
        # redo: a finished subtitle that is being made again; wrote: what the file held when we left it;
        # listen: the subtitle_lines.LISTEN its transcript was made with
        for name,kind in (("stage","TEXT"),("redo","INTEGER DEFAULT 0"),("wrote","TEXT"),
                          ("listen","INTEGER DEFAULT 1")):
            if name not in have:
                with contextlib.suppress(sqlite3.OperationalError):     # another thread was first
                    db.execute(f"ALTER TABLE jobs ADD COLUMN {name} {kind}")
        db.execute("CREATE TABLE IF NOT EXISTS seen (hash TEXT PRIMARY KEY, completed INTEGER)")
        db.create_function("automatic", 1, automatic)
        yield db


def fingerprint(file):
    st = file.stat()
    return f"{st.st_size}:{st.st_mtime_ns}"


def folder(core, file):
    root = Path(core.BANGUMI_LIBRARY).resolve()
    path = file.resolve()
    if not path.is_relative_to(root) or path.suffix.lower() not in core.MIRROR_VIDEO_EXT:
        return None
    parts = path.relative_to(root).parts
    if len(parts)<3 or not re.fullmatch(r"\d{4}\.\d{2}", parts[0]):
        return None
    if any(x.lower() in {"extras","specials","bonus","sample","scans"} for x in parts[2:-1]):
        return None
    return root / parts[0] / parts[1]


_ABEMA = re.compile(r"(?<![a-z0-9])abema(?:tv)?(?![a-z0-9])", re.I)
_SUB_TAG = re.compile(
    r"内嵌|內嵌|内封|內封|双语|雙語|字幕版|简[体中日繁]|簡[體中日繁]|繁[体體中日简簡]|"
    r"(?<![a-z0-9])(?:chs|cht|zh[-_ ]?(?:hans|hant|cn|tw)|big5|hard[-_ ]?sub(?:bed|s)?|"
    r"soft[-_ ]?subs?|m(?:ulti)?subs?|eng[-_ ]?subs?|subbed)(?![a-z0-9])|"
    r"[\[【(](?:简|簡|繁|sc|tc|gb|中文|中日)[\]】)]", re.I)


def automatic(path):
    # Check the release name and pack subfolder, never the series title.
    parts = Path(path).parts
    release = parts[-1]
    for i, part in enumerate(parts[:-2]):
        if re.fullmatch(r"\d{4}\.\d{2}", part):
            release = "/".join(parts[i+2:])
            break
    return bool(_ABEMA.search(release) and not _SUB_TAG.search(release))


def show_key(folder):
    path = Path(folder)
    return path.parent.name + "/" + path.name


def completed(core):
    library = Path(core.BANGUMI_LIBRARY)
    root = library.resolve()
    for item in core.qb_get_json("/api/v2/torrents/info?filter=completed"):
        save = Path(item["save_path"])
        if (item.get("progress",0) < 1 or not re.fullmatch("[0-9a-fA-F]{40,64}",item["hash"])
                or not (save.is_relative_to(library) or save.is_relative_to(root))
                or item.get("state") in {"missingFiles","error","moving","checkingUP","checkingResumeData"}):
            continue
        save = save.resolve()
        if not save.is_relative_to(root):
            continue
        parts = save.relative_to(root).parts
        if len(parts) >= 2 and re.fullmatch(r"\d{4}\.\d{2}", parts[0]):
            yield "/".join(parts[:2]), save, item


def discover(core, file):
    show = folder(core, file)
    if show is None:
        return
    stamp = fingerprint(file)
    with database() as db:
        old = db.execute("SELECT stamp,state FROM jobs WHERE path=?", (str(file),)).fetchone()
    if old and old["stamp"] == stamp and old["state"] not in ("missing","failed"):
        return
    try:
        state = "present" if inspect(file) is None else "missing"
        error = None
    except (OSError, ValueError, KeyError, subprocess.SubprocessError, Failure) as ex:
        state = "failed"
        error = str(ex) if isinstance(ex, Failure) else "probe"
    with database() as db:
        db.execute("""INSERT INTO jobs(path,folder,stamp,state,error) VALUES(?,?,?,?,?)
            ON CONFLICT(path) DO UPDATE SET stamp=excluded.stamp, state=excluded.state,
            error=excluded.error, lang=NULL, transcript=NULL, lines=NULL, progress=0,
            stage=NULL, redo=0, wrote=NULL
            WHERE jobs.stamp!=excluded.stamp OR
            (jobs.state IN ('missing','failed') AND excluded.state='present')""",
            (str(file),str(show),stamp,state,error))


def scan(core, selected=None):
    # A completed torrent may be a pack. Never walk a whole save directory
    # based on a single completion flag.
    mapped = {episode_maps.norm(s["path"]) for m in episode_maps.load() for s in m["sources"]}
    root = Path(core.BANGUMI_LIBRARY).resolve()
    checked = []
    with database() as db:
        seen = dict(db.execute("SELECT hash,completed FROM seen"))
        since = seen.get("since",int(time.time())-2*86400)
        db.execute("INSERT OR IGNORE INTO seen VALUES ('since',?)",(since,))
    for title, save, item in completed(core):
        key, end = item["hash"], item.get("completion_on",0)
        if selected is not None:
            if title != selected:
                continue
        elif (seen.get(key) == end or
              (end < since and episode_maps.norm(item["save_path"]) not in mapped)):
            continue
        files = core.qb_get_json("/api/v2/torrents/files?hash="+key)
        complete = bool(files)
        for entry in files:
            if entry.get("priority",1)==0 or entry.get("progress",0)<1:
                continue
            file = save / entry["name"]
            if file.suffix.lower() not in core.MIRROR_VIDEO_EXT:
                continue
            if not file.is_relative_to(root) or not file.resolve().is_relative_to(save.resolve()):
                continue
            if not file.is_file() or file.stat().st_size!=entry["size"]:
                complete = False
                continue
            if selected is None and not automatic(file):
                continue
            if selected is not None:
                show = folder(core, file)
                if not show or show_key(show) != selected:
                    continue
                checked.append(str(file))
            discover(core, file)
        if complete and selected is None:
            with database() as db:
                db.execute("INSERT OR REPLACE INTO seen VALUES(?,?)",(key,end))
    if selected is not None:
        return checked
    with database() as db:
        waiting = list(db.execute("SELECT id,path FROM jobs WHERE state IN ('missing','failed')"))
    for row in waiting:
        file = Path(row["path"])
        if folder(core, file) and file.is_file() and sidecar(file):
            with database() as db:
                db.execute("""UPDATE jobs SET state='present', lines=NULL, transcript=NULL
                    WHERE id=? AND state IN ('missing','failed')""",(row["id"],))


# a finished subtitle that was to be made again and was not: as it was before
KEPT = "state='done', redo=0, progress=100, stage=NULL, transcript=NULL, lines=NULL"


def change(job_id, action, lang, selected=None, ids=None):
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
        if not row:
            raise HTTPException(404)
        if action in ("generate","all") and lang in LANGUAGES:
            scope = "folder=?" if action=="all" else "id=?"
            key = row["folder"] if action=="all" else job_id
            params = [lang, lang, key]
            if selected is None:
                scope += " AND (automatic(path) OR (state='failed' AND lang IS NOT NULL))"
            elif show_key(row["folder"]) != selected:
                raise HTTPException(409)
            if ids is not None:
                if not isinstance(ids, list) or not ids or not all(type(n) is int for n in ids):
                    raise HTTPException(400)
                scope += " AND id IN (" + ",".join("?" for _ in ids) + ")"
                params.extend(ids)
            elif selected is not None and action == "all":
                raise HTTPException(400)
            result = db.execute(f"""UPDATE jobs SET state='queued', error=NULL,
                lines=CASE WHEN lang=? THEN lines END, lang=?, progress=0
                WHERE {scope} AND state IN ('missing','failed')""",params)
        elif action in ("again","again_all"):
            if selected is not None and show_key(row["folder"])!=selected:
                raise HTTPException(409)
            # the language stays: the new subtitle goes into the file of the old one
            result = db.execute(f"""UPDATE jobs SET state='queued', redo=1, error=NULL, stage=NULL, progress=0,
                transcript=NULL, lines=NULL WHERE state='done' AND {"id" if action=="again" else "folder"}=?""",
                (job_id if action=="again" else row["folder"],))
        elif action=="cancel" and row["redo"]:
            result = db.execute(f"""UPDATE jobs SET {KEPT} WHERE id=? AND
                state IN ('queued','ready','listening','translating')""",(job_id,))
        elif action in ("skip","restore","cancel"):
            condition, state = {"skip":("('missing','failed')","skipped"),
                                "restore":("('skipped')","missing"),
                                "cancel":("('queued','ready','listening','translating')","missing")}[action]
            result = db.execute(f"""UPDATE jobs SET state=?, lang=NULL, error=NULL, stage=NULL,
                transcript=NULL,lines=NULL,progress=0 WHERE id=? AND state IN {condition}""",(state,job_id))
        else:
            raise HTTPException(400)
        if not result.rowcount:
            raise HTTPException(409)
    WAKE.set()
    return {"count": result.rowcount}


class Cancelled(Exception):
    pass


def update(row, **values):
    with database() as db:
        sets = ",".join(k+"=?" for k in values)
        result = db.execute(f"UPDATE jobs SET {sets} WHERE id=? AND state=? AND stamp=?",
                            (*values.values(),row["id"],row["state"],row["stamp"]))
        if not result.rowcount:
            raise Cancelled()


# -- what is kept of a finished one --------------------------------------------

_seen = {}      # of the kept files: {path: (when it was written, stamp, listen)}


def record(row):
    """Where both readings of the dialogue and what is shown are written down."""
    show = Path(row["folder"])
    return DIR/"kept"/show.parent.name/show.name/f"{Path(row['path']).stem}.{row['lang']}.json"


def kept(path):
    """What `publish` wrote down, or None. The first files were only the list of lines."""
    try:
        found = json.loads(Path(path).read_text("utf-8"))
    except (OSError,ValueError):
        return None
    return found if isinstance(found,dict) else dict(version=1,stamp=None,listen=1,lines=found)


def reusable(row):
    """Is the transcript from last time still good: the same sound, and listened to the way we would now?"""
    path = record(row)
    try:
        at = path.stat().st_mtime_ns
    except OSError:
        return False
    if path not in _seen or _seen[path][0]!=at:
        found = kept(path) or {}
        _seen[path] = at, found.get("stamp"), found.get("lines") and found.get("listen")
    _, stamp, listen = _seen[path]
    # a file without a stamp is from the first days: then it has to be newer than the video
    return listen==subtitle_lines.LISTEN and (stamp==row["stamp"] if stamp else at>int(row["stamp"].split(":")[1]))


def publish(core, row, file, body, found, bangumi=None):
    show = folder(core,file)
    if not show or fingerprint(file)!=row["stamp"]:
        raise Failure("changed")
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM jobs WHERE id=? AND state='translating' AND stamp=?",
                          (row["id"],row["stamp"])).fetchone():
            raise Cancelled()
        dest = rewrite(file,row["lang"],body,row["wrote"]) if row["redo"] else write_sub(file,row["lang"],body)
        db.execute("""UPDATE jobs SET state='done',progress=100,stage=NULL,redo=0,transcript=NULL,lines=NULL,wrote=?
            WHERE id=?""",(mark(dest.read_bytes()),row["id"]))
    # to trace a wrong line with, and to translate again without listening again
    with contextlib.suppress(OSError):
        path = record(row)
        path.parent.mkdir(parents=True,exist_ok=True)
        temp = path.with_name(uuid.uuid4().hex+".tmp")
        try:
            temp.write_text(json.dumps(dict(version=2,stamp=row["stamp"],listen=row["listen"],bangumi=bangumi,lines=found),
                                       ensure_ascii=False,indent=0),"utf-8")
            os.replace(temp,path)
        finally:
            temp.unlink(missing_ok=True)
    # The regular mirror pass retries if Jellyfin or the video link isn't ready.
    mirror = Path(core.JELLYFIN_MIRROR) / show.parent.name / show.name
    if mirror.is_dir() and (core._mirror_show_subs(show,mirror) or row["redo"]):
        core._jellyfin_refresh()


def subject(core, file):
    """The Bangumi subject an episode belongs to, for its names, or None."""
    show = folder(core,file)
    try:
        where = Path(core.BANGUMI_LIBRARY)/show.parent.name/show.name
        hit = episode_maps.target(core,dict(save_path=str(where),name=file.name))
        if hit:
            return hit[0]
        for rule in core.qb_get_json("/api/v2/rss/rules").values():
            if episode_maps.norm(rule.get("savePath"))==episode_maps.norm(str(where)):
                return core.rule_bgm_id(rule,{})
    except Exception:  # noqa: BLE001 - names help, nothing depends on them
        pass
    return None


def process(core, row):
    file = Path(row["path"])
    if not folder(core,file) or not file.is_file() or fingerprint(file)!=row["stamp"]:
        raise Failure("changed")
    def cast(bangumi):
        return subtitle_names.cast(core,bangumi,show_key(row["folder"]))
    if row["state"]=="listening":
        track = audio(probe(file)) if row["redo"] else inspect(file)
        if track is None:
            raise Failure("exists")
        def stop():
            with database() as db:
                if not db.execute("SELECT 1 FROM jobs WHERE id=? AND state='listening'",(row["id"],)).fetchone():
                    raise Cancelled()
            if llm_judge.running_game():
                raise Waiting("game")
        if row["redo"] and reusable(row):
            segments = [[x["start"],x["end"],x["said"],x["heard"]] for x in kept(record(row))["lines"]]
        else:
            segments = transcribe(file,track,DIR/"work"/str(row["id"]),subtitle_names.hint(cast(subject(core,file))),
                                  lambda step,at: update(row,stage=step,progress=at),stop)
        update(row, transcript=json.dumps(segments), listen=subtitle_lines.LISTEN, duration=track[2], progress=35,
               stage=None, state="ready")
        return
    if not row["redo"] and sidecar(file):
        raise Failure("exists")
    update(row, stage="names")
    segments = [[*seg,""][:4] for seg in json.loads(row["transcript"])]
    bangumi = subject(core,file)
    names = cast(bangumi)
    model = model_name(core.CONFIG)
    def room():
        """Before every request: is the card still ours?"""
        mine = subtitle_text.loaded(model)
        why = taken(None if mine else core.CONFIG.get("subtitle_model_gib",TRANSLATOR))
        if why:
            if mine:
                subtitle_text.unload(model)
            raise Waiting(why)
    def told(shown):
        update(row, stage=None, lines=json.dumps(shown), progress=35+int(64*len(shown)/len(segments)))
    found = subtitle_text.render(segments,names,row["lang"],model,json.loads(row["lines"] or "[]"),room,told)
    with contextlib.suppress(Exception):     # or the next episode waits for the memory this one still holds
        subtitle_text.unload(model)
    publish(core,row,file,srt(segments,[x["shown"] for x in found],row["duration"]),found,bangumi)


def work_once(core):
    """Take one job a stage further. Raises Waiting when the card was needed for something else meanwhile."""
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("""SELECT * FROM jobs WHERE state IN ('queued','ready')
                           ORDER BY transcript IS NOT NULL,id LIMIT 1""").fetchone()
        if not row:
            return False
        row = dict(row)
        before = row["state"]
        row["state"] = "translating" if row["transcript"] else "listening"
        db.execute("UPDATE jobs SET state=? WHERE id=?",(row["state"],row["id"]))
    try:
        process(core,row)
    except Waiting:
        with contextlib.suppress(Cancelled):
            update(row,state=before)
        raise
    except Exception as ex:
        with contextlib.suppress(Cancelled):
            code = "model" if row["state"]=="translating" else "probe"
            if isinstance(ex,Failure):
                code = str(ex)
            elif isinstance(ex,PermissionError):
                code = "write"
            if row["redo"]:
                with database() as db:
                    db.execute(f"UPDATE jobs SET {KEPT}, error=? WHERE id=? AND state=?",(code,row["id"],row["state"]))
            elif code=="exists":
                update(row,state="present",lines=None,transcript=None)
            else:
                update(row,state="failed",error=code)
    return True


class Queue:
    def __init__(self, core):
        self.core = core
        self.scan_status = "scanning"
        self.paused = False     # or why, see taken()
        self.free = None        # since when the card has been nobody's

    def monitor(self):
        while True:
            try:
                scan(self.core)
                self.scan_status = "ok"
            except Exception:
                self.scan_status = "offline"
            time.sleep(60)

    def held(self, now):
        """Why to wait. A card that is free once may be between two clips of a render, so it has to stay free."""
        why = taken(6)
        if why:
            self.free = None
            return why
        self.free = self.free or now
        return False if now-self.free >= 40 else self.paused or "look"

    def sweep(self):
        """The sound of an episode is 200 MB. It goes when nobody is going to listen to it any more."""
        if (DIR/"work").is_dir():
            with database() as db:
                wanted = {str(r["id"]) for r in db.execute("SELECT id FROM jobs WHERE state IN ('queued','listening')")}
            for work in (DIR/"work").iterdir():
                if work.name.isdigit() and work.name not in wanted:
                    shutil.rmtree(work,ignore_errors=True)

    def worker(self):
        with database() as db:
            db.execute("""UPDATE jobs SET state=CASE WHEN transcript IS NULL THEN 'queued' ELSE 'ready' END
                WHERE state IN ('listening','translating')""")
        while True:
            WAKE.clear()
            try:
                self.sweep()
                with database() as db:
                    pending = db.execute("SELECT 1 FROM jobs WHERE state IN ('ready','queued') LIMIT 1").fetchone()
                if not pending:
                    self.free = None
                    _quiet.clear()      # nobody looks while nothing waits, so nobody knows who was idle
                self.paused = self.held(time.time()) if pending else False
                if pending and not self.paused and work_once(self.core):
                    continue
            except Waiting as ex:
                self.paused, self.free = str(ex), None
            except Exception:
                import traceback
                traceback.print_exc()
            WAKE.wait(20)

    def start(self):
        for fn in [self.monitor,self.worker]:
            threading.Thread(target=fn,daemon=True).start()

    def status(self, selected: str | None = None):
        jobs, catalog = [], episode_maps.load()
        with database() as db:
            for r in db.execute("""SELECT id,path,folder,stamp,state,lang,error,progress,stage,redo FROM jobs
                WHERE state!='present' ORDER BY folder DESC,path"""):
                show = Path(r["folder"])
                suggested = automatic(r["path"])
                if selected is not None:
                    if show_key(show) != selected:
                        continue
                elif r["state"] in ("missing", "skipped", "failed") and not r["lang"]:
                    if not suggested or r["state"] == "failed":
                        continue
                # several shows can share one release folder: whose episode is this?
                where = Path(self.core.BANGUMI_LIBRARY) / show.parent.name / show.name  # as configured: jobs keep the resolved path
                hit = episode_maps.target(self.core, dict(save_path=str(where), name=Path(r["path"]).name), catalog)
                jobs.append(dict(id=r["id"],show=show.name,cour=show.parent.name,bgm_id=hit[0] if hit else None,
                                 file=Path(r["path"]).name, state=r["state"],lang=r["lang"],
                                 error=r["error"],progress=r["progress"],stage=r["stage"],redo=bool(r["redo"]),
                                 reuse=(r["state"]=="done" or bool(r["redo"])) and reusable(r)))
        return dict(scan=self.scan_status,paused=self.paused,jobs=jobs)


def install(app, core):
    queue = Queue(core)
    app.get("/api/subtitles")(queue.status)

    @app.get("/api/subtitles/shows")
    def choices():
        return sorted({title for title, _, _ in completed(core)}, reverse=True)

    def check_request(request):
        origin = request.headers.get("origin")
        if (request.headers.get("x-subtitles")!="1" or
                (origin and origin!=f"{request.url.scheme}://{request.url.netloc}")):
            raise HTTPException(403)

    subtitle_words.install(app,core,check_request)      # before /{job_id}, which would take its addresses

    @app.post("/api/subtitles/check")
    def check(request: Request, body: dict):
        check_request(request)
        title = body.get("selected")
        if not isinstance(title, str) or not title:
            raise HTTPException(400)
        checked = set(scan(core, title))
        with database() as db:
            return {"ids": [r["id"] for r in db.execute("SELECT id,path FROM jobs")
                            if r["path"] in checked]}

    @app.post("/api/subtitles/{job_id}")
    def action(job_id:int, request:Request, body:dict):
        check_request(request)
        if not isinstance(body.get("lang",""),str):
            raise HTTPException(400)
        return change(job_id,body.get("action"),body.get("lang"),body.get("selected"),body.get("ids"))

    return queue
