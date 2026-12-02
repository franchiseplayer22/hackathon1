// Up/Down perpetual rolling markets engine (ported & adapted from nexus/src/lib/updown)

const GAMMA = 'https://gamma-api.polymarket.com'
const HL_INFO = 'https://api.hyperliquid.xyz/info'
const BINANCE_KLINES = 'https://api.binance.com/api/v3/klines'

export type UpDownCoin = 'BTC' | 'ETH' | 'SOL' | 'XRP' | 'DOGE' | 'HYPE' | 'BNB'
export type UpDownSetType = '5min' | '15min' | 'hourly' | '4h' | 'daily'

export const UPDOWN_COINS: UpDownCoin[] = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'HYPE', 'BNB']
export const UPDOWN_SET_TYPES: UpDownSetType[] = ['5min', '15min', 'hourly', '4h', 'daily']

export const SET_TYPE_LABEL: Record<UpDownSetType, string> = {
  '5min': '5M',
  '15min': '15M',
  'hourly': '1H',
  '4h': '4H',
  'daily': '1D',
}

export const SET_DURATIONS_MS: Record<UpDownSetType, number> = {
  '5min': 5 * 60 * 1000,
  '15min': 15 * 60 * 1000,
  'hourly': 60 * 60 * 1000,
  '4h': 4 * 60 * 60 * 1000,
  'daily': 24 * 60 * 60 * 1000,
}

export interface UpDownAssetConfig {
  id: UpDownCoin
  name: string
  symbol: string
  displaySymbol: string
  slugFull: string
  slugAbbr: string
  hlCoin: string
  binanceSymbol: string
  chainlinkSymbol: string
  brandColor: string
  priceDecimals: number
  imageUrl: string
  searchKeywords: string[]
}

export const UPDOWN_ASSETS: Record<UpDownCoin, UpDownAssetConfig> = {
  BTC: {
    id: 'BTC',
    name: 'Bitcoin',
    symbol: 'BTC',
    displaySymbol: 'BTC/USD',
    slugFull: 'bitcoin',
    slugAbbr: 'btc',
    hlCoin: 'BTC',
    binanceSymbol: 'BTCUSDT',
    chainlinkSymbol: 'btc/usd',
    brandColor: '#F7931A',
    priceDecimals: 2,
    imageUrl: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/BTC+fullsize.png',
    searchKeywords: ['bitcoin', 'btc'],
  },
  ETH: {
    id: 'ETH',
    name: 'Ethereum',
    symbol: 'ETH',
    displaySymbol: 'ETH/USD',
    slugFull: 'ethereum',
    slugAbbr: 'eth',
    hlCoin: 'ETH',
    binanceSymbol: 'ETHUSDT',
    chainlinkSymbol: 'eth/usd',
    brandColor: '#627EEA',
    priceDecimals: 2,
    imageUrl: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/ETH+fullsize.jpg',
    searchKeywords: ['ethereum', 'eth'],
  },
  SOL: {
    id: 'SOL',
    name: 'Solana',
    symbol: 'SOL',
    displaySymbol: 'SOL/USD',
    slugFull: 'solana',
    slugAbbr: 'sol',
    hlCoin: 'SOL',
    binanceSymbol: 'SOLUSDT',
    chainlinkSymbol: 'sol/usd',
    brandColor: '#9945FF',
    priceDecimals: 2,
    imageUrl: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/SOL-logo.png',
    searchKeywords: ['solana', 'sol'],
  },
  XRP: {
    id: 'XRP',
    name: 'XRP',
    symbol: 'XRP',
    displaySymbol: 'XRP/USD',
    slugFull: 'xrp',
    slugAbbr: 'xrp',
    hlCoin: 'XRP',
    binanceSymbol: 'XRPUSDT',
    chainlinkSymbol: 'xrp/usd',
    brandColor: '#E4E4EC',
    priceDecimals: 4,
    imageUrl: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/XRP-logo.png',
    searchKeywords: ['xrp', 'ripple'],
  },
  DOGE: {
    id: 'DOGE',
    name: 'Dogecoin',
    symbol: 'DOGE',
    displaySymbol: 'DOGE/USD',
    slugFull: 'dogecoin',
    slugAbbr: 'doge',
    hlCoin: 'DOGE',
    binanceSymbol: 'DOGEUSDT',
    chainlinkSymbol: 'doge/usd',
    brandColor: '#C2A633',
    priceDecimals: 5,
    imageUrl: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/DOGE-logo.png',
    searchKeywords: ['dogecoin', 'doge'],
  },
  HYPE: {
    id: 'HYPE',
    name: 'Hyperliquid',
    symbol: 'HYPE',
    displaySymbol: 'HYPE/USD',
    slugFull: 'hyperliquid',
    slugAbbr: 'hype',
    hlCoin: 'HYPE',
    binanceSymbol: 'HYPEUSDT',
    chainlinkSymbol: 'hype/usd',
    brandColor: '#50E3C2',
    priceDecimals: 3,
    imageUrl: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/HYPE-logo.png',
    searchKeywords: ['hyperliquid', 'hype'],
  },
  BNB: {
    id: 'BNB',
    name: 'BNB',
    symbol: 'BNB',
    displaySymbol: 'BNB/USD',
    slugFull: 'bnb',
    slugAbbr: 'bnb',
    hlCoin: 'BNB',
    binanceSymbol: 'BNBUSDT',
    chainlinkSymbol: 'bnb/usd',
    brandColor: '#F3BA2F',
    priceDecimals: 2,
    imageUrl: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/BNB-logo.png',
    searchKeywords: ['bnb', 'binance'],
  },
}

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
] as const

