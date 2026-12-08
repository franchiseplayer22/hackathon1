/**
 * Jupiter Prediction Market API — Polymarket + Kalshi liquidity, traded on Solana.
 * Base: https://api.jup.ag/prediction/v1 (keyless works at a low rate; set VITE_JUP_API_KEY for more).
 *
 * Units: market prices (`buyYesPriceUsd` …) and position/order USD fields are micro-USD (1_000_000 = $1).
 * Order `depositAmount` is in the deposit mint's native units (USDC: 1_000_000 = $1).
 */
import type { MarketRef, PredPositionRef } from '@/constants/models'
import { USDC_MINT } from '@/lib/jupPerps'

const PROXY = (import.meta.env.VITE_JUP_PROXY_URL ?? '').trim()
const BASE = 'https://api.jup.ag/prediction/v1'
const WRITE_BASE = PROXY ? `${PROXY}/prediction/v1` : BASE
const API_KEY = (import.meta.env.VITE_JUP_API_KEY ?? '').trim()

/** Jupiter rejects buys under $5. */
export const MIN_ORDER_USD = 5

const MICRO = 1_000_000
/** Book depth counts toward "available" only within this many dollars (5¢) of the best ask… */
const MAX_SLIPPAGE = 0.05
/** …and never above 99¢, where a winning contract returns ≤1%. */
const PRICE_CEILING = 0.99

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : 0
}
const micro = (v: unknown): number => num(v) / MICRO

/** Jupiter market/event ids are uppercase (POLY-559661, KXFOO-26DEC31-ABC). Legacy Polymarket slugs are lowercase. */
export function isJupMarketId(id: string | undefined | null): id is string {
  return !!id && /^[A-Z0-9][A-Z0-9_-]*$/.test(id)
}

async function readError(res: Response): Promise<string> {
  try {
    const j = await res.json()
    return j.message || j.error || `Jupiter prediction error ${res.status}`
  } catch {
    return `Jupiter prediction error ${res.status}`
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isWrite = init.method === 'POST' || init.method === 'PUT' || init.method === 'DELETE'
  const base = isWrite ? WRITE_BASE : BASE
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) }
  if (API_KEY && !isWrite) headers['x-api-key'] = API_KEY
  if (init.body) headers['content-type'] = 'application/json'
  const res = await fetch(`${base}${path}`, { ...init, headers })
  if (!res.ok) throw new Error(await readError(res))
  return res.json() as Promise<T>
}

// ───────────────────────────── Markets ─────────────────────────────

export interface PredTeam {
  name: string
  abbreviation: string
  imageUrl: string | null
  color: string | null
}

export interface PredMarket {
  marketId: string
  eventId: string
  provider: string
  title: string
  status: 'open' | 'closed' | 'cancelled'
  result: 'yes' | 'no' | null
  closeTime: number | null
  imageUrl: string | null
  outcomes: string[]
  rules: string
  /** Prices in USD (0–1). */
  buyYes: number
  buyNo: number
  sellYes: number
  sellNo: number
  volume: number
  /** Polymarket YES CLOB token ID when available (used for live historical charts). */
  clobTokenId: string | null
  isTeamMarket: boolean
  team: PredTeam | null
}

export interface SportsMarketGroup {
  name: string
  category?: string
  markets: PredMarket[]
}

export interface PredEvent {
  eventId: string
  slug: string
  title: string
  subtitle: string
  category: string
  subcategory: string
  league: string
  beginAt: number | null
  imageUrl: string | null
  closeTime: string | null
  isLive: boolean
  volumeUsd: number
  markets: PredMarket[]
  sportsMarketGroups: SportsMarketGroup[]
}

function parseTeam(raw: any): PredTeam | null {
  if (!raw || typeof raw !== 'object') return null
  const name = String(raw.name ?? '').trim()
  const abbreviation = String(raw.abbreviation ?? '').trim()
  if (!name && !abbreviation) return null
  return {
    name: name || abbreviation.toUpperCase(),
    abbreviation: (abbreviation || name.slice(0, 3)).toUpperCase(),
    imageUrl: raw.imageUrl ? String(raw.imageUrl) : null,
    color: raw.color ? String(raw.color) : null,
  }
}

