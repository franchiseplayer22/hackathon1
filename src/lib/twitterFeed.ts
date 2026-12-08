// Client-side Twitter/X wire fetcher + FxTwitter single-tweet importer.
// Calls our Vercel serverless routes (/api/twitter-feed, /api/import-tweet) in production
// and falls back gracefully to direct public feeds during local `vite` dev.

export type WireCategory = 'all' | 'crypto' | 'politics' | 'macro' | 'sports' | 'culture' | 'tech'

export interface PortedTweet {
  tweetId: string
  authorHandle: string
  authorName: string
  authorAvatar?: string | null
  authorVerified: boolean
  body: string
  mediaUrl?: string | null
  videoUrl?: string | null
  tweetUrl: string
  category: Exclude<WireCategory, 'all'>
  createdAt: string
  matchedMarketId?: string | null
  matchedPerpCoin?: 'SOL' | 'ETH' | 'BTC' | null
  matchScore?: number | null
  matchReason?: string | null
  source?: string
}

export function inferTweetCategory(text: string): Exclude<WireCategory, 'all'> {
  const s = text.toLowerCase()
  if (/\b(btc|bitcoin|eth|ethereum|sol|solana|jup|jupiter|crypto|defi|etf|coinbase|binance|memecoin|sec|altcoin|perps)\b/.test(s)) return 'crypto'
  if (/\b(nfl|nba|mlb|nhl|ufc|soccer|premier league|champions league|super bowl|lakers|celtics|chiefs|mahomes|lebron|espn|playoffs)\b/.test(s)) return 'sports'
  if (/\b(trump|biden|senate|congress|white house|tariff|election|president|iran|israel|ukraine|russia|china|ceasefire|nato|pentagon|supreme court)\b/.test(s)) return 'politics'
  if (/\b(fed|fomc|powell|cpi|inflation|gdp|rate cut|treasury|recession|jobs report|unemployment|s&p|nasdaq|yields|oil|gold)\b/.test(s)) return 'macro'
  if (/\b(openai|anthropic|claude|gpt|nvidia|nvda|apple|tesla|spacex|ai|meta|google|microsoft|sam altman|elon)\b/.test(s)) return 'tech'
  if (/\b(hip hop|rap|viral|celebrity|movie|album|tiktok|oscar|grammy|netflix|music|fight|drama|meme)\b/.test(s)) return 'culture'
  return 'crypto'
}

export function normalizeCachedRow(r: any): PortedTweet {
  const rawCat = String(r.category ?? 'crypto').toLowerCase()
  const category = (['crypto', 'politics', 'macro', 'sports', 'culture', 'tech'].includes(rawCat)
    ? rawCat
    : inferTweetCategory(String(r.body ?? ''))) as Exclude<WireCategory, 'all'>
  const coin = r.matched_perp_coin ?? r.matchedPerpCoin ?? null
  return {
    tweetId: String(r.tweet_id ?? r.tweetId),
    authorHandle: String(r.author_handle ?? r.authorHandle ?? 'wire').replace(/^@/, ''),
    authorName: String(r.author_name ?? r.authorName ?? r.author_handle ?? 'Wire'),
    authorAvatar: r.author_avatar ?? r.authorAvatar ?? null,
    authorVerified: Boolean(r.author_verified ?? r.authorVerified ?? true),
    body: String(r.body ?? '').trim(),
    mediaUrl: r.media_url ?? r.mediaUrl ?? null,
    videoUrl: r.video_url ?? r.videoUrl ?? null,
    tweetUrl: String(r.tweet_url ?? r.tweetUrl ?? 'https://x.com'),
    category,
    createdAt: r.created_at ?? r.createdAt ?? new Date().toISOString(),
    matchedMarketId: r.matched_market_id ?? r.matchedMarketId ?? null,
    matchedPerpCoin: coin === 'SOL' || coin === 'ETH' || coin === 'BTC' ? coin : null,
    matchScore: r.match_score != null ? Number(r.match_score) : null,
    matchReason: r.match_reason ?? r.matchReason ?? null,
    source: r.source ?? 'wire',
  }
}

function hashStr(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0
  return h
}

