// Vercel Serverless Endpoint: GET /api/cron/rematch?secret=...
// Nexus-grade 2-stage grounded matcher across ALL Jupiter Prediction markets:
//   Stage 1: Combines static ~450 live Jupiter markets + live per-tweet Jupiter `/events/search`
//            (searches all 10,000+ live Polymarket & Kalshi markets on Jupiter!) with keyword
//            collision filtering -> top 8 real candidate markets per tweet.
//   Stage 2: Per-tweet LLM judge (Grok or OpenAI gpt-4o-mini) picks numbered choice 1..8 or 0 (NONE).

const JUP_PRED_BASE = 'https://api.jup.ag/prediction/v1'
const XAI_CHAT_URL = 'https://api.x.ai/v1/chat/completions'
const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions'

interface LiveJupMarket {
  marketId: string
  eventTitle: string
  marketTitle: string
  question: string
  category: string
  yesPct: number
  wordSet: Set<string>
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were', 'will', 'have', 'has', 'had',
  'not', 'but', 'you', 'your', 'they', 'their', 'about', 'into', 'over', 'after', 'before', 'just', 'breaking',
  'news', 'update', 'says', 'said', 'report', 'reports', 'according', 'more', 'than', 'been', 'being', 'would',
  'could', 'should', 'what', 'when', 'where', 'who', 'why', 'how', 'all', 'any', 'out', 'new', 'now', 'today',
  'year', 'years', 'month', 'week', 'day', 'time', 'first', 'last', 'next', 'under', 'most', 'very', 'also',
  'here', 'there', 'only', 'still', 'back', 'even', 'much', 'many', 'make', 'made', 'take', 'get', 'got', 'via',
  'per', 'yes', 'no', 'can', 'does', 'did', 'its', 'his', 'her', 'our', 'which', 'while', 'during', 'between',
  'through', 'above', 'below', 'because', 'some', 'such', 'other', 'each', 'every', 'both', 'watch', 'video',
  'clip', 'live', 'look', 'here', 'going', 'says', 'told', 'think', 'know', 'people', 'really', 'right',
])

const AMBIGUOUS = new Set([
  'academy', 'city', 'state', 'united', 'national', 'world', 'open', 'gold', 'cup', 'league', 'series',
  'game', 'match', 'winner', 'champion', 'final', 'round', 'season', 'team', 'club', 'prize', 'host',
  'chicago', 'boston', 'miami', 'dallas', 'houston', 'denver', 'seattle', 'atlanta', 'detroit', 'phoenix',
  'angeles', 'francisco', 'washington', 'california', 'texas', 'florida', 'york', 'american', 'america',
  'white', 'green', 'black', 'red', 'blue', 'king', 'young', 'hill', 'long', 'wood', 'smith', 'james', 'john',
  '2025', '2026', '2027', '2028', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'high', 'low', 'price', 'market', 'hit', 'reach', 'before',
])

const ALIAS_EXPAND: Record<string, string[]> = {
  btc: ['bitcoin'], bitcoin: ['btc'],
  eth: ['ethereum'], ethereum: ['eth'],
  sol: ['solana'], solana: ['sol'],
  fomc: ['fed', 'rate', 'powell'], fed: ['fomc', 'powell', 'federal'],
  cpi: ['inflation'],
  oil: ['crude', 'wti'], crude: ['oil', 'wti'], wti: ['oil', 'crude'],
  gta: ['gta6', 'grand', 'theft', 'auto', 'rockstar'],
  gta6: ['gta', 'grand', 'theft', 'auto', 'rockstar'],
  nvda: ['nvidia'], tsla: ['tesla'],
  elon: ['musk'], musk: ['elon'],
  beirut: ['lebanon'], lebanon: ['beirut'],
}