function parseMarket(r: any, eventId?: string): PredMarket {
  const p = r.pricing ?? {}
  const team = parseTeam(r.team)
  return {
    marketId: String(r.marketId),
    eventId: String(r.eventId ?? eventId ?? ''),
    provider: String(r.provider ?? ''),
    title: String(r.title ?? ''),
    status: r.status === 'closed' || r.status === 'cancelled' ? r.status : 'open',
    result: r.result === 'yes' || r.result === 'no' ? r.result : null,
    closeTime: r.closeTime ? num(r.closeTime) : null,
    imageUrl: r.imageUrl || team?.imageUrl || null,
    outcomes: Array.isArray(r.outcomes) && r.outcomes.length === 2 ? r.outcomes : ['Yes', 'No'],
    rules: [r.rulesPrimary, r.rulesSecondary].filter(Boolean).join('\n\n'),
    buyYes: micro(p.buyYesPriceUsd),
    buyNo: micro(p.buyNoPriceUsd),
    sellYes: micro(p.sellYesPriceUsd),
    sellNo: micro(p.sellNoPriceUsd),
    volume: num(p.volume),
    clobTokenId: Array.isArray(r.clobTokenIds) && r.clobTokenIds[0] ? String(r.clobTokenIds[0]) : null,
    isTeamMarket: Boolean(r.isTeamMarket || team),
    team,
  }
}

function parseSportsMarketGroups(raw: unknown, eventId: string): SportsMarketGroup[] {
  if (!Array.isArray(raw)) return []
  const out: SportsMarketGroup[] = []
  for (const g of raw) {
    if (!g || typeof g !== 'object') continue
    const name = String((g as any).name ?? (g as any).title ?? (g as any).groupName ?? '').trim()
    const mktsRaw = Array.isArray((g as any).markets) ? (g as any).markets : []
    const markets = mktsRaw.map((x: any) => parseMarket(x, eventId))
    if (name && markets.length > 0) {
      out.push({
        name,
        category: (g as any).category ? String((g as any).category) : undefined,
        markets,
      })
    }
  }
  return out
}

function parseEvent(r: any): PredEvent {
  const m = r.metadata ?? {}
  const eventId = String(r.eventId)
  return {
    eventId,
    slug: String(m.slug ?? ''),
    title: String(m.title ?? ''),
    subtitle: String(m.subtitle ?? ''),
    category: String(r.category ?? ''),
    subcategory: String(r.subcategory ?? ''),
    league: String(m.league ?? r.subcategory ?? ''),
    beginAt: r.beginAt ? num(r.beginAt) : null,
    imageUrl: m.imageUrl || null,
    closeTime: m.closeTime ?? null,
    isLive: Boolean(r.isLive || m.isLive),
    volumeUsd: micro(r.volumeUsd),
    markets: Array.isArray(r.markets) ? r.markets.map((x: any) => parseMarket(x, eventId)) : [],
    sportsMarketGroups: parseSportsMarketGroups(r.sportsMarketGroups, eventId),
  }
}

/** True when an event is a head-to-head sports/esports matchup (not a 30-team futures market). */
export function isSportsMatchupEvent(ev: PredEvent | null | undefined): boolean {
  if (!ev) return false
  const cat = ev.category.toLowerCase()
  if (cat !== 'sports' && cat !== 'esports') return false
  const teamMkts = ev.markets.filter((m) => m.isTeamMarket)
  if (teamMkts.length >= 2) return true
  if (/\b(vs\.?|at|@)\b/i.test(ev.title) && ev.markets.length >= 2 && ev.markets.length <= 3) return true
  return false
}

/** Implied YES probability: midpoint of the YES bid/ask, falling back to whichever side exists. */
export function yesProbability(m: Pick<PredMarket, 'buyYes' | 'sellYes'>): number {
  if (m.buyYes > 0 && m.sellYes > 0) return (m.buyYes + m.sellYes) / 2
  return m.buyYes || m.sellYes || 0.5
}

export type PredCategory = 'all' | 'crypto' | 'sports' | 'politics' | 'esports' | 'culture' | 'economics' | 'tech'

