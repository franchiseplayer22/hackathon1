import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  RefreshCw, Link2, Check, ExternalLink, Search, X,
  SlidersHorizontal, ChevronUp, ChevronDown, Volume2, VolumeX, Play, Pause,
} from 'lucide-react'
import type { MarketRef } from '@/constants/models'
import { useTwitterFeedStore, type MatchedTweet } from '@/stores/useTwitterFeedStore'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import { usePredictSheetStore } from '@/stores/usePredictSheetStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import type { WireCategory } from '@/lib/twitterFeed'
import { COIN_LOGO, relativeTime } from '@/components/PostCard'
import { searchEvents, eventToMarketRef, toMarketRef } from '@/lib/jupPredict'

const GEIST = "'Geist', system-ui, sans-serif"

const CATEGORIES: Array<{ id: WireCategory; label: string }> = [
  { id: 'all',      label: 'All' },
  { id: 'politics', label: 'Politics' },
  { id: 'crypto',   label: 'Crypto' },
  { id: 'sports',   label: 'Sports' },
  { id: 'culture',  label: 'Culture' },
  { id: 'macro',    label: 'Macro' },
  { id: 'tech',     label: 'Tech' },
]

function getProxiedVideoUrl(rawUrl: string): string {
  // Proxy video.twimg.com through our Vercel streaming proxy (with Range support)
  // so X MP4 URLs never 403 or stall in mobile Safari / Chrome.
  if (rawUrl.includes('video.twimg.com') && typeof window !== 'undefined' && window.location.hostname !== 'localhost') {
    return `/api/media-proxy?url=${encodeURIComponent(rawUrl)}`
  }
  return rawUrl
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

function ReelSlide({
  tweet,
  index,
  total,
  isDesktop,
  isActive,
  shouldPreload,
  muted,
  registerRef,
}: {
  tweet: MatchedTweet
  index: number
  total: number
  isDesktop: boolean
  isActive: boolean
  shouldPreload: boolean
  muted: boolean
  registerRef: (el: HTMLElement | null) => void
}) {
  const navigate = useNavigate()
  const openTrade = useTradeSheetStore((s) => s.open)
  const openPredict = usePredictSheetStore((s) => s.open)
  const setManualMarket = useTwitterFeedStore((s) => s.setManualMarket)

  const videoRef = useRef<HTMLVideoElement>(null)
  const scrubBarRef = useRef<HTMLDivElement>(null)
  const pauseIconTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const rawVideoUrl = tweet.videoUrl || ''
  const [videoSrc, setVideoSrc] = useState(() => getProxiedVideoUrl(rawVideoUrl))
  const [videoReady, setVideoReady] = useState(false)
  const [userPaused, setUserPaused] = useState(false)
  const [showPauseIcon, setShowPauseIcon] = useState(false)
  const [progress, setProgress] = useState(0)
  const [duration, setDuration] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [isScrubbing, setIsScrubbing] = useState(false)
  const progressRef = useRef(0)

  const [captionExpanded, setCaptionExpanded] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<MarketRef[]>([])

  // Reset source if tweet changes
  useEffect(() => {
    setVideoSrc(getProxiedVideoUrl(rawVideoUrl))
    setVideoReady(false)
  }, [rawVideoUrl])

  // Keep DOM muted state synced
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.defaultMuted = muted
    v.muted = muted
    v.volume = 1
  }, [muted])

  // Rock-solid autoplay controller (ported from Nexus MonitorClient):
  // plays on active change, loadeddata, canplay, canplaythrough, and tab visibility
  const tryPlay = useCallback(() => {
    const v = videoRef.current
    if (!v || !isActive || userPaused) return
    if (document.visibilityState === 'hidden') return
    v.muted = muted
    const p = v.play()
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // If unmuted autoplay was blocked by browser policy, force muted autoplay so video never stalls
        if (!v.muted) {
          v.muted = true
          v.play().catch(() => {})
        }
      })
    }
  }, [isActive, userPaused, muted])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return

    if (isActive && !userPaused) {
      if (v.readyState >= 2) {
        tryPlay()
      } else {
        v.load()
        tryPlay()
      }
    } else {
      v.pause()
      if (!isActive) {
        setUserPaused(false)
        setCaptionExpanded(false)
        setPickerOpen(false)
      }
    }
  }, [isActive, userPaused, videoSrc, tryPlay])

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') tryPlay()
      else videoRef.current?.pause()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [tryPlay])

  // Tap video to toggle play/pause with brief centered glass feedback (Nexus style)
  function handleVideoTap() {
    if (captionExpanded) {
      setCaptionExpanded(false)
      return
    }
    const v = videoRef.current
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
    pauseIconTimer.current = setTimeout(() => setShowPauseIcon(false), 600)
  }

  // Edge-to-edge touch + mouse scrub bar (exact Nexus pattern)
  const updateScrub = useCallback((clientX: number) => {
    const bar = scrubBarRef.current
    const v = videoRef.current
    if (!bar || !v || !v.duration) return
    const rect = bar.getBoundingClientRect()
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    progressRef.current = pct
    setProgress(pct)
    setCurrentTime(pct * v.duration)
    v.currentTime = pct * v.duration
  }, [])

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
      const v = videoRef.current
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
  }, [userPaused])

  // Manual Jupiter market search
  useEffect(() => {
    if (!pickerOpen) return
    clearTimeout(searchTimer.current)
    const q = query.trim()
    if (!q) { setResults([]); return }
    searchTimer.current = setTimeout(async () => {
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
    return () => clearTimeout(searchTimer.current)
  }, [query, pickerOpen])

  const initial = (tweet.authorName || tweet.authorHandle || 'X').trim()[0]?.toUpperCase() || 'X'
  const perpCoin = tweet.matchedPerp ?? tweet.matchedPerpCoin ?? null
  const market = tweet.matchedMarket ?? null
  const prob0 = market ? Math.max(0.01, Math.min(0.99, market.leadingProbability ?? 0.5)) : 0.5
  const pct0 = Math.round(prob0 * 100)
  const pct1 = 100 - pct0
  const out0 = market?.outcomes?.[0]?.trim() || 'Yes'
  const out1 = market?.outcomes?.[1]?.trim() || 'No'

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
      {/* Full-bleed video layer + instant poster underneath */}
      <div
        onClick={handleVideoTap}
        style={{
          position: 'absolute',
          inset: 0,
          backgroundColor: '#000',
          cursor: 'pointer',
          zIndex: 1,
        }}
      >
        {tweet.mediaUrl && (
          <img
            src={tweet.mediaUrl}
            alt=""
            loading="eager"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              backgroundColor: '#000',
              opacity: videoReady ? 0 : 1,
              transition: 'opacity 0.18s ease',
              pointerEvents: 'none',
            }}
          />
        )}

        <video
          ref={videoRef}
          src={videoSrc}
          poster={tweet.mediaUrl ?? undefined}
          autoPlay={isActive}
          loop
          playsInline
          muted={muted}
          preload={isActive || shouldPreload ? 'auto' : 'metadata'}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onLoadedData={() => { setVideoReady(true); tryPlay() }}
          onCanPlay={() => { setVideoReady(true); tryPlay() }}
          onCanPlayThrough={() => { setVideoReady(true); tryPlay() }}
          onPlaying={() => setVideoReady(true)}
          onTimeUpdate={(e) => {
            if (isScrubbing) return
            const v = e.currentTarget
            setCurrentTime(v.currentTime)
            setProgress(v.duration ? v.currentTime / v.duration : 0)
          }}
          onError={() => {
            // If proxy failed (e.g. local dev without /api), fall back straight to direct video URL
            if (videoSrc !== rawVideoUrl && rawVideoUrl) {
              setVideoSrc(rawVideoUrl)
            }
          }}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            backgroundColor: 'transparent',
            display: 'block',
          }}
        />
      </div>

      {/* Centered brief play/pause feedback icon */}
      {(showPauseIcon || userPaused) && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              width: 60,
              height: 60,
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
              <Play size={26} color="#fff" fill="#fff" style={{ marginLeft: 3 }} />
            ) : (
              <Pause size={26} color="#fff" fill="#fff" />
            )}
          </div>
        </div>
      )}

      {/* Subtle top gradient scrim so floating top nav is always legible */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 110,
          background: 'linear-gradient(rgba(0,0,0,0.72), transparent)',
          pointerEvents: 'none',
          zIndex: 2,
        }}
      />

      {/* Bottom gradient scrim — expands when caption is tapped (exact Nexus pattern) */}
      <div
        onClick={captionExpanded ? () => setCaptionExpanded(false) : undefined}
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: captionExpanded ? '100%' : '52%',
          background: captionExpanded
            ? 'rgba(0,0,0,0.68)'
            : 'linear-gradient(transparent 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0.92) 100%)',
          pointerEvents: captionExpanded ? 'auto' : 'none',
          zIndex: 2,
          transition: 'height 0.22s ease, background 0.22s ease',
        }}
      />

      {/* Bottom flat overlay: author + caption + frameless Jupiter market pills */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          padding: isDesktop ? '0 16px 20px' : '0 14px 18px',
          zIndex: 4,
          opacity: isScrubbing ? 0 : 1,
          transition: 'opacity 0.18s ease',
          pointerEvents: isScrubbing ? 'none' : 'auto',
        }}
      >
        {/* Author line */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 5 }}>
          <a
            href={tweet.tweetUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', alignItems: 'center', gap: 7, textDecoration: 'none', minWidth: 0 }}
          >
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                background: 'rgba(255,255,255,0.12)',
                border: '1px solid rgba(255,255,255,0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 10,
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
                fontSize: 14,
                fontWeight: 700,
                color: '#fff',
                textShadow: '0 1px 4px rgba(0,0,0,0.55)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              @{tweet.authorHandle}
            </span>
          </a>
          <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)', textShadow: '0 1px 3px rgba(0,0,0,0.5)', flexShrink: 0 }}>
            {relativeTime(tweet.createdAt)}
          </span>
          <a
            href={tweet.tweetUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            title="Open on X"
            style={{ color: 'rgba(255,255,255,0.5)', display: 'inline-flex', padding: 2, marginLeft: 'auto' }}
          >
            <ExternalLink size={13} />
          </a>
          <span style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.35)', fontVariantNumeric: 'tabular-nums' }}>
            {index + 1}/{total}
          </span>
        </div>

        {/* Tweet caption — 2-line clamp, tap to expand (Nexus UX) */}
        {tweet.body && (
          <div
            onClick={(e) => { e.stopPropagation(); setCaptionExpanded((v) => !v) }}
            style={{
              fontSize: 13,
              fontWeight: 400,
              color: 'rgba(255,255,255,0.82)',
              lineHeight: 1.4,
              marginBottom: market || perpCoin ? 10 : 8,
              textShadow: '0 1px 4px rgba(0,0,0,0.55)',
              cursor: 'pointer',
              ...(captionExpanded
                ? { maxHeight: '42vh', overflowY: 'auto' }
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

        {/* Frameless matched Jupiter Prediction market (Nexus flat style) */}
        {market && (
          <div style={{ marginBottom: perpCoin ? 8 : 0 }}>
            <div
              onClick={(e) => { e.stopPropagation(); navigate(`/market/${market.slug}`) }}
              style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, cursor: 'pointer' }}
            >
              {market.imageUrl && (
                <img
                  src={market.imageUrl}
                  alt=""
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 10,
                    objectFit: 'cover',
                    border: '0.5px solid rgba(255,255,255,0.16)',
                    backgroundColor: '#161618',
                    flexShrink: 0,
                  }}
                />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: 'rgba(255,255,255,0.92)',
                    lineHeight: 1.3,
                    textShadow: '0 1px 6px rgba(0,0,0,0.6)',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical' as const,
                    overflow: 'hidden',
                  }}
                >
                  {market.displayQuestion ?? market.question}
                </div>
                {tweet.matchReason && (
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {tweet.matchReason}
                  </div>
                )}
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); setPickerOpen(true) }}
                title="Swap matched Jupiter market"
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  background: 'rgba(255,255,255,0.08)',
                  border: '0.5px solid rgba(255,255,255,0.14)',
                  color: 'rgba(255,255,255,0.65)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <SlidersHorizontal size={13} />
              </button>
            </div>

            {/* Yes / No glass pills — exact Nexus styling, wired to Jupiter PredictSheet */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  openPredict({ marketId: market.id, isYes: true })
                }}
                style={{
                  flex: 1,
                  padding: '9px 0',
                  borderRadius: 999,
                  background: 'rgba(34,197,94,0.16)',
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                  border: '0.5px solid rgba(34,197,94,0.38)',
                  color: '#22c55e',
                  fontSize: 13.5,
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
                  openPredict({ marketId: market.id, isYes: false })
                }}
                style={{
                  flex: 1,
                  padding: '9px 0',
                  borderRadius: 999,
                  background: 'rgba(239,68,68,0.16)',
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                  border: '0.5px solid rgba(239,68,68,0.38)',
                  color: '#ef4444',
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {out1} {pct1}¢
              </button>
            </div>
          </div>
        )}

        {/* Jupiter Perps Long / Short glass pills */}
        {perpCoin && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={(e) => { e.stopPropagation(); openTrade({ coin: perpCoin, side: 'long', leverage: 5 }) }}
              style={{
                flex: 1,
                padding: '9px 0',
                borderRadius: 999,
                background: 'rgba(34,197,94,0.14)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                border: '0.5px solid rgba(34,197,94,0.34)',
                color: '#22c55e',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                fontFamily: 'inherit',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              {COIN_LOGO[perpCoin] && (
                <img src={COIN_LOGO[perpCoin]} alt={perpCoin} style={{ width: 15, height: 15, borderRadius: '50%' }} />
              )}
              Long {perpCoin}
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); openTrade({ coin: perpCoin, side: 'short', leverage: 5 }) }}
              style={{
                flex: 1,
                padding: '9px 0',
                borderRadius: 999,
                background: 'rgba(239,68,68,0.14)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                border: '0.5px solid rgba(239,68,68,0.34)',
                color: '#ef4444',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                fontFamily: 'inherit',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              Short {perpCoin}
            </button>
            {!market && (
              <button
                onClick={(e) => { e.stopPropagation(); setPickerOpen(true) }}
                title="Match a Jupiter prediction market"
                style={{
                  width: 38,
                  height: 36,
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.08)',
                  border: '0.5px solid rgba(255,255,255,0.14)',
                  color: 'rgba(255,255,255,0.75)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <SlidersHorizontal size={14} />
              </button>
            )}
          </div>
        )}

        {/* Unmatched clip: tiny clean match pill */}
        {!market && !perpCoin && (
          <button
            onClick={(e) => { e.stopPropagation(); setPickerOpen(true) }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 13px',
              borderRadius: 999,
              background: 'rgba(255,255,255,0.08)',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              border: '0.5px solid rgba(255,255,255,0.16)',
              color: 'rgba(255,255,255,0.85)',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            <SlidersHorizontal size={12} />
            Match Jupiter market
          </button>
        )}
      </div>

      {/* Scrubbing timestamp readout */}
      {isScrubbing && (
        <div
          style={{
            position: 'absolute',
            bottom: 64,
            left: 0,
            right: 0,
            zIndex: 12,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              fontSize: 26,
              fontWeight: 600,
              color: '#fff',
              fontVariantNumeric: 'tabular-nums',
              textShadow: '0 2px 10px rgba(0,0,0,0.65)',
              letterSpacing: '0.03em',
            }}
          >
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        </div>
      )}

      {/* Edge-to-edge touch-scrubbable progress bar (exact Nexus pattern) */}
      <div
        ref={scrubBarRef}
        onClick={(e) => { e.stopPropagation(); updateScrub(e.clientX) }}
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: 12,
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
            background: 'rgba(255,255,255,0.2)',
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
              boxShadow: '0 0 6px rgba(0,0,0,0.4)',
            }}
          />
        )}
      </div>

      {/* Clean bottom-sheet Jupiter market picker */}
      {pickerOpen && (
        <>
          <div
            onClick={(e) => { e.stopPropagation(); setPickerOpen(false) }}
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 30,
              background: 'rgba(0,0,0,0.55)',
            }}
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
              background: '#0C0C0E',
              borderTop: '0.5px solid rgba(255,255,255,0.12)',
              borderRadius: '20px 20px 0 0',
              padding: '12px 14px 20px',
              maxHeight: '62%',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ width: 36, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.16)', margin: '0 auto 12px' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 12, backgroundColor: '#18181D' }}>
              <Search size={15} color="#8E8E93" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Jupiter prediction markets…"
                style={{ flex: 1, fontSize: 14, border: 'none', color: '#fff', outline: 'none' }}
                autoFocus
              />
              <button
                onClick={() => setPickerOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, display: 'flex' }}
              >
                <X size={16} color="#8E8E93" />
              </button>
            </div>

            <div style={{ marginTop: 10, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {searching && (
                <div style={{ padding: '12px 4px', fontSize: 13, color: '#8E8E93' }}>Searching Jupiter…</div>
              )}
              {!searching && results.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    setManualMarket(tweet.tweetId, m)
                    setPickerOpen(false)
                    setQuery('')
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 10px',
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.04)',
                    border: '0.5px solid rgba(255,255,255,0.06)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    width: '100%',
                  }}
                >
                  {m.imageUrl && (
                    <img src={m.imageUrl} alt="" style={{ width: 32, height: 32, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
                  )}
                  <span style={{ flex: 1, fontSize: 13, fontWeight: 500, color: '#EDEDF0' }} className="line-clamp-2">
                    {m.question}
                  </span>
                  {m.leadingProbability != null && (
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#22c55e', fontFamily: GEIST, flexShrink: 0 }}>
                      {Math.round(m.leadingProbability * 100)}¢
                    </span>
                  )}
                </button>
              ))}
              {!searching && query.trim().length > 0 && results.length === 0 && (
                <div style={{ padding: '12px 4px', fontSize: 13, color: '#8E8E93' }}>No open Jupiter markets found.</div>
              )}
            </div>
          </div>
        </>
      )}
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

  // Video-only Reels feed
  const visible = tweets.filter((t) => {
    if (!t.videoUrl) return false
    if (category !== 'all' && t.category !== category) return false
    if (matchedOnly && !t.matchedMarket && !t.matchedPerp && !t.matchedPerpCoin) return false
    return true
  })

  // Track which reel is snapped into view (exact Nexus threshold pattern)
  useEffect(() => {
    const root = scrollerRef.current
    if (!root) return
    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx: number | null = null
        let bestRatio = 0.45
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
      { root, threshold: [0.25, 0.45, 0.65, 0.85] },
    )
    slideRefs.current.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [visible.length, category, matchedOnly, activeIndex])

  // Unlock audio synchronously inside click gesture so iOS Safari plays sound immediately
  function handleToggleMute() {
    const nextMuted = !muted
    setMuted(nextMuted)
    const activeSlide = slideRefs.current.get(activeIndex)
    const activeVideo = activeSlide?.querySelector('video')
    if (activeVideo) {
      activeVideo.defaultMuted = nextMuted
      activeVideo.muted = nextMuted
      activeVideo.volume = 1
      if (activeVideo.paused) activeVideo.play().catch(() => {})
    }
  }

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
      if (e.key === 'm' || e.key === 'M') handleToggleMute()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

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
      setTimeout(() => { setImportSuccess(false); setImportOpen(false) }, 1100)
    } catch (err: any) {
      setImportError(err?.message ?? 'Could not import that link')
    }
  }

  return (
    <div
      style={{
        height: isDesktop ? 'calc(100dvh - 56px)' : '100%',
        width: '100%',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'stretch',
        backgroundColor: '#000',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Fullscreen stage on mobile; sleek centered 9:16 Reels viewport on desktop */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: isDesktop ? 450 : '100%',
          height: '100%',
          backgroundColor: '#000',
          borderLeft: isDesktop ? '1px solid rgba(255,255,255,0.07)' : 'none',
          borderRight: isDesktop ? '1px solid rgba(255,255,255,0.07)' : 'none',
          overflow: 'hidden',
        }}
      >
        {/* Floating translucent top bar over video (Nexus style — zero screen space wasted) */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 15,
            paddingTop: isDesktop ? 10 : 'calc(10px + var(--safe-top))',
            paddingLeft: 10,
            paddingRight: 10,
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              pointerEvents: 'auto',
            }}
          >
            {/* Scrollable category pills */}
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                overflowX: 'auto',
                scrollbarWidth: 'none',
                paddingRight: 4,
              }}
            >
              {CATEGORIES.map((c) => {
                const on = category === c.id
                return (
                  <button
                    key={c.id}
                    onClick={() => { setCategory(c.id); setActiveIndex(0); scrollerRef.current?.scrollTo({ top: 0 }) }}
                    style={{
                      background: on ? '#fff' : 'rgba(0,0,0,0.45)',
                      backdropFilter: 'blur(10px)',
                      WebkitBackdropFilter: 'blur(10px)',
                      border: on ? '1px solid #fff' : '0.5px solid rgba(255,255,255,0.16)',
                      borderRadius: 999,
                      padding: '5px 11px',
                      fontSize: 12,
                      fontWeight: on ? 700 : 500,
                      color: on ? '#000' : 'rgba(255,255,255,0.85)',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {c.label}
                  </button>
                )
              })}
            </div>

            {/* Compact right-side glass controls: Sound, Matched, Import, Refresh */}
            <button
              onClick={handleToggleMute}
              title={muted ? 'Unmute (M)' : 'Mute (M)'}
              aria-label={muted ? 'Unmute' : 'Mute'}
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: muted ? 'rgba(0,0,0,0.52)' : 'rgba(255,255,255,0.2)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
                border: '0.5px solid rgba(255,255,255,0.2)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>

            <button
              onClick={() => setMatchedOnly((v) => !v)}
              title="Only clips matched to a live Jupiter market"
              style={{
                height: 32,
                padding: '0 10px',
                borderRadius: 999,
                background: matchedOnly ? 'rgba(34,197,94,0.25)' : 'rgba(0,0,0,0.52)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
                border: matchedOnly ? '0.5px solid rgba(34,197,94,0.55)' : '0.5px solid rgba(255,255,255,0.18)',
                color: matchedOnly ? '#22c55e' : 'rgba(255,255,255,0.85)',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              Jup
            </button>

            <button
              onClick={() => { setImportOpen((v) => !v); setImportError(null) }}
              title="Import X video URL"
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: importOpen ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.52)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
                border: '0.5px solid rgba(255,255,255,0.18)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Link2 size={14} />
            </button>

            <button
              onClick={() => load(true)}
              title="Refresh video reels"
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: 'rgba(0,0,0,0.52)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
                border: '0.5px solid rgba(255,255,255,0.18)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : undefined} />
            </button>
          </div>

          {/* Slide-down X video importer */}
          {importOpen && (
            <form
              onSubmit={handleImport}
              style={{
                marginTop: 8,
                padding: 8,
                borderRadius: 14,
                background: 'rgba(12,12,15,0.92)',
                backdropFilter: 'blur(14px)',
                WebkitBackdropFilter: 'blur(14px)',
                border: '0.5px solid rgba(255,255,255,0.16)',
                pointerEvents: 'auto',
              }}
            >
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Paste x.com/user/status/... video link"
                  style={{
                    flex: 1,
                    backgroundColor: 'rgba(255,255,255,0.07)',
                    border: 'none',
                    borderRadius: 10,
                    padding: '8px 10px',
                    fontSize: 13,
                    color: '#fff',
                    outline: 'none',
                  }}
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={!urlInput.trim() || importing}
                  style={{
                    background: urlInput.trim() ? '#fff' : '#26262C',
                    color: urlInput.trim() ? '#000' : '#8E8E93',
                    border: 'none',
                    borderRadius: 10,
                    padding: '0 13px',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: urlInput.trim() ? 'pointer' : 'not-allowed',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  {importSuccess ? <Check size={14} /> : importing ? 'Adding…' : 'Add'}
                </button>
              </div>
              {importError && <div style={{ marginTop: 5, fontSize: 12, color: '#ef4444' }}>{importError}</div>}
            </form>
          )}
        </div>

        {/* Snap-scroll fullscreen container (exact Nexus GPU-accelerated physics) */}
        {loading && visible.length === 0 ? (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' }}>
            <div className="spin" style={{ width: 28, height: 28, border: '2px solid rgba(255,255,255,0.15)', borderTopColor: '#fff', borderRadius: '50%' }} />
          </div>
        ) : visible.length === 0 ? (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32, color: 'rgba(255,255,255,0.45)', fontSize: 14, textAlign: 'center' }}>
            {matchedOnly
              ? 'No Jupiter-matched video clips in this category yet. Tap Jup to view all video reels.'
              : 'No video reels cached yet. Trigger /api/cron/sync-reels or tap the link icon to paste an X video.'}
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
            {visible.map((tweet, idx) => {
              // Windowed slide mounting (ported from Nexus MonitorClient)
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
                <ReelSlide
                  key={tweet.tweetId}
                  tweet={tweet}
                  index={idx}
                  total={visible.length}
                  isDesktop={isDesktop}
                  isActive={idx === activeIndex}
                  shouldPreload={idx === activeIndex + 1 || idx === activeIndex + 2}
                  muted={muted}
                  registerRef={(el) => {
                    if (el) slideRefs.current.set(idx, el)
                    else slideRefs.current.delete(idx)
                  }}
                />
              )
            })}
          </div>
        )}
      </div>

      {/* Desktop up/down reel nav controls outside the 9:16 phone stage */}
      {isDesktop && visible.length > 1 && (
        <div
          style={{
            position: 'absolute',
            right: 20,
            top: '50%',
            transform: 'translateY(-50%)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            zIndex: 10,
          }}
        >
          <button
            onClick={() => stepReel(-1)}
            aria-label="Previous reel"
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              backgroundColor: '#141418',
              border: '1px solid rgba(255,255,255,0.1)',
              color: '#EDEDF0',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ChevronUp size={18} />
          </button>
          <button
            onClick={() => stepReel(1)}
            aria-label="Next reel"
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              backgroundColor: '#141418',
              border: '1px solid rgba(255,255,255,0.1)',
              color: '#EDEDF0',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ChevronDown size={18} />
          </button>
        </div>
      )}
    </div>
  )
}
