"""Rebuild specific slides in place: clear page n and build slide n on it.
usage: python deck/fix_pages.py <design_url> <n> [<n> ...]"""
import json, sys, time
sys.argv_pages = [int(x) for x in sys.argv[2:]]
url = sys.argv[1]
sys.argv = [sys.argv[0], url, "1", "1"]  # build_loop parses argv at import; we only need its helpers
import importlib.util
from pathlib import Path
D = Path(__file__).resolve().parent
src = (D / "build_loop.py").read_text(encoding="utf-8")
head = src.split('log = D / "canva-loop.jsonl"')[0]  # imports, slides, page_spec
exec(compile(head, "build_loop_head", "exec"))
SCALE = float(os.environ.get("TEXT_SCALE", "0.82"))  # Canva sets type ~10-15% wider than the preview render
def fitted(spec):
    for e in spec["elements"]:
        if e["type"] == "text":
            e["size"] = round(e["size"] * SCALE, 1)
            if e.get("w"):
                e["w"] = int(min(e["w"] * 1.08, 1920 - 40 - e["x"]))
    return spec
for n in sys.argv_pages:
    s = slides[n - 1]
    for attempt in range(3):
        spec = {"design_url": url, "page": n, "fill_current_page": True, "clear_current_page": True,
                "pages": [fitted(page_spec(s))], "turbo": True, "reopen_every": 0}
        t0 = time.time()
        try:
            res = build(spec)
        except Exception as ex:
            res = {"ok": False, "errors": [{"error": repr(ex)}]}
        ok = res.get("ok") and not res.get("errors")
        print(json.dumps({"slide": n, "attempt": attempt + 1, "ok": bool(ok), "seconds": round(time.time() - t0, 1),
                          "errors": res.get("errors", [])[:3], "canva_pages": res.get("canva_pages")}, ensure_ascii=False), flush=True)
        if ok:
            break
