import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Share2, User, ExternalLink } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { Post, ForumThread } from '@/constants/models'
import BodyText from './BodyText'
import MarketEmbed, { outcomeColors } from './MarketEmbed'
import { fmtCents, predCallStats } from '@/lib/jupPredict'
import { fmtPortfolio } from '@/lib/portfolio'
import { usePortfolioStore, usePortfolioUsd } from '@/stores/usePortfolioStore'
import VoteArrow, { CommentIcon } from './VoteArrow'
import { TierUsername } from './TierBadge'
import LikersDrawer from './LikersDrawer'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { computeUserTier, type TraderTierId } from '@/lib/tiers'
import { resolveHandle } from '@/lib/handles'
import { isJupCoin } from '@/lib/jupPerps'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'


const CONSENSUS_TIER_PRIORITY: Array<{ id: TraderTierId; singular: string; plural: string }> = [
  { id: 'plat',      singular: 'Legend', plural: 'Legends' },
  { id: 'sovereign', singular: 'Caller', plural: 'Callers' },
  { id: 'oracle',    singular: 'Mover',  plural: 'Movers' },
  { id: 'sharp',     singular: 'NM',     plural: 'NMs' },
]

const UP_COLOR   = '#FF4500'
const DOWN_COLOR = '#7193FF'

const HL_LONG_COLOR  = '#00C805'
const HL_SHORT_COLOR = '#EB2E2B'
const GEIST = "'Geist', system-ui, sans-serif"

export const COIN_LOGO: Record<string, string> = {
  SOL:  'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png',
  ETH:  'https://assets.coingecko.com/coins/images/279/small/ethereum.png',
  BTC:  'https://assets.coingecko.com/coins/images/1/small/bitcoin.png',
  JUP:  'https://static.jup.ag/jup/icon.png',
  HYPE: 'https://assets.coingecko.com/coins/images/50882/small/hyperliquid.jpg',
  BNB:  'https://assets.coingecko.com/coins/images/825/small/bnb-icon2_2x.png',
  NEAR: 'https://assets.coingecko.com/coins/images/10365/small/near.jpg',
  ZEC:  'https://assets.coingecko.com/coins/images/486/small/circle-zcash-color.png',
  XRP:  'https://assets.coingecko.com/coins/images/44/small/xrp-symbol-white-128.png',
  DOGE: 'https://assets.coingecko.com/coins/images/5/small/dogecoin.png',
  USDC: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/logo.png',
  USDT: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB/logo.png',
}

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

export function fmtPerpPnl(pnl: number): string {
  const abs = Math.abs(pnl)
  const sign = pnl >= 0 ? '+' : '-'
  return abs >= 10 ? `${sign}$${Math.round(abs).toLocaleString('en-US')}` : `${sign}$${abs.toFixed(2)}`
}

/** Receipt text colors — brighter versions of the outcome pill colors. */
const RECEIPT_COLOR: Record<string, string> = {
  '#15994E': '#00C805',
  '#C93B44': '#EB2E2B',
  '#2978C4': '#4A9BF0',
  '#C47725': '#E58E2E',
}

