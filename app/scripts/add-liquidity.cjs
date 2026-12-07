// Adds dUSDC liquidity to every open DelayHedge flight market.
// Usage: node scripts/add-liquidity.cjs 1200
const { decodeName } = require("@pm-amm/sdk");
const { client, DUSDC } = require("./common.cjs");
(async () => {
  const amount = Number(process.argv[2] || 1000);
  const { client: c } = client();
  const now = Math.floor(Date.now() / 1000);
  const all = await c.program.account.market.all([{ memcmp: { offset: 48, bytes: DUSDC.toBase58() } }]);
  for (const { publicKey, account } of all) {
    const name = decodeName(account.name);
    if (!name.startsWith("DH|") || account.resolved || account.endTs.toNumber() < now + 1800) continue;
    const sig = await c.send.depositLiquidity(publicKey, amount);
    console.log(`+${amount} ${name}  ${sig.slice(0, 20)}…`);
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
