// Mad Lib markets API (built during the hackathon). One Vercel function, routed by ?action=
//
//   GET  ?action=markets[&owner=]        all markets (+ the owner's positions), decoded with live prices
//   POST ?action=quote   {templateId, values}            fair prob, prices, payout preview, cutoff, caps, dedupe
//   POST ?action=create  {templateId, values, creator, side?, usdc?}  partially signed create (+ first bet) tx
//   POST ?action=buy     {market, owner, side, usdc}     partially signed buy tx
//   POST ?action=claim   {market, owner}                 partially signed claim tx
//   POST ?action=send    {tx}                            submit a fully signed tx to devnet
//   POST ?action=faucet  {owner}                         mint test USDC (devnet only)
//   GET  ?action=keeper                                  refresh fair probs + resolve finished markets
//   POST ?action=resolve {market, force?, key?}          resolve one market (force = test-only early settle)
//
// The house key (MADLIB_HOUSE_SECRET) is the config admin, keeper and resolver for the hackathon,
// and the fee payer for every tx so users need no devnet SOL.

import {
  Connection,
  Keypair,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
  type TransactionInstruction,
} from '@solana/web3.js'
import {
  ACCOUNT_DISC,
  OUTCOME_NO,
  OUTCOME_VOID,
  OUTCOME_YES,
  SIDE_NO,
  SIDE_YES,
  STATUS_OPEN,
  ataFor,
  buyIx,
  claimIx,
  configPda,
  createAtaIdempotentIx,
  createMarketIx,
  decodeConfig,
  decodeMarket,
  decodePosition,
  decodeRegionDay,
  hasDisc,
  houseExposure,
  initRegionDayIx,
  marketPda,
  marketPrices,
  maxBetForSide,
  mintKey,
  openPositionIx,
  positionPda,
  programId,
  regionDayPda,
  resolveIx,
  sweepIx,
  toBase,
  updateFairProbIx,
  usdc,
  type ConfigAccount,
  type MarketAccount,
} from '../src/madlib/core/program.js'
import { MADLIB_DEFAULT_RPC } from '../src/madlib/core/constants.js'
import { paramsHash, specFromMarket, templateById, type BlankValues } from '../src/madlib/core/templates.js'

const FAUCET_AMOUNT = 25 // test USDC per request
const MAX_BET_USD = 50

// ───────────────────────────── setup ─────────────────────────────

let conn: Connection | null = null
const rpc = () => (conn ??= new Connection(process.env.MADLIB_RPC_URL?.trim() || MADLIB_DEFAULT_RPC, 'confirmed'))

let house: Keypair | null = null
function houseKey(): Keypair {
  if (house) return house
  const raw = process.env.MADLIB_HOUSE_SECRET?.trim()
  if (!raw) throw new HttpError(503, 'Mad Lib markets are not configured (MADLIB_HOUSE_SECRET missing)')
  house = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)))
  return house
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

const nowSec = () => Math.floor(Date.now() / 1000)
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64')

async function loadConfig(): Promise<ConfigAccount> {
  const info = await rpc().getAccountInfo(configPda())
  if (!info) throw new HttpError(503, 'Program config not initialized')
  return decodeConfig(info.data)
}

async function loadMarket(addr: PublicKey): Promise<MarketAccount> {
  const info = await rpc().getAccountInfo(addr)
  if (!info || !hasDisc(info.data, ACCOUNT_DISC.Market)) throw new HttpError(404, 'Market not found')
  return decodeMarket(addr, info.data)
}