const SPORTS_CATS = new Set(['sports', 'esports'])
const SPORTS_TEXT_RE = /\b(nba|nfl|mlb|nhl|ufc|mma|f1|formula 1|premier league|champions league|world cup|super bowl|playoffs|espn|lakers|celtics|warriors|knicks|thunder|nuggets|bucks|heat|sixers|chiefs|eagles|bills|ravens|cowboys|49ers|dodgers|yankees|mets|arsenal|liverpool|chelsea|madrid|barcelona|lebron|curry|mahomes|ohtani|jokic|wembanyama|ufc \d+|knockout|touchdown|dunk|home run|goal|counter-strike|cs2|valorant|dota|esports)\b/i

function extractWords(text: string): Set<string> {
  const cleaned = text.replace(/https?:\/\/\S+/gi, ' ').replace(/[^a-zA-Z0-9\s]/g, ' ').toLowerCase()
  const out = new Set<string>()
  for (const w of cleaned.split(/\s+/)) {
    if (w.length < 3 || STOPWORDS.has(w)) continue
    out.add(w)
    const exp = ALIAS_EXPAND[w]
    if (exp) for (const e of exp) out.add(e)
  }
  return out
}

function buildJupiterSearchQueries(body: string): string[] {
  const cleaned = body
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/@[A-Za-z0-9_]+/g, ' ')
    .replace(/[^\w\s$'-]/g, ' ')
  // Prefer capitalized proper nouns / entities (e.g. "Trump", "Bitcoin", "Larry Fink", "GTA", "Iran", "Powell")
  const tokens = cleaned.split(/\s+/).filter(Boolean)
  const proper: string[] = []
  for (const raw of tokens) {
    const clean = raw.replace(/^\$/, '').replace(/^['-]+|['-]+$/g, '')
    const low = clean.toLowerCase()
    if (clean.length < 3 || STOPWORDS.has(low) || AMBIGUOUS.has(low)) continue
    if (/^[A-Z]/.test(clean) || raw.startsWith('$') || /^[A-Z0-9]{2,6}$/.test(clean)) {
      if (!proper.includes(clean)) proper.push(clean)
    }
  }
  const fallbackWords = Array.from(extractWords(body)).filter((w) => !AMBIGUOUS.has(w))
  const queries: string[] = []
  if (proper.length >= 2) queries.push(proper.slice(0, 2).join(' '))
  if (proper.length >= 1) queries.push(proper[0])
  if (queries.length === 0 && fallbackWords.length > 0) {
    queries.push(fallbackWords.slice(0, 2).join(' '))
  }
  return Array.from(new Set(queries)).slice(0, 2)
}

function parseJupEventsToMarkets(events: any[], seen: Set<string>, capPerEvent = 4): LiveJupMarket[] {
  const out: LiveJupMarket[] = []
  for (const ev of events) {
    const evTitle = String(ev?.metadata?.title ?? '').trim()
    const cat = String(ev?.category ?? 'crypto').toLowerCase()
    const markets: any[] = Array.isArray(ev?.markets) ? ev.markets : []
    let addedFromEvent = 0
    for (const m of markets) {
      if (m?.status !== 'open' || !m?.marketId) continue
      const id = String(m.marketId)
      if (seen.has(id)) continue
      const buyYes = Number(m?.pricing?.buyYesPriceUsd ?? 0) / 1_000_000
      const sellYes = Number(m?.pricing?.sellYesPriceUsd ?? 0) / 1_000_000
      const prob = buyYes > 0 && sellYes > 0 ? (buyYes + sellYes) / 2 : (buyYes || sellYes || 0.5)
      const yesPct = Math.round(Math.max(1, Math.min(99, prob * 100)))
      if (markets.length > 1 && yesPct < 4) continue
      seen.add(id)
      const mTitle = String(m.title ?? '').trim()
      const question =
        markets.length > 1 && mTitle && mTitle !== evTitle ? `${evTitle} — ${mTitle}` : evTitle || mTitle
      if (!question) continue
      out.push({
        marketId: id,
        eventTitle: evTitle || mTitle,
        marketTitle: mTitle,
        question: question.slice(0, 140),
        category: cat,
        yesPct,
        wordSet: extractWords(`${evTitle} ${mTitle}`),
      })
      addedFromEvent++
      if (addedFromEvent >= capPerEvent) break
    }
  }
  return out
}

function jupHeaders(): Record<string, string> {
  const apiKey = (process.env.VITE_JUP_API_KEY || process.env.JUP_API_KEY || '').trim()
  return apiKey ? { 'x-api-key': apiKey } : {}
}

async function fetchLiveJupMarkets(): Promise<LiveJupMarket[]> {
  const headers = jupHeaders()
  const queries = [
    '/events?includeMarkets=true&filter=trending&start=0&end=45',
    '/events?includeMarkets=true&filter=live&start=0&end=30',
    '/events?includeMarkets=true&category=politics&start=0&end=40',
    '/events?includeMarkets=true&category=crypto&start=0&end=40',
    '/events?includeMarkets=true&category=economics&start=0&end=35',
    '/events?includeMarkets=true&category=sports&start=0&end=35',
    '/events?includeMarkets=true&category=culture&start=0&end=35',
    '/events?includeMarkets=true&category=tech&start=0&end=35',
  ]

  const settled = await Promise.allSettled(
    queries.map((q) => fetch(`${JUP_PRED_BASE}${q}`, { headers }).then((r) => (r.ok ? r.json() : null))),
  )

  const seen = new Set<string>()
  const out: LiveJupMarket[] = []
  for (const res of settled) {
    if (res.status !== 'fulfilled' || !Array.isArray(res.value?.data)) continue
    out.push(...parseJupEventsToMarkets(res.value.data, seen, 4))
    if (out.length >= 450) break
  }
  return out.slice(0, 450)
}

const liveSearchCache = new Map<string, LiveJupMarket[]>()

async function searchLiveJupForTweet(body: string): Promise<LiveJupMarket[]> {
  const queries = buildJupiterSearchQueries(body)
  if (queries.length === 0) return []
  const headers = jupHeaders()
  const seen = new Set<string>()
  const out: LiveJupMarket[] = []

  for (const q of queries) {
    const key = q.toLowerCase()
    let found = liveSearchCache.get(key)
    if (!found) {
      try {
        const res = await fetch(
          `${JUP_PRED_BASE}/events/search?query=${encodeURIComponent(q)}&limit=10`,
          { headers },
        )
        const json = res.ok ? await res.json() : null
        const data = Array.isArray(json?.data) ? json.data : []
        found = parseJupEventsToMarkets(data, new Set<string>(), 3)
      } catch {
        found = []
      }
      liveSearchCache.set(key, found)
    }
    for (const m of found) {
      if (!seen.has(m.marketId)) {
        seen.add(m.marketId)
        out.push(m)
      }
    }
  }
  return out
}

// Stage 1: Combine static Jupiter pool + live per-tweet Jupiter search -> top 8 grounded candidates
async function getCandidatesForTweet(
  body: string,
  tweetCategory: string,
  staticMarkets: LiveJupMarket[],
): Promise<LiveJupMarket[]> {
  const tweetWords = extractWords(body)
  if (tweetWords.size === 0) return []
  const isSportsTweet = tweetCategory === 'sports' || SPORTS_TEXT_RE.test(body)

  const scorePool = (pool: LiveJupMarket[], requireOverlap: boolean) => {
    const scored: Array<{ market: LiveJupMarket; score: number }> = []
    for (const m of pool) {
      if (SPORTS_CATS.has(m.category) && !isSportsTweet) continue
      if (tweetCategory === 'sports' && !SPORTS_CATS.has(m.category) && !SPORTS_TEXT_RE.test(m.question)) continue

      let totalHits = 0
      let specificHits = 0
      for (const w of tweetWords) {
        if (m.wordSet.has(w)) {
          totalHits++
          if (!AMBIGUOUS.has(w)) specificHits++
        }
      }
      if (requireOverlap && specificHits === 0 && totalHits < 3) continue
      if (!requireOverlap && specificHits === 0 && totalHits < 1) continue
      scored.push({ market: m, score: specificHits * 3 + totalHits })
    }
    return scored
  }

  const staticScored = scorePool(staticMarkets, true)
  staticScored.sort((a, b) => b.score - a.score)

  // Always augment with live Jupiter /events/search when static hits are thin (< 4 candidates)
  const merged = new Map<string, { market: LiveJupMarket; score: number }>()
  for (const s of staticScored.slice(0, 6)) merged.set(s.market.marketId, s)

  if (merged.size < 4) {
    const searched = await searchLiveJupForTweet(body)
    const searchScored = scorePool(searched, false)
    for (const s of searchScored) {
      const prev = merged.get(s.market.marketId)
      if (!prev || s.score > prev.score) merged.set(s.market.marketId, s)
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((s) => s.market)
}

function detectPerpCoin(text: string): 'SOL' | 'ETH' | 'BTC' | null {
  const s = text.toLowerCase()
  if (/(\$sol\b|\bsolana\b|\bjupiter\b|\bjlp\b|\bphantom\b)/.test(s)) return 'SOL'
  if (/(\$btc\b|\bbitcoin\b|\bibit\b|\bmicrostrategy\b)/.test(s)) return 'BTC'
  if (/(\$eth\b|\bethereum\b|\bvitalik\b|\bether\b)/.test(s)) return 'ETH'
  return null
}

// Stage 2: Per-tweet LLM judge against ONLY its 1..8 grounded candidate markets
async function verifySingleTweet(
  body: string,
  candidates: LiveJupMarket[],
  cfg: { apiUrl: string; apiKey: string; model: string },
): Promise<{ marketId: string | null; question: string | null; reason: string | null }> {
  if (candidates.length === 0) return { marketId: null, question: null, reason: null }

  const list = candidates
    .map((c, idx) => `${idx + 1}. [${c.category}] ${c.question} (${c.yesPct}% Yes)`)
    .join('\n')

  const prompt = [
    'You are a sharp, accurate financial prediction market matcher.',
    `Pick a number (1-${candidates.length}) if the tweet is genuinely relevant to that market (news, commentary, clip, or data about that same person, policy, asset, team, conflict, or event).`,
    'Return {"choice":0,"reason":null} if NONE of the candidates actually relate to what the tweet is about (never force unrelated matches on a single coincidental word like "Academy" or a random country).',
    '',
    `TWEET: "${body.replace(/\s+/g, ' ').slice(0, 320)}"`,
    '',
    'CANDIDATE MARKETS:',
    list,
    '',
    `Return STRICT JSON only: {"choice": 0-${candidates.length}, "reason": "5-word connection or null"}`,
  ].join('\n')

  try {
    const res = await fetch(cfg.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0,
        max_tokens: 120,
      }),
    })
    if (!res.ok) return { marketId: null, question: null, reason: null }
    const json: any = await res.json()
    const content = String(json?.choices?.[0]?.message?.content ?? '')
    const match = content.match(/\{[\s\S]*\}/)
    if (!match) return { marketId: null, question: null, reason: null }
    const parsed = JSON.parse(match[0])
    const choice = Number(parsed?.choice ?? 0)
    if (!Number.isInteger(choice) || choice < 1 || choice > candidates.length) {
      return { marketId: null, question: null, reason: null }
    }
    const chosen = candidates[choice - 1]
    const reason = parsed?.reason ? String(parsed.reason).slice(0, 120) : null
    return { marketId: chosen.marketId, question: chosen.question, reason }
  } catch {
    return { marketId: null, question: null, reason: null }
  }
}

