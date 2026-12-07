//! dh_dispenser: hands out DelayHedge play-money collateral "dUSDC" (6 decimals) on devnet.
//!
//! PDAs:
//!   config = [b"config"]            -> Config { admin, bump, mint_bump }
//!   mint   = [b"dusdc"]             -> SPL mint, decimals 6; mint AND freeze authority = the mint PDA itself
//!   claim  = [b"claim", user]       -> Receipt (exists => wallet already claimed)
use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount};

declare_id!("DTV1h8T9dDGzcEzsa4mbVxa45C3H2U3Fmwxc1S9nHbQa");

pub const CONFIG_SEED: &[u8] = b"config";
pub const MINT_SEED: &[u8] = b"dusdc";
pub const CLAIM_SEED: &[u8] = b"claim";
pub const DECIMALS: u8 = 6;
pub const CLAIM_AMOUNT: u64 = 250_000_000; // 250 dUSDC

#[program]
pub mod dh_dispenser {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, admin: Pubkey) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.admin = admin;
        c.bump = ctx.bumps.config;
        c.mint_bump = ctx.bumps.mint;
        Ok(())
    }

    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let r = &mut ctx.accounts.receipt;
        r.user = ctx.accounts.user.key();
        r.amount = CLAIM_AMOUNT;
        r.claimed_at = Clock::get()?.unix_timestamp;
        r.bump = ctx.bumps.receipt;
        mint(
            &ctx.accounts.token_program,
            &ctx.accounts.mint,
            &ctx.accounts.user_ata,
            ctx.accounts.config.mint_bump,
            CLAIM_AMOUNT,
        )
    }

    pub fn admin_mint(ctx: Context<AdminMint>, amount: u64) -> Result<()> {
        require!(amount > 0, DispenserError::ZeroAmount);
        mint(
            &ctx.accounts.token_program,
            &ctx.accounts.mint,
            &ctx.accounts.admin_ata,
            ctx.accounts.config.mint_bump,
            amount,
        )
    }
}

fn mint<'info>(
    token_program: &Program<'info, Token>,
    mint: &Account<'info, Mint>,
    to: &Account<'info, TokenAccount>,
    mint_bump: u8,
    amount: u64,
) -> Result<()> {
    let bump = [mint_bump];
    let seeds: &[&[u8]] = &[MINT_SEED, &bump];
    let signer = &[seeds];
    token::mint_to(
        CpiContext::new_with_signer(
            token_program.key(),
            MintTo {
                mint: mint.to_account_info(),
                to: to.to_account_info(),
                authority: mint.to_account_info(),
            },
            signer,
        ),
        amount,
    )
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub bump: u8,
    pub mint_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Receipt {
    pub user: Pubkey,
    pub amount: u64,
    pub claimed_at: i64,
    pub bump: u8,
}

#[error_code]
pub enum DispenserError {
    #[msg("Only the config admin may call this")]
    NotAdmin,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(init, payer = payer, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    #[account(
        init, payer = payer, seeds = [MINT_SEED], bump,
        mint::decimals = DECIMALS, mint::authority = mint, mint::freeze_authority = mint
    )]
    pub mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [MINT_SEED], bump = config.mint_bump)]
    pub mint: Account<'info, Mint>,
    #[account(
        init, payer = user, space = 8 + Receipt::INIT_SPACE,
        seeds = [CLAIM_SEED, user.key().as_ref()], bump
    )]
    pub receipt: Account<'info, Receipt>,
    #[account(
        init_if_needed, payer = user,
        associated_token::mint = mint, associated_token::authority = user,
        associated_token::token_program = token_program
    )]
    pub user_ata: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminMint<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ DispenserError::NotAdmin)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [MINT_SEED], bump = config.mint_bump)]
    pub mint: Account<'info, Mint>,
    #[account(
        init_if_needed, payer = admin,
        associated_token::mint = mint, associated_token::authority = admin,
        associated_token::token_program = token_program
    )]
    pub admin_ata: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}
