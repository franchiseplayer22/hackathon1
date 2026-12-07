import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, User } from 'lucide-react'
import { C } from '@/constants/tokens'
import PostCard from '@/components/PostCard'
import { TierUsername, TierIcon } from '@/components/TierBadge'
import { useFeedStore } from '@/stores/useFeedStore'
import { useFollowStore } from '@/stores/useFollowStore'
import { useAuthStore } from '@/stores/useAuthStore'
import PositionsPanel from '@/components/PositionsPanel'
import { fetchJupPositions, fetchJupClosedTrades, type JupPerpPosition, type JupClosedTrade } from '@/lib/jupPerps'
import { fetchPredPositions, type PredPosition } from '@/lib/jupPredict'
import { findUserByUsername } from '@/lib/auth'
import { computeUserTier, formatTierPnl } from '@/lib/tiers'
import type { ProfileMeta } from '@/lib/auth'

type ProfileTab = 'posts' | 'positions'

export default function PublicProfileView() {
  const { username: targetUser } = useParams<{ username: string }>()
  const navigate = useNavigate()
  const [tab, setTab] = useState<ProfileTab>('posts')

  const myUsername = useAuthStore((s) => s.username)
  const posts = useFeedStore((s) => s.posts)
  const userTierStats = useFeedStore((s) => s.userTierStats)
  const followingMap = useFollowStore((s) => s.followingMap)
  const loadProfileFollows = useFollowStore((s) => s.loadProfileFollows)
  const toggleFollow = useFollowStore((s) => s.toggleFollow)
  const [walletAddr, setWalletAddr] = useState<string | null>(null)
  const [pos, setPos] = useState<{ perps: JupPerpPosition[]; preds: PredPosition[]; closed: JupClosedTrade[]; loading: boolean }>(
    { perps: [], preds: [], closed: [], loading: false },
  )
  const [profile, setProfile] = useState<ProfileMeta | null>(null)
  const [loading, setLoading] = useState(true)

  const targetKey = (targetUser ?? '').toLowerCase()
  const pairKey = `${(myUsername ?? '').toLowerCase()}::${targetKey}`
  const isTracking = followingMap[pairKey] ?? false
  const tierStats = userTierStats[targetKey]
  const tier = computeUserTier(tierStats)

  useEffect(() => {
    if (!targetUser) return
    setLoading(true)
    findUserByUsername(targetUser)
      .then((data) => {
        // Only real Solana addresses (legacy rows may hold an EVM 0x address)
        setWalletAddr(data?.address && !data.address.startsWith('0x') ? data.address : null)
        if (data) setProfile({
          displayName: data.display_name ?? '',
          bio: data.bio ?? '',
          avatarUrl: data.avatar_url ?? '',
          bannerUrl: data.banner_url ?? '',
          socialLinks: (data.social_links as any) ?? [],
          showPnl: data.show_pnl ?? true,
          showPositions: data.show_positions ?? true,
        })
      })
      .catch(() => {})
      .finally(() => setLoading(false))
    loadProfileFollows(targetUser, myUsername)
  }, [targetUser, myUsername])

  const userPosts = posts
    .filter((p) => !p.replyTo && p.posterId?.toLowerCase() === targetKey)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())


  const positionsHidden = profile?.showPositions === false

  // Load this trader's on-chain Jupiter positions when the Positions tab opens
  useEffect(() => {
    if (tab !== 'positions' || !walletAddr || positionsHidden) return
    const ctrl = new AbortController()
    setPos((p) => ({ ...p, loading: true }))
    Promise.all([
      fetchJupPositions(walletAddr, ctrl.signal).catch(() => [] as JupPerpPosition[]),
      fetchPredPositions(walletAddr).catch(() => [] as PredPosition[]),
      fetchJupClosedTrades(walletAddr, ctrl.signal).catch(() => [] as JupClosedTrade[]),
    ]).then(([perps, preds, closed]) => {
      if (!ctrl.signal.aborted) setPos({ perps, preds, closed, loading: false })
    })
    return () => ctrl.abort()
  }, [tab, walletAddr, positionsHidden])

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: C.header, paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '10px 16px', gap: 12 }}>
          <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <ArrowLeft size={22} color="#fff" />
          </button>
          <span style={{ fontSize: 17, fontWeight: 600, color: '#fff' }}>@{targetUser}</span>
        </div>
      </div>

      {/* Banner */}
      {profile?.bannerUrl ? (
        <img src={profile.bannerUrl} alt="" style={{ width: '100%', height: 90, objectFit: 'cover' }} />
      ) : (
        <div style={{ width: '100%', height: 72, background: 'linear-gradient(135deg, #141414 0%, #1C1C1E 100%)' }} />
      )}

      <div style={{ padding: '0 16px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -24, marginBottom: 12 }}>
          <div style={{ width: 60, height: 60, borderRadius: '50%', border: `3px solid ${C.screen}`, backgroundColor: '#1C1C1E', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {profile?.avatarUrl
              ? <img src={profile.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <User size={24} color={C.secondary} />
            }
          </div>
          {myUsername && myUsername.toLowerCase() !== targetKey && (
            <button
              onClick={() => toggleFollow(myUsername, targetUser!)}
              style={{
                background: isTracking ? 'transparent' : '#fff',
                color: isTracking ? '#fff' : '#000',
                border: isTracking ? `1px solid ${C.divider}` : 'none',
                borderRadius: 20,
                padding: '7px 18px',
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isTracking ? 'Tracking' : 'Track'}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
          <TierUsername text={targetUser ?? ''} tier={tier} style={{ fontSize: 17, fontWeight: 700 }} />
          <TierIcon tier={tier} size={16} />
        </div>

        {profile?.displayName && (
          <div style={{ fontSize: 14, color: C.secondary, marginBottom: 3 }}>{profile.displayName}</div>
        )}
        {profile?.bio && (
          <div style={{ fontSize: 13.5, color: C.secondary, lineHeight: '18px', marginBottom: 10 }}>{profile.bio}</div>
        )}

        {/* Credibility stats only — zero follower counts */}
        <div style={{ display: 'flex', gap: 20, marginTop: 6, marginBottom: 4 }}>
          {tierStats && (
            <div>
              <span style={{ fontSize: 14, fontWeight: 700, color: tierStats.netPnl >= 0 ? '#00C805' : '#EB2E2B' }}>
                {formatTierPnl(tierStats.netPnl)}
              </span>
              <span style={{ fontSize: 13, color: C.secondary }}> PnL</span>
            </div>
          )}
          <div>
            <span style={{ fontSize: 14, fontWeight: 700, color: tier.color }}>{tier.label}</span>
            <span style={{ fontSize: 13, color: C.secondary }}> tier</span>
          </div>
          <div>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>{userPosts.length}</span>
            <span style={{ fontSize: 13, color: C.secondary }}> calls</span>
          </div>
        </div>
      </div>

      {/* Posts | Positions tabs */}
      <div style={{ display: 'flex', borderTop: `1px solid ${C.divider}`, borderBottom: `1px solid ${C.divider}` }}>
        {(['posts', 'positions'] as ProfileTab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              flex: 1, background: 'none', border: 'none', cursor: 'pointer',
              padding: '10px 0', fontSize: 14,
              fontWeight: tab === t ? 600 : 400,
              color: tab === t ? '#fff' : C.secondary,
              borderBottom: tab === t ? '2px solid #fff' : '2px solid transparent',
              textTransform: 'capitalize',
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'posts' ? (
        loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 32 }}>
            <div className="spin" style={{ width: 20, height: 20, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
          </div>
        ) : userPosts.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No posts yet.</div>
        ) : (
          userPosts.map((post) => <PostCard key={post.no} post={post} showMarket />)
        )
      ) : positionsHidden ? (
        <div style={{ padding: 32, textAlign: 'center', color: C.secondary, fontSize: 14 }}>This trader keeps positions private.</div>
      ) : !walletAddr && !loading ? (
        <div style={{ padding: 32, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No Solana wallet linked yet.</div>
      ) : (
        <PositionsPanel
          positions={pos.perps}
          predPositions={pos.preds}
          closedTrades={pos.closed}
          loading={pos.loading || loading}
          emptyActive="No open positions right now."
        />
      )}
    </div>
  )
}
