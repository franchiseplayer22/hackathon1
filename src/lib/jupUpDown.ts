/**
 * Live Jupiter Prediction Up/Down Markets engine.
 * Reads active & upcoming 5M / 15M / 1H / 4H / 1D crypto Up/Down rounds from
 * https://api.jup.ag/prediction/v1 and pairs them with live spot price series
 * + exact opening "Price to Beat" for Nexus-style terminal formatting.
 */
import { fetchEvents, yesProbability, type PredEvent, type PredMarket } from '@/lib/jupPredict'

export type UpDownCoin = 'SOL' | 'BTC' | 'ETH' | 'HYPE' | 'BNB' | 'XRP' | 'DOGE'
export type UpDownTf = '5m' | '15m' | '1h' | '4h' | '1d'

export const ALL_UPDOWN_COINS: UpDownCoin[] = ['SOL', 'BTC', 'ETH', 'HYPE', 'BNB', 'XRP', 'DOGE']
export const ALL_UPDOWN_TFS: UpDownTf[] = ['5m', '15m', '1h', '4h', '1d']

export const UPDOWN_TF_LABEL: Record<UpDownTf, string> = {
  '5m': '5M',
  '15m': '15M',
  '1h': '1H',
  '4h': '4H',
  '1d': '1D',
}

export const UPDOWN_TF_MS: Record<UpDownTf, number> = {
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  '1d': 24 * 60 * 60_000,
}

export const UPDOWN_COIN_META: Record<
  UpDownCoin,
  { name: string; binanceSymbol?: string; hlCoin: string; decimals: number }
> = {
  SOL:  { name: 'Solana',      binanceSymbol: 'SOLUSDT',  hlCoin: 'SOL',  decimals: 2 },
  BTC:  { name: 'Bitcoin',     binanceSymbol: 'BTCUSDT',  hlCoin: 'BTC',  decimals: 2 },
  ETH:  { name: 'Ethereum',    binanceSymbol: 'ETHUSDT',  hlCoin: 'ETH',  decimals: 2 },
  HYPE: { name: 'Hyperliquid',                            hlCoin: 'HYPE', decimals: 3 },
  BNB:  { name: 'BNB',         binanceSymbol: 'BNBUSDT',  hlCoin: 'BNB',  decimals: 2 },
  XRP:  { name: 'XRP',         binanceSymbol: 'XRPUSDT',  hlCoin: 'XRP',  decimals: 4 },
  DOGE: { name: 'Dogecoin',    binanceSymbol: 'DOGEUSDT', hlCoin: 'DOGE', decimals: 5 },
}

export function isUpDownCoin(s: string): s is UpDownCoin {
  return (ALL_UPDOWN_COINS as string[]).includes(s.toUpperCase())
}

export interface UpDownRound {
  eventId: string
  slug: string
  title: string
  coin: UpDownCoin
  timeframe: UpDownTf
  windowStartMs: number
  windowEndMs: number
  status: 'live' | 'upcoming' | 'ended'
  upMarket: PredMarket
  downMarket: PredMarket | null
  upPrice: number
  downPrice: number
  volumeUsd: number
}

export interface SpotPoint {
  /** Unix timestamp in ms. */
  t: number
  /** Spot price in USD. */
  p: number
}

const SLUG_RE = /^(btc|eth|sol|hype|bnb|xrp|doge)-updown-(5m|15m|1h|4h|1d)-(\d+)$/i