/** Build a v0 tx paid by the house; house signs, the user adds their signature client-side. */
async function houseTx(ixs: TransactionInstruction[]): Promise<string> {
  const h = houseKey()
  const { blockhash } = await rpc().getLatestBlockhash('confirmed')
  const msg = new TransactionMessage({ payerKey: h.publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message()
  const tx = new VersionedTransaction(msg)
  tx.sign([h])
  return b64(tx.serialize())
}

/** Build, fully sign with the house and send (keeper / resolver / faucet). */
async function houseSend(ixs: TransactionInstruction[]): Promise<string> {
  const h = houseKey()
  const c = rpc()
  const { blockhash, lastValidBlockHeight } = await c.getLatestBlockhash('confirmed')
  const msg = new TransactionMessage({ payerKey: h.publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message()
  const tx = new VersionedTransaction(msg)
  tx.sign([h])
  const sig = await c.sendRawTransaction(tx.serialize())
  await c.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed')
  return sig
}

// Anchor custom errors start at 6000, in declaration order (see programs/madlib/src/lib.rs).
const PROGRAM_ERRORS = [
  'Label too long', 'Price out of range', 'Trading is closed for this market', 'Invalid event window',
  'Side must be YES or NO', 'Bet below minimum', 'Market is not open', 'Price moved, try again',
  'Math overflow', 'Max payout per wallet reached', 'This side is sold out (market cap reached)',
  'Regional daily cap reached: this side is sold out', 'Invalid outcome', 'Event has not ended yet',
  'Market not resolved', 'Already claimed', 'Invalid config',
]

function friendlyError(e: any): string {
  const text = [e?.message, ...(e?.logs ?? []), ...(e?.transactionLogs ?? [])].filter(Boolean).join('\n')
  const hex = text.match(/custom program error: 0x([0-9a-f]+)/i)
  if (hex) {
    const code = parseInt(hex[1], 16) - 6000
    if (PROGRAM_ERRORS[code]) return PROGRAM_ERRORS[code]
  }
  const named = text.match(/Error Message: ([^.\n]+)/)
  if (named) return named[1]
  if (/insufficient funds/i.test(text)) return 'Not enough test USDC. Tap "Get test USDC" first.'
  if (/already in use/i.test(text)) return 'This market already exists'
  return (e?.message ?? 'Transaction failed').slice(0, 200)
}

function sideOf(v: unknown): number {
  const s = String(v).toLowerCase()
  if (s === 'yes' || s === '1') return SIDE_YES
  if (s === 'no' || s === '2') return SIDE_NO
  throw new HttpError(400, 'side must be yes or no')
}

function betBase(v: unknown): bigint {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0.1) throw new HttpError(400, 'Minimum bet is $0.10')
  if (n > MAX_BET_USD) throw new HttpError(400, `Max bet is $${MAX_BET_USD}`)
  return toBase(n)
}

const pubkey = (v: unknown, what: string) => {
  try { return new PublicKey(String(v)) } catch { throw new HttpError(400, `Invalid ${what}`) }
}

// ───────────────────────────── views ─────────────────────────────

function marketView(m: MarketAccount, cfg: ConfigAccount, regionExposure?: bigint) {
  const t = templateById(m.templateId)
  const [yesPx, noPx] = marketPrices(m, cfg)
  const regionLeft = regionExposure != null ? cfg.regionDayCap - regionExposure : null
  const capFor = (side: number) => {
    let max = maxBetForSide(m, cfg, side)
    if (regionLeft != null) {
      const px = BigInt(side === SIDE_YES ? yesPx : noPx)
      const regionMax = px < 10_000n ? (regionLeft * px) / (10_000n - px) : regionLeft
      if (regionMax < max) max = regionMax > 0n ? regionMax : 0n
    }
    return usdc(max)
  }
  return {
    address: m.address.toBase58(),
    templateId: m.templateId,
    slug: t?.slug ?? 'unknown',
    sentence: t?.sentence ?? m.label,
    blanks: t ? t.decode(m.params, m.label) : {},
    sourceLabel: t?.sourceLabel ?? '',
    creator: m.creator.toBase58(),
    createdAt: m.createdAt,
    eventStart: m.eventStart,
    eventEnd: m.eventEnd,
    cutoffTs: m.cutoffTs,
    fairYesBps: m.fairYesBps,
    yesPriceBps: yesPx,
    noPriceBps: noPx,
    volume: usdc(m.premiums),
    yesShares: usdc(m.yesShares),
    noShares: usdc(m.noShares),
    exposure: usdc(houseExposure(m)),
    maxYes: capFor(SIDE_YES),
    maxNo: capFor(SIDE_NO),
    walletCap: usdc(cfg.walletPayoutCap),
    status: m.status === STATUS_OPEN ? 'open' : 'resolved',
    outcome: ['none', 'yes', 'no', 'void'][m.outcome] ?? 'none',
  }
}

async function allMarkets(): Promise<MarketAccount[]> {
  const accts = await rpc().getProgramAccounts(programId(), {
    filters: [{ memcmp: { offset: 0, bytes: b64(Uint8Array.from(ACCOUNT_DISC.Market)), encoding: 'base64' } }],
  })
  return accts.map((a) => decodeMarket(a.pubkey, a.account.data))
}

async function regionExposures(markets: MarketAccount[]): Promise<Map<string, bigint>> {
  const keys = [...new Set(markets.map((m) => `${m.regionKey}:${m.day}`))]
  const pdas = keys.map((k) => { const [r, d] = k.split(':').map(Number); return regionDayPda(r, d) })
  const out = new Map<string, bigint>()
  for (let i = 0; i < pdas.length; i += 100) {
    const infos = await rpc().getMultipleAccountsInfo(pdas.slice(i, i + 100))
    infos.forEach((info, j) => { if (info) out.set(keys[i + j], decodeRegionDay(info.data).exposure) })
  }
  return out
}

// ───────────────────────────── actions ─────────────────────────────

async function actionMarkets(q: Record<string, any>) {
  const [cfg, markets] = await Promise.all([loadConfig(), allMarkets()])
  const regions = await regionExposures(markets)
  markets.sort((a, b) => b.createdAt - a.createdAt)
  let positions: any[] = []
  if (q.owner) {
    const owner = pubkey(q.owner, 'owner')
    const accts = await rpc().getProgramAccounts(programId(), {
      filters: [
        { memcmp: { offset: 0, bytes: b64(Uint8Array.from(ACCOUNT_DISC.Position)), encoding: 'base64' } },
        { memcmp: { offset: 8, bytes: b64(owner.toBytes()), encoding: 'base64' } },
      ],
    })
    positions = accts.map((a) => {
      const p = decodePosition(a.pubkey, a.account.data)
      return { market: p.market.toBase58(), yes: usdc(p.yesShares), no: usdc(p.noShares), cost: usdc(p.cost), claimed: p.claimed }
    })
  }
  let balance: number | null = null
  if (q.owner) {
    const bal = await rpc().getTokenAccountBalance(ataFor(pubkey(q.owner, 'owner'))).catch(() => null)
    balance = bal ? Number(bal.value.uiAmount ?? 0) : 0
  }
  return {
    marginBps: cfg.marginBps,
    markets: markets.map((m) => marketView(m, cfg, regions.get(`${m.regionKey}:${m.day}`) ?? 0n)),
    positions,
    balance,
  }
}

async function priceSpec(templateId: number, values: BlankValues) {
  const t = templateById(templateId)
  if (!t) throw new HttpError(400, 'Unknown template')
  const now = nowSec()
  let spec
  try { spec = t.encode(values, now) } catch (e: any) { throw new HttpError(422, e.message) }
  const hash = await paramsHash(spec)
  const address = marketPda(spec.templateId, hash)
  return { t, spec, hash, address, now }
}

async function actionQuote(body: any) {
  const { t, spec, address, now } = await priceSpec(Number(body.templateId), body.values ?? {})
  const cfg = await loadConfig()
  const existingInfo = await rpc().getAccountInfo(address)
  if (existingInfo) {
    const m = decodeMarket(address, existingInfo.data)
    return { exists: true, market: marketView(m, cfg) }
  }
  let pricing
  try { pricing = await t.price(spec, now) } catch (e: any) { throw new HttpError(422, e.message ?? 'Could not price this market') }
  const fresh = { yesShares: 0n, noShares: 0n, premiums: 0n, houseFunding: cfg.marketCap, fairYesBps: pricing.fairYesBps }
  const [yesPx, noPx] = marketPrices(fresh, cfg)
  return {
    exists: false,
    address: address.toBase58(),
    fairYesBps: pricing.fairYesBps,
    basis: pricing.basis,
    yesPriceBps: yesPx,
    noPriceBps: noPx,
    marginBps: cfg.marginBps,
    cutoffTs: spec.cutoffTs,
    eventStart: spec.eventStart,
    eventEnd: spec.eventEnd,
    sourceLabel: t.sourceLabel,
    cutoffNote: t.cutoffNote,
    walletCap: usdc(cfg.walletPayoutCap),
    marketCap: usdc(cfg.marketCap),
  }
}

async function ensureRegionIxs(regionKey: number, day: number): Promise<TransactionInstruction[]> {
  const info = await rpc().getAccountInfo(regionDayPda(regionKey, day))
  return info ? [] : [initRegionDayIx(houseKey().publicKey, regionKey, day)]
}

async function betIxs(m: Pick<MarketAccount, 'address' | 'regionKey' | 'day'>, owner: PublicKey, side: number, amount: bigint, priceBps: number, positionExists: boolean) {
  const h = houseKey().publicKey
  const ixs: TransactionInstruction[] = [createAtaIdempotentIx(h, owner)]
  if (!positionExists) ixs.push(openPositionIx(h, m.address, owner))
  // Allow ~3% price drift between quote and landing.
  ixs.push(buyIx(m, owner, side, amount, Math.min(9_900, priceBps + 300)))
  return ixs
}

async function actionCreate(body: any) {
  const creator = pubkey(body.creator, 'creator')
  const { t, spec, hash, address, now } = await priceSpec(Number(body.templateId), body.values ?? {})
  if (await rpc().getAccountInfo(address)) {
    return { exists: true, address: address.toBase58() }
  }
  const cfg = await loadConfig()
  let pricing
  try { pricing = await t.price(spec, now) } catch (e: any) { throw new HttpError(422, e.message ?? 'Could not price this market') }

  const h = houseKey().publicKey
  const ixs: TransactionInstruction[] = [
    ...(await ensureRegionIxs(spec.regionKey, spec.day)),
    createMarketIx(h, creator, { ...spec, paramsHash: hash, fairYesBps: pricing.fairYesBps }),
  ]
  let firstBet: { side: string; usdc: number } | null = null
  if (body.side && body.usdc) {
    const side = sideOf(body.side)
    const amount = betBase(body.usdc)
    const fresh = { yesShares: 0n, noShares: 0n, houseFunding: cfg.marketCap, fairYesBps: pricing.fairYesBps }
    const [yesPx, noPx] = marketPrices(fresh, cfg)
    ixs.push(...(await betIxs({ address, regionKey: spec.regionKey, day: spec.day }, creator, side, amount, side === SIDE_YES ? yesPx : noPx, false)))
    firstBet = { side: side === SIDE_YES ? 'yes' : 'no', usdc: usdc(amount) }
  }
  return { exists: false, address: address.toBase58(), tx: await houseTx(ixs), fairYesBps: pricing.fairYesBps, firstBet }
}

async function actionBuy(body: any) {
  const owner = pubkey(body.owner, 'owner')
  const addr = pubkey(body.market, 'market')
  const side = sideOf(body.side)
  const amount = betBase(body.usdc)
  const [cfg, m] = await Promise.all([loadConfig(), loadMarket(addr)])
  if (m.status !== STATUS_OPEN) throw new HttpError(409, 'Market is settled')
  if (nowSec() >= m.cutoffTs) throw new HttpError(409, 'Trading is closed for this market')

  // Window markets (earthquake): if the event already happened, settle instead of selling.
  const t = templateById(m.templateId)
  if (t && m.cutoffTs === m.eventEnd) {
    const r = await t.resolve(specFromMarket(m), nowSec()).catch(() => null)
    if (r && r.outcome === 'yes') {
      await houseSend([resolveIx(houseKey().publicKey, addr, OUTCOME_YES)]).catch(() => {})
      throw new HttpError(409, `Already happened: ${r.detail}. Market settled YES.`)
    }
  }

  const [yesPx, noPx] = marketPrices(m, cfg)
  const posExists = !!(await rpc().getAccountInfo(positionPda(addr, owner)))
  const ixs = await betIxs(m, owner, side, amount, side === SIDE_YES ? yesPx : noPx, posExists)
  return { tx: await houseTx(ixs), priceBps: side === SIDE_YES ? yesPx : noPx }
}

async function actionClaim(body: any) {
  const owner = pubkey(body.owner, 'owner')
  const addr = pubkey(body.market, 'market')
  const ixs = [createAtaIdempotentIx(houseKey().publicKey, owner), claimIx(addr, owner)]
  return { tx: await houseTx(ixs) }
}

async function actionSend(body: any) {
  const raw = Buffer.from(String(body.tx ?? ''), 'base64')
  const tx = VersionedTransaction.deserialize(raw)
  // Only relay txs paid by the house for this program (no arbitrary relaying).
  const payer = tx.message.staticAccountKeys[0]
  if (!payer.equals(houseKey().publicKey)) throw new HttpError(400, 'Unexpected fee payer')
  const c = rpc()
  const sig = await c.sendRawTransaction(raw, { maxRetries: 3 })
  const bh = tx.message.recentBlockhash
  const { lastValidBlockHeight } = await c.getLatestBlockhash('confirmed')
  const res = await c.confirmTransaction({ signature: sig, blockhash: bh, lastValidBlockHeight }, 'confirmed')
  if (res.value.err) {
    const st = await c.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }).catch(() => null)
    throw new HttpError(400, friendlyError({ message: JSON.stringify(res.value.err), logs: st?.meta?.logMessages ?? [] }))
  }
  return { signature: sig }
}

async function actionFaucet(body: any) {
  const owner = pubkey(body.owner, 'owner')
  const h = houseKey()
  const bal = await rpc().getTokenAccountBalance(ataFor(owner)).catch(() => null)
  if (bal && Number(bal.value.uiAmount ?? 0) >= 10) throw new HttpError(429, 'You already have test USDC')
  // SPL Token MintTo (instruction 7): mint authority = house.
  const { TransactionInstruction } = await import('@solana/web3.js')
  const data = Buffer.alloc(9)
  data.writeUInt8(7, 0)
  data.writeBigUInt64LE(toBase(FAUCET_AMOUNT), 1)
  const mintTo = new TransactionInstruction({
    programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),
    keys: [
      { pubkey: mintKey(), isSigner: false, isWritable: true },
      { pubkey: ataFor(owner), isSigner: false, isWritable: true },
      { pubkey: h.publicKey, isSigner: true, isWritable: false },
    ],
    data,
  })
  const sig = await houseSend([createAtaIdempotentIx(h.publicKey, owner), mintTo])
  return { signature: sig, amount: FAUCET_AMOUNT }
}

