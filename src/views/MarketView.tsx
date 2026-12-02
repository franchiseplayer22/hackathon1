import { useEffect, useState, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Share2, TrendingUp } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import PostCard from '@/components/PostCard'
import FeedControlBar from '@/components/FeedControlBar'
import ReplyComposer from '@/components/ReplyComposer'
import { useFeedStore } from '@/stores/useFeedStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import {
  fetchMarketDetail,
  fetchPriceHistoryPoints,
  type MarketDetail,
  type PricePoint,
  type ChartInterval,
} from '@/lib/polymarket'
import { rankAndFilterPosts } from '@/lib/ranking'

const INTERVALS: ChartInterval[] = ['1h', '6h', '1d', '1w', '1m', 'all']
const INTERVAL_LABEL: Record<ChartInterval, string> = { live:'LIVE', '1h':'1H', '6h':'6H', '1d':'1D', '1w':'1W', '1m':'1M', all:'MAX' }

function PriceChart({ points, color = '#00C805' }: { points: PricePoint[]; color?: string }) {
  if (points.length < 2) return null
  const W = 350, H = 80
  const prices = points.map((pt) => pt.p)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const range = max - min || 0.01
  const xs = points.map((_, i) => (i / (points.length - 1)) * W)
  const ys = prices.map((p) => H - ((p - min) / range) * H)
  const d = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ')
  const fill = `${d} L${W},${H} L0,${H} Z`
  const lastPct = Math.round(prices[prices.length - 1] * 100)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} style={{ display: 'block' }}>
      <defs>
        <linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.3} />
          <stop offset="100%" stopColor={color} stopOpacity={0.02} />
        </linearGradient>
      </defs>
      <path d={fill} fill="url(#cg)" />
      <path d={d} fill="none" stroke={color} strokeWidth={2} />
    </svg>
  )
}

type MarketTab = 'Feed' | 'Info'

