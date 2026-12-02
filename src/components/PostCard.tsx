import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageCircle, Share2, User } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { Post, ForumThread } from '@/constants/models'
import BodyText from './BodyText'
import MarketEmbed from './MarketEmbed'
import VoteArrow, { CommentIcon } from './VoteArrow'
import { TierUsername } from './TierBadge'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { useTradingStore } from '@/stores/useTradingStore'
import { computeUserTier } from '@/lib/tiers'
import { resolveHandle } from '@/lib/handles'

const UP_COLOR   = '#FF4500'
const DOWN_COLOR = '#7193FF'

const RECEIPT_YES    = '#00C805'
const RECEIPT_NO     = '#EB2E2B'
const RECEIPT_TEAM_A = '#58A8F8'
const RECEIPT_TEAM_B = '#F2A85C'

const HL_LONG_COLOR  = '#00C805'
const HL_SHORT_COLOR = '#EB2E2B'

export function isSettledLossPost(post: Post): boolean {
  if (post.platinum || (post.pnl != null && post.pnl >= 10_000)) return false
  if (!post.hasPosition && post.pnl == null && !post.calledSide) return false
  const resolved = (post.market?.resolvedOutcome ?? '').trim().toLowerCase()
  if (resolved) {
    const { sideLabel } = resolveOpenReceipt(post)
    if (sideLabel && sideLabel.trim().toLowerCase() !== resolved) return true
    if (post.pnl != null && post.pnl < 0) return true
    return false
  }
  return false
}

function resolveOpenReceipt(post: Post): { color: string; sideLabel: string } {
  const outcomes = post.market?.outcomes ?? []
  const rawOut0 = outcomes[0]?.trim() || 'Yes'
  const rawOut1 = outcomes[1]?.trim() || 'No'
  const isYesNo = rawOut0.toLowerCase() === 'yes' && rawOut1.toLowerCase() === 'no'
  const rawSide = (post.calledSide ?? '').trim()
  const lower = rawSide.toLowerCase()
  const isOutcome1 = lower === 'no' || (Boolean(outcomes[1]) && lower === rawOut1.toLowerCase())
  const color = isYesNo ? (isOutcome1 ? RECEIPT_NO : RECEIPT_YES) : (isOutcome1 ? RECEIPT_TEAM_B : RECEIPT_TEAM_A)
  let sideLabel = rawSide
  if (!isYesNo && (lower === 'yes' || lower === 'no')) sideLabel = isOutcome1 ? rawOut1 : rawOut0
  return { color, sideLabel }
}