function fmtCompactUsd(v: number): string {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`
  return `$${Math.round(v)}`
}

function fmtPositionUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd < 0) return '$0'
  return usd >= 10 ? `$${Math.round(usd).toLocaleString('en-US')}` : `$${usd.toFixed(2)}`
}

export function relativeTime(d: Date | string): string {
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

type MarketVariant = 'standard' | 'chrome' | 'rekt'

function JupPerpEmbed({ hl, cardVariant }: { hl: NonNullable<Post['jupPosition']>; cardVariant: MarketVariant }) {
  const navigate = useNavigate()
  const isLong = hl.side === 'long'
  const sideColor = isLong ? HL_LONG_COLOR : HL_SHORT_COLOR
  const absSz = Math.abs(hl.sz)
  const rightPx = resolveHlExitPx(hl)
  const margin = hl.leverage > 0 ? (absSz * hl.entryPx) / hl.leverage : 0
  const pnl = absSz > 0 ? (isLong ? 1 : -1) * (rightPx - hl.entryPx) * absSz : hl.pnl
  const pnlColor = pnl >= 0 ? '#00C805' : '#EB2E2B'
  const roe = margin > 0 ? (pnl / margin) * 100 : 0
  const liqPx = hl.liqPx ?? (hl.isOpen
    ? isLong
      ? hl.entryPx * (1 - 1 / hl.leverage)
      : hl.entryPx * (1 + 1 / hl.leverage)
    : null)

  const coinUpper = hl.coin.toUpperCase()
  const logoUrl = COIN_LOGO[coinUpper]

  const variantClass = cardVariant === 'chrome' ? 'chrome-card' : cardVariant === 'rekt' ? 'rekt-card' : 'standard-card'

  return (
    <div
      onClick={(e) => {
        if (isJupCoin(coinUpper)) {
          e.stopPropagation()
          navigate(`/perp/${coinUpper}`)
        }
      }}
      aria-label={isJupCoin(coinUpper) ? `View ${coinUpper}-PERP chart` : 'Open post'}
      className={`pressable ${variantClass}`}
      style={{ backgroundColor: cardVariant === 'standard' ? '#0D0D10' : undefined, borderRadius: 12, marginTop: 10, overflow: 'hidden', cursor: 'pointer' }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: 10 }}>
        <div style={{ width: 46, height: 46, borderRadius: 9, backgroundColor: '#1E1E24', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          {logoUrl
            ? <img src={logoUrl} alt={hl.coin} style={{ width: 32, height: 32, objectFit: 'contain' }} />
            : <span style={{ fontSize: 16, fontWeight: 700, color: '#EDEDF0', fontFamily: GEIST }}>{hl.coin[0]}</span>
          }
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 11, color: '#686870', fontWeight: 500 }}>
              perps · {hl.leverage}× · {hl.isOpen ? 'Unrealized' : 'Realized'}
            </span>
            {/* Verify link only for a real onchain position account (seeded sample posts have none). */}
            {hl.positionPubkey && (
              <a
                href={`https://solscan.io/account/${hl.positionPubkey}`}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 10.5, color: '#7C7C88', textDecoration: 'none' }}
                aria-label="Verify on Solscan"
              >
                Solscan <ExternalLink size={9.5} />
              </a>
            )}
          </div>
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
          <span style={{ fontSize: 13, fontFamily: GEIST, color: '#EDEDF0', flex: 1 }}>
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
          <span style={{ fontSize: 12, fontFamily: GEIST, color: '#686870', flex: 1 }}>
            Margin {fmtPositionUsd(margin)}
            {liqPx != null ? ` · Liq ${fmtPerpPx(liqPx)}` : ''}
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 500, color: pnlColor, fontFamily: GEIST, flexShrink: 0 }}>
            {pnl >= 0 ? '+' : '-'}{Math.abs(roe).toFixed(1)}% ROE
          </span>
        </div>
      </div>

    </div>
  )
}

interface Props {
  post: Post
  thread?: ForumThread
  showMarket?: boolean
  holdingLabel?: string
  onSelectBoard?: (slug: string) => void
}

export default function PostCard({ post, thread, showMarket = true, holdingLabel, onSelectBoard }: Props) {
  const call = post.predPosition ? predCallStats(post.predPosition, post.market) : null
  const pnl = post.jupPosition?.pnl ?? call?.pnl ?? null
  const settled = post.jupPosition ? !post.jupPosition.isOpen : call ? !call.open : false
  const isChrome = !!post.platinum || (pnl != null && pnl >= 10_000)
  const isRekt = !isChrome && pnl != null && pnl < 0 && settled
  const marketVariant: MarketVariant = isChrome ? 'chrome' : isRekt ? 'rekt' : 'standard'
  return (
    <PostCardInner
      post={post}
      thread={thread}
      showMarket={showMarket}
      holdingLabel={holdingLabel}
      onSelectBoard={onSelectBoard}
      marketVariant={marketVariant}
    />
  )
}

