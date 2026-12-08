import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, User } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { PublicLike } from '@/stores/useVoteStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import { computeUserTier } from '@/lib/tiers'
import { TierUsername, TierIcon } from './TierBadge'
import { resolveHandle } from '@/lib/handles'
import { MIN_POSITION_USD } from '@/lib/postGate'

interface Props {
  likes: PublicLike[]
  downvoteCount: number
  coin?: string
  marketId?: string
  onClose: () => void
}

export default function LikersDrawer({ likes, downvoteCount, coin, marketId, onClose }: Props) {
  const navigate = useNavigate()
  const isDesktop = useIsDesktop()
  const [holdersOnly, setHoldersOnly] = useState(false)
  const avatarByUser = useFeedStore((s) => s.avatarByUser)
  const userTierStats = useFeedStore((s) => s.userTierStats)

  const filtered = holdersOnly
    ? likes.filter((l) => {
        if (!l.hasOpenPosition) return false
        if (coin && l.coin) return l.coin.toUpperCase() === coin.toUpperCase()
        if (marketId && l.marketId) return l.marketId === marketId
        return true
      })
    : likes

  return (
    <div className={isDesktop ? 'modal-center-overlay' : 'modal-overlay'} onClick={onClose}>
      <div
        className="bottom-sheet"
        style={{
          width: '100%',
          maxWidth: isDesktop ? 460 : 430,
          maxHeight: '72dvh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: isDesktop ? 16 : undefined,
          border: isDesktop ? `1px solid ${C.divider}` : undefined,
          padding: isDesktop ? '16px 18px 18px' : '14px 16px calc(16px + var(--safe-bottom))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>
            Liked by · {likes.length}
          </span>
          <button
            onClick={() => setHoldersOnly((v) => !v)}
            style={{
              marginLeft: 'auto',
              background: holdersOnly ? 'rgba(0,200,5,0.16)' : 'rgba(255,255,255,0.06)',
              border: `1px solid ${holdersOnly ? 'rgba(0,200,5,0.45)' : 'rgba(255,255,255,0.12)'}`,
              borderRadius: 999,
              padding: '4px 10px',
              fontSize: 11.5,
              fontWeight: 600,
              color: holdersOnly ? '#00C805' : '#B8B8C2',
              cursor: 'pointer',
            }}
          >
            {coin ? `Holding ${coin}` : 'Holders only'}
          </button>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}>
            <X size={19} color={C.secondary} />
          </button>
        </div>

        <div style={{ overflowY: 'auto', flex: 1 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: C.secondary, fontSize: 13 }}>
              {holdersOnly ? `No likers currently holding ${coin ?? 'this position'}.` : 'No public likes yet.'}
            </div>
          ) : (
            filtered.map((like) => {
              const key = like.voterId.toLowerCase()
              const tier = computeUserTier(userTierStats[key])
              const avatar = avatarByUser[key]
              return (
                <button
                  key={`${like.postKey}-${key}`}
                  onClick={() => { onClose(); navigate(`/profile/${encodeURIComponent(like.voterId)}`) }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 2px',
                    background: 'none',
                    border: 'none',
                    borderBottom: `1px solid ${C.divider}`,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div style={{
                    width: 34, height: 34, borderRadius: '50%',
                    backgroundColor: '#1A1A22', border: '1px solid #2A2A36',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0,
                  }}>
                    {avatar
                      ? <img src={avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      : <User size={13} color="rgba(255,255,255,0.45)" />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <TierUsername text={resolveHandle(like.voterId)} tier={tier} style={{ fontSize: 13.5 }} />
                      <TierIcon tier={tier} size={12} />
                      <span style={{ fontSize: 11, color: tier.color, opacity: 0.85 }}>{tier.label}</span>
                    </div>
                    {like.positionLabel && (
                      <div style={{ fontSize: 12, color: '#8E8E93', marginTop: 2 }}>
                        liked · {like.positionLabel}
                      </div>
                    )}
                  </div>
                </button>
              )
            })
          )}
        </div>

        <div style={{ paddingTop: 10, fontSize: 11.5, color: '#686870', textAlign: 'center' }}>
          {downvoteCount > 0 ? `${downvoteCount} anonymous dislikes` : 'Dislikes stay anonymous'} · ${MIN_POSITION_USD}+ in your account required to vote
        </div>
      </div>
    </div>
  )
}
