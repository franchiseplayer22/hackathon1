// Vercel Serverless Function: GET /api/twitter-feed
// Fetches latest market-moving Twitter/X posts, caches them in Supabase `twitter_posts`,
// and returns normalized tweets for client-side / cached Jupiter market matching.
//
// Supported upstream sources (first configured wins, with free live wire fallback):
//   1. TWITTER_API_IO_KEY  (https://api.twitterapi.io/twitter/tweet/advanced_search)
//   2. X_BEARER_TOKEN      (https://api.x.com/2/tweets/search/recent)
//   3. Free live TreeNews / breaking-wire public feed (real Twitter headlines from @tier10k, @DeItaone, @WatcherGuru, etc.)

const CURATED_ACCOUNTS = [
  'WatcherGuru',
  'tier10k',
  'DeItaone',
  'unusual_whales',
  'KobeissiLetter',
  'Polymarket',
  'JupiterExchange',
  'solana',
  'ShamsCharania',
]

interface RawCachedTweet {
  tweet_id: string
  author_handle: string
  author_name: string
  author_avatar: string | null
  author_verified: boolean
  body: string
  media_url: string | null
  video_url: string | null
  tweet_url: string
  category: string
  created_at: string
  source: string
}

function inferCategory(text: string): string {
  const s = text.toLowerCase()
  if (/\b(btc|bitcoin|eth|ethereum|sol|solana|jup|jupiter|crypto|defi|etf|coinbase|binance|memecoin|sec|altcoin|perps)\b/.test(s)) return 'crypto'
  if (/\b(nfl|nba|mlb|nhl|ufc|soccer|premier league|champions league|super bowl|lakers|celtics|chiefs|mahomes|lebron|espn|playoffs)\b/.test(s)) return 'sports'
  if (/\b(trump|biden|senate|congress|white house|tariff|election|president|iran|israel|ukraine|russia|china|ceasefire|nato|pentagon|supreme court)\b/.test(s)) return 'politics'
  if (/\b(fed|fomc|powell|cpi|inflation|gdp|rate cut|treasury|recession|jobs report|unemployment|s&p|nasdaq|yields|oil|gold)\b/.test(s)) return 'macro'
  if (/\b(openai|anthropic|claude|gpt|nvidia|nvda|apple|tesla|spacex|ai|meta|google|microsoft|sam altman|elon)\b/.test(s)) return 'tech'
  return 'crypto'
}

async function fetchFromTwitterApiIo(apiKey: string): Promise<RawCachedTweet[]> {
  const query = `(${CURATED_ACCOUNTS.map((a) => `from:${a}`).join(' OR ')}) -is:retweet -is:reply`
  const url = `https://api.twitterapi.io/twitter/tweet/advanced_search?query=${encodeURIComponent(query)}&queryType=Latest`
  const res = await fetch(url, { headers: { 'X-API-Key': apiKey } })
  if (!res.ok) return []
  const json: any = await res.json()
  const tweets: any[] = Array.isArray(json?.tweets) ? json.tweets : []
  return tweets
    .filter((t) => t?.id && t?.text)
    .slice(0, 30)
    .map((t) => {
      const handle = String(t.author?.userName ?? t.author?.screen_name ?? 'news').replace(/^@/, '')
      const firstMedia = t.extendedEntities?.media?.[0] ?? t.media?.[0]
      const mp4Variants = (firstMedia?.video_info?.variants ?? [])
        .filter((v: any) => v?.content_type === 'video/mp4' && v?.url)
        .sort((a: any, b: any) => (b.bitrate ?? 0) - (a.bitrate ?? 0))
      const videoUrl = mp4Variants[0]?.url ?? null
      const media = firstMedia?.media_url_https ?? firstMedia?.url ?? null
      return {
        tweet_id: String(t.id),
        author_handle: handle,
        author_name: String(t.author?.name ?? handle),
        author_avatar: t.author?.profilePicture ?? null,
        author_verified: Boolean(t.author?.isBlueVerified ?? true),
        body: String(t.text).trim(),
        media_url: media,
        video_url: videoUrl,
        tweet_url: `https://x.com/${handle}/status/${t.id}`,
        category: inferCategory(String(t.text)),
        created_at: t.createdAt ? new Date(t.createdAt).toISOString() : new Date().toISOString(),
        source: 'twitterapi.io',
      }
    })
}

async function fetchFromXBearer(token: string): Promise<RawCachedTweet[]> {
  const query = `(${CURATED_ACCOUNTS.slice(0, 6).map((a) => `from:${a}`).join(' OR ')}) -is:retweet -is:reply`
  const params = new URLSearchParams({
    query,
    max_results: '25',
    'tweet.fields': 'created_at,attachments',
    expansions: 'author_id,attachments.media_keys',
    'user.fields': 'name,username,profile_image_url,verified',
    'media.fields': 'url,preview_image_url',
  })
  const res = await fetch(`https://api.x.com/2/tweets/search/recent?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) return []
  const json: any = await res.json()
  const users = new Map<string, any>((json?.includes?.users ?? []).map((u: any) => [u.id, u]))
  const media = new Map<string, any>((json?.includes?.media ?? []).map((m: any) => [m.media_key, m]))
  return (json?.data ?? []).map((t: any) => {
    const u = users.get(t.author_id) ?? {}
    const handle = String(u.username ?? 'news')
    const mediaKey = t.attachments?.media_keys?.[0]
    const m = mediaKey ? media.get(mediaKey) : null
    return {
      tweet_id: String(t.id),
      author_handle: handle,
      author_name: String(u.name ?? handle),
      author_avatar: u.profile_image_url ?? null,
      author_verified: Boolean(u.verified ?? true),
      body: String(t.text).trim(),
      media_url: m?.url ?? m?.preview_image_url ?? null,
      video_url: null,
      tweet_url: `https://x.com/${handle}/status/${t.id}`,
      category: inferCategory(String(t.text)),
      created_at: t.created_at ?? new Date().toISOString(),
      source: 'x-api-v2',
    }
  })
}

