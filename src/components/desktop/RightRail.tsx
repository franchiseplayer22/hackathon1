import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import type { Post } from '@/constants/models'
import { useFeedStore } from '@/stores/useFeedStore'
import { useMarketViewStore } from '@/stores/useMarketViewStore'
import { COIN_LOGO, fmtPerpPnl, relativeTime } from '@/components/PostCard'
import { resolveHandle } from '@/lib/handles'
import { isPerpCoin } from '@/lib/jupPerps'
import { fetchEvents, fmtCents, predCallStats, yesProbability, type PredEvent } from '@/lib/jupPredict'
import { isUpDownCoin, type UpDownCoin } from '@/lib/jupUpDown'
import { selectActiveRound, useUpDownStore } from '@/stores/useUpDownStore'
import PerpOrderBook from '@/components/PerpOrderBook'
import PerpTradePanel from '@/components/PerpTradePanel'
import UpDownOrderBook from '@/components/UpDownOrderBook'
import UpDownTradePanel from '@/components/UpDownTradePanel'
import InlineMarketTradePanel from '@/components/InlineMarketTradePanel'

const GEIST = "'Geist', system-ui, sans-serif"

interface RailItem {
  post: Post
  pnl: number
  settled: boolean
  icon?: string
  /** e.g. "15× SOL long" or "Yes @ 22¢". */
  detail: string
}

interface PredRailRow {
  eventId: string
  marketId: string
  title: string
  imageUrl: string | null
  prob: number
  isMulti: boolean
}

function toItem(post: Post): RailItem | null {
  if (post.replyTo) return null
  const jup = post.jupPosition
  if (jup) {
    return {
      post, pnl: jup.pnl, settled: !jup.isOpen,
      icon: COIN_LOGO[jup.coin.toUpperCase()],
      detail: `${jup.leverage}× ${jup.coin} ${jup.side}`,
    }
  }
  if (post.predPosition && post.market) {
    const c = predCallStats(post.predPosition, post.market)
    return {
      post, pnl: c.pnl, settled: !c.open,
      icon: post.market.imageUrl,
      detail: `${c.sideLabel} @ ${fmtCents(c.avgPx)}`,
    }
  }
  return null
}

function eventsToRows(events: PredEvent[]): PredRailRow[] {
  const out: PredRailRow[] = []
  for (const ev of events) {
    const open = ev.markets.filter((m) => m.status === 'open').sort((a, b) => yesProbability(b) - yesProbability(a))
    if (open.length === 0) continue
    out.push({
      eventId: ev.eventId,
      marketId: open[0].marketId,
      title: open.length > 1 ? ev.title : (ev.title || open[0].title),
      imageUrl: ev.imageUrl || open[0].imageUrl,
      prob: yesProbability(open[0]),
      isMulti: open.length > 1,
    })
  }
  return out
}

function RailRow({ item }: { item: RailItem }) {
  const navigate = useNavigate()
  const { post, pnl } = item
  return (
    <div className="rail-row" onClick={() => navigate(`/post/${post.no}`)}>
      {item.icon
        ? <img src={item.icon} alt="" className="rail-icon" />
        : <div className="rail-icon" style={{ background: '#16181C' }} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
          <span className="rail-name">{resolveHandle(post.posterId)}</span>
          <span className="rail-sub" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.detail}</span>
        </div>
        <div className="rail-sub rail-body">{post.body}</div>
      </div>
      <div className="rail-right">
        <div style={{ fontWeight: 700, fontSize: 14, color: pnl >= 0 ? '#00C805' : '#F4212E', fontFamily: GEIST }}>{fmtPerpPnl(pnl)}</div>
        <div className="rail-sub">{relativeTime(post.createdAt)}</div>
      </div>
    </div>
  )
}

