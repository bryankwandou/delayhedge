// Resolve a DelayHedge market after its end time, from public flight data.
// Usage: node scripts/resolve.cjs <MARKET_PDA> yes|no
//   yes = arrived >= threshold late or cancelled; no = arrived earlier.
const { PublicKey } = require("@solana/web3.js");
const { decodeName } = require("@pm-amm/sdk");
const { client } = require("./common.cjs");

(async () => {
  const [pda, side] = process.argv.slice(2);
  if (!pda || !["yes", "no"].includes(side)) throw new Error("usage: resolve.cjs <MARKET_PDA> yes|no");
  const { client: c } = client();
  const market = new PublicKey(pda);
  const m = await c.fetchMarket(market);
  if (!m) throw new Error("market not found");
  console.log(`market ${decodeName(m.name)}  end ${new Date(m.endTs.toNumber() * 1000).toISOString()}`);
  if (m.resolved) { console.log("already resolved"); return; }
  const sig = await c.send.resolveMarket(market, side);
  console.log(`resolved ${side.toUpperCase()}  https://solscan.io/tx/${sig}?cluster=devnet`);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
