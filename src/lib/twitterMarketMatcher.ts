import type { MarketRef } from '@/constants/models'
import type { JupCoin } from '@/lib/jupPerps'
import {
  fetchEvents,
  searchEvents,
  toMarketRef,
  eventToMarketRef,
  fetchMarketRef,
  type PredEvent,
  type PredCategory,
} from '@/lib/jupPredict'

export interface MatchedMarkets {
  market: MarketRef | null
  perpCoin: JupCoin | null
  score: number
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were',
  'will', 'have', 'has', 'had', 'not', 'but', 'you', 'your', 'they', 'their',
  'about', 'into', 'over', 'after', 'before', 'just', 'breaking', 'justin',
  'news', 'update', 'says', 'said', 'report', 'reports', 'according', 'more',
  'than', 'been', 'being', 'would', 'could', 'should', 'what', 'when', 'where',
  'who', 'why', 'how', 'all', 'any', 'out', 'new', 'now', 'today', 'year',
  'years', 'month', 'week', 'day', 'time', 'first', 'last', 'next', 'over',
  'under', 'most', 'very', 'also', 'here', 'there', 'only', 'still', 'back',
  'even', 'much', 'many', 'make', 'made', 'take', 'get', 'got', 'via', 'per',
])

// High-signal entity / alias expansions so tweets like "$BTC ETF" or "FOMC" match Jupiter event titles cleanly
const ALIAS_MAP: Record<string, string[]> = {
  btc: ['bitcoin', 'btc'],
  bitcoin: ['bitcoin', 'btc'],
  eth: ['ethereum', 'eth'],
  ethereum: ['ethereum', 'eth'],
  sol: ['solana', 'sol'],
  solana: ['solana', 'sol'],
  jup: ['solana', 'jupiter'],
  fed: ['fed', 'federal', 'reserve', 'rate', 'cut', 'fomc', 'powell'],
  fomc: ['fed', 'rate', 'cut', 'interest', 'powell'],
  powell: ['fed', 'powell', 'rate', 'cut'],
  cpi: ['inflation', 'cpi', 'fed', 'rate'],
  inflation: ['inflation', 'cpi', 'fed'],
  recession: ['recession', 'gdp', 'economy'],
  tariff: ['tariff', 'tariffs', 'trump', 'china', 'trade'],
  tariffs: ['tariff', 'tariffs', 'trump', 'china'],
  trump: ['trump', 'president', 'white', 'house', 'republican'],
  nvda: ['nvidia', 'ai', 'stock'],
  nvidia: ['nvidia', 'ai'],
  openai: ['openai', 'gpt', 'ai', 'chatgpt'],
  anthropic: ['anthropic', 'claude', 'ai'],
  claude: ['anthropic', 'claude', 'ai'],
  elon: ['musk', 'elon', 'tesla', 'spacex'],
  musk: ['musk', 'elon', 'tesla', 'spacex'],
  tsla: ['tesla', 'musk'],
  chiefs: ['chiefs', 'nfl', 'super', 'bowl', 'mahomes'],
  lakers: ['lakers', 'nba', 'lebron'],
  celtics: ['celtics', 'nba'],
  okc: ['thunder', 'okc', 'nba'],
  arsenal: ['arsenal', 'premier', 'league'],
  liverpool: ['liverpool', 'premier', 'league'],
  iran: ['iran', 'israel', 'ceasefire', 'middle', 'east', 'strike'],
  israel: ['israel', 'iran', 'gaza', 'ceasefire', 'lebanon', 'hezbollah'],
  lebanon: ['lebanon', 'beirut', 'israel', 'hezbollah', 'ceasefire'],
  beirut: ['beirut', 'lebanon', 'israel', 'hezbollah'],
  hezbollah: ['hezbollah', 'lebanon', 'beirut', 'israel'],
  gaza: ['gaza', 'israel', 'hamas', 'ceasefire'],
  hamas: ['hamas', 'gaza', 'israel', 'ceasefire'],
  ukraine: ['ukraine', 'russia', 'ceasefire', 'zelensky'],
  russia: ['russia', 'ukraine', 'putin', 'ceasefire'],
  oil: ['oil', 'crude', 'wti', 'brent', 'opec'],
  crude: ['crude', 'oil', 'wti', 'brent'],
  wti: ['wti', 'oil', 'crude'],
  gold: ['gold', 'xau'],
  xrp: ['xrp', 'ripple'],
  doge: ['doge', 'dogecoin'],
}

