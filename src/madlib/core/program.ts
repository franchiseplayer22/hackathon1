// Mad Lib markets — on-chain client (built during the hackathon).
// Hand-rolled Anchor encoding so neither the browser nor the serverless API needs an IDL or Anchor TS.
// Pure module with relative imports only: shared by src/ (browser) and api/ (Vercel functions).

import { PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY, TransactionInstruction } from '@solana/web3.js'
import { MADLIB_PROGRAM_ID, MADLIB_MINT } from './constants.js'

export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')

export const programId = () => new PublicKey(MADLIB_PROGRAM_ID)
export const mintKey = () => new PublicKey(MADLIB_MINT)

export const SIDE_YES = 1
export const SIDE_NO = 2
export const OUTCOME_NONE = 0
export const OUTCOME_YES = 1
export const OUTCOME_NO = 2
export const OUTCOME_VOID = 3
export const STATUS_OPEN = 0
export const STATUS_RESOLVED = 1
export const USDC_DECIMALS = 6
export const BPS = 10_000

const IX = {
  init_config: [23, 235, 115, 232, 168, 96, 1, 231],
  update_config: [29, 158, 252, 191, 10, 83, 219, 99],
  init_region_day: [152, 101, 188, 214, 223, 203, 233, 19],
  create_market: [103, 226, 97, 235, 200, 188, 251, 254],
  open_position: [135, 128, 47, 77, 15, 152, 240, 49],
  buy: [102, 6, 61, 18, 1, 218, 235, 234],
  update_fair_prob: [68, 104, 153, 183, 144, 219, 173, 57],
  resolve: [246, 150, 236, 206, 108, 63, 58, 10],
  claim: [62, 198, 214, 193, 213, 159, 108, 210],
  sweep: [40, 23, 234, 175, 14, 61, 154, 177],
} as const

export const ACCOUNT_DISC = {
  Config: [155, 12, 170, 224, 30, 250, 204, 130],
  Market: [219, 190, 213, 55, 0, 227, 198, 154],
  Position: [170, 188, 143, 228, 122, 64, 247, 208],
  RegionDay: [232, 200, 186, 57, 155, 190, 160, 22],
} as const

// ───────────────────────────── borsh writer ─────────────────────────────

class W {
  private parts: Uint8Array[] = []
  bytes(b: ArrayLike<number>) { this.parts.push(Uint8Array.from(b as number[])); return this }
  u8(v: number) { return this.bytes([v & 0xff]) }
  bool(v: boolean) { return this.u8(v ? 1 : 0) }
  u16(v: number) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); this.parts.push(b); return this }
  u32(v: number) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); this.parts.push(b); return this }
  i32(v: number) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); this.parts.push(b); return this }
  u64(v: bigint | number) { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); this.parts.push(b); return this }
  i64(v: bigint | number) { const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, BigInt(v), true); this.parts.push(b); return this }
  pubkey(k: PublicKey) { return this.bytes(k.toBytes()) }
  string(s: string) { const enc = new TextEncoder().encode(s); this.u32(enc.length); return this.bytes(enc) }
  done(): Buffer {
    const len = this.parts.reduce((n, p) => n + p.length, 0)
    const out = new Uint8Array(len)
    let o = 0
    for (const p of this.parts) { out.set(p, o); o += p.length }
    return Buffer.from(out)
  }
}

// ───────────────────────────── PDAs ─────────────────────────────

const enc = (s: string) => new TextEncoder().encode(s)
const le = (n: number, bytes: 4, signed = false) => {
  const b = new Uint8Array(bytes)
  const dv = new DataView(b.buffer)
  if (signed) dv.setInt32(0, n, true); else dv.setUint32(0, n >>> 0, true)
  return b
}

export const configPda = () => PublicKey.findProgramAddressSync([enc('config')], programId())[0]
export const marketPda = (templateId: number, paramsHash: Uint8Array) =>
  PublicKey.findProgramAddressSync([enc('market'), Uint8Array.from([templateId]), paramsHash], programId())[0]