function PostCardInner({ post, thread, showMarket, holdingLabel, onSelectBoard, marketVariant }: Props & { marketVariant: MarketVariant }) {
  const navigate = useNavigate()
  const [likersOpen, setLikersOpen] = useState(false)
  const [voteGateMsg, setVoteGateMsg] = useState<string | null>(null)
  const username = useAuthStore((s) => s.username)
  const myAvatarUrl = useAuthStore((s) => s.profile.avatarUrl)
  const myPerpPositions = usePositionStore((s) => s.positions)
  const myClosedTrades = usePositionStore((s) => s.closedTrades)
  const myPredPositions = usePositionStore((s) => s.predPositions)
  const mySolNetPnl = usePositionStore((s) => s.totalPnlUsd)
  const myResolvedCount = usePositionStore((s) => s.resolvedCount)
  const posterKey = (post.posterId ?? '').trim().toLowerCase()
  const isMyPost = Boolean(username && username.trim().toLowerCase() === posterKey)
  const cachedAvatar = useFeedStore((s) => s.avatarByUser[posterKey])
  const allTierStats = useFeedStore((s) => s.userTierStats)
  const cachedTierStats = allTierStats[posterKey]
  const avatarUrl = isMyPost && myAvatarUrl ? myAvatarUrl : cachedAvatar

  const hasAnySolActivity =
    myPerpPositions.length > 0 || myClosedTrades.length > 0 || myPredPositions.length > 0
  const tierStats = isMyPost && hasAnySolActivity
    ? { netPnl: mySolNetPnl, resolvedCount: myResolvedCount }
    : cachedTierStats
  const userTier = computeUserTier(tierStats)

  const castVote = useVoteStore((s) => s.castVote)
  const totals = useVoteStore((s) => s.totals)
  const upvotesMap = useVoteStore((s) => s.upvotes)
  const downvotesMap = useVoteStore((s) => s.downvotes)
  const myVotes = useVoteStore((s) => s.myVotes)
  const upvotersByPost = useVoteStore((s) => s.upvotersByPost)
  const postKey = `post:${post.no}`
  const upCount = Math.max(upvotesMap[postKey] ?? 0, post.upvotes ?? 0)
  const downCount = Math.max(downvotesMap[postKey] ?? 0, post.downvotes ?? 0)
  const total = totals[postKey] != null ? totals[postKey] : upCount - downCount
  const myVote = myVotes[postKey] ?? 0
  const scoreColor = myVote === 1 ? UP_COLOR : myVote === -1 ? DOWN_COLOR : '#B8B8C2'
  const publicLikes = upvotersByPost[postKey] ?? []

  const consensusLabel = (() => {
    if (publicLikes.length === 0) return null
    const counts: Partial<Record<TraderTierId, number>> = {}
    for (const like of publicLikes) {
      const t = computeUserTier(allTierStats[like.voterId.toLowerCase()])
      counts[t.id] = (counts[t.id] ?? 0) + 1
    }
    for (const entry of CONSENSUS_TIER_PRIORITY) {
      const n = counts[entry.id] ?? 0
      if (n > 0) return `${n} ${n === 1 ? entry.singular : entry.plural} agree`
    }
    return null
  })()

  const boardSlug = (thread?.slug || post.threadSlug || '').trim().toLowerCase()
  const boardLabel = boardSlug && boardSlug !== 'everyone' ? `#${boardSlug}` : null
  const posterHandle = resolveHandle(post.posterId)
  const ensurePortfolio = usePortfolioStore((s) => s.ensure)
  useEffect(() => { if (!isMyPost) ensurePortfolio(post.posterId) }, [post.posterId, isMyPost])
  const portfolioUsd = usePortfolioUsd(post.posterId, isMyPost)

  const jup = post.jupPosition
  const openTrade = useTradeSheetStore((s) => s.open)
  const tradeCoin = jup ? jup.coin.toUpperCase() : null
  const pred = post.predPosition
  const market = post.market
  const call = pred ? predCallStats(pred, market) : null
  const callColor = pred && market ? RECEIPT_COLOR[outcomeColors(market)[pred.isYes ? 0 : 1]] : '#8E8E93'
  const endsLabel = call?.open && market?.endDate
    ? `Ends: ${new Date(market.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
    : null
  const holdingSuffix = holdingLabel ? ` · ${holdingLabel}` : ''
  const perpReceiptText = jup
    ? jup.isOpen
      ? 'Opened position'
      : `Closed @ ${fmtPerpPx(resolveHlExitPx(jup))}`
    : pred && call
      ? pred.isOpen
        ? `Bought ${call.sideLabel}${holdingSuffix} @ ${fmtCents(pred.avgPx)} · ${fmtCompactUsd(call.costUsd)}`
        : `Sold ${call.sideLabel}${holdingSuffix} @ ${fmtCents(pred.markPx)} · ${fmtCompactUsd(call.costUsd)}`
      : null

  return (
    <div
      onClick={() => navigate(`/post/${post.no}`)}
      className="pressable post-card"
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
          {/* Meta row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <button
              onClick={(e) => { e.stopPropagation(); navigate(`/profile/${encodeURIComponent(post.posterId)}`) }}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', flexShrink: 1 }}
            >
              <TierUsername text={posterHandle} tier={userTier} />
            </button>
            {portfolioUsd != null && (
              <span className="portfolio-pill" aria-label="Portfolio value">{fmtPortfolio(portfolioUsd)}</span>
            )}
            {boardLabel && (
              <button
                onClick={(e) => { e.stopPropagation(); onSelectBoard?.(boardSlug) }}
                style={{ background: 'none', border: 'none', padding: '2px 7px', borderRadius: 20, backgroundColor: '#1E1E28', cursor: 'pointer', flexShrink: 0 }}
              >
                <span style={{ fontSize: 11.5, fontWeight: 600, color: '#B0B0C0' }}>{boardLabel}</span>
              </button>
            )}
            <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.45)', marginLeft: pred ? 0 : 'auto', flexShrink: 0 }}>
              {relativeTime(post.createdAt)}
            </span>
          </div>

          {/* Position receipt */}
          {perpReceiptText && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
              <div style={{ width: 5, height: 5, borderRadius: '50%', backgroundColor: pred ? callColor : '#686870', flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: pred ? callColor : '#8E8E93', fontWeight: 600 }}>{perpReceiptText}</span>
            </div>
          )}
          </div>
          {endsLabel && (
            <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.5)', flexShrink: 0 }}>{endsLabel}</span>
          )}
          </div>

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

          {/* Jupiter Perp card */}
          {showMarket && jup && (
            <JupPerpEmbed hl={jup} cardVariant={marketVariant} />
          )}

          {/* Prediction market card */}
          {showMarket && !jup && market && (
            <MarketEmbed
              market={market}
              call={call ?? undefined}
              posterHandle={pred ? posterHandle : undefined}
              positionPubkey={pred?.positionPubkey}
              cardVariant={marketVariant}
            />
          )}

          {/* Compact holder + home-feed PnL strip when inside MarketView (showMarket={false}) */}
          {!showMarket && !jup && pred && call && (() => {
            const pnlColor = call.pnl >= 0 ? '#00C805' : '#EB2E2B'
            const variantClass = marketVariant === 'chrome' ? 'chrome-card' : marketVariant === 'rekt' ? 'rekt-card' : 'standard-card'
            return (
              <div
                onClick={(e) => e.stopPropagation()}
                className={variantClass}
                style={{
                  marginTop: 10, padding: '8px 11px', borderRadius: 10,
                  backgroundColor: marketVariant === 'standard' ? '#0D0D10' : undefined,
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
                  <span
                    style={{
                      flexShrink: 0, padding: '2px 7px', borderRadius: 999,
                      background: `${callColor}1F`, border: `1px solid ${callColor}55`,
                      fontSize: 11.5, fontWeight: 700, color: callColor, fontFamily: GEIST,
                    }}
                  >
                    {call.sideLabel}
                  </span>
                  <span style={{ fontSize: 12.5, color: '#EDEDF0', fontFamily: GEIST, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {holdingLabel
                      ? `${holdingLabel} · ${call.open ? fmtPositionUsd(call.valueUsd) : `${fmtCents(call.avgPx)} → ${fmtCents(call.exitPx)}`}`
                      : call.open
                        ? `Position ${fmtPositionUsd(call.valueUsd)}`
                        : `${fmtCents(call.avgPx)} → ${fmtCents(call.exitPx)}`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexShrink: 0 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 600, color: pnlColor, fontFamily: GEIST }}>{fmtPerpPnl(call.pnl)}</span>
                  <span style={{ fontSize: 12, fontWeight: 500, color: pnlColor, fontFamily: GEIST }}>
                    {call.pnlPct >= 0 ? '+' : '-'}{Math.round(Math.abs(call.pnlPct))}%
                  </span>
                </div>
              </div>
            )
          })()}

          {/* Action row — strictly aligned under the position box */}
          {(() => {
            const jupCoin = jup && tradeCoin && isJupCoin(tradeCoin) ? tradeCoin : null
            const hasSidePills = jupCoin !== null
            return (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 12, width: '100%', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: hasSidePills ? 12 : 20, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: hasSidePills ? 6 : 8 }}>
                    <VoteArrow
                      direction="up"
                      active={myVote === 1}
                      color={UP_COLOR}
                      size={hasSidePills ? 19 : 21}
                      onPress={async () => {
                        if (!username) { navigate('/login'); return }
                        const res = await castVote(postKey, username, 1, { coin: jup?.coin, marketId: pred?.marketId })
                        if (!res.ok && res.reason) { setVoteGateMsg(res.reason); window.setTimeout(() => setVoteGateMsg(null), 4000) }
                        else setVoteGateMsg(null)
                      }}
                    />
                    <span style={{ fontSize: 13.5, fontWeight: 600, color: scoreColor, minWidth: 12, textAlign: 'center', fontFamily: GEIST }}>
                      {total.toLocaleString()}
                    </span>
                    <div style={{ width: 1, height: 13, backgroundColor: 'rgba(255,255,255,0.14)' }} />
                    <VoteArrow
                      direction="down"
                      active={myVote === -1}
                      color={DOWN_COLOR}
                      size={hasSidePills ? 19 : 21}
                      onPress={async () => {
                        if (!username) { navigate('/login'); return }
                        const res = await castVote(postKey, username, -1, { coin: jup?.coin, marketId: pred?.marketId })
                        if (!res.ok && res.reason) { setVoteGateMsg(res.reason); window.setTimeout(() => setVoteGateMsg(null), 4000) }
                        else setVoteGateMsg(null)
                      }}
                    />
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); navigate(`/post/${post.no}`) }}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, padding: 0, flexShrink: 0 }}
                  >
                    <CommentIcon size={hasSidePills ? 18 : 20} color="#9A9AA4" />
                    <span style={{ fontSize: 13.5, fontWeight: 600, color: '#B8B8C2' }}>
                      {post.replyCount >= 1000 ? `${(post.replyCount / 1000).toFixed(1)}k` : post.replyCount}
                    </span>
                  </button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                  {jupCoin && jup && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {(['long', 'short'] as const).map((side) => (
                        <button
                          key={side}
                          className="side-pill"
                          aria-label={`${side === 'long' ? 'Long' : 'Short'} ${jupCoin} ${jup.leverage}×`}
                          onClick={(e) => {
                            e.stopPropagation()
                            openTrade({ coin: jupCoin, side, leverage: jup.leverage, from: posterHandle })
                          }}
                        >
                          {side === 'long' ? 'Long' : 'Short'}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    onClick={(e) => { e.stopPropagation(); navigator.share?.({ url: window.location.origin + `/post/${post.no}` }).catch(() => {}) }}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, flexShrink: 0 }}
                  >
                    <Share2 size={17} color="#9A9AA4" />
                  </button>
                </div>
              </div>
            )
          })()}

          {/* Tier consensus + public likers trigger */}
          {(upCount > 0 || downCount > 0 || publicLikes.length > 0) && (
            <button
              onClick={(e) => { e.stopPropagation(); setLikersOpen(true) }}
              style={{
                marginTop: 6, padding: 0, background: 'none', border: 'none',
                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap',
                fontSize: 11.5, color: '#787882', fontFamily: GEIST, textAlign: 'left',
              }}
            >
              <span>{upCount} up</span>
              <span>·</span>
              <span>{downCount} down</span>
              {consensusLabel && (
                <>
                  <span>·</span>
                  <span style={{ color: '#D4B66A', fontWeight: 500 }}>{consensusLabel}</span>
                </>
              )}
            </button>
          )}

          {/* Inline anti-sybil $20 vote gate */}
          {voteGateMsg && (
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                marginTop: 8, padding: '7px 10px', borderRadius: 8,
                backgroundColor: 'rgba(255,255,255,0.06)',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                fontSize: 12, color: '#D0D0D8',
              }}
            >
              <span>{voteGateMsg}</span>
              <button
                onClick={() => openTrade({ coin: tradeCoin && isJupCoin(tradeCoin) ? tradeCoin : 'SOL', side: 'long', leverage: 5 })}
                style={{
                  background: '#fff', color: '#000', border: 'none', borderRadius: 999,
                  padding: '3px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', flexShrink: 0,
                }}
              >
                Trade
              </button>
            </div>
          )}
        </div>
      </div>
      {likersOpen && (
        <LikersDrawer
          likes={publicLikes}
          downvoteCount={downCount}
          coin={jup?.coin}
          marketId={pred?.marketId}
          onClose={() => setLikersOpen(false)}
        />
      )}
    </div>
  )
}