const HIGH_WEIGHT_ENTITIES = new Set([
  'bitcoin', 'btc', 'ethereum', 'eth', 'solana', 'sol', 'xrp', 'doge', 'dogecoin', 'bnb', 'sui',
  'trump', 'biden', 'vance', 'newsom', 'desantis', 'aoc', 'powell', 'fed', 'fomc', 'cpi', 'inflation',
  'recession', 'tariff', 'tariffs', 'gdp', 'shutdown', 'treasury', 'oil', 'crude', 'wti', 'gold',
  'openai', 'anthropic', 'claude', 'nvidia', 'nvda', 'tesla', 'tsla', 'spacex', 'apple', 'meta', 'google', 'tiktok',
  'iran', 'israel', 'lebanon', 'beirut', 'hezbollah', 'gaza', 'hamas', 'ukraine', 'russia', 'putin', 'zelensky',
  'china', 'taiwan', 'venezuela', 'greenland', 'ceasefire', 'senate', 'election', 'nato',
  'chiefs', 'mahomes', 'lakers', 'celtics', 'thunder', 'knicks', 'warriors', 'dodgers', 'yankees',
  'nba', 'nfl', 'mlb', 'nhl', 'ufc', 'f1', 'superbowl', 'arsenal', 'liverpool', 'madrid', 'barcelona',
  'etf', 'sec', 'coinbase', 'binance', 'microstrategy', 'rate', 'cut', 'oscar', 'oscars', 'grammy', 'gta',
])

const SPORTS_CATS = new Set(['sports', 'esports'])

function tokenize(text: string): string[] {
  const cleaned = text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^a-zA-Z0-9$\s-]/g, ' ')
    .toLowerCase()
  const raw = cleaned.split(/\s+/).filter(Boolean)
  const out: string[] = []
  for (const w of raw) {
    const t = w.replace(/^\$/, '').replace(/^-+|-+$/g, '')
    if (t.length < 2 || STOPWORDS.has(t)) continue
    out.push(t)
    const aliases = ALIAS_MAP[t]
    if (aliases) {
      for (const a of aliases) {
        if (a !== t) out.push(a)
      }
    }
  }
  return Array.from(new Set(out))
}

/** Detect if a tweet directly maps to one of Jupiter Perps' 3 live markets (SOL, ETH, BTC). */
export function detectPerpCoin(text: string): JupCoin | null {
  const s = text.toLowerCase()
  if (/(\$sol\b|\bsolana\b|\bsol-perp\b|\bjupiter\b|\bjlp\b|\bphantom\b|\bbonk\b)/.test(s)) return 'SOL'
  if (/(\$btc\b|\bbitcoin\b|\bbtc-perp\b|\bibit\b|\bsatoshi\b|\bmicrostrategy\b|\bstrategy\b.*btc)/.test(s)) return 'BTC'
  if (/(\$eth\b|\bethereum\b|\beth-perp\b|\bvitalik\b|\bether\b)/.test(s)) return 'ETH'
  return null
}

// ── Cached Jupiter Prediction Events Pool (5-minute TTL) ────────────────────

let poolCache: { at: number; events: PredEvent[] } | null = null
let poolInFlight: Promise<PredEvent[]> | null = null
const POOL_TTL_MS = 5 * 60 * 1000

export async function getJupPredictionPool(force = false): Promise<PredEvent[]> {
  if (!force && poolCache && Date.now() - poolCache.at < POOL_TTL_MS && poolCache.events.length > 0) {
    return poolCache.events
  }
  if (poolInFlight) return poolInFlight

  poolInFlight = (async () => {
    const categories: PredCategory[] = ['crypto', 'politics', 'economics', 'sports', 'tech']
    const results = await Promise.allSettled([
      fetchEvents({ filter: 'trending', start: 0, end: 30 }),
      fetchEvents({ filter: 'live', start: 0, end: 20 }),
      ...categories.map((category) => fetchEvents({ category, start: 0, end: 15 })),
    ])
    const byId = new Map<string, PredEvent>()
    for (const r of results) {
      if (r.status !== 'fulfilled') continue
      for (const ev of r.value) {
        const hasOpen = ev.markets.some((m) => m.status === 'open')
        if (!hasOpen) continue
        if (!byId.has(ev.eventId)) byId.set(ev.eventId, ev)
      }
    }
    const events = Array.from(byId.values())
    poolCache = { at: Date.now(), events }
    poolInFlight = null
    return events
  })()

  return poolInFlight
}