export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'application/json')

  const cronSecret = (process.env.CRON_SECRET || '').trim()
  if (cronSecret) {
    const authHeader = String(req.headers?.authorization ?? '')
    const querySecret = String(req.query?.secret ?? '')
    if (authHeader !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      res.status(401).json({ error: 'Unauthorized' })
      return
    }
  }

  const supaUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!supaUrl || !supaKey) {
    res.status(500).json({ ok: false, error: 'Missing Supabase env vars' })
    return
  }

  const openaiKey = (process.env.OPENAI_API_KEY || '').trim()
  const xaiKey = (process.env.XAI_API_KEY || '').trim()
  const useOpenAI = Boolean(openaiKey && process.env.PREFER_OPENAI !== 'false')
  const apiKey = useOpenAI ? openaiKey : xaiKey
  if (!apiKey) {
    res.status(200).json({ ok: false, error: 'Set XAI_API_KEY or OPENAI_API_KEY in Vercel env vars.' })
    return
  }

  const cfg = {
    apiUrl: useOpenAI ? OPENAI_CHAT_URL : XAI_CHAT_URL,
    apiKey,
    model: useOpenAI
      ? (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim()
      : (process.env.XAI_MODEL || 'grok-4.20-0309-non-reasoning').trim(),
  }

  try {
    const supaHeaders = {
      apikey: supaKey,
      Authorization: `Bearer ${supaKey}`,
      'Content-Type': 'application/json',
    }

    const [rowsRes, markets] = await Promise.all([
      fetch(`${supaUrl}/rest/v1/twitter_posts?select=*&order=created_at.desc&limit=100`, {
        headers: supaHeaders,
      }).then((r) => (r.ok ? r.json() : [])),
      fetchLiveJupMarkets(),
    ])

    const rows: any[] = Array.isArray(rowsRes) ? rowsRes : []
    if (rows.length === 0) {
      res.status(200).json({ ok: true, scanned: 0, matched: 0, clearedBadMatches: 0 })
      return
    }

    let llmCalls = 0
    let matched = 0
    let matchedVideos = 0
    let cleared = 0
    const sampleMatches: Array<{ handle: string; hasVideo: boolean; tweet: string; market: string | null; perp: string | null }> = []
    const updatedRows: any[] = new Array(rows.length)
    const CONCURRENCY = 6

    for (let i = 0; i < rows.length; i += CONCURRENCY) {
      const slice = rows.slice(i, i + CONCURRENCY)
      const results = await Promise.all(
        slice.map(async (r) => {
          if (Number(r.match_score) === 10 && r.matched_market_id) {
            matched++
            if (r.video_url) matchedVideos++
            return r
          }
          const body = String(r.body ?? '')
          const cat = String(r.category ?? 'crypto').toLowerCase()
          const candidates = await getCandidatesForTweet(body, cat, markets)
          let marketId: string | null = null
          let marketQuestion: string | null = null
          let reason: string | null = null
          if (candidates.length > 0) {
            llmCalls++
            const judged = await verifySingleTweet(body, candidates, cfg)
            marketId = judged.marketId
            marketQuestion = judged.question
            reason = judged.reason
          }
          const perpCoin = detectPerpCoin(body)
          if (marketId || perpCoin) {
            matched++
            if (r.video_url) matchedVideos++
            if (sampleMatches.length < 15) {
              sampleMatches.push({
                handle: `@${r.author_handle}`,
                hasVideo: Boolean(r.video_url),
                tweet: body.replace(/\s+/g, ' ').slice(0, 90),
                market: marketQuestion,
                perp: perpCoin,
              })
            }
          } else if (r.matched_market_id || r.matched_perp_coin) {
            cleared++
          }
          return {
            ...r,
            matched_market_id: marketId,
            matched_perp_coin: perpCoin,
            match_score: marketId ? 9.5 : perpCoin ? 8.5 : 0,
            match_reason: reason,
            cached_at: new Date().toISOString(),
          }
        }),
      )
      for (let j = 0; j < results.length; j++) updatedRows[i + j] = results[j]
    }

    const upsert = await fetch(`${supaUrl}/rest/v1/twitter_posts?on_conflict=tweet_id`, {
      method: 'POST',
      headers: { ...supaHeaders, Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify(updatedRows),
    })

    res.status(200).json({
      ok: upsert.ok,
      provider: `${useOpenAI ? 'openai' : 'grok'}:${cfg.model}`,
      marketsIndexed: markets.length,
      scanned: rows.length,
      llmCalls,
      matched,
      matchedVideos,
      clearedBadMatches: cleared,
      supabaseStatus: upsert.status,
      sampleMatches,
      ranAt: new Date().toISOString(),
    })
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? 'Rematch failed' })
  }
}