export async function fetchEvents(opts: {
  category?: PredCategory
  filter?: 'new' | 'live' | 'trending' | 'upcoming'
  provider?: 'polymarket' | 'kalshi'
  start?: number
  end?: number
} = {}, signal?: AbortSignal): Promise<PredEvent[]> {
  const q = new URLSearchParams({ includeMarkets: 'true', start: String(opts.start ?? 0), end: String(opts.end ?? 20) })
  if (opts.category && opts.category !== 'all') q.set('category', opts.category)
  if (opts.filter) q.set('filter', opts.filter)
  if (opts.provider) q.set('provider', opts.provider)
  const j = await call<{ data?: any[] }>(`/events?${q}`, { signal })
  return (j.data ?? []).map(parseEvent)
}

export async function searchEvents(query: string, limit = 20, signal?: AbortSignal): Promise<PredEvent[]> {
  const q = new URLSearchParams({ query: query.trim(), limit: String(limit), includeMarkets: 'true' })
  const j = await call<{ data?: any[] }>(`/events/search?${q}`, { signal })
  return (j.data ?? []).map(parseEvent)
}

const eventCache = new Map<string, Promise<PredEvent>>()

/** Event with its markets. Cached for the session (titles/images don't change; use fetchMarket for fresh prices). */
export function fetchEvent(eventId: string): Promise<PredEvent> {
  let p = eventCache.get(eventId)
  if (!p) {
    p = call<any>(`/events/${encodeURIComponent(eventId)}?includeMarkets=true`).then(parseEvent)
    p.catch(() => eventCache.delete(eventId))
    eventCache.set(eventId, p)
  }
  return p
}

export async function fetchMarket(marketId: string, signal?: AbortSignal): Promise<PredMarket> {
  return parseMarket(await call<any>(`/markets/${encodeURIComponent(marketId)}`, { signal }))
}

// ───────────────────────────── Price History / Charts ─────────────────────────────

export type ChartRange = '1H' | '6H' | '1D' | '1W' | '1M' | 'MAX'

export interface PricePoint {
  /** Unix timestamp in seconds. */
  t: number
  /** YES probability (0–1). */
  p: number
}

const PM_RANGE_PARAMS: Record<ChartRange, { interval: string; fidelity: number; windowSec: number }> = {
  '1H':  { interval: '1h',  fidelity: 1,   windowSec: 3600 },
  '6H':  { interval: '6h',  fidelity: 5,   windowSec: 6 * 3600 },
  '1D':  { interval: '1d',  fidelity: 15,  windowSec: 24 * 3600 },
  '1W':  { interval: '1w',  fidelity: 60,  windowSec: 7 * 24 * 3600 },
  '1M':  { interval: '1m',  fidelity: 240, windowSec: 30 * 24 * 3600 },
  'MAX': { interval: 'max', fidelity: 720, windowSec: 0 },
}

const historyCache = new Map<string, { at: number; points: PricePoint[] }>()

function downsample(pts: PricePoint[], maxPts = 120): PricePoint[] {
  if (pts.length <= maxPts) return pts
  const out: PricePoint[] = []
  const step = (pts.length - 1) / (maxPts - 1)
  for (let i = 0; i < maxPts; i++) {
    out.push(pts[Math.round(i * step)])
  }
  return out
}

/**
 * Fetches live historical YES probability points for a Jupiter Prediction market.
 * Uses Polymarket CLOB prices-history when a clobTokenId is present, falling back to
 * Jupiter's native `/forecast` endpoint (covers Kalshi + Polymarket).
 */
