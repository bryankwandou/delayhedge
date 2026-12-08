// Lists every DelayHedge market with its live odds and on-chain stats.
const { decodeName, i80f48ToNumber, priceFromReserves } = require("@pm-amm/sdk");
const { client, DUSDC } = require("./common.cjs");

(async () => {
  const { client: c } = client();
  const now = Math.floor(Date.now() / 1000);
  const all = (await c.accounts.market.all([{ memcmp: { offset: 48, bytes: DUSDC.toBase58() } }])).filter((m) => m.account.collateralMint.equals(DUSDC));
  for (const { publicKey, account: a } of all) {
    const end = a.endTs.toNumber();
    const lZero = i80f48ToNumber(a.lZero);
    const lEff = lZero * Math.sqrt(Math.max(end - now, 1));
    // reserves are stored as of the last accrual; scale them to L_eff now, exactly as the program's
    // accrue instruction does (checked against a simulated accrue), or the price drifts toward 0
    const lLast = lZero * Math.sqrt(Math.max(end - Math.min(a.lastAccrualTs.toNumber(), now), 1));
    const k = lLast > 0 ? lEff / lLast : 1;
    const p = priceFromReserves(i80f48ToNumber(a.reserveYes) * k, i80f48ToNumber(a.reserveNo) * k, lEff);
    const state = a.resolved ? `resolved ${a.winningSide === 1 ? "YES" : "NO"}` : end <= now ? "awaiting result" : `open ${(p * 100).toFixed(1)}%`;
    console.log(`${decodeName(a.name).padEnd(36)} ${state.padEnd(18)} ${publicKey.toBase58()}`);
  }
  console.log(`${all.length} markets`);
})().catch((e) => { console.error(e); process.exit(1); });
