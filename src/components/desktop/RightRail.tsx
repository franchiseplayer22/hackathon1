import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { Post } from '@/constants/models'
import { useFeedStore } from '@/stores/useFeedStore'
import { COIN_LOGO, fmtPerpPnl, relativeTime } from '@/components/PostCard'
import { resolveHandle } from '@/lib/handles'
import { isPerpCoin, PERP_META } from '@/lib/jupPerps'
import { fetchEvents, fmtCents, predCallStats, searchEvents, yesProbability, type PredEvent } from '@/lib/jupPredict'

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
  const posts = useFeedStore((s) => s.posts)
  const loadFeed = useFeedStore((s) => s.load)

  const [windowMode, setWindowMode] = useState<'24h' | '7d'>('24h')
  const [predRows, setPredRows] = useState<PredRailRow[]>([])

  // Ensure posts are hydrated even when landing directly on /perp/* or /market/*
  useEffect(() => {
    if (posts.length === 0) loadFeed({ sort: 'hot', holdersOnly: false })
  }, [posts.length, loadFeed])

  const perpMatch = pathname.match(/^\/perp\/([A-Za-z0-9]+)/)
  const activePerpCoin = perpMatch && isPerpCoin(perpMatch[1].toUpperCase()) ? perpMatch[1].toUpperCase() : null

  // Live Jupiter Prediction markets card: coin-contextual on /perp/:coin, trending elsewhere
  useEffect(() => {
    const ctrl = new AbortController()
    const run = async () => {
      try {
        if (activePerpCoin && isPerpCoin(activePerpCoin)) {
          const query = PERP_META[activePerpCoin].name
          const found = await searchEvents(query, 8, ctrl.signal).catch(() => [] as PredEvent[])
          const rows = eventsToRows(found)
          if (rows.length >= 2) {
            if (!ctrl.signal.aborted) setPredRows(rows.slice(0, 5))
            return
          }
          const cryptoEvs = await fetchEvents({ category: 'crypto', filter: 'trending', end: 8 }, ctrl.signal).catch(() => [])
          if (!ctrl.signal.aborted) setPredRows(eventsToRows(cryptoEvs).slice(0, 5))
        } else {
          const trending = await fetchEvents({ filter: 'trending', end: 8 }, ctrl.signal).catch(() => [])
          if (!ctrl.signal.aborted) setPredRows(eventsToRows(trending).slice(0, 5))
        }
      } catch {
        // Non-fatal
      }
    }
    run()
    return () => ctrl.abort()
  }, [activePerpCoin])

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

  return (
    <aside className="desk-rail">
      {/* Contextual Prediction Markets quick-switch (especially killer on /perp/:coin!) */}
      {predRows.length > 0 && (
        <div className="rail-card">
          <div className="rail-title">
            <span>{activePerpCoin ? `${activePerpCoin} Predictions` : 'Live Predictions'}</span>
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
                <div style={{ fontSize: 13, fontWeight: 600, color: '#E7E9EA', lineHeight: '17px' }} className="line-clamp-2">
                  {row.title}
                </div>
              </div>
              <div
                style={{
                  flexShrink: 0, padding: '3px 9px', borderRadius: 999,
                  border: '1px solid rgba(0, 200, 5, 0.5)',
                  color: '#00C805', fontSize: 12, fontWeight: 700, fontFamily: GEIST,
                }}
              >
                {Math.round(row.prob * 100)}%
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Biggest Prints with 24h / 7d toggle */}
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

      <RailCard title="Fresh rekt" items={rekt} />

      <div className="rail-sub" style={{ padding: '0 16px', lineHeight: '17px', fontSize: 12.5 }}>
        Trades routed through Jupiter. Not financial advice.
      </div>
    </aside>
  )
}