export const vaultPda = (market: PublicKey) => PublicKey.findProgramAddressSync([enc('vault'), market.toBytes()], programId())[0]
export const positionPda = (market: PublicKey, owner: PublicKey) =>
  PublicKey.findProgramAddressSync([enc('position'), market.toBytes(), owner.toBytes()], programId())[0]
export const regionDayPda = (regionKey: number, day: number) =>
  PublicKey.findProgramAddressSync([enc('region'), le(regionKey, 4, true), le(day, 4)], programId())[0]

export function ataFor(owner: PublicKey, mint = mintKey()): PublicKey {
  return PublicKey.findProgramAddressSync([owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()], ASSOCIATED_TOKEN_PROGRAM_ID)[0]
}

/** Idempotent ATA creation (payer covers rent). */
export function createAtaIdempotentIx(payer: PublicKey, owner: PublicKey, mint = mintKey()): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ataFor(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  })
}

// ───────────────────────────── instructions ─────────────────────────────

const meta = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isSigner, isWritable })
const ix = (keys: ReturnType<typeof meta>[], data: Buffer) => new TransactionInstruction({ programId: programId(), keys, data })

export interface ConfigArgs {
  resolver: PublicKey
  keeper: PublicKey
  marginBps: number
  skewBps: number
  marketCap: bigint
  walletPayoutCap: bigint
  regionDayCap: bigint
  allowEarlyResolve: boolean
}

function writeConfigArgs(w: W, a: ConfigArgs) {
  return w.pubkey(a.resolver).pubkey(a.keeper).u16(a.marginBps).u16(a.skewBps)
    .u64(a.marketCap).u64(a.walletPayoutCap).u64(a.regionDayCap).bool(a.allowEarlyResolve)
}

export function initConfigIx(admin: PublicKey, args: ConfigArgs) {
  return ix(
    [meta(configPda(), true), meta(mintKey()), meta(admin, true, true), meta(SystemProgram.programId)],
    writeConfigArgs(new W().bytes(IX.init_config), args).done(),
  )
}

export function updateConfigIx(admin: PublicKey, args: ConfigArgs) {
  return ix([meta(configPda(), true), meta(admin, false, true)], writeConfigArgs(new W().bytes(IX.update_config), args).done())
}

export function initRegionDayIx(payer: PublicKey, regionKey: number, day: number) {
  return ix(
    [meta(regionDayPda(regionKey, day), true), meta(payer, true, true), meta(SystemProgram.programId)],
    new W().bytes(IX.init_region_day).i32(regionKey).u32(day).done(),
  )
}

export interface CreateMarketArgs {
  templateId: number
  paramsHash: Uint8Array
  params: [bigint, bigint, bigint, bigint]
  regionKey: number
  day: number
  eventStart: number
  eventEnd: number
  cutoffTs: number
  fairYesBps: number
  label: string
}

export function createMarketIx(house: PublicKey, creator: PublicKey, a: CreateMarketArgs) {
  const market = marketPda(a.templateId, a.paramsHash)
  const w = new W().bytes(IX.create_market).u8(a.templateId).bytes(a.paramsHash)
  for (const p of a.params) w.i64(p)
  w.i32(a.regionKey).u32(a.day).i64(a.eventStart).i64(a.eventEnd).i64(a.cutoffTs).u16(a.fairYesBps).string(a.label)
  return ix(
    [
      meta(configPda()),
      meta(market, true),
      meta(vaultPda(market), true),
      meta(mintKey()),
      meta(house, true, true),
      meta(ataFor(house), true),
      meta(creator, false, true),
      meta(TOKEN_PROGRAM_ID),
      meta(SystemProgram.programId),
      meta(SYSVAR_RENT_PUBKEY),
    ],
    w.done(),
  )
}

export function openPositionIx(payer: PublicKey, market: PublicKey, owner: PublicKey) {
  return ix(
    [meta(market), meta(positionPda(market, owner), true), meta(owner), meta(payer, true, true), meta(SystemProgram.programId)],
    new W().bytes(IX.open_position).done(),
  )
}

