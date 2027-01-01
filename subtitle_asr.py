"""One step of listening to an episode, in a process of its own: when it ends, its models leave the card.

    python subtitle_asr.py STEP FOLDER

FOLDER/job.json names the sound, and every step leaves its result there as STEP.json.
    songs   openings and endings: what an episode shares with its neighbours. No model.
    voices  voices apart from music and effects (Mel-Band RoFormer)
    first   the first hearing, with the time of every word (Whisper large-v3)
    second  another hearing, and when each word of both was said (Qwen3-ASR and its aligner)
"""
import json
import math
import os
from pathlib import Path
import subprocess
import sys

import numpy as np

import subtitle_lines as lines

RATE = 16000
# what the second recogniser calls them; for these it also has an aligner
SPOKEN = {"ja":"Japanese", "zh":"Chinese", "en":"English", "ko":"Korean", "fr":"French", "de":"German",
          "es":"Spanish", "it":"Italian", "pt":"Portuguese", "ru":"Russian", "yue":"Cantonese"}


def decode(job, file, track, rate, channels=1):
    cmd = [job["ffmpeg"], "-nostdin", "-v", "error", "-i", file, "-map", f"0:{track}", "-vn",
           "-ar", str(rate), "-ac", str(channels), "-f", "s16le", "pipe:1"]
    pcm = subprocess.run(cmd, stdout=subprocess.PIPE, check=True, timeout=1200).stdout
    return np.frombuffer(pcm, np.int16).astype(np.float32) / 32768


def sound(folder, name):
    return np.fromfile(folder/(name+".raw"), np.int16).astype(np.float32) / 32768


def result(folder, step):
    file = folder/(step+".json")
    return json.loads(file.read_text("utf-8")) if file.exists() else None


# -- songs --------------------------------------------------------------------