export async function fetchMarketHistory(
  market: Pick<PredMarket, 'marketId' | 'clobTokenId' | 'buyYes' | 'sellYes'>,
  range: ChartRange,
  signal?: AbortSignal,
): Promise<PricePoint[]> {
  const key = `${market.marketId}:${range}`
  const cached = historyCache.get(key)
  if (cached && Date.now() - cached.at < 60_000) return cached.points

  const cfg = PM_RANGE_PARAMS[range]
  let pts: PricePoint[] = []

  if (market.clobTokenId) {
    try {
      const q = new URLSearchParams({
        market: market.clobTokenId,
        interval: cfg.interval,
        fidelity: String(cfg.fidelity),
      })
      const res = await fetch(`https://clob.polymarket.com/prices-history?${q}`, { signal })
      if (res.ok) {
        const j = await res.json() as { history?: Array<{ t?: number; p?: number }> }
        if (Array.isArray(j.history)) {
          pts = j.history
            .filter((x) => typeof x.t === 'number' && typeof x.p === 'number' && Number.isFinite(x.p))
            .map((x) => ({ t: x.t!, p: Math.max(0, Math.min(1, x.p!)) }))
        }
      }
    } catch {
      // Fall through to Jupiter /forecast
    }
  }

  if (pts.length < 2) {
    try {
      const j = await call<{ forecast_history?: Array<{ end_period_ts?: number; numerical_forecast?: number; raw_numerical_forecast?: number }> }>(
        `/forecast?marketId=${encodeURIComponent(market.marketId)}`,
        { signal },
      )
      const raw = Array.isArray(j.forecast_history) ? j.forecast_history : []
      let mapped: PricePoint[] = raw
        .map((x) => {
          const t = num(x.end_period_ts)
          const rawP = num(x.numerical_forecast ?? x.raw_numerical_forecast)
          const p = rawP > 1 ? rawP / 100 : rawP
          return { t, p: Math.max(0, Math.min(1, p)) }
        })
        .filter((x) => x.t > 0 && Number.isFinite(x.p))
        .sort((a, b) => a.t - b.t)

      if (cfg.windowSec > 0 && mapped.length > 2) {
        const cutoff = mapped[mapped.length - 1].t - cfg.windowSec
        const windowed = mapped.filter((x) => x.t >= cutoff)
        if (windowed.length >= 2) mapped = windowed
      }
      pts = mapped
    } catch {
      // Leave empty if unavailable
    }
  }

  const liveP = yesProbability(market)
  const nowSec = Math.floor(Date.now() / 1000)
  if (pts.length > 0) {
    const last = pts[pts.length - 1]
    if (nowSec - last.t > 30 || Math.abs(last.p - liveP) > 0.002) {
      pts = [...pts, { t: Math.max(nowSec, last.t + 1), p: liveP }]
    }
  }

  const finalPts = downsample(pts, 120)
  if (finalPts.length >= 2) {
    historyCache.set(key, { at: Date.now(), points: finalPts })
  }
  return finalPts
}

// ───────────────────────────── Orderbook & Liquidity ─────────────────────────────

export interface BookLevel {
  /** Price per contract in USD (0.01–0.99). */
  price: number
  /** Number of contracts available at this price. */
  size: number
}

export interface PredOrderbook {
  /** YES bids sorted descending by price (best bid first). */
  yesBids: BookLevel[]
  /** NO bids sorted descending by price (best bid first). */
  noBids: BookLevel[]
}

export interface BuyLiquidityAnalysis {
  /** Total USD liquidity available to buy this side across the entire orderbook. */
  totalAvailableUsd: number
  /** USD of the requested order that can be filled. */
  filledUsd: number
  /** True when the book has less than MIN_ORDER_USD or cannot fill the requested amount. */
  insufficientLiquidity: boolean
  /** True when totalAvailableUsd < MIN_ORDER_USD (empty/dead book). */
  noLiquidity: boolean
  /** Best (cheapest) ask price on the book (0–1). */
  bestAskPx: number | null
  /** Volume-weighted average fill price for this order (0–1). */
  avgFillPx: number | null
  /** Deepest price level touched by this order (0–1). */
  worstFillPx: number | null
  /** Estimated contracts filled across the book for `amountUsd`. */
  estContracts: number
  /** Slippage vs best ask in cents (e.g. 3.5 = +3.5¢ worse than top of book). */
  slippageCents: number
  /** Slippage vs best ask in percent. */
  slippagePct: number
  /** True when book is thin (<$100) or price impact is high (>=3¢ or >=8%). */
  lowLiquidityWarning: boolean
}

