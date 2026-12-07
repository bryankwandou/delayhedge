// Opens one pm-AMM market per real flight in scripts/flights.json (devnet).
// Usage: node scripts/seed-markets.cjs [--seed 300] [--odds 10] [--threshold 120]
const fs = require("fs");
const path = require("path");
const { decodeName, i80f48ToNumber } = require("@pm-amm/sdk");
const { client, DUSDC } = require("./common.cjs");

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const SEED = arg("seed", 300);
const ODDS = arg("odds", 10);
const THRESHOLD = arg("threshold", 120);

(async () => {
  const flights = JSON.parse(fs.readFileSync(path.join(__dirname, "flights.json"), "utf8"));
  const { client: c } = client();
  const existing = new Set(
    (await c.accounts.market.all([{ memcmp: { offset: 48, bytes: DUSDC.toBase58() } }]))
      .filter((m) => m.account.collateralMint.equals(DUSDC))
      .map((m) => decodeName(m.account.name)),
  );
  const now = Math.floor(Date.now() / 1000);
  for (const f of flights) {
    const name = `DH|${f.flight}|${f.date}|${f.origin}-${f.dest}|${THRESHOLD}`;
    if (existing.has(name)) { console.log(`skip (exists) ${name}`); continue; }
    const endTs = Math.floor(new Date(f.scheduledArrivalUtc).getTime() / 1000) + THRESHOLD * 60;
    const durationSecs = endTs - now;
    if (durationSecs < 900) { console.log(`skip (too soon) ${name}`); continue; }
    const r = await c.send.createMarket({ name, durationSecs, initialPriceBps: ODDS * 100, depositUsdc: SEED });
    console.log(`created ${name}\n  market ${r.marketPda}\n  tx https://solscan.io/tx/${r.signature}?cluster=devnet`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
