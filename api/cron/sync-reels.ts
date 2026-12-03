// Vercel Cron / Serverless Endpoint: GET /api/cron/sync-reels
// Runs on a schedule (GitHub Actions every 15m or Vercel Cron) to:
//   1. Pull live open Jupiter Prediction markets (Polymarket + Kalshi on Solana)
//   2. Query xAI Grok (`POST https://api.x.ai/v1/responses` with `x_search`) to find
//      viral breaking X posts + video clips and semantically match them to exact Jupiter marketIds + SOL/ETH/BTC perps
//   3. Hydrate every tweet via FxTwitter to verify authenticity + extract direct MP4 `video_url`
//   4. Cache all verified reels into Supabase `twitter_posts`

const JUP_PRED_BASE = 'https://api.jup.ag/prediction/v1'
const XAI_RESPONSES_URL = 'https://api.x.ai/v1/responses'

interface LiveJupMarketSummary {
  marketId: string
  question: string
  category: string
  yesPct: number
}

interface GrokPick {
  tweetUrl: string
  marketId?: string | null
  perpCoin?: 'SOL' | 'ETH' | 'BTC' | null
  category?: string
  reason?: string
}

async function fetchLiveJupMarkets(): Promise<LiveJupMarketSummary[]> {
  const apiKey = (process.env.VITE_JUP_API_KEY || process.env.JUP_API_KEY || '').trim()
  const headers: Record<string, string> = {}
  if (apiKey) headers['x-api-key'] = apiKey

  const queries = [
    '/events?includeMarkets=true&filter=trending&start=0&end=25',
    '/events?includeMarkets=true&filter=live&start=0&end=15',
    '/events?includeMarkets=true&category=crypto&start=0&end=12',
    '/events?includeMarkets=true&category=politics&start=0&end=12',
    '/events?includeMarkets=true&category=economics&start=0&end=10',
    '/events?includeMarkets=true&category=sports&start=0&end=10',
  ]

  const settled = await Promise.allSettled(
    queries.map((q) => fetch(`${JUP_PRED_BASE}${q}`, { headers }).then((r) => (r.ok ? r.json() : null))),
  )

  const seen = new Set<string>()
  const out: LiveJupMarketSummary[] = []

  for (const res of settled) {
    if (res.status !== 'fulfilled' || !res.value?.data) continue
    for (const ev of res.value.data) {
      const evTitle = String(ev?.metadata?.title ?? '')
      const cat = String(ev?.category ?? 'crypto').toLowerCase()
      const markets: any[] = Array.isArray(ev?.markets) ? ev.markets : []
      for (const m of markets) {
        if (m?.status !== 'open' || !m?.marketId) continue
        const id = String(m.marketId)
        if (seen.has(id)) continue
        seen.add(id)
        const buyYes = Number(m?.pricing?.buyYesPriceUsd ?? 500_000) / 1_000_000
        const mTitle = String(m.title ?? '')
        const question =
          markets.length > 1 && mTitle && mTitle !== evTitle ? `${evTitle} — ${mTitle}` : evTitle || mTitle
        if (!question) continue
        out.push({
          marketId: id,
          question: question.slice(0, 120),
          category: cat,
          yesPct: Math.round(Math.max(1, Math.min(99, buyYes * 100))),
        })
        if (out.length >= 50) return out
      }
    }
  }
  return out
}

function extractResponseText(json: any): string {
  if (typeof json?.output_text === 'string' && json.output_text.trim()) return json.output_text
  const outputs: any[] = Array.isArray(json?.output) ? json.output : []
  const chunks: string[] = []
  for (const item of outputs) {
    if (typeof item?.text === 'string') chunks.push(item.text)
    if (Array.isArray(item?.content)) {
      for (const c of item.content) {
        if (typeof c?.text === 'string') chunks.push(c.text)
      }
    }
  }
  return chunks.join('\n')
}

function parseJsonArrayFromText(raw: string): GrokPick[] {
  const stripped = raw.replace(/```json\s*/gi, '').replace(/```/g, '').trim()
  const start = stripped.indexOf('[')
  const end = stripped.lastIndexOf(']')
  if (start === -1 || end <= start) return []
  try {
    const parsed = JSON.parse(stripped.slice(start, end + 1))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

async function discoverAndMatchWithGrok(
  apiKey: string,
  markets: LiveJupMarketSummary[],
): Promise<GrokPick[]> {
  const model = (process.env.XAI_MODEL || 'grok-4.20-0309-non-reasoning').trim()
  const yesterday = new Date(Date.now() - 36 * 3600 * 1000).toISOString().slice(0, 10)
  const marketList = markets
    .slice(0, 40)
    .map((m) => `${m.marketId} | ${m.question} (${m.yesPct}% Yes)`)
    .join('\n')

  const prompt = [
    'Use x_search to find 16 real, high-engagement X posts from the last 24 hours that directly move crypto, politics, macro, sports, or tech markets.',
    'PRIORITIZE posts that include embedded video clips, interviews, highlights, or breaking news.',
    'Match each post to the SINGLE best live Jupiter Prediction marketId from the list below (or null if none fit), AND set perpCoin to "SOL", "ETH", or "BTC" if the post directly moves that perp (otherwise null).',
    'ONLY use exact real status URLs found by x_search (format https://x.com/<handle>/status/<id>). Never invent a URL or marketId.',
    '',
    'LIVE JUPITER PREDICTION MARKETS:',
    marketList || '(none loaded — set marketId to null and focus on SOL/ETH/BTC perps)',
    '',
    'Return STRICT JSON array only, no markdown or commentary:',
    '[{"tweetUrl":"https://x.com/handle/status/123","marketId":"POLY-... or null","perpCoin":"SOL|ETH|BTC|null","category":"crypto|politics|macro|sports|tech","reason":"5-word angle"}]',
  ].join('\n')

  const res = await fetch(XAI_RESPONSES_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      input: [{ role: 'user', content: prompt }],
      tools: [{ type: 'x_search', from_date: yesterday }],
    }),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`xAI Grok error ${res.status}: ${errText.slice(0, 200)}`)
  }

  const json = await res.json()
  const text = extractResponseText(json)
  return parseJsonArrayFromText(text)
}

