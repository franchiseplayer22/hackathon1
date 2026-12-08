import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ChevronDown, ChevronLeft, Check, Share2 } from 'lucide-react'
import { C } from '@/constants/tokens'
import PostCard, { COIN_LOGO, fmtPerpPnl } from '@/components/PostCard'
import PerpCandleChart, { CANDLE_DOWN, CANDLE_UP } from '@/components/PerpCandleChart'
import PerpOrderBook from '@/components/PerpOrderBook'
import UpDownPriceChart from '@/components/UpDownPriceChart'
import UpDownOrderBook from '@/components/UpDownOrderBook'
import { ALL_PERP_COINS, fetchMarketStats, isPerpCoin, PERP_META, type JupMarketStats, type PerpCoin } from '@/lib/jupPerps'
import { fetchEvents, fmtCents, searchEvents, yesProbability, type PredEvent } from '@/lib/jupPredict'
import {
  ALL_UPDOWN_COINS,
  fetchPriceToBeat,
  fetchUpDownSpotTick,
  fmtCountdown,
  fmtRoundWindowLabel,
  fmtUpDownSpot,
  isUpDownCoin,
  UPDOWN_COIN_META,
  type UpDownCoin,
} from '@/lib/jupUpDown'
import { useUpDownLiveFeed } from '@/lib/useUpDownLiveFeed'
import { useFeedStore } from '@/stores/useFeedStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import { usePredictSheetStore } from '@/stores/usePredictSheetStore'
import { selectActiveRound, useUpDownStore } from '@/stores/useUpDownStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { rankAndFilterPosts } from '@/lib/ranking'
import { useIsDesktop } from '@/lib/useIsDesktop'

const GEIST = "'Geist', system-ui, sans-serif"
const COINS: PerpCoin[] = ALL_PERP_COINS
const HL_INFO_URL = 'https://api.hyperliquid.xyz/info'

interface HlMarketCtx {
  oraclePx: number
  dayVolUsd: number
  openInterestUsd: number
  fundingPct: number
}

function fmtCompactUsd(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '—'
  if (v >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(2)}B`
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}K`
  return `$${v.toFixed(0)}`
}

