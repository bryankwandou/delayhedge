"""Build the DelayHedge deck natively in Canva (real Canva text boxes; art and screenshots as image elements).

Drives the signed-in Antigravity Chrome profile (the user's "base wallet" browser) over CDP.
usage:
  python deck/build_canva.py --pages 1-1                       # new design, slide 1
  python deck/build_canva.py --pages 2-18 --design-url <url>   # append slides to that design
"""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

os.environ.setdefault("CANVA_CDP_PORT", "9333")
sys.path.insert(0, r"E:/000VSCODE PROJECT MULAI DARI DESEMBER 2025/MCPCANVA/src")
from creative_mcp.canva_native import build  # noqa: E402

D = Path(__file__).resolve().parent

ap = argparse.ArgumentParser()
ap.add_argument("--pages", default="1-28")
ap.add_argument("--design-url", default=None)
ap.add_argument("--clear", action="store_true", help="wipe the open page first and build onto it")
args = ap.parse_args()
a, b = [int(x) for x in args.pages.split("-")]

spec_js = subprocess.run(
    ["node", "-e", "process.stdout.write(JSON.stringify(require(process.argv[1]).slides))", str(D / "slides.cjs")],
    capture_output=True, text=True, encoding="utf-8", check=True,
).stdout
slides = json.loads(spec_js)[a - 1 : b]

pages = []
for s in slides:
    bg = D / "bg" / f"{s['id']}.jpg"
    if not bg.exists():
        bg = D / "bg" / f"{s['id']}.png"
    els = [{"type": "image", "path": str(bg), "x": 0, "y": 0, "w": 1920}]
    if s.get("panel"):  # real photo as its own element, cropped to the exact box
        pn = s["panel"]
        els.append({"type": "image", "path": str(D / "crops" / f"{s['id']}.jpg"), "x": pn["x"], "y": pn["y"], "w": pn["w"]})
    for im in s.get("images", []):
        els.append({"type": "image", "path": str(D / im["img"]), "x": im["x"], "y": im["y"], "w": im["w"]})
    for t in s["texts"]:
        els.append({"type": "text", "text": t["t"], "font": t["f"], "size": t["s"], "color": t["c"],
                    "x": t["x"], "y": t["y"], "w": t["w"], "bold": bool(t.get("b")), "align": t.get("a", "left")})
    pages.append({"elements": els})

spec = {"title": "DelayHedge - Pitch Deck v2 (28 slides, Dec 2026)", "width": 1920, "height": 1080, "pages": pages,
        "reopen_every": 3, "page_shots": str(D / "canva-shots")}
if args.design_url:
    spec["design_url"] = args.design_url
if args.clear:
    spec["fill_current_page"] = True
    spec["clear_current_page"] = True
(D / "canva-shots").mkdir(exist_ok=True)
res = build(spec)
out = D / f"canva-build-{a}-{b}.json"
out.write_text(json.dumps(res, indent=1), encoding="utf-8")
print(json.dumps({k: res.get(k) for k in ("ok", "design_url", "pages", "canva_pages", "errors", "default_text_removed")}, indent=1))
