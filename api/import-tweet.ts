// Vercel Serverless Function: GET /api/import-tweet?url=https://x.com/user/status/123456
// Fetches any live public X/Twitter post (including embedded MP4 video_url) via FxTwitter,
// caches it in Supabase `twitter_posts`, and returns the normalized post.
// With `&preview=1` it only looks the post up: nothing is cached, so it never reaches the feed.

function parseTweetUrl(raw: string): { handle: string; tweetId: string } | null {
  const m = raw.trim().match(/(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/([A-Za-z0-9_]{1,20})\/status\/(\d+)/i)
  if (!m) return null
  return { handle: m[1], tweetId: m[2] }
}

function inferCategory(text: string): string {
  const s = text.toLowerCase()
  if (/\b(btc|bitcoin|eth|ethereum|sol|solana|jup|jupiter|crypto|defi|etf|coinbase|binance|memecoin|perps)\b/.test(s)) return 'crypto'
  if (/\b(nfl|nba|mlb|nhl|ufc|soccer|super bowl|lakers|celtics|chiefs|playoffs)\b/.test(s)) return 'sports'
  if (/\b(trump|biden|senate|congress|white house|tariff|election|president|iran|israel|ukraine|russia|china|ceasefire)\b/.test(s)) return 'politics'
  if (/\b(fed|fomc|powell|cpi|inflation|gdp|rate cut|treasury|recession|jobs|s&p|nasdaq)\b/.test(s)) return 'macro'
  if (/\b(openai|anthropic|claude|gpt|nvidia|apple|tesla|spacex|ai|meta|google|microsoft)\b/.test(s)) return 'tech'
  return 'crypto'
}

export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'application/json')
  const rawUrl = String(req.query?.url ?? '').trim()
  const preview = String(req.query?.preview ?? '') === '1'
  const parsed = parseTweetUrl(rawUrl)
  if (!parsed) {
    res.status(400).json({ error: 'Paste a valid X/Twitter status link (e.g. https://x.com/user/status/...)' })
    return
  }

  try {
    const fxRes = await fetch(`https://api.fxtwitter.com/${parsed.handle}/status/${parsed.tweetId}`, {
      headers: { 'User-Agent': 'yuso-wire/1.0' },
    })
    if (!fxRes.ok) {
      res.status(404).json({ error: 'Could not load that tweet (it may be private or deleted).' })
      return
    }
    const json: any = await fxRes.json()
    const t = json?.tweet
    if (!t?.text) {
      res.status(404).json({ error: 'Tweet text unavailable.' })
      return
    }

    const handle = String(t.author?.screen_name ?? parsed.handle)
    const extractVid = (obj: any) => {
      if (obj?.media?.videos?.[0]?.url) {
        return { url: obj.media.videos[0].url, thumb: obj.media.videos[0].thumbnail_url ?? null }
      }
      const vid = (obj?.media?.all ?? []).find((m: any) => (m?.type === 'video' || m?.type === 'gif') && m?.url)
      if (vid) return { url: vid.url, thumb: vid.thumbnail_url ?? null }
      return null
    }
    const video = extractVid(t) ?? (t.quote ? extractVid(t.quote) : null)
    const videoUrl = video?.url ?? null
    const mediaUrl =
      video?.thumb ??
      t.media?.photos?.[0]?.url ??
      t.quote?.media?.photos?.[0]?.url ??
      null

    const cached = {
      tweet_id: String(t.id ?? parsed.tweetId),
      author_handle: handle,
      author_name: String(t.author?.name ?? handle),
      author_avatar: t.author?.avatar_url ?? null,
      author_verified: Boolean(t.author?.verified ?? false),
      body: String(t.text).trim(),
      media_url: mediaUrl,
      video_url: videoUrl,
      tweet_url: `https://x.com/${handle}/status/${parsed.tweetId}`,
      category: inferCategory(String(t.text)),
      created_at: t.created_timestamp
        ? new Date(Number(t.created_timestamp) * 1000).toISOString()
        : new Date().toISOString(),
      cached_at: new Date().toISOString(),
      source: 'fxtwitter-import',
    }

    const supaUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
    const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
    if (supaUrl && supaKey && !preview) {
      await fetch(`${supaUrl}/rest/v1/twitter_posts?on_conflict=tweet_id`, {
        method: 'POST',
        headers: {
          apikey: supaKey,
          Authorization: `Bearer ${supaKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify([cached]),
      }).catch(() => {})
    }

    res.status(200).json({ tweet: cached })
  } catch (e: any) {
    res.status(500).json({ error: e?.message ?? 'Failed to import tweet' })
  }
}
