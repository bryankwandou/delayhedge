//! LiteSVM tests. NO airdrop: lamports are given with `set_account` only.
use anchor_lang::{prelude::Pubkey, solana_program::program_pack::Pack, InstructionData, ToAccountMetas};
use anchor_spl::associated_token::get_associated_token_address;
use dh_dispenser::{accounts as acc, instruction as ix, CLAIM_AMOUNT};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

const SO: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/dh_dispenser.so");

fn pid() -> Pubkey { dh_dispenser::ID }
fn pda(seeds: &[&[u8]]) -> Pubkey { Pubkey::find_program_address(seeds, &pid()).0 }

fn fund(svm: &mut LiteSVM, who: &Pubkey, lamports: u64) {
    svm.set_account(*who, Account { lamports, data: vec![], owner: Pubkey::default(), executable: false, rent_epoch: 0 })
        .unwrap();
}

fn send(svm: &mut LiteSVM, payer: &Keypair, data: Vec<u8>, metas: Vec<anchor_lang::prelude::AccountMeta>) -> Result<(), String> {
    let ixn = anchor_lang::solana_program::instruction::Instruction { program_id: pid(), accounts: metas, data };
    let msg = Message::new(&[ixn], Some(&payer.pubkey()));
    let tx = Transaction::new(&[payer], msg, svm.latest_blockhash());
    let r = svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?}", e.err));
    svm.expire_blockhash();
    r
}

fn token_amount(svm: &LiteSVM, ata: &Pubkey) -> u64 {
    let a = svm.get_account(ata).expect("ata exists");
    anchor_spl::token::spl_token::state::Account::unpack(&a.data).unwrap().amount
}

struct Env { svm: LiteSVM, admin: Keypair, config: Pubkey, mint: Pubkey }

fn setup() -> Env {
    let mut svm = LiteSVM::new();
    svm.add_program_from_file(pid(), SO).expect("build the .so first (anchor build)");
    let admin = Keypair::new();
    fund(&mut svm, &admin.pubkey(), 10_000_000_000);
    let config = pda(&[b"config"]);
    let mint = pda(&[b"dusdc"]);
    send(&mut svm, &admin, ix::Initialize { admin: admin.pubkey() }.data(), acc::Initialize {
        payer: admin.pubkey(), config, mint,
        token_program: anchor_spl::token::ID, system_program: anchor_lang::system_program::ID,
    }.to_account_metas(None)).expect("initialize");
    Env { svm, admin, config, mint }
}

fn claim_metas(e: &Env, user: &Pubkey) -> Vec<anchor_lang::prelude::AccountMeta> {
    acc::Claim {
        user: *user, config: e.config, mint: e.mint,
        receipt: pda(&[b"claim", user.as_ref()]),
        user_ata: get_associated_token_address(user, &e.mint),
        token_program: anchor_spl::token::ID,
        associated_token_program: anchor_spl::associated_token::ID,
        system_program: anchor_lang::system_program::ID,
    }.to_account_metas(None)
}

fn admin_mint_metas(e: &Env, signer: &Pubkey) -> Vec<anchor_lang::prelude::AccountMeta> {
    acc::AdminMint {
        admin: *signer, config: e.config, mint: e.mint,
        admin_ata: get_associated_token_address(signer, &e.mint),
        token_program: anchor_spl::token::ID,
        associated_token_program: anchor_spl::associated_token::ID,
        system_program: anchor_lang::system_program::ID,
    }.to_account_metas(None)
}

#[test]
fn initialize_creates_config_and_mint() {
    let e = setup();
    let m = e.svm.get_account(&e.mint).unwrap();
    let mint = anchor_spl::token::spl_token::state::Mint::unpack(&m.data).unwrap();
    assert_eq!(mint.decimals, 6);
    assert_eq!(mint.mint_authority.unwrap(), e.mint);
    assert_eq!(mint.supply, 0);
    let c = e.svm.get_account(&e.config).unwrap();
    assert_eq!(&c.data[8..40], e.admin.pubkey().as_ref());
}

#[test]
fn initialize_twice_fails() {
    let mut e = setup();
    let admin = e.admin.insecure_clone();
    let r = send(&mut e.svm, &admin, ix::Initialize { admin: admin.pubkey() }.data(), acc::Initialize {
        payer: admin.pubkey(), config: e.config, mint: e.mint,
        token_program: anchor_spl::token::ID, system_program: anchor_lang::system_program::ID,
    }.to_account_metas(None));
    assert!(r.is_err());
}

#[test]
fn claim_once_then_fails() {
    let mut e = setup();
    let user = Keypair::new();
    fund(&mut e.svm, &user.pubkey(), 1_000_000_000);
    let metas = claim_metas(&e, &user.pubkey());
    send(&mut e.svm, &user, ix::Claim {}.data(), metas.clone()).expect("first claim");
    let ata = get_associated_token_address(&user.pubkey(), &e.mint);
    assert_eq!(token_amount(&e.svm, &ata), CLAIM_AMOUNT);
    assert_eq!(CLAIM_AMOUNT, 250_000_000);
    let second = send(&mut e.svm, &user, ix::Claim {}.data(), metas);
    assert!(second.is_err(), "second claim must fail");
    assert_eq!(token_amount(&e.svm, &ata), CLAIM_AMOUNT);
}

#[test]
fn admin_mint_works_for_admin() {
    let mut e = setup();
    let admin = e.admin.insecure_clone();
    let metas = admin_mint_metas(&e, &admin.pubkey());
    send(&mut e.svm, &admin, ix::AdminMint { amount: 100_000_000_000 }.data(), metas).expect("admin mint");
    let ata = get_associated_token_address(&admin.pubkey(), &e.mint);
    assert_eq!(token_amount(&e.svm, &ata), 100_000_000_000);
}

#[test]
fn admin_mint_rejects_non_admin() {
    let mut e = setup();
    let rando = Keypair::new();
    fund(&mut e.svm, &rando.pubkey(), 1_000_000_000);
    let metas = admin_mint_metas(&e, &rando.pubkey());
    let r = send(&mut e.svm, &rando, ix::AdminMint { amount: 1 }.data(), metas);
    let err = r.expect_err("non-admin must be rejected");
    // NotAdmin = 6000
    assert!(err.contains("Custom(6000)"), "unexpected error: {err}");
    assert!(e.svm.get_account(&get_associated_token_address(&rando.pubkey(), &e.mint)).is_none());
}
