"""List the font names Canva offers for a few searches (read-only: types into the font search box)."""
import json, os, sys, time
os.environ.setdefault("CANVA_CDP_PORT", "9333")
sys.path.insert(0, r"E:/000VSCODE PROJECT MULAI DARI DESEMBER 2025/MCPCANVA/src")
from creative_mcp.canva_native import Editor, _open_editor, _nap
url = sys.argv[1]
tab = _open_editor(url)
ed = Editor(tab)
# select the stray default text box so the font button is present
ok = ed.t.ev("""(()=>{const p=[...document.querySelectorAll('p')].find(p=>/Your paragraph text/.test(p.innerText));if(!p)return false;
  const r=p.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()""")
print("stray box", ok)
if ok:
    ed.click(ok[0], ok[1]); _nap(2)
    ed.button("t.startsWith('Toggle font selector')"); _nap(2)
    find = """(()=>{const i=[...document.querySelectorAll('input')].find(i=>i.getBoundingClientRect().x<420&&i.getBoundingClientRect().width>0&&/font|try|search/i.test((i.placeholder||'')+(i.getAttribute('aria-label')||'')));
        if(!i)return null;const r=i.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()"""
    for q in sys.argv[2:]:
        box = ed.t.wait(find, 6)
        ed.fill_input(box[0], box[1], q, enter=False, locate=find); time.sleep(3)
        names = ed.t.ev("""[...document.querySelectorAll('button,[role=button],[role=option]')].filter(b=>b.getBoundingClientRect().x<420&&b.getBoundingClientRect().width>0)
            .map(b=>(b.getAttribute('aria-label')||b.innerText||'').trim().split(String.fromCharCode(10))[0]).filter(t=>t&&t.length<40).slice(0,25)""")
        print(q, "->", json.dumps(names))
ed.key("Escape"); ed.key("Escape")
tab.ws.close()
