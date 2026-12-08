// Publish flight evidence on-chain (dh_attest) BEFORE resolving a market.
// Usage: node scripts/attest.cjs <MARKET_PDA> <late|ontime> <scheduledISO> <actualISO|cancelled> <sourceUri>
// This script does NOT resolve the market; run resolve.cjs afterwards.
const { Connection, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } = require("@solana/web3.js");
const { deployed, RPC, loadAuthority } = require("./common.cjs");

const ATTEST = new PublicKey(deployed.attestProgramId);

(async () => {
  const [pda, side, schedIso, actualIso, uri] = process.argv.slice(2);
  if (!pda || !["late", "ontime"].includes(side) || !schedIso || !actualIso || !uri)
    throw new Error("usage: attest.cjs <MARKET_PDA> <late|ontime> <scheduledISO> <actualISO|cancelled> <sourceUri>");
  const market = new PublicKey(pda);
  const sec = (iso) => { const t = Date.parse(iso); if (Number.isNaN(t)) throw new Error(`bad date ${iso}`); return Math.floor(t / 1000); };
  const scheduled = sec(schedIso);
  const cancelled = actualIso === "cancelled";
  if (cancelled && side !== "late") throw new Error("cancelled flights count as late");
  const actual = cancelled ? 0 : sec(actualIso);
  const delay = cancelled ? 0 : Math.round((actual - scheduled) / 60);
  const u = Buffer.from(uri, "utf8");
  if (u.length > 120) throw new Error(`sourceUri ${u.length} bytes, max 120`);

  const conn = new Connection(RPC, "confirmed");
  const kp = loadAuthority();
  const [att] = PublicKey.findProgramAddressSync([Buffer.from("attest"), market.toBuffer()], ATTEST);
  if (await conn.getAccountInfo(att)) { console.log(`already attested: ${att.toBase58()}`); return; }

  const data = Buffer.alloc(23 + u.length);
  data.writeUInt8(0, 0);
  data.writeUInt8(side === "late" ? 1 : 2, 1);
  data.writeBigInt64LE(BigInt(scheduled), 2);
  data.writeBigInt64LE(BigInt(actual), 10);
  data.writeInt32LE(delay, 18);
  data.writeUInt8(u.length, 22);
  u.copy(data, 23);
  const ix = new TransactionInstruction({
    programId: ATTEST,
    keys: [
      { pubkey: kp.publicKey, isSigner: true, isWritable: true },
      { pubkey: market, isSigner: false, isWritable: false },
      { pubkey: att, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(ix), [kp], { commitment: "confirmed" });
  console.log(`attested ${side} (delay ${delay} min) -> ${att.toBase58()}`);
  console.log(`https://solscan.io/tx/${sig}?cluster=devnet`);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