// High-signal fallback breaking tweets if upstream APIs are offline/rate-limited
const FALLBACK_WIRE: PortedTweet[] = [
  {
    tweetId: 'seed_x_1',
    authorHandle: 'WatcherGuru',
    authorName: 'Watcher.Guru',
    authorVerified: true,
    body: 'JUST IN: Bitcoin surges past key resistance as spot BTC ETF inflows top $600M in a single session. $BTC $SOL',
    tweetUrl: 'https://x.com/WatcherGuru',
    category: 'crypto',
    createdAt: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
    source: 'wire-seed',
  },
  {
    tweetId: 'seed_x_2',
    authorHandle: 'JupiterExchange',
    authorName: 'Jupiter',
    authorVerified: true,
    body: 'Solana DEX and perpetuals volume hits fresh weekly highs on Jupiter. On-chain liquidity keeps deepening across $SOL $ETH $BTC perps and prediction markets.',
    tweetUrl: 'https://x.com/JupiterExchange',
    category: 'crypto',
    createdAt: new Date(Date.now() - 22 * 60 * 1000).toISOString(),
    source: 'wire-seed',
  },
  {
    tweetId: 'seed_x_3',
    authorHandle: 'KobeissiLetter',
    authorName: 'The Kobeissi Letter',
    authorVerified: true,
    body: 'BREAKING: Markets now pricing shifting odds for a December Fed rate cut after the latest inflation and jobs print. Powell speaks next week.',
    tweetUrl: 'https://x.com/KobeissiLetter',
    category: 'macro',
    createdAt: new Date(Date.now() - 39 * 60 * 1000).toISOString(),
    source: 'wire-seed',
  },
  {
    tweetId: 'seed_x_4',
    authorHandle: 'unusual_whales',
    authorName: 'unusual_whales',
    authorVerified: true,
    body: 'BREAKING: White House weighs new tariff adjustments on China imports ahead of next week trade talks, per Reuters. Trump comments expected shortly.',
    tweetUrl: 'https://x.com/unusual_whales',
    category: 'politics',
    createdAt: new Date(Date.now() - 55 * 60 * 1000).toISOString(),
    source: 'wire-seed',
  },
  {
    tweetId: 'seed_x_5',
    authorHandle: 'tier10k',
    authorName: 'db',
    authorVerified: true,
    body: 'OpenAI and Anthropic accelerating frontier AI model launches this month as NVIDIA GPU demand stays supply-constrained through 2026.',
    tweetUrl: 'https://x.com/tier10k',
    category: 'tech',
    createdAt: new Date(Date.now() - 78 * 60 * 1000).toISOString(),
    source: 'wire-seed',
  },
  {
    tweetId: 'seed_x_6',
    authorHandle: 'ShamsCharania',
    authorName: 'Shams Charania',
    authorVerified: true,
    body: 'NBA championship contenders heating up — Thunder and Celtics separate at the top of the standings heading into December.',
    tweetUrl: 'https://x.com/ShamsCharania',
    category: 'sports',
    createdAt: new Date(Date.now() - 105 * 60 * 1000).toISOString(),
    source: 'wire-seed',
  },
]

/** Fetches fresh tweets from /api/twitter-feed (Vercel) or direct public live wire fallback. */
export async function fetchFreshTwitterWire(): Promise<PortedTweet[]> {
  // 1) Try Vercel serverless endpoint (handles X API / TwitterAPI.io / TreeNews + server-side Supabase caching)
  try {
    const res = await fetch('/api/twitter-feed')
    const ct = res.headers.get('content-type') ?? ''
    if (res.ok && ct.includes('application/json')) {
      const json = await res.json()
      if (Array.isArray(json?.tweets) && json.tweets.length > 0) {
        return json.tweets.map(normalizeCachedRow)
      }
    }
  } catch {}

  // 2) Direct client fallback: Tree of Alpha live breaking news wire
  try {
    const res = await fetch('https://news.treeofalpha.com/api/news?limit=28')
    if (res.ok) {
      const items: any[] = await res.json()
      if (Array.isArray(items) && items.length > 0) {
        const mapped: PortedTweet[] = []
        for (const it of items) {
          const title = String(it.title ?? it.body ?? '').trim()
          if (!title || title.length < 12) continue
          const link = String(it.url ?? it.link ?? '')
          const xMatch = link.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i)
          const rawAuthor = xMatch?.[1] || String(it.source ?? 'wire').replace(/^@/, '').replace(/\s+/g, '')
          const handle = /^[A-Za-z0-9_]{1,20}$/.test(rawAuthor) ? rawAuthor : 'WatcherGuru'
          const tweetId = xMatch?.[2] || String(it._id ?? it.id ?? `wire_${Math.abs(hashStr(title))}`)
          const ts = Number(it.time ?? Date.now())
          mapped.push({
            tweetId,
            authorHandle: handle,
            authorName: String(it.sourceName ?? it.source ?? handle),
            authorAvatar: it.icon ?? null,
            authorVerified: true,
            body: title,
            mediaUrl: it.image ?? null,
            tweetUrl: xMatch ? link : `https://x.com/search?q=${encodeURIComponent(title.slice(0, 80))}`,
            category: inferTweetCategory(title),
            createdAt: new Date(ts > 1e12 ? ts : ts * 1000).toISOString(),
            source: 'tree-wire',
          })
          if (mapped.length >= 25) break
        }
        if (mapped.length > 0) return mapped
      }
    }
  } catch {}

  // 3) CryptoCompare public news fallback
  try {
    const res = await fetch('https://min-api.cryptocompare.com/data/v2/news/?lang=EN')
    if (res.ok) {
      const json = await res.json()
      const data: any[] = Array.isArray(json?.Data) ? json.Data : []
      if (data.length > 0) {
        return data.slice(0, 20).map((it) => {
          const handle = String(it.source ?? 'cryptowire').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 18) || 'cryptowire'
          return {
            tweetId: `cc_${it.id}`,
            authorHandle: handle,
            authorName: String(it.source_info?.name ?? handle),
            authorAvatar: it.source_info?.img ?? null,
            authorVerified: true,
            body: String(it.title ?? '').trim(),
            mediaUrl: it.imageurl ?? null,
            tweetUrl: String(it.url ?? 'https://x.com'),
            category: inferTweetCategory(`${it.title ?? ''} ${it.categories ?? ''}`),
            createdAt: new Date(Number(it.published_on ?? Date.now() / 1000) * 1000).toISOString(),
            source: 'cryptocompare',
          }
        })
      }
    }
  } catch {}

  return FALLBACK_WIRE
}

