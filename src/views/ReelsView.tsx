import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  RefreshCw, Link2, Check, ExternalLink, Search, X,
  SlidersHorizontal, ChevronUp, ChevronDown, Volume2, VolumeX, Play, Pause,
} from 'lucide-react'
import { C } from '@/constants/tokens'
import type { MarketRef } from '@/constants/models'
import { useTwitterFeedStore, type MatchedTweet } from '@/stores/useTwitterFeedStore'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import { usePredictSheetStore } from '@/stores/usePredictSheetStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import type { WireCategory } from '@/lib/twitterFeed'
import { COIN_LOGO, relativeTime } from '@/components/PostCard'
import MarketEmbed from '@/components/MarketEmbed'
import { fetchEvent, searchEvents, eventToMarketRef, toMarketRef, type PredEvent, type PredMarket } from '@/lib/jupPredict'

const GEIST = "'Geist', system-ui, sans-serif"

// yuso brand colors
const YUSO_GREEN = '#00C805'
const YUSO_RED = '#EB2E2B'

const CATEGORIES: Array<{ id: WireCategory; label: string }> = [
  { id: 'all',      label: 'All' },
  { id: 'politics', label: 'Politics' },
  { id: 'crypto',   label: 'Crypto' },
  { id: 'sports',   label: 'Sports' },
  { id: 'culture',  label: 'Culture' },
  { id: 'macro',    label: 'Macro' },
  { id: 'tech',     label: 'Tech' },
]

function XMark({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

function getDirectVideoUrl(rawUrl: string): string {
  // Play directly from Twitter's global edge CDN (video.twimg.com) for ~150ms instant startup
  // and full HTTP Range streaming; only fall back to /api/media-proxy if direct fails.
  return rawUrl
}

function getProxyFallbackUrl(rawUrl: string): string | null {
  if (rawUrl.includes('video.twimg.com') && typeof window !== 'undefined' && window.location.hostname !== 'localhost') {
    return `/api/media-proxy?url=${encodeURIComponent(rawUrl)}`
  }
  return null
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

function yesProbOf(m: PredMarket): number {
  const p = m.buyYes || m.sellYes || 0.5
  return Math.max(0.01, Math.min(0.99, p))
}

// ═══════════════════════════════════════════════════════════════════════════════
// DESKTOP: 1-post-at-a-time snap Reels (mixes videos + regular tweets, markets only, minimized captions)
// ═══════════════════════════════════════════════════════════════════════════════

function DesktopVideoPlayer({
  rawUrl,
  poster,
  isActive,
  shouldPreload,
  muted,
  onToggleMute,
}: {
  rawUrl: string
  poster?: string | null
  isActive: boolean
  shouldPreload: boolean
  muted: boolean
  onToggleMute: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [src, setSrc] = useState(() => getDirectVideoUrl(rawUrl))
  const [paused, setPaused] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    setSrc(getDirectVideoUrl(rawUrl))
  }, [rawUrl])

  // Pre-warm buffer ONCE when a next-up video mounts, and forcefully release decoder on unmount
  useEffect(() => {
    const v = videoRef.current
    if (!v || !shouldPreload || isActive) return
    if (v.readyState === 0) v.load()
  }, [shouldPreload, isActive, src])

  useEffect(() => {
    const v = videoRef.current
    return () => {
      if (!v) return
      v.pause()
      v.removeAttribute('src')
      v.load()
    }
  }, [])

  const tryPlay = useCallback(() => {
    const v = videoRef.current
    if (!v || !isActive || paused) return
    v.muted = muted
    v.play().catch(() => {
      if (!v.muted) {
        v.muted = true
        v.play().catch(() => {})
      }
    })
  }, [isActive, paused, muted])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.defaultMuted = muted
    v.muted = muted
  }, [muted])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    if (isActive && !paused) {
      // NEVER call v.load() here — that would discard already-preloaded frames!
      tryPlay()
    } else {
      v.pause()
      if (!isActive) {
        if (v.currentTime > 0) v.currentTime = 0
        setPaused(false)
      }
    }
  }, [isActive, paused, src, tryPlay])

  function togglePlay() {
    const v = videoRef.current
    if (!v) return
    if (v.paused || v.ended) {
      setPaused(false)
      v.muted = muted
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}) })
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
        border: '1px solid rgba(255,255,255,0.08)',
        cursor: 'pointer',
        maxHeight: 350,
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
        autoPlay={isActive}
        loop
        playsInline
        muted={muted}
        preload={isActive || shouldPreload ? 'auto' : 'metadata'}
        onLoadedData={tryPlay}
        onCanPlay={tryPlay}
        onCanPlayThrough={tryPlay}
        onTimeUpdate={(e) => {
          const v = e.currentTarget
          if (v.duration > 0) setProgress((v.currentTime / v.duration) * 100)
        }}
        onError={() => {
          const fallback = getProxyFallbackUrl(rawUrl)
          if (fallback && src !== fallback) setSrc(fallback)
        }}
        style={{
          width: '100%',
          maxHeight: 350,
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
            width: 50, height: 50, borderRadius: '50%',
            backgroundColor: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Play size={20} color="#fff" fill="#fff" style={{ marginLeft: 2 }} />
          </div>
        </div>
      )}

      <button
        onClick={(e) => {
          e.stopPropagation()
          const nextMuted = !muted
          const v = videoRef.current
          if (v) {
            v.defaultMuted = nextMuted
            v.muted = nextMuted
            v.volume = 1
            if (!nextMuted && v.paused && !paused) {
              v.play().catch(() => {})
            }
          }
          onToggleMute()
        }}
        aria-label={muted ? 'Unmute video' : 'Mute video'}
        title={muted ? 'Unmute (M)' : 'Mute (M)'}
        style={{
          position: 'absolute',
          right: 10,
          bottom: 12,
          height: 32,
          padding: muted ? '0 11px' : '0 9px',
          borderRadius: 999,
          backgroundColor: 'rgba(0,0,0,0.74)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(255,255,255,0.2)',
          color: '#fff',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          fontSize: 11.5,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        {muted && <span>Unmute</span>}
      </button>

      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2.5, backgroundColor: 'rgba(255,255,255,0.14)' }}>
        <div style={{ height: '100%', width: `${progress}%`, backgroundColor: '#fff', transition: 'width 0.14s linear' }} />
      </div>
    </div>
  )
}

