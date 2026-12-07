// yuso — Mad Lib markets (built during the Solana Perps & Prediction Markets hackathon, Dec 2026)
//
// Fill-in-the-blank prediction markets on real-world events settled by public data feeds.
// The house quotes a fair probability (from historical base rates / live forecasts) and takes
// the other side of every bet. Prices skew with net exposure, and every market is fully
// collateralized: the house funds a per-market vault up front, and `buy` rejects any trade that
// would let worst-case payouts exceed vault funds.
//
// Built with Anchor (see programs/madlib/Cargo.toml) via .github/workflows/madlib-build.yml. The resolver is a trusted backend key for the
// hackathon; an oracle (e.g. Switchboard) would replace it later.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

declare_id!("J4VuaqE5PFKa8dHx6CCsnjd3FS3fywWUDVD1sUTD4HDv");

const BPS: u64 = 10_000;
const MIN_PRICE_BPS: i64 = 200; // 2¢
const MAX_PRICE_BPS: i64 = 9_800; // 98¢
const MAX_SKEW_BPS: i128 = 2_500;
const MIN_BET: u64 = 100_000; // 0.10 USDC (6 decimals)
const MAX_LABEL: usize = 96;

pub const SIDE_YES: u8 = 1;
pub const SIDE_NO: u8 = 2;

pub const STATUS_OPEN: u8 = 0;
pub const STATUS_RESOLVED: u8 = 1;

pub const OUTCOME_NONE: u8 = 0;
pub const OUTCOME_YES: u8 = 1;
pub const OUTCOME_NO: u8 = 2;
pub const OUTCOME_VOID: u8 = 3;

#[program]
pub mod madlib {
    use super::*;