/** Imports any live X/Twitter post URL via /api/import-tweet or FxTwitter public API. */
export async function importTweetFromUrl(rawUrl: string, opts: { preview?: boolean } = {}): Promise<PortedTweet> {
  const m = rawUrl.trim().match(/(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/([A-Za-z0-9_]{1,20})\/status\/(\d+)/i)
  if (!m) {
    throw new Error('Paste a valid X link (e.g. https://x.com/user/status/...)')
  }
  const [, handle, tweetId] = m

  // 1) Try Vercel API route first
  try {
    const res = await fetch(`/api/import-tweet?url=${encodeURIComponent(rawUrl.trim())}${opts.preview ? '&preview=1' : ''}`)
    const ct = res.headers.get('content-type') ?? ''
    if (ct.includes('application/json')) {
      const json = await res.json()
      if (res.ok && json?.tweet) return normalizeCachedRow(json.tweet)
      if (!res.ok && json?.error) throw new Error(json.error)
    }
  } catch (e: any) {
    if (e?.message && !e.message.includes('fetch')) throw e
  }

  // 2) Direct FxTwitter public JSON fallback (works in local dev too)
  const fxRes = await fetch(`https://api.fxtwitter.com/${handle}/status/${tweetId}`)
  if (!fxRes.ok) throw new Error('Could not load that tweet (private or deleted).')
  const json = await fxRes.json()
  const t = json?.tweet
  if (!t?.text) throw new Error('Tweet text unavailable.')

  const resolvedHandle = String(t.author?.screen_name ?? handle)
  const extractVid = (obj: any) => {
    if (obj?.media?.videos?.[0]?.url) {
      return { url: obj.media.videos[0].url, thumb: obj.media.videos[0].thumbnail_url ?? null }
    }
    const vid = (obj?.media?.all ?? []).find((m: any) => (m?.type === 'video' || m?.type === 'gif') && m?.url)
    if (vid) return { url: vid.url, thumb: vid.thumbnail_url ?? null }
    return null
  }
  const video = extractVid(t) ?? (t.quote ? extractVid(t.quote) : null)
  return {
    tweetId: String(t.id ?? tweetId),
    authorHandle: resolvedHandle,
    authorName: String(t.author?.name ?? resolvedHandle),
    authorAvatar: t.author?.avatar_url ?? null,
    authorVerified: Boolean(t.author?.verified ?? false),
    body: String(t.text).trim(),
    mediaUrl: video?.thumb ?? t.media?.photos?.[0]?.url ?? null,
    videoUrl: video?.url ?? null,
    tweetUrl: `https://x.com/${resolvedHandle}/status/${tweetId}`,
    category: inferTweetCategory(String(t.text)),
    createdAt: t.created_timestamp
      ? new Date(Number(t.created_timestamp) * 1000).toISOString()
      : new Date().toISOString(),
    source: 'fxtwitter-import',
  }
}
