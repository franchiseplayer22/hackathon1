import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { Settings, LogOut, User } from 'lucide-react'
import { C } from '@/constants/tokens'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { useTradingStore } from '@/stores/useTradingStore'
import { computeUserTier, formatTierPnl } from '@/lib/tiers'
import { TierUsername, TierIcon } from '@/components/TierBadge'
import PostCard from '@/components/PostCard'

export default function ProfileView() {
  const navigate = useNavigate()
  const { logout, authenticated } = usePrivy()
  const username = useAuthStore((s) => s.username)
  const profile = useAuthStore((s) => s.profile)
  const clear = useAuthStore((s) => s.clear)
  const posts = useFeedStore((s) => s.posts)
  const livePositions = useTradingStore((s) => s.livePositions)
  const closedPositions = useTradingStore((s) => s.closedPositions)

  const myPosts = posts.filter((p) => !p.replyTo && p.posterId?.toLowerCase() === username?.toLowerCase())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const netPnl = livePositions.reduce((s, p) => s + (p.cashPnl || 0), 0)
    + closedPositions.reduce((s, p) => s + (p.realizedPnl ?? p.cashPnl ?? 0), 0)
  const tierStats = { netPnl, resolvedCount: closedPositions.length }
  const tier = computeUserTier(tierStats)

  async function handleLogout() {
    await logout()
    clear()
    navigate('/login')
  }

  if (!authenticated) {
    return (
      <div style={{ minHeight: '100%', backgroundColor: C.screen, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
        <div style={{ width: 64, height: 64, borderRadius: '50%', backgroundColor: '#1C1C1E', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
          <User size={28} color={C.secondary} />
        </div>
        <div style={{ color: '#fff', fontSize: 18, fontWeight: 600 }}>Sign in to yuso</div>
        <div style={{ color: C.secondary, fontSize: 14, textAlign: 'center' }}>Track your predictions, flex your PnL, and join the conversation.</div>
        <button onClick={() => navigate('/login')} style={{ background: '#fff', border: 'none', borderRadius: 24, padding: '12px 32px', fontSize: 15, fontWeight: 600, cursor: 'pointer', marginTop: 8 }}>
          Sign in
        </button>
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Header */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: C.header, paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '12px 16px' }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: '#fff' }}>Profile</span>
          <div style={{ flex: 1 }} />
          <button onClick={handleLogout} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6, display: 'flex', alignItems: 'center', gap: 4 }}>
            <LogOut size={18} color={C.secondary} />
          </button>
        </div>
      </div>

      {/* Banner */}
      {profile.bannerUrl ? (
        <img src={profile.bannerUrl} alt="" style={{ width: '100%', height: 100, objectFit: 'cover' }} />
      ) : (
        <div style={{ width: '100%', height: 80, background: 'linear-gradient(135deg, #141414 0%, #1C1C1E 100%)' }} />
      )}

      {/* Profile info */}
      <div style={{ padding: '0 16px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -24, marginBottom: 12 }}>
          <div style={{ width: 68, height: 68, borderRadius: '50%', border: `3px solid ${C.screen}`, backgroundColor: '#1C1C1E', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {profile.avatarUrl
              ? <img src={profile.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <User size={28} color={C.secondary} />
            }
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <TierUsername text={username ?? 'anonymous'} tier={tier} style={{ fontSize: 18, fontWeight: 700 }} />
          <TierIcon tier={tier} size={18} />
        </div>

        {profile.displayName && (
          <div style={{ fontSize: 14, color: C.secondary, marginBottom: 4 }}>{profile.displayName}</div>
        )}
        {profile.bio && (
          <div style={{ fontSize: 13.5, color: C.secondary, marginBottom: 10, lineHeight: '18px' }}>{profile.bio}</div>
        )}

        {/* Tier stats */}
        <div style={{ display: 'flex', gap: 16, marginBottom: 16 }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: netPnl >= 0 ? '#00C805' : '#EB2E2B' }}>{formatTierPnl(netPnl)}</div>
            <div style={{ fontSize: 11.5, color: C.secondary }}>Net PnL</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>{closedPositions.length}</div>
            <div style={{ fontSize: 11.5, color: C.secondary }}>Resolved</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: tier.color }}>{tier.label}</div>
            <div style={{ fontSize: 11.5, color: C.secondary }}>Tier</div>
          </div>
        </div>
      </div>

      {/* My posts */}
      <div style={{ borderTop: `1px solid ${C.divider}` }}>
        <div style={{ padding: '10px 16px', borderBottom: `1px solid ${C.divider}` }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: '#fff' }}>Posts</span>
        </div>
        {myPosts.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No posts yet.</div>
        ) : (
          myPosts.map((post) => <PostCard key={post.no} post={post} showMarket />)
        )}
      </div>
    </div>
  )
}