const SHORT_TO_SET: Record<string, UpDownSetType> = {
  '5m': '5min',
  '15m': '15min',
  '4h': '4h',
}

function assetFromAbbr(abbr: string): UpDownCoin | null {
  const lower = abbr.toLowerCase()
  for (const cfg of Object.values(UPDOWN_ASSETS)) {
    if (cfg.slugAbbr === lower || cfg.id.toLowerCase() === lower) return cfg.id
  }
  return null
}

function assetFromFull(full: string): UpDownCoin | null {
  const lower = full.toLowerCase()
  for (const cfg of Object.values(UPDOWN_ASSETS)) {
    if (cfg.slugFull === lower || cfg.slugAbbr === lower) return cfg.id
  }
  return null
}

// ── Detection & Routing (prevents Up/Down markets from rendering as dead binaries or cluttering Search) ──

const ROUTE_RE = /^updown-([a-z]+)-(5min|15min|hourly|4h|daily)$/i
const SHORT_SLUG_RE = /^([a-z]+)-updown-(5m|15m|4h)-(\d+)$/i
const HOURLY_SLUG_RE = /^([a-z]+)-up-or-down-(\w+)-(\d+)(?:-(\d{4}))?-(\d+)(am|pm)-et$/i
const DAILY_SLUG_RE = /^([a-z]+)-up-or-down-on-(\w+)-(\d+)(?:-(\d{4}))?$/i

export interface ParsedUpDownRoute {
  coin: UpDownCoin
  setType: UpDownSetType
  windowStartMs?: number
}

export function isUpDownTitle(title: string): boolean {
  const check = title.length > 200 ? title.slice(0, 200) : title
  return /\bup\s+or\s+down\b/i.test(check) || /\bup\/down\b/i.test(check)
}

export function parseUpDownSlug(rawSlug: string): ParsedUpDownRoute | null {
  const slug = rawSlug.trim().replace(/^poly-/, '').replace(/^poly-event-/, '')

  const routeMatch = ROUTE_RE.exec(slug)
  if (routeMatch) {
    const coin = assetFromAbbr(routeMatch[1])
    if (coin) {
      return { coin, setType: routeMatch[2].toLowerCase() as UpDownSetType }
    }
  }

  const shortMatch = SHORT_SLUG_RE.exec(slug)
  if (shortMatch) {
    const coin = assetFromAbbr(shortMatch[1])
    const setType = SHORT_TO_SET[shortMatch[2].toLowerCase()]
    if (coin && setType) {
      return { coin, setType, windowStartMs: parseInt(shortMatch[3], 10) * 1000 }
    }
  }

  const hourlyMatch = HOURLY_SLUG_RE.exec(slug)
  if (hourlyMatch) {
    const coin = assetFromFull(hourlyMatch[1])
    if (coin) return { coin, setType: 'hourly' }
  }

  const dailyMatch = DAILY_SLUG_RE.exec(slug)
  if (dailyMatch) {
    const coin = assetFromFull(dailyMatch[1])
    if (coin) return { coin, setType: 'daily' }
  }

  return null
}

export function isUpDownSlug(slug: string): boolean {
  if (parseUpDownSlug(slug) !== null) return true
  return /up-or-down|updown-(5m|15m|4h)/i.test(slug)
}

export function makeUpDownRouteSlug(coin: UpDownCoin, setType: UpDownSetType = '5min'): string {
  return `updown-${coin.toLowerCase()}-${setType}`
}

