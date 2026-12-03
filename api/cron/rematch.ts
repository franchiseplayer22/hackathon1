// Vercel Serverless Endpoint: GET /api/cron/rematch?secret=...
// Nexus-grade 2-stage grounded matcher (eliminates LLM ID scrambling & cross-topic hallucinations):
//   Stage 1: Index ~400+ live open Jupiter Prediction markets; for EACH tweet, keyword pre-filter
//            (with ambiguous-word collision + sports firewall) to top 8 real candidate markets.
//            If 0 candidates overlap -> immediately NULL (never even calls the LLM!).
//   Stage 2: Ask Grok (or OpenAI gpt-4o-mini if OPENAI_API_KEY is set) for THAT SINGLE TWEET
//            to pick a numbered choice 1..8 or NONE.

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
  'per', 'yes', 'no', 'can', 'does', 'did', 'its', 'his', 'her', 'our', 'who', 'which', 'while', 'during',
  'before', 'between', 'through', 'above', 'below', 'because', 'some', 'such', 'other', 'each', 'every', 'both',
])

// Ambiguous collision words ported from Nexus newsIngestion.ts — cannot be the sole reason for a match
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
  btc: ['bitcoin'],
  bitcoin: ['btc'],
  eth: ['ethereum'],
  ethereum: ['eth'],
  sol: ['solana'],
  solana: ['sol'],
  fomc: ['fed', 'rate', 'powell'],
  fed: ['fomc', 'powell', 'federal'],
  cpi: ['inflation'],
  oil: ['crude', 'wti'],
  crude: ['oil', 'wti'],
  wti: ['oil', 'crude'],
  gta: ['gta6', 'grand', 'theft', 'auto', 'rockstar'],
  gta6: ['gta', 'grand', 'theft', 'auto', 'rockstar'],
  nvda: ['nvidia'],
  tsla: ['tesla'],
  elon: ['musk'],
  musk: ['elon'],
  lebanon: ['beirut', 'hezbollah', 'israel'],
  beirut: ['lebanon', 'hezbollah', 'israel'],
  gaza: ['israel', 'hamas', 'ceasefire'],
}

function extractWords(text: string): Set<string> {
  const cleaned = text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .toLowerCase()
  const out = new Set<string>()
  for (const w of cleaned.split(/\s+/)) {
    if (w.length < 3 || STOPWORDS.has(w)) continue
    out.add(w)
    const exp = ALIAS_EXPAND[w]
    if (exp) for (const e of exp) out.add(e)
  }
  return out
}

const SPORTS_CATS = new Set(['sports', 'esports'])

async function fetchLiveJupMarkets(): Promise<LiveJupMarket[]> {
  const apiKey = (process.env.VITE_JUP_API_KEY || process.env.JUP_API_KEY || '').trim()
  const headers: Record<string, string> = {}
  if (apiKey) headers['x-api-key'] = apiKey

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
    if (res.status !== 'fulfilled' || !res.value?.data) continue
    for (const ev of res.value.data) {
      const evTitle = String(ev?.metadata?.title ?? '').trim()
      const cat = String(ev?.category ?? 'crypto').toLowerCase()
      const markets: any[] = Array.isArray(ev?.markets) ? ev.markets : []
      let addedFromEvent = 0
      for (const m of markets) {
        if (m?.status !== 'open' || !m?.marketId) continue
        const id = String(m.marketId)
        if (seen.has(id)) continue
        const buyYes = Number(m?.pricing?.buyYesPriceUsd ?? 500_000) / 1_000_000
        const yesPct = Math.round(Math.max(1, Math.min(99, buyYes * 100)))
        // Skip <5% longshot noise submarkets (same as Nexus)
        if (markets.length > 1 && yesPct < 5) continue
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
        if (out.length >= 450) return out
        if (addedFromEvent >= 4) break
      }
    }
  }
  return out
}

// Stage 1: Deterministic keyword + collision + category pre-filter per tweet (top 8 candidates max)
function preFilterCandidates(
  body: string,
  tweetCategory: string,
  allMarkets: LiveJupMarket[],
): LiveJupMarket[] {
  const tweetWords = extractWords(body)
  if (tweetWords.size === 0) return []

  const scored: Array<{ market: LiveJupMarket; score: number }> = []
  for (const m of allMarkets) {
    // Hard sports/esports firewall
    if (SPORTS_CATS.has(m.category) && tweetCategory !== 'sports') continue
    if (tweetCategory === 'sports' && !SPORTS_CATS.has(m.category)) continue

    let totalHits = 0
    let specificHits = 0
    for (const w of tweetWords) {
      if (m.wordSet.has(w)) {
        totalHits++
        if (!AMBIGUOUS.has(w)) specificHits++
      }
    }
    // Must have at least 1 non-ambiguous specific word overlap (or 3+ total words)
    if (specificHits === 0 && totalHits < 3) continue
    if (totalHits < 1) continue

    const score = specificHits * 3 + totalHits
    scored.push({ market: m, score })
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, 8).map((s) => s.market)
}

