import { Connection, PublicKey } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  PmAmmClient,
  decodeName as decodeNameBytes,
  i80f48ToNumber,
  priceFromReserves,
  estimateSwapOutput,
  type MarketAccount,
} from "@pm-amm/sdk";
import { decodeName, type FlightSpec } from "./flight";
import { DUSDC_MINT, PM_AMM_PROGRAM_ID, RPC_URL } from "./config";

export const connection = new Connection(RPC_URL, "confirmed");
export const readClient = PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, DUSDC_MINT);

export function signingClient(provider: AnchorProvider): PmAmmClient {
  return PmAmmClient.fromProvider(provider, PM_AMM_PROGRAM_ID, DUSDC_MINT);
}

export const FEE = 0.02; // 2% swap fee on the USDC leg (protocol constant)
export const MICRO = 1_000_000;

export interface FlightMarket {
  pda: PublicKey;
  account: MarketAccount;
  spec: FlightSpec;
  name: string;
  endTs: number;
  scheduledArrival: number; // unix seconds
  resolved: boolean;
  winningSide: number; // 1 = yes, 2 = no (pm-AMM convention), 0 = unresolved
  x: number; // YES reserve (micro)
  y: number; // NO reserve (micro)
  lEff: number;
  pYes: number; // market-implied probability of a ≥threshold delay/cancellation
  creator: PublicKey;
}

export function snapshot(pda: PublicKey, account: MarketAccount): FlightMarket | null {
  const name = decodeNameBytes(account.name as unknown as number[]);
  const spec = decodeName(name);
  if (!spec) return null;
  const now = Math.floor(Date.now() / 1000);
  const endTs = Number(account.endTs.toString());
  const lZero = i80f48ToNumber(account.lZero as never);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const x = i80f48ToNumber(account.reserveYes as never);
  const y = i80f48ToNumber(account.reserveNo as never);
  const resolved = Boolean(account.resolved);
  const pYes = resolved ? (account.winningSide === 1 ? 1 : 0) : lEff > 0 ? priceFromReserves(x, y, lEff) : 0.5;
  return {
    pda,
    account,
    spec,
    name,
    endTs,
    scheduledArrival: endTs - spec.thresholdMin * 60,
    resolved,
    winningSide: account.winningSide,
    x,
    y,
    lEff,
    pYes,
    creator: account.authority as PublicKey,
  };
}

/** Every DelayHedge market on the pm-AMM program (our collateral + our name prefix). */
export async function fetchFlightMarkets(): Promise<FlightMarket[]> {
  // Market layout: 8-byte discriminator + authority(32) + market_id(8) → collateral_mint at 48.
  // Filtering on our dUSDC mint server-side skips the ~12k other pm-AMM markets on devnet.
  const all = await readClient.program.account.market.all([{ memcmp: { offset: 48, bytes: DUSDC_MINT.toBase58() } }]);
  const out: FlightMarket[] = [];
  for (const { publicKey, account } of all as { publicKey: PublicKey; account: MarketAccount }[]) {
    if (!(account.collateralMint as PublicKey).equals(DUSDC_MINT)) continue;
    const s = snapshot(publicKey, account);
    if (s) out.push(s);
  }
  return out.sort((a, b) => {
    if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
    return a.endTs - b.endTs;
  });
}

/** How many outcome tokens (micro) a given dUSDC spend (micro) buys, after the 2% fee. */
export function quoteBuy(m: FlightMarket, spendMicro: number, side: "yes" | "no") {
  return estimateSwapOutput(m.x, m.y, m.lEff, spendMicro * (1 - FEE), side);
}

/**
 * Inverse quote: the dUSDC spend (micro) needed so that `payoutMicro` outcome
 * tokens arrive — each winning token redeems for exactly 1 dUSDC.
 */
export function spendForPayout(m: FlightMarket, payoutMicro: number, side: "yes" | "no"): number {
  let lo = 0;
  let hi = payoutMicro * 1.2; // cost can never exceed the payout + fee by much
  if (quoteBuy(m, hi, side).output < payoutMicro) hi = payoutMicro * 3;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (quoteBuy(m, mid, side).output >= payoutMicro) hi = mid;
    else lo = mid;
  }
  return Math.ceil(hi);
}

export async function tokenBalance(mint: PublicKey, owner: PublicKey): Promise<number> {
  try {
    const ata = getAssociatedTokenAddressSync(mint, owner, true);
    const b = await connection.getTokenAccountBalance(ata);
    return Number(b.value.amount);
  } catch {
    return 0;
  }
}

export interface Position {
  market: FlightMarket;
  yes: number; // micro
  no: number; // micro
}

export async function fetchPositions(owner: PublicKey, markets: FlightMarket[]): Promise<Position[]> {
  const rows = await Promise.all(
    markets.map(async (m) => {
      const [yes, no] = await Promise.all([
        tokenBalance(readClient.yesMint(m.pda), owner),
        tokenBalance(readClient.noMint(m.pda), owner),
      ]);
      return { market: m, yes, no };
    }),
  );
  return rows.filter((r) => r.yes > 0 || r.no > 0);
}

export const fmtUsd = (micro: number) =>
  `$${(micro / MICRO).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtPct = (p: number) => `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`;
export const explorerTx = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;
export const explorerAcct = (a: string) => `https://solscan.io/account/${a}?cluster=devnet`;
