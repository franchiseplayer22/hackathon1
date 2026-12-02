import type { MarketRef } from '@/constants/models'
import { filterPlaceholderItems } from '@/lib/placeholderDetector'
import {
  UPDOWN_ASSETS,
  UPDOWN_COINS,
  isUpDownSlug,
  isUpDownTitle,
  makeUpDownRouteSlug,
} from '@/lib/updown'

const GAMMA = 'https://gamma-api.polymarket.com'
const CLOB  = 'https://clob.polymarket.com'

interface GammaEventSummary {
  id?: string
  slug?: string
  title?: string
}

interface GammaTag {
  id?: string
  label?: string
  slug?: string
}

interface GammaMarket {
  id: string
  conditionId: string
  slug: string
  question: string
  description?: string
  image: string
  icon: string
  outcomes: string | string[]
  outcomePrices?: string | (string | number)[] | null
  clobTokenIds?: string | string[]
  active?: boolean
  closed?: boolean
  resolved?: boolean
  acceptingOrders?: boolean | null
  enableOrderBook?: boolean | null
  negRisk?: boolean
  resolvedOutcome?: string
  groupItemTitle?: string
  category?: string
  volumeNum?: number
  volume?: string | number
  volume24hr?: string | number
  endDate?: string
  gameStartTime?: string
  sportsMarketType?: string
  events?: GammaEventSummary[]
}

interface GammaEvent {
  id: string
  slug: string
  title: string
  description?: string
  image?: string
  icon?: string
  volume?: number
  volume24hr?: number
  endDate?: string
  startTime?: string
  gameStartTime?: string
  active?: boolean
  closed?: boolean
  markets?: GammaMarket[]
  tags?: GammaTag[]
}

export interface SportsMoneylineSide {
  name: string
  prob: number // 0..1
  tokenId?: string
}

export interface SportsMoneyline {
  marketSlug: string
  conditionId: string
  negRisk: boolean
  gameStartTime?: string
  teamA: SportsMoneylineSide
  teamB: SportsMoneylineSide
}

export interface SubmarketOption {
  id: string
  slug: string
  label: string
  probability: number   // 0..1
  yesTokenId?: string
  noTokenId?: string
  negRisk?: boolean
  isNo?: boolean
}

export interface OrderBookLevel {
  price: number   // 0..1
  size: number    // shares
}

export interface OrderBook {
  bids: OrderBookLevel[]  // sorted highest price first
  asks: OrderBookLevel[]  // sorted lowest price first
  spread: number
  lastPrice?: number
  tickSize?: number
}

export interface RelatedEvent {
  slug: string
  title: string
  imageUrl?: string
}

export interface MarketDetail {
  market: MarketRef
  eventTitle?: string
  description?: string
  volume?: number
  endDate?: string
  submarkets: SubmarketOption[]
  relatedEvents?: RelatedEvent[]
  isSportsMatchup?: boolean
  sportsMoneyline?: SportsMoneyline
}

export interface MarketSearchResult {
  id: string
  slug: string
  title: string
  imageUrl?: string
  category?: string
  probability?: number
  volume: number
  submarketCount: number
  outcomeNames?: string[]
}

export type ChartInterval = 'live' | '1h' | '6h' | '1d' | '1w' | '1m' | 'all'

// ── Parsing & outcome cleanup (ported from nexus/marketParser.ts) ──