function scoreEvent(tweetTokens: string[], tweetCategory: string, ev: PredEvent): { score: number; market: MarketRef | null } {
  const openMarkets = ev.markets.filter((m) => m.status === 'open')
  if (openMarkets.length === 0) return { score: 0, market: null }

  const evCat = ev.category.toLowerCase()
  // Hard category firewall: never match non-sports/geopolitics/crypto tweets to sports or esports markets
  if (SPORTS_CATS.has(evCat) && tweetCategory !== 'sports') {
    return { score: 0, market: null }
  }
  if (tweetCategory === 'sports' && !SPORTS_CATS.has(evCat)) {
    return { score: 0, market: null }
  }

  const titleTokens = new Set(tokenize(`${ev.title} ${ev.subtitle}`))
  let baseScore = 0
  let matchedEntities = 0
  let matchedTokenCount = 0

  for (const tok of tweetTokens) {
    if (titleTokens.has(tok)) {
      const isEntity = HIGH_WEIGHT_ENTITIES.has(tok)
      baseScore += isEntity ? 3.2 : 1.4
      matchedTokenCount++
      if (isEntity) matchedEntities++
    }
  }

  // Score individual submarkets too so multi-outcome events pick the exact right contract
  let bestSub = openMarkets[0]
  let bestSubScore = 0
  let bestSubEntities = 0
  for (const m of openMarkets) {
    const mTokens = new Set(tokenize(m.title))
    let s = 0
    let ents = 0
    for (const tok of tweetTokens) {
      if (mTokens.has(tok)) {
        const isEntity = HIGH_WEIGHT_ENTITIES.has(tok)
        s += isEntity ? 3.5 : 1.4
        if (isEntity) ents++
      }
    }
    if (s > bestSubScore) {
      bestSubScore = s
      bestSubEntities = ents
      bestSub = m
    }
  }

  // Require real semantic overlap: at least 1 high-signal entity OR 3 distinct overlapping tokens
  const totalEntities = matchedEntities + bestSubEntities
  if (totalEntities === 0 && matchedTokenCount < 3) {
    return { score: 0, market: null }
  }

  let total = baseScore + bestSubScore
  if (total <= 0) return { score: 0, market: null }

  // Category alignment bonus
  if (
    (tweetCategory === 'macro' && evCat === 'economics') ||
    tweetCategory === evCat
  ) {
    total += 1.0
  }

  if (ev.volumeUsd > 100_000) total += 0.3
  if (ev.volumeUsd > 1_000_000) total += 0.3
  if (totalEntities >= 2) total += 1.5

  const market =
    openMarkets.length === 1 || bestSubScore >= 2.8
      ? toMarketRef(bestSub, ev)
      : eventToMarketRef(ev)

  return { score: Math.round(total * 10) / 10, market }
}

/** Extracts a concise 2-4 word search query from a tweet for live Jupiter API search fallback. */
function buildSearchQuery(text: string): string {
  const toks = tokenize(text)
  const entities = toks.filter((t) => HIGH_WEIGHT_ENTITIES.has(t))
  if (entities.length > 0) return entities.slice(0, 3).join(' ')
  return toks.slice(0, 3).join(' ')
}

/**
 * Matches a single tweet to the best live Jupiter Prediction market + optional Jupiter Perp coin.
 * If `cachedMarketId` is provided from Supabase cache, hydrates it directly first.
 */
export async function matchTweetToJupiter(opts: {
  body: string
  category: string
  cachedMarketId?: string | null
  cachedPerpCoin?: string | null
  pool?: PredEvent[]
  allowRemoteSearch?: boolean
}): Promise<MatchedMarkets> {
  const perpCoin =
    opts.cachedPerpCoin === 'SOL' || opts.cachedPerpCoin === 'ETH' || opts.cachedPerpCoin === 'BTC'
      ? opts.cachedPerpCoin
      : detectPerpCoin(opts.body)

  // 1) If Supabase already cached an explicit LLM/manual Jupiter marketId, hydrate live odds directly.
  // Check the already-loaded Jupiter pool first (0 extra HTTP calls), then fall back to cached fetchMarketRef.
  if (opts.cachedMarketId) {
    if (opts.pool && opts.pool.length > 0) {
      for (const ev of opts.pool) {
        if (ev.eventId === opts.cachedMarketId) {
          const ref = eventToMarketRef(ev)
          if (ref) return { market: ref, perpCoin, score: 10 }
        }
        const hit = ev.markets.find((m) => m.marketId === opts.cachedMarketId)
        if (hit && hit.status === 'open') {
          return { market: toMarketRef(hit, ev), perpCoin, score: 10 }
        }
      }
    }
    try {
      const ref = await fetchMarketRef(opts.cachedMarketId)
      if (ref && !ref.closed) {
        return { market: ref, perpCoin, score: 10 }
      }
    } catch {
      // Fall through if cached market closed/missing
    }
  }

  const tokens = tokenize(opts.body)
  if (tokens.length === 0) return { market: null, perpCoin, score: 0 }

  // 2) Score against cached live Jupiter Prediction pool
  const pool = opts.pool ?? (await getJupPredictionPool().catch(() => []))
  let bestScore = 0
  let bestMarket: MarketRef | null = null

  for (const ev of pool) {
    const res = scoreEvent(tokens, opts.category, ev)
    if (res.market && res.score > bestScore) {
      bestScore = res.score
      bestMarket = res.market
    }
  }

  // 3) Remote Jupiter search fallback — ONLY accept if scoreEvent confirms genuine entity/topic overlap
  // (NEVER blindly attach searched[0] when nothing actually matched!)
  if (bestScore < 4.5 && opts.allowRemoteSearch) {
    const q = buildSearchQuery(opts.body)
    if (q.length >= 3) {
      try {
        const searched = await searchEvents(q, 8)
        for (const ev of searched) {
          const res = scoreEvent(tokens, opts.category, ev)
          if (res.market && res.score > bestScore) {
            bestScore = res.score
            bestMarket = res.market
          }
        }
      } catch {}
    }
  }

  // Strict confidence threshold so random tweets never get nonsensical matches
  if (bestScore < 4.2) {
    return { market: null, perpCoin, score: 0 }
  }

  return { market: bestMarket, perpCoin, score: bestScore }
}
