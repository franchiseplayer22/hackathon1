// Vercel Serverless Proxy: GET /api/media-proxy?url=...
// Proxies video.twimg.com / pbs.twimg.com with HTTP Range passthrough so X MP4 videos
// stream cleanly, seek smoothly, and never 403 in browser <video> elements.

const ALLOWED_HOSTS = new Set([
  'video.twimg.com',
  'pbs.twimg.com',
  'abs.twimg.com',
])

export default async function handler(req: any, res: any) {
  const rawUrl = String(req.query?.url ?? '').trim()
  if (!rawUrl) {
    res.status(400).send('Missing url')
    return
  }

  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    res.status(400).send('Invalid url')
    return
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    res.status(403).send('Host not allowed')
    return
  }

  try {
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      Accept: '*/*',
    }
    if (req.headers?.range) {
      upstreamHeaders.Range = String(req.headers.range)
    }

    const upstream = await fetch(parsed.toString(), { headers: upstreamHeaders })
    if (!upstream.ok && upstream.status !== 206) {
      res.status(upstream.status).send('Upstream media error')
      return
    }

    res.status(upstream.status)
    const passthrough = [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'etag',
      'last-modified',
    ]
    for (const h of passthrough) {
      const v = upstream.headers.get(h)
      if (v) res.setHeader(h, v)
    }
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600')
    res.setHeader('Access-Control-Allow-Origin', '*')

    if (!upstream.body) {
      res.end()
      return
    }

    const reader = upstream.body.getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      res.write(Buffer.from(value))
    }
    res.end()
  } catch {
    if (!res.headersSent) {
      res.status(502).send('Media proxy failed')
    } else {
      res.end()
    }
  }
}
