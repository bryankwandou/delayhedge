// Machine-translates the English dictionary into every language Google Translate offers
// (one-off build step). Output: public/i18n/<code>.json + src/i18n/machine-list.json.
// The four hand-checked languages (en, id, es, zh) are skipped. Placeholders ({0}) and product
// terms are protected; a string whose placeholders do not survive falls back to English.
// usage: node scripts/translate.mjs [codes...]
import fs from "node:fs";
import path from "node:path";
import en from "../src/i18n/en.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public", "i18n");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- flatten the dictionary into "a.b.c" -> template
const flat = {};
(function walk(o, pre) {
  for (const [k, v] of Object.entries(o)) {
    const key = pre ? `${pre}.${k}` : k;
    if (key === "meta") continue;
    if (key === "evidence.minutes") { flat["evidence.minutes#early"] = "{0} min early"; flat["evidence.minutes#late"] = "{0} min late"; continue; }
    if (typeof v === "string") flat[key] = v;
    else if (typeof v === "function") flat[key] = v(...Array.from({ length: v.length }, (_, i) => `{${i}}`));
    else if (v && typeof v === "object") walk(v, key);
  }
})(en, "");
const keys = Object.keys(flat);

const TERMS = ["DelayHedge", "$PREDICT", "pm-AMM", "dUSDC", "USDC", "Solana", "Devnet", "devnet", "SOL", "ADS-B", "BTS", "Phantom", "Solflare",
  "Backpack", "Coinbase Wallet", "Trust", "Ledger", "Wallet Standard", "Jupiter", "Kalshi", "Polymarket", "FlightAware", "AXA Fizzy", "Fizzy",
  "dh_attest", "Pinocchio", "Paradigm", "LMSR", "NEXTOR", "Groq", "UA1234", "KL641", "dh_dispenser", "Anchor", "L_eff"];
const protect = (s) => {
  const map = [];
  let out = s;
  TERMS.forEach((term, i) => {
    if (out.includes(term)) { out = out.split(term).join(`{t${i}}`); map.push([`{t${i}}`, term]); }
  });
  return [out, map];
};
const restore = (s, map) => map.reduce((acc, [tok, term]) => acc.split(tok).join(term), s);
const holes = (s) => (s.match(/\{[0-9]\}/g) || []).sort().join(",");

async function translateBatch(texts, tl) {
  const body = new URLSearchParams();
  texts.forEach((t) => body.append("q", t));
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await fetch(`https://translate.googleapis.com/translate_a/t?client=gtx&sl=en&tl=${encodeURIComponent(tl)}`, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8", "user-agent": "Mozilla/5.0" }, body,
    });
    if (r.ok) {
      const j = await r.json();
      const arr = Array.isArray(j) ? j.map((x) => (Array.isArray(x) ? x[0] : x)) : [j];
      if (arr.length === texts.length) return arr;
      throw new Error(`count mismatch ${arr.length}/${texts.length}`);
    }
    await sleep(1500 * (attempt + 1) ** 2);
  }
  throw new Error(`failed ${tl}`);
}

async function translateLang(tl, only = keys, out = {}) {
  const prepared = only.map((k) => protect(flat[k]));
  for (let i = 0; i < only.length; i += 40) {
    const chunk = prepared.slice(i, i + 40);
    const res = await translateBatch(chunk.map((c) => c[0]), tl);
    res.forEach((tr, j) => {
      const k = only[i + j];
      const back = restore(String(tr || ""), chunk[j][1]).trim();
      out[k] = back && holes(back) === holes(flat[k]) && !/\{t\d+\}/.test(back) ? back : flat[k];
    });
    await sleep(250);
  }
  return out;
}

const listRes = await fetch("https://translate.googleapis.com/translate_a/l?client=gtx&hl=en");
const all = (await listRes.json()).tl;
const SKIP = new Set(["en", "id", "es", "zh-CN", "zh", "auto"]);
let codes = Object.keys(all).filter((c) => !SKIP.has(c));
if (process.argv.length > 2) codes = process.argv.slice(2);
console.log(`${keys.length} strings x ${codes.length} languages`);

const done = [];
let next = 0;
async function worker() {
  while (next < codes.length) {
    const code = codes[next++];
    const file = path.join(OUT, `${code}.json`);
    try {
      if (!fs.existsSync(file)) {
        const t = await translateLang(code);
        fs.writeFileSync(file, JSON.stringify({ code, name: all[code], t }));
      } else {
        // strings added after the first run: translate only what is missing
        const j = JSON.parse(fs.readFileSync(file, "utf8"));
        const missing = keys.filter((k) => !(k in j.t));
        if (missing.length) {
          j.t = await translateLang(code, missing, j.t);
          fs.writeFileSync(file, JSON.stringify(j));
        }
      }
      done.push({ code, name: all[code] });
      if (done.length % 10 === 0) console.log(`${done.length}/${codes.length}`);
    } catch (e) {
      console.log(`skip ${code}: ${e.message}`);
    }
  }
}
await Promise.all([worker(), worker(), worker()]);
const list = done.sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync(path.join(ROOT, "src", "i18n", "machine-list.json"), JSON.stringify(list, null, 0));
console.log(`done: ${list.length} machine languages`);
