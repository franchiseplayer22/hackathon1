import { useNavigate } from 'react-router-dom'
import { User } from 'lucide-react'
import type { Post } from '@/constants/models'
import { useFeedStore } from '@/stores/useFeedStore'
import { COIN_LOGO, fmtPerpPnl, relativeTime } from '@/components/PostCard'
import { TierUsername } from '@/components/TierBadge'
import { computeUserTier } from '@/lib/tiers'
import { resolveHandle } from '@/lib/handles'

function RailRow({ post }: { post: Post }) {
  const navigate = useNavigate()
  const jup = post.jupPosition!
  const key = post.posterId.trim().toLowerCase()
  const avatar = useFeedStore((s) => s.avatarByUser[key])
  const tierStats = useFeedStore((s) => s.userTierStats[key])
  const pnl = jup.pnl
  const isChrome = !!post.platinum || pnl >= 10_000
  const isRekt = pnl < 0 && !jup.isOpen
  const logo = COIN_LOGO[jup.coin.toUpperCase()]

  return (
    <div className="rail-row" onClick={() => navigate(`/post/${post.no}`)}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ width: 20, height: 20, borderRadius: 10, background: '#1A1A22', border: '1px solid #2A2A36', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {avatar ? <img src={avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <User size={11} color="rgba(255,255,255,0.45)" />}
          </div>
          <TierUsername text={resolveHandle(post.posterId)} tier={computeUserTier(tierStats)} style={{ fontSize: 12.5 }} />
          <span style={{ fontSize: 12, color: '#6E6E78' }}>· {relativeTime(post.createdAt)}</span>
        </div>
        <div style={{
          marginTop: 6, fontSize: 13.5, lineHeight: '19px', color: '#C8C8D0',
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>
          {post.body}
        </div>
        <div style={{ marginTop: 8, fontSize: 12, color: '#8E8E93' }}>
          <span style={{ color: pnl >= 0 ? '#00C805' : '#EB2E2B', fontWeight: 600 }}>{fmtPerpPnl(pnl)}</span>
          {' · '}{jup.leverage}× {jup.coin} {jup.side}
          {' · '}{post.replyCount} replies
        </div>
      </div>
      <div
        className={isChrome ? 'chrome-card' : isRekt ? 'rekt-card' : 'standard-card'}
        style={{
          width: 72, height: 72, borderRadius: 12, flexShrink: 0, marginTop: 2,
          background: isChrome || isRekt ? undefined : '#141418',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        {logo
          ? <img src={logo} alt={jup.coin} style={{ width: 36, height: 36, objectFit: 'contain' }} />
          : <span style={{ fontSize: 20, fontWeight: 700 }}>{jup.coin[0]}</span>}
      </div>
    </div>
  )
}

function RailCard({ title, accent, posts }: { title: string; accent?: string; posts: Post[] }) {
  if (posts.length === 0) return null
  return (
    <div className="rail-card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px 12px' }}>
        <span style={{ fontSize: 12, letterSpacing: 1.1, textTransform: 'uppercase', color: '#8E8E93', fontWeight: 600 }}>{title}</span>
        {accent && <span style={{ fontSize: 12.5, color: '#6FD6FF', fontWeight: 600 }}>{accent}</span>}
      </div>
      {posts.map((p) => <RailRow key={p.no} post={p} />)}
    </div>
  )
}

export default function RightRail() {
  const posts = useFeedStore((s) => s.posts)
  const withPerp = posts.filter((p) => p.jupPosition && !p.replyTo)
  const prints = [...withPerp].filter((p) => p.jupPosition!.pnl > 0).sort((a, b) => b.jupPosition!.pnl - a.jupPosition!.pnl).slice(0, 4)
  const rekt = [...withPerp].filter((p) => p.jupPosition!.pnl < 0).sort((a, b) => a.jupPosition!.pnl - b.jupPosition!.pnl).slice(0, 3)

  return (
    <aside className="desk-rail">
      <RailCard title="Biggest prints" accent="24h" posts={prints} />
      <RailCard title="Fresh rekt" posts={rekt} />
      <div style={{ fontSize: 11.5, color: '#55555E', padding: '0 8px', lineHeight: '17px' }}>
        Perps routed through Jupiter. Not financial advice. Mostly degeneracy.
      </div>
    </aside>
  )
}
