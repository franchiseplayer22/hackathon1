import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, BookOpen, Share2, ChevronDown, ChevronRight, Check, X } from 'lucide-react'
import { VersionedTransaction } from '@solana/web3.js'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import PostCard from '@/components/PostCard'
import FeedControlBar from '@/components/FeedControlBar'
import ReplyComposer from '@/components/ReplyComposer'
import MultiOutcomeChart, { type ChartSeries } from '@/components/MultiOutcomeChart'
import { useFeedStore } from '@/stores/useFeedStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { usePredictSheetStore } from '@/stores/usePredictSheetStore'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { canPost, MIN_POSITION_USD } from '@/lib/postGate'
import {
  buildClaim, buildClosePosition, executePredTx, fetchEvents, fetchMarketHistory,
  fmtCents, isSportsMatchupEvent, sendSignedToRpc, toMarketRef, yesProbability,
  type ChartRange, type PredEvent, type PredMarket, type PredPosition, type PricePoint,
} from '@/lib/jupPredict'
import { fetchLiveGameState, resolveTeamColors, type LiveGameState } from '@/lib/sportsScores'
import { rankAndFilterPosts } from '@/lib/ranking'

const GEIST = "'Geist', system-ui, sans-serif"

type SportsTab = 'Feed' | 'Markets' | 'Positions' | 'Rules'

interface PropSection {
  id: string
  category: string
  title: string
  subtitle?: string
  rows: Array<{
    key: string
    label: string
    marketId: string
    isYes: boolean
    prob: number
    accentColor: string
    resolved?: 'yes' | 'no' | null
  }>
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

function fmtSchedule(beginAtSec?: number | null, closeTimeIso?: string | null): { day: string; time: string } | null {
  const ms = beginAtSec ? beginAtSec * 1000 : closeTimeIso ? Date.parse(closeTimeIso) : NaN
  if (!Number.isFinite(ms)) return null
  const d = new Date(ms)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const day = sameDay ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'long' })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return { day, time }
}

function extractTeams(ev: PredEvent): { teamA: PredMarket; teamB: PredMarket; draw: PredMarket | null } | null {
  const teamMkts = ev.markets.filter((m) => m.isTeamMarket)
  const pool = teamMkts.length >= 2 ? teamMkts : ev.markets
  if (pool.length < 2) return null
  const draw = pool.find((m) => /\b(draw|tie)\b/i.test(m.title)) ?? null
  const nonDraw = pool.filter((m) => m !== draw)
  if (nonDraw.length < 2) return null
  return { teamA: nonDraw[0], teamB: nonDraw[1], draw }
}

function teamShortName(m: PredMarket): string {
  return m.title || m.team?.name || m.team?.abbreviation || 'Team'
}

function teamAbbr(m: PredMarket): string {
  if (m.team?.abbreviation) return m.team.abbreviation.toUpperCase()
  return teamShortName(m).replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'TM'
}

function classifyPropCategory(title: string, explicitCat?: string): string {
  const s = `${explicitCat ?? ''} ${title}`.toLowerCase()
  if (/1st half|2nd half|1h\b|2h\b|quarter|1q|2q|3q|4q|period|inning/.test(s)) return '1st Half'
  if (/spread|handicap|win by|margin/.test(s)) return 'Spreads'
  if (/over\/under|total points|total goals|total runs|totals?\b/.test(s)) return 'Totals'
  if (/passing|rushing|receiving|rebounds|assists|points scored|touchdown|strikeouts|player/.test(s)) return 'Player Props'
  return 'Game Props'
}

function TeamBadge({
  imageUrl, abbr, size, color,
}: {
  imageUrl: string | null
  abbr: string
  size: number
  color: string
}) {
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={abbr}
        style={{ width: size, height: size, objectFit: 'contain', flexShrink: 0 }}
      />
    )
  }
  return (
    <div
      style={{
        width: size, height: size, borderRadius: Math.round(size * 0.28), flexShrink: 0,
        background: `${color}28`, border: `1px solid ${color}66`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: Math.max(10, Math.round(size * 0.34)), fontWeight: 800, color: '#fff', fontFamily: GEIST,
      }}
    >
      {abbr.slice(0, 3)}
    </div>
  )
}