function detectPerpCoin(text: string): 'SOL' | 'ETH' | 'BTC' | null {
  const s = text.toLowerCase()
  if (/(\$sol\b|\bsolana\b|\bjupiter\b|\bjlp\b|\bphantom\b)/.test(s)) return 'SOL'
  if (/(\$btc\b|\bbitcoin\b|\bibit\b|\bmicrostrategy\b)/.test(s)) return 'BTC'
  if (/(\$eth\b|\bethereum\b|\bvitalik\b|\bether\b)/.test(s)) return 'ETH'
  return null
}

// Stage 2: Per-tweet LLM verification against ONLY its 1..8 numbered keyword-grounded candidates
async function verifySingleTweet(
  body: string,
  candidates: LiveJupMarket[],
  cfg: { apiUrl: string; apiKey: string; model: string },
): Promise<{ marketId: string | null; reason: string | null }> {
  if (candidates.length === 0) return { marketId: null, reason: null }

  const list = candidates
    .map((c, idx) => `${idx + 1}. [${c.category}] ${c.question} (${c.yesPct}% Yes)`)
    .join('\n')

  const prompt = [
    'You are a strict relevance judge matching a tweet to a prediction market.',
    'Pick a number (1-' + candidates.length + ') ONLY if the tweet is DIRECTLY about that exact event/person/asset/game and would actually affect a trader betting on it.',
    'If none of the candidates are a clear, direct match, return {"choice":0,"reason":null}.',
    'NEVER stretch or force a match on a shared word or weak connection.',
    '',
    `TWEET: "${body.replace(/\s+/g, ' ').slice(0, 320)}"`,
    '',
    'CANDIDATE MARKETS:',
    list,
    '',
    'Return STRICT JSON only: {"choice": 0-' + candidates.length + ', "reason": "5-word direct connection or null"}',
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
    if (!res.ok) return { marketId: null, reason: null }
    const json: any = await res.json()
    const content = String(json?.choices?.[0]?.message?.content ?? '')
    const match = content.match(/\{[\s\S]*\}/)
    if (!match) return { marketId: null, reason: null }
    const parsed = JSON.parse(match[0])
    const choice = Number(parsed?.choice ?? 0)
    if (!Number.isInteger(choice) || choice < 1 || choice > candidates.length) {
      return { marketId: null, reason: null }
    }
    const chosen = candidates[choice - 1]
    const reason = parsed?.reason ? String(parsed.reason).slice(0, 120) : null
    return { marketId: chosen.marketId, reason }
  } catch {
    return { marketId: null, reason: null }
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

    // Run 2-stage grounded matching with concurrency limit of 8
    let llmCalls = 0
    let matched = 0
    let cleared = 0
    const updatedRows: any[] = new Array(rows.length)
    const CONCURRENCY = 8

    for (let i = 0; i < rows.length; i += CONCURRENCY) {
      const slice = rows.slice(i, i + CONCURRENCY)
      const results = await Promise.all(
        slice.map(async (r) => {
          // Keep explicit user manual picks (match_score === 10)
          if (Number(r.match_score) === 10 && r.matched_market_id) {
            matched++
            return r
          }
          const body = String(r.body ?? '')
          const cat = String(r.category ?? 'crypto').toLowerCase()
          const candidates = preFilterCandidates(body, cat, markets)
          let marketId: string | null = null
          let reason: string | null = null
          if (candidates.length > 0) {
            llmCalls++
            const judged = await verifySingleTweet(body, candidates, cfg)
            marketId = judged.marketId
            reason = judged.reason
          }
          const perpCoin = detectPerpCoin(body)
          if (marketId || perpCoin) matched++
          else if (r.matched_market_id || r.matched_perp_coin) cleared++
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
      clearedBadMatches: cleared,
      supabaseStatus: upsert.status,
      ranAt: new Date().toISOString(),
    })
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? 'Rematch failed' })
  }
}