    /// One-time setup: risk parameters, authorities and the collateral mint.
    pub fn init_config(ctx: Context<InitConfig>, args: ConfigArgs) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        cfg.admin = ctx.accounts.admin.key();
        cfg.mint = ctx.accounts.mint.key();
        cfg.bump = ctx.bumps.config;
        apply_config(cfg, &args)
    }

    pub fn update_config(ctx: Context<UpdateConfig>, args: ConfigArgs) -> Result<()> {
        apply_config(&mut ctx.accounts.config, &args)
    }

    /// Exposure bucket shared by all markets in one ~1° region on one UTC day.
    pub fn init_region_day(ctx: Context<InitRegionDay>, region_key: i32, day: u32) -> Result<()> {
        let r = &mut ctx.accounts.region_day;
        r.region_key = region_key;
        r.day = day;
        r.exposure = 0;
        r.bump = ctx.bumps.region_day;
        Ok(())
    }

    /// Creator posts a market; the house co-signs with the fair price and funds the vault.
    pub fn create_market(ctx: Context<CreateMarket>, args: CreateMarketArgs) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(args.label.len() <= MAX_LABEL, MadlibError::LabelTooLong);
        require!(args.fair_yes_bps >= 100 && args.fair_yes_bps <= 9_900, MadlibError::BadPrice);
        require!(args.cutoff_ts > now, MadlibError::PastCutoff);
        require!(args.event_end >= args.event_start, MadlibError::BadWindow);
        require!(args.cutoff_ts <= args.event_end, MadlibError::BadWindow);

        let cfg = &ctx.accounts.config;
        let funding = cfg.market_cap;

        let m = &mut ctx.accounts.market;
        m.template_id = args.template_id;
        m.params_hash = args.params_hash;
        m.creator = ctx.accounts.creator.key();
        m.params = args.params;
        m.region_key = args.region_key;
        m.day = args.day;
        m.event_start = args.event_start;
        m.event_end = args.event_end;
        m.cutoff_ts = args.cutoff_ts;
        m.created_at = now;
        m.fair_yes_bps = args.fair_yes_bps;
        m.yes_shares = 0;
        m.no_shares = 0;
        m.premiums = 0;
        m.house_funding = funding;
        m.claimed_total = 0;
        m.status = STATUS_OPEN;
        m.outcome = OUTCOME_NONE;
        m.bump = ctx.bumps.market;
        m.vault_bump = ctx.bumps.vault;
        m.label = args.label;

        if funding > 0 {
            token::transfer(
                CpiContext::new(
                    ctx.accounts.token_program.to_account_info(),
                    Transfer {
                        from: ctx.accounts.house_token.to_account_info(),
                        to: ctx.accounts.vault.to_account_info(),
                        authority: ctx.accounts.house.to_account_info(),
                    },
                ),
                funding,
            )?;
        }

        emit!(MarketCreated {
            market: m.key(),
            creator: m.creator,
            template_id: m.template_id,
            fair_yes_bps: m.fair_yes_bps,
        });
        Ok(())
    }

    /// Creates the per-wallet position account (house pays rent).
    pub fn open_position(ctx: Context<OpenPosition>) -> Result<()> {
        let p = &mut ctx.accounts.position;
        p.owner = ctx.accounts.owner.key();
        p.market = ctx.accounts.market.key();
        p.yes_shares = 0;
        p.no_shares = 0;
        p.cost = 0;
        p.claimed = false;
        p.bump = ctx.bumps.position;
        Ok(())
    }

    /// Buy YES or NO from the house. Each share pays 1 USDC if that side wins.
    pub fn buy(ctx: Context<Buy>, side: u8, usdc_in: u64, max_price_bps: u16) -> Result<()> {
        require!(side == SIDE_YES || side == SIDE_NO, MadlibError::BadSide);
        require!(usdc_in >= MIN_BET, MadlibError::BetTooSmall);

        let cfg = &ctx.accounts.config;
        let m = &mut ctx.accounts.market;
        let now = Clock::get()?.unix_timestamp;
        require!(m.status == STATUS_OPEN, MadlibError::NotOpen);
        require!(now < m.cutoff_ts, MadlibError::PastCutoff);

        let (yes_px, no_px) = prices(m, cfg);
        let price = if side == SIDE_YES { yes_px } else { no_px };
        require!(price <= max_price_bps as u64, MadlibError::Slippage);

        let shares = (usdc_in as u128)
            .checked_mul(BPS as u128)
            .ok_or(MadlibError::Overflow)?
            .checked_div(price as u128)
            .ok_or(MadlibError::Overflow)? as u64;
        require!(shares > 0, MadlibError::BetTooSmall);

        let old_exposure = exposure(m);

        let p = &mut ctx.accounts.position;
        if side == SIDE_YES {
            m.yes_shares = m.yes_shares.checked_add(shares).ok_or(MadlibError::Overflow)?;
            p.yes_shares = p.yes_shares.checked_add(shares).ok_or(MadlibError::Overflow)?;
            require!(p.yes_shares <= cfg.wallet_payout_cap, MadlibError::WalletCap);
        } else {
            m.no_shares = m.no_shares.checked_add(shares).ok_or(MadlibError::Overflow)?;
            p.no_shares = p.no_shares.checked_add(shares).ok_or(MadlibError::Overflow)?;
            require!(p.no_shares <= cfg.wallet_payout_cap, MadlibError::WalletCap);
        }
        m.premiums = m.premiums.checked_add(usdc_in).ok_or(MadlibError::Overflow)?;
        p.cost = p.cost.checked_add(usdc_in).ok_or(MadlibError::Overflow)?;

        // Fully collateralized: worst-case house loss must fit inside the house's vault funding.
        let new_exposure = exposure(m);
        require!(new_exposure <= m.house_funding, MadlibError::MarketCap);

        // Regional daily exposure cap.
        let r = &mut ctx.accounts.region_day;
        if new_exposure >= old_exposure {
            r.exposure = r.exposure.checked_add(new_exposure - old_exposure).ok_or(MadlibError::Overflow)?;
        } else {
            r.exposure = r.exposure.saturating_sub(old_exposure - new_exposure);
        }
        require!(r.exposure <= cfg.region_day_cap, MadlibError::RegionCap);

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.buyer_token.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.buyer.to_account_info(),
                },
            ),
            usdc_in,
        )?;

        emit!(BetPlaced {
            market: m.key(),
            owner: p.owner,
            side,
            usdc_in,
            shares,
            price_bps: price as u16,
        });
        Ok(())
    }

    /// Keeper refreshes the fair probability as forecasts change.
    pub fn update_fair_prob(ctx: Context<KeeperUpdate>, fair_yes_bps: u16) -> Result<()> {
        require!(fair_yes_bps >= 100 && fair_yes_bps <= 9_900, MadlibError::BadPrice);
        let m = &mut ctx.accounts.market;
        require!(m.status == STATUS_OPEN, MadlibError::NotOpen);
        m.fair_yes_bps = fair_yes_bps;
        Ok(())
    }

    /// Resolver settles from the public data feed. VOID refunds cost basis.
    pub fn resolve(ctx: Context<Resolve>, outcome: u8) -> Result<()> {
        require!(
            outcome == OUTCOME_YES || outcome == OUTCOME_NO || outcome == OUTCOME_VOID,
            MadlibError::BadOutcome
        );
        let cfg = &ctx.accounts.config;
        let m = &mut ctx.accounts.market;
        require!(m.status == STATUS_OPEN, MadlibError::NotOpen);
        let now = Clock::get()?.unix_timestamp;
        // A YES outcome inside a window market (e.g. a quake already happened) may settle early.
        let early_ok = cfg.allow_early_resolve || (outcome == OUTCOME_YES && now >= m.event_start);
        require!(now >= m.event_end || early_ok, MadlibError::TooEarly);
        m.status = STATUS_RESOLVED;
        m.outcome = outcome;
        emit!(MarketResolved { market: m.key(), outcome });
        Ok(())
    }

    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let m = &mut ctx.accounts.market;
        require!(m.status == STATUS_RESOLVED, MadlibError::NotResolved);
        let p = &mut ctx.accounts.position;
        require!(!p.claimed, MadlibError::AlreadyClaimed);

        let payout = match m.outcome {
            OUTCOME_YES => p.yes_shares,
            OUTCOME_NO => p.no_shares,
            OUTCOME_VOID => p.cost,
            _ => 0,
        };
        p.claimed = true;
        m.claimed_total = m.claimed_total.checked_add(payout).ok_or(MadlibError::Overflow)?;

        if payout > 0 {
            let tid = m.template_id.to_le_bytes();
            let seeds: &[&[u8]] = &[b"market", tid.as_ref(), m.params_hash.as_ref(), &[m.bump]];
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    Transfer {
                        from: ctx.accounts.vault.to_account_info(),
                        to: ctx.accounts.owner_token.to_account_info(),
                        authority: m.to_account_info(),
                    },
                    &[seeds],
                ),
                payout,
            )?;
        }
        Ok(())
    }

    /// After resolution the house withdraws everything not owed to unclaimed winners.
    pub fn sweep(ctx: Context<Sweep>) -> Result<()> {
        let m = &ctx.accounts.market;
        require!(m.status == STATUS_RESOLVED, MadlibError::NotResolved);
        let owed_total = match m.outcome {
            OUTCOME_YES => m.yes_shares,
            OUTCOME_NO => m.no_shares,
            OUTCOME_VOID => m.premiums,
            _ => 0,
        };
        let still_owed = owed_total.saturating_sub(m.claimed_total);
        let amount = ctx.accounts.vault.amount.saturating_sub(still_owed);
        if amount > 0 {
            let tid = m.template_id.to_le_bytes();
            let seeds: &[&[u8]] = &[b"market", tid.as_ref(), m.params_hash.as_ref(), &[m.bump]];
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    Transfer {
                        from: ctx.accounts.vault.to_account_info(),
                        to: ctx.accounts.house_token.to_account_info(),
                        authority: ctx.accounts.market.to_account_info(),
                    },
                    &[seeds],
                ),
                amount,
            )?;
        }
        Ok(())
    }
}