const OUTCOME_CODE = { yes: OUTCOME_YES, no: OUTCOME_NO, void: OUTCOME_VOID } as const

async function resolveOne(m: MarketAccount, cfg: ConfigAccount, force?: 'yes' | 'no') {
  const h = houseKey().publicKey
  if (force) {
    const sig = await houseSend([resolveIx(h, m.address, OUTCOME_CODE[force])])
    return { market: m.address.toBase58(), outcome: force, detail: 'Test settle', signature: sig }
  }
  const t = templateById(m.templateId)
  if (!t) return { market: m.address.toBase58(), outcome: 'pending', detail: 'Unknown template' }
  const r = await t.resolve(specFromMarket(m), nowSec())
  if (r.outcome === 'pending') return { market: m.address.toBase58(), ...r }
  const sig = await houseSend([resolveIx(h, m.address, OUTCOME_CODE[r.outcome])])
  // Return unused house collateral; winners' payouts stay in the vault until claimed.
  await houseSend([sweepIx(h, m.address)]).catch(() => {})
  void cfg
  return { market: m.address.toBase58(), ...r, signature: sig }
}

async function actionKeeper() {
  const [cfg, markets] = await Promise.all([loadConfig(), allMarkets()])
  const now = nowSec()
  const results: any[] = []
  for (const m of markets) {
    if (m.status !== STATUS_OPEN) continue
    const t = templateById(m.templateId)
    if (!t) continue
    try {
      const windowMarket = m.cutoffTs === m.eventEnd
      if (now >= m.eventEnd || windowMarket) {
        const r = await resolveOne(m, cfg)
        if (r.outcome !== 'pending' || now >= m.eventEnd) { results.push(r); continue }
      }
      // Refresh the fair price while still trading and inside the forecast window.
      if (now < m.cutoffTs && m.eventStart - now <= 14 * 86_400) {
        const p = await t.price(specFromMarket(m), now)
        if (Math.abs(p.fairYesBps - m.fairYesBps) >= 200) {
          const sig = await houseSend([updateFairProbIx(houseKey().publicKey, m.address, p.fairYesBps)])
          results.push({ market: m.address.toBase58(), refreshed: p.fairYesBps, signature: sig })
        }
      }
    } catch (e: any) {
      results.push({ market: m.address.toBase58(), error: friendlyError(e) })
    }
  }
  return { checked: markets.length, results }
}

