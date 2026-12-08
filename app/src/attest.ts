// Client for dh_attest: on-chain flight-delay evidence published by the market
// authority before it resolves a pm-AMM market. Layout: programs/dh_attest/README.md
import { Buffer } from "buffer";
import { PublicKey, SystemProgram, TransactionInstruction, type Connection } from "@solana/web3.js";
import { ATTEST_PROGRAM_ID } from "./config";

export const ATTEST_LEN = 216;
export const MAX_URI = 120;
/** 1 = arrived >= threshold late or cancelled, 2 = on time */
export type AttestOutcome = 1 | 2;

export interface Attestation {
  version: number;
  outcome: AttestOutcome;
  market: PublicKey;
  authority: PublicKey;
  scheduledArrival: number;
  actualArrival: number; // 0 = cancelled
  delayMinutes: number;
  attestedAt: number;
  sourceUri: string;
}

export function attestPda(market: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("attest"), market.toBuffer()], ATTEST_PROGRAM_ID)[0];
}

export function buildAttestIx(p: {
  authority: PublicKey;
  market: PublicKey;
  outcome: AttestOutcome;
  scheduledArrival: number;
  actualArrival: number;
  delayMinutes: number;
  sourceUri: string;
}): TransactionInstruction {
  const uri = Buffer.from(p.sourceUri, "utf8");
  if (uri.length > MAX_URI) throw new Error(`sourceUri is ${uri.length} bytes, max ${MAX_URI}`);
  const data = Buffer.alloc(23 + uri.length);
  data.writeUInt8(0, 0);
  data.writeUInt8(p.outcome, 1);
  data.writeBigInt64LE(BigInt(Math.trunc(p.scheduledArrival)), 2);
  data.writeBigInt64LE(BigInt(Math.trunc(p.actualArrival)), 10);
  data.writeInt32LE(Math.trunc(p.delayMinutes), 18);
  data.writeUInt8(uri.length, 22);
  uri.copy(data, 23);
  return new TransactionInstruction({
    programId: ATTEST_PROGRAM_ID,
    keys: [
      { pubkey: p.authority, isSigner: true, isWritable: true },
      { pubkey: p.market, isSigner: false, isWritable: false },
      { pubkey: attestPda(p.market), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function decodeAttestation(raw: Uint8Array): Attestation {
  const d = Buffer.from(raw);
  const uriLen = d.readUInt8(95);
  return {
    version: d.readUInt8(0),
    outcome: d.readUInt8(1) as AttestOutcome,
    market: new PublicKey(d.subarray(2, 34)),
    authority: new PublicKey(d.subarray(34, 66)),
    scheduledArrival: Number(d.readBigInt64LE(66)),
    actualArrival: Number(d.readBigInt64LE(74)),
    delayMinutes: d.readInt32LE(82),
    attestedAt: Number(d.readBigInt64LE(86)),
    sourceUri: d.subarray(96, 96 + uriLen).toString("utf8"),
  };
}

export async function fetchAttestation(connection: Connection, market: PublicKey): Promise<Attestation | null> {
  const acc = await connection.getAccountInfo(attestPda(market));
  if (!acc || !acc.owner.equals(ATTEST_PROGRAM_ID) || acc.data.length !== ATTEST_LEN) return null;
  return decodeAttestation(acc.data);
}
