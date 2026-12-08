// Renders the deck art (no text) per slide and a full QA preview with text.
// usage: node deck/render.cjs   -> deck/bg/*.png, deck/assets/lockup.png, deck/preview/*.png, deck/preview/sheet.png
const fs = require("fs");
const path = require("path");
const { chromium } = require("C:/Users/arche/node_modules/playwright");
const { slides, C, W, H } = require("./slides.cjs");
const { execFileSync } = require("child_process");

const D = __dirname;
const CHROME = "C:/Users/arche/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe";
for (const d of ["bg", "preview"]) fs.mkdirSync(path.join(D, d), { recursive: true });

const FONTS = `<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;700;800&family=Archivo+Black&family=Inter:wght@400;700&family=IBM+Plex+Mono:wght@400;500;700&family=JetBrains+Mono:wght@700&display=swap" rel="stylesheet">`;
const LOGO = `<svg viewBox="0 0 64 64" width="100%" height="100%"><rect x="2" y="2" width="60" height="60" rx="11" fill="#14213a"/><rect x="2" y="2" width="60" height="29" rx="11" fill="#1b2c4b"/><rect x="2" y="20" width="60" height="11" fill="#1b2c4b"/><rect x="2" y="31" width="60" height="2" fill="#0a111f"/><circle cx="5" cy="32" r="2.2" fill="#0a111f"/><circle cx="59" cy="32" r="2.2" fill="#0a111f"/><path d="M12 46 C 22 20, 40 14, 52 18" fill="none" stroke="#ffb547" stroke-width="4" stroke-linecap="round"/><path d="M12 46 C 22 20, 40 14, 52 18" fill="none" stroke="#0a111f" stroke-width="1.2" stroke-dasharray="2 5" stroke-linecap="round"/><path d="M47 12 L56 17.5 L48 23 Z" fill="#ffb547"/><circle cx="12" cy="46" r="4" fill="#ffb547"/></svg>`;

const base = `
  *{box-sizing:border-box} html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:#080e1a}
  .s{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:
    radial-gradient(1000px 620px at 88% -8%, rgba(255,181,71,.13), transparent 62%),
    radial-gradient(900px 700px at -10% 110%, rgba(56,92,160,.16), transparent 60%),
    linear-gradient(#080e1a,#0a1222)}
  .s::before{content:"";position:absolute;inset:0;background:
    linear-gradient(rgba(255,255,255,.028) 1px,transparent 1px) 0 0/48px 48px,
    linear-gradient(90deg,rgba(255,255,255,.028) 1px,transparent 1px) 0 0/48px 48px;
    -webkit-mask-image:radial-gradient(1400px 900px at 50% 40%,#000 40%,transparent 100%)}
  .accent{position:absolute;left:120px;top:72px;width:56px;height:3px;background:#ffb547;border-radius:2px}
  .mark{position:absolute;right:120px;top:84px;width:40px;height:40px;opacity:.9}
  .panel{position:absolute;background:linear-gradient(180deg,rgba(20,33,57,.92),rgba(13,22,40,.92));border:1px solid #22355a;border-radius:20px;box-shadow:0 24px 60px rgba(2,6,14,.35)}
  .top{border-top:4px solid #ffb547}
  .line{position:absolute;background:#22355a}
  .node{position:absolute;width:22px;height:22px;border-radius:50%;border:3px solid #ffb547;background:#080e1a;transform:translate(-11px,-11px)}
  .node.f{background:#ffb547;box-shadow:0 0 0 8px rgba(255,181,71,.14)}
  .t{position:absolute;white-space:pre-wrap;line-height:1.4;margin:0}
`;