// ───────────────────────────── pricing ─────────────────────────────

/// (yes_price_bps, no_price_bps). Fair prob + half the margin on each side, skewed by net exposure:
/// more YES buying makes YES pricier and NO cheaper.
pub fn prices(m: &Market, cfg: &Config) -> (u64, u64) {
    let net = m.yes_shares as i128 - m.no_shares as i128;
    let denom = core::cmp::max(m.house_funding, 1) as i128;
    let skew = (net * cfg.skew_bps as i128 / denom).clamp(-MAX_SKEW_BPS, MAX_SKEW_BPS) as i64;
    let half = cfg.margin_bps as i64 / 2;
    let fair = m.fair_yes_bps as i64;
    let yes = (fair + half + skew).clamp(MIN_PRICE_BPS, MAX_PRICE_BPS);
    let no = (BPS as i64 - fair + half - skew).clamp(MIN_PRICE_BPS, MAX_PRICE_BPS);
    (yes as u64, no as u64)
}

/// House worst-case loss on this market.
pub fn exposure(m: &Market) -> u64 {
    core::cmp::max(m.yes_shares, m.no_shares).saturating_sub(m.premiums)
}

fn apply_config(cfg: &mut Config, a: &ConfigArgs) -> Result<()> {
    require!(a.margin_bps <= 2_000, MadlibError::BadConfig);
    cfg.resolver = a.resolver;
    cfg.keeper = a.keeper;
    cfg.margin_bps = a.margin_bps;
    cfg.skew_bps = a.skew_bps;
    cfg.market_cap = a.market_cap;
    cfg.wallet_payout_cap = a.wallet_payout_cap;
    cfg.region_day_cap = a.region_day_cap;
    cfg.allow_early_resolve = a.allow_early_resolve;
    Ok(())
}

