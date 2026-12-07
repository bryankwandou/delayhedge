// End-to-end devnet test with a fresh "traveler" wallet:
// dispenser claim → buy YES on a live flight market → buy on a 5-minute test
// market (named DHTEST|…, hidden from the app) → resolve → claim winnings.
// The traveler gets 0.05 SOL from the operator wallet (no airdrop, no faucet).
const fs = require("fs");
const path = require("path");
const { Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } = require("@solana/web3.js");
const { AnchorProvider, Wallet, Program } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } = require("@solana/spl-token");
const { PmAmmClient, i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk");
const { client, ROOT, PROGRAM_ID, DUSDC, deployed } = require("./common.cjs");
const idl = require("../src/idl/dh_dispenser.json");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bal = async (conn, mint, owner) => {
  try { return Number((await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner, true))).value.uiAmount); } catch { return 0; }
};
const state = (m) => {
  const now = Math.floor(Date.now() / 1000), end = m.endTs.toNumber();
  const lEff = i80f48ToNumber(m.lZero) * Math.sqrt(Math.max(end - now, 1));
  return { x: i80f48ToNumber(m.reserveYes), y: i80f48ToNumber(m.reserveNo), lEff };
};

(async () => {
  const op = client();
  const conn = op.conn;
  const tf = path.join(ROOT, ".secrets", "e2e-traveler.json");
  if (!fs.existsSync(tf)) fs.writeFileSync(tf, JSON.stringify(Array.from(Keypair.generate().secretKey)));
  const trav = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(tf, "utf8"))));
  console.log("traveler", trav.publicKey.toBase58());
  if ((await conn.getBalance(trav.publicKey)) < 0.03e9) {
    const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: op.kp.publicKey, toPubkey: trav.publicKey, lamports: 0.05e9 }));
    console.log("fund 0.05 SOL", await sendAndConfirmTransaction(conn, tx, [op.kp]));
  }
  const provider = new AnchorProvider(conn, new Wallet(trav), { commitment: "confirmed" });

  // 1) dispenser claim
  const disp = new Program({ ...idl, address: deployed.dispenserProgramId }, provider);
  const pid = new PublicKey(deployed.dispenserProgramId);
  const [receipt] = PublicKey.findProgramAddressSync([Buffer.from("claim"), trav.publicKey.toBuffer()], pid);
  if (!(await conn.getAccountInfo(receipt))) {
    const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], pid);
    const sig = await disp.methods.claim().accountsPartial({
      user: trav.publicKey, config, mint: DUSDC, receipt,
      userAta: getAssociatedTokenAddressSync(DUSDC, trav.publicKey),
      tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    }).rpc();
    console.log("claim 250 dUSDC", sig);
  }
  console.log("dUSDC", await bal(conn, DUSDC, trav.publicKey));

  const tc = PmAmmClient.fromProvider(provider, PROGRAM_ID, DUSDC);
  // 2) buy YES on a live flight market (first open one)
  const all = await tc.program.account.market.all([{ memcmp: { offset: 48, bytes: DUSDC.toBase58() } }]);
  const now = Math.floor(Date.now() / 1000);
  const live = all.find((m) => !m.account.resolved && m.account.endTs.toNumber() > now + 600 && Buffer.from(m.account.name).toString().startsWith("DH|"));
  if (!process.env.SKIP_LIVE) {
    const s = state(live.account);
    const before = priceFromReserves(s.x, s.y, s.lEff);
    const spend = 10_000_000;
    const { output } = estimateSwapOutput(s.x, s.y, s.lEff, spend * 0.98, "yes");
    const sig = await tc.send.swap(live.publicKey, "usdcToYes", spend, Math.floor(output * 0.99));
    await sleep(800);
    const s2 = state(await tc.fetchMarket(live.publicKey));
    console.log(`buy YES 10 dUSDC on ${Buffer.from(live.account.name).toString().replace(/\0+$/, "")}: ${(output / 1e6).toFixed(3)} YES, odds ${(before * 100).toFixed(2)}% -> ${(priceFromReserves(s2.x, s2.y, s2.lEff) * 100).toFixed(2)}%  ${sig}`);
  }

  // 3) 5-minute test market (operator creates; traveler buys; operator resolves)
  const { marketPda } = await op.client.send.createMarket({ name: `DHTEST|e2e|${now}`, durationSecs: 420, initialPriceBps: 2000, depositUsdc: 50 });
  const tm = new PublicKey(marketPda);
  console.log("test market", marketPda);
  const s = state(await tc.fetchMarket(tm));
  const { output } = estimateSwapOutput(s.x, s.y, s.lEff, 5_000_000 * 0.98, "yes");
  console.log("buy YES 5 dUSDC on test market", await tc.send.swap(tm, "usdcToYes", 5_000_000, Math.floor(output * 0.99)));
  const yesBefore = await bal(conn, tc.yesMint(tm), trav.publicKey);
  console.log(`holding ${yesBefore} YES; waiting for end_ts…`);
  await sleep(440_000);
  console.log("resolve YES", await op.client.send.resolveMarket(tm, "yes"));
  const before = await bal(conn, DUSDC, trav.publicKey);
  console.log("claim winnings", await tc.send.claimWinnings(tm));
  await sleep(800);
  const after = await bal(conn, DUSDC, trav.publicKey);
  console.log(`dUSDC ${before} -> ${after} (+${(after - before).toFixed(3)}, expected ≈ ${yesBefore})`);
})().catch((e) => { console.error("E2E FAIL", e.message || e, e.logs || ""); process.exit(1); });
