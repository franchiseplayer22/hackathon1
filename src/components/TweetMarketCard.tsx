import { useState, useEffect, useRef } from 'react'
import { ExternalLink, Search, X, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { MarketRef } from '@/constants/models'
import type { MatchedTweet } from '@/stores/useTwitterFeedStore'
import { useTwitterFeedStore } from '@/stores/useTwitterFeedStore'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import { COIN_LOGO, relativeTime } from '@/components/PostCard'
import MarketEmbed from '@/components/MarketEmbed'
import { searchEvents, eventToMarketRef, toMarketRef } from '@/lib/jupPredict'

const GEIST = "'Geist', system-ui, sans-serif"

function getProxiedVideoUrl(rawUrl: string): string {
  if (rawUrl.includes('video.twimg.com') && typeof window !== 'undefined' && window.location.hostname !== 'localhost') {
    return `/api/media-proxy?url=${encodeURIComponent(rawUrl)}`
  }
  return rawUrl
}

function InlineTweetVideo({ rawUrl, poster }: { rawUrl: string; poster?: string | null }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [src, setSrc] = useState(() => getProxiedVideoUrl(rawUrl))
  const [muted, setMuted] = useState(true)

  useEffect(() => {
    setSrc(getProxiedVideoUrl(rawUrl))
  }, [rawUrl])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          v.muted = muted
          v.play().catch(() => {
            v.muted = true
            v.play().catch(() => {})
          })
        } else {
          v.pause()
        }
      },
      { threshold: 0.5 },
    )
    observer.observe(v)
    return () => observer.disconnect()
  }, [src, muted])

  return (
    <div
      style={{
        position: 'relative',
        marginTop: 8,
        borderRadius: 12,
        overflow: 'hidden',
        backgroundColor: '#000',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <video
        ref={videoRef}
        src={src}
        poster={poster ?? undefined}
        loop
        muted={muted}
        playsInline
        preload="metadata"
        onClick={(e) => {
          const v = e.currentTarget
          if (v.paused) v.play().catch(() => {})
          else v.pause()
        }}
        onError={() => {
          if (src !== rawUrl) setSrc(rawUrl)
        }}
        style={{
          width: '100%',
          maxHeight: 420,
          objectFit: 'contain',
          display: 'block',
          backgroundColor: '#000',
          cursor: 'pointer',
        }}
      />
      <button
        onClick={(e) => {
          e.stopPropagation()
          const next = !muted
          setMuted(next)
          if (videoRef.current) {
            videoRef.current.muted = next
            if (videoRef.current.paused) videoRef.current.play().catch(() => {})
          }
        }}
        aria-label={muted ? 'Unmute video' : 'Mute video'}
        style={{
          position: 'absolute',
          right: 10,
          bottom: 10,
          width: 32,
          height: 32,
          borderRadius: '50%',
          backgroundColor: 'rgba(0,0,0,0.68)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(255,255,255,0.16)',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
        }}
      >
        {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
      </button>
    </div>
  )
}

function XMark({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

function TweetBody({ text }: { text: string }) {
  const parts = text.split(/(\$[A-Za-z]{2,10}|@[A-Za-z0-9_]+|#[A-Za-z0-9_]+)/g)
  return (
    <div style={{ fontSize: 14.3, color: '#EDEDF0', lineHeight: '20px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
      {parts.map((part, i) => {
        if (/^\$[A-Za-z]{2,10}$/.test(part)) {
          return <span key={i} style={{ color: '#00C805', fontWeight: 600, fontFamily: GEIST }}>{part}</span>
        }
        if (/^[@#][A-Za-z0-9_]+$/.test(part)) {
          return <span key={i} style={{ color: C.mention }}>{part}</span>
        }
        return <span key={i}>{part}</span>
      })}
    </div>
  )
}

interface Props {
  tweet: MatchedTweet
}

export default function TweetMarketCard({ tweet }: Props) {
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
    <div
      className="post-card"
      style={{ backgroundColor: '#09090B', padding: 14, borderBottom: '1px solid rgba(255,255,255,0.04)' }}
    >
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        {/* Author avatar */}
        <a
          href={tweet.tweetUrl}
          target="_blank"
          rel="noreferrer"
          style={{ textDecoration: 'none', flexShrink: 0 }}
        >
          <div style={{
            width: 36, height: 36, borderRadius: '50%',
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
          {/* Meta row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <a
              href={tweet.tweetUrl}
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: 14, fontWeight: 700, color: '#fff', textDecoration: 'none', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              {tweet.authorName}
            </a>
            <span style={{ fontSize: 12.5, color: '#71767B' }}>@{tweet.authorHandle}</span>
            <span style={{ color: '#71767B', display: 'inline-flex', alignItems: 'center' }} title="Ported from X">
              <XMark size={11.5} />
            </span>
            <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.45)', marginLeft: 'auto', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {relativeTime(tweet.createdAt)}
              <a
                href={tweet.tweetUrl}
                target="_blank"
                rel="noreferrer"
                style={{ color: '#71767B', display: 'inline-flex', alignItems: 'center' }}
                title="Open on X"
              >
                <ExternalLink size={12} />
              </a>
            </span>
          </div>

          {/* Tweet body */}
          <div style={{ marginTop: 6 }}>
            <TweetBody text={tweet.body} />
          </div>

          {/* Media: inline autoplay video or image */}
          {tweet.videoUrl ? (
            <InlineTweetVideo rawUrl={tweet.videoUrl} poster={tweet.mediaUrl} />
          ) : tweet.mediaUrl ? (
            <img
              src={tweet.mediaUrl}
              alt=""
              style={{
                marginTop: 8, borderRadius: 10, maxWidth: '100%', maxHeight: 260,
                objectFit: 'cover', display: 'block', border: '1px solid rgba(255,255,255,0.08)',
              }}
            />
          ) : null}

          {/* Auto-matched Jupiter Prediction Market */}
          {tweet.matchedMarket && (
            <div style={{ marginTop: 4 }}>
              <MarketEmbed market={tweet.matchedMarket} showTradeButtons />
            </div>
          )}

          {/* Action bar: matched Perp Long/Short + Match/Swap Jupiter market */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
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
                background: pickerOpen ? 'rgba(255,255,255,0.12)' : 'transparent',
                border: `1px solid ${C.divider}`,
                borderRadius: 999,
                padding: '4px 10px',
                fontSize: 11.5,
                fontWeight: 600,
                color: '#B8B8C2',
                cursor: 'pointer',
              }}
            >
              <SlidersHorizontal size={11.5} />
              {tweet.matchedMarket ? 'Swap market' : 'Match Jup market'}
            </button>
          </div>

          {/* Inline Jupiter Market Matcher / Swapper */}
          {pickerOpen && (
            <div style={{ marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: '#121216', border: `1px solid ${C.divider}` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 8, backgroundColor: '#1A1A20' }}>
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
                <div style={{ padding: '10px 4px', fontSize: 12, color: C.secondary }}>Searching Jupiter…</div>
              )}
              {!searching && results.length > 0 && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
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
                        borderRadius: 8, background: 'rgba(255,255,255,0.03)',
                        border: 'none', cursor: 'pointer', textAlign: 'left', width: '100%',
                      }}
                    >
                      {m.imageUrl && (
                        <img src={m.imageUrl} alt="" style={{ width: 26, height: 26, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }} />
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
                <div style={{ padding: '10px 4px', fontSize: 12, color: C.secondary }}>No open Jupiter markets found.</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
