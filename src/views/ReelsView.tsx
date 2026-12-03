import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  RefreshCw, Link2, Check, X,
  SlidersHorizontal, Volume2, VolumeX, Play, Pause,
} from 'lucide-react'
import { useTwitterFeedStore, type MatchedTweet } from '@/stores/useTwitterFeedStore'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import { usePredictSheetStore } from '@/stores/usePredictSheetStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import type { WireCategory } from '@/lib/twitterFeed'
import { COIN_LOGO, relativeTime } from '@/components/PostCard'
import { fetchEvent, type PredEvent, type PredMarket } from '@/lib/jupPredict'
import TwitterFeedPanel from '@/components/TwitterFeedPanel'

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

function getProxiedVideoUrl(rawUrl: string): string {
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

function yesProbOf(m: PredMarket): number {
  const p = m.buyYes || m.sellYes || 0.5
  return Math.max(0.01, Math.min(0.99, p))
}

function ReelSlide({
  tweet,
  index,
  isActive,
  shouldPreload,
  muted,
  registerRef,
}: {
  tweet: MatchedTweet
  index: number
  isActive: boolean
  shouldPreload: boolean
  muted: boolean
  registerRef: (el: HTMLElement | null) => void
}) {
  const navigate = useNavigate()
  const openTrade = useTradeSheetStore((s) => s.open)
  const openPredict = usePredictSheetStore((s) => s.open)

  const videoRef = useRef<HTMLVideoElement>(null)
  const scrubBarRef = useRef<HTMLDivElement>(null)
  const pauseIconTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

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
  const [moreOpen, setMoreOpen] = useState(false)

  // Fetch full Jupiter event when active so multi-outcome markets show sibling outcomes + "More" pill
  const market = tweet.matchedMarket ?? null
  const [eventData, setEventData] = useState<PredEvent | null>(null)
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null)
  const fetchedEventRef = useRef<string | null>(null)

  useEffect(() => {
    const eventId = market?.eventId
    if (!isActive || !eventId || fetchedEventRef.current === eventId) return
    fetchedEventRef.current = eventId
    fetchEvent(eventId)
      .then((ev) => setEventData(ev))
      .catch(() => {})
  }, [isActive, market?.eventId])

  useEffect(() => {
    setVideoSrc(getProxiedVideoUrl(rawVideoUrl))
    setVideoReady(false)
  }, [rawVideoUrl])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.defaultMuted = muted
    v.muted = muted
    v.volume = 1
  }, [muted])

  // Rock-solid autoplay controller (Nexus MonitorClient pattern)
  const tryPlay = useCallback(() => {
    const v = videoRef.current
    if (!v || !isActive || userPaused) return
    if (document.visibilityState === 'hidden') return
    v.muted = muted
    const p = v.play()
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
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
        setMoreOpen(false)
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
    pauseIconTimer.current = setTimeout(() => setShowPauseIcon(false), 550)
  }

  // Edge-to-edge touch scrub bar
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

  // Resolve multi-market siblings (from fetched event OR market.submarkets)
  const openSiblings: Array<{ id: string; title: string; prob: number; outcomes: [string, string] }> = (() => {
    if (eventData && eventData.markets.length > 0) {
      return eventData.markets
        .filter((m) => m.status === 'open')
        .map((m) => ({
          id: m.marketId,
          title: m.title,
          prob: yesProbOf(m),
          outcomes: [m.outcomes[0] || 'Yes', m.outcomes[1] || 'No'] as [string, string],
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
        }))
        .sort((a, b) => b.prob - a.prob)
    }
    return []
  })()

  const isMultiMarket = openSiblings.length > 1
  const activeSibling = isMultiMarket
    ? openSiblings.find((s) => s.id === (selectedSubId || market?.id)) ?? openSiblings[0]
    : null

  // Event headline vs submarket subtitle (1:1 to Nexus screenshot)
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
      {/* Fullscreen edge-to-edge video layer: always spans 100% width touching left/right screen edges,
          never squished horizontally by the bottom stack, and can bleed cleanly behind text & Yes/No pills */}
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
            if (videoSrc !== rawVideoUrl && rawVideoUrl) {
              setVideoSrc(rawVideoUrl)
            }
          }}
          style={{
            width: '100%',
            height: 'auto',
            display: 'block',
            backgroundColor: 'transparent',
          }}
        />

        {/* Brief centered glass play/pause indicator */}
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

      {/* Bottom gradient scrim so text & pills stay crisp when tall videos extend behind them */}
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
        {/* 1. X profile row: avatar + @handle + relative time */}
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

        {/* 2. Caption: strictly 2 lines with ellipsis, tap to expand full caption */}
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

        {/* 3. Matched Jupiter Prediction Market (1:1 Nexus layout, yuso colors) */}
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

            {/* Bottom pill row: Yes | No | (More ONLY if multi-market) */}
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
          /* Matched Jupiter Perp fallback (same 1:1 layout, no More pill) */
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

      {/* Expanded full caption overlay (tap caption to open, tap anywhere to dismiss) */}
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

      {/* Multi-market outcomes sheet ("More" button — Nexus siblings drawer) */}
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

            <div style={{ flex: 1, overflowY: 'auto', padding: '0 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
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
                      padding: '12px 14px',
                      borderRadius: 14,
                      background: selected ? 'rgba(0, 200, 5, 0.10)' : 'rgba(255,255,255,0.035)',
                      border: selected ? '1px solid rgba(0, 200, 5, 0.35)' : '1px solid rgba(255,255,255,0.06)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    <span
                      style={{
                        flex: 1,
                        fontSize: 14,
                        fontWeight: selected ? 700 : 500,
                        color: '#fff',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {sib.title}
                    </span>
                    <span
                      style={{
                        padding: '5px 11px',
                        borderRadius: 999,
                        background: 'rgba(0, 200, 5, 0.14)',
                        border: '0.5px solid rgba(0, 200, 5, 0.3)',
                        color: YUSO_GREEN,
                        fontSize: 13.5,
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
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

      {/* Scrubbing timestamp readout */}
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

      {/* Thin edge-to-edge touch-scrubbable progress bar */}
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

export default function ReelsView() {
  const isDesktop = useIsDesktop()
  if (isDesktop) {
    return <TwitterFeedPanel />
  }
  return <MobileReelsView />
}

function MobileReelsView() {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const slideRefs = useRef<Map<number, HTMLElement>>(new Map())

  const tweets = useTwitterFeedStore((s) => s.tweets)
  const loading = useTwitterFeedStore((s) => s.loading)
  const refreshing = useTwitterFeedStore((s) => s.refreshing)
  const importing = useTwitterFeedStore((s) => s.importing)
  const load = useTwitterFeedStore((s) => s.load)
  const importTweet = useTwitterFeedStore((s) => s.importTweet)

  const [category, setCategory] = useState<WireCategory>('all')
  const [muted, setMuted] = useState(true)
  const [activeIndex, setActiveIndex] = useState(0)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [importError, setImportError] = useState<string | null>(null)
  const [importSuccess, setImportSuccess] = useState(false)

  useEffect(() => {
    load()
    const id = window.setInterval(() => load(), 120_000)
    return () => window.clearInterval(id)
  }, [])

  // Mobile Reels: strictly video-only AND only clips matched to a live Jupiter market or perp
  const visible = tweets.filter((t) => {
    if (!t.videoUrl) return false
    if (!t.matchedMarket && !t.matchedPerp && !t.matchedPerpCoin) return false
    if (category !== 'all' && t.category !== category) return false
    return true
  })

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
  }, [visible.length, category, activeIndex])

  // Unlock audio synchronously inside tap gesture for iOS Safari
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
      {/* Ultra-minimal floating top-right controls (keeps top clean black like screenshot) */}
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

      {/* Fullscreen vertical snap-scroll container */}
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
          {visible.map((tweet, idx) => {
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

      {/* Nexus-style options bottom sheet: Category filter + Import X + Refresh */}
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

            {/* Category pills */}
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

            {/* Import X video */}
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

            {/* Refresh button */}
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