function parseBookSide(raw: unknown, inDollars: boolean): BookLevel[] {
  if (!Array.isArray(raw)) return []
  const levels: BookLevel[] = []
  for (const entry of raw) {
    let rawPx = 0
    let size = 0
    if (Array.isArray(entry) && entry.length >= 2) {
      rawPx = num(entry[0])
      size = num(entry[1])
    } else if (entry && typeof entry === 'object') {
      rawPx = num((entry as any).price ?? (entry as any).px)
      size = num((entry as any).size ?? (entry as any).quantity ?? (entry as any).contracts)
    }
    if (rawPx <= 0 || size <= 0) continue
    // Normalize cents (1..99) or micro-USD to 0..1 USD
    const price = rawPx > 1000 ? rawPx / MICRO : !inDollars || rawPx >= 1 ? rawPx / 100 : rawPx
    if (price > 0 && price < 1) {
      levels.push({ price, size })
    }
  }
  // Best (highest) bid first
  levels.sort((a, b) => b.price - a.price)
  return levels
}

/** Fetches the live binary orderbook for a Jupiter Prediction market. */
export async function fetchOrderbook(marketId: string, signal?: AbortSignal): Promise<PredOrderbook | null> {
  try {
    const j = await call<any>(`/orderbook/${encodeURIComponent(marketId)}`, { signal })
    const root = j?.orderbook ?? j?.data ?? j
    if (!root || typeof root !== 'object') return null
    const hasYesDollars = Array.isArray(root.yes_dollars)
    const hasNoDollars = Array.isArray(root.no_dollars)
    return {
      yesBids: parseBookSide(hasYesDollars ? root.yes_dollars : root.yes ?? [], hasYesDollars),
      noBids: parseBookSide(hasNoDollars ? root.no_dollars : root.no ?? [], hasNoDollars),
    }
  } catch {
    return null
  }
}

/**
 * Walks the binary orderbook to compute exact available USD liquidity, average fill price,
 * and slippage for buying `amountUsd` of YES or NO.
 * Binary rule: buying YES hits NO bids at ask = (1 - noBid); buying NO hits YES bids at ask = (1 - yesBid).
 */
export function simulateBuyLiquidity(book: PredOrderbook, isYes: boolean, amountUsd: number): BuyLiquidityAnalysis {
  const oppositeBids = isYes ? book.noBids : book.yesBids
  // Convert opposite bids into asks sorted cheapest ask first
  const allAsks: BookLevel[] = oppositeBids
    .map((b) => ({ price: Math.max(0.001, Math.min(0.999, 1 - b.price)), size: b.size }))
    .sort((a, b) => a.price - b.price)

  // Only count depth a real buyer would take. Books carry huge resting bids at 0.1–1¢ (e.g. $9M+
  // of NO at 0.1¢ on a 98¢ YES market), which read as millions of "liquidity" but would fill at
  // 99.9¢ for a 0.1% return. Keep levels within MAX_SLIPPAGE of the best ask and at or below
  // PRICE_CEILING (unless the best ask itself is already above it).
  const ceiling = allAsks.length
    ? Math.min(allAsks[0].price + MAX_SLIPPAGE, Math.max(PRICE_CEILING, allAsks[0].price))
    : 0
  const asks = allAsks.filter((lvl) => lvl.price <= ceiling + 1e-9)

  let totalAvailableUsd = 0
  for (const lvl of asks) {
    totalAvailableUsd += lvl.price * lvl.size
  }

  if (asks.length === 0 || totalAvailableUsd < 0.01) {
    return {
      totalAvailableUsd: 0,
      filledUsd: 0,
      insufficientLiquidity: true,
      noLiquidity: true,
      bestAskPx: null,
      avgFillPx: null,
      worstFillPx: null,
      estContracts: 0,
      slippageCents: 0,
      slippagePct: 0,
      lowLiquidityWarning: true,
    }
  }

  let remainingUsd = Math.max(0, amountUsd)
  let filledUsd = 0
  let contracts = 0
  const bestAskPx = asks[0].price
  let worstFillPx = bestAskPx

  for (const lvl of asks) {
    if (remainingUsd <= 0.0001) break
    const lvlUsd = lvl.price * lvl.size
    const takeUsd = Math.min(remainingUsd, lvlUsd)
    contracts += takeUsd / lvl.price
    filledUsd += takeUsd
    remainingUsd -= takeUsd
    worstFillPx = lvl.price
  }

  const avgFillPx = contracts > 0 ? filledUsd / contracts : bestAskPx
  const slippageCents = Math.max(0, (avgFillPx - bestAskPx) * 100)
  const slippagePct = bestAskPx > 0 ? Math.max(0, ((avgFillPx - bestAskPx) / bestAskPx) * 100) : 0
  const noLiquidity = totalAvailableUsd < MIN_ORDER_USD
  const insufficientLiquidity = noLiquidity || (amountUsd > 0 && remainingUsd > 0.05)
  const lowLiquidityWarning =
    !insufficientLiquidity && (totalAvailableUsd < 100 || slippageCents >= 3 || slippagePct >= 8)

  return {
    totalAvailableUsd,
    filledUsd,
    insufficientLiquidity,
    noLiquidity,
    bestAskPx,
    avgFillPx,
    worstFillPx,
    estContracts: contracts,
    slippageCents,
    slippagePct,
    lowLiquidityWarning,
  }
}