export function buyIx(m: { address: PublicKey; regionKey: number; day: number }, buyer: PublicKey, side: number, usdcIn: bigint, maxPriceBps: number) {
  return ix(
    [
      meta(configPda()),
      meta(m.address, true),
      meta(positionPda(m.address, buyer), true),
      meta(regionDayPda(m.regionKey, m.day), true),
      meta(vaultPda(m.address), true),
      meta(ataFor(buyer), true),
      meta(buyer, false, true),
      meta(TOKEN_PROGRAM_ID),
    ],
    new W().bytes(IX.buy).u8(side).u64(usdcIn).u16(maxPriceBps).done(),
  )
}

export function updateFairProbIx(keeper: PublicKey, market: PublicKey, fairYesBps: number) {
  return ix([meta(configPda()), meta(market, true), meta(keeper, false, true)], new W().bytes(IX.update_fair_prob).u16(fairYesBps).done())
}

export function resolveIx(resolver: PublicKey, market: PublicKey, outcome: number) {
  return ix([meta(configPda()), meta(market, true), meta(resolver, false, true)], new W().bytes(IX.resolve).u8(outcome).done())
}

export function claimIx(market: PublicKey, owner: PublicKey) {
  return ix(
    [
      meta(configPda()),
      meta(market, true),
      meta(positionPda(market, owner), true),
      meta(vaultPda(market), true),
      meta(ataFor(owner), true),
      meta(owner, false, true),
      meta(TOKEN_PROGRAM_ID),
    ],
    new W().bytes(IX.claim).done(),
  )
}

export function sweepIx(admin: PublicKey, market: PublicKey) {
  return ix(
    [meta(configPda()), meta(market), meta(vaultPda(market), true), meta(ataFor(admin), true), meta(admin, false, true), meta(TOKEN_PROGRAM_ID)],
    new W().bytes(IX.sweep).done(),
  )
}

// ───────────────────────────── decoding ─────────────────────────────

export interface ConfigAccount {
  admin: PublicKey
  resolver: PublicKey
  keeper: PublicKey
  mint: PublicKey
  marginBps: number
  skewBps: number
  marketCap: bigint
  walletPayoutCap: bigint
  regionDayCap: bigint
  allowEarlyResolve: boolean
}

export interface MarketAccount {
  address: PublicKey
  templateId: number
  paramsHash: Uint8Array
  creator: PublicKey
  params: [bigint, bigint, bigint, bigint]
  regionKey: number
  day: number
  eventStart: number
  eventEnd: number
  cutoffTs: number
  createdAt: number
  fairYesBps: number
  yesShares: bigint
  noShares: bigint
  premiums: bigint
  houseFunding: bigint
  claimedTotal: bigint
  status: number
  outcome: number
  label: string
}

export interface PositionAccount {
  address: PublicKey
  owner: PublicKey
  market: PublicKey
  yesShares: bigint
  noShares: bigint
  cost: bigint
  claimed: boolean
}

export interface RegionDayAccount {
  regionKey: number
  day: number
  exposure: bigint
}

const dv = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength)
const pk = (d: Uint8Array, o: number) => new PublicKey(d.subarray(o, o + 32))

export function hasDisc(d: Uint8Array, disc: readonly number[]) {
  return disc.every((b, i) => d[i] === b)
}

export function decodeConfig(d: Uint8Array): ConfigAccount {
  const v = dv(d)
  return {
    admin: pk(d, 8), resolver: pk(d, 40), keeper: pk(d, 72), mint: pk(d, 104),
    marginBps: v.getUint16(136, true), skewBps: v.getUint16(138, true),
    marketCap: v.getBigUint64(140, true), walletPayoutCap: v.getBigUint64(148, true), regionDayCap: v.getBigUint64(156, true),
    allowEarlyResolve: d[164] === 1,
  }
}