function parseRoundFromEvent(ev: PredEvent, nowMs: number): UpDownRound | null {
  const m = SLUG_RE.exec(ev.slug.trim())
  if (!m) return null
  const coin = m[1].toUpperCase() as UpDownCoin
  const timeframe = m[2].toLowerCase() as UpDownTf
  const startSec = parseInt(m[3], 10)
  if (!Number.isFinite(startSec) || startSec <= 0) return null

  const openMarkets = ev.markets.filter((mk) => mk.status === 'open')
  if (openMarkets.length === 0) return null

  const upMarket =
    openMarkets.find((mk) => mk.title.trim().toLowerCase() === 'up' || mk.marketId.endsWith('-0')) ??
    openMarkets[0]
  const downMarket =
    openMarkets.find((mk) => mk.marketId !== upMarket.marketId && (mk.title.trim().toLowerCase() === 'down' || mk.marketId.endsWith('-1'))) ??
    openMarkets.find((mk) => mk.marketId !== upMarket.marketId) ??
    null

  const windowStartMs = startSec * 1000
  const closeMs = upMarket.closeTime ? upMarket.closeTime * 1000 : windowStartMs + UPDOWN_TF_MS[timeframe]
  const windowEndMs = closeMs > windowStartMs ? closeMs : windowStartMs + UPDOWN_TF_MS[timeframe]

  const status: UpDownRound['status'] =
    nowMs >= windowEndMs ? 'ended' : nowMs >= windowStartMs ? 'live' : 'upcoming'

  const upPx = upMarket.buyYes > 0 ? upMarket.buyYes : yesProbability(upMarket)
  const downPx =
    downMarket && downMarket.buyYes > 0
      ? downMarket.buyYes
      : Math.max(0.01, Math.min(0.99, 1 - upPx))

  return {
    eventId: ev.eventId,
    slug: ev.slug,
    title: ev.title,
    coin,
    timeframe,
    windowStartMs,
    windowEndMs,
    status,
    upMarket,
    downMarket,
    upPrice: upPx,
    downPrice: downPx,
    volumeUsd: ev.volumeUsd || upMarket.volume + (downMarket?.volume ?? 0),
  }
}

/** Fetches live + upcoming + daily/hourly Up/Down rounds from Jupiter Prediction API. */
export async function fetchAllUpDownRounds(signal?: AbortSignal): Promise<UpDownRound[]> {
  const nowMs = Date.now()
  const [live, upcoming, fresh] = await Promise.all([
    fetchEvents({ category: 'crypto', filter: 'live', end: 60 }, signal).catch(() => [] as PredEvent[]),
    fetchEvents({ category: 'crypto', filter: 'upcoming', end: 80 }, signal).catch(() => [] as PredEvent[]),
    fetchEvents({ category: 'crypto', filter: 'new', end: 60 }, signal).catch(() => [] as PredEvent[]),
  ])

  const byId = new Map<string, UpDownRound>()
  for (const ev of [...live, ...upcoming, ...fresh]) {
    const r = parseRoundFromEvent(ev, nowMs)
    if (!r || r.status === 'ended') continue
    if (!byId.has(r.eventId)) byId.set(r.eventId, r)
  }

  return Array.from(byId.values()).sort((a, b) => a.windowStartMs - b.windowStartMs)
}

const BINANCE_DATA_API = 'https://data-api.binance.vision/api/v3'
const HL_INFO_URL = 'https://api.hyperliquid.xyz/info'