// ── Timezone-Aware ET Window Generation (exact Polymarket boundaries) ──

function getETParts(timestamp: number): { year: number; month: number; day: number; hour: number; minute: number } {
  // Reliable cross-platform ET extraction using Intl.DateTimeFormat
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    })
    const parts = fmt.formatToParts(new Date(timestamp))
    const get = (t: string) => parseInt(parts.find(p => p.type === t)?.value ?? '0', 10)
    let hour = get('hour')
    if (hour === 24) hour = 0
    return {
      year: get('year'),
      month: get('month') - 1,
      day: get('day'),
      hour,
      minute: get('minute'),
    }
  } catch {
    // Fallback EST (-5h)
    const d = new Date(timestamp - 5 * 3_600_000)
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
    }
  }
}

function getETOffsetMs(timestamp: number): number {
  const p = getETParts(timestamp)
  const asUtc = Date.UTC(p.year, p.month, p.day, p.hour, p.minute, 0, 0)
  // Round timestamp down to minute to avoid second drift
  const roundedTs = Math.floor(timestamp / 60_000) * 60_000
  return asUtc - roundedTs
}

export function getWindowStart(setType: UpDownSetType, timestamp: number = Date.now()): number {
  const duration = SET_DURATIONS_MS[setType]

  // 4h windows align to midnight ET (Polymarket alignment)
  if (setType === '4h') {
    const etOffset = getETOffsetMs(timestamp)
    const etMs = timestamp + etOffset
    const aligned = Math.floor(etMs / duration) * duration
    return aligned - etOffset
  }

  // Daily windows align to noon ET (Polymarket daily resolve time)
  if (setType === 'daily') {
    const etOffset = getETOffsetMs(timestamp)
    const etMs = timestamp + etOffset
    const DAY_MS = 86_400_000
    const NOON_MS = 12 * 3_600_000
    const midnightET = Math.floor(etMs / DAY_MS) * DAY_MS
    let noonET = midnightET + NOON_MS
    if (noonET > etMs) noonET -= DAY_MS
    return noonET - etOffset
  }

  return Math.floor(timestamp / duration) * duration
}

export interface UpDownWindow {
  id: string
  coin: UpDownCoin
  setType: UpDownSetType
  windowStart: number
  windowEnd: number
  status: 'resolved' | 'active' | 'upcoming'
  polymarketSlug: string
}

export function buildPolymarketUpDownSlug(
  coin: UpDownCoin,
  setType: UpDownSetType,
  windowStart: number,
  includeYear = true,
): string {
  const cfg = UPDOWN_ASSETS[coin]
  if (!cfg) return ''

  if (setType === '5min') return `${cfg.slugAbbr}-updown-5m-${Math.floor(windowStart / 1000)}`
  if (setType === '15min') return `${cfg.slugAbbr}-updown-15m-${Math.floor(windowStart / 1000)}`
  if (setType === '4h') return `${cfg.slugAbbr}-updown-4h-${Math.floor(windowStart / 1000)}`

  if (setType === 'hourly') {
    const p = getETParts(windowStart)
    const month = MONTHS[p.month]
    const ampm = p.hour >= 12 ? 'pm' : 'am'
    let h12 = p.hour % 12
    if (h12 === 0) h12 = 12
    return includeYear
      ? `${cfg.slugFull}-up-or-down-${month}-${p.day}-${p.year}-${h12}${ampm}-et`
      : `${cfg.slugFull}-up-or-down-${month}-${p.day}-${h12}${ampm}-et`
  }

  if (setType === 'daily') {
    const windowEnd = windowStart + 24 * 3_600_000
    const p = getETParts(windowEnd)
    const month = MONTHS[p.month]
    return includeYear
      ? `${cfg.slugFull}-up-or-down-on-${month}-${p.day}-${p.year}`
      : `${cfg.slugFull}-up-or-down-on-${month}-${p.day}`
  }

  return ''
}

export function generateUpDownWindows(
  coin: UpDownCoin,
  setType: UpDownSetType,
  now: number = Date.now(),
  upcomingCount = 5,
): UpDownWindow[] {
  const duration = SET_DURATIONS_MS[setType]
  const activeStart = getWindowStart(setType, now)
  const list: UpDownWindow[] = []

  for (let i = 0; i <= upcomingCount; i++) {
    const ws = activeStart + i * duration
    const we = ws + duration
    list.push({
      id: `updown-${coin.toLowerCase()}-${setType}-${ws}`,
      coin,
      setType,
      windowStart: ws,
      windowEnd: we,
      status: i === 0 ? 'active' : 'upcoming',
      polymarketSlug: buildPolymarketUpDownSlug(coin, setType, ws, true),
    })
  }
  return list
}