async function fetchFromLiveWireFallback(): Promise<RawCachedTweet[]> {
  // 1) Tree of Alpha public breaking-news wire (aggregates real live X posts from tier10k, DeItaone, WatcherGuru, etc.)
  try {
    const res = await fetch('https://news.treeofalpha.com/api/news?limit=35', {
      headers: { 'User-Agent': 'yuso-wire/1.0' },
    })
    if (res.ok) {
      const items: any[] = await res.json()
      if (Array.isArray(items) && items.length > 0) {
        const mapped: RawCachedTweet[] = []
        for (const it of items) {
          const title = String(it.title ?? it.body ?? '').trim()
          if (!title || title.length < 12) continue
          const link = String(it.url ?? it.link ?? '')
          const xMatch = link.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i)
          const rawAuthor = xMatch?.[1] || String(it.info?.twitterId ? it.source : (it.source ?? 'wire')).replace(/^@/, '').replace(/\s+/g, '')
          const handle = /^[A-Za-z0-9_]{1,20}$/.test(rawAuthor) ? rawAuthor : 'WatcherGuru'
          const tweetId = xMatch?.[2] || String(it._id ?? it.id ?? `wire_${Math.abs(hashStr(title))}`)
          const ts = Number(it.time ?? Date.now())
          mapped.push({
            tweet_id: tweetId,
            author_handle: handle,
            author_name: String(it.sourceName ?? it.source ?? handle),
            author_avatar: it.icon ?? null,
            author_verified: true,
            body: title,
            media_url: it.image ?? null,
            video_url: null,
            tweet_url: xMatch ? link : `https://x.com/search?q=${encodeURIComponent(title.slice(0, 80))}`,
            category: inferCategory(title),
            created_at: new Date(ts > 1e12 ? ts : ts * 1000).toISOString(),
            source: 'tree-wire',
          })
          if (mapped.length >= 28) break
        }
        if (mapped.length > 0) return mapped
      }
    }
  } catch {}

  // 2) CryptoCompare public news fallback
  try {
    const res = await fetch('https://min-api.cryptocompare.com/data/v2/news/?lang=EN')
    if (res.ok) {
      const json: any = await res.json()
      const data: any[] = Array.isArray(json?.Data) ? json.Data : []
      return data.slice(0, 20).map((it) => {
        const handle = String(it.source ?? 'crypto').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 18) || 'cryptowire'
        return {
          tweet_id: `cc_${it.id}`,
          author_handle: handle,
          author_name: String(it.source_info?.name ?? handle),
          author_avatar: it.source_info?.img ?? null,
          author_verified: true,
          body: String(it.title ?? '').trim(),
          media_url: it.imageurl ?? null,
          video_url: null,
          tweet_url: String(it.url ?? 'https://x.com'),
          category: inferCategory(`${it.title ?? ''} ${it.categories ?? ''}`),
          created_at: new Date(Number(it.published_on ?? Date.now() / 1000) * 1000).toISOString(),
          source: 'cryptocompare',
        }
      })
    }
  } catch {}

  return []
}

function hashStr(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0
  return h
}

async function cacheToSupabase(tweets: RawCachedTweet[]): Promise<void> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key || tweets.length === 0) return
  try {
    await fetch(`${url}/rest/v1/twitter_posts?on_conflict=tweet_id`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify(tweets.map((t) => ({ ...t, cached_at: new Date().toISOString() }))),
    })
  } catch {}
}

export default async function handler(_req: any, res: any) {
  res.setHeader('Cache-Control', 's-maxage=90, stale-while-revalidate=180')
  res.setHeader('Content-Type', 'application/json')

  let tweets: RawCachedTweet[] = []
  try {
    if (process.env.TWITTER_API_IO_KEY) {
      tweets = await fetchFromTwitterApiIo(process.env.TWITTER_API_IO_KEY)
    } else if (process.env.X_BEARER_TOKEN) {
      tweets = await fetchFromXBearer(process.env.X_BEARER_TOKEN)
    }
    if (tweets.length === 0) {
      tweets = await fetchFromLiveWireFallback()
    }
    if (tweets.length > 0) {
      await cacheToSupabase(tweets)
    }
    res.status(200).json({ tweets, count: tweets.length, fetchedAt: new Date().toISOString() })
  } catch (e: any) {
    res.status(500).json({ error: e?.message ?? 'Failed to fetch Twitter feed', tweets: [] })
  }
}
