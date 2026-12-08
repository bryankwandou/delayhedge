import { PublicKey } from "@solana/web3.js";
import deployed from "./deployed.json";

// Devnet only. Every DelayHedge market lives on the open $PREDICT pm-AMM program.
export const RPC_URL: string = import.meta.env.VITE_RPC_URL || "https://api.devnet.solana.com";
export const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
// dUSDC: DelayHedge play-money collateral (6 dp), handed out by our dispenser program.
export const DUSDC_MINT = new PublicKey(deployed.dusdcMint);
export const DISPENSER_PROGRAM_ID = new PublicKey(deployed.dispenserProgramId);
export const DEFAULT_THRESHOLD_MIN = 120;
export const ATTEST_PROGRAM_ID = new PublicKey(deployed.attestProgramId);