function art(kind) {
  const p = (x, y, w, h, cls = "") => `<div class="panel ${cls}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"></div>`;
  switch (kind) {
    case "cover":
      return `
      <div style="position:absolute;right:-40px;top:150px;width:960px;height:780px;perspective:1600px">
        <svg style="position:absolute;inset:-60px" viewBox="0 0 1020 900" width="1020" height="900"><g fill="none" stroke="#1d3157" stroke-width="1.5">
          <ellipse cx="520" cy="450" rx="430" ry="430"/><ellipse cx="520" cy="450" rx="430" ry="160"/><ellipse cx="520" cy="450" rx="170" ry="430"/><line x1="90" y1="450" x2="950" y2="450"/></g>
          <path d="M60 700 C 260 300, 620 160, 960 210" fill="none" stroke="#ffb547" stroke-width="3" stroke-dasharray="3 12" stroke-linecap="round" opacity=".8"/>
          <circle cx="60" cy="700" r="8" fill="none" stroke="#ffb547" stroke-width="3"/><circle cx="960" cy="210" r="8" fill="none" stroke="#ffb547" stroke-width="3"/></svg>
        <div style="position:absolute;left:70px;top:150px;width:820px;padding:34px 34px 26px;border-radius:26px;background:linear-gradient(180deg,#132038,#0d1628);border:1px solid #2a3d62;box-shadow:0 50px 120px rgba(0,0,0,.45);transform:rotateY(-18deg) rotateX(8deg) rotateZ(-2deg)">
          ${board([["UA1205", "SFO-FLL", "19%"], ["KL641", "AMS-JFK", "10%"], ["BA115", "LHR-JFK", "15%"], ["DL400", "SFO-BOS", "10%"], ["BA286", "SFO-LHR", "10%"]])}
        </div>
      </div>`;
    case "closing":
      return `<svg style="position:absolute;right:-120px;top:120px" viewBox="0 0 1020 900" width="1020" height="900"><g fill="none" stroke="#1d3157" stroke-width="1.5">
          <ellipse cx="520" cy="450" rx="430" ry="430"/><ellipse cx="520" cy="450" rx="430" ry="160"/><ellipse cx="520" cy="450" rx="170" ry="430"/><line x1="90" y1="450" x2="950" y2="450"/></g>
          <path d="M60 700 C 260 300, 620 160, 960 210" fill="none" stroke="#ffb547" stroke-width="3" stroke-dasharray="3 12" stroke-linecap="round" opacity=".8"/>
          <circle cx="60" cy="700" r="8" fill="none" stroke="#ffb547" stroke-width="3"/><circle cx="960" cy="210" r="8" fill="#ffb547"/></svg>`;
    case "cards3":
      return p(120, 390, 530, 450, "top") + p(695, 390, 530, 450, "top") + p(1270, 390, 530, 450, "top");
    case "cards4":
      return [120, 555, 990, 1425].map((x) => p(x, 330, 405, 520, "top")).join("");
    case "split":
      return `<div class="line" style="left:950px;top:400px;width:1px;height:500px"></div>`;
    case "timeline3":
      return `<div class="line" style="left:160px;top:370px;width:1600px;height:2px"></div>` +
        [160, 735, 1310].map((x, i) => `<div class="node ${i === 2 ? "f" : ""}" style="left:${x + 6}px;top:371px"></div>`).join("") +
        `<div class="panel" style="left:140px;top:790px;width:1640px;height:170px;border-left:5px solid #ffb547;border-radius:14px"></div>`;
    case "curve": {
      // chart: L_eff = L0 * sqrt(T - t) over the life of the market
      const X0 = 160, Y0 = 760, CW = 760, CH = 380, pts = [];
      for (let i = 0; i <= 60; i++) { const k = i / 60; pts.push(`${X0 + k * CW},${Y0 - CH * Math.sqrt(1 - k)}`); }
      return `<div class="panel" style="left:120px;top:280px;width:840px;height:560px"></div>
      <svg style="position:absolute;left:0;top:0" width="${W}" height="${H}">
        <line x1="${X0}" y1="${Y0}" x2="${X0 + CW + 10}" y2="${Y0}" stroke="#3a5080" stroke-width="2"/>
        <line x1="${X0}" y1="${Y0}" x2="${X0}" y2="${Y0 - CH - 20}" stroke="#3a5080" stroke-width="2"/>
        <polygon points="${X0},${Y0} ${pts.join(" ")} ${X0 + CW},${Y0}" fill="rgba(255,181,71,.10)"/>
        <polyline points="${pts.join(" ")}" fill="none" stroke="#ffb547" stroke-width="5" stroke-linecap="round"/>
        <line x1="${X0 + CW}" y1="${Y0 - CH - 20}" x2="${X0 + CW}" y2="${Y0}" stroke="#ff7a6b" stroke-width="2" stroke-dasharray="7 7"/>
      </svg>
      ${[340, 460, 580, 700].map((y) => `<div class="line" style="left:1040px;top:${y + 60}px;width:760px;height:1px"></div>`).join("")}
      <div class="panel" style="left:1020px;top:770px;width:800px;height:140px;border-left:5px solid #ffb547;border-radius:14px;background:rgba(255,181,71,.06)"></div>`;
    }
    case "tam":
      return `<svg style="position:absolute;left:0;top:0" width="${W}" height="${H}">
        <circle cx="1450" cy="600" r="390" fill="rgba(255,181,71,.06)" stroke="rgba(255,181,71,.35)" stroke-width="2"/>
        <circle cx="1450" cy="730" r="260" fill="rgba(255,181,71,.10)" stroke="rgba(255,181,71,.55)" stroke-width="2"/>
        <circle cx="1450" cy="870" r="120" fill="rgba(255,181,71,.22)" stroke="#ffb547" stroke-width="3"/>
      </svg>`;
    case "table":
      return `<div class="line" style="left:120px;top:345px;width:1680px;height:2px;background:#2f4570"></div>` +
        [455, 575, 695].map((y) => `<div class="line" style="left:120px;top:${y}px;width:1680px;height:1px"></div>`).join("") +
        `<div class="panel" style="left:120px;top:822px;width:1680px;height:120px;border-left:5px solid #ffb547;border-radius:12px;background:rgba(255,181,71,.07)"></div>`;
    case "grid8":
      return [310, 580].map((y) => [120, 555, 990, 1425].map((x) => p(x, y, 405, 230)).join("")).join("") +
        `<div class="panel" style="left:120px;top:838px;width:1710px;height:120px;border-left:5px solid #ffb547;border-radius:12px"></div>`;
    case "timeline5":
      return `<div class="line" style="left:130px;top:520px;width:1680px;height:2px"></div>` +
        [130, 470, 810, 1150, 1490].map((x, i) => `<div class="node ${i === 0 ? "f" : ""}" style="left:${x + 11}px;top:521px"></div>` + p(x, 590, 310, 230)).join("");
    case "rows4":
      return [310, 470, 630, 790].map((y) => p(120, y, 1680, 130) + `<div style="position:absolute;left:120px;top:${y}px;width:5px;height:130px;background:#ffb547;border-radius:4px"></div>`).join("");
    case "rows3":
      return [300, 490, 680].map((y) => p(120, y, 1680, 150) + `<div style="position:absolute;left:120px;top:${y}px;width:5px;height:150px;background:#ffb547;border-radius:4px"></div>`).join("");
    case "rows4narrow":
      return [310, 470, 630, 790].map((y) => p(120, y, 1180, 130) + `<div style="position:absolute;left:120px;top:${y}px;width:5px;height:130px;background:#ffb547;border-radius:4px"></div>`).join("");
    case "flow":
      return [120, 705, 1290].map((x, i) => p(x, 300, 500, 300, i === 1 ? "top" : "")).join("") +
        [640, 1225].map((x) => `<svg style="position:absolute;left:${x}px;top:420px" width="60" height="60" viewBox="0 0 60 60"><path d="M6 30h40M34 16l14 14-14 14" fill="none" stroke="#ffb547" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`).join("") +
        `<div class="panel" style="left:120px;top:690px;width:820px;height:250px;border-left:5px solid #ff7a6b;border-radius:14px"></div>` +
        `<div class="panel" style="left:960px;top:690px;width:840px;height:250px;border-left:5px solid #5fd896;border-radius:14px"></div>`;
    case "arch": {
      const box = (x, y, w, h, hl) => `<div class="panel" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;${hl ? "border-color:#ffb547;box-shadow:0 0 0 1px #ffb547, 0 24px 60px rgba(2,6,14,.35);" : ""}"></div>`;
      const arrow = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffb547" stroke-width="3" stroke-dasharray="2 9" stroke-linecap="round"/><circle cx="${x2}" cy="${y2}" r="6" fill="#ffb547"/>`;
      return box(120, 310, 360, 150) + box(610, 310, 400, 150) + box(1240, 270, 560, 130, true) + box(1240, 440, 560, 130) + box(1240, 610, 560, 130) +
        box(120, 665, 360, 150) + box(610, 665, 400, 150) +
        `<svg style="position:absolute;left:0;top:0" width="${W}" height="${H}">${arrow(480, 385, 606, 385)}${arrow(1010, 360, 1236, 335)}${arrow(1010, 395, 1236, 505)}${arrow(480, 740, 606, 740)}${arrow(1010, 740, 1236, 675)}${arrow(810, 665, 810, 464)}</svg>`;
    }
    default:
      return "";
  }
}