/** Fetches spot price history + exact opening "Price to Beat" at windowStartMs. */
export async function fetchUpDownSpotSeries(
  coin: UpDownCoin,
  timeframe: UpDownTf,
  windowStartMs: number,
  signal?: AbortSignal,
): Promise<{ points: SpotPoint[]; priceToBeat: number | null; livePrice: number | null }> {
  const meta = UPDOWN_COIN_META[coin]
  const nowMs = Date.now()

  // Pick a clean kline interval covering the round window + lead-in context
  const klineInterval =
    timeframe === '5m' ? '1m'
      : timeframe === '15m' ? '1m'
        : timeframe === '1h' ? '1m'
          : timeframe === '4h' ? '5m'
            : '15m'

  const lookbackMs =
    timeframe === '5m' ? 20 * 60_000
      : timeframe === '15m' ? 35 * 60_000
        : timeframe === '1h' ? 90 * 60_000
          : timeframe === '4h' ? 6 * 60 * 60_000
            : 26 * 60 * 60_000

  const startTime = Math.min(windowStartMs - 5 * 60_000, nowMs - lookbackMs)
  let rawKlines: Array<{ t: number; o: number; c: number }> = []

  if (meta.binanceSymbol) {
    try {
      const url = `${BINANCE_DATA_API}/klines?symbol=${meta.binanceSymbol}&interval=${klineInterval}&startTime=${Math.max(0, Math.floor(startTime))}&limit=180`
      const res = await fetch(url, { signal })
      if (res.ok) {
        const arr = (await res.json()) as unknown[][]
        if (Array.isArray(arr)) {
          rawKlines = arr
            .map((r) => ({
              t: Number(r[0]),
              o: parseFloat(String(r[1])),
              c: parseFloat(String(r[4])),
            }))
            .filter((k) => Number.isFinite(k.t) && Number.isFinite(k.c) && k.c > 0)
        }
      }
    } catch {
      // Fall through to Hyperliquid
    }
  }

  if (rawKlines.length === 0) {
    try {
      const res = await fetch(HL_INFO_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'candleSnapshot',
          req: {
            coin: meta.hlCoin,
            interval: klineInterval,
            startTime: Math.max(0, Math.floor(startTime)),
            endTime: nowMs,
          },
        }),
        signal,
      })
      if (res.ok) {
        const arr = (await res.json()) as Array<{ t: number; o: string; c: string }>
        if (Array.isArray(arr)) {
          rawKlines = arr
            .map((k) => ({
              t: Number(k.t),
              o: parseFloat(k.o),
              c: parseFloat(k.c),
            }))
            .filter((k) => Number.isFinite(k.t) && Number.isFinite(k.c) && k.c > 0)
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // Exact "Price to Beat": open of the candle at or immediately after windowStartMs
  let priceToBeat: number | null = null
  if (rawKlines.length > 0 && nowMs >= windowStartMs) {
    const exact = rawKlines.find((k) => k.t >= windowStartMs)
    priceToBeat = exact ? exact.o : rawKlines[rawKlines.length - 1].o
  }

  const points: SpotPoint[] = rawKlines.map((k) => ({ t: k.t, p: k.c }))
  const livePrice = points.length > 0 ? points[points.length - 1].p : null

  return { points, priceToBeat, livePrice }
}

/** Fast live spot price tick for real-time 1–2s updates. */
export async function fetchUpDownSpotTick(coin: UpDownCoin, signal?: AbortSignal): Promise<number | null> {
  const meta = UPDOWN_COIN_META[coin]
  if (meta.binanceSymbol) {
    try {
      const res = await fetch(`${BINANCE_DATA_API}/ticker/price?symbol=${meta.binanceSymbol}`, { signal })
      if (res.ok) {
        const j = (await res.json()) as { price?: string }
        const p = parseFloat(String(j.price ?? ''))
        if (Number.isFinite(p) && p > 0) return p
      }
    } catch {
      // Fall through
    }
  }
  try {
    const res = await fetch(HL_INFO_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'allMids' }),
      signal,
    })
    if (res.ok) {
      const mids = (await res.json()) as Record<string, string>
      const p = parseFloat(String(mids[meta.hlCoin] ?? ''))
      if (Number.isFinite(p) && p > 0) return p
    }
  } catch {
    // Non-fatal
  }
  return null
}

export function fmtUpDownSpot(px: number | null | undefined, coin: UpDownCoin): string {
  if (!px || !Number.isFinite(px)) return '—'
  const dec = UPDOWN_COIN_META[coin]?.decimals ?? 2
  return `$${px.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`
}

export function fmtRoundWindowLabel(startMs: number, endMs: number, tf: UpDownTf): string {
  const fmtTime = (ms: number) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms))
  if (tf === '1d') {
    const d = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      month: 'short',
      day: 'numeric',
    }).format(new Date(endMs))
    return `Daily · ${d} ET`
  }
  return `${fmtTime(startMs)} – ${fmtTime(endMs)} ET`
}

export function fmtCountdown(msLeft: number): string {
  const sec = Math.max(0, Math.floor(msLeft / 1000))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
