import { PublicKey } from "@solana/web3.js";
import { AnchorProvider, Program, type Idl } from "@anchor-lang/core";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { SystemProgram } from "@solana/web3.js";
import idl from "./idl/dh_dispenser.json";
import { DISPENSER_PROGRAM_ID, DUSDC_MINT } from "./config";
import { connection } from "./pmamm";

// dh_dispenser: our tiny Anchor program. Each wallet can claim 250 dUSDC once,
// so judges can try DelayHedge without any public faucet.

export function receiptPda(user: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("claim"), user.toBuffer()], DISPENSER_PROGRAM_ID)[0];
}

export async function hasClaimed(user: PublicKey): Promise<boolean> {
  return (await connection.getAccountInfo(receiptPda(user))) !== null;
}

export async function claimDusdc(provider: AnchorProvider): Promise<string> {
  const program = new Program({ ...(idl as Idl), address: DISPENSER_PROGRAM_ID.toBase58() } as Idl, provider);
  const user = provider.wallet.publicKey;
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], DISPENSER_PROGRAM_ID);
  return program.methods
    .claim()
    .accountsPartial({
      user,
      config,
      mint: DUSDC_MINT,
      receipt: receiptPda(user),
      userAta: getAssociatedTokenAddressSync(DUSDC_MINT, user),
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
}