const marketRefCache = new Map<string, { at: number; promise: Promise<MarketRef> }>()

/** Market + its event, mapped to the app's MarketRef (cached & deduplicated for 2 min). */
export function fetchMarketRef(marketId: string): Promise<MarketRef> {
  const cached = marketRefCache.get(marketId)
  if (cached && Date.now() - cached.at < 120_000) return cached.promise

  const load = async (): Promise<MarketRef> => {
    let market: PredMarket | null = null
    try {
      market = await fetchMarket(marketId)
    } catch {
      // Gentle single retry in case of keyless 429 burst
      await new Promise((r) => setTimeout(r, 350))
      try {
        market = await fetchMarket(marketId)
      } catch {
        // Fallback: id may be an eventId
        const ev = await fetchEvent(marketId)
        const ref = eventToMarketRef(ev)
        if (ref) return ref
        throw new Error(`Market ${marketId} unavailable`)
      }
    }
    const event = market.eventId ? await fetchEvent(market.eventId).catch(() => null) : null
    return toMarketRef(market, event)
  }

  const promise = load().catch((err) => {
    marketRefCache.delete(marketId)
    throw err
  })
  marketRefCache.set(marketId, { at: Date.now(), promise })
  return promise
}

const CATEGORY_LABEL: Record<string, string> = {
  crypto: 'Crypto', sports: 'Sports', politics: 'Politics', esports: 'Esports',
  culture: 'Culture', economics: 'Economics', tech: 'Tech',
}

/**
 * One tradable market as a MarketRef. In a multi-market event ("Democratic Nominee 2028" → "Jon Ossoff")
 * the question becomes "Event — Market" so the card reads on its own.
 */
export function toMarketRef(m: PredMarket, event?: PredEvent | null): MarketRef {
  const multi = !!event && event.markets.length > 1
  const eventTitle = event?.title || m.title
  const question = multi && m.title && m.title !== eventTitle ? `${eventTitle} — ${m.title}` : eventTitle
  return {
    id: m.marketId,
    slug: m.marketId,
    source: 'jup',
    eventId: m.eventId || event?.eventId,
    question,
    outcomes: m.outcomes,
    leadingProbability: yesProbability(m),
    yesPrice: m.buyYes,
    noPrice: m.buyNo,
    imageUrl: m.imageUrl || event?.imageUrl || undefined,
    isMulti: false,
    resolvedOutcome: m.result ? (m.result === 'yes' ? m.outcomes[0] : m.outcomes[1]) : undefined,
    category: event ? CATEGORY_LABEL[event.category] ?? event.category : undefined,
    volume: event?.volumeUsd,
    endDate: m.closeTime ? new Date(m.closeTime * 1000).toISOString() : event?.closeTime ?? undefined,
    closed: m.status !== 'open',
  }
}

/** A whole event as one card: binary events map to their market, multi-outcome events list the top submarkets. */
export function eventToMarketRef(e: PredEvent): MarketRef | null {
  const open = e.markets.filter((m) => m.status === 'open')
  if (open.length === 0) return null
  if (open.length === 1) return toMarketRef(open[0], e)
  const subs = [...open].sort((a, b) => yesProbability(b) - yesProbability(a))
  return {
    id: e.eventId,
    slug: subs[0].marketId,
    source: 'jup',
    eventId: e.eventId,
    question: e.title,
    outcomes: ['Yes', 'No'],
    imageUrl: e.imageUrl ?? undefined,
    isMulti: true,
    category: CATEGORY_LABEL[e.category] ?? e.category,
    volume: e.volumeUsd,
    endDate: e.closeTime ?? undefined,
    submarkets: subs.map((m) => ({ id: m.marketId, slug: m.marketId, label: m.title, probability: yesProbability(m) })),
  }
}

