"""Technical walkthrough video: architecture, pm-AMM integration, on-chain programs, live data.
Scenes = deck slides + live-site captures, edge-tts voice-over, burned-in captions, ducked music bed, whoosh/chime SFX. Output: out/delayhedge-technical.mp4"""
import asyncio, json, os, subprocess
import edge_tts
HERE = os.path.dirname(os.path.abspath(__file__))
DECK = os.path.join(HERE, "..", "deck", "preview")
VOICE = "en-US-AndrewNeural"
MUSIC = os.path.expanduser("~/.claude/skills/promo-video/music/the-upbeat-inspiring-corporate-142313.mp3")
SCENES = [
  (f"{DECK}/16-architecture.png", "This is the technical tour of DelayHedge. Three pieces run on Solana devnet: the open PREDICT pm-AMM, which holds every market; our Anchor program dh dispenser, which hands each wallet two hundred fifty test dollars once; and our Pinocchio program dh attest, which records the flight evidence before a market settles."),
  (f"{DECK}/15-pmamm.png", "Every flight is a binary pm-AMM market. The front end reads the pool reserves, scales them by the effective liquidity, which decays with the square root of time left, and quotes YES and NO from the pm-AMM invariant. Buying is one swap instruction from dUSDC into YES or NO, signed in the user's wallet."),
  ("tech/pass.png", "The hedge builder solves the inverse problem: pick the payout you want, and it searches the curve for the exact spend, including the two percent swap fee. The boarding pass also shows live flight data: airline and route from adsbdb, and altitude, speed and aircraft type from open ADS-B data on adsb dot lol, through our own server route."),
  ("tech/map.png", "The route map is a real zoomable map. It draws every market's route, yellow while trading is open, and plots the live aircraft. All reads go through a server-side Helius RPC proxy, so the API key never reaches the browser."),
  (f"{DECK}/12-trust.png", "Settlement leaves a public paper trail. Before the market authority resolves a pm-AMM market, it must write a two hundred sixteen byte attestation: scheduled and actual arrival, delay, and the source. The account is tied to the market and can be written only once, so a wrong settlement is provable. Seven LiteSVM tests cover it."),
  (f"{DECK}/24-traction.png", "Everything here is on-chain and checkable: thirteen markets, thirty seven transactions, four pm-AMM swaps and three traders. The code is public on GitHub, and the app is live at delayhedge dot vercel dot app."),
]
async def tts(i, text):
    mp3 = os.path.join(HERE, "tech", f"vo{i}.mp3")
    await edge_tts.Communicate(text, VOICE, rate="+4%").save(mp3)
    return mp3
def dur(p):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]).decode())
async def main():
    vos = [await tts(i, t) for i, (_, t) in enumerate(SCENES)]
    parts = []
    for i, ((img, _), vo) in enumerate(zip(SCENES, vos)):
        d = dur(vo) + 0.9
        out = os.path.join(HERE, "tech", f"s{i}.mp4")
        img = img if os.path.isabs(img) else os.path.join(HERE, img)
        vf = ("scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0a0f1a,"
              f"scale=2112:1188,zoompan=z='1+0.04*on/({d}*30)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={int(d*30)}:s=1920x1080:fps=30,"
              f"fade=t=in:st=0:d=0.35,fade=t=out:st={d-0.35:.2f}:d=0.35,format=yuv420p")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-i", img, "-i", vo, "-t", f"{d:.2f}", "-vf", vf,
                        "-af", "adelay=300|300,apad", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-c:a", "aac", "-ar", "48000", "-shortest", out], check=True)
        parts.append(out)
    lst = os.path.join(HERE, "tech", "list.txt")
    open(lst, "w").write("".join(f"file '{p}'\n" for p in parts))
    cat = os.path.join(HERE, "tech", "cat.mp4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", cat], check=True)
    total = dur(cat)
    # ---- captions: each scene's script split into sentences, timed by length across its voice-over
    import re
    def ts(t):
        h, m = int(t // 3600), int(t % 3600 // 60)
        return f"{h:02}:{m:02}:{t % 60:06.3f}".replace(".", ",")
    srt, k, t0, starts = [], 1, 0.0, []
    for (img, text), vo, part in zip(SCENES, vos, parts):
        starts.append(t0)
        vod = dur(vo)
        sents = [x.strip() for x in re.split(r"(?<=[.:;])\s+", text) if x.strip()]
        # long sentences become two caption lines at a comma
        chunks = []
        for x in sents:
            if len(x) > 110 and "," in x:
                i = x.rfind(",", 0, len(x) // 2 + 20) + 1 or len(x) // 2
                chunks += [x[:i].strip(), x[i:].strip()]
            else:
                chunks.append(x)
        total_chars = sum(len(c) for c in chunks)
        t = t0 + 0.3
        for c in chunks:
            d = vod * len(c) / total_chars
            srt.append(f"{k}\n{ts(t)} --> {ts(t + d - 0.05)}\n{c}\n")
            k += 1; t += d
        t0 += dur(part)
    open(os.path.join(HERE, "tech", "captions.srt"), "w", encoding="utf-8").write("\n".join(srt))
    # ---- sound: music ducked under the voice, a whoosh on every scene change, a chime on the last card
    SFX = os.path.expanduser("~/.claude/skills/video-effects/public/sfx")
    sfx_in, sfx_f = [], []
    for i, st in enumerate(starts[1:], start=1):
        sfx_in += ["-i", f"{SFX}/whoosh.mp3"]
        ms = int(max(st - 0.25, 0) * 1000)
        sfx_f.append(f"[{i + 1}:a]aresample=48000,volume=0.32,adelay={ms}|{ms},apad[w{i}]")
    n_sfx = len(starts) - 1
    sfx_in += ["-i", f"{SFX}/chime.mp3"]
    cms = int((starts[-1] + dur(vos[-1]) + 0.2) * 1000)
    sfx_f.append(f"[{n_sfx + 2}:a]aresample=48000,volume=0.25,adelay={cms}|{cms},apad[ch]")
    mix = "".join(f"[w{i}]" for i in range(1, n_sfx + 1)) + "[ch]"
    style = ("FontName=Segoe UI Semibold,FontSize=11,PrimaryColour=&H00FFFFFF,OutlineColour=&H1A101828,"
             "BackColour=&H1A101828,BorderStyle=3,Outline=6,Shadow=0,MarginV=44,Alignment=2")
    final = os.path.join(HERE, "out", "delayhedge-technical.mp4")
    filt = ";".join([
        "[0:a]aresample=48000,asplit=2[vo][key]",
        f"[1:a]aresample=48000,atrim=0:{total:.2f},volume=0.30,afade=t=in:st=0:d=1.2,afade=t=out:st={total-3:.2f}:d=3[mus]",
        "[mus][key]sidechaincompress=threshold=0.02:ratio=9:attack=15:release=450:makeup=1[duck]",
        *sfx_f,
        f"[vo][duck]{mix}amix=inputs={n_sfx + 3}:normalize=0:duration=first,atrim=0:{total:.2f},loudnorm=I=-16:TP=-1.5:LRA=11[aout]",
        f"[0:v]subtitles=captions.srt:force_style='{style}'[vout]",
    ])
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", cat, "-stream_loop", "-1", "-i", MUSIC, *sfx_in,
        "-filter_complex", filt, "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", f"{total:.2f}", final],
        check=True, cwd=os.path.join(HERE, "tech"))
    print(final, round(dur(final), 1))
asyncio.run(main())
