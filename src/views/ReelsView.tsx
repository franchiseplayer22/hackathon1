import { useEffect, useRef, useState } from 'react'
import {
  RefreshCw, Link2, Check, ExternalLink, Search, X,
  SlidersHorizontal, ChevronUp, ChevronDown, Volume2, VolumeX, Play,
} from 'lucide-react'
import { C } from '@/constants/tokens'
import type { MarketRef } from '@/constants/models'
import { useTwitterFeedStore, type MatchedTweet } from '@/stores/useTwitterFeedStore'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import type { WireCategory } from '@/lib/twitterFeed'
import { COIN_LOGO, relativeTime } from '@/components/PostCard'
import MarketEmbed from '@/components/MarketEmbed'
import { searchEvents, eventToMarketRef, toMarketRef } from '@/lib/jupPredict'

const GEIST = "'Geist', system-ui, sans-serif"

const CATEGORIES: Array<{ id: WireCategory; label: string }> = [
  { id: 'all',      label: 'All' },
  { id: 'crypto',   label: 'Crypto' },
  { id: 'politics', label: 'Politics' },
  { id: 'sports',   label: 'Sports' },
  { id: 'culture',  label: 'Culture' },
  { id: 'macro',    label: 'Macro' },
  { id: 'tech',     label: 'Tech' },
]

function XMark({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

function ReelTweetText({ text, compact }: { text: string; compact?: boolean }) {
  const parts = text.split(/(\$[A-Za-z]{2,10}|@[A-Za-z0-9_]+|#[A-Za-z0-9_]+)/g)
  return (
    <div style={{
      fontSize: compact ? 14.5 : 17,
      color: '#FFFFFF',
      lineHeight: compact ? '20px' : '24px',
      fontWeight: 450,
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
    }}>
      {parts.map((part, i) => {
        if (/^\$[A-Za-z]{2,10}$/.test(part)) {
          return <span key={i} style={{ color: '#00C805', fontWeight: 700, fontFamily: GEIST }}>{part}</span>
        }
        if (/^[@#][A-Za-z0-9_]+$/.test(part)) {
          return <span key={i} style={{ color: C.mention }}>{part}</span>
        }
        return <span key={i}>{part}</span>
      })}
    </div>
  )
}

function ReelVideoPlayer({
  src,
  poster,
  isActive,
  muted,
  onToggleMute,
  maxHeight,
}: {
  src: string
  poster?: string | null
  isActive: boolean
  muted: boolean
  onToggleMute: () => void
  maxHeight: number
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [paused, setPaused] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    if (isActive && !paused) {
      v.play().catch(() => {})
    } else {
      v.pause()
      if (!isActive) {
        v.currentTime = 0
        setPaused(false)
      }
    }
  }, [isActive, paused])

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted
  }, [muted])

  function togglePlay() {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      setPaused(false)
      v.play().catch(() => {})
    } else {
      setPaused(true)
      v.pause()
    }
  }

  return (
    <div
      onClick={togglePlay}
      style={{
        position: 'relative',
        borderRadius: 14,
        overflow: 'hidden',
        backgroundColor: '#000',
        border: '1px solid rgba(255,255,255,0.09)',
        cursor: 'pointer',
        maxHeight,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <video
        ref={videoRef}
        src={src}
        poster={poster ?? undefined}
        loop
        playsInline
        muted={muted}
        preload={isActive ? 'auto' : 'metadata'}
        onTimeUpdate={(e) => {
          const v = e.currentTarget
          if (v.duration > 0) setProgress((v.currentTime / v.duration) * 100)
        }}
        style={{
          width: '100%',
          maxHeight,
          objectFit: 'contain',
          display: 'block',
          backgroundColor: '#000',
        }}
      />

      {paused && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.28)',
          }}
        >
          <div style={{
            width: 52, height: 52, borderRadius: '50%',
            backgroundColor: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Play size={22} color="#fff" fill="#fff" style={{ marginLeft: 2 }} />
          </div>
        </div>
      )}

      {/* Mute toggle */}
      <button
        onClick={(e) => { e.stopPropagation(); onToggleMute() }}
        aria-label={muted ? 'Unmute' : 'Mute'}
        style={{
          position: 'absolute',
          right: 10,
          bottom: 12,
          width: 34,
          height: 34,
          borderRadius: '50%',
          backgroundColor: 'rgba(0,0,0,0.65)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(255,255,255,0.16)',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
        }}
      >
        {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
      </button>

      {/* Thin playback progress line */}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2.5, backgroundColor: 'rgba(255,255,255,0.14)' }}>
        <div style={{ height: '100%', width: `${progress}%`, backgroundColor: '#fff', transition: 'width 0.15s linear' }} />
      </div>
    </div>
  )
}

