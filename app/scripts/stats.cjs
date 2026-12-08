// On-chain activity of every DelayHedge market (pm-AMM markets whose collateral is dUSDC).
// Counts swaps, distinct traders and dUSDC volume from the transactions that touched each market.
// usage: node scripts/stats.cjs [--json]
const { PublicKey } = require("@solana/web3.js");
const { decodeName } = require("@pm-amm/sdk");
const { client, DUSDC } = require("./common.cjs");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { client: c, connection } = client();
  const conn = connection || c.program.provider.connection;
  const all = await c.program.account.market.all([{ memcmp: { offset: 48, bytes: DUSDC.toBase58() } }]);
  const traders = new Set();
  let swaps = 0, creates = 0, resolves = 0, claims = 0, deposits = 0, volume = 0, txs = 0;
  const rows = [];
  for (const { publicKey, account } of all) {
    const name = decodeName(account.name);
    const sigs = await conn.getSignaturesForAddress(publicKey, { limit: 1000 });
    let mSwaps = 0, mVol = 0;
    for (const s of sigs) {
      if (s.err) continue;
      await sleep(120);
      const tx = await conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      if (!tx) continue;
      txs++;
      const logs = (tx.meta && tx.meta.logMessages) || [];
      const ix = logs.filter((l) => l.startsWith("Program log: Instruction: ")).map((l) => l.slice(26));
      const signer = tx.transaction.message.staticAccountKeys
        ? tx.transaction.message.staticAccountKeys[0].toBase58()
        : tx.transaction.message.accountKeys[0].toBase58();
      if (ix.some((i) => /^Swap/i.test(i))) {
        swaps++; mSwaps++; traders.add(signer);
        // dUSDC spent = drop in the signer's dUSDC balance
        const pre = (tx.meta.preTokenBalances || []).find((b) => b.mint === DUSDC.toBase58() && b.owner === signer);
        const post = (tx.meta.postTokenBalances || []).find((b) => b.mint === DUSDC.toBase58() && b.owner === signer);
        if (pre && post) {
          const d = Math.abs(Number(pre.uiTokenAmount.amount) - Number(post.uiTokenAmount.amount)) / 1e6;
          volume += d; mVol += d;
        }
      }
      if (ix.some((i) => /^CreateMarket|^InitializeMarket/i.test(i))) creates++;
      if (ix.some((i) => /^ResolveMarket|^Resolve/i.test(i))) resolves++;
      if (ix.some((i) => /^Claim/i.test(i))) claims++;
      if (ix.some((i) => /^DepositLiquidity|^AddLiquidity/i.test(i))) deposits++;
    }
    rows.push({ name, market: publicKey.toBase58(), resolved: !!account.resolved, txs: sigs.length, swaps: mSwaps, volume: +mVol.toFixed(2) });
  }
  const out = { at: new Date().toISOString(), markets: all.length, txs, swaps, distinctTraders: traders.size, volumeDusdc: +volume.toFixed(2), feesDusdc: +(volume * 0.02).toFixed(2), creates, deposits, resolves, claims, rows };
  if (process.argv.includes("--json")) console.log(JSON.stringify(out, null, 1));
  else {
    for (const r of rows) console.log(`${r.name.padEnd(32)} ${r.resolved ? "settled" : "open   "} txs ${String(r.txs).padStart(3)} swaps ${r.swaps} vol ${r.volume}`);
    console.log(`\nmarkets ${out.markets} | txs ${out.txs} | swaps ${out.swaps} | traders ${out.distinctTraders} | volume ${out.volumeDusdc} dUSDC | fees ${out.feesDusdc} | creates ${creates} deposits ${deposits} resolves ${resolves} claims ${claims}`);
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