function parseArray<T = string>(raw?: string | T[] | null): T[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function getMarketVolume(m: GammaMarket): number {
  if (typeof m.volumeNum === 'number' && Number.isFinite(m.volumeNum)) return m.volumeNum
  const v = parseFloat(String(m.volume ?? '0'))
  return Number.isFinite(v) ? v : 0
}

function isLiveTradableSubmarket(m: GammaMarket): boolean {
  // Polymarket NegRisk placeholder slots ("Candidate C", "Person AC", "Party D", "Team X")
  // ship with active: false, acceptingOrders: false, or null outcomePrices even while closed: false
  if (m.active === false) return false
  if (m.closed === true || m.resolved === true) return false
  if (m.acceptingOrders === false) return false
  if (m.enableOrderBook === false) return false

  const probs = parseArray<string | number>(m.outcomePrices).map(Number)
  if (probs.length === 0 || !Number.isFinite(probs[0])) return false

  // Exact 50% with zero trading volume = uninitialized placeholder slot (from nexus MobileTradingPage)
  if (Math.abs(probs[0] - 0.5) < 0.001 && getMarketVolume(m) === 0) return false

  return true
}

function extractOutcomeName(m: GammaMarket): string {
  const outcomes = parseArray<string>(m.outcomes)
  let name = ''

  if (outcomes.length > 0 && outcomes[0] !== 'Yes' && outcomes[0] !== 'No') {
    name = outcomes[0]
  }
  if (!name) {
    name = m.groupItemTitle || ''
  }
  if (!name || name === 'Unknown') {
    const q = m.question || ''
    const willMatch = q.match(/^Will\s+(.+?)\s+(?:win|be(?:come)?|get|have|announce|reach|hit|score|lead)\b/i)
    if (willMatch) {
      name = willMatch[1].trim()
    } else {
      const toMatch = q.match(/^(.+?)\s+to\s+(?:win|be(?:come)?|get|have)\b/i)
      if (toMatch) {
        name = toMatch[1].trim()
      }
    }
    if (!name) {
      name = q.replace(/\?$/, '').trim() || 'Unknown'
    }
  }

  // Shorten long date titles cleanly
  const dateMatch = name.match(
    /(?:by |before |in |on )?((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}|\d{4})/i
  )
  if (dateMatch && name.length > 30) {
    name = dateMatch[1]
  }

  return name.trim()
}

function extractCategory(ev: GammaEvent, primary?: GammaMarket): string | undefined {
  const highLevel = new Map<string, string>([
    ['politics', 'Politics'],
    ['crypto', 'Crypto'],
    ['sports', 'Sports'],
    ['finance', 'Finance'],
    ['tech', 'Tech'],
    ['economy', 'Economy'],
    ['geopolitics', 'Geopolitics'],
    ['pop-culture', 'Culture'],
    ['culture', 'Culture'],
    ['science', 'Science'],
    ['world', 'World'],
    ['business', 'Business'],
  ])
  for (const t of ev.tags ?? []) {
    const slug = (t.slug || t.label || '').toLowerCase()
    if (highLevel.has(slug)) return highLevel.get(slug)
  }
  const skip = new Set(['all', 'featured', 'trending', 'new'])
  const fromTag = ev.tags?.find(t => t.label && !skip.has(t.label.toLowerCase()))?.label
  return fromTag ?? primary?.category
}

function pickRelatedTagSlug(ev: GammaEvent): string | null {
  const generic = new Set([
    'all', 'featured', 'trending', 'new', 'politics', 'crypto', 'sports',
    'finance', 'tech', 'economy', 'geopolitics', 'elections', 'global-elections',
    'main-election', 'world', 'culture', 'pop-culture', 'business',
  ])
  const tags = ev.tags ?? []
  for (let i = tags.length - 1; i >= 0; i--) {
    const s = (tags[i].slug || '').toLowerCase()
    if (s && !generic.has(s)) return s
  }
  return null
}

async function fetchRelatedEventsFor(ev: GammaEvent): Promise<RelatedEvent[]> {
  const tagSlug = pickRelatedTagSlug(ev)
  if (!tagSlug) return []
  try {
    const res = await fetch(
      `${GAMMA}/events?tag_slug=${encodeURIComponent(tagSlug)}&active=true&closed=false&order=volume24hr&ascending=false&limit=8`
    )
    if (!res.ok) return []
    const list: GammaEvent[] = await res.json()
    if (!Array.isArray(list) || list.length <= 1) return []

    const out: RelatedEvent[] = []
    const seen = new Set<string>([ev.slug])
    for (const item of list) {
      if (!item.slug || !item.title || seen.has(item.slug)) continue
      seen.add(item.slug)
      out.push({
        slug:     item.slug,
        title:    item.title.trim(),
        imageUrl: item.image || item.icon || undefined,
      })
      if (out.length >= 6) break
    }
    return out
  } catch {
    return []
  }
}

function parseCleanSubmarkets(ev: GammaEvent, focusMarketSlug?: string): SubmarketOption[] {
  const rawMarkets = ev.markets ?? []

  if (rawMarkets.length > 1) {
    // Layer 1 & 2: Keep only live tradable submarkets (filters out active:false / acceptingOrders:false / no-price / 0-vol 50% NegRisk slots)
    const liveMkts = rawMarkets.filter(m => isLiveTradableSubmarket(m) || (focusMarketSlug && m.slug === focusMarketSlug && m.active !== false))
    const list     = liveMkts.length > 0 ? liveMkts : rawMarkets.filter(m => parseArray(m.outcomePrices).length > 0)

    const mapped = list.map(m => {
      const probs   = parseArray<string | number>(m.outcomePrices).map(Number)
      const tokens  = parseArray<string>(m.clobTokenIds)
      const yesProb = Number.isFinite(probs[0]) ? probs[0] : 0.5
      return {
        id:          m.conditionId || m.id || m.slug,
        slug:        m.slug,
        label:       extractOutcomeName(m),
        question:    m.question,
        probability: yesProb,
        yesTokenId:  tokens[0],
        noTokenId:   tokens[1],
        negRisk:     Boolean(m.negRisk),
      }
    })

    // Layer 3 & 4: Filter out placeholders by label + question regex AND clustered ~50% filler groups
    const cleaned = filterPlaceholderItems(
      mapped,
      o => o.label,
      o => o.probability,
      o => o.question
    )

    // Deduplicate by lowercase label (keep lower probability on dupes, matching nexus)
    const deduped = Object.values(
      cleaned.reduce<Record<string, SubmarketOption>>((acc, o) => {
        const key = o.label.toLowerCase().trim()
        if (!acc[key] || o.probability < acc[key].probability) {
          acc[key] = {
            id:          o.id,
            slug:        o.slug,
            label:       o.label,
            probability: o.probability,
            yesTokenId:  o.yesTokenId,
            noTokenId:   o.noTokenId,
            negRisk:     o.negRisk,
          }
        }
        return acc
      }, {})
    )

    return deduped.sort((a, b) => b.probability - a.probability)
  }

  const primary = rawMarkets[0]
  if (!primary) return []

  const outcomes = parseArray<string>(primary.outcomes)
  const probs    = parseArray<string | number>(primary.outcomePrices).map(Number)
  const tokenIds = parseArray<string>(primary.clobTokenIds)
  const labels   = outcomes.length >= 2 ? outcomes : ['Yes', 'No']

  return labels.map((label, idx) => ({
    id:          `${primary.slug}-${idx}`,
    slug:        primary.slug,
    label,
    probability: Number.isFinite(probs[idx]) ? probs[idx] : 0.5,
    yesTokenId:  tokenIds[idx],
    noTokenId:   tokenIds[idx === 0 ? 1 : 0],
    negRisk:     Boolean(primary.negRisk),
    isNo:        label.toLowerCase() === 'no',
  }))
}

function toMarketRef(g: GammaMarket): MarketRef {
  const outcomes = parseArray<string>(g.outcomes)
  const probs    = parseArray<string | number>(g.outcomePrices).map(Number)

  const leadingIdx = probs.length ? probs.indexOf(Math.max(...probs)) : -1
  const leadingProbability = leadingIdx >= 0 ? probs[leadingIdx] : undefined
  const volume =
    typeof g.volumeNum === 'number' && g.volumeNum > 0
      ? g.volumeNum
      : Number(g.volume ?? 0) || undefined

  return {
    id:                 g.conditionId || g.id,
    slug:               g.slug,
    question:           g.question,
    displayQuestion:    g.groupItemTitle || g.question,
    outcomes,
    leadingProbability,
    imageUrl:           g.image || g.icon || undefined,
    isMulti:            outcomes.length > 2,
    resolvedOutcome:    g.resolvedOutcome ?? undefined,
    category:           g.category ?? undefined,
    volume,
    endDate:            g.endDate ?? undefined,
  }
}

// ── In-memory GammaEvent & MarketDetail cache for 0ms instant screen transitions ──
const rawGammaEventBySlug = new Map<string, GammaEvent>()
const marketDetailCache = new Map<string, { detail: MarketDetail; ts: number }>()
const DETAIL_CACHE_TTL_MS = 2 * 60 * 1000

function rememberGammaEvent(ev: GammaEvent) {
  if (ev.slug) rawGammaEventBySlug.set(ev.slug, ev)
  if (Array.isArray(ev.markets)) {
    for (const m of ev.markets) {
      if (m.slug) rawGammaEventBySlug.set(m.slug, ev)
    }
  }
}

export function cacheGammaEvents(events: unknown[]) {
  for (const ev of events) {
    if (ev && typeof ev === 'object') {
      rememberGammaEvent(ev as GammaEvent)
    }
  }
}

export function getCachedMarketDetail(slug: string): MarketDetail | null {
  const hit = marketDetailCache.get(slug)
  if (hit && Date.now() - hit.ts < DETAIL_CACHE_TTL_MS) {
    return hit.detail
  }
  const rawEv = rawGammaEventBySlug.get(slug)
  if (rawEv) {
    const focusSlug = rawEv.slug === slug ? undefined : slug
    return buildDetailFromEvent(rawEv, focusSlug)
  }
  return null
}

function eventToSearchResult(ev: GammaEvent): MarketSearchResult | null {
  rememberGammaEvent(ev)
  const rawMarkets = ev.markets ?? []
  if (rawMarkets.length === 0) return null

  const openMarkets = rawMarkets.filter(m => !m.closed && !m.resolved)
  if (openMarkets.length === 0 && ev.closed) return null

  const activeList = openMarkets.length > 0 ? openMarkets : rawMarkets
  const primary    = activeList[0]
  const slug       = ev.slug || primary?.slug
  if (!slug) return null

  // Parse and filter placeholder outcomes (Person A, Person V, Team X, etc.)
  const submarkets = parseCleanSubmarkets(ev)
  if (rawMarkets.length > 1 && submarkets.length === 0) return null

  const totalVolume =
    typeof ev.volume === 'number' && ev.volume > 0
      ? ev.volume
      : rawMarkets.reduce((s, m) => s + (parseFloat(String(m.volume ?? m.volumeNum ?? '0')) || 0), 0)

  const leadingProb = submarkets.length > 0 ? submarkets[0].probability : undefined
  const outcomeNames =
    rawMarkets.length > 1
      ? submarkets.map(s => s.label).filter(n => n !== 'Yes' && n !== 'No')
      : undefined

  return {
    id:             ev.id || slug,
    slug,
    title:          ev.title || primary?.question || slug,
    imageUrl:       ev.image || ev.icon || primary?.image || primary?.icon || undefined,
    category:       extractCategory(ev, primary),
    probability:    leadingProb,
    volume:         totalVolume,
    submarketCount: submarkets.length,
    outcomeNames,
  }
}

const SPORTS_SLUG_PREFIX_RE =
  /^(nfl|nba|mlb|nhl|ufc|mma|cfb|cbb|ncaa|epl|ucl|uel|lal|ser|bun|lig|mls|atp|wta|f1|pga|cs2|lol|val|dota|boxing|soccer|tennis)-/i

const PROP_NOISE_RE =
  /\b(both teams|1q|2q|3q|4q|1h|2h|quarter|half|period|inning|spread|o\/u|over\/under|total|points|goals|rebounds|assists|touchdown|yards|home run|strikeout|first to|anytime|handicap|map \d)\b/i

function parseVsTeams(title: string): [string, string] | null {
  const cleaned = title
    .replace(/^(nfl|nba|mlb|nhl|ufc|epl|ucl|mls|ncaa|cfb|cbb|counter-strike|cs2|lol|valorant)\s*:\s*/i, '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .trim()
  const m = cleaned.match(/^(.+?)\s+(?:vs\.?|v\.?|@)\s+(.+?)(?:\?|$)/i)
  if (!m) return null
  const a = m[1].trim()
  const b = m[2].trim()
  if (!a || !b || a.length > 42 || b.length > 42) return null
  return [a, b]
}

function isSportsEvent(ev: GammaEvent, category?: string): boolean {
  if (category?.toLowerCase() === 'sports') return true
  if (SPORTS_SLUG_PREFIX_RE.test(ev.slug || '')) return true
  const tagSlugs = (ev.tags ?? []).map((t) => (t.slug || t.label || '').toLowerCase())
  if (
    tagSlugs.some((t) =>
      [
        'sports', 'nfl', 'nba', 'mlb', 'nhl', 'ufc', 'mma', 'soccer',
        'football', 'basketball', 'baseball', 'hockey', 'tennis', 'esports',
        'college-football', 'college-basketball', 'premier-league', 'champions-league',
      ].includes(t),
    )
  ) {
    return true
  }
  if ((ev.markets ?? []).some((m) => Boolean(m.sportsMarketType))) return true
  return false
}

function extractSportsMoneyline(
  ev: GammaEvent,
  category?: string,
): SportsMoneyline | undefined {
  if (!isSportsEvent(ev, category)) return undefined
  const teams = parseVsTeams(ev.title || '')
  if (!teams) return undefined

  const rawMarkets = ev.markets ?? []
  const openMkts = rawMarkets.filter((m) => m.active !== false && !m.closed && !m.resolved)
  const pool = openMkts.length > 0 ? openMkts : rawMarkets

  // 1. Explicit Polymarket moneyline tag
  let ml = pool.find((m) => (m.sportsMarketType || '').toLowerCase() === 'moneyline')

  // 2. Two-sided market whose outcomes are the two team names (not Yes/No or Over/Under)
  if (!ml) {
    ml = pool.find((m) => {
      if (PROP_NOISE_RE.test(m.question || '') || PROP_NOISE_RE.test(m.groupItemTitle || '')) {
        return false
      }
      const outs = parseArray<string>(m.outcomes)
      if (outs.length !== 2) return false
      const lower = outs.map((o) => o.toLowerCase().trim())
      if (lower.includes('yes') || lower.includes('no') || lower.includes('over') || lower.includes('under')) {
        return false
      }
      return true
    })
  }

  // 3. Exact question match with event title
  if (!ml) {
    const evNorm = (ev.title || '').toLowerCase().trim()
    ml = pool.find((m) => (m.question || '').toLowerCase().trim() === evNorm)
  }

  if (ml) {
    const outs = parseArray<string>(ml.outcomes)
    const probs = parseArray<string | number>(ml.outcomePrices).map(Number)
    const tokens = parseArray<string>(ml.clobTokenIds)
    const nameA = outs[0] && outs[0].toLowerCase() !== 'yes' ? outs[0] : teams[0]
    const nameB = outs[1] && outs[1].toLowerCase() !== 'no' ? outs[1] : teams[1]
    const pA = Number.isFinite(probs[0]) ? Math.max(0.01, Math.min(0.99, probs[0])) : 0.5
    const pB = Number.isFinite(probs[1]) ? Math.max(0.01, Math.min(0.99, probs[1])) : Math.max(0.01, Math.min(0.99, 1 - pA))
    return {
      marketSlug: ml.slug || ev.slug,
      conditionId: ml.conditionId || ml.id || ev.id,
      negRisk: Boolean(ml.negRisk),
      gameStartTime: ml.gameStartTime || ev.gameStartTime || ev.startTime || ev.endDate,
      teamA: { name: nameA, prob: pA, tokenId: tokens[0] },
      teamB: { name: nameB, prob: pB, tokenId: tokens[1] },
    }
  }

  // 4. Soccer / 3-way event: find the two individual "Will Team A win?" and "Will Team B win?" markets
  const normA = teams[0].toLowerCase()
  const normB = teams[1].toLowerCase()
  const mA = pool.find(
    (m) =>
      !PROP_NOISE_RE.test(m.question || '') &&
      (m.question || '').toLowerCase().includes(normA) &&
      !(m.question || '').toLowerCase().includes('draw'),
  )
  const mB = pool.find(
    (m) =>
      m !== mA &&
      !PROP_NOISE_RE.test(m.question || '') &&
      (m.question || '').toLowerCase().includes(normB) &&
      !(m.question || '').toLowerCase().includes('draw'),
  )
  if (mA && mB) {
    const pA = Number(parseArray<string | number>(mA.outcomePrices)[0])
    const pB = Number(parseArray<string | number>(mB.outcomePrices)[0])
    const tA = parseArray<string>(mA.clobTokenIds)[0]
    const tB = parseArray<string>(mB.clobTokenIds)[0]
    return {
      marketSlug: mA.slug || ev.slug,
      conditionId: mA.conditionId || ev.id,
      negRisk: Boolean(mA.negRisk),
      gameStartTime: mA.gameStartTime || ev.gameStartTime || ev.startTime || ev.endDate,
      teamA: { name: teams[0], prob: Number.isFinite(pA) ? pA : 0.5, tokenId: tA },
      teamB: { name: teams[1], prob: Number.isFinite(pB) ? pB : 0.5, tokenId: tB },
    }
  }

  return undefined
}

function buildDetailFromEvent(ev: GammaEvent, focusMarketSlug?: string): MarketDetail {
  const rawMarkets = ev.markets ?? []
  const openMkts   = rawMarkets.filter(m => (!m.closed && !m.resolved) || m.slug === focusMarketSlug)
  const list       = openMkts.length > 0 ? openMkts : rawMarkets
  const primary    = list.find(m => m.slug === focusMarketSlug) ?? list[0]
  const category   = extractCategory(ev, primary)
  const sportsMoneyline = extractSportsMoneyline(ev, category)
  const submarkets = parseCleanSubmarkets(ev, focusMarketSlug).slice(0, 12)

  const totalVolume =
    typeof ev.volume === 'number' && ev.volume > 0
      ? ev.volume
      : rawMarkets.reduce((s, m) => s + (parseFloat(String(m.volume ?? m.volumeNum ?? '0')) || 0), 0) || undefined

  const baseMarket: MarketRef = primary
    ? {
        ...toMarketRef(primary),
        imageUrl: ev.image || ev.icon || primary.image || primary.icon || undefined,
        category: category ?? primary.category,
      }
    : {
        id:       ev.id || ev.slug,
        slug:     ev.slug,
        question: ev.title,
        outcomes: ['Yes', 'No'],
        imageUrl: ev.image || ev.icon || undefined,
        isMulti:  submarkets.length > 2,
        category,
      }

  return {
    market:          baseMarket,
    eventTitle:      ev.title || primary?.question,
    description:     primary?.description || ev.description,
    volume:          totalVolume,
    endDate:         primary?.endDate || ev.endDate,
    submarkets,
    isSportsMatchup: Boolean(sportsMoneyline),
    sportsMoneyline,
  }
}

// ── In-memory Market Search Cache (ported from nexus/marketCache.ts) ──

let cachedEvents: MarketSearchResult[] = []
let cacheFetchedAt = 0
let cacheLoadingPromise: Promise<MarketSearchResult[]> | null = null
const CACHE_TTL_MS = 5 * 60 * 1000

export async function loadMarketSearchCache(force = false): Promise<MarketSearchResult[]> {
  if (!force && cachedEvents.length > 0 && Date.now() - cacheFetchedAt < CACHE_TTL_MS) {
    return cachedEvents
  }
  if (cacheLoadingPromise) return cacheLoadingPromise

  cacheLoadingPromise = (async () => {
    try {
      // Fetch top 200 active events by 24h volume in parallel (2 pages of 100)
      const [page1, page2] = await Promise.all([
        fetch(`${GAMMA}/events?active=true&closed=false&order=volume24hr&ascending=false&limit=100&offset=0`)
          .then(r => (r.ok ? r.json() : []))
          .catch(() => []),
        fetch(`${GAMMA}/events?active=true&closed=false&order=volume24hr&ascending=false&limit=100&offset=100`)
          .then(r => (r.ok ? r.json() : []))
          .catch(() => []),
      ])

      const raw: GammaEvent[] = [
        ...(Array.isArray(page1) ? page1 : []),
        ...(Array.isArray(page2) ? page2 : []),
      ]

      const seen = new Set<string>()
      const parsed: MarketSearchResult[] = []
      for (const ev of raw) {
        const item = eventToSearchResult(ev)
        if (!item || seen.has(item.slug)) continue
        // Filter out individual rolling Up/Down sibling clutter (grouped under canonical Up/Down parents)
        if (isUpDownTitle(item.title) || isUpDownSlug(item.slug)) continue
        seen.add(item.slug)
        parsed.push(item)
      }

      if (parsed.length > 0) {
        cachedEvents = parsed
        cacheFetchedAt = Date.now()
      }
      return cachedEvents
    } finally {
      cacheLoadingPromise = null
    }
  })()

  return cacheLoadingPromise
}

export function getCachedTrendingMarkets(limit = 15): MarketSearchResult[] {
  return cachedEvents.slice(0, limit)
}

/**
 * Instant local search across the cached Polymarket index (title + filtered outcome names).
 * Ported directly from nexus/src/services/marketCache.ts scoring.
 */
export function searchMarketCache(query: string, limit = 15): MarketSearchResult[] {
  const lowerQuery = query.toLowerCase().trim()
  if (lowerQuery.length < 2 || cachedEvents.length === 0) return []

  const queryWords = lowerQuery.split(/\s+/).filter(Boolean)
  const allWordsMatch = (text: string): boolean => {
    const lt = text.toLowerCase()
    return queryWords.every(word => lt.includes(word))
  }

  const scored: Array<{ item: MarketSearchResult; score: number }> = []

  for (const item of cachedEvents) {
    const title = item.title.toLowerCase()
    const matchesTitle = allWordsMatch(item.title)
    const matchesOutcome =
      !matchesTitle && item.outcomeNames
        ? item.outcomeNames.some(n => allWordsMatch(n))
        : false

    if (!matchesTitle && !matchesOutcome) continue

    let score = 0
    if (matchesTitle) {
      if (title.includes(lowerQuery)) score += 1500
      if (title.startsWith(lowerQuery)) score += 1000
      if (title.includes(` ${lowerQuery}`)) score += 500
      score += 300
    }
    if (matchesOutcome) {
      score += 200
      if (item.outcomeNames!.some(n => n.toLowerCase().startsWith(lowerQuery))) {
        score += 300
      }
    }
    score += item.volume / 1_000_000

    scored.push({ item, score })
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(s => s.item)
}

// Live Polymarket search — hits Gamma public-search AND events?_q in parallel and filters placeholders
export async function searchPolymarket(query: string, limit = 15): Promise<MarketSearchResult[]> {
  const q = query.trim()
  if (q.length < 2) return []

  const fetchPublicSearch = async (): Promise<GammaEvent[]> => {
    try {
      const res = await fetch(
        `${GAMMA}/public-search?q=${encodeURIComponent(q)}&limit_per_type=${limit}&events_status=active`
      )
      if (!res.ok) return []
      const json: { events?: GammaEvent[] } = await res.json()
      return json.events ?? []
    } catch {
      return []
    }
  }

  const fetchEventsQuery = async (): Promise<GammaEvent[]> => {
    try {
      const res = await fetch(
        `${GAMMA}/events?_q=${encodeURIComponent(q)}&limit=${limit}&active=true&closed=false&order=volume24hr&ascending=false`
      )
      if (!res.ok) return []
      const data = await res.json()
      return Array.isArray(data) ? data : []
    } catch {
      return []
    }
  }

  const [pubEvents, qEvents] = await Promise.all([fetchPublicSearch(), fetchEventsQuery()])
  const combined = [...pubEvents, ...qEvents]

  const out: MarketSearchResult[] = []
  const seen = new Set<string>()
  const seenTitles = new Set<string>()

  for (const ev of combined) {
    const item = eventToSearchResult(ev)
    if (!item) continue
    // Individual Up/Down sibling windows are grouped into canonical Up/Down parent entries
    if (isUpDownTitle(item.title) || isUpDownSlug(item.slug)) continue
    const titleKey = item.title.toLowerCase().slice(0, 60)
    if (seen.has(item.slug) || seenTitles.has(titleKey)) continue
    seen.add(item.slug)
    seenTitles.add(titleKey)
    out.push(item)
  }

  return out.sort((a, b) => b.volume - a.volume).slice(0, limit)
}

/**
 * Canonical grouped Up/Down parent markets (BTC, ETH, SOL, XRP, DOGE, HYPE, BNB).
 * Prevents 40+ individual rolling 5m/15m/1h windows from flooding Search.
 */
export function getUpDownParentMarkets(): MarketSearchResult[] {
  return UPDOWN_COINS.map((coin) => {
    const cfg = UPDOWN_ASSETS[coin]
    return {
      id: makeUpDownRouteSlug(coin, '5min'),
      slug: makeUpDownRouteSlug(coin, '5min'),
      title: `${cfg.name} Up or Down`,
      imageUrl: cfg.imageUrl,
      category: '5M · 15M · 1H · 4H · 1D',
      volume: 0,
      submarketCount: 2,
    }
  })
}

/**
 * Pinned Up/Down search matches (ported from nexus/marketCache.ts PINNED_RULES).
 */
export function getPinnedUpDownMarkets(query: string): MarketSearchResult[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []

  const parents = getUpDownParentMarkets()
  if (/^(up\s*down|updown|up\s*or\s*down|5m|15m|5\s*min|15\s*min)$/.test(q) || q.includes('up or down') || q.includes('updown')) {
    return parents.slice(0, 4)
  }

  const matched: MarketSearchResult[] = []
  for (const coin of UPDOWN_COINS) {
    const cfg = UPDOWN_ASSETS[coin]
    const hit =
      cfg.searchKeywords.some((kw) => kw.includes(q) || q.includes(kw)) ||
      cfg.name.toLowerCase().includes(q)
    if (hit) {
      const parent = parents.find((p) => p.slug === makeUpDownRouteSlug(coin, '5min'))
      if (parent) matched.push(parent)
    }
  }
  return matched
}

// Fetch live trending Polymarket events by 24h volume
export async function fetchTrendingMarkets(limit = 12): Promise<MarketSearchResult[]> {
  const all = await loadMarketSearchCache()
  return all.slice(0, limit)
}

// Fetch live Polymarket pre-built Combo / Parlay markets
let cachedCombos: MarketSearchResult[] = []
let combosFetchedAt = 0

export async function fetchComboMarkets(limit = 20, force = false): Promise<MarketSearchResult[]> {
  if (!force && cachedCombos.length > 0 && Date.now() - combosFetchedAt < CACHE_TTL_MS) {
    return cachedCombos.slice(0, limit)
  }
  try {
    const res = await fetch(
      `${GAMMA}/events?tag_slug=parlays&active=true&closed=false&order=volume24hr&ascending=false&limit=${limit}`
    )
    if (!res.ok) return cachedCombos.slice(0, limit)
    const raw: GammaEvent[] = await res.json()
    if (!Array.isArray(raw)) return cachedCombos.slice(0, limit)

    const seen = new Set<string>()
    const parsed: MarketSearchResult[] = []
    for (const ev of raw) {
      const item = eventToSearchResult(ev)
      if (item && !seen.has(item.slug)) {
        seen.add(item.slug)
        parsed.push({
          ...item,
          category: 'Combo',
        })
      }
    }
    if (parsed.length > 0) {
      cachedCombos = parsed
      combosFetchedAt = Date.now()
    }
    return cachedCombos.slice(0, limit)
  } catch {
    return cachedCombos.slice(0, limit)
  }
}

function eventToMarketRef(ev: GammaEvent, requestedSlug?: string): MarketRef {
  rememberGammaEvent(ev)
  const detail = buildDetailFromEvent(ev, requestedSlug)
  const slug = requestedSlug || ev.slug || detail.market.slug
  if (detail.isSportsMatchup && detail.sportsMoneyline) {
    const ml = detail.sportsMoneyline
    const resolvedOutcome =
      ml.teamA.prob >= 0.99 ? ml.teamA.name
      : ml.teamB.prob >= 0.99 ? ml.teamB.name
      : detail.market.resolvedOutcome
    return {
      ...detail.market,
      slug,
      question: ev.title || detail.market.question,
      displayQuestion: ev.title || detail.market.displayQuestion,
      outcomes: [ml.teamA.name, ml.teamB.name],
      leadingProbability: ml.teamA.prob,
      isMulti: false,
      resolvedOutcome,
      volume: detail.volume ?? detail.market.volume,
      endDate: detail.market.endDate || ev.endDate || undefined,
    }
  }
  const isMultiEvent = detail.submarkets.length > 2
  return {
    ...detail.market,
    slug,
    question: isMultiEvent ? (ev.title || detail.market.question) : (detail.market.question || ev.title),
    displayQuestion: isMultiEvent ? (ev.title || detail.market.displayQuestion) : detail.market.displayQuestion,
    isMulti: isMultiEvent || detail.market.isMulti,
    volume: detail.volume ?? detail.market.volume,
    endDate: detail.market.endDate || ev.endDate || undefined,
    submarkets: isMultiEvent
      ? detail.submarkets.map((s) => ({
          id: s.id,
          slug: s.slug,
          label: s.label,
          probability: s.probability,
          yesTokenId: s.yesTokenId,
          noTokenId: s.noTokenId,
          negRisk: s.negRisk,
        }))
      : undefined,
  }
}

// Fetch a single market by slug (supports both child market slugs and event slugs)
export async function fetchMarket(slug: string): Promise<MarketRef | null> {
  try {
    const res = await fetch(`${GAMMA}/markets?slug=${encodeURIComponent(slug)}`)
    if (res.ok) {
      const data: GammaMarket[] = await res.json()
      if (data.length > 0) {
        const g = data[0]
        const parentSlug = (g.groupItemTitle || !g.image) ? g.events?.[0]?.slug : undefined
        if (parentSlug) {
          const parentRes = await fetch(`${GAMMA}/events?slug=${encodeURIComponent(parentSlug)}`).catch(() => null)
          if (parentRes?.ok) {
            const pList: GammaEvent[] = await parentRes.json()
            if (pList.length > 0 && (pList[0].markets?.length ?? 0) > 2) {
              return eventToMarketRef(pList[0], g.slug)
            }
          }
        }
        return toMarketRef(g)
      }
    }
    const evRes = await fetch(`${GAMMA}/events?slug=${encodeURIComponent(slug)}`)
    if (evRes.ok) {
      const evList: GammaEvent[] = await evRes.json()
      if (evList.length > 0) return eventToMarketRef(evList[0], slug)
    }
    return null
  } catch {
    return null
  }
}

// Fetch multiple markets by slug in one shot, with automatic /events hydration for multi-outcome & event slugs
export async function fetchMarkets(slugs: string[]): Promise<Map<string, MarketRef>> {
  const unique = Array.from(new Set(slugs.filter(Boolean)))
  if (!unique.length) return new Map()
  const map = new Map<string, MarketRef>()
  // Maps parentEventSlug -> childSlugs that belong to a multi-outcome event
  const parentSlugsToHydrate = new Map<string, string[]>()
  // Maps parentEventSlug -> childSlugs that have no image (need event image patch)
  const noImageByEvent = new Map<string, string[]>()

  // 1. Batch lookup against /markets
  try {
    const params = unique.map(s => `slug=${encodeURIComponent(s)}`).join('&')
    const res = await fetch(`${GAMMA}/markets?${params}&limit=${Math.max(50, unique.length * 2)}`)
    if (res.ok) {
      const data: GammaMarket[] = await res.json()
      if (Array.isArray(data)) {
        for (const g of data) {
          if (!g.slug) continue
          map.set(g.slug, toMarketRef(g))
          const parentSlug = g.events?.[0]?.slug
          if (parentSlug) {
            if (g.groupItemTitle) {
              const list = parentSlugsToHydrate.get(parentSlug) ?? []
              list.push(g.slug)
              parentSlugsToHydrate.set(parentSlug, list)
            }
            if (!g.image && !g.icon) {
              const list = noImageByEvent.get(parentSlug) ?? []
              list.push(g.slug)
              noImageByEvent.set(parentSlug, list)
            }
          }
        }
      }
    }
  } catch {
    // Continue to /events fallback
  }

  // 2. Lookup missing slugs + parent events of multi-outcome child markets in one batch on /events
  const missing = unique.filter(s => !map.has(s))
  const eventSlugsToFetch = Array.from(
    new Set([...missing, ...parentSlugsToHydrate.keys(), ...noImageByEvent.keys()]),
  )
  if (eventSlugsToFetch.length > 0) {
    try {
      const params = eventSlugsToFetch.map(s => `slug=${encodeURIComponent(s)}`).join('&')
      const evRes = await fetch(`${GAMMA}/events?${params}&limit=${Math.max(50, eventSlugsToFetch.length * 2)}`)
      if (evRes.ok) {
        const evList: GammaEvent[] = await evRes.json()
        if (Array.isArray(evList)) {
          for (const ev of evList) {
            if (!ev.slug) continue
            if (missing.includes(ev.slug)) {
              map.set(ev.slug, eventToMarketRef(ev, ev.slug))
            }
            const children = parentSlugsToHydrate.get(ev.slug)
            if (children && (ev.markets?.length ?? 0) > 2) {
              for (const childSlug of children) {
                map.set(childSlug, eventToMarketRef(ev, childSlug))
              }
            }
            // Patch imageUrl for markets that had no image at the market level
            const eventImage = ev.image || ev.icon
            if (eventImage) {
              const noImgSlugs = noImageByEvent.get(ev.slug) ?? []
              for (const childSlug of noImgSlugs) {
                const existing = map.get(childSlug)
                if (existing && !existing.imageUrl) {
                  map.set(childSlug, { ...existing, imageUrl: eventImage })
                }
              }
            }
          }
        }
      }
    } catch {
      // Fallback per-slug below if batch failed
    }
  }

  // 3. Individual fallback for missing slugs + slugs with no image (parent event has the thumbnail)
  const stillMissing = unique.filter(s => !map.has(s))
  const noImage = unique.filter(s => map.has(s) && !map.get(s)?.imageUrl)
  const toFetch = [...new Set([...stillMissing, ...noImage])].slice(0, 12)
  if (toFetch.length > 0) {
    const settled = await Promise.all(
      toFetch.map(async (s) => [s, await fetchMarket(s)] as const),
    )
    for (const [s, ref] of settled) {
      if (ref) map.set(s, ref)
    }
  }

  return map
}

// Fetch full market detail + cleaned sibling submarkets (accepts event slug OR child market slug)
export async function fetchMarketDetail(slug: string): Promise<MarketDetail | null> {
  try {
    // 1. Check if slug is a Polymarket event slug
    const evRes = await fetch(`${GAMMA}/events?slug=${encodeURIComponent(slug)}`)
    if (evRes.ok) {
      const evList: GammaEvent[] = await evRes.json()
      if (evList.length > 0) {
        rememberGammaEvent(evList[0])
        const detail = buildDetailFromEvent(evList[0])
        // Sports matchups don't render related events — skip the extra network waterfall
        const relatedEvents = detail.isSportsMatchup
          ? []
          : await fetchRelatedEventsFor(evList[0])
        const full: MarketDetail = { ...detail, relatedEvents }
        marketDetailCache.set(slug, { detail: full, ts: Date.now() })
        return full
      }
    }

    // 2. Otherwise look up as a child market slug and hydrate its parent event
    const res = await fetch(`${GAMMA}/markets?slug=${encodeURIComponent(slug)}`)
    if (!res.ok) return null
    const data: GammaMarket[] = await res.json()
    if (!data.length) return null

    const g = data[0]
    const eventSlug = g.events?.[0]?.slug
    if (eventSlug) {
      try {
        const parentRes = await fetch(`${GAMMA}/events?slug=${encodeURIComponent(eventSlug)}`)
        if (parentRes.ok) {
          const parentList: GammaEvent[] = await parentRes.json()
          if (parentList.length > 0) {
            rememberGammaEvent(parentList[0])
            const detail = buildDetailFromEvent(parentList[0], g.slug)
            const relatedEvents = detail.isSportsMatchup
              ? []
              : await fetchRelatedEventsFor(parentList[0])
            const full: MarketDetail = { ...detail, relatedEvents }
            marketDetailCache.set(slug, { detail: full, ts: Date.now() })
            if (eventSlug) marketDetailCache.set(eventSlug, { detail: full, ts: Date.now() })
            return full
          }
        }
      } catch {
        // Fall through to single market detail
      }
    }

    const market   = toMarketRef(g)
    const outcomes = parseArray<string>(g.outcomes)
    const probs    = parseArray<string | number>(g.outcomePrices).map(Number)
    const tokenIds = parseArray<string>(g.clobTokenIds)
    const volume   = typeof g.volumeNum === 'number' ? g.volumeNum : Number(g.volume ?? 0) || undefined
    const labels   = outcomes.length >= 2 ? outcomes : ['Yes', 'No']

    const fallbackDetail: MarketDetail = {
      market,
      eventTitle:  g.events?.[0]?.title || g.question,
      description: g.description,
      volume,
      endDate:     g.endDate,
      submarkets:  labels.map((label, idx) => ({
        id:          `${g.slug}-${idx}`,
        slug:        g.slug,
        label,
        probability: Number.isFinite(probs[idx]) ? probs[idx] : 0.5,
        yesTokenId:  tokenIds[idx],
        noTokenId:   tokenIds[idx === 0 ? 1 : 0],
        negRisk:     Boolean(g.negRisk),
        isNo:        label.toLowerCase() === 'no',
      })),
    }
    marketDetailCache.set(slug, { detail: fallbackDetail, ts: Date.now() })
    return fallbackDetail
  } catch {
    return null
  }
}

export interface PricePoint {
  t: number
  p: number
}

// Fetch real CLOB price history points (with timestamps) for multi-line alignment
export async function fetchPriceHistoryPoints(
  tokenId: string,
  interval: ChartInterval,
  opts?: { startTs?: number },
): Promise<PricePoint[] | null> {
  try {
    let url: string
    if (interval === 'live') {
      const nowSec = Math.floor(Date.now() / 1000)
      const kickoff = opts?.startTs && opts.startTs < nowSec - 60
        ? opts.startTs
        : nowSec - 3 * 3600
      url = `${CLOB}/prices-history?market=${encodeURIComponent(tokenId)}&startTs=${kickoff}&fidelity=1`
    } else {
      const map: Record<Exclude<ChartInterval, 'live'>, { interval: string; fidelity: number }> = {
        '1h':  { interval: '1h',  fidelity: 2 },
        '6h':  { interval: '6h',  fidelity: 10 },
        '1d':  { interval: '1d',  fidelity: 30 },
        '1w':  { interval: '1w',  fidelity: 180 },
        '1m':  { interval: '1m',  fidelity: 720 },
        'all': { interval: 'max', fidelity: 1440 },
      }
      const cfg = map[interval]
      url = `${CLOB}/prices-history?market=${encodeURIComponent(tokenId)}&interval=${cfg.interval}&fidelity=${cfg.fidelity}`
    }

    const res = await fetch(url)
    if (!res.ok) return null
    const json: { history?: { t: number; p: number }[] } = await res.json()
    const pts = (json.history ?? [])
      .map(h => ({ t: Number(h.t), p: Number(h.p) }))
      .filter(h => Number.isFinite(h.t) && Number.isFinite(h.p))
    if (pts.length >= 2) return pts

    // If LIVE kickoff window has too few ticks (e.g. pregame), fall back gracefully to 6h
    if (interval === 'live') {
      return fetchPriceHistoryPoints(tokenId, '6h')
    }
    return null
  } catch {
    return null
  }
}

// Fetch real CLOB price history values for a token
export async function fetchPriceHistory(
  tokenId: string,
  interval: ChartInterval
): Promise<number[] | null> {
  const pts = await fetchPriceHistoryPoints(tokenId, interval)
  return pts ? pts.map(h => h.p) : null
}

// Fetch real live CLOB order book for a Polymarket token (ported from nexus fetchPolymarketOrderbook)
export async function fetchOrderBook(tokenId: string): Promise<OrderBook | null> {
  try {
    const res = await fetch(`${CLOB}/book?token_id=${encodeURIComponent(tokenId)}`)
    if (!res.ok) return null
    const data = await res.json()
    const book = data.book ?? data

    const parseLevels = (raw: unknown): OrderBookLevel[] => {
      if (!Array.isArray(raw)) return []
      return raw
        .map((entry: any) => {
          if (Array.isArray(entry)) {
            return { price: parseFloat(entry[0]) || 0, size: parseFloat(entry[1]) || 0 }
          }
          return {
            price: parseFloat(entry?.price ?? entry?.p ?? '0') || 0,
            size:  parseFloat(entry?.size ?? entry?.s ?? '0') || 0,
          }
        })
        .filter(l => l.price > 0 && l.size > 0)
    }

    const bids = parseLevels(book.bids).sort((a, b) => b.price - a.price)
    const asks = parseLevels(book.asks).sort((a, b) => a.price - b.price)
    const spread = asks.length > 0 && bids.length > 0 ? Math.max(0, asks[0].price - bids[0].price) : 0

    const rawLast = book.last_trade_price ?? book.last_price ?? book.lastPrice ?? book.midpoint
    const rawTick = book.tick_size ?? book.tickSize
    const parsedLast = rawLast !== undefined ? parseFloat(String(rawLast)) : NaN
    const parsedTick = rawTick !== undefined ? parseFloat(String(rawTick)) : NaN

    return {
      bids,
      asks,
      spread,
      ...(Number.isFinite(parsedLast) ? { lastPrice: parsedLast } : {}),
      ...(Number.isFinite(parsedTick) ? { tickSize: parsedTick } : {}),
    }
  } catch {
    return null
  }
}