function DesktopReelSlide({
  tweet,
  index,
  total,
  isActive,
  shouldPreload,
  muted,
  onToggleMute,
  registerRef,
}: {
  tweet: MatchedTweet
  index: number
  total: number
  isActive: boolean
  shouldPreload: boolean
  muted: boolean
  onToggleMute: () => void
  registerRef: (el: HTMLElement | null) => void
}) {
  const openTrade = useTradeSheetStore((s) => s.open)
  const setManualMarket = useTwitterFeedStore((s) => s.setManualMarket)

  const [captionExpanded, setCaptionExpanded] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<MarketRef[]>([])
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    if (!isActive) {
      setCaptionExpanded(false)
      setPickerOpen(false)
    }
  }, [isActive])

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
    }, 280)
    return () => clearTimeout(timer.current)
  }, [query, pickerOpen])

  const initial = (tweet.authorName || tweet.authorHandle || 'X').trim()[0]?.toUpperCase() || 'X'
  const perpCoin = tweet.matchedPerp ?? tweet.matchedPerpCoin ?? null
  const hasVideo = Boolean(tweet.videoUrl)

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
        padding: '14px 4px 20px',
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
          maxHeight: 700,
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#0B0B0F',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 20,
          padding: '16px 18px',
          overflow: 'hidden',
        }}
      >
        {/* Top author bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexShrink: 0 }}>
          <a href={tweet.tweetUrl} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', flexShrink: 0 }}>
            <div style={{
              width: 36, height: 36, borderRadius: '50%',
              backgroundColor: '#1A1A22', border: '1px solid #2A2A36',
              display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
            }}>
              {tweet.authorAvatar ? (
                <img src={tweet.authorAvatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <span style={{ fontSize: 13.5, fontWeight: 700, color: '#EDEDF0' }}>{initial}</span>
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

        {/* Center media (autoplay video or photo) + minimized 2-line caption (tap to expand) */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: hasVideo ? 'flex-start' : 'center',
            gap: 10,
            scrollbarWidth: 'none',
          }}
        >
          {hasVideo && tweet.videoUrl ? (
            <>
              <DesktopVideoPlayer
                rawUrl={tweet.videoUrl}
                poster={tweet.mediaUrl}
                isActive={isActive}
                shouldPreload={shouldPreload}
                muted={muted}
                onToggleMute={onToggleMute}
              />
              {tweet.body && (
                <div
                  onClick={() => setCaptionExpanded((v) => !v)}
                  title={captionExpanded ? 'Click to collapse' : 'Click to read full caption'}
                  style={{
                    fontSize: 14,
                    color: 'rgba(255,255,255,0.8)',
                    lineHeight: '20px',
                    cursor: 'pointer',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    ...(captionExpanded
                      ? {}
                      : {
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical' as const,
                          overflow: 'hidden',
                        }),
                  }}
                >
                  {tweet.body}
                </div>
              )}
            </>
          ) : (
            <>
              {tweet.body && (
                <div
                  onClick={() => setCaptionExpanded((v) => !v)}
                  title={captionExpanded ? 'Click to collapse' : 'Click to read full post'}
                  style={{
                    fontSize: 16.5,
                    color: '#FFFFFF',
                    lineHeight: '23px',
                    fontWeight: 450,
                    cursor: 'pointer',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    ...(captionExpanded
                      ? {}
                      : {
                          display: '-webkit-box',
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: 'vertical' as const,
                          overflow: 'hidden',
                        }),
                  }}
                >
                  {tweet.body}
                </div>
              )}
              {tweet.mediaUrl && (
                <img
                  src={tweet.mediaUrl}
                  alt=""
                  style={{
                    borderRadius: 12,
                    width: '100%',
                    maxHeight: 240,
                    objectFit: 'cover',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }}
                />
              )}
            </>
          )}
        </div>

        {/* Bottom anchored Jupiter market match + trade actions */}
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.07)', flexShrink: 0 }}>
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
                        <span style={{ fontSize: 12, fontWeight: 600, color: YUSO_GREEN, fontFamily: GEIST, flexShrink: 0 }}>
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

