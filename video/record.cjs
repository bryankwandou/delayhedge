// Records the DelayHedge demo walkthrough against the live app with REAL devnet
// transactions. A Wallet Standard wallet is injected into the page; it hands every
// transaction to this Node process, which signs it with .secrets/demo-wallet.json.
// The key never enters the page. Output: video/out/raw/frames + timeline.json.
//
// usage: node video/record.cjs [appUrl]
const fs = require("fs");
const path = require("path");
const { chromium } = require("C:/Users/arche/node_modules/playwright");

const ROOT = path.resolve(__dirname, "..");
const { Keypair, VersionedTransaction } = require(path.join(ROOT, "app/node_modules/@solana/web3.js"));
const APP = process.argv[2] || "https://delayhedge.vercel.app/";
const CARDS = "file:///" + path.join(__dirname, "cards.html").replace(/\\/g, "/");
const OUT = path.join(__dirname, "out", "raw");
const FR = path.join(OUT, "frames");
const DUR = JSON.parse(fs.readFileSync(path.join(__dirname, "vo", "durations.json"), "utf8"));
const CHROME = "C:/Users/arche/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe";

const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(ROOT, process.env.DEMO_KEY || ".secrets/demo-wallet.json"), "utf8"))));
const now = () => Date.now() / 1000;
// Market opened on camera: a real upcoming flight (schedule from the trip.com flight-status table).
const CREATE = JSON.parse(process.env.CREATE || '{"flight":"KL641","date":"2026-12-10","from":"AMS","to":"JFK","arrival":"2026-12-10T15:00"}');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(FR, { recursive: true });

const ICON =
  "data:image/svg+xml;base64," +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1b2c4b"/><path d="M14 22h36v24H14z" fill="none" stroke="#ffb547" stroke-width="4" stroke-linejoin="round"/><circle cx="42" cy="34" r="3.5" fill="#ffb547"/></svg>',
  ).toString("base64");

/** Runs in the page before the app. Registers a Wallet Standard wallet. */
function injectWallet({ address, pk, icon, appHosts }) {
  if (!appHosts.includes(location.host)) return;
  const listeners = {};
  const account = Object.freeze({
    address,
    publicKey: new Uint8Array(pk),
    chains: ["solana:devnet"],
    features: ["solana:signTransaction"],
    label: "Demo wallet",
  });
  let connected = false;
  const emit = (ev, data) => (listeners[ev] || []).forEach((f) => f(data));
  const b64 = (u8) => {
    let s = "";
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const wallet = {
    version: "1.0.0",
    name: "Devnet Demo Wallet",
    icon,
    chains: ["solana:devnet"],
    get accounts() {
      return connected ? [account] : [];
    },
    features: {
      "standard:connect": {
        version: "1.0.0",
        connect: async () => {
          connected = true;
          emit("change", { accounts: [account] });
          return { accounts: [account] };
        },
      },
      "standard:disconnect": {
        version: "1.0.0",
        disconnect: async () => {
          connected = false;
          emit("change", { accounts: [] });
        },
      },
      "standard:events": {
        version: "1.0.0",
        on: (ev, fn) => {
          (listeners[ev] = listeners[ev] || []).push(fn);
          return () => (listeners[ev] = listeners[ev].filter((f) => f !== fn));
        },
      },
      "solana:signTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signTransaction: async (...inputs) => {
          const out = [];
          for (const i of inputs) out.push({ signedTransaction: unb64(await window.__dhSign(b64(i.transaction))) });
          return out;
        },
      },
    },
  };
  const cb = (api) => api.register(wallet);
  try {
    window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: cb }));
  } catch {}
  window.addEventListener("wallet-standard:app-ready", (e) => cb(e.detail));
}

