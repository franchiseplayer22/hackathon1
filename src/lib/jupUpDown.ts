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
  { name: string; binanceSymbol?: string; hlCoin: string; chainlinkSymbol: string; decimals: number }
> = {
  SOL:  { name: 'Solana',      binanceSymbol: 'SOLUSDT',  hlCoin: 'SOL',  chainlinkSymbol: 'sol/usd',  decimals: 2 },
  BTC:  { name: 'Bitcoin',     binanceSymbol: 'BTCUSDT',  hlCoin: 'BTC',  chainlinkSymbol: 'btc/usd',  decimals: 2 },
  ETH:  { name: 'Ethereum',    binanceSymbol: 'ETHUSDT',  hlCoin: 'ETH',  chainlinkSymbol: 'eth/usd',  decimals: 2 },
  HYPE: { name: 'Hyperliquid',                            hlCoin: 'HYPE', chainlinkSymbol: 'hype/usd', decimals: 3 },
  BNB:  { name: 'BNB',         binanceSymbol: 'BNBUSDT',  hlCoin: 'BNB',  chainlinkSymbol: 'bnb/usd',  decimals: 2 },
  XRP:  { name: 'XRP',         binanceSymbol: 'XRPUSDT',  hlCoin: 'XRP',  chainlinkSymbol: 'xrp/usd',  decimals: 4 },
  DOGE: { name: 'Dogecoin',    binanceSymbol: 'DOGEUSDT', hlCoin: 'DOGE', chainlinkSymbol: 'doge/usd', decimals: 5 },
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

export type UpDownChartInterval = '1s' | '1m' | '5m' | '15m' | '1h' | '4h' | '1d'

export const UPDOWN_CHART_INTERVALS: Array<{ id: UpDownChartInterval; label: string; sec: number }> = [
  { id: '1s',  label: '1s',  sec: 1 },
  { id: '1m',  label: '1m',  sec: 60 },
  { id: '5m',  label: '5m',  sec: 300 },
  { id: '15m', label: '15m', sec: 900 },
  { id: '1h',  label: '1h',  sec: 3600 },
  { id: '4h',  label: '4h',  sec: 14400 },
  { id: '1d',  label: '1d',  sec: 86400 },
]

export interface UpDownCandle {
  /** Unix timestamp in seconds. */
  t: number
  o: number
  h: number
  l: number
  c: number
}

const CHART_IV_MS: Record<UpDownChartInterval, number> = {
  '1s': 1_000,
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
}

const CHART_IV_LIMIT: Record<UpDownChartInterval, number> = {
  '1s': 240,
  '1m': 140,
  '5m': 120,
  '15m': 110,
  '1h': 96,
  '4h': 84,
  '1d': 72,
}

/**
 * Fetches OHLC candles for any independent Up/Down chart interval (1s, 1m, 5m, 15m, 1h, 4h, 1d).
 * Uses Binance native 1s..1d klines for SOL/BTC/ETH/BNB/XRP/DOGE and Hyperliquid candleSnapshot for HYPE/fallback.
 */
export async function fetchUpDownCandles(
  coin: UpDownCoin,
  interval: UpDownChartInterval,
  signal?: AbortSignal,
): Promise<UpDownCandle[]> {
  const meta = UPDOWN_COIN_META[coin]
  const limit = CHART_IV_LIMIT[interval]

  if (meta.binanceSymbol) {
    try {
      const url = `${BINANCE_DATA_API}/klines?symbol=${meta.binanceSymbol}&interval=${interval}&limit=${limit}`
      const res = await fetch(url, { signal })
      if (res.ok) {
        const arr = (await res.json()) as unknown[][]
        if (Array.isArray(arr) && arr.length > 0) {
          const parsed = arr
            .map((r) => ({
              t: Math.floor(Number(r[0]) / 1000),
              o: parseFloat(String(r[1])),
              h: parseFloat(String(r[2])),
              l: parseFloat(String(r[3])),
              c: parseFloat(String(r[4])),
            }))
            .filter((k) => Number.isFinite(k.t) && Number.isFinite(k.c) && k.c > 0)
          if (parsed.length > 0) return parsed
        }
      }
    } catch {
      // Fall through to Hyperliquid
    }
  }

  // Hyperliquid fallback (also primary for HYPE): HL supports 1m..1d natively; for 1s we synthesize smooth 1s bars from recent 1m closes
  try {
    const hlInterval = interval === '1s' ? '1m' : interval
    const nowMs = Date.now()
    const lookbackMs = interval === '1s' ? 8 * 60_000 : CHART_IV_MS[interval] * limit
    const res = await fetch(HL_INFO_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'candleSnapshot',
        req: {
          coin: meta.hlCoin,
          interval: hlInterval,
          startTime: Math.max(0, nowMs - lookbackMs),
          endTime: nowMs,
        },
      }),
      signal,
    })
    if (res.ok) {
      const arr = (await res.json()) as Array<{ t: number; o: string; h: string; l: string; c: string }>
      if (Array.isArray(arr) && arr.length > 0) {
        const raw = arr
          .map((k) => ({
            t: Math.floor(Number(k.t) / 1000),
            o: parseFloat(k.o),
            h: parseFloat(k.h),
            l: parseFloat(k.l),
            c: parseFloat(k.c),
          }))
          .filter((k) => Number.isFinite(k.t) && Number.isFinite(k.c) && k.c > 0)

        if (interval !== '1s' || raw.length < 2) return raw

        // Expand recent 1m bars into smooth 1s seed bars so HYPE 1s mode starts filled with 180s of smooth data
        const out: UpDownCandle[] = []
        const tail = raw.slice(-4)
        for (let i = 0; i < tail.length - 1; i++) {
          const a = tail[i]
          const b = tail[i + 1]
          const dt = Math.max(1, Math.min(60, b.t - a.t))
          for (let s = 0; s < dt; s++) {
            const frac = s / dt
            const p = a.c + (b.c - a.c) * frac
            out.push({ t: a.t + s, o: p, h: p, l: p, c: p })
          }
        }
        const last = tail[tail.length - 1]
        out.push({ t: last.t, o: last.c, h: last.c, l: last.c, c: last.c })
        return out
      }
    }
  } catch {
    // Non-fatal
  }

  return []
}

