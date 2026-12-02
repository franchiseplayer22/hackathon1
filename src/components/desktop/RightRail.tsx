import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Post } from '@/constants/models'
import { useFeedStore } from '@/stores/useFeedStore'
import { COIN_LOGO, fmtPerpPnl, relativeTime } from '@/components/PostCard'
import { resolveHandle } from '@/lib/handles'
import { fmtCents, predCallStats } from '@/lib/jupPredict'

interface RailItem {
  post: Post
  pnl: number
  settled: boolean
  icon?: string
  /** e.g. "15× SOL long" or "Yes @ 22¢". */
  detail: string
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
        <div style={{ fontWeight: 700, fontSize: 14, color: pnl >= 0 ? '#00C805' : '#F4212E', fontFamily: "'Geist', system-ui, sans-serif" }}>{fmtPerpPnl(pnl)}</div>
        <div className="rail-sub">{relativeTime(post.createdAt)}</div>
      </div>
    </div>
  )
}

function RailCard({ title, meta, items }: { title: string; meta?: string; items: RailItem[] }) {
  const [expanded, setExpanded] = useState(false)
  if (items.length === 0) return null
  const shown = expanded ? items : items.slice(0, 3)
  return (
    <div className="rail-card">
      <div className="rail-title">
        <span>{title}</span>
        {meta && <span className="rail-sub" style={{ fontWeight: 500 }}>{meta}</span>}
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
  const posts = useFeedStore((s) => s.posts)
  const items = posts.map(toItem).filter((x): x is RailItem => x != null)
  const prints = items.filter((i) => i.pnl > 0).sort((a, b) => b.pnl - a.pnl).slice(0, 6)
  const rekt = items.filter((i) => i.pnl < 0 && i.settled).sort((a, b) => a.pnl - b.pnl).slice(0, 6)

  return (
    <aside className="desk-rail">
      <RailCard title="Biggest prints" meta="24h" items={prints} />
      <RailCard title="Fresh rekt" items={rekt} />
      <div className="rail-sub" style={{ padding: '0 16px', lineHeight: '17px', fontSize: 12.5 }}>
        Trades routed through Jupiter. Not financial advice.
      </div>
    </aside>
  )
}