/** Runs in every page: a visible cursor with a click ring, and no CSS smooth scroll. */
function injectCursor() {
  const mk = () => {
    if (document.getElementById("__cur")) return;
    if (location.protocol.startsWith("http")) document.body.style.zoom = "1.25";
    const st = document.createElement("style");
    st.textContent =
      "html{scroll-behavior:auto!important}@keyframes __rip{from{transform:scale(.35);opacity:1}to{transform:scale(1.7);opacity:0}}";
    document.documentElement.appendChild(st);
    const c = document.createElement("div");
    c.id = "__cur";
    c.innerHTML =
      '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M5 2.5l14.5 9-6.6 1.5-3.5 6.6z" fill="#ffffff" stroke="#0b1220" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, {
      position: "fixed", left: "0", top: "0", zIndex: "2147483647", pointerEvents: "none",
      transform: "translate(-200px,-200px)", filter: "drop-shadow(0 2px 4px rgba(0,0,0,.5))",
    });
    document.documentElement.appendChild(c);
    addEventListener("mousemove", (e) => (c.style.transform = `translate(${e.clientX - 4}px, ${e.clientY - 2}px)`), true);
    addEventListener("mousedown", (e) => {
      const r = document.createElement("div");
      Object.assign(r.style, {
        position: "fixed", left: e.clientX - 20 + "px", top: e.clientY - 20 + "px", width: "40px", height: "40px",
        borderRadius: "50%", border: "2.5px solid #ffb547", zIndex: "2147483646", pointerEvents: "none",
        animation: "__rip .55s cubic-bezier(.22,1,.36,1) forwards",
      });
      document.documentElement.appendChild(r);
      setTimeout(() => r.remove(), 650);
    }, true);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mk);
  else mk();
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--force-color-profile=srgb"] });
  const ctx = await browser.newContext({
    // Native 1080p frames; web pages get CSS zoom 1.25 so the UI reads well on video.
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    timezoneId: "America/New_York",
    locale: "en-US",
  });
  const appHost = new URL(APP).host;
  await ctx.exposeFunction("__dhSign", (txB64) => {
    const tx = VersionedTransaction.deserialize(Buffer.from(txB64, "base64"));
    tx.sign([kp]);
    return Buffer.from(tx.serialize()).toString("base64");
  });
  await ctx.addInitScript(injectWallet, {
    address: kp.publicKey.toBase58(),
    pk: Array.from(kp.publicKey.toBytes()),
    icon: ICON,
    appHosts: [appHost, "localhost:5179"],
  });
  await ctx.addInitScript(injectCursor);
  await ctx.addInitScript(() => localStorage.setItem("dh.lang", "en"));

  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  page.setDefaultTimeout(60000);

  // ---- screencast
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  let n = 0;
  cdp.on("Page.screencastFrame", async (f) => {
    const file = path.join(FR, String(n++).padStart(6, "0") + ".jpg");
    fs.writeFileSync(file, Buffer.from(f.data, "base64"));
    frames.push({ file: path.basename(file), t: f.metadata.timestamp });
    try {
      await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId });
    } catch {}
  });
  const startCast = async () => {
    try { await cdp.send("Page.stopScreencast"); } catch {}
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  };

  // ---- timeline: scene marks (voice-over anchors) and cut ranges (dropped from the edit)
  const marks = [];
  const cuts = [];
  let cutFrom = null;
  const cut = () => (cutFrom = now());
  const uncut = () => {
    cuts.push([cutFrom, now()]);
    cutFrom = null;
  };
  const scene = async (key, fn, voOffset = 0.25) => {
    const t0 = now();
    marks.push({ key, t: t0, voOffset });
    await fn();
    const need = voOffset + (DUR[key] || 0) + 0.7;
    const el = now() - t0;
    if (el < need) await page.waitForTimeout((need - el) * 1000);
  };

  // ---- input helpers
  const moveTo = async (x, y, ms = 650) => page.mouse.move(x, y, { steps: Math.max(10, Math.round(ms / 16)) });
  const center = async (loc) => {
    const b = await loc.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const click = async (loc, ms = 650) => {
    await loc.scrollIntoViewIfNeeded();
    const [x, y] = await center(loc);
    await moveTo(x, y, ms);
    await page.waitForTimeout(160);
    await page.mouse.down();
    await page.waitForTimeout(80);
    await page.mouse.up();
    await page.waitForTimeout(220);
  };
  const hover = async (loc, ms = 700) => {
    const [x, y] = await center(loc);
    await moveTo(x, y, ms);
  };
  const scrollTo = async (y, ms = 1100) =>
    page.evaluate(
      async ([y, ms]) => {
        const s = window.scrollY, d = y - s, t0 = performance.now();
        await new Promise((r) => {
          const f = (t) => {
            const k = Math.min(1, (t - t0) / ms);
            const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
            window.scrollTo(0, s + d * e);
            k < 1 ? requestAnimationFrame(f) : r();
          };
          requestAnimationFrame(f);
        });
      },
      [y, ms],
    );
  const scrollToEl = async (loc, offset = 96, ms = 1100) => {
    const y = await loc.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    await scrollTo(Math.max(0, y - offset), ms);
  };
  const okToast = async () => {
    const t = page.locator(".toast");
    await t.waitFor({ state: "visible", timeout: 90000 });
    if (await t.evaluate((el) => el.classList.contains("err"))) throw new Error("tx failed: " + (await t.innerText()));
    return t;
  };
  const go = async (url, ready) => {
    cut();
    await page.goto(url, { waitUntil: "domcontentloaded" });
    if (ready) await ready();
    await startCast();
    await page.waitForTimeout(400);
    uncut();
  };

  // ================= the walkthrough =================
  await page.goto(CARDS + "#intro", { waitUntil: "networkidle" });
  await startCast();
  const tStart = now();

  // 1. Hook card
  await scene("01-hook", async () => {}, 1.9);

  // 2. Landing hero, then the live departures board
  await go(APP, async () => {
    await page.locator(".b3-row").first().waitFor();
    await page.locator("table.fids tbody tr").first().waitFor();
    await page.waitForTimeout(1800);
  });
  await scene("02-idea", async () => {
    await moveTo(1350, 500, 900);
    await page.waitForTimeout(3200);
    await scrollToEl(page.locator("#departures"), 70, 1400);
    const row = page.locator("table.fids tbody tr", { hasText: "UA1205" }).first();
    await hover(row.locator("td").nth(4), 900);
  });

  // 3. Connect the wallet and claim 250 dUSDC from the dispenser program
  await scene("03-wallet", async () => {
    await click(page.locator("button.wallet-btn").first());
    await click(page.locator(".wm-row", { hasText: "Devnet Demo Wallet" }).first(), 700);
    await page.waitForTimeout(1600);
    if (await page.locator(".wm-overlay").count()) await page.locator(".wm-x").click().catch(() => {});
    if (process.env.DRY) {
      await page.locator(".bal").first().waitFor({ timeout: 30000 });
      const f = frames[frames.length - 1];
      console.log("DRY ok: wallet connected; balance:", await page.locator(".bal").first().innerText(), "frames", frames.length, "last", f && f.file);
      await page.screenshot({ path: path.join(OUT, "dry.png") });
      process.exit(0);
    }
    const claimBtn = page.locator("button", { hasText: "Get 250 dUSDC" });
    await claimBtn.waitFor({ timeout: 30000 });
    await page.waitForTimeout(600);
    await click(claimBtn);
    await okToast();
    await page.waitForTimeout(1500);
  });

  // 4. Pick a live flight and ask for a $100 payout
  await scene("04-pick", async () => {
    await page.locator(".toast-x").click().catch(() => {});
    const row = page.locator("table.fids tbody tr", { hasText: "UA1205" }).first();
    await click(row.locator("td").first(), 800);
    await page.locator(".sides").waitFor();
    await page.waitForTimeout(900);
    await click(page.locator(".side", { hasText: "Protect me" }));
    await click(page.locator(".chip", { hasText: "$100" }));
    await hover(page.locator(".quote"), 800);
  });

  // 5. Buy the hedge (real pm-AMM swap)
  let sig = null;
  await scene("05-buy", async () => {
    await click(page.locator("button.btn.wide"));
    const t = await okToast();
    sig = (await t.locator("a").getAttribute("href")).match(/tx\/([^?]+)/)[1];
    await hover(t.locator("a"), 700);
    await page.waitForTimeout(800);
  });
  console.log("buy tx", sig);

  // 6. The same transaction on the Solana explorer
  await go(`https://explorer.solana.com/tx/${sig}?cluster=devnet`, async () => {
    await page.getByText("Success", { exact: false }).first().waitFor({ timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
  });
  await scene("06-explorer", async () => {
    await moveTo(960, 450, 700);
    await scrollTo(260, 1400);
  }, 0.2);

  // 7. My hedges
  await go(APP + "#/mine", async () => {
    await page.locator(".bal").first().waitFor({ timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(3500);
  });
  await scene("07-mine", async () => {
    const pos = page.locator("main").getByText("UA1205").first();
    await pos.waitFor({ timeout: 30000 }).catch(() => {});
    await hover(pos, 900);
    await page.waitForTimeout(1200);
  });

  // 8. Open a new market for a real upcoming flight
  await scene("08-create", async () => {
    await click(page.locator(".mainnav a", { hasText: "Hedge my flight" }));
    await page.waitForTimeout(600);
    const flight = page.locator('input[placeholder="UA1234"]');
    await click(flight);
    await flight.pressSequentially(CREATE.flight, { delay: 110 });
    await page.locator('input[type="date"]').fill(CREATE.date);
    await page.getByText(CREATE.from, { exact: false }).first().waitFor({ timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(900);
    const arr = page.locator('input[type="datetime-local"]');
    await arr.waitFor();
    const from = page.locator('input[placeholder="EWR"]');
    if (!(await from.inputValue())) {
      await from.fill(CREATE.from);
      await page.locator('input[placeholder="SFO"]').fill(CREATE.to);
    }
    await scrollToEl(page.locator(".newmkt"), 90, 900);
    await click(arr);
    await arr.fill(CREATE.arrival);
    await page.waitForTimeout(500);
    await click(page.locator("button.btn.wide", { hasText: `Open market for ${CREATE.flight}` }));
    await okToast();
    await page.waitForTimeout(1200);
  });

  // 9. A settled market and its on-chain evidence (dh_attest, Pinocchio)
  await scene("09-evidence", async () => {
    await page.locator(".toast-x").click().catch(() => {});
    await click(page.locator(".mainnav a", { hasText: "Departures" }));
    await page.locator("table.fids tbody tr").first().waitFor();
    await page.waitForTimeout(500);
    const done = page.locator("table.fids tbody tr", { hasText: "KL641" }).filter({ hasText: "On time" }).first();
    await scrollToEl(done, 300, 1000);
    await click(done.locator("button"));
    const ev = page.locator(".ev-grid");
    await ev.waitFor({ timeout: 30000 });
    await page.waitForTimeout(700);
    await scrollToEl(page.locator(".evidence"), 160, 1100);
    await hover(page.locator(".ev-grid div").nth(1), 900);
    await page.waitForTimeout(1500);
    await hover(page.locator(".ev-links a").first(), 900);
  });

  // 10. Why a pm-AMM
  await scene("10-why", async () => {
    await click(page.locator(".mainnav a", { hasText: "How it works" }));
    await page.waitForTimeout(1600);
    const why = page.locator(".why").first();
    await scrollToEl(why, 80, 1600);
    await page.waitForTimeout(1500);
    const curve = page.locator(".why svg").first();
    if (await curve.count()) await hover(curve, 1000);
    await page.waitForTimeout(1800);
    const map = page.locator(".routes .lm");
    if (await map.count()) {
      await scrollToEl(page.locator(".routes"), 40, 1500);
      await page.waitForTimeout(1200);
      await hover(map, 1200);
    } else await scrollTo((await page.evaluate(() => window.scrollY)) + 380, 2200);
  });

  // 11. Four languages
  await go(APP, async () => {
    await page.locator(".b3-row").first().waitFor();
    await page.waitForTimeout(1500);
  });
  await scene("11-langs", async () => {
    for (const [q, wait] of [["Indonesia", 1000], ["Español", 1000], ["中文", 1000], ["English", 400]]) {
      await click(page.locator(".lp-btn"), 350);
      await page.locator(".lp-head input").fill(q);
      await page.waitForTimeout(250);
      await click(page.locator(".lp-item").first(), 250);
      await page.waitForTimeout(wait);
    }
  });

  // 12. Outro card with the live market count
  const count = await page.locator(".board-tools .count").innerText().catch(() => "");
  const nMarkets = (count.match(/\d+/) || ["11"])[0];
  await go(`${CARDS}?markets=${nMarkets}#outro`, async () => page.waitForTimeout(300));
  await scene("12-outro", async () => {}, 0.6);
  await page.waitForTimeout(1200);

  const tEnd = now();
  await cdp.send("Page.stopScreencast");
  await page.waitForTimeout(300);
  fs.writeFileSync(path.join(OUT, "timeline.json"), JSON.stringify({ tStart, tEnd, frames, marks, cuts, buySig: sig, markets: nMarkets }, null, 1));
  console.log(`frames ${frames.length}, marks ${marks.length}, cuts ${cuts.length}, length ${(tEnd - tStart).toFixed(1)}s`);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
