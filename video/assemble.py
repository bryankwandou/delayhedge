"""Assemble the DelayHedge demo from the recorder's frames + timeline.

- drops the cut ranges (page loads), keeps real timing everywhere else
- places each voice-over line at its scene mark
- music bed ducked under the voice, loudness normalised to -16 LUFS
- burned-in captions (skipped on the title cards, which carry their own text)

usage: python video/assemble.py
"""
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "out", "raw")
OUT = os.path.join(HERE, "out")
MUSIC = os.path.expanduser("~/.claude/skills/promo-video/music/the-upbeat-inspiring-corporate-142313.mp3")
WHOOSH = os.path.expanduser("~/.claude/skills/video-effects/public/sfx/whoosh.mp3")

tl = json.load(open(os.path.join(RAW, "timeline.json"), encoding="utf-8"))
lines = dict(json.load(open(os.path.join(HERE, "vo", "lines.json"), encoding="utf-8")))
dur = json.load(open(os.path.join(HERE, "vo", "durations.json"), encoding="utf-8"))
cuts = tl["cuts"]
t0 = tl["tStart"]


def mapped(t):
    """Seconds from the start of the edit, with cut ranges removed."""
    removed = 0.0
    for a, b in cuts:
        if t > a:
            removed += min(t, b) - a
    return t - t0 - removed


def in_cut(t):
    return any(a <= t < b for a, b in cuts)


frames = sorted((f for f in tl["frames"] if f["t"] >= t0 and not in_cut(f["t"])), key=lambda f: f["t"])
total = mapped(tl["tEnd"])
print(f"{len(frames)} frames kept, edit length {total:.2f}s")

# ---- video: variable-rate frame list -> constant 30 fps
lst = os.path.join(RAW, "frames.ffconcat")
with open(lst, "w", encoding="utf-8") as fh:
    fh.write("ffconcat version 1.0\n")
    for i, f in enumerate(frames):
        start = mapped(f["t"])
        end = mapped(frames[i + 1]["t"]) if i + 1 < len(frames) else total
        fh.write(f"file 'frames/{f['file']}'\nduration {max(end - start, 0.001):.4f}\n")
    fh.write(f"file 'frames/{frames[-1]['file']}'\n")

silent = os.path.join(OUT, "video-silent.mp4")
subprocess.run(
    ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst,
     "-vf", f"fps=30,format=yuv420p,fade=t=in:st=0:d=0.4,fade=t=out:st={total - 0.8:.2f}:d=0.8",
     "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-t", f"{total:.2f}", silent],
    check=True,
)

# ---- voice-over placement
starts = {m["key"]: mapped(m["t"]) + m["voOffset"] for m in tl["marks"]}
keys = [m["key"] for m in tl["marks"]]

# ---- captions: sentence timings from edge-tts, numbers written the way people read them
DISPLAY = [
    ("two hundred fifty test dollars", "$250 in test dollars"),
    ("United twelve oh five", "United 1205"),
    ("a hundred dollars", "$100"),
    ("pays one dollar", "pays $1"),
    ("the PREDICT pm-AMM", "the $PREDICT pm-AMM"),
]


def tsec(x):
    h, m, rest = x.split(":")
    sec, ms = rest.split(",")
    return int(h) * 3600 + int(m) * 60 + int(sec) + int(ms) / 1000


def split_long(text):
    if len(text) <= 64:
        return [text]
    mid = len(text) // 2
    commas = [m.start() for m in re.finditer(r",\s", text)]
    if commas:
        c = min(commas, key=lambda x: abs(x - mid))
        return [text[: c + 1], text[c + 2 :]]
    words = text.split()
    h = len(words) // 2
    return [" ".join(words[:h]), " ".join(words[h:])]


def ts(s):
    ms = int(round(s * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


srt = []
for k in keys:
    if k in ("01-hook", "12-outro"):
        continue
    raw = open(os.path.join(HERE, "vo", f"{k}.srt"), encoding="utf-8").read().strip()
    for block in re.split(r"\n\s*\n", raw):
        rows = block.strip().splitlines()
        if len(rows) < 3:
            continue
        a, b = [tsec(x.strip()) for x in rows[1].split("-->")]
        text = " ".join(rows[2:]).strip()
        for src, dst in DISPLAY:
            text = text.replace(src, dst)
        parts = split_long(text)
        span = b - a
        weights = [len(x) for x in parts]
        cur = a
        for part, w in zip(parts, weights):
            d = span * w / sum(weights)
            srt.append((starts[k] + cur, starts[k] + cur + d - 0.04, part))
            cur += d
srt_path = os.path.join(OUT, "captions.srt")
with open(srt_path, "w", encoding="utf-8") as fh:
    for i, (a, b, c) in enumerate(srt, 1):
        fh.write(f"{i}\n{ts(a)} --> {ts(b)}\n{c}\n\n")

# ---- audio mix
inputs = ["-i", silent]
filt = []
for i, k in enumerate(keys):
    inputs += ["-i", os.path.join(HERE, "vo", f"{k}.mp3")]
    ms = int(starts[k] * 1000)
    filt.append(f"[{i + 1}:a]aresample=48000,adelay={ms}|{ms},apad[v{i}]")
n = len(keys)
inputs += ["-i", MUSIC]
music_idx = n + 1
inputs += ["-i", WHOOSH, "-i", WHOOSH]
w1, w2 = n + 2, n + 3
vo_mix = "".join(f"[v{i}]" for i in range(n))
filt.append(f"{vo_mix}amix=inputs={n}:normalize=0:duration=longest,atrim=0:{total:.2f},asplit=2[vo][key]")
filt.append(
    f"[{music_idx}:a]aresample=48000,atrim=0:{total:.2f},volume=0.30,"
    f"afade=t=in:st=0:d=1.2,afade=t=out:st={total - 3.5:.2f}:d=3.5[mus]"
)
filt.append("[mus][key]sidechaincompress=threshold=0.02:ratio=9:attack=15:release=450:makeup=1[duck]")
s2, s12 = starts["02-idea"] - 0.25 - 0.35, starts["12-outro"] - 0.6 - 0.35
filt.append(f"[{w1}:a]aresample=48000,volume=0.35,adelay={int(max(s2, 0) * 1000)}|{int(max(s2, 0) * 1000)},apad[wa]")
filt.append(f"[{w2}:a]aresample=48000,volume=0.35,adelay={int(s12 * 1000)}|{int(s12 * 1000)},apad[wb]")
filt.append(f"[vo][duck][wa][wb]amix=inputs=4:normalize=0:duration=first,atrim=0:{total:.2f},loudnorm=I=-16:TP=-1.5:LRA=11[aout]")

style = (
    "FontName=Segoe UI Semibold,FontSize=11,PrimaryColour=&H00FFFFFF,OutlineColour=&H1A101828,"
    "BackColour=&H1A101828,BorderStyle=3,Outline=6,Shadow=0,MarginV=44,Alignment=2"
)
final = os.path.join(OUT, "delayhedge-demo.mp4")
cmd = ["ffmpeg", "-y", "-loglevel", "error"] + inputs + [
    "-filter_complex", ";".join(filt) + f";[0:v]subtitles=captions.srt:force_style='{style}'[vout]",
    "-map", "[vout]", "-map", "[aout]",
    "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", f"{total:.2f}", final,
]
subprocess.run(cmd, check=True, cwd=OUT)
print("wrote", final)
print(json.dumps({k: round(v, 2) for k, v in starts.items()}, indent=1))
