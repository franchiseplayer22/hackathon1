import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ChevronLeft, BookOpen, Share2, MoreHorizontal, ChevronUp } from 'lucide-react'
import { VersionedTransaction } from '@solana/web3.js'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import PostCard from '@/components/PostCard'
import FeedControlBar from '@/components/FeedControlBar'
import ReplyComposer from '@/components/ReplyComposer'
import MultiOutcomeChart, { OUTCOME_COLORS, type ChartSeries } from '@/components/MultiOutcomeChart'
import SportsMarketView from '@/components/SportsMarketView'
import { useFeedStore } from '@/stores/useFeedStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { usePredictSheetStore } from '@/stores/usePredictSheetStore'
import { useMarketViewStore } from '@/stores/useMarketViewStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { canPost, MIN_POSITION_USD } from '@/lib/postGate'
import {
  buildClaim, buildClosePosition, executePredTx, fetchEvent, fetchMarket, fetchMarketHistory,
  fmtCents, isJupMarketId, isSportsMatchupEvent, sendSignedToRpc, toMarketRef, yesProbability,
  type ChartRange, type PredEvent, type PredMarket, type PredPosition, type PricePoint,
} from '@/lib/jupPredict'
import { rankAndFilterPosts } from '@/lib/ranking'

const YES = '#15994E'
const NO = '#C93B44'
const GEIST = "'Geist', system-ui, sans-serif"

type MarketTab = 'Feed' | 'Positions' | 'Rules'

const CATEGORY_LABEL: Record<string, string> = {
  crypto: 'Crypto', sports: 'Sports', politics: 'Politics', esports: 'Esports',
  culture: 'Culture', economics: 'Economics', tech: 'Tech',
}

function fmtUsd(v: number): string {
  const abs = Math.abs(v)
  return `${v < 0 ? '-' : ''}$${abs >= 1000 ? Math.round(abs).toLocaleString('en-US') : abs.toFixed(2)}`
}

function fmtVol(v: number): string {
  if (v >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(1)}B`
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}K`
  return `$${Math.round(v)}`
}