function board(rows) {
  const tile = (ch, w = 38) => `<span style="display:inline-grid;place-items:center;width:${w}px;height:56px;margin-right:5px;border-radius:6px;background:linear-gradient(#1a2742 50%,#131d31 50%);font:700 30px 'JetBrains Mono',monospace;color:#ffb547;position:relative">${ch === " " ? "&nbsp;" : ch}<i style="position:absolute;left:0;right:0;top:50%;height:2px;background:rgba(4,8,16,.85)"></i></span>`;
  const word = (s, n) => [...s.padEnd(n)].map((c) => tile(c)).join("");
  const head = `<div style="display:flex;justify-content:space-between;margin-bottom:22px">${[..."DEPARTURES"].map((c) => tile(c, 38)).join("")}</div>`;
  return head + rows.map(([a, b, c]) => `<div style="display:flex;gap:20px;margin:0 0 12px;white-space:nowrap">${`<span>${word(a, 6)}</span><span>${word(b, 7)}</span><span>${word(c, 3)}</span>`}</div>`).join("");
}

function textDiv(t) {
  const style = [
    `left:${t.x}px`, `top:${t.y}px`, `width:${t.w}px`, `font-family:'${t.f}'`, `font-size:${t.s}px`, `color:${t.c}`,
    `font-weight:${t.b ? 700 : 400}`, `text-align:${t.a || "left"}`,
  ].join(";");
  return `<p class="t" style="${style}">${t.t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`;
}