export default function MarketView() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const [detail, setDetail] = useState<MarketDetail | null>(null)
  const [pricePoints, setPricePoints] = useState<PricePoint[]>([] as PricePoint[])
  const [interval, setInterval] = useState<ChartInterval>('1d')
  const [tab, setTab] = useState<MarketTab>('Feed')
  const [sort, setSort] = useState<'hot' | 'new'>('hot')
  const [holdersOnly, setHoldersOnly] = useState(false)
  const [replyTarget, setReplyTarget] = useState<Post | null>(null)
  const [loading, setLoading] = useState(true)

  const posts = useFeedStore((s) => s.posts)
  const fetchMarketPosts = useFeedStore((s) => s.fetchMarketPosts)
  const upvotes = useVoteStore((s) => s.upvotes)
  const downvotes = useVoteStore((s) => s.downvotes)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)

  useEffect(() => {
    if (!slug) return
    setLoading(true)
    fetchMarketDetail(slug)
      .then((d) => { setDetail(d); setLoading(false) })
      .catch(() => setLoading(false))
    fetchMarketPosts([slug])
  }, [slug])

  useEffect(() => {
    if (!slug || !detail) return
    const tokenId = detail.submarkets?.[0]?.yesTokenId ?? slug
    fetchPriceHistoryPoints(tokenId, interval).then((pts) => { if (pts) setPricePoints(pts) }).catch(() => {})
  }, [slug, interval, detail])

  const marketPosts = useMemo(() =>
    posts.filter((p) => p.market?.slug === slug && !p.replyTo),
    [posts, slug]
  )
  const ranked = rankAndFilterPosts(marketPosts, { upvotes, downvotes }, { sort, holdersOnly })

  useEffect(() => {
    const keys = ranked.map((p) => `post:${p.no}`)
    if (keys.length) loadVotes(keys, username)
  }, [ranked.length])

  const market = detail?.market
  const prob = market?.leadingProbability ?? 0.5
  const pct = Math.round(prob * 100)
  const isResolved = !!market?.resolvedOutcome
  const lineColor = isResolved ? C.secondary : prob >= 0.5 ? '#00C805' : '#EB2E2B'

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Header */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'rgba(6,6,7,0.95)', backdropFilter: 'blur(12px)', paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '10px 16px', gap: 12 }}>
          <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <ArrowLeft size={22} color='#fff' />
          </button>
          <span style={{ fontSize: 15, fontWeight: 600, color: '#fff', flex: 1 }} className="line-clamp-1">{market?.question ?? slug}</span>
          <button onClick={() => navigator.share?.({ url: window.location.href }).catch(() => {})} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6 }}>
            <Share2 size={18} color={C.secondary} />
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 60 }}>
          <div className="spin" style={{ width: 28, height: 28, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : (
        <>
          {/* Market header */}
          <div style={{ padding: '16px 16px 12px' }}>
            {market?.imageUrl && (
              <img src={market.imageUrl} alt="" style={{ width: 48, height: 48, borderRadius: 10, objectFit: 'cover', marginBottom: 10 }} />
            )}
            <div style={{ fontSize: 16, fontWeight: 600, color: '#fff', lineHeight: '21px', marginBottom: 8 }}>
              {market?.displayQuestion ?? market?.question}
            </div>
            {isResolved ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, backgroundColor: 'rgba(0,200,5,0.12)', borderRadius: 8, padding: '4px 10px', border: '1px solid rgba(0,200,5,0.3)' }}>
                <span style={{ fontSize: 13, color: '#00C805', fontWeight: 600 }}>Resolved: {market?.resolvedOutcome}</span>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 28, fontWeight: 800, color: lineColor }}>{pct}%</span>
                <span style={{ fontSize: 14, color: C.secondary }}>{market?.outcomes?.[0] ?? 'Yes'}</span>
              </div>
            )}
          </div>

          {/* Price chart */}
          {pricePoints.length > 1 && (
            <div style={{ padding: '0 0 8px' }}>
              <PriceChart points={pricePoints} color={lineColor} />
              <div style={{ display: 'flex', justifyContent: 'center', gap: 4, padding: '6px 16px 0' }}>
                {INTERVALS.map((iv) => (
                  <button
                    key={iv}
                    onClick={() => setInterval(iv)}
                    style={{
                      background: interval === iv ? 'rgba(255,255,255,0.12)' : 'transparent',
                      border: 'none', borderRadius: 6, padding: '4px 8px',
                      fontSize: 11.5, fontWeight: interval === iv ? 700 : 400,
                      color: interval === iv ? '#fff' : C.secondary, cursor: 'pointer',
                    }}
                  >
                    {INTERVAL_LABEL[iv]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Tabs */}
          <div style={{ display: 'flex', borderBottom: `1px solid ${C.divider}`, marginTop: 4 }}>
            {(['Feed', 'Info'] as MarketTab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                style={{
                  flex: 1, background: 'none', border: 'none', cursor: 'pointer',
                  padding: '10px 0', fontSize: 14, fontWeight: tab === t ? 600 : 400,
                  color: tab === t ? '#fff' : C.secondary,
                  borderBottom: tab === t ? '2px solid #fff' : '2px solid transparent',
                }}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === 'Feed' ? (
            <>
              <FeedControlBar sort={sort} holdersOnly={holdersOnly} onSortChange={setSort} onHoldersOnlyChange={setHoldersOnly} />
              {ranked.length === 0 ? (
                <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No posts on this market yet.</div>
              ) : (
                ranked.map((post) => (
                  <PostCard key={post.no} post={post} showMarket={false} />
                ))
              )}
            </>
          ) : (
            <div style={{ padding: 16 }}>
              {detail?.description && (
                <div style={{ fontSize: 14, color: C.secondary, lineHeight: '20px', marginBottom: 12 }}>{detail.description}</div>
              )}
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                {detail?.volume != null && (
                  <div>
                    <div style={{ fontSize: 11.5, color: C.secondary }}>Volume</div>
                    <div style={{ fontSize: 15, fontWeight: 600, color: '#fff' }}>
                      ${(detail.volume / 1000).toFixed(0)}k
                    </div>
                  </div>
                )}
                {detail?.endDate && (
                  <div>
                    <div style={{ fontSize: 11.5, color: C.secondary }}>Ends</div>
                    <div style={{ fontSize: 15, fontWeight: 600, color: '#fff' }}>
                      {new Date(detail.endDate).toLocaleDateString()}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {replyTarget && <ReplyComposer parent={replyTarget} onClose={() => setReplyTarget(null)} />}
    </div>
  )
}