function fmtCloseDate(closeTimeSec?: number | null, closeTimeIso?: string | null): string | null {
  const ms = closeTimeSec ? closeTimeSec * 1000 : closeTimeIso ? Date.parse(closeTimeIso) : NaN
  if (!Number.isFinite(ms)) return null
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function MarketView() {
  const { slug = '' } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const tabsRef = useRef<HTMLDivElement | null>(null)

  const [market, setMarket] = useState<PredMarket | null>(null)
  const [event, setEvent] = useState<PredEvent | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [chartRange, setChartRange] = useState<ChartRange>('1M')
  const [historyByMarket, setHistoryByMarket] = useState<Record<string, PricePoint[]>>({})
  const [chartLoading, setChartLoading] = useState(false)
  const [showAllOutcomes, setShowAllOutcomes] = useState(false)
  const [tab, setTab] = useState<MarketTab>('Feed')
  const [sort, setSort] = useState<'hot' | 'new'>('hot')
  const [holdersOnly, setHoldersOnly] = useState(false)
  const [replyTarget, setReplyTarget] = useState<Post | null>(null)
  const [commentText, setCommentText] = useState('')
  const [commentNotice, setCommentNotice] = useState<string | null>(null)
  const [posting, setPosting] = useState(false)

  const posts = useFeedStore((s) => s.posts)
  const fetchMarketPosts = useFeedStore((s) => s.fetchMarketPosts)
  const addPost = useFeedStore((s) => s.addPost)
  const upvotes = useVoteStore((s) => s.upvotes)
  const downvotes = useVoteStore((s) => s.downvotes)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)
  const openBet = usePredictSheetStore((s) => s.open)
  const predPositions = usePositionStore((s) => s.predPositions)
  const openNotionalUsd = usePositionStore((s) => s.openNotionalUsd)

  const isDesktop = useIsDesktop()
  const setMarketForPanel = useMarketViewStore((s) => s.setMarket)

  const isJup = isJupMarketId(slug)
  const loading = isJup && !market && !loadError

  // Load market + parent event (accepts either a marketId or an eventId)
  useEffect(() => {
    setMarket(null)
    setEvent(null)
    setLoadError(null)
    setShowAllOutcomes(false)
    setHistoryByMarket({})
    fetchMarketPosts([slug])
    if (!isJup) return
    const ctrl = new AbortController()
    const load = async () => {
      try {
        const m = await fetchMarket(slug, ctrl.signal)
        if (ctrl.signal.aborted) return
        setMarket(m)
        setLoadError(null)
        if (m.eventId) {
          fetchEvent(m.eventId).then((ev) => {
            if (!ctrl.signal.aborted) setEvent(ev)
          }).catch(() => {})
        }
      } catch (marketErr) {
        if (ctrl.signal.aborted) return
        // Fallback: slug might be an eventId (e.g. from WalletView)
        try {
          const ev = await fetchEvent(slug)
          if (ctrl.signal.aborted) return
          const open = ev.markets.filter((x) => x.status === 'open').sort((a, b) => yesProbability(b) - yesProbability(a))
          const lead = open[0] ?? ev.markets[0]
          if (lead) {
            setEvent(ev)
            setMarket(lead)
            setLoadError(null)
            return
          }
        } catch {
          // Ignore fallback error
        }
        setLoadError(marketErr instanceof Error ? marketErr.message : 'Market unavailable')
      }
    }
    load()
    const id = setInterval(load, 15_000)
    return () => { ctrl.abort(); clearInterval(id) }
  }, [slug])

  useEffect(() => {
    if (market) setMarketForPanel(market, event)
    return () => setMarketForPanel(null)
  }, [market?.marketId, event?.eventId])

  const siblings = useMemo(() => {
    if (!event || event.markets.length <= 1) return []
    return [...event.markets]
      .filter((m) => m.status === 'open')
      .sort((a, b) => yesProbability(b) - yesProbability(a))
  }, [event])

  const multi = siblings.length > 1
  const chartMarkets = useMemo(() => {
    if (multi) return siblings.slice(0, 3)
    return market ? [market] : []
  }, [multi, siblings, market])

  const chartMarketKey = chartMarkets.map((m) => m.marketId).join(',')

  // Fetch posts across ALL submarkets in this event so the Feed shows every outcome's holders
  const eventMarketIds = useMemo(() => {
    const ids = new Set<string>([slug])
    if (market?.marketId) ids.add(market.marketId)
    if (event) {
      ids.add(event.eventId)
      for (const m of event.markets) ids.add(m.marketId)
    }
    return [...ids]
  }, [slug, market?.marketId, event])

  const eventMarketIdsKey = eventMarketIds.join(',')
  useEffect(() => {
    if (eventMarketIds.length > 1) {
      fetchMarketPosts(eventMarketIds)
    }
  }, [eventMarketIdsKey])

  // Map marketId -> submarket title so holder rows show WHICH submarket each poster holds
  const submarketTitleById = useMemo(() => {
    const map: Record<string, string> = {}
    if (event && event.markets.length > 1) {
      for (const m of event.markets) map[m.marketId] = m.title
    }
    return map
  }, [event])

  // Fetch live historical probability series for the charted outcomes
  useEffect(() => {
    if (chartMarkets.length === 0) return
    const ctrl = new AbortController()
    setChartLoading(true)
    Promise.all(
      chartMarkets.map(async (m) => {
        const pts = await fetchMarketHistory(m, chartRange, ctrl.signal)
        return [m.marketId, pts] as const
      }),
    )
      .then((entries) => {
        if (ctrl.signal.aborted) return
        const next: Record<string, PricePoint[]> = {}
        for (const [id, pts] of entries) next[id] = pts
        setHistoryByMarket(next)
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setChartLoading(false)
      })
    return () => ctrl.abort()
  }, [chartMarketKey, chartRange])

  const chartSeries: ChartSeries[] = useMemo(() => {
    return chartMarkets.map((m, i) => ({
      id: m.marketId,
      label: m.title,
      color: multi ? OUTCOME_COLORS[i % OUTCOME_COLORS.length] : (yesProbability(m) >= 0.5 ? '#00C805' : '#EB2E2B'),
      currentProb: yesProbability(m),
      points: historyByMarket[m.marketId] ?? [],
    }))
  }, [chartMarkets, multi, historyByMarket])

  const eventMarketIdSet = useMemo(() => new Set(eventMarketIds), [eventMarketIdsKey])

  // Positions held by the viewer across ALL submarkets in this event
  const myPositions = useMemo(
    () => predPositions.filter((p) => (eventMarketIdSet.has(p.marketId) || (event && p.eventId === event.eventId)) && p.contracts > 0 && !p.claimed),
    [predPositions, eventMarketIdSet, event],
  )

  const marketPosts = useMemo(
    () => posts.filter((p) => !p.replyTo && (eventMarketIdSet.has(p.market?.slug ?? '') || eventMarketIdSet.has(p.predPosition?.marketId ?? ''))),
    [posts, eventMarketIdSet],
  )
  const ranked = rankAndFilterPosts(marketPosts, { upvotes, downvotes }, { sort, holdersOnly })

  useEffect(() => {
    const keys = ranked.map((p) => `post:${p.no}`)
    if (keys.length) loadVotes(keys, username)
  }, [ranked.length, username])

  const title = event?.title || market?.title || slug
  const heroImage = event?.imageUrl || market?.imageUrl || null
  const categoryLabel = event?.category ? (CATEGORY_LABEL[event.category.toLowerCase()] ?? event.category) : null
  const closeDateLabel = fmtCloseDate(market?.closeTime, event?.closeTime)
  const metaLine = [closeDateLabel, categoryLabel].filter(Boolean).join(' · ')
  const totalVol = (event?.volumeUsd ?? 0) > 0 ? event!.volumeUsd : (market?.volume ?? 0)
  const outcomes = market?.outcomes ?? ['Yes', 'No']
  const prob = market ? yesProbability(market) : 0.5
  const resolved = market?.result
  const open = market?.status === 'open'
  const leadMarket = multi ? siblings[0] : market

  const visibleOutcomes = showAllOutcomes ? siblings : siblings.slice(0, 3)
  const hiddenOutcomes = siblings.slice(3)
  const remainingPct = Math.min(
    99,
    Math.round(hiddenOutcomes.reduce((sum, m) => sum + yesProbability(m) * 100, 0)),
  )

  async function handleQuickPost() {
    const body = commentText.trim()
    if (!body || posting) return
    if (!username) {
      navigate('/login')
      return
    }
    if (!canPost(openNotionalUsd) && myPositions.length === 0) {
      setCommentNotice(`Hold a $${MIN_POSITION_USD}+ position to post on yuso.`)
      return
    }
    const targetMarket = leadMarket ?? market
    if (!targetMarket) return
    setPosting(true)
    setCommentNotice(null)
    try {
      const held = myPositions[0]
      const boardSlug = (event?.category || 'politics').toLowerCase()
      const ref = toMarketRef(targetMarket, event)
      const newPost: Post = {
        no: Date.now(),
        threadSlug: boardSlug,
        posterId: username,
        createdAt: new Date().toISOString(),
        body,
        replyCount: 0,
        repostCount: 0,
        upvotes: 1,
        hasPosition: true,
        market: ref,
        ...(held ? {
          predPosition: {
            kind: 'pred',
            marketId: held.marketId,
            isYes: held.isYes,
            avgPx: held.avgPx,
            contracts: held.contracts,
            markPx: held.markPx ?? held.avgPx,
            pnl: held.pnlUsd,
            isOpen: !held.claimed && !held.claimable,
            positionPubkey: held.pubkey,
          },
        } : {}),
      }
      await addPost(newPost)
      setCommentText('')
    } catch {
      setCommentNotice('Could not post right now.')
    } finally {
      setPosting(false)
    }
  }

  // Route head-to-head sports & esports matchups to the dedicated sports broadcast layout
  if (market && event && isSportsMatchupEvent(event)) {
    return <SportsMarketView key={event.eventId} event={event} primaryMarket={market} />
  }

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen, display: 'flex', flexDirection: 'column' }}>
      {/* Top Bar */}
      <div
        style={{
          position: 'sticky', top: 0, zIndex: 20,
          backgroundColor: 'rgba(6, 6, 7, 0.92)',
          backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
          paddingTop: 'var(--safe-top)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px' }}>
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="pressable"
            style={{
              width: 36, height: 36, borderRadius: 999,
              backgroundColor: '#16161B', border: '1px solid rgba(255,255,255,0.08)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            }}
          >
            <ChevronLeft size={20} color="#fff" />
          </button>

          <div
            style={{
              display: 'flex', alignItems: 'center', height: 36, padding: '0 4px', borderRadius: 999,
              backgroundColor: '#16161B', border: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <button
              type="button"
              aria-label="Market rules"
              onClick={() => {
                setTab('Rules')
                tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
              style={{ width: 34, height: 32, background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <BookOpen size={16} color={tab === 'Rules' ? '#fff' : '#B8B8C2'} />
            </button>
            <button
              type="button"
              aria-label="Share market"
              onClick={() => navigator.share?.({ title, url: window.location.href }).catch(() => navigator.clipboard?.writeText(window.location.href).catch(() => {}))}
              style={{ width: 34, height: 32, background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <Share2 size={16} color="#B8B8C2" />
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 64, flex: 1 }}>
          <div className="spin" style={{ width: 28, height: 28, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : (
        <div style={{ flex: 1, paddingBottom: 88 }}>
          {market ? (
            <div style={{ padding: '4px 16px 0' }}>
              {/* Hero: Date · Category + Title + Square Icon */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {metaLine && (
                    <div style={{ fontSize: 12.5, fontWeight: 500, color: C.secondary, marginBottom: 4 }}>
                      {metaLine}
                    </div>
                  )}
                  <h1
                    style={{
                      margin: 0, fontSize: 20, fontWeight: 700, color: '#fff',
                      lineHeight: '25px', letterSpacing: -0.3,
                    }}
                  >
                    {title}
                  </h1>
                </div>
                {heroImage && (
                  <img
                    src={heroImage}
                    alt=""
                    style={{
                      width: 48, height: 48, borderRadius: 12, objectFit: 'cover', flexShrink: 0,
                      border: '1px solid rgba(255,255,255,0.08)', background: '#16161B',
                    }}
                  />
                )}
              </div>

              {resolved && (
                <div style={{ display: 'inline-flex', marginTop: 10, backgroundColor: 'rgba(0,200,5,0.12)', borderRadius: 999, padding: '4px 11px', border: '1px solid rgba(0,200,5,0.3)' }}>
                  <span style={{ fontSize: 12.5, color: '#00C805', fontWeight: 600 }}>
                    Resolved: {resolved === 'yes' ? outcomes[0] : outcomes[1]}
                  </span>
                </div>
              )}

              {/* Interactive Multi-Outcome / Binary Chart + Volume & Timeframes */}
              <MultiOutcomeChart
                series={chartSeries}
                range={chartRange}
                onRangeChange={setChartRange}
                volumeLabel={totalVol > 0 ? `${fmtVol(totalVol)} Vol` : null}
                loading={chartLoading && Object.keys(historyByMarket).length === 0}
              />

              {/* Outcomes List (Multi-Market) OR Yes/No Pills (Binary) */}
              {multi ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 10, paddingBottom: 8 }}>
                  {visibleOutcomes.map((m, idx) => {
                    const p = yesProbability(m)
                    const pct = Math.round(p * 100)
                    const lineColor = idx < 3 ? OUTCOME_COLORS[idx] : '#52525B'
                    const barPct = Math.max(8, Math.min(100, pct))
                    return (
                      <div
                        key={m.marketId}
                        onClick={() => openBet({ marketId: m.marketId, isYes: true })}
                        className="pressable"
                        style={{
                          display: 'flex', alignItems: 'center', gap: 12,
                          padding: '8px 0', cursor: 'pointer',
                        }}
                      >
                        {m.imageUrl ? (
                          <img
                            src={m.imageUrl}
                            alt=""
                            style={{
                              width: 40, height: 40, borderRadius: 10, objectFit: 'cover', flexShrink: 0,
                              background: '#16161B', border: '1px solid rgba(255,255,255,0.08)',
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 40, height: 40, borderRadius: 10, flexShrink: 0,
                              background: '#16161B', border: '1px solid rgba(255,255,255,0.08)',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              fontSize: 14, fontWeight: 700, color: '#D1D1D6',
                            }}
                          >
                            {m.title.slice(0, 2).toUpperCase()}
                          </div>
                        )}

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 14.5, fontWeight: 600, color: '#fff', lineHeight: '19px',
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            }}
                          >
                            {m.title}
                          </div>
                          <div style={{ marginTop: 6, height: 3, width: '100%', maxWidth: 140, borderRadius: 999, background: 'rgba(255,255,255,0.07)', overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${barPct}%`, borderRadius: 999, background: lineColor }} />
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            openBet({ marketId: m.marketId, isYes: true })
                          }}
                          style={{
                            flexShrink: 0, minWidth: 62, height: 32, padding: '0 12px',
                            borderRadius: 999, background: 'transparent',
                            border: '1.5px solid rgba(255,255,255,0.45)',
                            color: '#fff', fontSize: 13.5, fontWeight: 700, fontFamily: GEIST,
                            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          }}
                        >
                          {pct}%
                        </button>
                      </div>
                    )
                  })}

                  {hiddenOutcomes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllOutcomes((v) => !v)}
                      className="pressable"
                      style={{
                        display: 'flex', alignItems: 'center', gap: 12, width: '100%',
                        padding: '8px 0', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                      }}
                    >
                      <div
                        style={{
                          width: 40, height: 40, borderRadius: 10, flexShrink: 0,
                          background: '#16161B', border: '1px solid rgba(255,255,255,0.08)',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}
                      >
                        {showAllOutcomes ? <ChevronUp size={18} color="#A1A1AA" /> : <MoreHorizontal size={18} color="#A1A1AA" />}
                      </div>
                      <span style={{ flex: 1, fontSize: 14, fontWeight: 500, color: '#D1D1D6' }}>
                        {showAllOutcomes ? 'Show less' : `${hiddenOutcomes.length} more`}
                      </span>
                      {!showAllOutcomes && remainingPct > 0 && (
                        <span style={{ fontSize: 14, fontWeight: 600, color: C.secondary, fontFamily: GEIST, paddingRight: 10 }}>
                          {remainingPct}%
                        </span>
                      )}
                    </button>
                  )}
                </div>
              ) : (
                !resolved && open && (
                  <div style={{ display: 'flex', gap: 8, paddingTop: 14, paddingBottom: 8 }}>
                    {([true, false] as const).map((yes) => (
                      <button
                        key={String(yes)}
                        type="button"
                        onClick={() => openBet({ marketId: market.marketId, isYes: yes })}
                        style={{
                          flex: 1, height: 42, borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                          background: yes ? YES : NO, color: '#fff', fontSize: 14.5, fontWeight: 700,
                        }}
                      >
                        {yes ? outcomes[0] : outcomes[1]} {fmtCents(yes ? market.buyYes : market.buyNo)}
                      </button>
                    ))}
                  </div>
                )
              )}
            </div>
          ) : (
            <div style={{ padding: 16, fontSize: 13.5, color: C.secondary }}>
              {loadError ?? 'This market isn’t on Jupiter Prediction. Older posts are shown below.'}
            </div>
          )}

          {/* Tabs: Feed · Positions (N) · Rules */}
          <div
            ref={tabsRef}
            style={{
              display: 'flex', borderBottom: `1px solid ${C.divider}`,
              marginTop: 8, paddingLeft: 16, paddingRight: 16, gap: 24,
            }}
          >
            {([
              { id: 'Feed' as MarketTab, label: 'Feed' },
              { id: 'Positions' as MarketTab, label: `Positions (${myPositions.length})` },
              { id: 'Rules' as MarketTab, label: 'Rules' },
            ]).map((t) => {
              const on = tab === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer',
                    padding: '11px 0', fontSize: 14, fontWeight: on ? 600 : 500, fontFamily: 'inherit',
                    color: on ? '#fff' : C.secondary,
                    borderBottom: on ? '2px solid #fff' : '2px solid transparent',
                    marginBottom: -1,
                  }}
                >
                  {t.label}
                </button>
              )
            })}
          </div>

          {tab === 'Feed' ? (
            <>
              <FeedControlBar sort={sort} holdersOnly={holdersOnly} onSortChange={setSort} onHoldersOnlyChange={setHoldersOnly} />

              {/* Inline quick comment box */}
              <div style={{ padding: '10px 16px', borderBottom: `1px solid ${C.divider}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input
                    value={commentText}
                    onChange={(e) => { setCommentText(e.target.value); if (commentNotice) setCommentNotice(null) }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleQuickPost() } }}
                    placeholder="Comment on this market…"
                    style={{
                      flex: 1, minWidth: 0, height: 36, fontSize: 14, color: '#fff',
                      background: 'transparent', border: 'none', outline: 'none', fontFamily: 'inherit',
                    }}
                  />
                  <button
                    type="button"
                    disabled={!commentText.trim() || posting}
                    onClick={handleQuickPost}
                    style={{
                      height: 30, padding: '0 14px', borderRadius: 8,
                      background: commentText.trim() ? '#fff' : '#1A1A20',
                      color: commentText.trim() ? '#000' : C.secondary,
                      border: `1px solid ${commentText.trim() ? '#fff' : C.divider}`,
                      fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
                      cursor: commentText.trim() ? 'pointer' : 'default',
                    }}
                  >
                    {posting ? '…' : 'Post'}
                  </button>
                </div>
                {commentNotice && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8, fontSize: 12, color: C.secondary }}>
                    <span>{commentNotice}</span>
                    {leadMarket && (
                      <button
                        type="button"
                        onClick={() => openBet({ marketId: leadMarket.marketId, isYes: true })}
                        style={{ background: '#fff', color: '#000', border: 'none', borderRadius: 999, padding: '3px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                      >
                        Predict
                      </button>
                    )}
                  </div>
                )}
              </div>

              {ranked.length === 0 ? (
                <div style={{ padding: '44px 16px', textAlign: 'center', color: C.secondary, fontSize: 14 }}>
                  No posts on this market yet.
                </div>
              ) : (
                ranked.map((post) => {
                  const heldMarketId = post.predPosition?.marketId || post.market?.slug || ''
                  const holdingLabel = submarketTitleById[heldMarketId]
                  return (
                    <PostCard
                      key={post.no}
                      post={post}
                      showMarket={false}
                      holdingLabel={holdingLabel}
                    />
                  )
                })
              )}
            </>
          ) : tab === 'Positions' ? (
            <div style={{ padding: 16 }}>
              {myPositions.length === 0 ? (
                <div style={{ padding: '32px 0', textAlign: 'center', color: C.secondary, fontSize: 14 }}>
                  No open positions in this market yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {myPositions.map((p) => (
                    <PositionRow
                      key={p.pubkey}
                      p={p}
                      submarketLabel={submarketTitleById[p.marketId] || (multi ? p.title : undefined)}
                      outcomes={outcomes}
                      marketOpen={open}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div style={{ padding: 16 }}>
              <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', marginBottom: 16 }}>
                {totalVol > 0 && <Stat label="Volume" value={fmtVol(totalVol)} />}
                {closeDateLabel && <Stat label="Closes" value={closeDateLabel} />}
                {market?.provider && <Stat label="Source" value={market.provider[0].toUpperCase() + market.provider.slice(1)} />}
                {!multi && <Stat label="Implied Yes" value={`${Math.round(prob * 100)}%`} />}
              </div>
              {market?.rules ? (
                <div style={{ fontSize: 13.5, color: C.secondary, lineHeight: '20px', whiteSpace: 'pre-wrap' }}>
                  {market.rules}
                </div>
              ) : (
                <div style={{ fontSize: 13.5, color: C.secondary }}>No additional resolution rules listed.</div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Sticky Bottom Predict CTA — mobile only (desktop trade panel is in RightRail) */}
      {!isDesktop && leadMarket && !resolved && open && (
        <div
          style={{
            position: 'sticky', bottom: 0, zIndex: 15,
            padding: '12px 16px calc(14px + var(--safe-bottom))',
            background: 'linear-gradient(to top, #060607 65%, rgba(6, 6, 7, 0))',
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => openBet({ marketId: leadMarket.marketId, isYes: true })}
              className="trade-submit"
              style={{ flex: 1, height: 46, background: YES, color: '#fff', boxShadow: '0 4px 20px rgba(21,153,78,0.3)' }}
            >
              {multi ? 'Buy' : `${outcomes[0]} ${market?.buyYes ? fmtCents(market.buyYes) : ''}`}
            </button>
            <button
              type="button"
              onClick={() => openBet({ marketId: leadMarket.marketId, isYes: false })}
              className="trade-submit"
              style={{ flex: 1, height: 46, background: NO, color: '#fff', boxShadow: '0 4px 20px rgba(201,59,68,0.3)' }}
            >
              {multi ? 'No' : `${outcomes[1]} ${market?.buyNo ? fmtCents(market.buyNo) : ''}`}
            </button>
          </div>
        </div>
      )}

      {replyTarget && <ReplyComposer parent={replyTarget} onClose={() => setReplyTarget(null)} />}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 11.5, color: C.secondary }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 600, color: '#fff', fontFamily: GEIST, marginTop: 2 }}>{value}</div>
    </div>
  )
}

/** One of the viewer's positions in this event, with sell (before resolution) or claim (after). */
function PositionRow({
  p, submarketLabel, outcomes, marketOpen,
}: {
  p: PredPosition
  submarketLabel?: string
  outcomes: string[]
  marketOpen: boolean
}) {
  const wallet = useActiveSolanaWallet()
  const refresh = usePositionStore((s) => s.refresh)
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'done' | 'error'; msg?: string }>({ kind: 'idle' })
  const side = p.isYes ? outcomes[0] : outcomes[1]
  const action = p.claimable ? 'claim' : marketOpen ? 'sell' : null
  const pnlColor = p.pnlUsd >= 0 ? '#00C805' : '#EB2E2B'

  async function run() {
    if (!wallet || !action || state.kind === 'busy') return
    setState({ kind: 'busy' })
    try {
      if (action === 'claim') {
        const built = await buildClaim(p.pubkey, wallet.address)
        const signed = await wallet.signTransaction(VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64')))
        await sendSignedToRpc(signed.serialize())
      } else {
        const built = await buildClosePosition(p.pubkey, wallet.address)
        const signed = await wallet.signTransaction(VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64')))
        await executePredTx(Buffer.from(signed.serialize()).toString('base64'), built.context)
      }
      setState({ kind: 'done', msg: action === 'claim' ? 'Claimed' : 'Sold' })
      setTimeout(() => refresh(wallet.address), 4_000)
    } catch (e) {
      setState({ kind: 'error', msg: e instanceof Error ? e.message : 'Failed' })
    }
  }

  return (
    <div style={{ padding: '11px 13px', borderRadius: 12, background: '#0D0D10', border: `1px solid ${C.divider}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontFamily: GEIST, color: '#EDEDF0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 700, color: p.isYes ? '#00C805' : '#EB2E2B' }}>{side}</span>
            {submarketLabel && (
              <span style={{ color: '#fff', fontWeight: 600 }}>{submarketLabel}</span>
            )}
            <span style={{ color: C.secondary }}>· {p.contracts.toFixed(2)} @ {fmtCents(p.avgPx)}</span>
          </div>
          <div style={{ fontSize: 12.5, color: C.secondary, marginTop: 4, display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span>Position <strong style={{ color: '#EDEDF0', fontWeight: 500 }}>{fmtUsd(p.valueUsd)}</strong></span>
            <span style={{ color: pnlColor, fontWeight: 600 }}>
              {p.pnlUsd >= 0 ? '+' : ''}{fmtUsd(p.pnlUsd)}
              {Number.isFinite(p.pnlPct) && ` (${p.pnlPct >= 0 ? '+' : ''}${Math.round(p.pnlPct)}%)`}
            </span>
          </div>
        </div>
        {action && state.kind !== 'done' && (
          <button
            onClick={run}
            disabled={state.kind === 'busy'}
            className="trade-chip on"
            style={{ height: 32, padding: '0 14px', borderRadius: 999 }}
          >
            {state.kind === 'busy' ? '…' : action === 'claim' ? `Claim ${fmtUsd(p.payoutUsd || p.contracts)}` : 'Sell'}
          </button>
        )}
        {state.kind === 'done' && <span style={{ fontSize: 12.5, color: '#00C805', fontWeight: 600 }}>{state.msg}</span>}
      </div>
      {state.kind === 'error' && <div style={{ fontSize: 12, color: NO, marginTop: 6 }}>{state.msg}</div>}
    </div>
  )
}