function photoLayer(ph) {
  if (!ph) return "";
  const src = "data:image/jpeg;base64," + fs.readFileSync(path.join(D, ph.src)).toString("base64");
  const grad = ph.grad === "left"
    ? "linear-gradient(90deg, rgba(8,14,26,.97) 0%, rgba(8,14,26,.93) 46%, rgba(8,14,26,.5) 70%, rgba(8,14,26,.18) 100%)"
    : ph.grad === "right"
      ? "linear-gradient(270deg, rgba(8,14,26,.97) 0%, rgba(8,14,26,.9) 40%, rgba(8,14,26,.5) 64%, rgba(8,14,26,.18) 100%)"
      : `rgba(8,14,26,${ph.dim ?? 0.85})`;
  return `<img src="${src}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:${ph.pos || "50% 50%"}">
    <div style="position:absolute;inset:0;background:${grad}"></div>`;
}

function page(s, withText) {
  const uri = (f) => `data:image/${f.endsWith(".jpg") ? "jpeg" : "png"};base64,` + fs.readFileSync(path.join(D, f)).toString("base64");
  const pan = s.panel ? `<img src="${uri(`crops/${s.id}.jpg`)}" style="position:absolute;left:${s.panel.x}px;top:${s.panel.y}px;width:${s.panel.w}px;height:${s.panel.h}px">` : "";
  const imgs = (s.images || []).map((i) => `<img src="${uri(i.img)}" style="position:absolute;left:${i.x}px;top:${i.y}px;width:${i.w}px;${i.h ? `height:${i.h}px;` : ""}border-radius:${i.img.includes("lockup") ? 0 : 14}px;${i.img.includes("lockup") ? "" : "box-shadow:0 30px 80px rgba(0,0,0,.45);border:1px solid #22355a"}">`).join("");
  return `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>${base}</style></head><body><div class="s">
    ${photoLayer(s.photo)}<div class="accent"></div><div class="mark">${LOGO}</div>${art(s.bg)}
    ${withText ? pan + imgs + s.texts.map(textDiv).join("") : ""}</div></body></html>`;
}

