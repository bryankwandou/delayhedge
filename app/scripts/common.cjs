// Shared setup for the DelayHedge operator scripts (devnet only).
const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");

const ROOT = path.resolve(__dirname, "..", "..");
const deployed = JSON.parse(fs.readFileSync(path.join(ROOT, "deployed.json"), "utf8"));
const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const DUSDC = new PublicKey(deployed.dusdcMint);

function loadAuthority() {
  const file = process.env.KEYPAIR || path.join(ROOT, ".secrets", "dh-authority.json");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
}

function client(kp = loadAuthority()) {
  const conn = new Connection(RPC, "confirmed");
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  return { conn, kp, client: PmAmmClient.fromProvider(provider, PROGRAM_ID, DUSDC) };
}

module.exports = { ROOT, deployed, RPC, PROGRAM_ID, DUSDC, loadAuthority, client };
