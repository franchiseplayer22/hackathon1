import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, Share2 } from 'lucide-react'
import { C } from '@/constants/tokens'
import PostCard, { COIN_LOGO, fmtPerpPnl } from '@/components/PostCard'
import PerpCandleChart, { CANDLE_DOWN, CANDLE_UP } from '@/components/PerpCandleChart'
import { ALL_PERP_COINS, fetchMarketStats, isPerpCoin, PERP_META, type JupMarketStats, type PerpCoin } from '@/lib/jupPerps'
import { fetchEvents, searchEvents, yesProbability, type PredEvent } from '@/lib/jupPredict'
import { useFeedStore } from '@/stores/useFeedStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import { usePredictSheetStore } from '@/stores/usePredictSheetStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { rankAndFilterPosts } from '@/lib/ranking'

const GEIST = "'Geist', system-ui, sans-serif"
const COINS: PerpCoin[] = ALL_PERP_COINS

function fmtPx(px: number): string {
  if (!px) return '—'
  if (px >= 1000) return `$${px.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  if (px >= 1) return `$${px.toFixed(2)}`
  return `$${px.toFixed(4)}`
}

export default function PerpView() {
  const { coin: rawCoin = 'SOL' } = useParams<{ coin: string }>()
  const navigate = useNavigate()
  const upper = rawCoin.toUpperCase()
  const coin: PerpCoin = isPerpCoin(upper) ? upper : 'SOL'
  const meta = PERP_META[coin]

  const [stats, setStats] = useState<JupMarketStats | null>(null)
  const [tab, setTab] = useState<'Feed' | 'Predictions' | 'Positions'>('Feed')
  const [predEvents, setPredEvents] = useState<PredEvent[]>([])

  const posts = useFeedStore((s) => s.posts)
  const loadFeed = useFeedStore((s) => s.load)
  const upvotes = useVoteStore((s) => s.upvotes)
  const downvotes = useVoteStore((s) => s.downvotes)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)
  const openTrade = useTradeSheetStore((s) => s.open)
  const openPredict = usePredictSheetStore((s) => s.open)
  const positions = usePositionStore((s) => s.positions)

  const coinPositions = useMemo(
    () => positions.filter((p) => p.coin.toUpperCase() === coin),
    [positions, coin],
  )

  useEffect(() => {
    if (posts.length === 0) loadFeed({ sort: 'hot', holdersOnly: false })
  }, [])

  useEffect(() => {
    setStats(null)
    const ctrl = new AbortController()
    const load = () => fetchMarketStats(coin, ctrl.signal).then(setStats).catch(() => {})
    load()
    const id = window.setInterval(load, 8_000)
    return () => { ctrl.abort(); window.clearInterval(id) }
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
  const ranked = rankAndFilterPosts(coinPosts, { upvotes, downvotes }, { sort: 'hot', holdersOnly: false })

  useEffect(() => {
    const keys = ranked.map((p) => `post:${p.no}`)
    if (keys.length) loadVotes(keys, username)
  }, [ranked.length, username])

  const chg = stats?.change24hPct ?? null

  return (
    <div style={{ minHeight: '100%', backgroundColor: '#000000', display: 'flex', flexDirection: 'column' }}>
      {/* Top Bar with Coin Switcher */}
      <div
        style={{
          position: 'sticky', top: 0, zIndex: 20,
          backgroundColor: 'rgba(0, 0, 0, 0.92)',
          backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
          paddingTop: 'var(--safe-top)',
          borderBottom: `1px solid ${C.divider}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 16px' }}>
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="pressable"
            style={{
              width: 36, height: 36, borderRadius: 999,
              backgroundColor: '#141418', border: '1px solid rgba(255,255,255,0.1)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            }}
          >
            <ChevronLeft size={20} color="#fff" />
          </button>

          <div className="no-scrollbar" style={{ display: 'flex', alignItems: 'center', gap: 6, overflowX: 'auto', flex: 1, minWidth: 0 }}>
            {COINS.map((c) => {
              const on = c === coin
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => navigate(`/perp/${c}`, { replace: true })}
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
            onClick={() => navigator.share?.({ title: `${coin}-PERP on yuso`, url: window.location.href }).catch(() => navigator.clipboard?.writeText(window.location.href).catch(() => {}))}
            aria-label="Share"
            style={{
              width: 36, height: 36, borderRadius: 999,
              backgroundColor: '#141418', border: '1px solid rgba(255,255,255,0.1)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            }}
          >
            <Share2 size={16} color="#B8B8C2" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, paddingBottom: 92 }}>
        <div style={{ padding: '14px 16px 12px' }}>
          {/* Coin Hero */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {COIN_LOGO[coin] && (
                <img src={COIN_LOGO[coin]} alt={coin} style={{ width: 38, height: 38, borderRadius: '50%', background: '#141418', padding: 4 }} />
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

            <div style={{ textAlign: 'right', fontFamily: GEIST }}>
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
          <PerpCandleChart coin={coin} livePrice={stats?.price} height={340} />
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: `1px solid ${C.divider}`, paddingLeft: 16, paddingRight: 16, gap: 22, marginTop: 4 }}>
          {([
            { id: 'Feed' as const, label: `${coin} Feed (${ranked.length})` },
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
            ranked.map((post) => <PostCard key={post.no} post={post} />)
          )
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

      {/* Sticky Bottom Long / Short Pill CTAs */}
      <div
        style={{
          position: 'sticky', bottom: 0, zIndex: 15,
          padding: '10px 16px calc(14px + var(--safe-bottom))',
          background: 'linear-gradient(to top, #000000 70%, rgba(0, 0, 0, 0))',
          display: 'flex', gap: 10,
        }}
      >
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
      </div>
    </div>
  )
}
