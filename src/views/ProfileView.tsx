import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { LogOut, User, QrCode } from 'lucide-react'
import { C } from '@/constants/tokens'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { useDepositModalStore } from '@/stores/useDepositModalStore'
import { computeUserTier, formatTierPnl } from '@/lib/tiers'
import { TierUsername, TierIcon } from '@/components/TierBadge'
import PostCard from '@/components/PostCard'
import WalletView from '@/views/WalletView'

type ProfileTab = 'posts' | 'wallet'
const TABS: ProfileTab[] = ['posts', 'wallet']
// Old ?tab=positions links land on Wallet, where positions now live under Assets.
const isTab = (t: string | null): t is ProfileTab => t === 'posts' || t === 'wallet'
const toTab = (t: string | null): ProfileTab | null => (t === 'positions' ? 'wallet' : isTab(t) ? t : null)

export default function ProfileView() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { logout, authenticated } = usePrivy()
  const initialTab = params.get('tab')
  const [tab, setTabState] = useState<ProfileTab>(toTab(initialTab) ?? 'posts')

  useEffect(() => {
    const t = params.get('tab')
    const next = toTab(t)
    if (next) setTabState(next)
  }, [params])

  function setTab(next: ProfileTab) {
    setTabState(next)
    setParams(next === 'posts' ? {} : { tab: next }, { replace: true })
  }

  const username = useAuthStore((s) => s.username)
  const profile = useAuthStore((s) => s.profile)
  const clear = useAuthStore((s) => s.clear)
  const posts = useFeedStore((s) => s.posts)
  const positions = usePositionStore((s) => s.positions)
  const predPositions = usePositionStore((s) => s.predPositions)
  const walletUsd = usePositionStore((s) => s.walletUsd)
  const netPnl = usePositionStore((s) => s.totalPnlUsd)
  const resolvedCount = usePositionStore((s) => s.resolvedCount)
  const openDeposit = useDepositModalStore((s) => s.open)

  const myPosts = posts
    .filter((p) => !p.replyTo && p.posterId?.toLowerCase() === username?.toLowerCase())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const tierStats = { netPnl, resolvedCount }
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
        <div style={{ color: C.secondary, fontSize: 14, textAlign: 'center' }}>
          No followers, no clout. Earn your tier on Solana mainnet.
        </div>
        <button onClick={() => navigate('/login')} style={{ background: '#fff', color: '#000', border: 'none', borderRadius: 24, padding: '12px 32px', fontSize: 15, fontWeight: 600, cursor: 'pointer', marginTop: 8 }}>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => openDeposit('SOL')}
              className="pressable"
              style={{
                background: '#FFFFFF', border: 'none', borderRadius: 999,
                padding: '6px 12px', color: '#000000', fontSize: 12.5, fontWeight: 700,
                fontFamily: "'Geist', system-ui, sans-serif", cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', gap: 5,
              }}
            >
              <QrCode size={13} strokeWidth={2.3} /> Deposit
            </button>
            {walletUsd != null && (
              <button
                onClick={() => setTab('wallet')}
                style={{
                  background: '#15151A', border: '1px solid #2A2A34', borderRadius: 999,
                  padding: '6px 12px', color: '#fff', fontSize: 13, fontWeight: 600,
                  fontFamily: "'Geist', system-ui, sans-serif", cursor: 'pointer',
                }}
              >
                ${walletUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </button>
            )}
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

        {/* On-chain credibility stats (zero follower counts) */}
        <div style={{ display: 'flex', gap: 20, marginTop: 8 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: netPnl >= 0 ? '#00C805' : '#EB2E2B' }}>{formatTierPnl(netPnl)}</div>
            <div style={{ fontSize: 11.5, color: C.secondary }}>On-Chain PnL</div>
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>
              {resolvedCount + positions.length + predPositions.filter((p) => p.contracts > 0 && !p.claimed && !p.claimable).length}
            </div>
            <div style={{ fontSize: 11.5, color: C.secondary }}>Trades</div>
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: tier.color }}>{tier.label}</div>
            <div style={{ fontSize: 11.5, color: C.secondary }}>Tier</div>
          </div>
        </div>
      </div>

      {/* Posts | Positions | Wallet tabs */}
      <div style={{ display: 'flex', borderTop: `1px solid ${C.divider}`, borderBottom: `1px solid ${C.divider}` }}>
        {TABS.map((t) => (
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

      {tab === 'wallet' ? (
        <WalletView embedded />
      ) : myPosts.length === 0 ? (
        <div style={{ padding: 32, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No calls posted yet.</div>
      ) : (
        myPosts.map((post) => <PostCard key={post.no} post={post} showMarket />)
      )}
    </div>
  )
}