// ───────────────────────────── Positions ─────────────────────────────

export interface PredPosition {
  pubkey: string
  marketId: string
  eventId: string
  isYes: boolean
  contracts: number
  /** USD per contract (0–1). */
  avgPx: number
  markPx: number | null
  costUsd: number
  valueUsd: number
  pnlUsd: number
  pnlPct: number
  payoutUsd: number
  claimable: boolean
  claimed: boolean
  title: string
  eventTitle: string
  imageUrl: string | null
  openedAt: number
}

function parsePosition(r: any): PredPosition {
  const mm = r.marketMetadata ?? {}
  const em = r.eventMetadata ?? {}
  return {
    pubkey: String(r.pubkey),
    marketId: String(r.marketId ?? ''),
    eventId: String(r.eventId ?? em.eventId ?? ''),
    isYes: Boolean(r.isYes),
    contracts: r.contractsDecimal != null ? num(r.contractsDecimal) : micro(r.contractsMicro),
    avgPx: micro(r.avgPriceUsd),
    markPx: r.markPriceUsd != null ? micro(r.markPriceUsd) : null,
    costUsd: micro(r.totalCostUsd),
    valueUsd: micro(r.valueUsd),
    pnlUsd: micro(r.pnlUsdAfterFees ?? r.pnlUsd),
    pnlPct: num(r.pnlUsdAfterFeesPercent ?? r.pnlUsdPercent),
    payoutUsd: micro(r.payoutUsd),
    claimable: Boolean(r.claimable),
    claimed: Boolean(r.claimed),
    title: String(mm.title ?? ''),
    eventTitle: String(em.title ?? ''),
    imageUrl: mm.imageUrl || em.imageUrl || null,
    openedAt: num(r.openedAt) * 1000,
  }
}

export async function fetchPredPositions(ownerPubkey: string, signal?: AbortSignal): Promise<PredPosition[]> {
  const q = new URLSearchParams({ ownerPubkey })
  const j = await call<{ data?: any[] }>(`/positions?${q}`, { signal })
  return (j.data ?? []).map(parsePosition)
}

// ───────────────────────────── Trading ─────────────────────────────

export interface PredOrderQuote {
  contracts: number
  /** Worst-case fill price per contract (0–1). */
  maxPx: number
  feeUsd: number
  /** What the new contracts pay if the side wins. */
  payoutUsd: number
}

export interface BuiltPredTx {
  /** Base64 unsigned VersionedTransaction. */
  transaction: string
  /** Opaque — pass back to /execute unchanged. */
  context?: unknown
  quote: PredOrderQuote
}

function parseOrderResponse(j: any): BuiltPredTx {
  if (!j.transaction) throw new Error('Jupiter returned no transaction')
  const o = j.order ?? {}
  const contracts = o.contractsDecimal != null ? num(o.contractsDecimal) : micro(o.contractsMicro)
  return {
    transaction: j.transaction,
    context: j.execution?.context,
    quote: {
      contracts,
      maxPx: micro(o.maxBuyPriceUsd ?? o.minSellPriceUsd),
      feeUsd: micro(o.estimatedTotalFeeUsd),
      payoutUsd: o.payoutUsd != null ? micro(o.payoutUsd) : contracts,
    },
  }
}

/** Builds an unsigned buy order paid in USDC. */
export async function buildBuyOrder(p: {
  ownerPubkey: string
  marketId: string
  isYes: boolean
  amountUsd: number
}, signal?: AbortSignal): Promise<BuiltPredTx> {
  const j = await call<any>('/orders', {
    method: 'POST',
    signal,
    body: JSON.stringify({
      ownerPubkey: p.ownerPubkey,
      marketId: p.marketId,
      isYes: p.isYes,
      isBuy: true,
      depositAmount: String(Math.floor(p.amountUsd * MICRO)),
      depositMint: USDC_MINT,
    }),
  })
  return parseOrderResponse(j)
}