export function formatWindowPillLabel(windowStart: number, setType: UpDownSetType): string {
  const windowEnd = windowStart + SET_DURATIONS_MS[setType]
  const start = new Date(windowStart)
  const end = new Date(windowEnd)

  if (setType === 'daily') {
    return end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  const opts: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: setType === 'hourly' ? undefined : '2-digit',
    hour12: true,
  }
  const s = start.toLocaleTimeString('en-US', opts).replace(/\s/g, '')
  const e = end.toLocaleTimeString('en-US', opts).replace(/\s/g, '')
  return `${s}–${e}`
}

export function formatCountdown(msRemaining: number): string {
  if (msRemaining <= 0) return '0:00'
  const totalSec = Math.floor(msRemaining / 1000)
  const hrs = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${mins}:${String(secs).padStart(2, '0')}`
}

// ── Live Polymarket Window Hydration + Price to Beat Resolution ──

export interface UpDownWindowMarketData {
  slug: string
  title: string
  conditionId?: string
  upTokenId?: string
  downTokenId?: string
  upPrice: number
  downPrice: number
  negRisk: boolean
  volume: number
  liquidity: number
  priceToBeat: number | null
  priceToBeatSource: 'metadata' | 'prev-window' | 'kline' | null
}

function parseJsonArr<T = string>(raw: unknown): T[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw as T[]
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function parseMetaNumber(rawMeta: unknown, key: 'priceToBeat' | 'finalPrice'): number | null {
  try {
    const obj = typeof rawMeta === 'string' ? JSON.parse(rawMeta) : rawMeta
    if (!obj || typeof obj !== 'object') return null
    const val = Number((obj as Record<string, unknown>)[key])
    return Number.isFinite(val) && val > 0 ? val : null
  } catch {
    return null
  }
}

async function fetchGammaEventBySlug(slug: string): Promise<any | null> {
  try {
    const res = await fetch(`${GAMMA}/events?slug=${encodeURIComponent(slug)}`)
    if (!res.ok) return null
    const list = await res.json()
    return Array.isArray(list) && list.length > 0 ? list[0] : null
  } catch {
    return null
  }
}

async function fetchOpenPriceFromCandle(
  coin: UpDownCoin,
  windowStart: number,
): Promise<number | null> {
  const cfg = UPDOWN_ASSETS[coin]
  // 1. Try Hyperliquid 1m candleSnapshot (works globally, no US geo-block)
  try {
    const res = await fetch(HL_INFO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'candleSnapshot',
        req: {
          coin: cfg.hlCoin,
          interval: '1m',
          startTime: windowStart - 60_000,
          endTime: windowStart + 120_000,
        },
      }),
    })
    if (res.ok) {
      const candles = await res.json()
      if (Array.isArray(candles) && candles.length > 0) {
        const match = candles.find((c: any) => Number(c.t) >= windowStart) ?? candles[candles.length - 1]
        const open = parseFloat(String(match.o))
        if (Number.isFinite(open) && open > 0) return open
      }
    }
  } catch {}

  // 2. Fallback to Binance spot kline
  try {
    const url = `${BINANCE_KLINES}?symbol=${cfg.binanceSymbol}&interval=1m&startTime=${windowStart}&limit=1`
    const res = await fetch(url)
    if (res.ok) {
      const rows = await res.json()
      if (Array.isArray(rows) && rows[0]?.[1]) {
        const open = parseFloat(rows[0][1])
        if (Number.isFinite(open) && open > 0) return open
      }
    }
  } catch {}

  return null
}

/**
 * Fetches live Polymarket Gamma event + CLOB tokenIds + Price to Beat for a specific Up/Down window.
 */
export async function fetchUpDownWindowMarket(
  coin: UpDownCoin,
  setType: UpDownSetType,
  windowStart: number,
): Promise<UpDownWindowMarketData | null> {
  const primarySlug = buildPolymarketUpDownSlug(coin, setType, windowStart, true)
  let ev = await fetchGammaEventBySlug(primarySlug)

  // Hourly & daily slugs occasionally omit the year on Polymarket
  if (!ev && (setType === 'hourly' || setType === 'daily')) {
    const altSlug = buildPolymarketUpDownSlug(coin, setType, windowStart, false)
    if (altSlug !== primarySlug) {
      ev = await fetchGammaEventBySlug(altSlug)
    }
  }

  const mkt = ev?.markets?.[0]
  const outcomes = parseJsonArr<string>(mkt?.outcomes)
  const probs = parseJsonArr<string | number>(mkt?.outcomePrices).map(Number)
  const tokens = parseJsonArr<string>(mkt?.clobTokenIds)

  // Map Up vs Down indices safely (Polymarket uses ["Up", "Down"] or ["Yes", "No"])
  let upIdx = outcomes.findIndex(o => /^(up|yes)$/i.test(o.trim()))
  let downIdx = outcomes.findIndex(o => /^(down|no)$/i.test(o.trim()))
  if (upIdx < 0) upIdx = 0
  if (downIdx < 0) downIdx = upIdx === 0 ? 1 : 0

  const upPrice = Number.isFinite(probs[upIdx]) ? probs[upIdx] : 0.5
  const downPrice = Number.isFinite(probs[downIdx]) ? probs[downIdx] : Math.max(0.01, 1 - upPrice)

  // Resolve Price to Beat (exact Nexus cascade: current metadata -> previous window finalPrice -> candle open)
  let priceToBeat =
    parseMetaNumber(ev?.eventMetadata, 'priceToBeat') ??
    parseMetaNumber(mkt?.eventMetadata, 'priceToBeat')
  let priceToBeatSource: UpDownWindowMarketData['priceToBeatSource'] =
    priceToBeat != null ? 'metadata' : null

  if (priceToBeat == null && windowStart <= Date.now()) {
    const prevStart = windowStart - SET_DURATIONS_MS[setType]
    const prevSlug = buildPolymarketUpDownSlug(coin, setType, prevStart, true)
    const prevEv = await fetchGammaEventBySlug(prevSlug)
    const prevFinal =
      parseMetaNumber(prevEv?.eventMetadata, 'finalPrice') ??
      parseMetaNumber(prevEv?.markets?.[0]?.eventMetadata, 'finalPrice')
    if (prevFinal != null) {
      priceToBeat = prevFinal
      priceToBeatSource = 'prev-window'
    }
  }

  if (priceToBeat == null && windowStart <= Date.now()) {
    const candleOpen = await fetchOpenPriceFromCandle(coin, windowStart)
    if (candleOpen != null) {
      priceToBeat = candleOpen
      priceToBeatSource = 'kline'
    }
  }

  return {
    slug: ev?.slug || primarySlug,
    title: ev?.title || `${UPDOWN_ASSETS[coin].name} Up or Down`,
    conditionId: mkt?.conditionId || mkt?.id,
    upTokenId: tokens[upIdx],
    downTokenId: tokens[downIdx],
    upPrice,
    downPrice,
    negRisk: Boolean(mkt?.negRisk),
    volume: Number(ev?.volume ?? mkt?.volumeNum ?? mkt?.volume ?? 0) || 0,
    liquidity: Number(ev?.liquidity ?? mkt?.liquidityNum ?? mkt?.liquidity ?? 0) || 0,
    priceToBeat,
    priceToBeatSource,
  }
}

// ── Past Results Bead Road (last N completed windows) ──

export interface PastBead {
  result: 'up' | 'down'
  openTime: number
  open: number
  close: number
}

const HL_INTERVAL_MAP: Record<UpDownSetType, string> = {
  '5min': '5m',
  '15min': '15m',
  'hourly': '1h',
  '4h': '4h',
  'daily': '1d',
}

export async function fetchUpDownPastResults(
  coin: UpDownCoin,
  setType: UpDownSetType,
  count = 18,
): Promise<PastBead[]> {
  const cfg = UPDOWN_ASSETS[coin]
  const dur = SET_DURATIONS_MS[setType]
  const activeStart = getWindowStart(setType, Date.now())
  const startTime = activeStart - count * dur

  // Use Hyperliquid candleSnapshot (global, no geo-block, exact match for all 7 coins including HYPE)
  try {
    const res = await fetch(HL_INFO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'candleSnapshot',
        req: {
          coin: cfg.hlCoin,
          interval: HL_INTERVAL_MAP[setType],
          startTime,
          endTime: activeStart - 1,
        },
      }),
    })
    if (res.ok) {
      const rows = await res.json()
      if (Array.isArray(rows) && rows.length > 0) {
        return rows
          .slice(-count)
          .map((c: any): PastBead => {
            const open = parseFloat(String(c.o))
            const close = parseFloat(String(c.c))
            return {
              result: close >= open ? 'up' : 'down',
              openTime: Number(c.t),
              open,
              close,
            }
          })
          .filter(b => Number.isFinite(b.open) && Number.isFinite(b.close))
      }
    }
  } catch {}

  return []
}