async function hydrateViaFxTwitter(pick: GrokPick, validMarketIds: Set<string>) {
  const m = String(pick.tweetUrl ?? '')
    .trim()
    .match(/(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/([A-Za-z0-9_]{1,20})\/status\/(\d+)/i)
  if (!m) return null
  const [, handle, tweetId] = m

  try {
    const res = await fetch(`https://api.fxtwitter.com/${handle}/status/${tweetId}`, {
      headers: { 'User-Agent': 'yuso-reels-cron/1.0' },
    })
    if (!res.ok) return null
    const json: any = await res.json()
    const t = json?.tweet
    if (!t?.text) return null

    const resolvedHandle = String(t.author?.screen_name ?? handle)
    const video = t.media?.videos?.[0] ?? null
    const videoUrl = video?.url ?? null
    const mediaUrl = video?.thumbnail_url ?? t.media?.photos?.[0]?.url ?? null
    const rawCat = String(pick.category ?? 'crypto').toLowerCase()
    const category = ['crypto', 'politics', 'macro', 'sports', 'tech'].includes(rawCat) ? rawCat : 'crypto'
    const marketId =
      pick.marketId && (validMarketIds.size === 0 || validMarketIds.has(String(pick.marketId)))
        ? String(pick.marketId)
        : null
    const perpCoin =
      pick.perpCoin === 'SOL' || pick.perpCoin === 'ETH' || pick.perpCoin === 'BTC'
        ? pick.perpCoin
        : null

    return {
      tweet_id: String(t.id ?? tweetId),
      author_handle: resolvedHandle,
      author_name: String(t.author?.name ?? resolvedHandle),
      author_avatar: t.author?.avatar_url ?? null,
      author_verified: Boolean(t.author?.verified ?? true),
      body: String(t.text).trim(),
      media_url: mediaUrl,
      video_url: videoUrl,
      tweet_url: `https://x.com/${resolvedHandle}/status/${tweetId}`,
      category,
      created_at: t.created_timestamp
        ? new Date(Number(t.created_timestamp) * 1000).toISOString()
        : new Date().toISOString(),
      cached_at: new Date().toISOString(),
      matched_market_id: marketId,
      matched_perp_coin: perpCoin,
      match_score: marketId ? 9.5 : perpCoin ? 8.0 : 5.0,
      match_reason: pick.reason ? String(pick.reason).slice(0, 120) : null,
      source: 'grok-x-search',
    }
  } catch {
    return null
  }
}

async function upsertRows(rows: any[]): Promise<{ ok: boolean; status: number }> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key || rows.length === 0) return { ok: false, status: 0 }

  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates',
  }

  let res = await fetch(`${url}/rest/v1/twitter_posts?on_conflict=tweet_id`, {
    method: 'POST',
    headers,
    body: JSON.stringify(rows),
  })

  // Fallback if `video_url` / `match_reason` migration hasn't been applied yet
  if (!res.ok) {
    const stripped = rows.map(({ video_url: _v, match_reason: _r, ...rest }) => rest)
    res = await fetch(`${url}/rest/v1/twitter_posts?on_conflict=tweet_id`, {
      method: 'POST',
      headers,
      body: JSON.stringify(stripped),
    })
  }
  return { ok: res.ok, status: res.status }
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

  const xaiKey = (process.env.XAI_API_KEY || '').trim()
  if (!xaiKey) {
    res.status(200).json({
      ok: false,
      skipped: true,
      reason: 'Set XAI_API_KEY in Vercel env vars to activate Grok x_search reels sync.',
    })
    return
  }

  try {
    const markets = await fetchLiveJupMarkets()
    const validIds = new Set(markets.map((m) => m.marketId))
    const picks = await discoverAndMatchWithGrok(xaiKey, markets)

    const hydrated = (
      await Promise.all(picks.slice(0, 20).map((p) => hydrateViaFxTwitter(p, validIds)))
    ).filter((x): x is NonNullable<typeof x> => x !== null)

    // Dedupe by tweet_id
    const byId = new Map(hydrated.map((row) => [row.tweet_id, row]))
    const rows = Array.from(byId.values())

    const db = await upsertRows(rows)
    const withVideo = rows.filter((r) => Boolean(r.video_url)).length

    res.status(200).json({
      ok: true,
      source: 'grok-x-search',
      marketsIndexed: markets.length,
      grokPicks: picks.length,
      verifiedSynced: rows.length,
      withVideo,
      supabaseStatus: db.status,
      ranAt: new Date().toISOString(),
    })
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? 'Sync failed' })
  }
}