function relativeTime(d: Date | string): string {
  const ms = Date.now() - new Date(d).getTime()
  const m = Math.floor(ms / 60000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

function fmtPnl(val: number): string {
  const sign = val >= 0 ? '+' : '-'
  const abs = Math.abs(val)
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`
  return `${sign}$${Math.round(abs)}`
}

interface Props {
  post: Post
  thread?: ForumThread
  showMarket?: boolean
  onSelectBoard?: (slug: string) => void
}

export default function PostCard({ post, thread, showMarket = true, onSelectBoard }: Props) {
  const isChrome = !!post.platinum || (post.pnl != null && post.pnl >= 10_000)
  const isRekt = !isChrome && isSettledLossPost(post)

  if (isChrome) return <ChromeCard post={post} thread={thread} showMarket={showMarket} onSelectBoard={onSelectBoard} />
  if (isRekt) return <RektCard post={post} thread={thread} showMarket={showMarket} onSelectBoard={onSelectBoard} />
  return <StandardCard post={post} thread={thread} showMarket={showMarket} onSelectBoard={onSelectBoard} />
}

function StandardCard({ post, thread, showMarket, onSelectBoard }: Props) {
  const navigate = useNavigate()
  const username = useAuthStore((s) => s.username)
  const myAvatarUrl = useAuthStore((s) => s.profile.avatarUrl)
  const livePositions = useTradingStore((s) => s.livePositions)
  const closedPositions = useTradingStore((s) => s.closedPositions)
  const posterKey = (post.posterId ?? '').trim().toLowerCase()
  const isMyPost = Boolean(username && username.trim().toLowerCase() === posterKey)
  const cachedAvatar = useFeedStore((s) => s.avatarByUser[posterKey])
  const cachedTierStats = useFeedStore((s) => s.userTierStats[posterKey])
  const avatarUrl = isMyPost && myAvatarUrl ? myAvatarUrl : cachedAvatar

  const tierStats = isMyPost && (livePositions.length > 0 || closedPositions.length > 0)
    ? { netPnl: livePositions.reduce((s, p) => s + (p.cashPnl || 0), 0) + closedPositions.reduce((s, p) => s + (p.realizedPnl ?? p.cashPnl ?? 0), 0), resolvedCount: closedPositions.length }
    : cachedTierStats
  const userTier = computeUserTier(tierStats)

  const castVote = useVoteStore((s) => s.castVote)
  const totals = useVoteStore((s) => s.totals)
  const myVotes = useVoteStore((s) => s.myVotes)
  const postKey = `post:${post.no}`
  const total = totals[postKey] ?? 0
  const myVote = myVotes[postKey] ?? 0

  const hasCallData = !!post.calledSide || post.calledAt != null
  const { color: sideColor, sideLabel } = hasCallData ? resolveOpenReceipt(post) : { color: C.secondary, sideLabel: '' }
  const boardLabel = (() => {
    const s = (thread?.slug || post.threadSlug || '').trim().toLowerCase()
    return s && s !== 'everyone' ? `#${s}` : null
  })()

  const posterHandle = resolveHandle(post.posterId)
  const isHlPost = !!post.hlPosition

  return (
    <div
      onClick={() => navigate(`/post/${post.no}`)}
      className="pressable"
      style={{
        backgroundColor: C.screen,
        borderBottom: `1px solid ${C.divider}`,
        padding: '12px 16px',
        cursor: 'pointer',
      }}
    >
      <div style={{ display: 'flex', gap: 10 }}>
        {/* Avatar */}
        <button
          onClick={(e) => { e.stopPropagation(); navigate(`/profile/${encodeURIComponent(post.posterId)}`) }}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', flexShrink: 0 }}
        >
          <div style={{ width: 36, height: 36, borderRadius: '50%', backgroundColor: '#1C1C1E', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {avatarUrl
              ? <img src={avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <User size={16} color="rgba(255,255,255,0.4)" />
            }
          </div>
        </button>

        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Header row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2, flexWrap: 'wrap' }}>
            <button onClick={(e) => { e.stopPropagation(); navigate(`/profile/${encodeURIComponent(post.posterId)}`) }} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}>
              <TierUsername text={posterHandle} tier={userTier} />
            </button>
            {boardLabel && onSelectBoard && (
              <button onClick={(e) => { e.stopPropagation(); onSelectBoard(post.threadSlug) }} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}>
                <span style={{ fontSize: 12, color: C.secondary }}>{boardLabel}</span>
              </button>
            )}
            <span style={{ fontSize: 12, color: C.secondary, marginLeft: 'auto' }}>{relativeTime(post.createdAt)}</span>
          </div>

          {/* Trade receipt */}
          {hasCallData && sideLabel && (
            <div style={{ marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, color: sideColor, fontWeight: 600 }}>{sideLabel}</span>
              {post.calledAt != null && (
                <span style={{ fontSize: 12, color: C.secondary }}>@ {Math.round(post.calledAt * 100)}¢</span>
              )}
              {post.pnl != null && (
                <span style={{ fontSize: 12.5, color: post.pnl >= 0 ? RECEIPT_YES : RECEIPT_NO, fontWeight: 600 }}>
                  {fmtPnl(post.pnl)}
                </span>
              )}
            </div>
          )}

          {/* HL position */}
          {isHlPost && post.hlPosition && (
            <div style={{ marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: post.hlPosition.side === 'long' ? HL_LONG_COLOR : HL_SHORT_COLOR }}>
                {post.hlPosition.side.toUpperCase()} {post.hlPosition.coin} {post.hlPosition.leverage}x
              </span>
              <span style={{ fontSize: 12, color: C.secondary }}>@ ${post.hlPosition.entryPx.toLocaleString()}</span>
              {post.hlPosition.pnl !== 0 && (
                <span style={{ fontSize: 12.5, color: post.hlPosition.pnl >= 0 ? HL_LONG_COLOR : HL_SHORT_COLOR, fontWeight: 600 }}>
                  {fmtPnl(post.hlPosition.pnl)}
                </span>
              )}
            </div>
          )}

          {/* Body */}
          <BodyText raw={post.body} />

          {/* Image */}
          {post.imageUrl && (
            <img
              src={post.imageUrl}
              alt=""
              onClick={(e) => e.stopPropagation()}
              style={{ marginTop: 8, borderRadius: 10, maxWidth: '100%', maxHeight: 300, objectFit: 'cover', display: 'block' }}
            />
          )}

          {/* Market embed */}
          {showMarket && post.market && (
            <MarketEmbed market={post.market} calledSide={post.calledSide} showTradeButtons={false} />
          )}

          {/* Footer */}
          <div style={{ display: 'flex', alignItems: 'center', marginTop: 10, gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <VoteArrow direction="up" active={myVote === 1} color={UP_COLOR} onPress={() => username && castVote(postKey, username, 1)} />
              <span style={{ fontSize: 12.5, color: C.secondary, minWidth: 20, textAlign: 'center' }}>{total === 0 ? 'Vote' : total}</span>
              <VoteArrow direction="down" active={myVote === -1} color={DOWN_COLOR} onPress={() => username && castVote(postKey, username, -1)} />
            </div>
            <button
              onClick={(e) => { e.stopPropagation(); navigate(`/post/${post.no}`) }}
              style={{ background: 'none', border: 'none', padding: '4px 8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
            >
              <CommentIcon size={16} color={C.secondary} />
              {post.replyCount > 0 && <span style={{ fontSize: 12.5, color: C.secondary }}>{post.replyCount}</span>}
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); navigator.share?.({ url: window.location.origin + `/post/${post.no}` }).catch(() => {}) }}
              style={{ background: 'none', border: 'none', padding: '4px 8px', cursor: 'pointer', marginLeft: 'auto' }}
            >
              <Share2 size={15} color={C.secondary} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function ChromeCard({ post, thread, showMarket, onSelectBoard }: Props) {
  const navigate = useNavigate()
  const posterHandle = resolveHandle(post.posterId)
  const cachedTierStats = useFeedStore((s) => s.userTierStats[(post.posterId ?? '').toLowerCase()])
  const userTier = computeUserTier(cachedTierStats)
  const castVote = useVoteStore((s) => s.castVote)
  const totals = useVoteStore((s) => s.totals)
  const myVotes = useVoteStore((s) => s.myVotes)
  const postKey = `post:${post.no}`
  const username = useAuthStore((s) => s.username)
  const { color: sideColor, sideLabel } = post.calledSide ? resolveOpenReceipt(post) : { color: C.secondary, sideLabel: '' }

  return (
    <div
      onClick={() => navigate(`/post/${post.no}`)}
      className="pressable"
      style={{
        margin: '8px 12px',
        borderRadius: 16,
        overflow: 'hidden',
        border: '1.5px solid #BFE8FF44',
        background: 'linear-gradient(135deg, #0D1A22 0%, #12101E 50%, #1A0C18 100%)',
        boxShadow: '0 0 20px rgba(140,230,255,0.15)',
        cursor: 'pointer',
      }}
    >
      <div style={{ padding: '12px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <div style={{
            background: 'linear-gradient(90deg, #DAF8FF, #A5E9FF, #C89EF9, #FFA5D1)',
            borderRadius: '50%',
            padding: 2,
          }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', backgroundColor: '#060607', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <User size={15} color="rgba(255,255,255,0.6)" />
            </div>
          </div>
          <TierUsername text={posterHandle} tier={userTier} />
          {sideLabel && (
            <span style={{ fontSize: 12.5, color: sideColor, fontWeight: 600 }}>{sideLabel}</span>
          )}
          {post.pnl != null && (
            <span style={{ fontSize: 13, color: RECEIPT_YES, fontWeight: 700, marginLeft: 'auto' }}>{fmtPnl(post.pnl)}</span>
          )}
          <span style={{ fontSize: 11.5, color: '#8E8E93' }}>{relativeTime(post.createdAt)}</span>
        </div>
        <BodyText raw={post.body} />
        {post.imageUrl && (
          <img src={post.imageUrl} alt="" style={{ marginTop: 8, borderRadius: 10, maxWidth: '100%', maxHeight: 260, objectFit: 'cover' }} />
        )}
        {showMarket && post.market && (
          <MarketEmbed market={post.market} calledSide={post.calledSide} showTradeButtons={false} />
        )}
        <div style={{ display: 'flex', alignItems: 'center', marginTop: 10, gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <VoteArrow direction="up" active={myVotes[postKey] === 1} color="#6FD6FF" onPress={() => username && castVote(postKey, username, 1)} />
            <span style={{ fontSize: 12.5, color: '#A5E9FF', minWidth: 20, textAlign: 'center' }}>{totals[postKey] ?? 0}</span>
            <VoteArrow direction="down" active={myVotes[postKey] === -1} color="#A9B4FF" onPress={() => username && castVote(postKey, username, -1)} />
          </div>
          <button onClick={(e) => { e.stopPropagation(); navigate(`/post/${post.no}`) }} style={{ background: 'none', border: 'none', padding: '4px 8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
            <CommentIcon size={16} color="#8CE6FF" />
            {post.replyCount > 0 && <span style={{ fontSize: 12.5, color: '#8CE6FF' }}>{post.replyCount}</span>}
          </button>
        </div>
      </div>
    </div>
  )
}

function RektCard({ post, thread, showMarket, onSelectBoard }: Props) {
  const navigate = useNavigate()
  const posterHandle = resolveHandle(post.posterId)
  const cachedTierStats = useFeedStore((s) => s.userTierStats[(post.posterId ?? '').toLowerCase()])
  const userTier = computeUserTier(cachedTierStats)
  const castVote = useVoteStore((s) => s.castVote)
  const totals = useVoteStore((s) => s.totals)
  const myVotes = useVoteStore((s) => s.myVotes)
  const postKey = `post:${post.no}`
  const username = useAuthStore((s) => s.username)
  const { color: sideColor, sideLabel } = post.calledSide ? resolveOpenReceipt(post) : { color: C.secondary, sideLabel: '' }

  return (
    <div
      onClick={() => navigate(`/post/${post.no}`)}
      className="pressable"
      style={{
        margin: '6px 12px',
        borderRadius: 14,
        overflow: 'hidden',
        border: '1px solid #A83A3B44',
        background: '#1A0808',
        cursor: 'pointer',
      }}
    >
      <div style={{ padding: '10px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 }}>
          <TierUsername text={posterHandle} tier={userTier} />
          {sideLabel && <span style={{ fontSize: 12.5, color: RECEIPT_NO, fontWeight: 600 }}>{sideLabel}</span>}
          {post.pnl != null && <span style={{ fontSize: 12.5, color: '#D65353', fontWeight: 600, marginLeft: 'auto' }}>{fmtPnl(post.pnl)}</span>}
          <span style={{ fontSize: 11.5, color: C.secondary }}>{relativeTime(post.createdAt)}</span>
        </div>
        <BodyText raw={post.body} />
        {showMarket && post.market && (
          <MarketEmbed market={post.market} calledSide={post.calledSide} showTradeButtons={false} />
        )}
        <div style={{ display: 'flex', alignItems: 'center', marginTop: 8, gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <VoteArrow direction="up" active={myVotes[postKey] === 1} color={UP_COLOR} onPress={() => username && castVote(postKey, username, 1)} />
            <span style={{ fontSize: 12.5, color: C.secondary, minWidth: 20, textAlign: 'center' }}>{totals[postKey] ?? 0}</span>
            <VoteArrow direction="down" active={myVotes[postKey] === -1} color={DOWN_COLOR} onPress={() => username && castVote(postKey, username, -1)} />
          </div>
          <button onClick={(e) => { e.stopPropagation(); navigate(`/post/${post.no}`) }} style={{ background: 'none', border: 'none', padding: '4px 8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
            <CommentIcon size={16} color={C.secondary} />
            {post.replyCount > 0 && <span style={{ fontSize: 12.5, color: C.secondary }}>{post.replyCount}</span>}
          </button>
        </div>
      </div>
    </div>
  )
}
