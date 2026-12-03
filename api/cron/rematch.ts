// Vercel Serverless Endpoint: GET /api/cron/rematch?secret=...
// Re-evaluates ALL cached rows in Supabase `twitter_posts` against live Jupiter Prediction
// markets + SOL/ETH/BTC perps using strict LLM semantic matching (Grok by default, or
// OpenAI gpt-4o-mini if OPENAI_API_KEY is set), wiping out any stale/garbage matches.

const JUP_PRED_BASE = 'https://api.jup.ag/prediction/v1'
const XAI_CHAT_URL = 'https://api.x.ai/v1/chat/completions'
const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions'

interface LiveJupMarket {
  marketId: string
  question: string
  category: string
  yesPct: number
}

async function fetchLiveJupMarkets(): Promise<LiveJupMarket[]> {
  const apiKey = (process.env.VITE_JUP_API_KEY || process.env.JUP_API_KEY || '').trim()
  const headers: Record<string, string> = {}
  if (apiKey) headers['x-api-key'] = apiKey

  const queries = [
    '/events?includeMarkets=true&filter=trending&start=0&end=30',
    '/events?includeMarkets=true&filter=live&start=0&end=20',
    '/events?includeMarkets=true&category=politics&start=0&end=25',
    '/events?includeMarkets=true&category=crypto&start=0&end=25',
    '/events?includeMarkets=true&category=economics&start=0&end=20',
    '/events?includeMarkets=true&category=sports&start=0&end=20',
    '/events?includeMarkets=true&category=culture&start=0&end=15',
    '/events?includeMarkets=true&category=tech&start=0&end=15',
  ]

  const settled = await Promise.allSettled(
    queries.map((q) => fetch(`${JUP_PRED_BASE}${q}`, { headers }).then((r) => (r.ok ? r.json() : null))),
  )

  const seen = new Set<string>()
  const out: LiveJupMarket[] = []

  for (const res of settled) {
    if (res.status !== 'fulfilled' || !res.value?.data) continue
    for (const ev of res.value.data) {
      const evTitle = String(ev?.metadata?.title ?? '')
      const cat = String(ev?.category ?? 'crypto').toLowerCase()
      const markets: any[] = Array.isArray(ev?.markets) ? ev.markets : []
      let addedFromEvent = 0
      for (const m of markets) {
        if (m?.status !== 'open' || !m?.marketId) continue
        const id = String(m.marketId)
        if (seen.has(id)) continue
        const buyYes = Number(m?.pricing?.buyYesPriceUsd ?? 500_000) / 1_000_000
        const yesPct = Math.round(Math.max(1, Math.min(99, buyYes * 100)))
        // Skip <4% longshot noise submarkets (same rule as Nexus)
        if (markets.length > 1 && yesPct < 4) continue
        seen.add(id)
        const mTitle = String(m.title ?? '')
        const question =
          markets.length > 1 && mTitle && mTitle !== evTitle ? `${evTitle} — ${mTitle}` : evTitle || mTitle
        if (!question) continue
        out.push({
          marketId: id,
          question: question.slice(0, 120),
          category: cat,
          yesPct,
        })
        addedFromEvent++
        if (out.length >= 130) return out
        if (addedFromEvent >= 3) break
      }
    }
  }
  return out
}

