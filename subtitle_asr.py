"""Isolated GPU process. Emit timestamped speech only, then release VRAM."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
MODEL = ROOT / ".subtitles" / "large-v3"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("file")
    parser.add_argument("ffmpeg")
    parser.add_argument("track")
    parser.add_argument("language")
    args = parser.parse_args()
    os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    if os.name == "nt":
        paths = list((Path(sys.prefix)/"Lib"/"site-packages"/"nvidia").glob("*/bin"))
        os.environ["PATH"] = os.pathsep.join([*(str(p) for p in paths), os.environ["PATH"]])
        handles = [os.add_dll_directory(str(p)) for p in paths]
    import numpy as np
    from faster_whisper import WhisperModel

    cmd = [args.ffmpeg, "-nostdin", "-v", "error", "-i", args.file, "-map", "0:"+args.track,
           "-vn", "-ar", "16000", "-ac", "1", "-f", "s16le", "pipe:1"]
    pcm = subprocess.run(cmd, stdout=subprocess.PIPE, check=True, timeout=1200).stdout
    audio = np.frombuffer(pcm, dtype=np.int16).astype(np.float32)/32768
    del pcm
    model = WhisperModel(str(MODEL), device="cuda", compute_type="float16",
                         local_files_only=True, cpu_threads=4)
    found, meta = model.transcribe(audio, language=None if args.language=="auto" else args.language,
                                   task="transcribe", word_timestamps=True, beam_size=5, vad_filter=True,
                                   condition_on_previous_text=False,
                                   vad_parameters=dict(min_silence_duration_ms=550))
    segments = []
    for seg in found:
        if not seg.text.strip() or seg.no_speech_prob >= .85:
            continue
        words = seg.words or [seg]
        start, text = words[0].start, ""
        for i, w in enumerate(words):
            text += getattr(w, "word", seg.text)
            if (i == len(words)-1 or
                    (w.end-start >= .7 and (text.rstrip().endswith(tuple("。！？.!?")) or
                                            w.end-start >= 5 or len(text) >= 38))):
                a, b = round(start*1000), round(w.end*1000)
                if text.strip():
                    if segments and a <= segments[-1][0]:
                        segments[-1][2] += text
                        segments[-1][1] = max(segments[-1][1], b)
                    else:
                        segments.append([a, b, text.strip()])
                text = ""
                if i+1 < len(words):
                    start = words[i+1].start
    print(json.dumps(dict(language=meta.language, segments=segments)))


if __name__ == "__main__":
    main()
