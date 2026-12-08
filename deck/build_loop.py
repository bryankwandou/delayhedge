"""Robust native Canva build: one slide per fresh editor tab, automatic clear-and-retry on errors.

usage: python deck/build_loop.py <design_url> <first_slide> <last_slide> [--first-is-partial]
  --first-is-partial  the design's last page already holds a broken copy of <first_slide>: clear and rebuild it
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

os.environ.setdefault("CANVA_CDP_PORT", "9333")
os.environ.setdefault("CANVA_TURBO", "1")
sys.path.insert(0, r"E:/000VSCODE PROJECT MULAI DARI DESEMBER 2025/MCPCANVA/src")
from creative_mcp.canva_native import build  # noqa: E402

D = Path(__file__).resolve().parent
url, first, last = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
partial = "--first-is-partial" in sys.argv

slides = json.loads(subprocess.run(
    ["node", "-e", "process.stdout.write(JSON.stringify(require(process.argv[1]).slides))", str(D / "slides.cjs")],
    capture_output=True, text=True, encoding="utf-8", check=True).stdout)


def page_spec(s):
    bg = D / "bg" / f"{s['id']}.jpg"
    if not bg.exists():
        bg = D / "bg" / f"{s['id']}.png"
    els = [{"type": "image", "path": str(bg), "x": 0, "y": 0, "w": 1920}]
    if s.get("panel"):
        pn = s["panel"]
        els.append({"type": "image", "path": str(D / "crops" / f"{s['id']}.jpg"), "x": pn["x"], "y": pn["y"], "w": pn["w"]})
    for im in s.get("images", []):
        els.append({"type": "image", "path": str(D / im["img"]), "x": im["x"], "y": im["y"], "w": im["w"]})
    for t in s["texts"]:
        els.append({"type": "text", "text": t["t"], "font": t["f"], "size": t["s"], "color": t["c"], "x": t["x"], "y": t["y"],
                    "w": t["w"], "bold": bool(t.get("b")), "align": t.get("a", "left")})
    return {"elements": els}


log = D / "canva-loop.jsonl"
for n in range(first, last + 1):
    s = slides[n - 1]
    rebuild = partial and n == first
    for attempt in range(3):
        spec = {"design_url": url, "pages": [page_spec(s)], "turbo": True, "reopen_every": 0}
        if rebuild:
            spec["fill_current_page"] = True
            spec["clear_current_page"] = True
        t0 = time.time()
        try:
            res = build(spec)
        except Exception as ex:  # editor did not answer: retry this slide on a fresh tab
            res = {"ok": False, "errors": [{"error": repr(ex)}]}
        ok = res.get("ok") and not res.get("errors")
        entry = {"slide": n, "id": s["id"], "attempt": attempt + 1, "ok": bool(ok), "seconds": round(time.time() - t0, 1),
                 "errors": res.get("errors", [])[:3], "canva_pages": res.get("canva_pages")}
        with log.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
        print(json.dumps(entry, ensure_ascii=False), flush=True)
        if ok:
            break
        rebuild = True  # the failed attempt left a page behind: clear it and build again
        time.sleep(3)
print("done")