async function llmMatchBatch(
  posts: Array<{ tweet_id: string; body: string; category: string }>,
  markets: LiveJupMarket[],
): Promise<{
  provider: string
  matches: Map<string, { marketId: string | null; perpCoin: 'SOL' | 'ETH' | 'BTC' | null; reason: string | null }>
}> {
  const out = new Map<string, { marketId: string | null; perpCoin: 'SOL' | 'ETH' | 'BTC' | null; reason: string | null }>()
  const openaiKey = (process.env.OPENAI_API_KEY || '').trim()
  const xaiKey = (process.env.XAI_API_KEY || '').trim()
  const useOpenAI = Boolean(openaiKey && process.env.PREFER_OPENAI !== 'false')
  const apiUrl = useOpenAI ? OPENAI_CHAT_URL : XAI_CHAT_URL
  const apiKey = useOpenAI ? openaiKey : xaiKey
  const model = useOpenAI
    ? (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim()
    : (process.env.XAI_MODEL || 'grok-4.20-0309-non-reasoning').trim()

  if (!apiKey || posts.length === 0 || markets.length === 0) {
    return { provider: 'none', matches: out }
  }

  const validById = new Map(markets.map((m) => [m.marketId, m]))
  const marketLines = markets.map((m) => `${m.marketId} | [${m.category}] ${m.question} (${m.yesPct}% Yes)`).join('\n')
  const postLines = posts
    .map((p) => `${p.tweet_id} | [${p.category}] ${p.body.replace(/\s+/g, ' ').slice(0, 260)}`)
    .join('\n')

  const prompt = [
    'You are an ultra-strict financial prediction market matcher.',
    'For each tweet, assign a Jupiter marketId ONLY if the tweet is DIRECTLY about the exact event, person, asset, or game in that market and would make a trader act on it.',
    'STRICT REJECTION RULES (return marketId: null whenever in doubt):',
    '- NEVER match based on a single shared word (e.g. "Academy", "City", "United", "Open", "Gold", "Chicago").',
    '- NEVER match politics/war/crypto/tech/news tweets to sports or esports markets, or vice versa.',
    '- NEVER match corporate workshops, press releases, or generic opinion clips to random markets.',
    '- Only set perpCoin ("SOL", "ETH", or "BTC") if the tweet directly mentions or moves that specific coin.',
    '- It is MUCH better to return null than a bad match.',
    '',
    'LIVE JUPITER MARKETS:',
    marketLines,
    '',
    'TWEETS:',
    postLines,
    '',
    'Return STRICT JSON array only, one object per tweet_id:',
    '[{"tweet_id":"...","marketId":"...|null","perpCoin":"SOL|ETH|BTC|null","reason":"5-word reason or null"}]',
  ].join('\n')

  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0,
        max_tokens: 2000,
      }),
    })
    if (!res.ok) return { provider: `${useOpenAI ? 'openai' : 'grok'}:${model}`, matches: out }
    const json: any = await res.json()
    const content = String(json?.choices?.[0]?.message?.content ?? '')
    const start = content.indexOf('[')
    const end = content.lastIndexOf(']')
    if (start === -1 || end <= start) return { provider: `${useOpenAI ? 'openai' : 'grok'}:${model}`, matches: out }
    const parsed = JSON.parse(content.slice(start, end + 1))
    if (!Array.isArray(parsed)) return { provider: `${useOpenAI ? 'openai' : 'grok'}:${model}`, matches: out }

    const postCatMap = new Map(posts.map((p) => [p.tweet_id, p.category]))
    for (const item of parsed) {
      const id = String(item?.tweet_id ?? '')
      if (!id) continue
      const rawMid = item?.marketId ? String(item.marketId) : null
      const mkt = rawMid ? validById.get(rawMid) : null
      // Extra hard firewall against sports/esports bleed
      const pCat = postCatMap.get(id) ?? 'crypto'
      const mCat = mkt?.category ?? ''
      const crossSportsBad =
        ((mCat === 'sports' || mCat === 'esports') && pCat !== 'sports') ||
        (pCat === 'sports' && mCat !== 'sports' && mCat !== 'esports')
      const marketId = mkt && !crossSportsBad ? mkt.marketId : null
      const perpCoin =
        item?.perpCoin === 'SOL' || item?.perpCoin === 'ETH' || item?.perpCoin === 'BTC'
          ? item.perpCoin
          : null
      const reason = marketId && item?.reason ? String(item.reason).slice(0, 120) : null
      out.set(id, { marketId, perpCoin, reason })
    }
  } catch {}

  return { provider: `${useOpenAI ? 'openai' : 'grok'}:${model}`, matches: out }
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

  if (!process.env.XAI_API_KEY && !process.env.OPENAI_API_KEY) {
    res.status(200).json({ ok: false, error: 'Set XAI_API_KEY or OPENAI_API_KEY in Vercel env vars.' })
    return
  }

  try {
    const supaHeaders = {
      apikey: supaKey,
      Authorization: `Bearer ${supaKey}`,
      'Content-Type': 'application/json',
    }

    // 1) Load recent cached rows from Supabase + live Jupiter markets in parallel
    const [rowsRes, markets] = await Promise.all([
      fetch(`${supaUrl}/rest/v1/twitter_posts?select=*&order=created_at.desc&limit=100`, {
        headers: supaHeaders,
      }).then((r) => (r.ok ? r.json() : [])),
      fetchLiveJupMarkets(),
    ])

    const rows: any[] = Array.isArray(rowsRes) ? rowsRes : []
    if (rows.length === 0) {
      res.status(200).json({ ok: true, scanned: 0, matched: 0, cleared: 0 })
      return
    }

    // 2) Run strict LLM matching in batches of 25
    const BATCH = 25
    const batches: any[][] = []
    for (let i = 0; i < rows.length; i += BATCH) batches.push(rows.slice(i, i + BATCH))

    const batchOutputs = await Promise.all(
      batches.map((b) =>
        llmMatchBatch(
          b.map((r) => ({ tweet_id: String(r.tweet_id), body: String(r.body ?? ''), category: String(r.category ?? 'crypto') })),
          markets,
        ),
      ),
    )

    const provider = batchOutputs[0]?.provider ?? 'none'
    const merged = new Map<string, { marketId: string | null; perpCoin: 'SOL' | 'ETH' | 'BTC' | null; reason: string | null }>()
    for (const out of batchOutputs) {
      out.matches.forEach((v, k) => merged.set(k, v))
    }

    let matched = 0
    let cleared = 0
    const updatedRows = rows.map((r) => {
      // Preserve explicit manual user picks (match_score === 10)
      if (Number(r.match_score) === 10 && r.matched_market_id) {
        matched++
        return r
      }
      const resMatch = merged.get(String(r.tweet_id))
      const marketId = resMatch?.marketId ?? null
      const perpCoin = resMatch?.perpCoin ?? null
      const reason = resMatch?.reason ?? null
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
    })

    const upsert = await fetch(`${supaUrl}/rest/v1/twitter_posts?on_conflict=tweet_id`, {
      method: 'POST',
      headers: { ...supaHeaders, Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify(updatedRows),
    })

    res.status(200).json({
      ok: upsert.ok,
      provider,
      marketsIndexed: markets.length,
      scanned: rows.length,
      matched,
      clearedBadMatches: cleared,
      supabaseStatus: upsert.status,
      ranAt: new Date().toISOString(),
    })
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? 'Rematch failed' })
  }
}
