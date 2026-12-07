// Vercel Serverless Proxy: POST /api/rpc
// Forwards Solana JSON-RPC requests server-side (no browser Origin header so public RPCs
// never 403) and automatically prefers a configured Helius/QuickNode RPC if present.

const FALLBACK_RPCS = [
  'https://solana-rpc.publicnode.com',
  'https://api.mainnet-beta.solana.com',
]

export default async function handler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const bodyStr =
    typeof req.body === 'string'
      ? req.body
      : JSON.stringify(req.body ?? {})

  const configured = (process.env.SOLANA_RPC_URL || process.env.VITE_SOLANA_RPC_URL || '').trim()
  const endpoints = configured ? [configured, ...FALLBACK_RPCS] : FALLBACK_RPCS

  let lastStatus = 502
  let lastText = '{"jsonrpc":"2.0","error":{"code":-32000,"message":"All Solana RPC upstreams failed"}}'

  for (const url of endpoints) {
    try {
      const upstream = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: bodyStr,
      })
      const text = await upstream.text()
      // Retry next upstream on HTTP 403/429/5xx or JSON-RPC 403/429 errors
      if (upstream.ok && !text.includes('"code":403') && !text.includes('"code": 403') && !text.includes('"code":429') && !text.includes('"code": 429')) {
        res.status(200).setHeader('content-type', 'application/json').send(text)
        return
      }
      lastStatus = upstream.status
      lastText = text
    } catch {
      // try next upstream
    }
  }

  res.status(lastStatus >= 400 ? lastStatus : 502).setHeader('content-type', 'application/json').send(lastText)
}