function DesktopReelsView() {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const slideRefs = useRef<Map<number, HTMLElement>>(new Map())

  const tweets = useTwitterFeedStore((s) => s.tweets)
  const loading = useTwitterFeedStore((s) => s.loading)
  const refreshing = useTwitterFeedStore((s) => s.refreshing)
  const importing = useTwitterFeedStore((s) => s.importing)
  const load = useTwitterFeedStore((s) => s.load)
  const importTweet = useTwitterFeedStore((s) => s.importTweet)

  const [category, setCategory] = useState<WireCategory>('all')
  const [videosOnly, setVideosOnly] = useState(false)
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

  // Desktop 1-post-at-a-time: mixes videos + regular tweets, ONLY items with a matched Jupiter market/perp
  const visible = tweets
    .filter((t) => {
      if (!t.matchedMarket && !t.matchedPerp && !t.matchedPerpCoin) return false
      if (category !== 'all' && t.category !== category) return false
      if (videosOnly && !t.videoUrl) return false
      return true
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  useEffect(() => {
    const root = scrollerRef.current
    if (!root) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.55) {
            const idx = Number((entry.target as HTMLElement).dataset.reelIndex)
            if (Number.isFinite(idx)) setActiveIndex(idx)
          }
        }
      },
      { root, threshold: 0.55 },
    )
    slideRefs.current.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [visible.length, category, videosOnly, activeIndex])

  function stepReel(dir: 1 | -1) {
    const el = scrollerRef.current
    if (!el) return
    el.scrollBy({ top: dir * el.clientHeight, behavior: 'smooth' })
  }

  const handleToggleDesktopMute = useCallback(() => {
    setMuted((prev) => {
      const nextMuted = !prev
      const root = scrollerRef.current
      if (root) {
        root.querySelectorAll('video').forEach((v) => {
          v.defaultMuted = nextMuted
          v.muted = nextMuted
          v.volume = 1
        })
      }
      return nextMuted
    })
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); stepReel(1) }
      if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); stepReel(-1) }
      if (e.key === 'm' || e.key === 'M') handleToggleDesktopMute()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleToggleDesktopMute])

  async function handleImport(e: React.FormEvent) {
    e.preventDefault()
    if (!urlInput.trim() || importing) return
    setImportError(null)
    setImportSuccess(false)
    try {
      await importTweet(urlInput.trim())
      setUrlInput('')
      setImportSuccess(true)
      setActiveIndex(0)
      scrollerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      setTimeout(() => { setImportSuccess(false); setImportOpen(false) }, 1100)
    } catch (err: any) {
      setImportError(err?.message ?? 'Could not import that link')
    }
  }

  return (
    <div
      style={{
        height: 'calc(var(--app-h) - 56px)',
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
          paddingTop: 8,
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
            onClick={handleToggleDesktopMute}
            title={muted ? 'Unmute videos (M)' : 'Mute videos (M)'}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              background: !muted ? 'rgba(255,255,255,0.14)' : 'transparent',
              border: `1px solid ${!muted ? 'rgba(255,255,255,0.32)' : C.divider}`,
              borderRadius: 999,
              padding: '4px 10px',
              fontSize: 11.5,
              fontWeight: 600,
              color: !muted ? '#fff' : C.secondary,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
            {muted ? 'Muted' : 'Sound'}
          </button>

          <button
            onClick={() => { setVideosOnly((v) => !v); setActiveIndex(0); scrollerRef.current?.scrollTo({ top: 0 }) }}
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
            Videos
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
                placeholder="Paste any x.com/user/status/... link"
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
            {importError && <div style={{ marginTop: 5, fontSize: 12, color: YUSO_RED }}>{importError}</div>}
          </form>
        )}
      </div>

      {/* Vertical 1-post-at-a-time scroll-snap scroller */}
      <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', justifyContent: 'center' }}>
        {loading && visible.length === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
            <div className="spin" style={{ width: 26, height: 26, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
          </div>
        ) : visible.length === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1, padding: 32, color: C.secondary, fontSize: 14, textAlign: 'center' }}>
            No Jupiter-matched posts in this category yet. Try All or paste an X link above.
          </div>
        ) : (
          <div
            ref={scrollerRef}
            style={{
              flex: 1,
              maxWidth: 560,
              height: '100%',
              overflowY: 'auto',
              scrollSnapType: 'y mandatory',
              overscrollBehavior: 'none',
              scrollbarWidth: 'none',
              transform: 'translateZ(0)',
              WebkitTransform: 'translateZ(0)',
              backfaceVisibility: 'hidden',
            }}
          >
            {visible.map((tweet, idx) => {
              // Keep 1 above + active + 3 below; unload 2+ above immediately to free decoder slots
              const inWindow = idx >= activeIndex - 1 && idx <= activeIndex + 3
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
                <DesktopReelSlide
                  key={tweet.tweetId}
                  tweet={tweet}
                  index={idx}
                  total={visible.length}
                  isActive={idx === activeIndex}
                  shouldPreload={idx > activeIndex && idx <= activeIndex + 3}
                  muted={muted}
                  onToggleMute={handleToggleDesktopMute}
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
        {visible.length > 1 && (
          <div style={{ position: 'absolute', right: 16, top: '50%', transform: 'translateY(-50%)', display: 'flex', flexDirection: 'column', gap: 8 }}>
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

// ═══════════════════════════════════════════════════════════════════════════════
// MOBILE: 100% fullscreen edge-to-edge Nexus video Reels with 5-player rolling pool
// Active + 3 ahead preloading + 1 behind warm; 2+ above immediately unloaded & recycled.
// ═══════════════════════════════════════════════════════════════════════════════

const REEL_PLAYER_POOL_SIZE = 5

interface PooledReelPlayer {
  el: HTMLVideoElement
  slotId: string | null
  rawUrl: string | null
  src: string | null
  triedProxy: boolean
}

function MobileReelSlide({
  tweet,
  index,
  isActive,
  shouldPreload,
  muted,
  registerRef,
  registerVideoHost,
}: {
  tweet: MatchedTweet
  index: number
  isActive: boolean
  shouldPreload: boolean
  muted: boolean
  registerRef: (el: HTMLElement | null) => void
  registerVideoHost: (slotId: string, el: HTMLDivElement | null) => void
}) {
  const navigate = useNavigate()
  const openTrade = useTradeSheetStore((s) => s.open)
  const openPredict = usePredictSheetStore((s) => s.open)

  const videoHostRef = useRef<HTMLDivElement | null>(null)
  const scrubBarRef = useRef<HTMLDivElement>(null)
  const pauseIconTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [videoReady, setVideoReady] = useState(false)
  const [userPaused, setUserPaused] = useState(false)
  const [showPauseIcon, setShowPauseIcon] = useState(false)
  const [progress, setProgress] = useState(0)
  const [duration, setDuration] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [isScrubbing, setIsScrubbing] = useState(false)
  const progressRef = useRef(0)

  const [captionExpanded, setCaptionExpanded] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)

  const market = tweet.matchedMarket ?? null
  const [eventData, setEventData] = useState<PredEvent | null>(null)
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null)
  const fetchedEventRef = useRef<string | null>(null)

  const getVideoElement = useCallback((): HTMLVideoElement | null => {
    return videoHostRef.current?.querySelector('video[data-reel-player="true"]') as HTMLVideoElement | null
  }, [])

  const setVideoHost = useCallback((el: HTMLDivElement | null) => {
    videoHostRef.current = el
    registerVideoHost(tweet.tweetId, el)
  }, [registerVideoHost, tweet.tweetId])

  useEffect(() => {
    const eventId = market?.eventId
    if ((!isActive && !shouldPreload) || !eventId || fetchedEventRef.current === eventId) return
    fetchedEventRef.current = eventId
    fetchEvent(eventId)
      .then((ev) => setEventData(ev))
      .catch(() => {})
  }, [isActive, shouldPreload, market?.eventId])

  // Bind pooled <video> events whenever the pool mounts/swaps a player into this host
  useEffect(() => {
    const host = videoHostRef.current
    if (!host) return

    let cleanup: (() => void) | null = null
    const bind = () => {
      cleanup?.()
      const v = getVideoElement()
      if (!v) {
        cleanup = null
        return
      }
      const markReady = () => setVideoReady(true)
      const onMeta = () => setDuration(v.duration || 0)
      const onTime = () => {
        if (isScrubbing) return
        setCurrentTime(v.currentTime)
        setProgress(v.duration ? v.currentTime / v.duration : 0)
      }
      if (v.readyState >= 2) markReady()
      onMeta()
      onTime()
      v.addEventListener('loadeddata', markReady)
      v.addEventListener('canplay', markReady)
      v.addEventListener('playing', markReady)
      v.addEventListener('loadedmetadata', onMeta)
      v.addEventListener('timeupdate', onTime)
      cleanup = () => {
        v.removeEventListener('loadeddata', markReady)
        v.removeEventListener('canplay', markReady)
        v.removeEventListener('playing', markReady)
        v.removeEventListener('loadedmetadata', onMeta)
        v.removeEventListener('timeupdate', onTime)
      }
    }

    bind()
    const mo = new MutationObserver(bind)
    mo.observe(host, { childList: true })
    return () => {
      mo.disconnect()
      cleanup?.()
    }
  }, [getVideoElement, isScrubbing, tweet.tweetId])

  useEffect(() => {
    if (!isActive) {
      setUserPaused(false)
      setCaptionExpanded(false)
      setMoreOpen(false)
    }
  }, [isActive])

  function handleVideoTap() {
    if (captionExpanded) {
      setCaptionExpanded(false)
      return
    }
    const v = getVideoElement()
    if (!v) return
    if (v.paused || v.ended) {
      setUserPaused(false)
      v.muted = muted
      v.play().catch(() => {
        v.muted = true
        v.play().catch(() => {})
      })
    } else {
      setUserPaused(true)
      v.pause()
    }
    setShowPauseIcon(true)
    if (pauseIconTimer.current) clearTimeout(pauseIconTimer.current)
    pauseIconTimer.current = setTimeout(() => setShowPauseIcon(false), 550)
  }

  const updateScrub = useCallback((clientX: number) => {
    const bar = scrubBarRef.current
    const v = getVideoElement()
    if (!bar || !v || !v.duration) return
    const rect = bar.getBoundingClientRect()
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    progressRef.current = pct
    setProgress(pct)
    setCurrentTime(pct * v.duration)
    v.currentTime = pct * v.duration
  }, [getVideoElement])

  const updateScrubRef = useRef(updateScrub)
  updateScrubRef.current = updateScrub

  useEffect(() => {
    const el = scrubBarRef.current
    if (!el) return
    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setIsScrubbing(true)
      updateScrubRef.current(e.touches[0].clientX)
    }
    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault()
      e.stopPropagation()
      updateScrubRef.current(e.touches[0].clientX)
    }
    const onTouchEnd = (e: TouchEvent) => {
      e.stopPropagation()
      setIsScrubbing(false)
      const v = getVideoElement()
      if (v && v.duration) {
        v.currentTime = progressRef.current * v.duration
        if (!userPaused) v.play().catch(() => {})
      }
    }
    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
    }
  }, [getVideoElement, userPaused])

  const openSiblings: Array<{ id: string; title: string; prob: number; outcomes: [string, string]; imageUrl: string | null }> = (() => {
    if (eventData && eventData.markets.length > 0) {
      const evImg = eventData.imageUrl || null
      return eventData.markets
        .filter((m) => m.status === 'open')
        .map((m) => ({
          id: m.marketId,
          title: m.title,
          prob: yesProbOf(m),
          outcomes: [m.outcomes[0] || 'Yes', m.outcomes[1] || 'No'] as [string, string],
          imageUrl: m.imageUrl && m.imageUrl !== evImg ? m.imageUrl : null,
        }))
        .sort((a, b) => b.prob - a.prob)
    }
    if (market?.submarkets && market.submarkets.length > 1) {
      return [...market.submarkets]
        .map((s) => ({
          id: s.id,
          title: s.label,
          prob: Math.max(0.01, Math.min(0.99, s.probability)),
          outcomes: ['Yes', 'No'] as [string, string],
          imageUrl: null,
        }))
        .sort((a, b) => b.prob - a.prob)
    }
    return []
  })()

  const isMultiMarket = openSiblings.length > 1
  const activeSibling = isMultiMarket
    ? openSiblings.find((s) => s.id === (selectedSubId || market?.id)) ?? openSiblings[0]
    : null

  const rawQuestion = market?.displayQuestion ?? market?.question ?? ''
  const splitIdx = rawQuestion.indexOf(' — ')
  const eventHeadline = eventData?.title || (splitIdx > 0 ? rawQuestion.slice(0, splitIdx) : rawQuestion)
  const submarketSubtitle = activeSibling
    ? (activeSibling.title !== eventHeadline ? activeSibling.title : null)
    : (splitIdx > 0 ? rawQuestion.slice(splitIdx + 3) : null)

  const activeMarketId = activeSibling?.id ?? market?.slug ?? market?.id ?? ''
  const prob0 = activeSibling
    ? activeSibling.prob
    : Math.max(0.01, Math.min(0.99, market?.leadingProbability ?? 0.5))
  const pct0 = Math.round(prob0 * 100)
  const pct1 = 100 - pct0
  const out0 = activeSibling?.outcomes?.[0] || market?.outcomes?.[0]?.trim() || 'Yes'
  const out1 = activeSibling?.outcomes?.[1] || market?.outcomes?.[1]?.trim() || 'No'

  const perpCoin = tweet.matchedPerp ?? tweet.matchedPerpCoin ?? null
  const initial = (tweet.authorHandle || tweet.authorName || 'X').trim()[0]?.toUpperCase() || 'X'

  return (
    <section
      ref={registerRef}
      data-reel-index={index}
      style={{
        height: '100%',
        minHeight: '100%',
        width: '100%',
        position: 'relative',
        overflow: 'hidden',
        flexShrink: 0,
        backgroundColor: '#000',
        scrollSnapAlign: 'start',
        scrollSnapStop: 'always',
        contain: 'layout paint size',
        transform: 'translateZ(0)',
        WebkitTransform: 'translateZ(0)',
        backfaceVisibility: 'hidden',
        fontFamily: GEIST,
      }}
    >
      {/* Fullscreen edge-to-edge video layer: spans 100% X touching screen edges, zero Y cropping */}
      <div
        onClick={handleVideoTap}
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 1,
          backgroundColor: '#000',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          overflow: 'hidden',
        }}
      >
        {tweet.mediaUrl && (
          <img
            src={tweet.mediaUrl}
            alt=""
            loading="eager"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: '50%',
              transform: 'translateY(-50%)',
              width: '100%',
              height: 'auto',
              display: 'block',
              opacity: videoReady ? 0 : 1,
              transition: 'opacity 0.16s ease',
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Pooled <video> element gets mounted right into this host div (zero remount, instant preload) */}
        <div
          ref={setVideoHost}
          data-reel-host={tweet.tweetId}
          style={{ position: 'absolute', inset: 0 }}
        />

        {(showPauseIcon || userPaused) && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: '50%',
                background: 'rgba(0,0,0,0.48)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {userPaused ? (
                <Play size={25} color="#fff" fill="#fff" style={{ marginLeft: 3 }} />
              ) : (
                <Pause size={25} color="#fff" fill="#fff" />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom gradient scrim */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: '54%',
          background: 'linear-gradient(transparent 0%, rgba(0,0,0,0.58) 42%, rgba(0,0,0,0.94) 100%)',
          pointerEvents: 'none',
          zIndex: 2,
        }}
      />

      {/* Bottom info stack anchored over scrim — 1:1 with Nexus screenshot */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 4,
          padding: '12px 14px 16px',
          opacity: isScrubbing ? 0 : 1,
          transition: 'opacity 0.15s ease',
          pointerEvents: isScrubbing ? 'none' : 'auto',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 8 }}>
          <a
            href={tweet.tweetUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', alignItems: 'center', gap: 9, textDecoration: 'none', minWidth: 0 }}
          >
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                backgroundColor: '#1E1E22',
                border: '0.5px solid rgba(255,255,255,0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11,
                fontWeight: 700,
                color: '#fff',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              {tweet.authorAvatar ? (
                <img src={tweet.authorAvatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                initial
              )}
            </div>
            <span
              style={{
                fontSize: 15.5,
                fontWeight: 700,
                color: '#FFFFFF',
                letterSpacing: -0.2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              @{tweet.authorHandle}
            </span>
          </a>
          <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.34)', flexShrink: 0 }}>
            {relativeTime(tweet.createdAt)}
          </span>
        </div>

        {tweet.body && (
          <div
            onClick={(e) => { e.stopPropagation(); setCaptionExpanded(true) }}
            style={{
              fontSize: 14,
              fontWeight: 400,
              color: 'rgba(255,255,255,0.74)',
              lineHeight: 1.42,
              marginBottom: 14,
              cursor: 'pointer',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {tweet.body}
          </div>
        )}

        {market ? (
          <div>
            <div
              onClick={(e) => { e.stopPropagation(); navigate(`/market/${activeMarketId}`) }}
              style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 14, cursor: 'pointer' }}
            >
              <div
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 12,
                  backgroundColor: '#1A1A1E',
                  border: '0.5px solid rgba(255,255,255,0.1)',
                  overflow: 'hidden',
                  flexShrink: 0,
                  marginTop: 2,
                }}
              >
                {market.imageUrl && (
                  <img
                    src={market.imageUrl}
                    alt=""
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                )}
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 15.5,
                    fontWeight: 700,
                    color: '#FFFFFF',
                    lineHeight: 1.28,
                    letterSpacing: -0.2,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {eventHeadline}
                </div>
                {submarketSubtitle && (
                  <div
                    style={{
                      fontSize: 12.5,
                      color: 'rgba(255,255,255,0.46)',
                      lineHeight: 1.35,
                      marginTop: 3,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {submarketSubtitle}
                  </div>
                )}
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.28)', marginTop: 3 }}>
                  Jupiter
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  openPredict({ marketId: activeMarketId, isYes: true })
                }}
                style={{
                  flex: 1,
                  height: 44,
                  borderRadius: 999,
                  background: 'rgba(0, 200, 5, 0.12)',
                  border: '1px solid rgba(0, 200, 5, 0.26)',
                  color: YUSO_GREEN,
                  fontSize: 14.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {out0} {pct0}¢
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  openPredict({ marketId: activeMarketId, isYes: false })
                }}
                style={{
                  flex: 1,
                  height: 44,
                  borderRadius: 999,
                  background: 'rgba(235, 46, 43, 0.12)',
                  border: '1px solid rgba(235, 46, 43, 0.26)',
                  color: YUSO_RED,
                  fontSize: 14.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {out1} {pct1}¢
              </button>
              {isMultiMarket && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setMoreOpen(true)
                  }}
                  style={{
                    height: 44,
                    padding: '0 20px',
                    borderRadius: 999,
                    flexShrink: 0,
                    background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    color: 'rgba(255,255,255,0.78)',
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  More
                </button>
              )}
            </div>
          </div>
        ) : perpCoin ? (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
              <div
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 12,
                  backgroundColor: '#16161A',
                  border: '0.5px solid rgba(255,255,255,0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {COIN_LOGO[perpCoin] && (
                  <img src={COIN_LOGO[perpCoin]} alt={perpCoin} style={{ width: 28, height: 28, borderRadius: '50%' }} />
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15.5, fontWeight: 700, color: '#FFFFFF', lineHeight: 1.28 }}>
                  {perpCoin}-PERP
                </div>
                {tweet.matchReason && (
                  <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.46)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {tweet.matchReason}
                  </div>
                )}
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.28)', marginTop: 3 }}>
                  Jupiter Perps
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                onClick={(e) => { e.stopPropagation(); openTrade({ coin: perpCoin, side: 'long', leverage: 5 }) }}
                style={{
                  flex: 1,
                  height: 44,
                  borderRadius: 999,
                  background: 'rgba(0, 200, 5, 0.12)',
                  border: '1px solid rgba(0, 200, 5, 0.26)',
                  color: YUSO_GREEN,
                  fontSize: 14.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                Long {perpCoin}
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); openTrade({ coin: perpCoin, side: 'short', leverage: 5 }) }}
                style={{
                  flex: 1,
                  height: 44,
                  borderRadius: 999,
                  background: 'rgba(235, 46, 43, 0.12)',
                  border: '1px solid rgba(235, 46, 43, 0.26)',
                  color: YUSO_RED,
                  fontSize: 14.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                Short {perpCoin}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {captionExpanded && (
        <div
          onClick={(e) => { e.stopPropagation(); setCaptionExpanded(false) }}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 25,
            background: 'rgba(0,0,0,0.78)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-end',
            padding: '24px 18px 28px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                backgroundColor: '#1E1E22',
                border: '0.5px solid rgba(255,255,255,0.14)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11,
                fontWeight: 700,
                color: '#fff',
                overflow: 'hidden',
              }}
            >
              {tweet.authorAvatar ? (
                <img src={tweet.authorAvatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                initial
              )}
            </div>
            <span style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>@{tweet.authorHandle}</span>
            <span style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.4)' }}>{relativeTime(tweet.createdAt)}</span>
          </div>
          <div
            style={{
              fontSize: 15,
              lineHeight: 1.5,
              color: 'rgba(255,255,255,0.92)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              maxHeight: '55%',
              overflowY: 'auto',
            }}
          >
            {tweet.body}
          </div>
          <div style={{ marginTop: 16, fontSize: 11, color: 'rgba(255,255,255,0.35)', letterSpacing: 0.6, textTransform: 'uppercase' }}>
            Tap anywhere to close
          </div>
        </div>
      )}

      {moreOpen && isMultiMarket && (
        <>
          <div
            onClick={(e) => { e.stopPropagation(); setMoreOpen(false) }}
            style={{ position: 'absolute', inset: 0, zIndex: 30, background: 'rgba(0,0,0,0.6)' }}
          />
          <div
            onClick={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 31,
              background: '#0A0A0C',
              borderTop: '0.5px solid rgba(255,255,255,0.1)',
              borderRadius: '22px 22px 0 0',
              maxHeight: '72%',
              display: 'flex',
              flexDirection: 'column',
              paddingBottom: 16,
            }}
          >
            <div style={{ padding: '10px 0 6px', display: 'flex', justifyContent: 'center' }}>
              <div style={{ width: 36, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.14)' }} />
            </div>
            <div style={{ padding: '6px 16px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
              {market?.imageUrl && (
                <img src={market.imageUrl} alt="" style={{ width: 36, height: 36, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15.5, fontWeight: 700, color: '#fff', lineHeight: 1.25 }}>
                  {eventHeadline}
                </div>
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 2 }}>
                  {openSiblings.length} outcomes · Jupiter
                </div>
              </div>
              <button
                onClick={() => setMoreOpen(false)}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  background: 'rgba(255,255,255,0.06)',
                  border: 'none',
                  color: 'rgba(255,255,255,0.6)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '4px 16px 6px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {openSiblings.map((sib) => {
                const selected = sib.id === activeMarketId
                const cents = Math.round(sib.prob * 100)
                return (
                  <button
                    key={sib.id}
                    onClick={() => {
                      setSelectedSubId(sib.id)
                      setMoreOpen(false)
                      openPredict({ marketId: sib.id, isYes: true })
                    }}
                    style={{
                      width: '100%',
                      minHeight: 56,
                      padding: sib.imageUrl ? '10px 14px 10px 12px' : '12px 14px 12px 16px',
                      borderRadius: 14,
                      background: 'transparent',
                      border: selected ? `1.5px solid ${YUSO_GREEN}` : '1px solid rgba(255,255,255,0.26)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      transition: 'border-color 0.14s ease',
                    }}
                  >
                    {sib.imageUrl && (
                      <img
                        src={sib.imageUrl}
                        alt=""
                        loading="lazy"
                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 9,
                          objectFit: 'cover',
                          flexShrink: 0,
                          background: '#16161B',
                        }}
                      />
                    )}
                    <span
                      style={{
                        flex: 1,
                        fontSize: 16,
                        fontWeight: 500,
                        color: '#FFFFFF',
                        letterSpacing: -0.15,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {sib.title}
                    </span>
                    <span
                      style={{
                        minWidth: 66,
                        height: 34,
                        padding: '0 14px',
                        borderRadius: 999,
                        background: 'transparent',
                        border: `1.5px solid ${YUSO_GREEN}`,
                        color: YUSO_GREEN,
                        fontSize: 15,
                        fontWeight: 600,
                        fontVariantNumeric: 'tabular-nums',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {cents}¢
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </>
      )}

      {isScrubbing && (
        <div
          style={{
            position: 'absolute',
            bottom: 58,
            left: 0,
            right: 0,
            zIndex: 14,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              fontSize: 24,
              fontWeight: 600,
              color: '#fff',
              fontVariantNumeric: 'tabular-nums',
              textShadow: '0 2px 10px rgba(0,0,0,0.7)',
            }}
          >
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        </div>
      )}

      <div
        ref={scrubBarRef}
        onClick={(e) => { e.stopPropagation(); updateScrub(e.clientX) }}
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 14,
          height: isScrubbing ? 28 : 8,
          cursor: 'pointer',
          touchAction: 'none',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: isScrubbing ? 14 : 0,
            right: isScrubbing ? 14 : 0,
            bottom: isScrubbing ? 12 : 0,
            height: isScrubbing ? 4 : 2.5,
            background: 'rgba(255,255,255,0.16)',
            borderRadius: isScrubbing ? 2 : 0,
          }}
        >
          <div
            style={{
              height: '100%',
              background: '#fff',
              borderRadius: isScrubbing ? 2 : 0,
              width: `${Math.min(100, Math.max(0, progress * 100))}%`,
              transition: isScrubbing ? 'none' : 'width 0.12s linear',
            }}
          />
        </div>
        {isScrubbing && (
          <div
            style={{
              position: 'absolute',
              left: `calc(14px + (100% - 28px) * ${progress})`,
              bottom: 7,
              transform: 'translateX(-50%)',
              width: 14,
              height: 14,
              borderRadius: '50%',
              background: '#fff',
            }}
          />
        )}
      </div>
    </section>
  )
}

function MobileReelsView() {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const slideRefs = useRef<Map<number, HTMLElement>>(new Map())
  const videoHostRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const videoDockRef = useRef<HTMLDivElement>(null)
  const pooledPlayersRef = useRef<PooledReelPlayer[]>([])

  const tweets = useTwitterFeedStore((s) => s.tweets)
  const loading = useTwitterFeedStore((s) => s.loading)
  const refreshing = useTwitterFeedStore((s) => s.refreshing)
  const importing = useTwitterFeedStore((s) => s.importing)
  const load = useTwitterFeedStore((s) => s.load)
  const importTweet = useTwitterFeedStore((s) => s.importTweet)

  const [category, setCategory] = useState<WireCategory>('all')
  const [muted, setMuted] = useState(true)
  const [activeIndex, setActiveIndex] = useState(0)
  const [hostVersion, setHostVersion] = useState(0)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [importSuccess, setImportSuccess] = useState(false)

  useEffect(() => {
    load()
    const id = window.setInterval(() => load(), 120_000)
    return () => window.clearInterval(id)
  }, [])

  // Allocate a fixed pool of 5 hardware-friendly <video> elements once (exact Nexus MonitorClient architecture)
  useEffect(() => {
    const players: PooledReelPlayer[] = Array.from({ length: REEL_PLAYER_POOL_SIZE }, () => {
      const el = document.createElement('video')
      el.dataset.reelPlayer = 'true'
      el.preload = 'auto'
      el.loop = true
      el.controls = false
      el.defaultMuted = true
      el.muted = true
      el.volume = 1
      el.autoplay = false
      el.playsInline = true
      el.disablePictureInPicture = true
      el.setAttribute('playsinline', 'true')
      el.setAttribute('webkit-playsinline', 'true')
      // Edge-to-edge full X width, zero Y crop
      el.style.position = 'absolute'
      el.style.left = '0'
      el.style.right = '0'
      el.style.top = '50%'
      el.style.transform = 'translateY(-50%)'
      el.style.width = '100%'
      el.style.height = 'auto'
      el.style.display = 'block'
      el.style.backgroundColor = 'transparent'
      return { el, slotId: null, rawUrl: null, src: null, triedProxy: false }
    })
    pooledPlayersRef.current = players
    return () => {
      players.forEach(({ el }) => {
        el.pause()
        el.removeAttribute('src')
        el.load()
        el.remove()
      })
      pooledPlayersRef.current = []
    }
  }, [])

  const visible = useMemo(
    () =>
      tweets.filter((t) => {
        if (!t.videoUrl) return false
        if (!t.matchedMarket && !t.matchedPerp && !t.matchedPerpCoin) return false
        if (category !== 'all' && t.category !== category) return false
        return true
      }),
    [tweets, category],
  )

  const registerVideoHost = useCallback((slotId: string, el: HTMLDivElement | null) => {
    const hosts = videoHostRefs.current
    const prev = hosts.get(slotId) || null
    if (el) {
      hosts.set(slotId, el)
      if (prev !== el) setHostVersion((v) => v + 1)
    } else if (prev) {
      hosts.delete(slotId)
      setHostVersion((v) => v + 1)
    }
  }, [])

  // Desired rolling 5-slot window:
  //   activeIndex (playing), +1, +2, +3 (preloading ahead), and -1 (1 behind warm for scroll-up).
  //   Anything 2+ above (<= activeIndex - 2) is IMMEDIATELY evicted & unloaded to free that slot for +3!
  const desiredSlots = useMemo(() => {
    const out: Array<{ slotId: string; slideIndex: number; rawUrl: string }> = []
    for (let i = activeIndex; i < visible.length && out.length < REEL_PLAYER_POOL_SIZE - 1; i++) {
      const t = visible[i]
      if (t?.videoUrl) out.push({ slotId: t.tweetId, slideIndex: i, rawUrl: t.videoUrl })
    }
    if (activeIndex > 0) {
      const prev = visible[activeIndex - 1]
      if (prev?.videoUrl && out.length < REEL_PLAYER_POOL_SIZE) {
        out.push({ slotId: prev.tweetId, slideIndex: activeIndex - 1, rawUrl: prev.videoUrl })
      }
    }
    return out
  }, [activeIndex, visible])

  // Schedule the 5 pooled <video> players across the rolling window
  useEffect(() => {
    const players = pooledPlayersRef.current
    const dock = videoDockRef.current
    if (!players.length || !dock) return

    const available = [...players]
    const takePlayer = (match: (p: PooledReelPlayer) => boolean) => {
      const idx = available.findIndex(match)
      if (idx === -1) return null
      return available.splice(idx, 1)[0]
    }

    for (const desired of desiredSlots) {
      // Reuse existing player already holding this video (preserves its preloaded buffer!)
      // Or recycle a freed player (e.g. the one just evicted from activeIndex - 2)
      const player =
        takePlayer((p) => p.slotId === desired.slotId) ||
        takePlayer((p) => p.rawUrl === desired.rawUrl) ||
        available.shift()
      if (!player) continue

      const isActive = desired.slideIndex === activeIndex
      const urlChanged = player.rawUrl !== desired.rawUrl
      const host = videoHostRefs.current.get(desired.slotId) || dock

      player.slotId = desired.slotId
      player.rawUrl = desired.rawUrl

      if (urlChanged) {
        const directUrl = getDirectVideoUrl(desired.rawUrl)
        player.triedProxy = false
        player.src = directUrl
        player.el.pause()
        player.el.onerror = () => {
          if (player.triedProxy) return
          const proxyUrl = getProxyFallbackUrl(desired.rawUrl)
          if (proxyUrl && player.src !== proxyUrl) {
            player.triedProxy = true
            player.src = proxyUrl
            player.el.src = proxyUrl
            player.el.load()
          }
        }
        player.el.src = directUrl
        // Start buffering ahead right now while user is watching above!
        player.el.load()
      }

      player.el.defaultMuted = muted
      player.el.muted = muted
      player.el.volume = 1
      player.el.dataset.reelActive = isActive ? 'true' : 'false'

      if (player.el.parentElement !== host) {
        host.appendChild(player.el)
      }

      if (isActive) {
        const start = () => {
          if (player.el.dataset.reelActive !== 'true') return
          if (player.el.paused || player.el.ended) {
            player.el.play().catch(() => {
              if (!player.el.muted) {
                player.el.muted = true
                player.el.play().catch(() => {})
              }
            })
          }
        }
        if (player.el.readyState >= 2) {
          start()
        } else {
          player.el.oncanplay = () => {
            player.el.oncanplay = null
            start()
          }
          player.el.onloadeddata = () => {
            player.el.onloadeddata = null
            start()
          }
        }
      } else {
        player.el.oncanplay = null
        player.el.onloadeddata = null
        if (!player.el.paused) player.el.pause()
        if (player.el.currentTime > 0 && player.el.readyState >= 1) {
          try { player.el.currentTime = 0 } catch {}
        }
      }
    }

    // Any leftover players (e.g. from activeIndex - 2) are IMMEDIATELY unloaded to free RAM + decoder
    for (const player of available) {
      player.slotId = null
      player.rawUrl = null
      player.src = null
      player.triedProxy = false
      player.el.onerror = null
      player.el.oncanplay = null
      player.el.onloadeddata = null
      player.el.dataset.reelActive = 'false'
      if (!player.el.paused) player.el.pause()
      player.el.removeAttribute('src')
      player.el.load()
      if (player.el.parentElement !== dock) {
        dock.appendChild(player.el)
      }
    }
  }, [activeIndex, desiredSlots, muted, hostVersion])

  // Pause/resume active pooled video on tab visibility change
  useEffect(() => {
    const onVis = () => {
      for (const p of pooledPlayersRef.current) {
        if (document.visibilityState === 'hidden') {
          if (!p.el.paused) p.el.pause()
        } else if (p.el.dataset.reelActive === 'true' && p.el.paused) {
          p.el.play().catch(() => {})
        }
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    const root = scrollerRef.current
    if (!root) return
    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx: number | null = null
        let bestRatio = 0.35
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < bestRatio) continue
          const idx = Number((entry.target as HTMLElement).dataset.reelIndex)
          if (Number.isFinite(idx)) {
            bestIdx = idx
            bestRatio = entry.intersectionRatio
          }
        }
        if (bestIdx !== null) setActiveIndex(bestIdx)
      },
      { root, threshold: [0.2, 0.35, 0.55, 0.75] },
    )
    slideRefs.current.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [visible.length, category, activeIndex])

  // Unlock audio synchronously across ALL 5 pooled players inside the tap gesture for iOS Safari
  function handleToggleMute() {
    const nextMuted = !muted
    setMuted(nextMuted)
    for (const p of pooledPlayersRef.current) {
      p.el.defaultMuted = nextMuted
      p.el.muted = nextMuted
      p.el.volume = 1
      if (p.el.dataset.reelActive === 'true' && p.el.paused) {
        p.el.play().catch(() => {})
      }
    }
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault()
    if (!urlInput.trim() || importing) return
    setImportError(null)
    setImportSuccess(false)
    try {
      const imported = await importTweet(urlInput.trim())
      if (!imported.videoUrl) {
        setImportError('No video found on that X post.')
        return
      }
      setUrlInput('')
      setImportSuccess(true)
      setActiveIndex(0)
      scrollerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      setTimeout(() => { setImportSuccess(false); setOptionsOpen(false) }, 900)
    } catch (err: any) {
      setImportError(err?.message ?? 'Could not import that link')
    }
  }

  return (
    <div
      style={{
        height: '100%',
        width: '100%',
        backgroundColor: '#000',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 'calc(10px + var(--safe-top))',
          right: 12,
          zIndex: 15,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <button
          onClick={handleToggleMute}
          aria-label={muted ? 'Unmute' : 'Mute'}
          style={{
            width: 34,
            height: 34,
            borderRadius: '50%',
            background: muted ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.2)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            border: '0.5px solid rgba(255,255,255,0.14)',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>

        <button
          onClick={() => { setOptionsOpen(true); setImportError(null) }}
          aria-label="Filter and import"
          style={{
            width: 34,
            height: 34,
            borderRadius: '50%',
            background: category !== 'all' ? 'rgba(0, 200, 5, 0.2)' : 'rgba(255,255,255,0.08)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            border: category !== 'all' ? '0.5px solid rgba(0, 200, 5, 0.45)' : '0.5px solid rgba(255,255,255,0.14)',
            color: category !== 'all' ? YUSO_GREEN : '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <SlidersHorizontal size={15} />
        </button>
      </div>

      {loading && visible.length === 0 ? (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' }}>
          <div className="spin" style={{ width: 28, height: 28, border: '2px solid rgba(255,255,255,0.15)', borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : visible.length === 0 ? (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32, color: 'rgba(255,255,255,0.4)', fontSize: 14, textAlign: 'center' }}>
          No Jupiter-matched video reels in this category yet.
        </div>
      ) : (
        <div
          ref={scrollerRef}
          style={{
            position: 'absolute',
            inset: 0,
            overflowY: 'auto',
            backgroundColor: '#000',
            scrollSnapType: 'y mandatory',
            overscrollBehavior: 'none',
            WebkitOverflowScrolling: 'touch',
            transform: 'translateZ(0)',
            WebkitTransform: 'translateZ(0)',
            backfaceVisibility: 'hidden',
            contain: 'layout paint size',
            scrollbarWidth: 'none',
          }}
        >
          {/* Hidden dock for unused pooled video elements (exact Nexus MonitorClient pattern) */}
          <div
            ref={videoDockRef}
            style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden', opacity: 0, pointerEvents: 'none' }}
          />
          {visible.map((tweet, idx) => {
            // Rolling window: 1 above (warm) + active + 3 below (preloading); 2+ above immediately unmounted & evicted
            const inWindow = idx >= activeIndex - 1 && idx <= activeIndex + 3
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
                    minHeight: '100%',
                    flexShrink: 0,
                    backgroundColor: '#000',
                    scrollSnapAlign: 'start',
                    scrollSnapStop: 'always',
                    contain: 'layout paint size',
                  }}
                />
              )
            }
            return (
              <MobileReelSlide
                key={tweet.tweetId}
                tweet={tweet}
                index={idx}
                isActive={idx === activeIndex}
                shouldPreload={idx > activeIndex && idx <= activeIndex + 3}
                muted={muted}
                registerVideoHost={registerVideoHost}
                registerRef={(el) => {
                  if (el) slideRefs.current.set(idx, el)
                  else slideRefs.current.delete(idx)
                }}
              />
            )
          })}
        </div>
      )}

      {optionsOpen && (
        <>
          <div
            onClick={() => setOptionsOpen(false)}
            style={{ position: 'absolute', inset: 0, zIndex: 40, background: 'rgba(0,0,0,0.6)' }}
          />
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 41,
              background: '#111114',
              borderTop: '0.5px solid rgba(255,255,255,0.1)',
              borderRadius: '22px 22px 0 0',
              padding: '10px 16px 22px',
            }}
          >
            <div style={{ width: 36, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.16)', margin: '0 auto 14px' }} />

            <div style={{ fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.55)', marginBottom: 10 }}>
              Category
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
              {CATEGORIES.map((c) => {
                const on = category === c.id
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      setCategory(c.id)
                      setActiveIndex(0)
                      scrollerRef.current?.scrollTo({ top: 0 })
                      setOptionsOpen(false)
                    }}
                    style={{
                      padding: '7px 14px',
                      borderRadius: 999,
                      border: 'none',
                      fontSize: 13,
                      fontWeight: on ? 700 : 500,
                      background: on ? '#fff' : 'rgba(255,255,255,0.08)',
                      color: on ? '#000' : 'rgba(255,255,255,0.75)',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    {c.label}
                  </button>
                )
              })}
            </div>

            <form onSubmit={handleImport} style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,0.55)', marginBottom: 8 }}>
                Import X video
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://x.com/user/status/..."
                  style={{
                    flex: 1,
                    background: 'rgba(255,255,255,0.07)',
                    border: 'none',
                    borderRadius: 12,
                    padding: '10px 12px',
                    fontSize: 13.5,
                    color: '#fff',
                  }}
                />
                <button
                  type="submit"
                  disabled={!urlInput.trim() || importing}
                  style={{
                    padding: '0 16px',
                    borderRadius: 12,
                    border: 'none',
                    background: urlInput.trim() ? '#fff' : 'rgba(255,255,255,0.08)',
                    color: urlInput.trim() ? '#000' : 'rgba(255,255,255,0.35)',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: urlInput.trim() ? 'pointer' : 'not-allowed',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  {importSuccess ? <Check size={14} /> : importing ? 'Adding…' : <><Link2 size={13} /> Add</>}
                </button>
              </div>
              {importError && <div style={{ marginTop: 6, fontSize: 12, color: YUSO_RED }}>{importError}</div>}
            </form>

            <button
              onClick={() => { load(true); setOptionsOpen(false) }}
              style={{
                width: '100%',
                padding: '12px 0',
                borderRadius: 12,
                background: 'rgba(255,255,255,0.06)',
                border: 'none',
                color: '#fff',
                fontSize: 13.5,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : undefined} />
              Refresh feed
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export default function ReelsView() {
  const isDesktop = useIsDesktop()
  return isDesktop ? <DesktopReelsView /> : <MobileReelsView />
}