// ───────────────────────────── accounts ─────────────────────────────

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub resolver: Pubkey,
    pub keeper: Pubkey,
    pub mint: Pubkey,
    pub margin_bps: u16,
    pub skew_bps: u16,
    pub market_cap: u64,
    pub wallet_payout_cap: u64,
    pub region_day_cap: u64,
    pub allow_early_resolve: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct RegionDay {
    pub region_key: i32,
    pub day: u32,
    pub exposure: u64,
    pub bump: u8,
}

// `label` is last so every other field sits at a fixed offset for client-side decoding.
#[account]
#[derive(InitSpace)]
pub struct Market {
    pub template_id: u8,
    pub params_hash: [u8; 32],
    pub creator: Pubkey,
    pub params: [i64; 4],
    pub region_key: i32,
    pub day: u32,
    pub event_start: i64,
    pub event_end: i64,
    pub cutoff_ts: i64,
    pub created_at: i64,
    pub fair_yes_bps: u16,
    pub yes_shares: u64,
    pub no_shares: u64,
    pub premiums: u64,
    pub house_funding: u64,
    pub claimed_total: u64,
    pub status: u8,
    pub outcome: u8,
    pub bump: u8,
    pub vault_bump: u8,
    #[max_len(96)]
    pub label: String,
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub yes_shares: u64,
    pub no_shares: u64,
    pub cost: u64,
    pub claimed: bool,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ConfigArgs {
    pub resolver: Pubkey,
    pub keeper: Pubkey,
    pub margin_bps: u16,
    pub skew_bps: u16,
    pub market_cap: u64,
    pub wallet_payout_cap: u64,
    pub region_day_cap: u64,
    pub allow_early_resolve: bool,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateMarketArgs {
    pub template_id: u8,
    pub params_hash: [u8; 32],
    pub params: [i64; 4],
    pub region_key: i32,
    pub day: u32,
    pub event_start: i64,
    pub event_end: i64,
    pub cutoff_ts: i64,
    pub fair_yes_bps: u16,
    pub label: String,
}

// ───────────────────────────── contexts ─────────────────────────────

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    pub mint: Account<'info, Mint>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
#[instruction(region_key: i32, day: u32)]
pub struct InitRegionDay<'info> {
    #[account(
        init,
        payer = payer,
        space = 8 + RegionDay::INIT_SPACE,
        seeds = [b"region", region_key.to_le_bytes().as_ref(), day.to_le_bytes().as_ref()],
        bump
    )]
    pub region_day: Account<'info, RegionDay>,
    #[account(mut)]
    pub payer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(args: CreateMarketArgs)]
