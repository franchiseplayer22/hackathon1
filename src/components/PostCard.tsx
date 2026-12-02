import { useNavigate } from 'react-router-dom'
import { Share2, User } from 'lucide-react'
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

function HlPerpEmbed({ hl }: { hl: NonNullable<Post['hlPosition']> }) {
  const navigate = useNavigate()
  const isLong = hl.side === 'long'
  const sideColor = isLong ? HL_LONG_COLOR : HL_SHORT_COLOR
  const absSz = Math.abs(hl.sz)
  const rightPx = resolveHlExitPx(hl)
  const margin = hl.leverage > 0 ? (absSz * hl.entryPx) / hl.leverage : 0
  const pnl = absSz > 0 ? (isLong ? 1 : -1) * (rightPx - hl.entryPx) * absSz : hl.pnl
  const pnlColor = pnl >= 0 ? '#00C805' : '#EB2E2B'
  const roe = margin > 0 ? (pnl / margin) * 100 : 0
  const roeStr = `${pnl >= 0 ? '+' : '-'}${Math.abs(roe).toFixed(1)}% ROE`

  return (
    <div
      onClick={(e) => { e.stopPropagation(); navigate(`/market/hl-${hl.coin}`) }}
      className="pressable"
      style={{ backgroundColor: '#0D0D10', borderRadius: 12, marginTop: 10, border: '1px solid rgba(255,255,255,0.07)', overflow: 'hidden', cursor: 'pointer' }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: 10 }}>
        <div style={{ width: 46, height: 46, borderRadius: 9, backgroundColor: '#1E1E24', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontSize: 16, fontWeight: 700, color: '#EDEDF0', fontFamily: GEIST }}>{hl.coin[0]}</span>
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 11, color: '#686870', fontWeight: 500 }}>
            perps · {hl.leverage}× · {hl.isOpen ? 'Unrealized' : 'Realized'}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: '#EDEDF0', letterSpacing: -0.1 }}>{hl.coin}-PERP</span>
            <span style={{ fontSize: 14, color: '#585860', fontWeight: 500 }}>·</span>
            <span style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: -0.1, color: sideColor }}>{isLong ? 'Long' : 'Short'}</span>
          </div>
        </div>
        <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="#636366" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </div>

      {/* Stats */}
      <div style={{ padding: '10px 10px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 13, fontFamily: GEIST, color: '#EDEDF0', flex: 1, fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ fontSize: 12, fontFamily: GEIST, color: '#686870' }}>Entry </span>
            {fmtPerpPx(hl.entryPx)}
            <span style={{ fontSize: 12, fontFamily: GEIST, color: '#686870' }}> → {hl.isOpen ? 'Live ' : 'Exit '}</span>
            {fmtPerpPx(rightPx)}
          </span>
          <span style={{ fontSize: 14, fontWeight: 500, color: pnlColor, fontFamily: GEIST, flexShrink: 0 }}>
            {fmtPerpPnl(pnl)}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 12, fontFamily: GEIST, color: '#686870', flex: 1, fontVariantNumeric: 'tabular-nums' }}>
            Margin {fmtPositionUsd(margin)}
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 500, color: pnlColor, fontFamily: GEIST, flexShrink: 0 }}>
            {roeStr}
          </span>
        </div>
      </div>

      {/* Pills */}
      <div style={{ display: 'flex', gap: 8, padding: '4px 10px 10px' }}>
        <button
          onClick={(e) => { e.stopPropagation(); navigate(`/market/hl-${hl.coin}?side=long`) }}
          style={{ flex: 1, paddingTop: 8, paddingBottom: 8, borderRadius: 999, border: `1.5px solid ${HL_LONG_BTN}`, background: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: HL_LONG_BTN, letterSpacing: -0.1 }}>Long {hl.coin}</span>
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); navigate(`/market/hl-${hl.coin}?side=short`) }}
          style={{ flex: 1, paddingTop: 8, paddingBottom: 8, borderRadius: 999, border: `1.5px solid ${HL_SHORT_BTN}`, background: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: HL_SHORT_BTN, letterSpacing: -0.1 }}>Short {hl.coin}</span>
        </button>
      </div>
    </div>
  )
}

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
  const secs = Math.max(1, Math.floor((Date.now() - new Date(d).getTime()) / 1000))
  if (secs < 60) return `${secs}s`
  const m = Math.floor(secs / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  const days = Math.floor(h / 24)
  if (days < 30) return `${days}d`
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function fmtShares(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}K` : `${Math.round(v)}`
}

const GEIST = "'Geist', system-ui, sans-serif"
const HL_LONG_COLOR   = '#00C805'
const HL_SHORT_COLOR  = '#EB2E2B'
const HL_LONG_BTN     = '#15994E'
const HL_SHORT_BTN    = '#C93B44'

function resolveHlExitPx(hl: { closedPx?: number; entryPx: number; sz: number; side: 'long' | 'short'; pnl: number }): number {
  if (hl.closedPx != null && hl.closedPx > 0) return hl.closedPx
  const absSz = Math.abs(hl.sz)
  if (absSz <= 0) return hl.entryPx
  const dir = hl.side === 'long' ? 1 : -1
  return Math.max(0, hl.entryPx + (dir * hl.pnl) / absSz)
}

function fmtPerpPx(px: number): string {
  if (px >= 10000) return `$${Math.round(px).toLocaleString('en-US')}`
  if (px >= 1000)  return `$${px.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  if (px >= 1)     return `$${px.toFixed(2)}`
  return `$${px.toFixed(4)}`
}

function fmtPerpPnl(pnl: number): string {
  const abs = Math.abs(pnl)
  const sign = pnl >= 0 ? '+' : '-'
  return abs >= 10 ? `${sign}$${Math.round(abs).toLocaleString('en-US')}` : `${sign}$${abs.toFixed(2)}`
}

function fmtPositionUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd < 0) return '$0'
  return usd >= 10 ? `$${Math.round(usd).toLocaleString('en-US')}` : `$${usd.toFixed(2)}`
}