/** Builds an unsigned tx that sells every contract in a position (before resolution). */
export async function buildClosePosition(positionPubkey: string, ownerPubkey: string): Promise<BuiltPredTx> {
  const j = await call<any>(`/positions/${encodeURIComponent(positionPubkey)}`, {
    method: 'DELETE',
    body: JSON.stringify({ ownerPubkey }),
  })
  return parseOrderResponse(j)
}

/** Builds an unsigned claim tx for a winning, resolved position. Send it via RPC (no /execute context). */
export async function buildClaim(positionPubkey: string, ownerPubkey: string): Promise<{ transaction: string; payoutUsd: number }> {
  const j = await call<any>(`/positions/${encodeURIComponent(positionPubkey)}/claim`, {
    method: 'POST',
    body: JSON.stringify({ ownerPubkey }),
  })
  if (!j.transaction) throw new Error('Jupiter returned no transaction')
  return { transaction: j.transaction, payoutUsd: micro(j.position?.payoutAmountUsd) }
}

/** Submits a user-signed order/close tx through Jupiter. Returns the tx signature. */
export async function executePredTx(signedTxBase64: string, context?: unknown): Promise<string> {
  const j = await call<{ status: string; signature: string | null; error: string | null }>('/execute', {
    method: 'POST',
    body: JSON.stringify({ signedTransaction: signedTxBase64, ...(context !== undefined ? { context } : {}) }),
  })
  if (j.status !== 'Success' || !j.signature) throw new Error(j.error || 'Order failed')
  return j.signature
}

const SOLANA_RPC =
  (import.meta.env.VITE_SOLANA_RPC_URL ?? '').trim() ||
  (typeof window !== 'undefined' && !import.meta.env.DEV
    ? `${window.location.origin}/api/rpc`
    : 'https://solana-rpc.publicnode.com')

/** Claims have no /execute context, so they go straight to an RPC. Returns the tx signature. */
export async function sendSignedToRpc(signedTx: Uint8Array): Promise<string> {
  const { Connection } = await import('@solana/web3.js')
  const conn = new Connection(SOLANA_RPC, 'confirmed')
  return conn.sendRawTransaction(signedTx, { skipPreflight: true })
}

export function fmtCents(px: number): string {
  const c = px * 100
  if (c > 0 && c < 1) return '<1¢'
  if (c > 99 && c < 100) return '>99¢'
  return `${Math.round(c)}¢`
}

// ───────────────────────────── Post call stats ─────────────────────────────

export interface PredCallStats {
  sideLabel: string
  avgPx: number
  costUsd: number
  /** Live price while open; 1/0 once resolved; exit price if sold early. */
  exitPx: number
  valueUsd: number
  pnl: number
  pnlPct: number
  /** Still held on a live market (card shows "Position $X" + outcome odds). */
  open: boolean
  /** Market resolved and the called side won. */
  won: boolean | null
}

/** Everything a prediction post card shows, derived from the position + current market so numbers stay consistent. */
export function predCallStats(p: PredPositionRef, m?: MarketRef): PredCallStats {
  const outs = m?.outcomes?.length === 2 ? m.outcomes : ['Yes', 'No']
  const sideLabel = p.isYes ? outs[0] : outs[1]
  const costUsd = p.avgPx * p.contracts
  let exitPx = p.markPx
  let won: boolean | null = null
  if (m?.resolvedOutcome) {
    won = m.resolvedOutcome.trim().toLowerCase() === sideLabel.trim().toLowerCase()
    exitPx = won ? 1 : 0
  } else if (p.isOpen && m?.leadingProbability != null) {
    exitPx = p.isYes ? m.leadingProbability : 1 - m.leadingProbability
  }
  const valueUsd = exitPx * p.contracts
  const pnl = valueUsd - costUsd
  return {
    sideLabel, avgPx: p.avgPx, costUsd, exitPx, valueUsd, pnl,
    pnlPct: costUsd > 0 ? (pnl / costUsd) * 100 : 0,
    open: p.isOpen && !m?.resolvedOutcome,
    won,
  }
}