async function actionResolve(body: any) {
  const addr = pubkey(body.market, 'market')
  const [cfg, m] = await Promise.all([loadConfig(), loadMarket(addr)])
  if (m.status !== STATUS_OPEN) return { market: addr.toBase58(), outcome: ['none', 'yes', 'no', 'void'][m.outcome], already: true }
  if (body.force) {
    const testKey = process.env.MADLIB_TEST_KEY?.trim()
    if (!testKey || body.key !== testKey) throw new HttpError(403, 'Test settle is disabled')
    if (!cfg.allowEarlyResolve) throw new HttpError(409, 'Program config does not allow early settle')
    const f = String(body.force).toLowerCase()
    if (f !== 'yes' && f !== 'no') throw new HttpError(400, 'force must be yes or no')
    return resolveOne(m, cfg, f)
  }
  return resolveOne(m, cfg)
}

// ───────────────────────────── handler ─────────────────────────────

export default async function handler(req: any, res: any) {
  res.setHeader('cache-control', 'no-store')
  if (req.method === 'OPTIONS') { res.status(204).end(); return }
  const action = String(req.query?.action ?? '')
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  try {
    let out: unknown
    switch (action) {
      case 'markets': out = await actionMarkets(req.query ?? {}); break
      case 'quote': out = await actionQuote(body); break
      case 'create': out = await actionCreate(body); break
      case 'buy': out = await actionBuy(body); break
      case 'claim': out = await actionClaim(body); break
      case 'send': out = await actionSend(body); break
      case 'faucet': out = await actionFaucet(body); break
      case 'keeper': out = await actionKeeper(); break
      case 'resolve': out = await actionResolve(body); break
      default: throw new HttpError(404, 'Unknown action')
    }
    res.status(200).json(out)
  } catch (e: any) {
    const status = e instanceof HttpError ? e.status : 500
    res.status(status).json({ error: e instanceof HttpError ? e.message : friendlyError(e) })
  }
}