export function decodeMarket(address: PublicKey, d: Uint8Array): MarketAccount {
  const v = dv(d)
  const labelLen = v.getUint32(191, true)
  return {
    address,
    templateId: d[8],
    paramsHash: d.slice(9, 41),
    creator: pk(d, 41),
    params: [v.getBigInt64(73, true), v.getBigInt64(81, true), v.getBigInt64(89, true), v.getBigInt64(97, true)],
    regionKey: v.getInt32(105, true),
    day: v.getUint32(109, true),
    eventStart: Number(v.getBigInt64(113, true)),
    eventEnd: Number(v.getBigInt64(121, true)),
    cutoffTs: Number(v.getBigInt64(129, true)),
    createdAt: Number(v.getBigInt64(137, true)),
    fairYesBps: v.getUint16(145, true),
    yesShares: v.getBigUint64(147, true),
    noShares: v.getBigUint64(155, true),
    premiums: v.getBigUint64(163, true),
    houseFunding: v.getBigUint64(171, true),
    claimedTotal: v.getBigUint64(179, true),
    status: d[187],
    outcome: d[188],
    label: new TextDecoder().decode(d.subarray(195, 195 + labelLen)),
  }
}

export function decodePosition(address: PublicKey, d: Uint8Array): PositionAccount {
  const v = dv(d)
  return {
    address,
    owner: pk(d, 8),
    market: pk(d, 40),
    yesShares: v.getBigUint64(72, true),
    noShares: v.getBigUint64(80, true),
    cost: v.getBigUint64(88, true),
    claimed: d[96] === 1,
  }
}

export function decodeRegionDay(d: Uint8Array): RegionDayAccount {
  const v = dv(d)
  return { regionKey: v.getInt32(8, true), day: v.getUint32(12, true), exposure: v.getBigUint64(16, true) }
}

// ───────────────────────────── pricing mirror (must match lib.rs) ─────────────────────────────

const MIN_PRICE_BPS = 200
const MAX_PRICE_BPS = 9_800
const MAX_SKEW_BPS = 2_500
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** [yesPriceBps, noPriceBps] exactly as the program computes them. */
export function marketPrices(
  m: Pick<MarketAccount, 'yesShares' | 'noShares' | 'houseFunding' | 'fairYesBps'>,
  cfg: Pick<ConfigAccount, 'marginBps' | 'skewBps'>,
): [number, number] {
  const net = m.yesShares - m.noShares
  const denom = m.houseFunding > 0n ? m.houseFunding : 1n
  // Rust i128 division truncates toward zero; BigInt does too.
  const skew = clamp(Number((net * BigInt(cfg.skewBps)) / denom), -MAX_SKEW_BPS, MAX_SKEW_BPS)
  const half = Math.trunc(cfg.marginBps / 2)
  const yes = clamp(m.fairYesBps + half + skew, MIN_PRICE_BPS, MAX_PRICE_BPS)
  const no = clamp(BPS - m.fairYesBps + half - skew, MIN_PRICE_BPS, MAX_PRICE_BPS)
  return [yes, no]
}

export function houseExposure(m: Pick<MarketAccount, 'yesShares' | 'noShares' | 'premiums'>): bigint {
  const worst = m.yesShares > m.noShares ? m.yesShares : m.noShares
  return worst > m.premiums ? worst - m.premiums : 0n
}

/** Largest USDC bet (base units) on `side` that still fits the market cap, assuming price stays fixed. */
export function maxBetForSide(m: MarketAccount, cfg: ConfigAccount, side: number): bigint {
  const [yesPx, noPx] = marketPrices(m, cfg)
  const price = BigInt(side === SIDE_YES ? yesPx : noPx)
  // After betting x: shares_side += x*BPS/price, premiums += x. Need max(yes,no) - premiums <= funding.
  const sideShares = side === SIDE_YES ? m.yesShares : m.noShares
  const other = side === SIDE_YES ? m.noShares : m.yesShares
  const room = m.houseFunding + m.premiums - sideShares // x*(BPS/price - 1) <= room
  const perUnitNum = BigInt(BPS) - price // per-unit growth numerator over price
  if (room <= 0n) return 0n
  let x = perUnitNum > 0n ? (room * price) / perUnitNum : room
  // Also ensure the other side stays covered (premiums only grow, so it does).
  void other
  x = (x * 98n) / 100n // stay a hair inside the on-chain rounding
  return x > 0n ? x : 0n
}

export const usdc = (base: bigint) => Number(base) / 10 ** USDC_DECIMALS
export const toBase = (usd: number) => BigInt(Math.round(usd * 10 ** USDC_DECIMALS))