pub struct CreateMarket<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = house,
        space = 8 + Market::INIT_SPACE,
        seeds = [b"market", args.template_id.to_le_bytes().as_ref(), args.params_hash.as_ref()],
        bump
    )]
    pub market: Account<'info, Market>,
    #[account(
        init,
        payer = house,
        token::mint = mint,
        token::authority = market,
        seeds = [b"vault", market.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, TokenAccount>,
    #[account(address = config.mint)]
    pub mint: Account<'info, Mint>,
    /// The house: config admin, funds the vault and pays rent. Its signature attests to the fair price.
    #[account(mut, address = config.admin)]
    pub house: Signer<'info>,
    #[account(mut, token::mint = mint, token::authority = house)]
    pub house_token: Account<'info, TokenAccount>,
    pub creator: Signer<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct OpenPosition<'info> {
    pub market: Account<'info, Market>,
    #[account(
        init,
        payer = payer,
        space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub position: Account<'info, Position>,
    /// CHECK: any wallet; the position is bound to this key.
    pub owner: UncheckedAccount<'info>,
    #[account(mut)]
    pub payer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Buy<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub market: Account<'info, Market>,
    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), buyer.key().as_ref()],
        bump = position.bump,
        has_one = market
    )]
    pub position: Account<'info, Position>,
    #[account(
        mut,
        seeds = [b"region", market.region_key.to_le_bytes().as_ref(), market.day.to_le_bytes().as_ref()],
        bump = region_day.bump
    )]
    pub region_day: Account<'info, RegionDay>,
    #[account(mut, seeds = [b"vault", market.key().as_ref()], bump = market.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = config.mint, token::authority = buyer)]
    pub buyer_token: Account<'info, TokenAccount>,
    pub buyer: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct KeeperUpdate<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = keeper)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub market: Account<'info, Market>,
    pub keeper: Signer<'info>,
}

#[derive(Accounts)]
pub struct Resolve<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = resolver)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub market: Account<'info, Market>,
    pub resolver: Signer<'info>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub market: Account<'info, Market>,
    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), owner.key().as_ref()],
        bump = position.bump,
        has_one = market,
        has_one = owner
    )]
    pub position: Account<'info, Position>,
    #[account(mut, seeds = [b"vault", market.key().as_ref()], bump = market.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = config.mint, token::authority = owner)]
    pub owner_token: Account<'info, TokenAccount>,
    pub owner: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Sweep<'info> {
    #[account(seeds = [b"config"], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    pub market: Account<'info, Market>,
    #[account(mut, seeds = [b"vault", market.key().as_ref()], bump = market.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = config.mint, token::authority = admin)]
    pub house_token: Account<'info, TokenAccount>,
    pub admin: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

// ───────────────────────────── events & errors ─────────────────────────────

#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub creator: Pubkey,
    pub template_id: u8,
    pub fair_yes_bps: u16,
}

#[event]
pub struct BetPlaced {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub side: u8,
    pub usdc_in: u64,
    pub shares: u64,
    pub price_bps: u16,
}

#[event]
pub struct MarketResolved {
    pub market: Pubkey,
    pub outcome: u8,
}

#[error_code]
pub enum MadlibError {
    #[msg("Label too long")]
    LabelTooLong,
    #[msg("Price out of range")]
    BadPrice,
    #[msg("Trading is closed for this market")]
    PastCutoff,
    #[msg("Invalid event window")]
    BadWindow,
    #[msg("Side must be YES or NO")]
    BadSide,
    #[msg("Bet below minimum")]
    BetTooSmall,
    #[msg("Market is not open")]
    NotOpen,
    #[msg("Price moved past your limit")]
    Slippage,
    #[msg("Math overflow")]
    Overflow,
    #[msg("Max payout per wallet reached")]
    WalletCap,
    #[msg("Market exposure cap reached: this side is sold out")]
    MarketCap,
    #[msg("Regional daily exposure cap reached")]
    RegionCap,
    #[msg("Invalid outcome")]
    BadOutcome,
    #[msg("Event has not ended yet")]
    TooEarly,
    #[msg("Market not resolved")]
    NotResolved,
    #[msg("Already claimed")]
    AlreadyClaimed,
    #[msg("Invalid config")]
    BadConfig,
}