function ReelSlide({
  tweet,
  index,
  total,
  isDesktop,
  isActive,
  muted,
  onToggleMute,
  registerRef,
}: {
  tweet: MatchedTweet
  index: number
  total: number
  isDesktop: boolean
  isActive: boolean
  muted: boolean
  onToggleMute: () => void
  registerRef: (el: HTMLElement | null) => void
}) {
  const openTrade = useTradeSheetStore((s) => s.open)
  const setManualMarket = useTwitterFeedStore((s) => s.setManualMarket)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<MarketRef[]>([])
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    if (!pickerOpen) return
    clearTimeout(timer.current)
    const q = query.trim()
    if (!q) { setResults([]); return }
    timer.current = setTimeout(async () => {
      setSearching(true)
      try {
        const events = await searchEvents(q, 8)
        const refs: MarketRef[] = []
        for (const ev of events) {
          const open = ev.markets.filter((m) => m.status === 'open')
          if (open.length === 1) refs.push(toMarketRef(open[0], ev))
          else {
            const ref = eventToMarketRef(ev)
            if (ref) refs.push(ref)
          }
        }
        setResults(refs.slice(0, 6))
      } catch {
        setResults([])
      } finally {
        setSearching(false)
      }
    }, 300)
    return () => clearTimeout(timer.current)
  }, [query, pickerOpen])

  const initial = (tweet.authorName || tweet.authorHandle || 'X').trim()[0]?.toUpperCase() || 'X'
  const perpCoin = tweet.matchedPerp ?? tweet.matchedPerpCoin ?? null

  return (
    <section
      ref={registerRef}
      data-reel-index={index}
      style={{
        height: '100%',
        scrollSnapAlign: 'start',
        scrollSnapStop: 'always',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: isDesktop ? '14px 4px 20px' : '10px 14px calc(92px + var(--safe-bottom))',
        boxSizing: 'border-box',
        contain: 'layout paint size',
        transform: 'translateZ(0)',
        WebkitTransform: 'translateZ(0)',
        backfaceVisibility: 'hidden',
      }}
    >
      <div
        style={{
          flex: 1,
          maxHeight: isDesktop ? 720 : '100%',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#0B0B0F',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 20,
          padding: isDesktop ? '16px 18px' : '14px 14px',
          overflow: 'hidden',
        }}
      >
        {/* Top author bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexShrink: 0 }}>
          <a href={tweet.tweetUrl} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', flexShrink: 0 }}>
            <div style={{
              width: 38, height: 38, borderRadius: '50%',
              backgroundColor: '#1A1A22', border: '1px solid #2A2A36',
              display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
            }}>
              {tweet.authorAvatar ? (
                <img src={tweet.authorAvatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <span style={{ fontSize: 14, fontWeight: 700, color: '#EDEDF0' }}>{initial}</span>
              )}
            </div>
          </a>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <a
                href={tweet.tweetUrl}
                target="_blank"
                rel="noreferrer"
                style={{ fontSize: 14.5, fontWeight: 700, color: '#fff', textDecoration: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {tweet.authorName}
              </a>
              <span style={{ color: '#71767B', display: 'inline-flex' }}><XMark size={11.5} /></span>
            </div>
            <div style={{ fontSize: 12, color: '#71767B', display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>@{tweet.authorHandle}</span>
              <span>·</span>
              <span>{relativeTime(tweet.createdAt)}</span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <span style={{ fontSize: 11.5, color: '#686870', fontFamily: GEIST }}>
              {index + 1}/{total}
            </span>
            <a
              href={tweet.tweetUrl}
              target="_blank"
              rel="noreferrer"
              style={{ color: '#8E8E93', display: 'inline-flex', padding: 4 }}
              title="Open on X"
            >
              <ExternalLink size={14} />
            </a>
          </div>
        </div>

        {/* Center autoplay video stage + tweet caption */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-start',
            gap: 10,
            scrollbarWidth: 'none',
          }}
        >
          {tweet.videoUrl && (
            <ReelVideoPlayer
              src={tweet.videoUrl}
              poster={tweet.mediaUrl}
              isActive={isActive}
              muted={muted}
              onToggleMute={onToggleMute}
              maxHeight={isDesktop ? 380 : 320}
            />
          )}
          <ReelTweetText text={tweet.body} compact />
        </div>

        {/* Bottom anchored Jupiter market match + trade actions */}
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.07)', flexShrink: 0 }}>
          {tweet.matchReason && (
            <div style={{ fontSize: 11, color: '#8E8E93', marginBottom: 4 }}>
              Matched · {tweet.matchReason}
            </div>
          )}

          {tweet.matchedMarket && (
            <div style={{ marginBottom: 8 }}>
              <MarketEmbed market={tweet.matchedMarket} showTradeButtons />
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {perpCoin && (
                <>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: '#8E8E93', fontFamily: GEIST }}>
                    {COIN_LOGO[perpCoin] && (
                      <img src={COIN_LOGO[perpCoin]} alt={perpCoin} style={{ width: 15, height: 15, borderRadius: '50%' }} />
                    )}
                    {perpCoin}-PERP
                  </span>
                  <button
                    className="side-pill"
                    onClick={() => openTrade({ coin: perpCoin, side: 'long', leverage: 5 })}
                  >
                    Long
                  </button>
                  <button
                    className="side-pill"
                    onClick={() => openTrade({ coin: perpCoin, side: 'short', leverage: 5 })}
                  >
                    Short
                  </button>
                </>
              )}
              {!perpCoin && !tweet.matchedMarket && (
                <span style={{ fontSize: 12, color: '#686870' }}>No auto-match yet</span>
              )}
            </div>

            <button
              onClick={() => setPickerOpen((v) => !v)}
              style={{
                marginLeft: 'auto',
                display: 'inline-flex', alignItems: 'center', gap: 5,
                background: pickerOpen ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${C.divider}`,
                borderRadius: 999,
                padding: '5px 11px',
                fontSize: 11.5,
                fontWeight: 600,
                color: '#EDEDF0',
                cursor: 'pointer',
              }}
            >
              <SlidersHorizontal size={11.5} />
              {tweet.matchedMarket ? 'Swap market' : 'Match Jup market'}
            </button>
          </div>

          {pickerOpen && (
            <div style={{ marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: '#121218', border: `1px solid ${C.divider}` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 8, backgroundColor: '#1B1B22' }}>
                <Search size={14} color={C.secondary} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Jupiter prediction markets…"
                  style={{ flex: 1, fontSize: 13, border: 'none', color: '#fff', outline: 'none' }}
                  autoFocus
                />
                <button onClick={() => setPickerOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}>
                  <X size={14} color={C.secondary} />
                </button>
              </div>
              {searching && (
                <div style={{ padding: '8px 4px', fontSize: 12, color: C.secondary }}>Searching Jupiter…</div>
              )}
              {!searching && results.length > 0 && (
                <div style={{ marginTop: 6, maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {results.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => {
                        setManualMarket(tweet.tweetId, m)
                        setPickerOpen(false)
                        setQuery('')
                      }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 8, padding: '7px 8px',
                        borderRadius: 8, background: 'rgba(255,255,255,0.04)',
                        border: 'none', cursor: 'pointer', textAlign: 'left', width: '100%',
                      }}
                    >
                      {m.imageUrl && (
                        <img src={m.imageUrl} alt="" style={{ width: 24, height: 24, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }} />
                      )}
                      <span style={{ flex: 1, fontSize: 12.5, color: '#EDEDF0' }} className="line-clamp-1">
                        {m.question}
                      </span>
                      {m.leadingProbability != null && (
                        <span style={{ fontSize: 12, fontWeight: 600, color: '#00C805', fontFamily: GEIST, flexShrink: 0 }}>
                          {Math.round(m.leadingProbability * 100)}%
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {!searching && query.trim().length > 0 && results.length === 0 && (
                <div style={{ padding: '8px 4px', fontSize: 12, color: C.secondary }}>No open Jupiter markets found.</div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export default function ReelsView() {
  const isDesktop = useIsDesktop()
  const scrollerRef = useRef<HTMLDivElement>(null)
  const slideRefs = useRef<Map<number, HTMLElement>>(new Map())

  const tweets = useTwitterFeedStore((s) => s.tweets)
  const loading = useTwitterFeedStore((s) => s.loading)
  const refreshing = useTwitterFeedStore((s) => s.refreshing)
  const importing = useTwitterFeedStore((s) => s.importing)
  const load = useTwitterFeedStore((s) => s.load)
  const importTweet = useTwitterFeedStore((s) => s.importTweet)

  const [category, setCategory] = useState<WireCategory>('all')
  const [matchedOnly, setMatchedOnly] = useState(false)
  const [muted, setMuted] = useState(true)
  const [activeIndex, setActiveIndex] = useState(0)
  const [importOpen, setImportOpen] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [importSuccess, setImportSuccess] = useState(false)

  useEffect(() => {
    load()
    const id = window.setInterval(() => load(), 120_000)
    return () => window.clearInterval(id)
  }, [])

  // Reels is 100% video-only — drop any text-only or photo-only posts
  const visible = tweets.filter((t) => {
    if (!t.videoUrl) return false
    if (category !== 'all' && t.category !== category) return false
    if (matchedOnly && !t.matchedMarket && !t.matchedPerp && !t.matchedPerpCoin) return false
    return true
  })

  // Track which reel is currently snapped into view so only that video autoplays
  useEffect(() => {
    const root = scrollerRef.current
    if (!root) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = Number((entry.target as HTMLElement).dataset.reelIndex)
            if (Number.isFinite(idx)) setActiveIndex(idx)
          }
        }
      },
      { root, threshold: 0.6 },
    )
    slideRefs.current.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [visible.length, category, matchedOnly, activeIndex])

  function stepReel(dir: 1 | -1) {
    const el = scrollerRef.current
    if (!el) return
    el.scrollBy({ top: dir * el.clientHeight, behavior: 'smooth' })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); stepReel(1) }
      if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); stepReel(-1) }
      if (e.key === 'm' || e.key === 'M') setMuted((m) => !m)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function handleImport(e: React.FormEvent) {
    e.preventDefault()
    if (!urlInput.trim() || importing) return
    setImportError(null)
    setImportSuccess(false)
    try {
      const imported = await importTweet(urlInput.trim())
      if (!imported.videoUrl) {
        setImportError('No video found on that X post — Reels is video-only.')
        return
      }
      setUrlInput('')
      setImportSuccess(true)
      setActiveIndex(0)
      scrollerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      setTimeout(() => { setImportSuccess(false); setImportOpen(false) }, 1200)
    } catch (err: any) {
      setImportError(err?.message ?? 'Could not import that link')
    }
  }

  return (
    <div
      style={{
        height: isDesktop ? 'calc(100dvh - 56px)' : '100dvh',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: C.screen,
        position: 'relative',
      }}
    >
      {/* Top filter rail */}
      <div
        style={{
          flexShrink: 0,
          paddingTop: isDesktop ? 8 : 'calc(8px + var(--safe-top))',
          borderBottom: `1px solid ${C.divider}`,
          backgroundColor: 'rgba(6,6,7,0.96)',
          zIndex: 10,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 12px 10px',
            overflowX: 'auto',
            scrollbarWidth: 'none',
          }}
        >
          {CATEGORIES.map((c) => {
            const on = category === c.id
            return (
              <button
                key={c.id}
                onClick={() => { setCategory(c.id); setActiveIndex(0); scrollerRef.current?.scrollTo({ top: 0 }) }}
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

          <div style={{ flex: 1, minWidth: 6 }} />

          <button
            onClick={() => setMatchedOnly((v) => !v)}
            style={{
              background: matchedOnly ? 'rgba(0,200,5,0.14)' : 'transparent',
              border: `1px solid ${matchedOnly ? 'rgba(0,200,5,0.45)' : C.divider}`,
              borderRadius: 999,
              padding: '4px 10px',
              fontSize: 11.5,
              fontWeight: 600,
              color: matchedOnly ? '#00C805' : C.secondary,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            Matched
          </button>

          <button
            onClick={() => { setImportOpen((v) => !v); setImportError(null) }}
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
            title="Refresh X posts & Jupiter markets"
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, display: 'flex', flexShrink: 0 }}
          >
            <RefreshCw size={15} color={C.secondary} className={refreshing ? 'spin' : undefined} />
          </button>
        </div>

        {importOpen && (
          <form onSubmit={handleImport} style={{ padding: '0 12px 10px' }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste any x.com/user/status/... link (supports videos!)"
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
            {importError && <div style={{ marginTop: 5, fontSize: 12, color: '#EB2E2B' }}>{importError}</div>}
          </form>
        )}
      </div>

      {/* Vertical scroll-snap Reels scroller */}
      <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', justifyContent: 'center' }}>
        {loading && visible.length === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
            <div className="spin" style={{ width: 26, height: 26, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
          </div>
        ) : visible.length === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1, padding: 32, color: C.secondary, fontSize: 14, textAlign: 'center', maxWidth: 360 }}>
            No video reels cached yet. Trigger /api/cron/sync-reels or paste an X video link via Import X.
          </div>
        ) : (
          <div
            ref={scrollerRef}
            style={{
              flex: 1,
              maxWidth: isDesktop ? 560 : '100%',
              height: '100%',
              overflowY: 'auto',
              scrollSnapType: 'y mandatory',
              overscrollBehavior: 'none',
              scrollbarWidth: 'none',
              WebkitOverflowScrolling: 'touch',
              transform: 'translateZ(0)',
              WebkitTransform: 'translateZ(0)',
              backfaceVisibility: 'hidden',
            }}
          >
            {visible.map((tweet, idx) => {
              // Windowed slide mounting (ported from Nexus MonitorClient) to keep video memory flat & 60fps
              const inWindow = idx >= activeIndex - 2 && idx <= activeIndex + 3
              if (!inWindow) {
                return (
                  <section
                    key={tweet.tweetId}
                    ref={(el) => {
                      if (el) slideRefs.current.set(idx, el)
                      else slideRefs.current.delete(idx)
                    }}
                    data-reel-index={idx}
                    style={{
                      height: '100%',
                      scrollSnapAlign: 'start',
                      scrollSnapStop: 'always',
                      contain: 'layout paint size',
                    }}
                  />
                )
              }
              return (
                <ReelSlide
                  key={tweet.tweetId}
                  tweet={tweet}
                  index={idx}
                  total={visible.length}
                  isDesktop={isDesktop}
                  isActive={idx === activeIndex}
                  muted={muted}
                  onToggleMute={() => setMuted((m) => !m)}
                  registerRef={(el) => {
                    if (el) slideRefs.current.set(idx, el)
                    else slideRefs.current.delete(idx)
                  }}
                />
              )
            })}
          </div>
        )}

        {/* Desktop up/down reel nav controls */}
        {isDesktop && visible.length > 1 && (
          <div style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              onClick={() => stepReel(-1)}
              aria-label="Previous reel"
              style={{
                width: 38, height: 38, borderRadius: '50%',
                backgroundColor: '#16161B', border: `1px solid ${C.divider}`,
                color: '#EDEDF0', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <ChevronUp size={18} />
            </button>
            <button
              onClick={() => stepReel(1)}
              aria-label="Next reel"
              style={{
                width: 38, height: 38, borderRadius: '50%',
                backgroundColor: '#16161B', border: `1px solid ${C.divider}`,
                color: '#EDEDF0', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <ChevronDown size={18} />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
