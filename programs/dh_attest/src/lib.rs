//! dh_attest: the pm-AMM market authority publishes flight-delay evidence on-chain
//! (one attestation PDA per market) before resolving. Pure Pinocchio.
#![cfg_attr(any(target_os = "solana", target_arch = "bpf"), no_std)]

use pinocchio::{
    cpi::{Seed, Signer},
    error::ProgramError,
    sysvars::{clock::Clock, rent::Rent, Sysvar},
    AccountView, Address, ProgramResult,
};

#[cfg(any(target_os = "solana", target_arch = "bpf"))]
mod entry {
    use pinocchio::{no_allocator, nostd_panic_handler, program_entrypoint};
    program_entrypoint!(crate::process_instruction);
    no_allocator!();
    nostd_panic_handler!();
}

/// $PREDICT pm-AMM program (devnet).
pub const PM_AMM_ID: Address = Address::from_str_const("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
pub const SEED: &[u8] = b"attest";
pub const VERSION: u8 = 1;
pub const MAX_URI: usize = 120;

/// Attestation account layout (little-endian).
pub mod off {
    pub const VERSION: usize = 0;
    pub const OUTCOME: usize = 1;
    pub const MARKET: usize = 2;
    pub const AUTHORITY: usize = 34;
    pub const SCHEDULED: usize = 66;
    pub const ACTUAL: usize = 74;
    pub const DELAY: usize = 82;
    pub const ATTESTED_AT: usize = 86;
    pub const BUMP: usize = 94;
    pub const URI_LEN: usize = 95;
    pub const URI: usize = 96;
    pub const LEN: usize = URI + super::MAX_URI; // 216
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum AttestError {
    InvalidTag = 1,
    InvalidData = 2,
    MissingSigner = 3,
    MarketNotPmAmm = 4,
    MarketTooShort = 5,
    NotMarketAuthority = 6,
    BadPda = 7,
    AlreadyAttested = 8,
    BadOutcome = 9,
    UriTooLong = 10,
    BadSystemProgram = 11,
    NotWritable = 12,
}
impl From<AttestError> for ProgramError {
    fn from(e: AttestError) -> Self { ProgramError::Custom(e as u32) }
}

pub fn process_instruction(program_id: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    match data.split_first() {
        Some((0, rest)) => attest(program_id, accounts, rest),
        _ => Err(AttestError::InvalidTag.into()),
    }
}

fn i64_at(d: &[u8], o: usize) -> i64 {
    let mut b = [0u8; 8];
    b.copy_from_slice(&d[o..o + 8]);
    i64::from_le_bytes(b)
}

/// data (after tag 0): outcome u8 | scheduled i64 | actual i64 | delay i32 | uri_len u8 | uri
fn attest(program_id: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let [authority, market, att, sys, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    // ---- data
    const FIXED: usize = 1 + 8 + 8 + 4 + 1;
    if data.len() < FIXED {
        return Err(AttestError::InvalidData.into());
    }
    let outcome = data[0];
    let scheduled = i64_at(data, 1);
    let actual = i64_at(data, 9);
    let mut db = [0u8; 4];
    db.copy_from_slice(&data[17..21]);
    let delay = i32::from_le_bytes(db);
    let uri_len = data[21] as usize;
    if uri_len > MAX_URI {
        return Err(AttestError::UriTooLong.into());
    }
    if data.len() != FIXED + uri_len {
        return Err(AttestError::InvalidData.into());
    }
    let uri = &data[FIXED..];
    if core::str::from_utf8(uri).is_err() {
        return Err(AttestError::InvalidData.into());
    }
    if outcome != 1 && outcome != 2 {
        return Err(AttestError::BadOutcome.into());
    }
    // on time (2) must carry a real arrival time
    if outcome == 2 && actual == 0 {
        return Err(AttestError::BadOutcome.into());
    }

    // ---- accounts
    if !authority.is_signer() {
        return Err(AttestError::MissingSigner.into());
    }
    if !authority.is_writable() || !att.is_writable() {
        return Err(AttestError::NotWritable.into());
    }
    if sys.address() != &pinocchio_system::ID {
        return Err(AttestError::BadSystemProgram.into());
    }
    if !market.owned_by(&PM_AMM_ID) {
        return Err(AttestError::MarketNotPmAmm.into());
    }
    {
        let md = market.try_borrow()?;
        if md.len() < 48 {
            return Err(AttestError::MarketTooShort.into());
        }
        if &md[8..40] != authority.address().as_array() {
            return Err(AttestError::NotMarketAuthority.into());
        }
    }
    let (expected, bump) = Address::find_program_address(&[SEED, market.address().as_array()], program_id);
    if att.address() != &expected {
        return Err(AttestError::BadPda.into());
    }
    if att.lamports() != 0 || att.data_len() != 0 || !att.owned_by(&pinocchio_system::ID) {
        return Err(AttestError::AlreadyAttested.into());
    }

    // ---- create PDA
    let bump_b = [bump];
    let seeds = [Seed::from(SEED), Seed::from(market.address().as_array()), Seed::from(&bump_b)];
    let signers = [Signer::from(&seeds)];
    pinocchio_system::instructions::CreateAccount {
        from: authority,
        to: att,
        lamports: Rent::get()?.try_minimum_balance(off::LEN)?,
        space: off::LEN as u64,
        owner: program_id,
    }
    .invoke_signed(&signers)?;

    // ---- write
    let now = Clock::get()?.unix_timestamp;
    let mut d = att.try_borrow_mut()?;
    d[off::VERSION] = VERSION;
    d[off::OUTCOME] = outcome;
    d[off::MARKET..off::MARKET + 32].copy_from_slice(market.address().as_array());
    d[off::AUTHORITY..off::AUTHORITY + 32].copy_from_slice(authority.address().as_array());
    d[off::SCHEDULED..off::SCHEDULED + 8].copy_from_slice(&scheduled.to_le_bytes());
    d[off::ACTUAL..off::ACTUAL + 8].copy_from_slice(&actual.to_le_bytes());
    d[off::DELAY..off::DELAY + 4].copy_from_slice(&delay.to_le_bytes());
    d[off::ATTESTED_AT..off::ATTESTED_AT + 8].copy_from_slice(&now.to_le_bytes());
    d[off::BUMP] = bump;
    d[off::URI_LEN] = uri_len as u8;
    d[off::URI..off::URI + uri_len].copy_from_slice(uri);
    Ok(())
}