function RailCard({
  title,
  rightSlot,
  items,
}: {
  title: string
  rightSlot?: React.ReactNode
  items: RailItem[]
}) {
  const [expanded, setExpanded] = useState(false)
  if (items.length === 0) return null
  const shown = expanded ? items : items.slice(0, 3)
  return (
    <div className="rail-card">
      <div className="rail-title">
        <span>{title}</span>
        {rightSlot}
      </div>
      {shown.map((it) => <RailRow key={it.post.no} item={it} />)}
      {items.length > 3 && (
        <button className="rail-more" onClick={() => setExpanded((e) => !e)}>
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}

export default function RightRail() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [searchParams] = useSearchParams()
  const posts = useFeedStore((s) => s.posts)
  const loadFeed = useFeedStore((s) => s.load)

  const [windowMode, setWindowMode] = useState<'24h' | '7d'>('24h')
  const [predRows, setPredRows] = useState<PredRailRow[]>([])
  const [tradeSide, setTradeSide] = useState<'long' | 'short'>('long')
  const marketForPanel = useMarketViewStore((s) => s.market)

  const perpMatch = pathname.match(/^\/perp\/([A-Za-z0-9]+)/)
  const rawTerminalCoin = perpMatch ? perpMatch[1].toUpperCase() : null
  const isUpDownMode = Boolean(perpMatch) && searchParams.get('mode') === 'updown'
  const activePerpCoin = !isUpDownMode && rawTerminalCoin && isPerpCoin(rawTerminalCoin) ? rawTerminalCoin : null
  const activeUpDownCoin: UpDownCoin | null = isUpDownMode
    ? (rawTerminalCoin && isUpDownCoin(rawTerminalCoin) ? rawTerminalCoin : 'SOL')
    : null
  const isTerminalPage = Boolean(perpMatch)
  const isMarketPage = pathname.startsWith('/market/')

  const udRounds = useUpDownStore((s) => s.rounds)
  const udTimeframe = useUpDownStore((s) => s.timeframe)
  const udSelectedEventId = useUpDownStore((s) => s.selectedEventId)
  const udSide = useUpDownStore((s) => s.side)
  const setUdSide = useUpDownStore((s) => s.setSide)
  const refreshUdRounds = useUpDownStore((s) => s.refreshRounds)

  useEffect(() => {
    if (isUpDownMode) refreshUdRounds()
  }, [isUpDownMode, refreshUdRounds])

  const activeUpDownRound = useMemo(() => {
    if (!activeUpDownCoin) return null
    return selectActiveRound(udRounds, activeUpDownCoin, udTimeframe, udSelectedEventId).active
  }, [udRounds, activeUpDownCoin, udTimeframe, udSelectedEventId])

  // Ensure posts are hydrated when landing directly on /market/*
  useEffect(() => {
    if (!isTerminalPage && posts.length === 0) loadFeed({ sort: 'hot', holdersOnly: false })
  }, [isTerminalPage, posts.length, loadFeed])

  // Live Jupiter Prediction markets card — only on /market/* (keeps /feed clean with 2 cards max)
  useEffect(() => {
    if (!isMarketPage) {
      setPredRows([])
      return
    }
    const ctrl = new AbortController()
    fetchEvents({ filter: 'trending', end: 8 }, ctrl.signal)
      .then((trending) => {
        if (!ctrl.signal.aborted) setPredRows(eventsToRows(trending).slice(0, 4))
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [isMarketPage])

  const allItems = useMemo(() => posts.map(toItem).filter((x): x is RailItem => x != null), [posts])

  const prints = useMemo(() => {
    const now = Date.now()
    const cutoffMs = windowMode === '24h' ? 24 * 3600 * 1000 : 7 * 24 * 3600 * 1000
    const winners = allItems.filter((i) => i.pnl > 0)
    const windowed = winners.filter((i) => now - new Date(i.post.createdAt).getTime() <= cutoffMs)
    const list = windowed.length >= 2 ? windowed : winners
    return [...list].sort((a, b) => b.pnl - a.pnl).slice(0, 6)
  }, [allItems, windowMode])

  const rekt = useMemo(
    () => allItems.filter((i) => i.pnl < 0 && i.settled).sort((a, b) => a.pnl - b.pnl).slice(0, 6),
    [allItems],
  )

  // Up/Down Terminal Mode: locked Jupiter CLOB Order Book + Up/Down Trade Ticket
  if (activeUpDownCoin) {
    return (
      <aside className="desk-rail desk-rail-terminal">
        <UpDownOrderBook
          round={activeUpDownRound}
          side={udSide}
          onSelectSide={setUdSide}
          levels={18}
        />
        <UpDownTradePanel
          round={activeUpDownRound}
          side={udSide}
          onSideChange={setUdSide}
        />
      </aside>
    )
  }

  // Pro Perp Terminal: Axiom-style side-by-side Order Book + Trade Ticket (zero social clutter)
  if (activePerpCoin && isPerpCoin(activePerpCoin)) {
    return (
      <aside className="desk-rail desk-rail-terminal">
        <PerpOrderBook
          coin={activePerpCoin}
          levels={18}
          onSelectPrice={(_, side) => setTradeSide(side)}
        />
        <PerpTradePanel
          coin={activePerpCoin}
          side={tradeSide}
          onSideChange={setTradeSide}
        />
      </aside>
    )
  }

  return (
    <aside className="desk-rail">
      {/* On /market/*: Inline trade panel */}
      {isMarketPage && marketForPanel && marketForPanel.status === 'open' && (
        <InlineMarketTradePanel key={marketForPanel.marketId} market={marketForPanel} />
      )}

      {/* Biggest Prints with 24h / 7d toggle — shown first */}
      <RailCard
        title="Biggest prints"
        rightSlot={
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, background: '#16181C', borderRadius: 999, padding: 2 }}>
            {(['24h', '7d'] as const).map((w) => {
              const on = windowMode === w
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWindowMode(w)}
                  style={{
                    background: on ? 'rgba(255,255,255,0.14)' : 'none',
                    border: 'none', borderRadius: 999, padding: '2px 7px',
                    fontSize: 11, fontWeight: on ? 700 : 500, fontFamily: GEIST,
                    color: on ? '#fff' : '#71767B', cursor: 'pointer',
                  }}
                >
                  {w}
                </button>
              )
            })}
          </div>
        }
        items={prints}
      />

      {!isMarketPage && <RailCard title="Fresh rekt" items={rekt} />}

      {/* Live Predictions — below Biggest Prints */}
      {isMarketPage && predRows.length > 0 && (
        <div className="rail-card">
          <div className="rail-title">
            <span>Live Predictions</span>
            <button
              type="button"
              onClick={() => navigate('/search')}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: '#71767B' }}
            >
              All ↗
            </button>
          </div>
          {predRows.slice(0, 4).map((row) => (
            <div
              key={row.eventId}
              className="rail-row"
              onClick={() => navigate(`/market/${row.marketId}`)}
            >
              {row.imageUrl
                ? <img src={row.imageUrl} alt="" className="rail-icon" style={{ borderRadius: 8 }} />
                : <div className="rail-icon" style={{ background: '#16181C', borderRadius: 8 }} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: '#E7E9EA', lineHeight: '17px' }} className="line-clamp-2">
                  {row.title}
                </div>
              </div>
              <div
                style={{
                  flexShrink: 0, padding: '3px 9px', borderRadius: 999,
                  border: '1px solid rgba(0, 200, 5, 0.5)',
                  color: '#00C805', fontSize: 12, fontWeight: 600, fontFamily: GEIST,
                }}
              >
                {Math.round(row.prob * 100)}%
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rail-sub" style={{ padding: '0 16px', lineHeight: '17px', fontSize: 12.5 }}>
        Trades routed through Jupiter. Not financial advice.
      </div>
    </aside>
  )
}
