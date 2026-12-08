//! LiteSVM tests for dh_attest. They load the exact target/deploy/dh_attest.so
//! that goes to devnet. NO airdrop: lamports are given with `set_account` only.
use litesvm::LiteSVM;
use solana_account::Account;
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;

const SO: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../target/deploy/dh_attest.so");
const PROGRAM: Address = Address::from_str_const("7e9zJ4Rr98J1P6YgQwpXgEqEQqHqpo9XQDLG9981yuPs");
const PM_AMM: Address = Address::from_str_const("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const SYSTEM: Address = Address::from_str_const("11111111111111111111111111111111");
const NOW: i64 = 1_765_200_000;

struct Env { svm: LiteSVM, authority: Keypair, market: Address }

fn setup() -> Env {
    let mut svm = LiteSVM::new();
    svm.add_program_from_file(PROGRAM, SO).expect("run cargo build-sbf first");
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp = NOW;
    svm.set_sysvar(&clock);
    let authority = Keypair::new();
    svm.set_account(authority.pubkey(), Account { lamports: 5_000_000_000, data: vec![], owner: SYSTEM, executable: false, rent_epoch: 0 }).unwrap();
    let market = Address::new_unique();
    put_market(&mut svm, market, PM_AMM, &authority.pubkey());
    Env { svm, authority, market }
}

/// A stand-in pm-AMM market account: discriminator, authority at 8..40, the rest zero.
fn put_market(svm: &mut LiteSVM, at: Address, owner: Address, authority: &Address) {
    let mut data = vec![0u8; 200];
    data[8..40].copy_from_slice(authority.as_ref());
    svm.set_account(at, Account { lamports: 10_000_000, data, owner, executable: false, rent_epoch: 0 }).unwrap();
}

fn pda(market: &Address) -> Address {
    Address::find_program_address(&[b"attest", market.as_ref()], &PROGRAM).0
}

fn data(outcome: u8, sched: i64, actual: i64, delay: i32, uri: &[u8]) -> Vec<u8> {
    let mut d = vec![0u8, outcome];
    d.extend_from_slice(&sched.to_le_bytes());
    d.extend_from_slice(&actual.to_le_bytes());
    d.extend_from_slice(&delay.to_le_bytes());
    d.push(uri.len() as u8);
    d.extend_from_slice(uri);
    d
}

fn send(e: &mut Env, signer: &Keypair, market: Address, att: Address, d: Vec<u8>) -> Result<(), String> {
    let ix = Instruction {
        program_id: PROGRAM,
        accounts: vec![
            AccountMeta::new(signer.pubkey(), true),
            AccountMeta::new_readonly(market, false),
            AccountMeta::new(att, false),
            AccountMeta::new_readonly(SYSTEM, false),
        ],
        data: d,
    };
    let tx = Transaction::new_signed_with_payer(&[ix], Some(&signer.pubkey()), &[signer], e.svm.latest_blockhash());
    let r = e.svm.send_transaction(tx).map(|_| ()).map_err(|f| format!("{:?}", f.err));
    e.svm.expire_blockhash();
    r
}

const URI: &[u8] = b"https://www.flightaware.com/live/flight/BAW286/history";

#[test]
fn late_attestation_is_written() {
    let mut e = setup();
    let (m, att) = (e.market, pda(&e.market));
    let auth = e.authority.insecure_clone();
    send(&mut e, &auth, m, att, data(1, NOW - 9000, NOW - 600, 140, URI)).expect("attest");
    let a = e.svm.get_account(&att).expect("attestation exists");
    assert_eq!(a.owner, PROGRAM);
    assert_eq!(a.data.len(), 216);
    let d = &a.data;
    assert_eq!(d[0], 1, "version");
    assert_eq!(d[1], 1, "outcome late");
    assert_eq!(&d[2..34], m.as_ref());
    assert_eq!(&d[34..66], auth.pubkey().as_ref());
    assert_eq!(i64::from_le_bytes(d[66..74].try_into().unwrap()), NOW - 9000);
    assert_eq!(i64::from_le_bytes(d[74..82].try_into().unwrap()), NOW - 600);
    assert_eq!(i32::from_le_bytes(d[82..86].try_into().unwrap()), 140);
    assert_eq!(i64::from_le_bytes(d[86..94].try_into().unwrap()), NOW, "attested_at from Clock");
    assert_eq!(d[95] as usize, URI.len());
    assert_eq!(&d[96..96 + URI.len()], URI);
    assert!(d[96 + URI.len()..].iter().all(|b| *b == 0), "uri zero padded");
}

#[test]
fn cancelled_flight_counts_as_late_with_zero_arrival() {
    let mut e = setup();
    let (m, att) = (e.market, pda(&e.market));
    let auth = e.authority.insecure_clone();
    send(&mut e, &auth, m, att, data(1, NOW - 9000, 0, 0, URI)).expect("cancelled is allowed");
}

#[test]
fn cannot_attest_twice() {
    let mut e = setup();
    let (m, att) = (e.market, pda(&e.market));
    let auth = e.authority.insecure_clone();
    send(&mut e, &auth, m, att, data(2, NOW - 9000, NOW - 8000, 16, URI)).unwrap();
    let err = send(&mut e, &auth, m, att, data(1, NOW - 9000, NOW - 600, 140, URI)).unwrap_err();
    assert!(err.contains("Custom(8)"), "AlreadyAttested, got {err}");
}

#[test]
fn only_the_market_authority_can_attest() {
    let mut e = setup();
    let (m, att) = (e.market, pda(&e.market));
    let stranger = Keypair::new();
    e.svm.set_account(stranger.pubkey(), Account { lamports: 1_000_000_000, data: vec![], owner: SYSTEM, executable: false, rent_epoch: 0 }).unwrap();
    let err = send(&mut e, &stranger, m, att, data(1, NOW - 9000, NOW - 600, 140, URI)).unwrap_err();
    assert!(err.contains("Custom(6)"), "NotMarketAuthority, got {err}");
}

#[test]
fn market_must_belong_to_the_pm_amm() {
    let mut e = setup();
    let fake = Address::new_unique();
    let auth = e.authority.insecure_clone();
    put_market(&mut e.svm, fake, SYSTEM, &auth.pubkey());
    let err = send(&mut e, &auth, fake, pda(&fake), data(1, NOW - 9000, NOW - 600, 140, URI)).unwrap_err();
    assert!(err.contains("Custom(4)"), "MarketNotPmAmm, got {err}");
}

#[test]
fn on_time_needs_a_real_arrival_time() {
    let mut e = setup();
    let (m, att) = (e.market, pda(&e.market));
    let auth = e.authority.insecure_clone();
    let err = send(&mut e, &auth, m, att, data(2, NOW - 9000, 0, 0, URI)).unwrap_err();
    assert!(err.contains("Custom(9)"), "BadOutcome, got {err}");
    let err = send(&mut e, &auth, m, att, data(3, NOW - 9000, NOW, 0, URI)).unwrap_err();
    assert!(err.contains("Custom(9)"), "BadOutcome for unknown outcome, got {err}");
}

#[test]
fn rejects_long_uri_and_wrong_pda() {
    let mut e = setup();
    let m = e.market;
    let auth = e.authority.insecure_clone();
    let long = vec![b'a'; 121];
    let err = send(&mut e, &auth, m, pda(&m), data(1, NOW - 9000, NOW, 150, &long)).unwrap_err();
    assert!(err.contains("Custom(10)"), "UriTooLong, got {err}");
    let wrong = Address::new_unique();
    let err = send(&mut e, &auth, m, wrong, data(1, NOW - 9000, NOW, 150, URI)).unwrap_err();
    assert!(err.contains("Custom(7)"), "BadPda, got {err}");
}