def shared(a, b, rate=8000, least=40, look=8, close=.5):
    """Spans of `a`, in seconds, that `b` holds too, sound for sound."""
    coarse = lambda x: x[:len(x)//4*4].reshape(-1, 4).mean(1)
    x, y, r = coarse(a), coarse(b), rate//4
    n = look*r
    if min(len(x), len(y)) <= n:
        return []
    size = 1 << math.ceil(math.log2(len(y)+n))
    whole = np.fft.rfft(y, size)
    power = np.concatenate(([0], np.cumsum(y.astype(np.float64)**2)))
    loud = np.sqrt(np.maximum(power[n:]-power[:-n], 1e-6))
    step = rate//4      # a quarter of a second at a time
    found = []
    for at in range(0, len(x)-n, (least-look-2)*r):
        if any(s*r <= at and at+n <= e*r for s, e in found):
            continue
        w = x[at:at+n]
        level = float(np.linalg.norm(w))
        if level < .05:
            continue
        c = np.fft.irfft(whole*np.conj(np.fft.rfft(w, size)), size)[:len(loud)] / (loud*level)
        best = int(c.argmax())
        if c[best] < .7:
            continue
        w = a[at*4:(at+n)*4]
        def same(shift):
            v = b[max(0, at*4+shift):][:len(w)]
            return float(v@w[:len(v)]) / (float(np.linalg.norm(v)*np.linalg.norm(w))+1e-6)
        shift = max(range((best-at)*4-8, (best-at)*4+9), key=same)
        def good(i):
            p, q = a[i*step:(i+1)*step], b[i*step+shift:(i+1)*step+shift] if i*step+shift >= 0 else a[:0]
            return len(p) == len(q) == step and float(p@q) > close*float(np.linalg.norm(p)*np.linalg.norm(q)) > 0
        ends = []
        for way in (-1, 1):
            i = last = at*4//step + (look*4 if way > 0 else 0)
            while abs(i-last) <= 12 and i >= 0:     # three seconds of something else end it
                if good(i):
                    last = i
                i += way
            ends.append(last)
        if ends[1]+1-ends[0] >= least*4:
            found.append((ends[0]/4, (ends[1]+1)/4))
    return lines.join(found)


def songs(folder, job):
    """A recap repeats the episode before it, an opening repeats in most: so more than one has to agree."""
    mine = decode(job, job["file"], job["track"], 8000)
    hits = [shared(mine, decode(job, file, track, 8000)) for file, track in job["neighbours"]]
    need = min(2, len(hits))
    edges = sorted({t for h in hits for s in h for t in s})
    spans = [(a, b) for a, b in zip(edges, edges[1:])
             if sum(any(s <= a and b <= e for s, e in h) for h in hits) >= need]
    return [s for s in lines.join(spans, .3) if s[1]-s[0] >= 40]


# -- voices -------------------------------------------------------------------

def voices(folder, job):
    import torch
    from bs_roformer import MelBandRoformer
    (decode(job, job["file"], job["track"], RATE)*32767).astype(np.int16).tofile(folder/"mix.raw")
    x = torch.from_numpy(decode(job, job["file"], job["track"], 44100, 2).reshape(-1, 2).T.copy())
    model = MelBandRoformer(dim=384, depth=6, stereo=True, num_stems=1, time_transformer_depth=1,
                            freq_transformer_depth=1, num_bands=60, dim_head=64, heads=8, attn_dropout=0.,
                            ff_dropout=0., flash_attn=True, dim_freqs_in=1025, sample_rate=44100,
                            stft_n_fft=2048, stft_hop_length=441, stft_win_length=2048, mask_estimator_depth=2)
    model.load_state_dict(torch.load(Path(job["models"])/"voices"/"MelBandRoformer.ckpt", map_location="cpu", weights_only=True))
    model = model.cuda().eval()
    size, hop = 352800, 176400
    fade = torch.hann_window(size, periodic=True)
    total = x.shape[1]
    x = torch.nn.functional.pad(x, (hop, size))
    out, weight = torch.zeros(x.shape[1]), torch.zeros(x.shape[1])
    starts = range(0, total+hop, hop)
    with torch.inference_mode(), torch.autocast("cuda", torch.float16):
        for i in range(0, len(starts), 4):
            batch = starts[i:i+4]
            heard = model(torch.stack([x[:, s:s+size] for s in batch]).cuda()).float().mean(1).cpu()
            for s, v in zip(batch, heard):
                out[s:s+size] += v*fade
                weight[s:s+size] += fade
    out = (out/weight.clamp_min(1e-4))[hop:hop+total].clamp(-1, 1)
    pcm = (out.numpy()*32767).astype(np.int16).tobytes()
    subprocess.run([job["ffmpeg"], "-nostdin", "-v", "error", "-y", "-f", "s16le", "-ar", "44100", "-ac", "1", "-i",
                    "pipe:0", "-ar", str(RATE), "-f", "s16le", str(folder/"voices.raw")], input=pcm, check=True)
    return {}


# -- hearing ------------------------------------------------------------------

def breathe(x, spans, longest=18.0):
    """Cut a stretch without a pause at its quietest moment."""
    out = []
    for a, b in spans:
        while b-a > longest:
            lo = int((a+longest/2)*RATE)
            part = np.abs(x[lo:int((a+longest)*RATE)])
            part = part[:len(part)//1600*1600].reshape(-1, 1600).mean(1)
            c = lo/RATE + .1*int(part.argmin()) + .05
            out.append((a, c-.01))
            a = c+.01
        out.append((a, b))
    return out


def loud(x, speech):
    """Where the separated voices are about as loud as speech is in this episode: the detector passes over
    whispers and shouts that are plainly there once the music is gone."""
    size = RATE//20
    level = 10*np.log10((x[:len(x)//size*size].reshape(-1, size)**2).mean(1) + 1e-10)
    heard = np.zeros(len(level), bool)
    for a, b in speech:
        heard[int(a*20):int(b*20)] = True
    if not heard.any():
        return []
    on = np.flatnonzero(np.diff(np.r_[False, level > max(np.median(level[heard])-14, -52), False]))
    spans = lines.join([(a/20, b/20) for a, b in on.reshape(-1, 2)], .25)
    return [(a, b) for a, b in spans if b-a >= .3]


def missed(speech, words, least=.8):
    """Voices without a word."""
    gaps = lines.without(speech, [(w[0]-.2, w[1]+.2) for w in words])
    return [(a, b) for a, b in gaps if b-a >= least]


def first(folder, job):
    from faster_whisper import WhisperModel
    from faster_whisper.vad import VadOptions, get_speech_timestamps
    x, mix = sound(folder, "voices"), sound(folder, "mix")
    def active(x, level):
        options = VadOptions(threshold=level, min_speech_duration_ms=150, min_silence_duration_ms=250, speech_pad_ms=120)
        return [(s["start"]/RATE, s["end"]/RATE) for s in get_speech_timestamps(x, options)]
    spans = active(mix, .5) + active(x, .35)
    speech = lines.without(lines.join(spans + loud(x, spans), .1), result(folder, "songs") or [])
    speech = [s for s in speech if s[1]-s[0] >= .15]
    model = WhisperModel(str(Path(job["models"])/"large-v3"), device="cuda", compute_type="float16",
                         local_files_only=True, cpu_threads=4)
    parts = lines.widen(lines.pieces(breathe(x, speech)), len(x)/RATE)
    language = job["language"]
    if language == "auto" and parts:
        sample = np.concatenate([x[int(a*RATE):int(b*RATE)] for a, b in parts[len(parts)//4:][:6]])
        language = model.detect_language(sample, language_detection_segments=4)[0]
    def hear(x, spans, prompt=None, **loose):
        words = []
        for a, b in spans:
            found, _ = model.transcribe(x[int(a*RATE):int(b*RATE)], language=language, beam_size=5,
                                        word_timestamps=True, condition_on_previous_text=False,
                                        initial_prompt=prompt, **loose)
            for seg in found:
                if seg.compression_ratio > 2.6 or seg.avg_logprob < (-1 if loose else -1.2):
                    continue
                if (loose or seg.no_speech_prob > .6) and lines.phantom(seg.text):
                    continue
                words.extend([a+w.start, a+w.end, w.word, w.probability] for w in seg.words or [])
        return words
    # the names it may hear, and an example of punctuation, which it then writes too
    words = hear(x, parts, job["prompt"] if language == "ja" else None)
    # voices it had nothing to say about: once more with the music in, and less picky
    words = lines.fill(words, hear(mix, lines.widen(missed(speech, words), len(x)/RATE),
                                   no_speech_threshold=None, log_prob_threshold=None, temperature=0))
    return dict(language=language, speech=speech, pieces=parts, words=words)


def second(folder, job):
    import torch
    from qwen_asr import Qwen3ASRModel
    x, before = sound(folder, "voices"), result(folder, "first")
    language = SPOKEN.get(before["language"])
    if not language or not before["pieces"]:
        return dict(words=[], first=before["words"])
    place = dict(dtype=torch.bfloat16, device_map="cuda:0")
    model = Qwen3ASRModel.from_pretrained(str(Path(job["models"])/"second"), max_inference_batch_size=12, max_new_tokens=400,
                                          forced_aligner=str(Path(job["models"])/"aligner"), forced_aligner_kwargs=place, **place)
    clip = lambda a, b: (x[int(a*RATE):int(b*RATE)], RATE)
    timed = lambda text, found, a: lines.attach(text, [(a+t.start_time, a+t.end_time, t.text) for t in found or []])
    # no list of names as context: over music and shouting it writes the list down
    spans = before["pieces"]
    heard = model.transcribe(audio=[clip(*s) for s in spans], language=language, return_time_stamps=True)
    words = [u for (a, _), h in zip(spans, heard) if h.text for u in timed(h.text, h.time_stamps, a)]
    # what Whisper wrote, with better times than its own
    told = [(a, b, [w for w in before["words"] if a <= (w[0]+w[1])/2 <= b]) for a, b in spans]
    told = [(a, b, own, "".join(w[2] for w in own).strip()) for a, b, own in told]
    told = [t for t in told if lines.plain(t[3])]
    first_words = []
    for i in range(0, len(told), 12):
        part = told[i:i+12]
        found = model.forced_aligner.align([clip(a, b) for a, b, *_ in part], [t for *_, t in part], [language]*len(part))
        for (a, _, own, text), times in zip(part, found):
            first_words += lines.trust(timed(text, times, a), own)
    return dict(words=words, first=first_words)


def main():
    step, folder = sys.argv[1], Path(sys.argv[2])
    os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TRANSFORMERS_OFFLINE="1")
    if os.name == "nt" and step == "first":
        paths = list((Path(sys.prefix)/"Lib"/"site-packages"/"nvidia").glob("*/bin"))
        os.environ["PATH"] = os.pathsep.join([*(str(p) for p in paths), os.environ["PATH"]])
        handles = [os.add_dll_directory(str(p)) for p in paths]  # noqa: F841 - closed with the process
    found = globals()[step](folder, json.loads((folder/"job.json").read_text("utf-8")))
    part = folder/(step+".part")
    part.write_text(json.dumps(found, ensure_ascii=False), "utf-8")
    part.replace(folder/(step+".json"))


if __name__ == "__main__":
    main()
