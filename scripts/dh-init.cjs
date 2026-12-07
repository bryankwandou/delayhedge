// One-shot devnet setup: initialize(admin) then admin_mint(100_000 dUSDC). No airdrop anywhere.
const fs = require('fs'), path = require('path');
const { AnchorProvider, Program, Wallet, BN } = require('@anchor-lang/core');
const { Connection, Keypair, PublicKey } = require('@solana/web3.js');
const { getAssociatedTokenAddressSync } = require('@solana/spl-token');
const ROOT = path.resolve(__dirname, '..');
const idl = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/src/idl/dh_dispenser.json'), 'utf8'));
const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(ROOT, '.secrets/dh-authority.json'), 'utf8'))));
(async () => {
  const conn = new Connection('https://api.devnet.solana.com', 'confirmed');
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: 'confirmed' });
  const program = new Program(idl, provider);
  const pid = program.programId;
  const [config] = PublicKey.findProgramAddressSync([Buffer.from('config')], pid);
  const [mint] = PublicKey.findProgramAddressSync([Buffer.from('dusdc')], pid);
  const out = { config: config.toBase58(), mint: mint.toBase58() };
  if (!(await conn.getAccountInfo(config))) {
    out.initSignature = await program.methods.initialize(kp.publicKey).accounts({ payer: kp.publicKey }).rpc();
  } else out.initSignature = 'already-initialized';
  out.adminMintSignature = await program.methods.adminMint(new BN('100000000000')).accounts({ admin: kp.publicKey }).rpc();
  const ata = getAssociatedTokenAddressSync(mint, kp.publicKey);
  out.adminAta = ata.toBase58();
  out.adminBalance = (await conn.getTokenAccountBalance(ata)).value.uiAmountString;
  console.log(JSON.stringify(out, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
