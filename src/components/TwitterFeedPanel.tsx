import { Fragment, useEffect, useState } from 'react'
import { RefreshCw, Link2, Check } from 'lucide-react'
import { C } from '@/constants/tokens'
import { useTwitterFeedStore } from '@/stores/useTwitterFeedStore'
import type { WireCategory } from '@/lib/twitterFeed'
import TweetMarketCard from './TweetMarketCard'
import { useIsDesktop } from '@/lib/useIsDesktop'

const CATEGORIES: Array<{ id: WireCategory; label: string }> = [
  { id: 'all',      label: 'All' },
  { id: 'crypto',   label: 'Crypto' },
  { id: 'politics', label: 'Politics' },
  { id: 'macro',    label: 'Macro' },
  { id: 'sports',   label: 'Sports' },
  { id: 'culture',  label: 'Culture' },
  { id: 'tech',     label: 'Tech' },
]

export default function TwitterFeedPanel() {
  const isDesktop = useIsDesktop()
  const tweets = useTwitterFeedStore((s) => s.tweets)
  const loading = useTwitterFeedStore((s) => s.loading)
  const refreshing = useTwitterFeedStore((s) => s.refreshing)
  const importing = useTwitterFeedStore((s) => s.importing)
  const load = useTwitterFeedStore((s) => s.load)
  const importTweet = useTwitterFeedStore((s) => s.importTweet)

  const [category, setCategory] = useState<WireCategory>('all')
  const [videosOnly, setVideosOnly] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [importSuccess, setImportSuccess] = useState(false)

  useEffect(() => {
    load()
    const id = window.setInterval(() => load(), 120_000)
    return () => window.clearInterval(id)
  }, [])

  // Only show posts with an active Jupiter prediction market or perp match;
  // mixes both video clips and regular breaking tweets sorted newest first.
  const visible = tweets
    .filter((t) => {
      if (!t.matchedMarket && !t.matchedPerp && !t.matchedPerpCoin) return false
      if (category !== 'all' && t.category !== category) return false
      if (videosOnly && !t.videoUrl) return false
      return true
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  async function handleImport(e: React.FormEvent) {
    e.preventDefault()
    if (!urlInput.trim() || importing) return
    setImportError(null)
    setImportSuccess(false)
    try {
      await importTweet(urlInput.trim())
      setUrlInput('')
      setImportSuccess(true)
      setTimeout(() => { setImportSuccess(false); setImportOpen(false) }, 1400)
    } catch (err: any) {
      setImportError(err?.message ?? 'Could not import that link')
    }
  }

  return (
    <div>
      {/* Filter & action bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '10px 14px',
        borderBottom: `1px solid ${C.divider}`,
        overflowX: 'auto',
        scrollbarWidth: 'none',
      }}>
        {CATEGORIES.map((c) => {
          const on = category === c.id
          return (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              style={{
                background: on ? 'rgba(255,255,255,0.14)' : 'transparent',
                border: `1px solid ${on ? 'rgba(255,255,255,0.28)' : C.divider}`,
                borderRadius: 999,
                padding: '4px 11px',
                fontSize: 12,
                fontWeight: on ? 600 : 500,
                color: on ? '#fff' : C.secondary,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {c.label}
            </button>
          )
        })}

        <div style={{ flex: 1, minWidth: 8 }} />

        <button
          onClick={() => setVideosOnly((v) => !v)}
          style={{
            background: videosOnly ? 'rgba(255,255,255,0.14)' : 'transparent',
            border: `1px solid ${videosOnly ? 'rgba(255,255,255,0.32)' : C.divider}`,
            borderRadius: 999,
            padding: '4px 10px',
            fontSize: 11.5,
            fontWeight: 600,
            color: videosOnly ? '#fff' : C.secondary,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          Videos only
        </button>

        <button
          onClick={() => { setImportOpen((v) => !v); setImportError(null) }}
          title="Import any X/Twitter link and match to Jupiter markets"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            background: importOpen ? 'rgba(255,255,255,0.14)' : 'transparent',
            border: `1px solid ${C.divider}`,
            borderRadius: 999,
            padding: '4px 10px',
            fontSize: 11.5,
            fontWeight: 600,
            color: '#EDEDF0',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <Link2 size={12} /> Import X
        </button>

        <button
          onClick={() => load(true)}
          title="Refresh Twitter wire & Jupiter matches"
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center', flexShrink: 0 }}
        >
          <RefreshCw size={15} color={C.secondary} className={refreshing ? 'spin' : undefined} />
        </button>
      </div>

      {/* Collapsible paste-X-link bar */}
      {importOpen && (
        <form
          onSubmit={handleImport}
          style={{ padding: '10px 14px', borderBottom: `1px solid ${C.divider}`, backgroundColor: '#0C0C10' }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Paste any x.com/user/status/... link to auto-match Jupiter markets"
              style={{
                flex: 1, backgroundColor: '#16161C', border: `1px solid ${C.divider}`,
                borderRadius: 10, padding: '8px 11px', fontSize: 13, color: '#fff', outline: 'none',
              }}
              autoFocus
            />
            <button
              type="submit"
              disabled={!urlInput.trim() || importing}
              style={{
                background: urlInput.trim() ? '#fff' : '#26262C',
                color: urlInput.trim() ? '#000' : C.secondary,
                border: 'none', borderRadius: 10, padding: '0 14px',
                fontSize: 13, fontWeight: 700, cursor: urlInput.trim() ? 'pointer' : 'not-allowed',
                display: 'inline-flex', alignItems: 'center', gap: 5,
              }}
            >
              {importSuccess ? <Check size={14} /> : importing ? 'Matching…' : 'Match'}
            </button>
          </div>
          {importError && (
            <div style={{ marginTop: 6, fontSize: 12, color: '#EB2E2B' }}>{importError}</div>
          )}
        </form>
      )}

      {/* Feed list */}
      {loading && visible.length === 0 ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
          <div className="spin" style={{ width: 24, height: 24, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : visible.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>
          No matching X posts yet. Try All or paste an X link above.
        </div>
      ) : (
        <div style={isDesktop ? { paddingTop: 6 } : undefined}>
          {visible.map((tweet, i) => (
            <Fragment key={tweet.tweetId}>
              {isDesktop && i > 0 && <div className="post-sep" />}
              <TweetMarketCard tweet={tweet} />
            </Fragment>
          ))}
        </div>
      )}
    </div>
  )
}