type MarketVariant = 'standard' | 'chrome' | 'rekt'

interface Props {
  post: Post
  thread?: ForumThread
  showMarket?: boolean
  onSelectBoard?: (slug: string) => void
}

export default function PostCard({ post, thread, showMarket = true, onSelectBoard }: Props) {
  const isChrome = !!post.platinum || (post.pnl != null && post.pnl >= 10_000)
  const isRekt = !isChrome && isSettledLossPost(post)
  const marketVariant: MarketVariant = isChrome ? 'chrome' : isRekt ? 'rekt' : 'standard'
  return <PostCardInner post={post} thread={thread} showMarket={showMarket} onSelectBoard={onSelectBoard} marketVariant={marketVariant} />
}

function PostCardInner({ post, thread, showMarket, onSelectBoard, marketVariant }: Props & { marketVariant: MarketVariant }) {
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
  const scoreColor = myVote === 1 ? UP_COLOR : myVote === -1 ? DOWN_COLOR : '#B8B8C2'

  const hasCallData = !!post.calledSide || post.calledAt != null
  const { color: sideColor, sideLabel } = hasCallData ? resolveOpenReceipt(post) : { color: C.secondary, sideLabel: '' }

  const boardSlug = (thread?.slug || post.threadSlug || '').trim().toLowerCase()
  const boardLabel = boardSlug && boardSlug !== 'everyone' ? `#${boardSlug}` : null
  const posterHandle = resolveHandle(post.posterId)

  const receiptText = sideLabel
    ? `Bought ${sideLabel}${post.calledAt != null ? ` @ ${Math.round(post.calledAt * 100)}¢` : ''}${post.calledShares != null ? ` · $${fmtShares(post.calledShares)}` : ''}`
    : ''

  return (
    <div
      onClick={() => navigate(`/post/${post.no}`)}
      className="pressable"
      style={{ backgroundColor: '#09090B', padding: 14, cursor: 'pointer' }}
    >
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        {/* Avatar */}
        <button
          onClick={(e) => { e.stopPropagation(); navigate(`/profile/${encodeURIComponent(post.posterId)}`) }}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', flexShrink: 0 }}
        >
          <div style={{
            width: 36, height: 36, borderRadius: '50%',
            backgroundColor: '#1A1A22', border: '1px solid #2A2A36',
            display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
          }}>
            {avatarUrl
              ? <img src={avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <User size={14} color="rgba(255,255,255,0.45)" />
            }
          </div>
        </button>

        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Meta row: name | #board | age */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <button
              onClick={(e) => { e.stopPropagation(); navigate(`/profile/${encodeURIComponent(post.posterId)}`) }}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', flexShrink: 1 }}
            >
              <TierUsername text={posterHandle} tier={userTier} />
            </button>
            {boardLabel && (
              <button
                onClick={(e) => { e.stopPropagation(); onSelectBoard?.(boardSlug) }}
                style={{
                  background: 'none', border: 'none',
                  padding: '2px 7px', borderRadius: 20,
                  backgroundColor: '#1E1E28', cursor: 'pointer', flexShrink: 0,
                }}
              >
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#B0B0C0' }}>{boardLabel}</span>
              </button>
            )}
            <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.45)', marginLeft: 'auto', flexShrink: 0 }}>
              {relativeTime(post.createdAt)}
            </span>
          </div>

          {/* Receipt: polymarket call */}
          {hasCallData && sideLabel && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
              <div style={{ width: 5, height: 5, borderRadius: '50%', backgroundColor: sideColor, flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: sideColor, fontWeight: 600 }}>{receiptText}</span>
            </div>
          )}

          {/* Receipt: HL perp */}
          {post.hlPosition && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
              <div style={{ width: 5, height: 5, borderRadius: '50%', backgroundColor: '#686870', flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: '#8E8E93', fontWeight: 600 }}>
                {post.hlPosition.isOpen ? 'Opened position' : `Closed @ ${fmtPerpPx(resolveHlExitPx(post.hlPosition))}`}
              </span>
            </div>
          )}

          {/* Body */}
          {(post.body ?? '').trim().length > 0 && (
            <div style={{ marginTop: 8 }}>
              <BodyText raw={post.body} />
            </div>
          )}

          {/* Image */}
          {post.imageUrl && (
            <img
              src={post.imageUrl}
              alt=""
              onClick={(e) => e.stopPropagation()}
              style={{ marginTop: 8, borderRadius: 10, maxWidth: '100%', maxHeight: 300, objectFit: 'cover', display: 'block', border: '1px solid rgba(255,255,255,0.08)' }}
            />
          )}

          {/* Market embed */}
          {showMarket && post.market && (
            <MarketEmbed
              market={post.market}
              calledSide={post.calledSide}
              calledAt={post.calledAt}
              pnl={post.pnl}
              posterHandle={posterHandle}
              cardVariant={marketVariant}
              showTradeButtons={false}
            />
          )}

          {/* HL perp card */}
          {showMarket && post.hlPosition && (
            <HlPerpEmbed hl={post.hlPosition} />
          )}

          {/* Action row */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, paddingLeft: 2, paddingRight: 2 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
              {/* Vote group: up | count | pipe | down */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <VoteArrow direction="up" active={myVote === 1} color={UP_COLOR} size={21} onPress={() => username && castVote(postKey, username, 1)} />
                <span style={{ fontSize: 14, fontWeight: 600, color: scoreColor, minWidth: 14, textAlign: 'center' }}>
                  {total.toLocaleString()}
                </span>
                <div style={{ width: 1, height: 14, backgroundColor: 'rgba(255,255,255,0.14)' }} />
                <VoteArrow direction="down" active={myVote === -1} color={DOWN_COLOR} size={21} onPress={() => username && castVote(postKey, username, -1)} />
              </div>
              {/* Comment */}
              <button
                onClick={(e) => { e.stopPropagation(); navigate(`/post/${post.no}`) }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 7, padding: 0 }}
              >
                <CommentIcon size={20} color="#9A9AA4" />
                <span style={{ fontSize: 14, fontWeight: 600, color: '#B8B8C2' }}>
                  {post.replyCount >= 1000 ? `${(post.replyCount / 1000).toFixed(1)}k` : post.replyCount}
                </span>
              </button>
            </div>
            {/* Share */}
            <button
              onClick={(e) => { e.stopPropagation(); navigator.share?.({ url: window.location.origin + `/post/${post.no}` }).catch(() => {}) }}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}
            >
              <Share2 size={18} color="#9A9AA4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
