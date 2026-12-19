"""Run the local model over known cases and score it (llm_judge).

    python scripts/llm_eval.py [--cpu]

Show cases fetch live evidence the way the daemon does; release cases use
fixed names. --cpu keeps the model off the graphics card (num_gpu 0), for
running while a game is up. Nothing is written to the verdict cache.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import anime_rss as core  # noqa: E402
import llm_judge  # noqa: E402

SHOWS = [  # bgm id, what it is
    (661692, {"one_shot_season"}),   # 愚者之夜: all 12 on Netflix on 2026-11-26
    (334105, {"movie"}),             # 剧场版 魔法少女小圆 瓦尔普吉斯的回天
    (636680, {"movie"}),             # 剧场版 前桥魔女
    (208829, {"movie"}),             # 少女与战车 最终章 第5话 (theatrical)
    (511936, {"weekly"}),            # Romelia Senki
    (537738, {"weekly"}),            # 暗部共生少女
]
RELEASES = [  # torrent name, mikan title, files, expected (subs, pack)
    ("[NEST] Fool Night S01 [NF WEB-DL 1080p AVC DDP5.1]",
     "[NEST] 愚者之夜 / フールナイト / Fool Night [01-12Fin][NF WEB-DL 1080p AVC AAC][简繁日内封]",
     [f"[NEST] Fool Night - {i:02d} [NF WEB-DL 1080p].mkv" for i in range(1, 13)], ("both", "season")),
    ("Fool Night S01 1080p NF WEB-DL DDP5.1 H 264", "Fool Night S01 1080p NF WEB-DL DDP5.1 H 264",
     [f"Fool.Night.S01E{i:02d}.1080p.NF.WEB-DL.DDP5.1.H.264.mkv" for i in range(1, 13)], ("none", "season")),
    ("[ANi] 暗部共生少女 - 07 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4",
     "[ANi] 暗部共生少女 - 07 [1080P][Baha][WEB-DL][AAC AVC][CHT][MP4]",
     ["[ANi] 暗部共生少女 - 07 [1080P][Baha][WEB-DL][AAC AVC][CHT].mp4"], ("traditional", "single")),
    ("[LoliHouse] Romelia Senki - 12 [WebRip 1080p HEVC-10bit AAC ASSx2].mkv",
     "[LoliHouse] 魔导具师妲莉雅永不妥协 / Romelia Senki - 12 [WebRip 1080p HEVC-10bit AAC][简繁内封字幕]",
     ["[LoliHouse] Romelia Senki - 12 [WebRip 1080p HEVC-10bit AAC ASSx2].mkv"], ("both", "single")),
    ("[Lilith-Raws] X - 03 [Baha][WEB-DL][1080p][AVC AAC][CHT][MP4]", "",
     ["[Lilith-Raws] X - 03 [Baha][WEB-DL][1080p][AVC AAC][CHT][MP4].mp4"], ("traditional", "single")),
    ("[SweetSub] X - 05 [WebRip][1080P][AVC 8bit][JPSC]", "",
     ["[SweetSub] X - 05 [WebRip][1080P][AVC 8bit][JPSC].mp4"], ("simplified", "single")),
    ("Suzume.2022.1080p.AMZN.WEB-DL.DDP5.1.H.264", "Suzume 2022 1080p AMZN WEB-DL DDP5.1 H.264",
     ["Suzume.2022.1080p.AMZN.WEB-DL.DDP5.1.H.264.mkv"], ("none", "movie")),
]


def main() -> None:
    cfg = llm_judge.settings(core.CONFIG)
    if "--cpu" in sys.argv:
        cfg["num_gpu"] = 0
    right = total = 0
    for bgm_id, want in SHOWS:
        ev = core.build_llm_evidence(f"show:{bgm_id}", {})
        label = ev.pop("_label")
        t = time.time()
        out = llm_judge.judge("show", ev, cfg)
        ok = out["kind"] in want
        right += ok
        total += 1
        print(f"{'OK ' if ok else 'BAD'} show {label}: {out['kind']} ({out['confidence']:.2f}, "
              f"{time.time() - t:.0f}s) want {sorted(want)} | {out.get('reason')}", flush=True)
    for name, title, files, want in RELEASES:
        ev = {"torrent_name": name, "mikan_title": title or None,
              "files": [{"name": f} for f in files], "file_count": len(files)}
        t = time.time()
        out = llm_judge.judge("release", ev, cfg)
        ok = (out["subs"], out["pack"]) == want
        right += ok
        total += 1
        print(f"{'OK ' if ok else 'BAD'} release {name[:60]}: {out['subs']}/{out['pack']} "
              f"({out['confidence']:.2f}, {time.time() - t:.0f}s) want {want} | {out.get('reason')}",
              flush=True)
    print(f"== {right}/{total}")


if __name__ == "__main__":
    main()
