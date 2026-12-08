import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Link2, SearchX } from 'lucide-react'
import { C } from '@/constants/tokens'
import { useTwitterFeedStore, type MatchedTweet } from '@/stores/useTwitterFeedStore'
import MarketEmbed from '@/components/MarketEmbed'
import { COIN_LOGO } from '@/components/PostCard'

const GEIST = "'Geist', system-ui, sans-serif"

/**
 * Paste an X post link → see the live Jupiter market it matches, or a clear "no market" note.
 * Lookup only: the post is never added to the feed or cached.
 */
export default function XLinkMarketLookup({ compact = false }: { compact?: boolean }) {
  const lookupTweet = useTwitterFeedStore((s) => s.lookupTweet)
  const navigate = useNavigate()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<MatchedTweet | null>(null)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!url.trim() || busy) return
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      setResult(await lookupTweet(url.trim()))
    } catch (err: any) {
      setError(err?.message ?? 'Could not load that link')
    } finally {
      setBusy(false)
    }
  }

  const perpCoin = result ? (result.matchedPerp ?? result.matchedPerpCoin ?? null) : null
  const ready = url.trim().length > 0

  return (
    <div style={{ fontFamily: GEIST }}>
      <form onSubmit={onSubmit} style={{ display: 'flex', gap: 8 }}>
        <input
          value={url}
          onChange={(e) => { setUrl(e.target.value); setError(null) }}
          placeholder="Paste an x.com/user/status/… link"
          style={{
            flex: 1, minWidth: 0, background: 'rgba(255,255,255,0.07)', border: 'none', borderRadius: compact ? 10 : 12,
            padding: compact ? '8px 11px' : '10px 12px', fontSize: 13.5, color: '#fff', outline: 'none',
          }}
        />
        <button
          type="submit"
          disabled={!ready || busy}
          style={{
            padding: '0 16px', borderRadius: compact ? 10 : 12, border: 'none',
            background: ready ? '#fff' : 'rgba(255,255,255,0.08)', color: ready ? '#000' : 'rgba(255,255,255,0.35)',
            fontSize: 13, fontWeight: 700, cursor: ready ? 'pointer' : 'not-allowed',
            display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0,
          }}
        >
          {busy ? 'Checking…' : <><Link2 size={13} /> Check</>}
        </button>
      </form>

      {error && <div style={{ marginTop: 6, fontSize: 12, color: '#EB2E2B' }}>{error}</div>}

      {result && (
        <div style={{ marginTop: 10 }}>
          {/* The post that was checked */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8 }}>
            {result.authorAvatar && (
              <img src={result.authorAvatar} alt="" style={{ width: 22, height: 22, borderRadius: '50%', flexShrink: 0 }} />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, color: C.secondary }}>@{result.authorHandle}</div>
              <div
                style={{
                  fontSize: 13, color: '#EDEDF0', lineHeight: 1.35,
                  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                }}
              >
                {result.body}
              </div>
            </div>
          </div>

          {result.matchedMarket ? (
            <MarketEmbed market={result.matchedMarket} showTradeButtons />
          ) : null}

          {perpCoin && (
            <button
              onClick={() => navigate(`/perp/${perpCoin}`)}
              style={{
                marginTop: result.matchedMarket ? 8 : 0, width: '100%', display: 'flex', alignItems: 'center', gap: 10,
                padding: '10px 12px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.08)',
                background: '#0D0D10', color: '#EDEDF0', cursor: 'pointer', textAlign: 'left',
              }}
            >
              {COIN_LOGO[perpCoin] && <img src={COIN_LOGO[perpCoin]} alt={perpCoin} style={{ width: 22, height: 22, borderRadius: '50%' }} />}
              <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{perpCoin}-PERP</span>
              <span style={{ fontSize: 12.5, color: C.secondary }}>Trade on Jupiter Perps →</span>
            </button>
          )}

          {!result.matchedMarket && !perpCoin && (
            <div
              style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderRadius: 12,
                background: 'rgba(255,255,255,0.05)', color: C.secondary, fontSize: 13,
              }}
            >
              <SearchX size={15} />
              No live market for this post yet.
            </div>
          )}
        </div>
      )}
    </div>
  )
}