export default function SportsMarketView({
  event,
  primaryMarket,
}: {
  event: PredEvent
  primaryMarket: PredMarket
}) {
  const navigate = useNavigate()
  const heroRef = useRef<HTMLDivElement | null>(null)
  const tabsRef = useRef<HTMLDivElement | null>(null)

  const [compactSticky, setCompactSticky] = useState(false)
  const [chartRange, setChartRange] = useState<ChartRange>('1D')
  const [historyByMarket, setHistoryByMarket] = useState<Record<string, PricePoint[]>>({})
  const [chartLoading, setChartLoading] = useState(false)
  const [liveScore, setLiveScore] = useState<LiveGameState | null>(null)
  const [tickerGames, setTickerGames] = useState<PredEvent[]>([])
  const [tickerScores, setTickerScores] = useState<Record<string, LiveGameState | null>>({})

  const [tab, setTab] = useState<SportsTab>('Feed')
  const [propCategory, setPropCategory] = useState<string>('All')
  const [openAccordions, setOpenAccordions] = useState<Record<string, boolean>>({ moneyline: true })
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

  const teams = useMemo(() => extractTeams(event), [event])
  const teamA = teams?.teamA ?? primaryMarket
  const teamB = teams?.teamB ?? primaryMarket
  const drawMarket = teams?.draw ?? null

  const [colorA, colorB] = useMemo(
    () => resolveTeamColors(teamA.team?.color, teamB.team?.color),
    [teamA.team?.color, teamB.team?.color],
  )

  const nameA = teamShortName(teamA)
  const nameB = teamShortName(teamB)
  const abbrA = teamAbbr(teamA)
  const abbrB = teamAbbr(teamB)
  const probA = yesProbability(teamA)
  const probB = yesProbability(teamB)
  const pctA = Math.round(probA * 100)
  const pctB = Math.round(probB * 100)

  // Compact sticky scoreboard observer
  useEffect(() => {
    const el = heroRef.current
    if (!el) return
    const io = new IntersectionObserver(
      ([entry]) => setCompactSticky(!entry.isIntersecting),
      { threshold: 0.05, rootMargin: '-56px 0px 0px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [event.eventId])

  // Live ESPN score / clock / records / possession for this game
  useEffect(() => {
    const ctrl = new AbortController()
    const load = () => {
      fetchLiveGameState(
        {
          subcategory: event.subcategory,
          league: event.league,
          teamAName: nameA,
          teamAAbbr: abbrA,
          teamBName: nameB,
          teamBAbbr: abbrB,
        },
        ctrl.signal,
      )
        .then((s) => { if (!ctrl.signal.aborted) setLiveScore(s) })
        .catch(() => {})
    }
    load()
    const id = setInterval(load, 20_000)
    return () => { ctrl.abort(); clearInterval(id) }
  }, [event.eventId, event.subcategory, event.league, nameA, abbrA, nameB, abbrB])

  // Top live-games ticker strip (same sport + live sports matchups on Jupiter)
  useEffect(() => {
    const ctrl = new AbortController()
    fetchEvents({ category: 'sports', end: 18 }, ctrl.signal)
      .then((evs) => {
        if (ctrl.signal.aborted) return
        const matchups = evs.filter(isSportsMatchupEvent)
        const deduped = [event, ...matchups.filter((e) => e.eventId !== event.eventId)]
        // Prefer same league & live games next to current game
        const rest = deduped.slice(1).sort((a, b) => {
          const aSame = a.subcategory.toLowerCase() === event.subcategory.toLowerCase() ? 1 : 0
          const bSame = b.subcategory.toLowerCase() === event.subcategory.toLowerCase() ? 1 : 0
          if (aSame !== bSame) return bSame - aSame
          if (a.isLive !== b.isLive) return a.isLive ? -1 : 1
          return b.volumeUsd - a.volumeUsd
        })
        const list = [event, ...rest].slice(0, 10)
        setTickerGames(list)

        // Hydrate live ESPN scores for ticker cards
        Promise.all(
          list.slice(1, 8).map(async (g) => {
            const t = extractTeams(g)
            if (!t) return [g.eventId, null] as const
            const st = await fetchLiveGameState({
              subcategory: g.subcategory,
              league: g.league,
              teamAName: teamShortName(t.teamA),
              teamAAbbr: teamAbbr(t.teamA),
              teamBName: teamShortName(t.teamB),
              teamBAbbr: teamAbbr(t.teamB),
            }, ctrl.signal)
            return [g.eventId, st] as const
          }),
        ).then((pairs) => {
          if (ctrl.signal.aborted) return
          const next: Record<string, LiveGameState | null> = {}
          for (const [id, st] of pairs) next[id] = st
          setTickerScores(next)
        }).catch(() => {})
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [event.eventId])

  // Fetch chart price history for Team A + Team B (+ Draw if 3-way)
  const chartMarkets = useMemo(
    () => [teamA, teamB, ...(drawMarket ? [drawMarket] : [])].filter((m, idx, arr) => arr.findIndex((x) => x.marketId === m.marketId) === idx),
    [teamA.marketId, teamB.marketId, drawMarket?.marketId],
  )
  const chartMarketKey = chartMarkets.map((m) => m.marketId).join(',')

  useEffect(() => {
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
    const out: ChartSeries[] = [
      { id: teamA.marketId, label: nameA, color: colorA, currentProb: probA, points: historyByMarket[teamA.marketId] ?? [] },
    ]
    if (teamB.marketId !== teamA.marketId) {
      out.push({ id: teamB.marketId, label: nameB, color: colorB, currentProb: probB, points: historyByMarket[teamB.marketId] ?? [] })
    }
    if (drawMarket) {
      out.push({ id: drawMarket.marketId, label: 'Draw', color: '#A1A1AA', currentProb: yesProbability(drawMarket), points: historyByMarket[drawMarket.marketId] ?? [] })
    }
    return out
  }, [teamA, teamB, drawMarket, nameA, nameB, colorA, colorB, probA, probB, historyByMarket])

  // All market IDs across event + sportsMarketGroups for positions & feed
  const allEventMarkets = useMemo(() => {
    const byId = new Map<string, PredMarket>()
    for (const m of event.markets) byId.set(m.marketId, m)
    for (const g of event.sportsMarketGroups) {
      for (const m of g.markets) byId.set(m.marketId, m)
    }
    return [...byId.values()]
  }, [event])

  const eventMarketIds = useMemo(
    () => [event.eventId, ...allEventMarkets.map((m) => m.marketId)],
    [event.eventId, allEventMarkets],
  )
  const eventMarketIdSet = useMemo(() => new Set(eventMarketIds), [eventMarketIds.join(',')])

  useEffect(() => {
    fetchMarketPosts(eventMarketIds)
  }, [eventMarketIds.join(',')])

  const submarketTitleById = useMemo(() => {
    const map: Record<string, string> = {}
    for (const m of allEventMarkets) map[m.marketId] = m.title
    return map
  }, [allEventMarkets])

  const myPositions = useMemo(
    () => predPositions.filter((p) => (eventMarketIdSet.has(p.marketId) || p.eventId === event.eventId) && p.contracts > 0 && !p.claimed),
    [predPositions, eventMarketIdSet, event.eventId],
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

  // Build prop / market accordions for the "Markets" tab
  const propSections: PropSection[] = useMemo(() => {
    const sections: PropSection[] = [
      {
        id: 'moneyline',
        category: 'Moneyline',
        title: `${event.title} Moneyline`,
        subtitle: 'Full game winner',
        rows: [
          { key: teamA.marketId, label: nameA, marketId: teamA.marketId, isYes: true, prob: probA, accentColor: colorA, resolved: teamA.result },
          ...(teamB.marketId !== teamA.marketId
            ? [{ key: teamB.marketId, label: nameB, marketId: teamB.marketId, isYes: true, prob: probB, accentColor: colorB, resolved: teamB.result }]
            : []),
          ...(drawMarket
            ? [{ key: drawMarket.marketId, label: 'Draw', marketId: drawMarket.marketId, isYes: true, prob: yesProbability(drawMarket), accentColor: '#A1A1AA', resolved: drawMarket.result }]
            : []),
        ],
      },
    ]

    // Grouped sports prop markets from Jupiter `sportsMarketGroups`
    const usedIds = new Set<string>([teamA.marketId, teamB.marketId, ...(drawMarket ? [drawMarket.marketId] : [])])
    for (const g of event.sportsMarketGroups) {
      const cat = classifyPropCategory(g.name, g.category)
      const rows: PropSection['rows'] = []
      for (const m of g.markets) {
        if (usedIds.has(m.marketId)) continue
        usedIds.add(m.marketId)
        rows.push({
          key: `${m.marketId}-yes`,
          label: m.outcomes[0] === 'Yes' && g.markets.length > 1 ? m.title : m.outcomes[0],
          marketId: m.marketId,
          isYes: true,
          prob: yesProbability(m),
          accentColor: '#00C805',
          resolved: m.result,
        })
        if (g.markets.length === 1) {
          rows.push({
            key: `${m.marketId}-no`,
            label: m.outcomes[1],
            marketId: m.marketId,
            isYes: false,
            prob: 1 - yesProbability(m),
            accentColor: '#71717A',
            resolved: m.result ? (m.result === 'yes' ? 'no' : 'yes') : null,
          })
        }
      }
      if (rows.length > 0) {
        sections.push({ id: `grp-${g.name}`, category: cat, title: g.name, rows })
      }
    }

    // Any additional non-team markets on event.markets (spreads, totals, halves, props)
    for (const m of event.markets) {
      if (usedIds.has(m.marketId)) continue
      usedIds.add(m.marketId)
      const cat = classifyPropCategory(m.title)
      const pYes = yesProbability(m)
      sections.push({
        id: `mkt-${m.marketId}`,
        category: cat,
        title: m.title,
        rows: [
          { key: `${m.marketId}-y`, label: m.outcomes[0], marketId: m.marketId, isYes: true, prob: pYes, accentColor: '#00C805', resolved: m.result },
          { key: `${m.marketId}-n`, label: m.outcomes[1], marketId: m.marketId, isYes: false, prob: 1 - pYes, accentColor: '#71717A', resolved: m.result ? (m.result === 'yes' ? 'no' : 'yes') : null },
        ],
      })
    }

    return sections
  }, [event, teamA, teamB, drawMarket, nameA, nameB, probA, probB, colorA, colorB])

  const propCategories = useMemo(() => {
    const cats = new Set<string>(['All'])
    for (const s of propSections) cats.add(s.category)
    return [...cats]
  }, [propSections])

  const visibleSections = propCategory === 'All'
    ? propSections
    : propSections.filter((s) => s.category === propCategory)

  const leagueLabel = (event.subcategory || event.league || event.category || 'SPORTS')
    .replace(/\s+\d{4}.*$/, '')
    .toUpperCase()
  const isLive = liveScore ? liveScore.state === 'in' : event.isLive
  const isFinal = liveScore?.state === 'post' || (teamA.status !== 'open' && teamB.status !== 'open')
  const sched = fmtSchedule(event.beginAt, event.closeTime)
  const scoreA = liveScore?.teamA.score
  const scoreB = liveScore?.teamB.score
  const totalVol = event.volumeUsd > 0 ? event.volumeUsd : (teamA.volume + teamB.volume)

  async function handleQuickPost() {
    const body = commentText.trim()
    if (!body || posting) return
    if (!username) { navigate('/login'); return }
    if (!canPost(openNotionalUsd) && myPositions.length === 0) {
      setCommentNotice(`Hold a $${MIN_POSITION_USD}+ position to post on yuso.`)
      return
    }
    setPosting(true)
    setCommentNotice(null)
    try {
      const held = myPositions[0]
      const targetMkt = allEventMarkets.find((m) => m.marketId === held?.marketId) ?? teamA
      const ref = toMarketRef(targetMkt, event)
      await addPost({
        no: Date.now(),
        threadSlug: 'sports',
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
      })
      setCommentText('')
    } catch {
      setCommentNotice('Could not post right now.')
    } finally {
      setPosting(false)
    }
  }

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen, display: 'flex', flexDirection: 'column', position: 'relative' }}>
      {/* Ambient Dual-Team Radial Glow */}
      <div
        style={{
          position: 'absolute', top: 0, left: 0, right: 0, height: 340, pointerEvents: 'none', zIndex: 0,
          background: `radial-gradient(ellipse 60% 55% at 15% 18%, ${colorA}38 0%, transparent 72%), radial-gradient(ellipse 60% 55% at 85% 18%, ${colorB}38 0%, transparent 72%)`,
        }}
      />

      {/* Top Live Games Ticker Strip */}
      {tickerGames.length > 1 && (
        <div
          className="no-scrollbar"
          style={{
            position: 'relative', zIndex: 2,
            display: 'flex', alignItems: 'center', gap: 8,
            padding: 'calc(8px + var(--safe-top)) 12px 6px',
            overflowX: 'auto', WebkitOverflowScrolling: 'touch',
          }}
        >
          {tickerGames.map((g) => {
            const gt = extractTeams(g)
            if (!gt) return null
            const active = g.eventId === event.eventId
            const gs = active ? liveScore : tickerScores[g.eventId]
            const gSched = fmtSchedule(g.beginAt, g.closeTime)
            const [gcA, gcB] = resolveTeamColors(gt.teamA.team?.color, gt.teamB.team?.color)
            const gLive = gs ? gs.state === 'in' : g.isLive
            return (
              <button
                key={g.eventId}
                type="button"
                onClick={() => { if (!active) navigate(`/market/${gt.teamA.marketId}`) }}
                className="pressable"
                style={{
                  flexShrink: 0, minWidth: 162, padding: '7px 10px', borderRadius: 12,
                  background: active ? 'rgba(24, 24, 30, 0.92)' : 'rgba(16, 16, 20, 0.78)',
                  border: active ? '1px solid rgba(255,255,255,0.28)' : '1px solid rgba(255,255,255,0.08)',
                  cursor: active ? 'default' : 'pointer', fontFamily: 'inherit',
                  display: 'flex', flexDirection: 'column', gap: 4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <TeamBadge imageUrl={gt.teamA.imageUrl} abbr={teamAbbr(gt.teamA)} size={20} color={gcA} />
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#fff', fontFamily: GEIST, whiteSpace: 'nowrap' }}>
                    {gs?.teamA.score != null && gs?.teamB.score != null
                      ? `${gs.teamA.score} - ${gs.teamB.score}`
                      : gSched?.day ?? (gLive ? 'LIVE' : 'vs')}
                  </span>
                  <TeamBadge imageUrl={gt.teamB.imageUrl} abbr={teamAbbr(gt.teamB)} size={20} color={gcB} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 10.5, color: C.secondary, fontFamily: GEIST }}>
                  <span style={{ fontWeight: 600, color: '#D1D1D6' }}>{teamAbbr(gt.teamA)}</span>
                  <span style={{ color: gLive ? '#FF5A5F' : C.secondary, fontWeight: gLive ? 600 : 500, whiteSpace: 'nowrap' }}>
                    {gs?.clockLabel || gSched?.time || (gLive ? 'LIVE' : '')}
                  </span>
                  <span style={{ fontWeight: 600, color: '#D1D1D6' }}>{teamAbbr(gt.teamB)}</span>
                </div>
              </button>
            )
          })}
        </div>
      )}

      {/* Sticky Top Nav + Compact Scoreboard (appears when hero scrolls out of view) */}
      <div
        style={{
          position: 'sticky', top: 0, zIndex: 20,
          backgroundColor: compactSticky ? 'rgba(6, 6, 7, 0.94)' : 'transparent',
          backdropFilter: compactSticky ? 'blur(16px)' : undefined,
          WebkitBackdropFilter: compactSticky ? 'blur(16px)' : undefined,
          borderBottom: compactSticky ? `1px solid ${C.divider}` : 'none',
          paddingTop: tickerGames.length <= 1 ? 'var(--safe-top)' : 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 16px' }}>
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="pressable"
            style={{
              width: 36, height: 36, borderRadius: 999,
              backgroundColor: 'rgba(22, 22, 27, 0.85)', border: '1px solid rgba(255,255,255,0.10)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            }}
          >
            <ChevronLeft size={20} color="#fff" />
          </button>

          <div
            style={{
              display: 'flex', alignItems: 'center', height: 36, padding: '0 4px', borderRadius: 999,
              backgroundColor: 'rgba(22, 22, 27, 0.85)', border: '1px solid rgba(255,255,255,0.10)',
            }}
          >
            <button
              type="button"
              aria-label="Rules"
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
              aria-label="Share"
              onClick={() => navigator.share?.({ title: event.title, url: window.location.href }).catch(() => navigator.clipboard?.writeText(window.location.href).catch(() => {}))}
              style={{ width: 34, height: 32, background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <Share2 size={16} color="#B8B8C2" />
            </button>
          </div>
        </div>

        {/* Compact Scoreboard on scroll */}
        {compactSticky && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 16px 10px', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <TeamBadge imageUrl={teamA.imageUrl} abbr={abbrA} size={26} color={colorA} />
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#D1D1D6', lineHeight: '13px' }}>{abbrA}</div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: colorA, fontFamily: GEIST, lineHeight: '16px' }}>{pctA}%</div>
              </div>
              {scoreA != null && (
                <span style={{ fontSize: 22, fontWeight: 800, color: '#fff', fontFamily: GEIST, marginLeft: 4 }}>{scoreA}</span>
              )}
            </div>

            <div style={{ textAlign: 'center' }}>
              {isLive ? (
                <div style={{ fontSize: 10.5, fontWeight: 700, color: '#FF5A5F', letterSpacing: 0.4 }}>• LIVE</div>
              ) : isFinal ? (
                <div style={{ fontSize: 10.5, fontWeight: 700, color: C.secondary }}>FINAL</div>
              ) : null}
              <div style={{ fontSize: 12, fontWeight: 600, color: '#D1D1D6', fontFamily: GEIST }}>
                {liveScore?.clockLabel || (sched ? `${sched.day} ${sched.time}` : 'Scheduled')}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {scoreB != null && (
                <span style={{ fontSize: 22, fontWeight: 800, color: '#fff', fontFamily: GEIST, marginRight: 4 }}>{scoreB}</span>
              )}
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: '#D1D1D6', lineHeight: '13px', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                  {liveScore?.teamB.possession && <span style={{ width: 6, height: 6, borderRadius: 99, background: '#D1D1D6' }} />}
                  {abbrB}
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: colorB, fontFamily: GEIST, lineHeight: '16px' }}>{pctB}%</div>
              </div>
              <TeamBadge imageUrl={teamB.imageUrl} abbr={abbrB} size={26} color={colorB} />
            </div>
          </div>
        )}
      </div>

      {/* Main Scroll Content */}
      <div style={{ flex: 1, position: 'relative', zIndex: 1, paddingBottom: 92 }}>
        <div style={{ padding: '4px 16px 0' }}>
          {/* League + Matchup Title + Hero Scoreboard */}
          <div ref={heroRef}>
            <div style={{ fontSize: 12, fontWeight: 600, color: C.secondary, letterSpacing: 0.6 }}>
              {leagueLabel}
            </div>
            <h1 style={{ margin: '3px 0 0', fontSize: 20, fontWeight: 700, color: '#fff', lineHeight: '25px', letterSpacing: -0.3 }}>
              {event.title}
            </h1>

            {/* 3-Column Broadcast Scoreboard */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 10, marginTop: 18, marginBottom: 6 }}>
              {/* Team A */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <TeamBadge imageUrl={teamA.imageUrl} abbr={abbrA} size={46} color={colorA} />
                  {scoreA != null && (
                    <span style={{ fontSize: 32, fontWeight: 800, color: '#fff', fontFamily: GEIST, letterSpacing: -0.5 }}>
                      {scoreA}
                    </span>
                  )}
                </div>
                <div style={{ paddingLeft: 2 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span>{abbrA}</span>
                    {liveScore?.teamA.possession && (
                      <span aria-label="Possession" style={{ width: 6, height: 6, borderRadius: 99, background: colorA, boxShadow: `0 0 8px ${colorA}` }} />
                    )}
                  </div>
                  {liveScore?.teamA.record && (
                    <div style={{ fontSize: 12, color: C.secondary, fontFamily: GEIST }}>{liveScore.teamA.record}</div>
                  )}
                </div>
              </div>

              {/* Center Live Status / Clock */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                {isLive ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: '#FF5A5F', letterSpacing: 0.4 }}>
                    <span style={{ width: 6, height: 6, borderRadius: 99, background: '#FF5A5F' }} />
                    LIVE
                  </div>
                ) : isFinal ? (
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: C.secondary, letterSpacing: 0.4 }}>FINAL</div>
                ) : (
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: C.secondary }}>{sched?.day ?? 'UPCOMING'}</div>
                )}
                <div style={{ fontSize: 13, fontWeight: 600, color: '#EDEDF0', fontFamily: GEIST, whiteSpace: 'nowrap' }}>
                  {liveScore?.clockLabel || sched?.time || (isLive ? 'In Progress' : 'Pre-game')}
                </div>
                <button
                  type="button"
                  onClick={() => navigator.share?.({ title: event.title, url: window.location.href }).catch(() => navigator.clipboard?.writeText(window.location.href).catch(() => {}))}
                  style={{
                    marginTop: 4, display: 'inline-flex', alignItems: 'center', gap: 5,
                    height: 24, padding: '0 10px', borderRadius: 999,
                    background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.08)',
                    color: '#D1D1D6', fontSize: 11.5, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >
                  <Share2 size={11} /> Share
                </button>
              </div>

              {/* Team B */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  {scoreB != null && (
                    <span style={{ fontSize: 32, fontWeight: 800, color: '#fff', fontFamily: GEIST, letterSpacing: -0.5 }}>
                      {scoreB}
                    </span>
                  )}
                  <TeamBadge imageUrl={teamB.imageUrl} abbr={abbrB} size={46} color={colorB} />
                </div>
                <div style={{ textAlign: 'right', paddingRight: 2 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 5 }}>
                    {liveScore?.teamB.possession && (
                      <span aria-label="Possession" style={{ width: 6, height: 6, borderRadius: 99, background: colorB, boxShadow: `0 0 8px ${colorB}` }} />
                    )}
                    <span>{abbrB}</span>
                  </div>
                  {liveScore?.teamB.record && (
                    <div style={{ fontSize: 12, color: C.secondary, fontFamily: GEIST }}>{liveScore.teamB.record}</div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Dual-Team Mirrored Live Probability Chart */}
          <MultiOutcomeChart
            series={chartSeries}
            range={chartRange}
            onRangeChange={setChartRange}
            volumeLabel={totalVol > 0 ? `${fmtVol(totalVol)} Vol` : null}
            loading={chartLoading && Object.keys(historyByMarket).length === 0}
            showSeriesName
          />
        </div>

        {/* Tabs: Feed · Markets · Positions (N) · Rules */}
        <div
          ref={tabsRef}
          className="no-scrollbar"
          style={{
            display: 'flex', borderBottom: `1px solid ${C.divider}`,
            marginTop: 4, paddingLeft: 16, paddingRight: 16, gap: 22, overflowX: 'auto',
          }}
        >
          {([
            { id: 'Feed' as SportsTab, label: 'Feed' },
            { id: 'Markets' as SportsTab, label: 'Markets' },
            { id: 'Positions' as SportsTab, label: `Positions (${myPositions.length})` },
            { id: 'Rules' as SportsTab, label: 'Rules' },
          ]).map((t) => {
            const on = tab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  flexShrink: 0, background: 'none', border: 'none', cursor: 'pointer',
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
                  placeholder={`Comment on ${event.title}…`}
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
                  <button
                    type="button"
                    onClick={() => openBet({ marketId: teamA.marketId, isYes: true })}
                    style={{ background: '#fff', color: '#000', border: 'none', borderRadius: 999, padding: '3px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                  >
                    Predict
                  </button>
                </div>
              )}
            </div>

            {ranked.length === 0 ? (
              <div style={{ padding: '44px 16px', textAlign: 'center', color: C.secondary, fontSize: 14 }}>
                No takes on this game yet.
              </div>
            ) : (
              ranked.map((post) => {
                const heldMarketId = post.predPosition?.marketId || post.market?.slug || ''
                return (
                  <PostCard
                    key={post.no}
                    post={post}
                    showMarket={false}
                    holdingLabel={submarketTitleById[heldMarketId]}
                  />
                )
              })
            )}
          </>
        ) : tab === 'Markets' ? (
          <div style={{ paddingTop: 12 }}>
            {/* Category filter pills */}
            <div
              className="no-scrollbar"
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 16px 12px', overflowX: 'auto' }}
            >
              {propCategories.map((cat) => {
                const on = propCategory === cat
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setPropCategory(cat)}
                    style={{
                      flexShrink: 0, height: 32, padding: '0 14px', borderRadius: 999,
                      background: on ? 'rgba(255,255,255,0.08)' : '#141418',
                      border: on ? '1.5px solid rgba(255,255,255,0.55)' : '1px solid rgba(255,255,255,0.08)',
                      color: on ? '#fff' : '#A1A1AA',
                      fontSize: 13, fontWeight: on ? 600 : 500, fontFamily: 'inherit',
                      cursor: 'pointer', whiteSpace: 'nowrap',
                    }}
                  >
                    {cat}
                  </button>
                )
              })}
            </div>

            {/* Collapsible Prop Accordions */}
            <div>
              {visibleSections.map((sec) => {
                const expanded = openAccordions[sec.id] ?? (visibleSections.length === 1)
                return (
                  <div key={sec.id} style={{ borderTop: `1px solid ${C.divider}` }}>
                    <button
                      type="button"
                      onClick={() => setOpenAccordions((prev) => ({ ...prev, [sec.id]: !expanded }))}
                      style={{
                        width: '100%', padding: '14px 16px', background: 'none', border: 'none',
                        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        gap: 10, textAlign: 'left', fontFamily: 'inherit',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, color: '#fff' }}>{sec.title}</div>
                        {expanded && sec.subtitle && (
                          <div style={{ fontSize: 12.5, color: C.secondary, marginTop: 3 }}>{sec.subtitle}</div>
                        )}
                      </div>
                      {expanded ? <ChevronDown size={18} color={C.secondary} /> : <ChevronRight size={18} color={C.secondary} />}
                    </button>

                    {expanded && (
                      <div style={{ padding: '0 16px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                        {sec.rows.map((r) => {
                          const pct = Math.round(r.prob * 100)
                          return (
                            <div
                              key={r.key}
                              onClick={() => !r.resolved && openBet({ marketId: r.marketId, isYes: r.isYes })}
                              className="pressable"
                              style={{
                                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                gap: 12, cursor: r.resolved ? 'default' : 'pointer',
                              }}
                            >
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 14.5, fontWeight: 500, color: '#fff' }}>{r.label}</div>
                                <div style={{ marginTop: 6, height: 3, width: '100%', maxWidth: 160, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                                  <div style={{ height: '100%', width: `${Math.max(8, Math.min(100, pct))}%`, borderRadius: 999, background: r.accentColor }} />
                                </div>
                              </div>

                              {r.resolved ? (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13.5, fontWeight: 600, color: r.resolved === 'yes' ? '#fff' : C.secondary }}>
                                  {r.resolved === 'yes' ? 'Yes' : 'No'}
                                  <span style={{
                                    width: 18, height: 18, borderRadius: 99,
                                    background: r.resolved === 'yes' ? '#fff' : 'transparent',
                                    border: r.resolved === 'yes' ? 'none' : `1.5px solid ${C.secondary}`,
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                  }}>
                                    {r.resolved === 'yes' ? <Check size={11} color="#000" strokeWidth={3} /> : <X size={10} color={C.secondary} strokeWidth={2.5} />}
                                  </span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); openBet({ marketId: r.marketId, isYes: r.isYes }) }}
                                  style={{
                                    minWidth: 66, height: 34, padding: '0 14px', borderRadius: 10,
                                    background: '#1C1C22', border: '1px solid rgba(255,255,255,0.12)',
                                    color: '#fff', fontSize: 13.5, fontWeight: 700, fontFamily: GEIST,
                                    cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                  }}
                                >
                                  {pct}%
                                </button>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ) : tab === 'Positions' ? (
          <div style={{ padding: 16 }}>
            {myPositions.length === 0 ? (
              <div style={{ padding: '32px 0', textAlign: 'center', color: C.secondary, fontSize: 14 }}>
                No open positions in this game yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {myPositions.map((p) => (
                  <SportsPositionRow key={p.pubkey} p={p} label={submarketTitleById[p.marketId] || p.title} marketOpen={!isFinal} />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div style={{ padding: 16 }}>
            <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', marginBottom: 16 }}>
              {totalVol > 0 && <Stat label="Volume" value={fmtVol(totalVol)} />}
              {sched && <Stat label="Start" value={`${sched.day}, ${sched.time}`} />}
              {teamA.provider && <Stat label="Source" value={teamA.provider[0].toUpperCase() + teamA.provider.slice(1)} />}
            </div>
            {(teamA.rules || teamB.rules) ? (
              <div style={{ fontSize: 13.5, color: C.secondary, lineHeight: '20px', whiteSpace: 'pre-wrap' }}>
                {teamA.rules || teamB.rules}
              </div>
            ) : (
              <div style={{ fontSize: 13.5, color: C.secondary }}>No additional resolution rules listed.</div>
            )}
          </div>
        )}
      </div>

      {/* Sticky Dual-Team Bottom CTA Pills (e.g. KC 48% | LA 53%) */}
      {!isFinal && (
        <div
          style={{
            position: 'sticky', bottom: 0, zIndex: 15,
            padding: '10px 16px calc(14px + var(--safe-bottom))',
            background: 'linear-gradient(to top, #060607 70%, rgba(6, 6, 7, 0))',
            display: 'flex', gap: 10,
          }}
        >
          <button
            type="button"
            onClick={() => openBet({ marketId: teamA.marketId, isYes: true })}
            className="pressable"
            style={{
              flex: 1, height: 48, borderRadius: 999, border: 'none', cursor: 'pointer',
              background: colorA, color: '#fff',
              fontSize: 15, fontWeight: 700, fontFamily: GEIST,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
              boxShadow: `0 4px 18px ${colorA}55`,
            }}
          >
            <span>{abbrA}</span>
            <span style={{ opacity: 0.92 }}>{pctA}%</span>
          </button>

          {drawMarket && (
            <button
              type="button"
              onClick={() => openBet({ marketId: drawMarket.marketId, isYes: true })}
              className="pressable"
              style={{
                height: 48, padding: '0 16px', borderRadius: 999,
                background: '#1C1C22', border: '1px solid rgba(255,255,255,0.18)',
                color: '#fff', fontSize: 13.5, fontWeight: 700, fontFamily: GEIST,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
              }}
            >
              <span>Draw</span>
              <span style={{ color: C.secondary }}>{Math.round(yesProbability(drawMarket) * 100)}%</span>
            </button>
          )}

          {teamB.marketId !== teamA.marketId && (
            <button
              type="button"
              onClick={() => openBet({ marketId: teamB.marketId, isYes: true })}
              className="pressable"
              style={{
                flex: 1, height: 48, borderRadius: 999, border: 'none', cursor: 'pointer',
                background: colorB, color: '#fff',
                fontSize: 15, fontWeight: 700, fontFamily: GEIST,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                boxShadow: `0 4px 18px ${colorB}55`,
              }}
            >
              <span>{abbrB}</span>
              <span style={{ opacity: 0.92 }}>{pctB}%</span>
            </button>
          )}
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

function SportsPositionRow({ p, label, marketOpen }: { p: PredPosition; label: string; marketOpen: boolean }) {
  const wallet = useActiveSolanaWallet()
  const refresh = usePositionStore((s) => s.refresh)
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'done' | 'error'; msg?: string }>({ kind: 'idle' })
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
            <span style={{ fontWeight: 700, color: p.isYes ? '#00C805' : '#EB2E2B' }}>{p.isYes ? 'Yes' : 'No'}</span>
            <span style={{ color: '#fff', fontWeight: 600 }}>{label}</span>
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
      {state.kind === 'error' && <div style={{ fontSize: 12, color: '#C93B44', marginTop: 6 }}>{state.msg}</div>}
    </div>
  )
}