/** Fetches the exact opening "Price to Beat" at windowStartMs. */
export async function fetchPriceToBeat(
  coin: UpDownCoin,
  windowStartMs: number,
  signal?: AbortSignal,
): Promise<number | null> {
  if (Date.now() < windowStartMs) return null
  const meta = UPDOWN_COIN_META[coin]

  if (meta.binanceSymbol) {
    try {
      const url = `${BINANCE_DATA_API}/klines?symbol=${meta.binanceSymbol}&interval=1m&startTime=${Math.floor(windowStartMs)}&limit=3`
      const res = await fetch(url, { signal })
      if (res.ok) {
        const arr = (await res.json()) as unknown[][]
        if (Array.isArray(arr) && arr.length > 0) {
          const openPx = parseFloat(String(arr[0][1]))
          if (Number.isFinite(openPx) && openPx > 0) return openPx
        }
      }
    } catch {
      // Fall through to Hyperliquid
    }
  }

  try {
    const res = await fetch(HL_INFO_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'candleSnapshot',
        req: {
          coin: meta.hlCoin,
          interval: '1m',
          startTime: Math.floor(windowStartMs),
          endTime: Math.min(Date.now(), Math.floor(windowStartMs) + 5 * 60_000),
        },
      }),
      signal,
    })
    if (res.ok) {
      const arr = (await res.json()) as Array<{ o: string }>
      if (Array.isArray(arr) && arr.length > 0) {
        const openPx = parseFloat(arr[0].o)
        if (Number.isFinite(openPx) && openPx > 0) return openPx
      }
    }
  } catch {
    // Non-fatal
  }
  return null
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