(async () => {
  const b = await chromium.launch({ executablePath: CHROME });
  const pg = await b.newPage({ viewport: { width: W, height: H } });

  // brand lockup (transparent): icon + wordmark
  await pg.setContent(`<!doctype html><html><head>${FONTS}<style>html,body{margin:0;background:transparent}
    .l{display:inline-flex;align-items:center;gap:34px;padding:10px}
    .l b{font:700 150px Archivo;letter-spacing:-.03em;color:#e9eef7}.l b i{font-style:normal;font-weight:800;color:#ffb547}</style></head>
    <body><div class="l"><div style="width:170px;height:170px">${LOGO}</div><b>Delay<i>Hedge</i></b></div></body></html>`);
  await pg.waitForTimeout(1500);
  await pg.locator(".l").screenshot({ path: path.join(D, "assets", "lockup.png"), omitBackground: true });

  // explorer frame without the caption
  execFileSync("python", ["-c", `from PIL import Image; Image.open(r'${path.join(D, "assets", "explorer.png")}').crop((330,20,1590,830)).save(r'${path.join(D, "assets", "explorer-crop.png")}')`]);

  // exact-box photo crops (2x for sharpness), placed as their own image elements
  fs.mkdirSync(path.join(D, "crops"), { recursive: true });
  for (const s of slides.filter((x) => x.panel)) {
    const { src, w, h, pos } = s.panel;
    const [px, py] = (pos || "50% 50%").split(" ").map((v) => parseFloat(v) / 100);
    execFileSync("python", ["-c", `
from PIL import Image
im=Image.open(r'${path.join(D, src)}').convert('RGB'); W,H=${w * 2},${h * 2}
s=max(W/im.width,H/im.height); im=im.resize((round(im.width*s),round(im.height*s)),Image.LANCZOS)
x=round((im.width-W)*${px}); y=round((im.height-H)*${py}); im.crop((x,y,x+W,y+H)).save(r'${path.join(D, "crops", s.id + ".jpg")}',quality=88)`]);
  }
  for (const d of ["bg", "preview"]) for (const f of fs.readdirSync(path.join(D, d))) fs.unlinkSync(path.join(D, d, f));
  for (const s of slides) {
    await pg.setContent(page(s, false), { waitUntil: "networkidle" });
    await pg.waitForTimeout(400);
    if (s.photo) await pg.screenshot({ path: path.join(D, "bg", `${s.id}.jpg`), type: "jpeg", quality: 90 });
    else await pg.screenshot({ path: path.join(D, "bg", `${s.id}.png`) });
    await pg.setContent(page(s, true), { waitUntil: "networkidle" });
    await pg.waitForTimeout(500);
    await pg.screenshot({ path: path.join(D, "preview", `${s.id}.png`) });
  }
  await b.close();
  execFileSync("python", ["-c", `
from PIL import Image
import glob
fs=sorted(glob.glob(r'${path.join(D, "preview").replace(/\\/g, "/")}/[0-9]*.png'))
ims=[Image.open(f).resize((640,360)) for f in fs]
cols=4; rows=(len(ims)+cols-1)//cols
s=Image.new('RGB',(640*cols,360*rows),'black')
for i,im in enumerate(ims): s.paste(im,((i%cols)*640,(i//cols)*360))
s.save(r'${path.join(D, "preview", "sheet.png")}')
print(len(ims),'slides')`], { stdio: "inherit" });
})();