function fmtPx(px: number): string {
  if (!px) return '—'
  if (px >= 1000) return `$${px.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  if (px >= 1) return `$${px.toFixed(2)}`
  return `$${px.toFixed(4)}`
}

export default function PerpView() {
  const { coin: rawCoin = 'SOL' } = useParams<{ coin: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const mode: 'perps' | 'updown' = searchParams.get('mode') === 'updown' ? 'updown' : 'perps'
  const isUpDown = mode === 'updown'

  const upper = rawCoin.toUpperCase()
  const coin: PerpCoin = isPerpCoin(upper) ? upper : 'SOL'
  const upDownCoin: UpDownCoin = isUpDownCoin(upper) ? upper : 'SOL'
  const activeCoinLabel = isUpDown ? upDownCoin : coin
  const meta = PERP_META[coin]

  const isDesktop = useIsDesktop()
  const [modeMenuOpen, setModeMenuOpen] = useState(false)
  const modeMenuRef = useRef<HTMLDivElement | null>(null)
  const [stats, setStats] = useState<JupMarketStats | null>(null)
  const [hlCtx, setHlCtx] = useState<HlMarketCtx | null>(null)
  const [tab, setTab] = useState<'Feed' | 'Order Book' | 'Predictions' | 'Positions'>('Feed')
  const [predEvents, setPredEvents] = useState<PredEvent[]>([])

  // Up/Down shared live state + real-time spot price stream
  const udRounds = useUpDownStore((s) => s.rounds)
  const udTimeframe = useUpDownStore((s) => s.timeframe)
  const udSelectedEventId = useUpDownStore((s) => s.selectedEventId)
  const udSide = useUpDownStore((s) => s.side)
  const setUdTimeframe = useUpDownStore((s) => s.setTimeframe)
  const setUdSelectedEventId = useUpDownStore((s) => s.setSelectedEventId)
  const setUdSide = useUpDownStore((s) => s.setSide)
  const refreshUdRounds = useUpDownStore((s) => s.refreshRounds)

  const [nowMs, setNowMs] = useState(() => Date.now())
  const [priceToBeat, setPriceToBeat] = useState<number | null>(null)
  const [fallbackTickPx, setFallbackTickPx] = useState<number | null>(null)
  const liveTickRef = useRef<{ price: number; ts: number } | null>(null)

  const posts = useFeedStore((s) => s.posts)
  const loadFeed = useFeedStore((s) => s.load)
  const upvotes = useVoteStore((s) => s.upvotes)
  const downvotes = useVoteStore((s) => s.downvotes)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)
  const openTrade = useTradeSheetStore((s) => s.open)
  const openPredict = usePredictSheetStore((s) => s.open)
  const positions = usePositionStore((s) => s.positions)

  // Close mode dropdown on outside click
  useEffect(() => {
    if (!modeMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [modeMenuOpen])

  // 1-second clock for Up/Down countdowns & round rollover
  useEffect(() => {
    if (!isUpDown) return
    const id = window.setInterval(() => setNowMs(Date.now()), 1_000)
    return () => window.clearInterval(id)
  }, [isUpDown])

  // Fetch & poll live Jupiter Up/Down rounds
  useEffect(() => {
    if (!isUpDown) return
    refreshUdRounds(true)
    const id = window.setInterval(() => refreshUdRounds(true), 12_000)
    return () => window.clearInterval(id)
  }, [isUpDown, refreshUdRounds])

  const { active: activeRound, coinTfRounds, availableTfs } = useMemo(
    () => selectActiveRound(udRounds, upDownCoin, udTimeframe, udSelectedEventId),
    [udRounds, upDownCoin, udTimeframe, udSelectedEventId, Math.floor(nowMs / 5000)],
  )

  // Auto-roll to next live round when active round ends
  useEffect(() => {
    if (!isUpDown || !activeRound) return
    if (nowMs >= activeRound.windowEndMs) {
      setUdSelectedEventId(null)
      refreshUdRounds(true)
    }
  }, [isUpDown, activeRound, nowMs, setUdSelectedEventId, refreshUdRounds])

  // Dual-feed real-time WebSocket stream (Polymarket RTDS Chainlink/Binance + Hyperliquid allMids)
  const { livePrice: wsLivePx } = useUpDownLiveFeed(
    upDownCoin,
    activeRound?.timeframe ?? udTimeframe,
    isUpDown,
    (tick) => {
      liveTickRef.current = { price: tick.price, ts: tick.timestamp }
    },
  )

  const spotLivePx = wsLivePx ?? fallbackTickPx

  // Fetch exact "Price to Beat" at windowStartMs + initial REST tick seed before first WS frame
  useEffect(() => {
    if (!isUpDown) return
    const ctrl = new AbortController()
    const winStart = activeRound?.windowStartMs ?? Math.floor(Date.now() / 300_000) * 300_000

    liveTickRef.current = null
    setPriceToBeat(null)
    setFallbackTickPx(null)

    const loadBeat = () => {
      fetchPriceToBeat(upDownCoin, winStart, ctrl.signal)
        .then((px) => {
          if (!ctrl.signal.aborted && px != null) setPriceToBeat(px)
        })
        .catch(() => {})
    }

    fetchUpDownSpotTick(upDownCoin, ctrl.signal)
      .then((px) => {
        if (!ctrl.signal.aborted && px != null) {
          setFallbackTickPx(px)
          if (!liveTickRef.current) liveTickRef.current = { price: px, ts: Date.now() }
        }
      })
      .catch(() => {})

    loadBeat()
    const beatId = window.setInterval(loadBeat, 20_000)
    return () => {
      ctrl.abort()
      window.clearInterval(beatId)
    }
  }, [isUpDown, upDownCoin, activeRound?.eventId, activeRound?.windowStartMs])

  const coinPositions = useMemo(
    () => positions.filter((p) => p.coin.toUpperCase() === activeCoinLabel),
    [positions, activeCoinLabel],
  )

  useEffect(() => {
    if (posts.length === 0) loadFeed({ sort: 'hot', holdersOnly: false })
  }, [])

  useEffect(() => {
    setStats(null)
    setHlCtx(null)
    const ctrl = new AbortController()
    const load = () => fetchMarketStats(coin, ctrl.signal).then(setStats).catch(() => {})
    const loadHl = async () => {
      try {
        const res = await fetch(HL_INFO_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
          signal: ctrl.signal,
        })
        if (!res.ok) return
        const json = (await res.json()) as [
          { universe?: Array<{ name: string }> },
          Array<{ oraclePx?: string; dayNtlVlm?: string; openInterest?: string; funding?: string; markPx?: string }>,
        ]
        const idx = json?.[0]?.universe?.findIndex((u) => u.name.toUpperCase() === coin) ?? -1
        if (idx >= 0 && json[1]?.[idx] && !ctrl.signal.aborted) {
          const c = json[1][idx]
          const oraclePx = parseFloat(c.oraclePx ?? c.markPx ?? '0') || 0
          const dayVolUsd = parseFloat(c.dayNtlVlm ?? '0') || 0
          const oiCoin = parseFloat(c.openInterest ?? '0') || 0
          const fundingPct = (parseFloat(c.funding ?? '0') || 0) * 100
          setHlCtx({
            oraclePx,
            dayVolUsd,
            openInterestUsd: oiCoin * oraclePx,
            fundingPct,
          })
        }
      } catch {
        // Non-fatal
      }
    }
    load()
    loadHl()
    const id = window.setInterval(load, 8_000)
    const hlId = window.setInterval(loadHl, 30_000)
    return () => {
      ctrl.abort()
      window.clearInterval(id)
      window.clearInterval(hlId)
    }
  }, [coin])

  // Live Jupiter prediction / up-down markets for this coin (fallback to trending crypto markets)
  useEffect(() => {
    const ctrl = new AbortController()
    searchEvents(meta.name, 8, ctrl.signal)
      .then(async (found) => {
        const valid = found.filter((ev) => ev.markets.some((m) => m.status === 'open'))
        if (valid.length >= 2) {
          if (!ctrl.signal.aborted) setPredEvents(valid.slice(0, 8))
          return
        }
        const fallback = await fetchEvents({ category: 'crypto', filter: 'trending', end: 8 }, ctrl.signal).catch(() => [])
        if (!ctrl.signal.aborted) setPredEvents(fallback.filter((ev) => ev.markets.some((m) => m.status === 'open')).slice(0, 8))
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [coin, meta.name])

  const coinPosts = useMemo(
    () => posts.filter((p) => !p.replyTo && p.jupPosition?.coin?.toUpperCase() === coin),
    [posts, coin],
  )
  const fallbackPerpPosts = useMemo(
    () => posts.filter((p) => !p.replyTo && Boolean(p.jupPosition)),
    [posts],
  )
  const usingFallbackPosts = coinPosts.length === 0 && fallbackPerpPosts.length > 0
  const ranked = rankAndFilterPosts(
    usingFallbackPosts ? fallbackPerpPosts : coinPosts,
    { upvotes, downvotes },
    { sort: 'hot', holdersOnly: false },
  )

  useEffect(() => {
    const keys = ranked.map((p) => `post:${p.no}`)
    if (keys.length) loadVotes(keys, username)
  }, [ranked.length, username])

  const chg = stats?.change24hPct ?? null

  const switchMode = (nextMode: 'perps' | 'updown') => {
    setModeMenuOpen(false)
    if (nextMode === 'updown') {
      const target = isUpDownCoin(upper) ? upper : 'SOL'
      navigate(`/perp/${target}?mode=updown`, { replace: true })
    } else {
      const target = isPerpCoin(upper) ? upper : 'SOL'
      navigate(`/perp/${target}`, { replace: true })
    }
  }

  const barCoins = isUpDown ? ALL_UPDOWN_COINS : COINS
  const udDelta = priceToBeat != null && spotLivePx != null ? spotLivePx - priceToBeat : null
  const udDeltaPct = priceToBeat && udDelta != null ? (udDelta / priceToBeat) * 100 : null
  const udIsWinningUp = udDelta != null ? udDelta >= 0 : true
  const udTimeLeftMs = activeRound ? Math.max(0, activeRound.windowEndMs - nowMs) : 0
  const udIsUpcoming = activeRound ? nowMs < activeRound.windowStartMs : false
  const udUpPct = activeRound ? Math.round(activeRound.upPrice * 100) : 50
  const udDownPct = activeRound ? Math.round(activeRound.downPrice * 100) : 50

  return (
    <div style={{ minHeight: '100%', backgroundColor: '#000000', display: 'flex', flexDirection: 'column' }}>
      {/* Top Bar with Mode Dropdown (Perps / Up-Down) + Coin Switcher */}
      <div
        style={{
          position: 'sticky', top: 0, zIndex: 25,
          backgroundColor: 'rgba(0, 0, 0, 0.92)',
          backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
          paddingTop: 'var(--safe-top)',
          borderBottom: `1px solid ${C.divider}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 16px' }}>
          {/* Back: previous screen, or the feed when the chart was opened directly */}
          <button
            type="button"
            aria-label="Back"
            className="pressable"
            onClick={() => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate('/feed'))}
            style={{
              width: 32, height: 32, flexShrink: 0, marginRight: -4, borderRadius: 999,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              backgroundColor: '#141418', border: '1px solid rgba(255,255,255,0.16)', cursor: 'pointer',
            }}
          >
            <ChevronLeft size={18} color="#fff" />
          </button>
          {/* Mode Switcher Dropdown (Perps <-> Up / Down) */}
          <div ref={modeMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setModeMenuOpen((v) => !v)}
              className="pressable"
              style={{
                height: 32,
                padding: '0 11px',
                borderRadius: 999,
                backgroundColor: '#141418',
                border: modeMenuOpen ? '1px solid rgba(255,255,255,0.45)' : '1px solid rgba(255,255,255,0.16)',
                color: '#FFFFFF',
                fontSize: 12.5,
                fontWeight: 700,
                fontFamily: GEIST,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <span>{isUpDown ? 'Up / Down' : 'Perps'}</span>
              <ChevronDown
                size={14}
                color="#A1A1AA"
                style={{ transform: modeMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform 120ms' }}
              />
            </button>

            {modeMenuOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 38,
                  left: 0,
                  width: 224,
                  background: '#0D0D11',
                  border: '1px solid #282832',
                  borderRadius: 12,
                  padding: 5,
                  boxShadow: '0 14px 36px rgba(0, 0, 0, 0.78)',
                  zIndex: 40,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                {([
                  { id: 'perps' as const, title: 'Perps', sub: 'Jupiter Perps · up to 100×' },
                  { id: 'updown' as const, title: 'Up / Down', sub: 'Live 5m / 15m / 1h / 1d · Jupiter' },
                ]).map((opt) => {
                  const active = mode === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => switchMode(opt.id)}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: 'none',
                        background: active ? 'rgba(255,255,255,0.08)' : 'transparent',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        textAlign: 'left',
                        fontFamily: GEIST,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>{opt.title}</div>
                        <div style={{ fontSize: 11, color: '#71717A', marginTop: 1 }}>{opt.sub}</div>
                      </div>
                      {active && <Check size={14} color="#22C55E" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="no-scrollbar" style={{ display: 'flex', alignItems: 'center', gap: 6, overflowX: 'auto', flex: 1, minWidth: 0 }}>
            {barCoins.map((c) => {
              const on = c === activeCoinLabel
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => navigate(isUpDown ? `/perp/${c}?mode=updown` : `/perp/${c}`, { replace: true })}
                  style={{
                    flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 5,
                    height: 32, padding: '0 11px', borderRadius: 999,
                    background: on ? 'rgba(255,255,255,0.12)' : 'transparent',
                    border: on ? '1px solid rgba(255,255,255,0.4)' : `1px solid ${C.divider}`,
                    color: on ? '#fff' : C.secondary,
                    fontSize: 12.5, fontWeight: on ? 700 : 500, fontFamily: GEIST,
                    cursor: 'pointer', whiteSpace: 'nowrap',
                  }}
                >
                  {COIN_LOGO[c] && <img src={COIN_LOGO[c]} alt={c} style={{ width: 15, height: 15, borderRadius: '50%', objectFit: 'cover' }} />}
                  {c}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={() => navigator.share?.({ title: isUpDown ? `${upDownCoin} Up/Down on yuso` : `${coin}-PERP on yuso`, url: window.location.href }).catch(() => navigator.clipboard?.writeText(window.location.href).catch(() => {}))}
            aria-label="Share"
            style={{
              width: 36, height: 36, borderRadius: 999,
              backgroundColor: '#141418', border: '1px solid rgba(255,255,255,0.1)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0,
            }}
          >
            <Share2 size={16} color="#B8B8C2" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, paddingBottom: isDesktop ? 28 : 92 }}>
        <div style={{ padding: '14px 16px 12px' }}>
          {isUpDown ? (
            <>
              {/* Nexus-Style Up/Down Market Hero + Live Round Stats */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14, marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {COIN_LOGO[upDownCoin] && (
                    <img src={COIN_LOGO[upDownCoin]} alt={upDownCoin} style={{ width: 36, height: 36, borderRadius: '50%', background: '#141418', padding: 3 }} />
                  )}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span style={{ fontSize: 18, fontWeight: 700, color: '#fff', fontFamily: GEIST, lineHeight: '21px' }}>
                        {UPDOWN_COIN_META[upDownCoin].name} Up or Down
                      </span>
                      <span
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          fontSize: 10, fontWeight: 700, color: '#22C55E',
                          background: 'rgba(34, 197, 94, 0.12)', border: '1px solid rgba(34, 197, 94, 0.35)',
                          borderRadius: 999, padding: '2px 7px', letterSpacing: 0.4,
                        }}
                      >
                        <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#22C55E' }} />
                        LIVE
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: C.secondary }}>
                      {activeRound
                        ? fmtRoundWindowLabel(activeRound.windowStartMs, activeRound.windowEndMs, activeRound.timeframe)
                        : 'Jupiter Prediction · Chainlink TWAP'}
                    </div>
                  </div>
                </div>

                {isDesktop && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 22, fontFamily: GEIST, fontVariantNumeric: 'tabular-nums' }}>
                    <div>
                      <div style={{ fontSize: 11, color: '#71717A' }}>Price to Beat</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#F59E0B' }}>
                        {priceToBeat != null ? fmtUpDownSpot(priceToBeat, upDownCoin) : udIsUpcoming ? 'At open' : '—'}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: '#71717A' }}>vs Target</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: udIsWinningUp ? '#22C55E' : '#EF4444' }}>
                        {udDeltaPct != null ? `${udDeltaPct >= 0 ? '+' : ''}${udDeltaPct.toFixed(2)}%` : '—'}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: '#71717A' }}>{udIsUpcoming ? 'Starts In' : 'Ends In'}</div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#E4E4E7' }}>
                        {activeRound ? fmtCountdown(udIsUpcoming ? Math.max(0, activeRound.windowStartMs - nowMs) : udTimeLeftMs) : '—'}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: '#71717A' }}>Up / Down</div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        <span style={{ color: '#22C55E' }}>{udUpPct}¢</span>
                        <span style={{ color: '#52525B' }}> / </span>
                        <span style={{ color: '#EF4444' }}>{udDownPct}¢</span>
                      </div>
                    </div>
                  </div>
                )}

                <div style={{ textAlign: 'right', fontFamily: GEIST, fontVariantNumeric: 'tabular-nums', marginLeft: 'auto' }}>
                  <div style={{ fontSize: 22, fontWeight: 700, color: '#fff', lineHeight: '25px' }}>
                    {fmtUpDownSpot(spotLivePx, upDownCoin)}
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: udIsWinningUp ? '#22C55E' : '#EF4444', marginTop: 2 }}>
                    {udIsWinningUp ? `Up ${udUpPct}%` : `Down ${udDownPct}%`}
                  </div>
                </div>
              </div>

              {/* Nexus-Style Live Up/Down Chart: Silky 1s Curved Gradient Line <-> Nexus Candles + Independent Intervals */}
              <UpDownPriceChart
                coin={upDownCoin}
                liveTickRef={liveTickRef}
                livePrice={spotLivePx}
                priceToBeat={priceToBeat}
                activeRound={activeRound}
                roundsForTf={coinTfRounds}
                availableTfs={availableTfs}
                marketTf={activeRound?.timeframe ?? udTimeframe}
                nowMs={nowMs}
                height={isDesktop ? 350 : 300}
                onSelectMarketTf={setUdTimeframe}
                onSelectRound={setUdSelectedEventId}
              />
            </>
          ) : (
            <>
              {/* Coin Hero + Terminal Stats Strip */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14, marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {COIN_LOGO[coin] && (
                    <img src={COIN_LOGO[coin]} alt={coin} style={{ width: 36, height: 36, borderRadius: '50%', background: '#141418', padding: 3 }} />
                  )}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span style={{ fontSize: 18, fontWeight: 700, color: '#fff', fontFamily: GEIST, lineHeight: '21px' }}>
                        {coin}-PERP
                      </span>
                      {meta.engine === 'GUM' && (
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: '#A1A1AA', background: '#18181F', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 999, padding: '2px 7px', letterSpacing: 0.3 }}>
                          GUM BETA
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: C.secondary }}>
                      Jupiter Perps · {meta.engine === 'GUM' ? 'Orderbook' : 'JLP'} · up to {meta.maxLev}×
                    </div>
                  </div>
                </div>

                {isDesktop && hlCtx && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 22, fontFamily: GEIST, fontVariantNumeric: 'tabular-nums' }}>
                    <div>
                      <div style={{ fontSize: 11, color: '#71717A' }}>Oracle</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#E4E4E7' }}>{fmtPx(hlCtx.oraclePx)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: '#71717A' }}>24h Volume</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#E4E4E7' }}>{fmtCompactUsd(hlCtx.dayVolUsd)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: '#71717A' }}>Open Interest</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#E4E4E7' }}>{fmtCompactUsd(hlCtx.openInterestUsd)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, color: '#71717A' }}>1h Funding</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: hlCtx.fundingPct >= 0 ? '#22C55E' : '#EF4444' }}>
                        {hlCtx.fundingPct >= 0 ? '+' : ''}{hlCtx.fundingPct.toFixed(4)}%
                      </div>
                    </div>
                  </div>
                )}

                <div style={{ textAlign: 'right', fontFamily: GEIST, fontVariantNumeric: 'tabular-nums', marginLeft: 'auto' }}>
                  <div style={{ fontSize: 22, fontWeight: 700, color: '#fff', lineHeight: '25px' }}>
                    {stats ? fmtPx(stats.price) : '—'}
                  </div>
                  {chg != null && (
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: chg >= 0 ? CANDLE_UP : CANDLE_DOWN, marginTop: 2 }}>
                      {chg >= 0 ? '+' : ''}{chg.toFixed(2)}% 24h
                    </div>
                  )}
                </div>
              </div>

              {/* Live Nexus Candlestick Chart (Black bg, White UP, Blue DOWN) */}
              <PerpCandleChart coin={coin} livePrice={stats?.price} height={isDesktop ? 350 : 310} />
            </>
          )}
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: `1px solid ${C.divider}`, paddingLeft: 16, paddingRight: 16, gap: 22, marginTop: 4 }}>
          {([
            { id: 'Feed' as const, label: `${usingFallbackPosts ? 'Perps' : coin} Feed (${ranked.length})` },
            ...(!isDesktop ? [{ id: 'Order Book' as const, label: 'Order Book' }] : []),
            { id: 'Predictions' as const, label: `Predictions (${predEvents.length})` },
            { id: 'Positions' as const, label: `Positions (${coinPositions.length})` },
          ]).map((t) => {
            const on = tab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  padding: '11px 0', fontSize: 14, fontWeight: on ? 600 : 500, fontFamily: 'inherit',
                  color: on ? '#fff' : C.secondary,
                  borderBottom: on ? '2px solid #fff' : '2px solid transparent',
                  marginBottom: -1,
                }}
              >
                {t.label}
              </button>
            )
          })}
        </div>

        {tab === 'Feed' ? (
          ranked.length === 0 ? (
            <div style={{ padding: '44px 16px', textAlign: 'center', color: C.secondary, fontSize: 14 }}>
              No {coin}-PERP takes posted yet.
            </div>
          ) : (
            <>
              {usingFallbackPosts && (
                <div style={{ padding: '10px 16px 2px', fontSize: 12, color: C.secondary }}>
                  No {coin}-PERP takes yet · showing live Jupiter Perps feed
                </div>
              )}
              {ranked.map((post) => <PostCard key={post.no} post={post} />)}
            </>
          )
        ) : tab === 'Order Book' ? (
          <div style={{ padding: '12px 16px' }}>
            {isUpDown ? (
              <UpDownOrderBook
                round={activeRound}
                side={udSide}
                onSelectSide={setUdSide}
                levels={10}
                embedded
              />
            ) : (
              <PerpOrderBook
                coin={coin}
                levels={10}
                embedded
                onSelectPrice={(_, side) => openTrade({ coin, side, leverage: 5 })}
              />
            )}
          </div>
        ) : tab === 'Predictions' ? (
          <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {predEvents.length === 0 ? (
              <div style={{ padding: '32px 0', textAlign: 'center', color: C.secondary, fontSize: 14 }}>
                Loading live {coin} prediction markets…
              </div>
            ) : (
              predEvents.map((ev) => {
                const openMkts = ev.markets.filter((m) => m.status === 'open').sort((a, b) => yesProbability(b) - yesProbability(a))
                const lead = openMkts[0]
                if (!lead) return null
                const pct = Math.round(yesProbability(lead) * 100)
                return (
                  <div
                    key={ev.eventId}
                    onClick={() => navigate(`/market/${lead.marketId}`)}
                    className="pressable"
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      padding: '11px 12px', borderRadius: 12,
                      background: '#0D0D10', border: `1px solid ${C.divider}`,
                      cursor: 'pointer',
                    }}
                  >
                    {(ev.imageUrl || lead.imageUrl) && (
                      <img
                        src={ev.imageUrl || lead.imageUrl || ''}
                        alt=""
                        style={{ width: 38, height: 38, borderRadius: 9, objectFit: 'cover', flexShrink: 0, background: '#16161B' }}
                      />
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#fff', lineHeight: '18px' }} className="line-clamp-2">
                        {ev.title || lead.title}
                      </div>
                      {openMkts.length > 1 && (
                        <div style={{ fontSize: 12, color: C.secondary, marginTop: 2 }}>
                          Lead: {lead.title} · {openMkts.length} outcomes
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        openPredict({ marketId: lead.marketId, isYes: true })
                      }}
                      style={{
                        flexShrink: 0, minWidth: 58, height: 32, padding: '0 12px', borderRadius: 999,
                        background: 'transparent', border: '1.5px solid #00C805',
                        color: '#00C805', fontSize: 13, fontWeight: 700, fontFamily: GEIST,
                        cursor: 'pointer',
                      }}
                    >
                      {pct}%
                    </button>
                  </div>
                )
              })
            )}
          </div>
        ) : (
          <div style={{ padding: 16 }}>
            {coinPositions.length === 0 ? (
              <div style={{ padding: '32px 0', textAlign: 'center', color: C.secondary, fontSize: 14 }}>
                No open {coin}-PERP positions.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {coinPositions.map((p) => {
                  const isLong = p.side === 'long'
                  const pnlColor = p.pnlUsd >= 0 ? '#00C805' : '#EB2E2B'
                  return (
                    <div
                      key={p.pubkey}
                      style={{
                        padding: '12px 14px', borderRadius: 12,
                        background: '#0D0D10', border: `1px solid ${C.divider}`,
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                      }}
                    >
                      <div style={{ fontFamily: GEIST }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>
                          <span style={{ color: isLong ? '#00C805' : '#EB2E2B' }}>{isLong ? 'Long' : 'Short'}</span>
                          {' '}{p.coin} · {p.leverage}×
                        </div>
                        <div style={{ fontSize: 12, color: C.secondary, marginTop: 3 }}>
                          Entry {fmtPx(p.entryPx)} {p.liqPx ? `· Liq ${fmtPx(p.liqPx)}` : ''}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', fontFamily: GEIST }}>
                        <div style={{ fontSize: 14.5, fontWeight: 700, color: pnlColor }}>{fmtPerpPnl(p.pnlUsd)}</div>
                        <div style={{ fontSize: 12, color: C.secondary }}>
                          ${Math.round(p.sizeUsd).toLocaleString()} size
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile/narrow-tablet Sticky Bottom CTAs (hidden >= 980px where side Trade Panel is docked) */}
      <div
        className="perp-mobile-cta"
        style={{
          position: 'sticky', bottom: 0, zIndex: 15,
          padding: '10px 16px calc(14px + var(--safe-bottom))',
          background: 'linear-gradient(to top, #000000 70%, rgba(0, 0, 0, 0))',
          display: 'flex', gap: 10,
        }}
      >
        {isUpDown ? (
          <>
            <button
              type="button"
              onClick={() => {
                if (activeRound?.upMarket) {
                  openPredict({ marketId: activeRound.upMarket.marketId, isYes: true })
                }
              }}
              className="pressable"
              style={{
                flex: 1, height: 48, borderRadius: 999, border: 'none', cursor: 'pointer',
                background: '#15994E', color: '#fff', fontSize: 15, fontWeight: 700, fontFamily: 'inherit',
                boxShadow: '0 4px 18px rgba(21, 153, 78, 0.35)',
              }}
            >
              Up {activeRound ? fmtCents(activeRound.upPrice) : ''}
            </button>
            <button
              type="button"
              onClick={() => {
                const target = activeRound?.downMarket ?? activeRound?.upMarket
                if (target) {
                  openPredict({ marketId: target.marketId, isYes: Boolean(activeRound?.downMarket) })
                }
              }}
              className="pressable"
              style={{
                flex: 1, height: 48, borderRadius: 999, border: 'none', cursor: 'pointer',
                background: '#C93B44', color: '#fff', fontSize: 15, fontWeight: 700, fontFamily: 'inherit',
                boxShadow: '0 4px 18px rgba(201, 59, 68, 0.35)',
              }}
            >
              Down {activeRound ? fmtCents(activeRound.downPrice) : ''}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => openTrade({ coin, side: 'long', leverage: 5 })}
              className="pressable"
              style={{
                flex: 1, height: 48, borderRadius: 999, border: 'none', cursor: 'pointer',
                background: '#15994E', color: '#fff', fontSize: 15, fontWeight: 700, fontFamily: 'inherit',
                boxShadow: '0 4px 18px rgba(21, 153, 78, 0.35)',
              }}
            >
              Long {coin}
            </button>
            <button
              type="button"
              onClick={() => openTrade({ coin, side: 'short', leverage: 5 })}
              className="pressable"
              style={{
                flex: 1, height: 48, borderRadius: 999, border: 'none', cursor: 'pointer',
                background: '#C93B44', color: '#fff', fontSize: 15, fontWeight: 700, fontFamily: 'inherit',
                boxShadow: '0 4px 18px rgba(201, 59, 68, 0.35)',
              }}
            >
              Short {coin}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
