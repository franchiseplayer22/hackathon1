import { create } from 'zustand'
import { Post, ForumThread, MarketRef } from '../constants/models'
import { CURATED_BOARDS, CURATED_BOARD_SLUGS, BOARD_SLUG_REMAP, inferBoard, inferBoardsForMarket } from '../constants/boards'
import { fetchMarketRef, isJupMarketId, predCallStats } from '../lib/jupPredict'
import type { UserTierStats } from '../lib/tiers'
import { supabase } from '../lib/supabase'
import type { FeedQueryParams } from '../lib/ranking'

export const EDIT_WINDOW_MS = 5 * 60 * 1000

export function editRemainingSec(post: Pick<Post, 'createdAt'>, nowMs = Date.now()): number {
  const createdMs = new Date(post.createdAt).getTime()
  if (!Number.isFinite(createdMs)) return 0
  return Math.max(0, Math.ceil((createdMs + EDIT_WINDOW_MS - nowMs) / 1000))
}

export function canEditPost(
  post: Pick<Post, 'posterId' | 'createdAt'>,
  viewerUsername?: string | null,
  nowMs = Date.now(),
): boolean {
  if (!viewerUsername || !post?.posterId) return false
  if (post.posterId.trim().toLowerCase() !== viewerUsername.trim().toLowerCase()) return false
  return editRemainingSec(post, nowMs) > 0
}

export interface SettlePositionInput {
  posterId: string
  positionPubkey?: string
  coin?: string
  side?: 'long' | 'short'
  marketId?: string
  exitPx?: number
  pnlUsd: number
}

interface FeedState {
  posts:          Post[]
  threads:        ForumThread[]
  avatarByUser:   Record<string, string>
  userTierStats:  Record<string, UserTierStats>
  loading:        boolean
  error:          string | null
  pendingReplies: Record<number, Post[]>

  load:                (params?: Partial<FeedQueryParams>) => Promise<void>
  fetchMarketPosts:    (marketSlugs: string[], params?: Partial<FeedQueryParams>) => Promise<Post[]>
  addReply:            (parentNo: number, reply: Post) => Promise<void>
  getRepliesFor:       (postNo: number) => Post[]
  fetchRepliesForPost: (postNo: number, params?: Partial<FeedQueryParams>) => Promise<void>
  addPost:             (post: Post) => Promise<void>
  editPost:            (postNo: number, newBody: string) => Promise<boolean>
  settlePositionPosts: (input: SettlePositionInput) => Promise<void>
}

const MOCK_THREADS: ForumThread[] = CURATED_BOARDS.map((b) => ({ ...b }))

type RawPost = Omit<Post, 'market'> & { polymarketSlug?: string; staticMarket?: MarketRef }

const DAY = 24 * 3600 * 1000
const daysAgo = (d: number) => new Date(Date.now() - d * DAY).toISOString()

/** A seeded prediction call on a static (display-only) market. Contracts are derived from the dollar size. */
function predMock(
  base: Pick<Post, 'no' | 'threadSlug' | 'posterId' | 'createdAt' | 'body' | 'replyCount' | 'repostCount' | 'upvotes'>,
  market: MarketRef,
  call: { isYes: boolean; avgPx: number; costUsd: number; isOpen?: boolean; exitPx?: number },
): RawPost {
  const contracts = call.costUsd / call.avgPx
  const predPosition = {
    kind: 'pred' as const, marketId: market.id, isYes: call.isYes, avgPx: call.avgPx, contracts,
    markPx: call.exitPx ?? call.avgPx, pnl: 0, isOpen: call.isOpen ?? true,
  }
  predPosition.pnl = predCallStats(predPosition, market).pnl
  return { ...base, hasPosition: true, staticMarket: market, predPosition, pnl: predPosition.pnl, repostCount: base.repostCount }
}

const PM_IMG = 'https://polymarket-upload.s3.us-east-2.amazonaws.com'
// Every seeded prediction post maps to a REAL live Jupiter Prediction marketId (POLY-...) executable on Solana.
const SEEDED_PRED_POSTS: RawPost[] = [
  predMock(
    { no: 9101, threadSlug: 'politics', posterId: 'owen', createdAt: daysAgo(6), replyCount: 67, repostCount: 9, upvotes: 0,
      body: 'you can always tell the difference between someone who trades and someone who just opines. one of them is accounting for tail risk.' },
    { id: 'POLY-561974', slug: 'POLY-561974', eventId: 'POLY-31875', source: 'jup',
      question: 'Republican Presidential Nominee 2028 — J.D. Vance',
      outcomes: ['Yes', 'No'], isMulti: false, category: 'Politics', leadingProbability: 0.32,
      imageUrl: `${PM_IMG}/republicans+2028.png` },
    { isYes: true, avgPx: 0.22, costUsd: 4_200 },
  ),
  predMock(
    { no: 9102, threadSlug: 'macro', posterId: 'marcus', createdAt: daysAgo(6), replyCount: 23, repostCount: 3, upvotes: 4,
      body: 'apple is not giving up the crown before year end. easiest macro fade on the board' },
    { id: 'POLY-676741', slug: 'POLY-676741', eventId: 'POLY-79041', source: 'jup',
      question: 'Largest Company end of December 2026? — Apple',
      outcomes: ['Yes', 'No'], isMulti: false, category: 'Tech', leadingProbability: 0.97, endDate: '2026-12-31T23:59:00Z',
      imageUrl: `${PM_IMG}/will-jensen-huang-be-richest-person-on-december-31-iU8eWlv0KU_b.jpg` },
    { isYes: true, avgPx: 0.54, costUsd: 4_500 },
  ),
  predMock(
    { no: 9103, threadSlug: 'sports', posterId: 'ryan', createdAt: daysAgo(1), replyCount: 9, repostCount: 1, upvotes: 18,
      body: '>market still sleeping on the real repricing\n>loaded size at 14¢ before the crowd woke up\nStill open and letting the whole clip ride through knockout stages.' },
    { id: 'POLY-2772176', slug: 'POLY-2772176', eventId: 'POLY-659671', source: 'jup',
      question: 'UEFA Champions League: 2027 Champion — Barcelona',
      outcomes: ['Yes', 'No'], isMulti: false, category: 'Sports', leadingProbability: 0.20,
      imageUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/83.png' },
    { isYes: true, avgPx: 0.14, costUsd: 515 },
  ),
  predMock(
    { no: 9104, threadSlug: 'crypto', posterId: 'theo', createdAt: daysAgo(6), replyCount: 88, repostCount: 31, upvotes: 12,
      body: 'added more here. macro tailwinds are aligned and the orderbook depth is finally waking up' },
    { id: 'POLY-1339768', slug: 'POLY-1339768', eventId: 'POLY-89502', source: 'jup',
      question: 'What price will Bitcoin hit in 2026? — ↓ 40,000',
      outcomes: ['Yes', 'No'], isMulti: false, category: 'Crypto', leadingProbability: 0.62, endDate: '2026-12-31T23:59:00Z',
      imageUrl: `${PM_IMG}/BTC+fullsize.png` },
    { isYes: true, avgPx: 0.52, costUsd: 3_800 },
  ),
  predMock(
    { no: 9105, threadSlug: 'sports', posterId: 'marcus', createdAt: daysAgo(7), replyCount: 61, repostCount: 14, upvotes: 0,
      body: '>put 4k on crystal palace staying up\n>defense folded in 20 minutes\nprem is rigged' },
    { id: 'POLY-3848373', slug: 'POLY-3848373', eventId: 'POLY-904907', source: 'jup',
      question: 'Premier League: Teams relegated (2026-27) — Crystal Palace',
      outcomes: ['Yes', 'No'], isMulti: false, category: 'Sports', leadingProbability: 0.61,
      imageUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/384.png' },
    { isYes: false, avgPx: 0.68, costUsd: 4_100 },
  ),
  predMock(
    { no: 9106, threadSlug: 'crypto', posterId: 'trey', createdAt: daysAgo(6), replyCount: 14, repostCount: 2, upvotes: 6,
      body: 'eth orderbook looking heavy here. faded the bounce and took the yes on downside' },
    { id: 'POLY-2467362', slug: 'POLY-2467362', eventId: 'POLY-89519', source: 'jup',
      question: 'What price will Ethereum hit in 2026? — ↓ 1,250',
      outcomes: ['Yes', 'No'], isMulti: false, category: 'Crypto', leadingProbability: 0.65,
      imageUrl: `${PM_IMG}/ETH+fullsize.jpg` },
    { isYes: true, avgPx: 0.44, costUsd: 4_000 },
  ),
  predMock(
    { no: 9107, threadSlug: 'macro', posterId: 'kyle_m', createdAt: daysAgo(6), replyCount: 29, repostCount: 4, upvotes: 0,
      body: 'fed is boxed in on inflation. pricing jan hike way too cheap right now.' },
    { id: 'POLY-3215013', slug: 'POLY-3215013', eventId: 'POLY-770451', source: 'jup',
      question: 'Fed Decision in January? — 25 bps increase',
      outcomes: ['Yes', 'No'], isMulti: false, category: 'Macro', leadingProbability: 0.54,
      imageUrl: `${PM_IMG}/SOL-logo.png` },
    { isYes: true, avgPx: 0.48, costUsd: 1_600 },
  ),
  predMock(
    { no: 9108, threadSlug: 'politics', posterId: 'zack', createdAt: daysAgo(7), replyCount: 18, repostCount: 2, upvotes: 3,
      body: 'ossoff is the cleanest asymmetric bet on the 2028 board right now' },
    { id: 'POLY-559661', slug: 'POLY-559661', eventId: 'POLY-30829', source: 'jup',
      question: 'Democratic Presidential Nominee 2028 — Jon Ossoff',
      outcomes: ['Yes', 'No'], isMulti: false, category: 'Politics', leadingProbability: 0.21, endDate: '2028-11-07T23:59:00Z',
      imageUrl: `${PM_IMG}/which-party-wins-the-senate-in-the-2026-midterms-OXeDuHUkn3kf.png` },
    { isYes: true, avgPx: 0.16, costUsd: 1_100 },
  ),
  predMock(
    { no: 9109, threadSlug: 'macro', posterId: 'mason', createdAt: daysAgo(6), replyCount: 44, repostCount: 11, upvotes: 1,
      body: '>everyone said it was impossible\n>here we are\ngm' },
    { id: 'POLY-3585430', slug: 'POLY-3585430', eventId: 'POLY-192962', source: 'jup',
      question: 'Tesla and SpaceX merger officially announced by June 30?',
      outcomes: ['Yes', 'No'], isMulti: false, category: 'Tech', leadingProbability: 0.96, endDate: '2027-12-31T23:59:00Z',
      imageUrl: `${PM_IMG}/BTC+fullsize.png` },
    { isYes: true, avgPx: 0.79, costUsd: 1_100 },
  ),
]

/** Hydrates Jupiter market ids into live MarketRefs. Ids that fail (or legacy Polymarket slugs) are left out. */
async function fetchJupMarkets(ids: string[]): Promise<Map<string, MarketRef>> {
  const jupIds = [...new Set(ids.filter(isJupMarketId))]
  const out = new Map<string, MarketRef>()
  const settled = await Promise.allSettled(jupIds.map((id) => fetchMarketRef(id)))
  settled.forEach((r, i) => { if (r.status === 'fulfilled') out.set(jupIds[i], r.value) })
  return out
}

/** `hl_position` jsonb holds either a perp position or a prediction position tagged `kind: 'pred'`. */
function splitStoredPosition(raw: unknown): Pick<Post, 'jupPosition' | 'predPosition'> {
  if (!raw || typeof raw !== 'object') return {}
  const o = raw as Record<string, unknown>
  if (o.kind === 'pred') return { predPosition: o as unknown as Post['predPosition'] }
  return { jupPosition: o as unknown as Post['jupPosition'] }
}

function normalizePostBoardSlug(rawSlug: string | undefined, market?: Post['market'], body?: string): string {
  const clean = (rawSlug ?? '').trim().toLowerCase()
  if (clean && CURATED_BOARD_SLUGS.has(clean)) return clean
  if (clean && BOARD_SLUG_REMAP[clean]) return BOARD_SLUG_REMAP[clean]
  if (market) return inferBoard(market, `${body ?? ''} ${market.slug}`)
  if (clean && clean !== 'everyone') return inferBoard(undefined, clean)
  return 'misc'
}

const HIDDEN_POST_NOS = new Set<number>([])

// Minimum resolved bet counts for seeded bettors (so Skin/Sharp/Oracle/Cooked display accurately)
const SEEDED_RESOLVED_FLOOR: Record<string, number> = {
  bq3m: 14,
  rx7p: 11,
  mr4t: 9,
  bk5q: 8,
  wq1a: 5,
  wd2q: 6,
  k9vx: 4,
  dk2m: 4,
  cv1x: 48,
  jm9q: 27,
  nf3r: 15,
  za4k: 21,
}

function buildTierStatsFromPosts(posts: Post[]): Record<string, UserTierStats> {
  const map: Record<string, UserTierStats> = {}
  for (const p of posts) {
    if (p.replyTo) continue
    const key = (p.posterId ?? '').trim().toLowerCase()
    if (!key) continue
    const cur = map[key] ?? { netPnl: 0, resolvedCount: SEEDED_RESOLVED_FLOOR[key] ?? 0 }
    if (typeof p.pnl === 'number' && Number.isFinite(p.pnl)) {
      cur.netPnl += p.pnl
    }
    if (p.platinum || (p.jupPosition && !p.jupPosition.isOpen) || (p.predPosition && !p.predPosition.isOpen)) {
      cur.resolvedCount = Math.max(cur.resolvedCount, 1)
    }
    map[key] = cur
  }
  return map
}

const MOCK_POSTS: RawPost[] = [
  // ── Jupiter Perp posts ────────────────────────────────────────────────────
  { no: 9001, threadSlug: 'crypto', posterId: 'solviking',   createdAt: new Date(Date.now() - 110 * 60 * 1000).toISOString(), body: 'closed my sol long from earlier, took +1840 off the table. still think we see 400 eoy but gonna wait for the retrace', replyCount: 22, repostCount: 11, upvotes: 88, hasPosition: true, pnl: 1840,    jupPosition: { coin: 'SOL', side: 'long',  leverage: 8,  entryPx: 182.40,  sz: 12.5,  pnl: 1840,    isOpen: false, closedPx: 329.60 } },
  { no: 9002, threadSlug: 'crypto', posterId: 'mireille_x',  createdAt: new Date(Date.now() -  52 * 60 * 1000).toISOString(), body: 'eth feels heavy rn. everyone expects the flippening but on-chain flows are not confirming. fading the narrative',      replyCount: 14, repostCount: 5,  upvotes: 31, hasPosition: true, pnl: 3149,    jupPosition: { coin: 'ETH', side: 'short', leverage: 5,  entryPx: 3410.00, sz: 1.8,   pnl: 3149,    isOpen: true } },
  { no: 9003, threadSlug: 'crypto', posterId: 'franklinrex', createdAt: new Date(Date.now() -  25 * 60 * 1000).toISOString(), body: 'btc breaking out of this wedge cleanly. targeting 115k this cycle, macro tailwinds are real rn',                          replyCount: 7,  repostCount: 2,  upvotes: 24, hasPosition: true, pnl: 312,     jupPosition: { coin: 'BTC', side: 'long',  leverage: 10, entryPx: 94820,   sz: 0.042, pnl: 312.44,  isOpen: true } },
  { no: 9004, threadSlug: 'crypto', posterId: 'chromesol',   createdAt: new Date(Date.now() - 240 * 60 * 1000).toISOString(), body: 'this sol trade has been in the making since 95. stayed patient, managed the size right, now its printing.',              replyCount: 94, repostCount: 33, upvotes: 221, hasPosition: true, pnl: 14_200, platinum: true, jupPosition: { coin: 'SOL', side: 'long',  leverage: 15, entryPx: 95.20,   sz: 85.0,  pnl: 14_200,  isOpen: false, closedPx: 262.40 } },
  { no: 9005, threadSlug: 'crypto', posterId: 'rektmax',     createdAt: new Date(Date.now() - 320 * 60 * 1000).toISOString(), body: '>levered 20x on btc at 102k\n>instantly liquidated\ni hate this market so much',                                        replyCount: 68, repostCount: 19, upvotes: 73,  hasPosition: true, pnl: -8400,   jupPosition: { coin: 'BTC', side: 'long',  leverage: 20, entryPx: 102_400, sz: 0.5,   pnl: -8_400,  isOpen: false, closedPx: 85_600 } },
  { no: 9006, threadSlug: 'crypto', posterId: 'bearmode69',  createdAt: new Date(Date.now() -  75 * 60 * 1000).toISOString(), body: 'sol is overextended. smart money rotating out. this is a double top.',                                                    replyCount: 11, repostCount: 2,  upvotes: 22,  hasPosition: true,              jupPosition: { coin: 'SOL', side: 'short', leverage: 3,  entryPx: 198.40,  sz: 20.0,  pnl: -284,    isOpen: true } },
  { no: 9007, threadSlug: 'crypto', posterId: 'solana_ape',  createdAt: new Date(Date.now() - 160 * 60 * 1000).toISOString(), body: 'jup aggregator doing insane volume rn. defi on solana is actually usable. still long sol',                               replyCount: 18, repostCount: 4,  upvotes: 41,  hasPosition: true,              jupPosition: { coin: 'SOL', side: 'long',  leverage: 5,  entryPx: 157.60,  sz: 30.0,  pnl: 1218,    isOpen: true } },
  { no: 9008, threadSlug: 'crypto', posterId: 'ethbull69',   createdAt: new Date(Date.now() - 400 * 60 * 1000).toISOString(), body: 'closed my eth long. took profit. will re-enter after the retrace to 2800',                                              replyCount: 9,  repostCount: 1,  upvotes: 17,  hasPosition: true, pnl: 2140,    jupPosition: { coin: 'ETH', side: 'long',  leverage: 7,  entryPx: 2680,    sz: 2.1,   pnl: 2140,    isOpen: false, closedPx: 3700 } },
  // ── Jupiter Prediction posts (live market ids, prices hydrated on load) ──
  { no: 9010, threadSlug: 'politics',  posterId: 'wd2q',        createdAt: new Date(Date.now() -  38 * 60 * 1000).toISOString(), body: 'vance is the nominee. the field is not close and the market is still pricing it like a coin flip',                replyCount: 26, repostCount: 7,  upvotes: 52, hasPosition: true, polymarketSlug: 'POLY-561974',  predPosition: { kind: 'pred', marketId: 'POLY-561974',  isYes: true,  avgPx: 0.24, contracts: 2500, markPx: 0.24, pnl: 0, isOpen: true } },
  { no: 9011, threadSlug: 'macro',     posterId: 'jM9q',        createdAt: new Date(Date.now() -  95 * 60 * 1000).toISOString(), body: 'fed hikes in december. inflation prints left them no room. loaded up on the 25bp hike',                         replyCount: 41, repostCount: 12, upvotes: 76, hasPosition: true, polymarketSlug: 'POLY-3215008', predPosition: { kind: 'pred', marketId: 'POLY-3215008', isYes: true,  avgPx: 0.61, contracts: 4000, markPx: 0.61, pnl: 0, isOpen: true } },
  { no: 9012, threadSlug: 'crypto',    posterId: 'bearmode69',  createdAt: new Date(Date.now() - 140 * 60 * 1000).toISOString(), body: 'btc tags 55k before the year is out. took the yes, perps funding says everyone is still too long',               replyCount: 19, repostCount: 4,  upvotes: 38, hasPosition: true, polymarketSlug: 'POLY-701501',  predPosition: { kind: 'pred', marketId: 'POLY-701501',  isYes: true,  avgPx: 0.38, contracts: 1200, markPx: 0.38, pnl: 0, isOpen: true } },
  { no: 9013, threadSlug: 'politics',  posterId: 'bK5q',        createdAt: new Date(Date.now() - 260 * 60 * 1000).toISOString(), body: 'fading the ossoff hype. too early, too many names. sold no into the pump',                                         replyCount: 11, repostCount: 2,  upvotes: 21, hasPosition: true, polymarketSlug: 'POLY-559661',  predPosition: { kind: 'pred', marketId: 'POLY-559661',  isYes: false, avgPx: 0.71, contracts: 900,  markPx: 0.80, pnl: 81, isOpen: false } },
  ...SEEDED_PRED_POSTS,
  // ── Pure text posts across boards ────────────────────────────────────────
  { no: 9020, threadSlug: 'crypto',   posterId: 'bonkmaxi',      createdAt: new Date(Date.now() - 130 * 60 * 1000).toISOString(), body: 'solana ecosystem is on fire rn. jup is aggregating more volume than most cexes. defi is back',                      replyCount: 8,  repostCount: 2,  upvotes: 14, hasPosition: true },
  { no: 9030, threadSlug: 'sports',   posterId: 'sharpkelce',    createdAt: new Date(Date.now() -  18 * 60 * 1000).toISOString(), body: 'mahomes at home in december is literally free money. bills secondary is banged up and cant cover the middle of the field', replyCount: 31, repostCount: 6, upvotes: 49, hasPosition: true },
  { no: 9031, threadSlug: 'sports',   posterId: 'bostonfade',    createdAt: new Date(Date.now() -  48 * 60 * 1000).toISOString(), body: 'celtics need to wake up. shooting 4 for 22 from three in the first half is disgusting. still think they go on an 18-4 run in Q3', replyCount: 42, repostCount: 8, upvotes: 27 },
  { no: 9032, threadSlug: 'sports',   posterId: 'kopite_fc',     createdAt: new Date(Date.now() - 125 * 60 * 1000).toISOString(), body: 'liverpool transition pace is gonna cook arsenal high line on the counter. salah and mac allister vs partey is a mismatch all day', replyCount: 23, repostCount: 4, upvotes: 29 },
  { no: 9033, threadSlug: 'sports',   posterId: 'thunderup',     createdAt: new Date(Date.now() - 220 * 60 * 1000).toISOString(), body: 'okc is +12 net rating with chet barely back. best defense in basketball and shai is top 3 in the league rn',          replyCount: 17, repostCount: 3, upvotes: 33 },
  { no: 9041, threadSlug: 'politics', posterId: 'bK5q',          createdAt: new Date(Date.now() - 360 * 60 * 1000).toISOString(), body: 'senate race looking tighter than i expected. this was supposed to be a lock',                                          replyCount: 14, repostCount: 2,  upvotes: 19 },
  { no: 9051, threadSlug: 'macro',    posterId: 'rX7p',          createdAt: new Date(Date.now() - 480 * 60 * 1000).toISOString(), body: "everyone's sleeping on claude. not for long. anthropic is running circles around everyone rn",                        replyCount: 3,  repostCount: 0,  upvotes: 12 },
  { no: 9060, threadSlug: 'culture',  posterId: 'cultureposter', createdAt: new Date(Date.now() - 150 * 60 * 1000).toISOString(), body: 'the algo is cooked. i should not be getting crypto ads on every platform just because i looked at sol charts once',   replyCount: 21, repostCount: 5,  upvotes: 44 },
]

export const useFeedStore = create<FeedState>((set, get) => ({
  posts:          [],
  threads:        [],
  avatarByUser:   {},
  userTierStats:  {},
  loading:        false,
  error:          null,
  pendingReplies: {},

  load: async (params) => {
    set({ loading: true, error: null })
    try {
      let postQuery = supabase
        .from('posts')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200)

      if (params?.holdersOnly) {
        postQuery = postQuery.or('has_position.eq.true,platinum.eq.true,called_at.not.is.null,pnl.not.is.null')
      }

      const [{ data: threadRows, error: tErr }, { data: postRows, error: pErr }, usersRes] = await Promise.all([
        supabase.from('threads').select('id, slug, title, status').order('id'),
        postQuery,
        supabase.from('users').select('username, avatar_url, address').then((r) => r, () => ({ data: null })),
      ])

      if (tErr || pErr || !threadRows || !postRows) throw new Error('fetch failed')

      const avatarByUser: Record<string, string> = { ...get().avatarByUser }
      if (Array.isArray(usersRes?.data)) {
        for (const u of usersRes.data as Array<{ username?: string; avatar_url?: string | null }>) {
          const uname = (u.username ?? '').trim().toLowerCase()
          const url = (u.avatar_url ?? '').trim()
          if (uname && url) avatarByUser[uname] = url
        }
      }

      // Merge Supabase threads with our canonical curated board catalog so the
      // 16 active Topics + Sports boards are always available and old test boards
      // don't clutter Browse or Choose Audience.
      const dbBySlug = new Map<string, ForumThread>()
      for (const r of threadRows as any[]) {
        dbBySlug.set(r.slug, {
          id: r.id,
          slug: r.slug,
          title: r.title,
          status: r.status,
        })
      }
      const threads: ForumThread[] = CURATED_BOARDS.map((b) => {
        const existing = dbBySlug.get(b.slug)
        return existing ? { ...existing, title: b.title } : b
      })
      // Keep any extra non-legacy live boards added in Supabase in the future
      const legacyTestSlugs = new Set([
        'thanksgiving',
        'holiday-travel',
        'nfl-week-12',
        'europe',
      ])
      for (const [slug, t] of dbBySlug.entries()) {
        if (!CURATED_BOARD_SLUGS.has(slug) && !legacyTestSlugs.has(slug) && t.status === 'live') {
          threads.push(t)
        }
      }

      const slugs = [...new Set(postRows.filter((r: any) => r.polymarket_slug).map((r: any) => r.polymarket_slug as string))]
      const markets = await fetchJupMarkets([...slugs, ...MOCK_POSTS.map((p) => p.polymarketSlug ?? '')])

      const posts: Post[] = postRows
        .filter((r: any) => !HIDDEN_POST_NOS.has(Number(r.no)))
        .map((r: any) => {
          const no = Number(r.no) || 0
          const rawReplies = r.reply_count ?? 0
          const rawSlug = typeof r.polymarket_slug === 'string' ? r.polymarket_slug.trim() : ''
          const apiMarket = rawSlug && isJupMarketId(rawSlug) ? markets.get(rawSlug) : undefined
          // Only attach live Solana-executable Jupiter Prediction markets (never unexecutable legacy slugs)
          const market: Post['market'] = apiMarket
          const cleanBody = String(r.body ?? '').replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n')
          const pnl = r.pnl ?? undefined
          const { jupPosition, predPosition } = splitStoredPosition(r.hl_position)
          const hasPosition = Boolean(r.has_position || r.platinum || jupPosition || predPosition)
          return {
            no,
            threadSlug:    normalizePostBoardSlug(r.thread_slug, market, cleanBody),
            posterId:      r.poster_id ?? 'anon',
            createdAt:     r.created_at ?? new Date().toISOString(),
            body:          cleanBody,
            imageUrl:      r.image_url ?? undefined,
            replyCount:    no === 4476 && rawReplies > 50 ? 24 : rawReplies,
            repostCount:   r.repost_count ?? 0,
            platinum:      Boolean(r.platinum),
            hasPosition,
            platAwardedAt: r.plat_awarded_at ?? undefined,
            pnl,
            replyTo:       r.reply_to ?? undefined,
            market,
            jupPosition,
            predPosition,
          }
        })

      const injectedMockPosts: Post[] = MOCK_POSTS
        .filter((p) => !p.polymarketSlug || markets.has(p.polymarketSlug))
        .map(({ polymarketSlug: slug, staticMarket, ...p }) => ({
          ...p,
          market: slug ? markets.get(slug) : staticMarket,
          hasPosition: Boolean(p.hasPosition || p.pnl != null || p.jupPosition),
          platAwardedAt: p.platinum ? p.createdAt : undefined,
        }))

      const allPosts = [...injectedMockPosts, ...posts]
      const initialTierStats = {
        ...get().userTierStats,
        ...buildTierStatsFromPosts(allPosts),
      }
      set({ threads, posts: allPosts, avatarByUser, userTierStats: initialTierStats, loading: false })
    } catch {
      // Fall back to mock data if Supabase fails
      const markets = await fetchJupMarkets(MOCK_POSTS.map((p) => p.polymarketSlug ?? '')).catch(() => new Map<string, MarketRef>())
      const posts: Post[] = MOCK_POSTS.filter((p) => !p.polymarketSlug || markets.has(p.polymarketSlug)).map(({ polymarketSlug: slug, staticMarket, ...p }) => ({
        market: slug ? markets.get(slug) : staticMarket,
        ...p,
        hasPosition: Boolean(p.hasPosition || p.pnl != null || p.jupPosition),
        platAwardedAt: p.platinum ? p.createdAt : undefined,
      }))
      set({ threads: MOCK_THREADS, posts, loading: false })
    }
  },

  fetchMarketPosts: async (marketSlugs, params) => {
    const cleanSlugs = Array.from(new Set(marketSlugs.filter(Boolean)))
    if (cleanSlugs.length === 0) return []
    try {
      let q = supabase
        .from('posts')
        .select('*')
        .in('polymarket_slug', cleanSlugs)
        .is('reply_to', null)
        .order('created_at', { ascending: false })
        .limit(100)

      if (params?.holdersOnly) {
        q = q.or('has_position.eq.true,platinum.eq.true,called_at.not.is.null,pnl.not.is.null')
      }

      const { data, error } = await q
      if (error || !data) return []

      const markets = await fetchJupMarkets(data.map((r: any) => r.polymarket_slug))
      const mapped: Post[] = data
        .filter((r: any) => !HIDDEN_POST_NOS.has(Number(r.no)))
        .map((r: any) => ({
          ...splitStoredPosition(r.hl_position),
          no:            Number(r.no) || 0,
          threadSlug:    r.thread_slug ?? 'random',
          posterId:      r.poster_id ?? 'anon',
          createdAt:     r.created_at ?? new Date().toISOString(),
          body:          String(r.body ?? '').replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n'),
          imageUrl:      r.image_url ?? undefined,
          replyCount:    r.reply_count ?? 0,
          repostCount:   r.repost_count ?? 0,
          platinum:      Boolean(r.platinum),
          hasPosition:   Boolean(r.has_position || r.platinum || r.pnl != null),
          platAwardedAt: r.plat_awarded_at ?? undefined,
          pnl:           r.pnl ?? undefined,
          replyTo:       r.reply_to ?? undefined,
          market:        r.polymarket_slug
            ? markets.get(r.polymarket_slug) ?? { id: r.polymarket_slug, slug: r.polymarket_slug, question: r.polymarket_slug, outcomes: ['Yes', 'No'], isMulti: false }
            : undefined,
        }))

      // Merge into store without duplicating existing posts
      const existingNos = new Set(get().posts.map(p => p.no))
      const fresh = mapped.filter(p => !existingNos.has(p.no))
      if (fresh.length > 0) {
        set({ posts: [...fresh, ...get().posts] })
      }
      return mapped
    } catch {
      return []
    }
  },

  addReply: async (parentNo, reply) => {
    const tempNo = Date.now()
    const optimistic: Post = { ...reply, no: tempNo, replyTo: parentNo }
    const existing = get().pendingReplies[parentNo] ?? []
    set({
      pendingReplies: { ...get().pendingReplies, [parentNo]: [...existing, optimistic] },
      posts: [
        optimistic,
        ...get().posts.map(p => p.no === parentNo ? { ...p, replyCount: p.replyCount + 1 } : p),
      ],
    })
    try {
      const baseReply = {
        thread_slug: reply.threadSlug,
        poster_id:   reply.posterId,
        body:        reply.body,
        image_url:   reply.imageUrl ?? null,
        reply_to:    parentNo,
      }
      let { data, error } = await supabase.from('posts').insert({
        ...baseReply,
        has_position: Boolean(reply.hasPosition || reply.jupPosition || reply.predPosition),
      }).select('no').single()
      if (error) {
        const retry = await supabase.from('posts').insert(baseReply).select('no').single()
        data = retry.data
      }
      if (data) {
        set({
          pendingReplies: {
            ...get().pendingReplies,
            [parentNo]: (get().pendingReplies[parentNo] ?? []).map(p => p.no === tempNo ? { ...p, no: data.no } : p),
          },
          posts: get().posts.map(p => p.no === tempNo ? { ...p, no: data.no } : p),
        })
      }
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[feed] addReply failed:', e)
    }
  },

  getRepliesFor: (postNo) => {
    const seen = new Set<number>()
    const out: Post[] = []
    for (const p of [...get().posts.filter(x => x.replyTo === postNo), ...(get().pendingReplies[postNo] ?? [])]) {
      if (!seen.has(p.no)) {
        seen.add(p.no)
        out.push(p)
      }
    }
    return out
  },

  fetchRepliesForPost: async (postNo, params) => {
    try {
      let q = supabase
        .from('posts')
        .select('*')
        .eq('reply_to', postNo)
        .order('created_at', { ascending: false })
        .limit(100)

      if (params?.holdersOnly) {
        q = q.or('has_position.eq.true,platinum.eq.true,called_at.not.is.null,pnl.not.is.null')
      }

      const { data, error } = await q

      if (error || !data || data.length === 0) return

      const existingNos = new Set(get().posts.map(p => p.no))
      const incoming: Post[] = data
        .filter((r: any) => !existingNos.has(r.no))
        .map((r: any) => ({
          no:            r.no,
          threadSlug:    r.thread_slug,
          posterId:      r.poster_id,
          createdAt:     r.created_at,
          body:          r.body,
          imageUrl:      r.image_url ?? undefined,
          replyCount:    r.reply_count ?? 0,
          repostCount:   r.repost_count ?? 0,
          platinum:      Boolean(r.platinum),
          hasPosition:   Boolean(r.has_position || r.platinum || r.called_at != null || r.pnl != null),
          platAwardedAt: r.plat_awarded_at ?? undefined,
          pnl:           r.pnl ?? undefined,
          calledAt:      r.called_at ?? undefined,
          calledSide:    r.called_side ?? undefined,
          replyTo:       r.reply_to ?? undefined,
        }))

      if (incoming.length > 0) {
        set({ posts: [...get().posts, ...incoming] })
      }
    } catch {}
  },

  addPost: async (post) => {
    const tempNo = post.no
    set({ posts: [post, ...get().posts] })
    const baseRow: Record<string, any> = {
      thread_slug:     post.threadSlug,
      poster_id:       post.posterId,
      body:            post.body,
      image_url:       post.imageUrl ?? null,
      polymarket_slug: post.market?.slug ?? null,
      called_at:       post.calledAt ?? null,
      called_side:     post.calledSide ?? null,
      pnl:             post.pnl ?? null,
      platinum:        Boolean(post.platinum),
    }
    try {
      // Try inserting with has_position + hl_position (if 06_ranking & 12_security_and_perps migrations are applied), fall back cleanly
      const extendedRow: Record<string, any> = {
        ...baseRow,
        has_position: Boolean(post.hasPosition || post.jupPosition || post.predPosition),
        ...(post.jupPosition ? { hl_position: post.jupPosition } : post.predPosition ? { hl_position: post.predPosition } : {}),
      }
      let { data, error } = await supabase
        .from('posts')
        .insert(extendedRow)
        .select('no')
        .single()

      if (error) {
        const retry = await supabase.from('posts').insert(baseRow).select('no').single()
        data = retry.data
        // If thread_slug ('everyone'/'followers') hits a FK constraint on threads, retry with first board
        if (retry.error && !data) {
          const fallbackSlug = get().threads[0]?.slug ?? 'politics'
          const retry2 = await supabase
            .from('posts')
            .insert({ ...baseRow, thread_slug: fallbackSlug })
            .select('no')
            .single()
          data = retry2.data
        }
      }

      if (data) {
        set({ posts: get().posts.map(p => p.no === tempNo ? { ...p, no: data.no } : p) })
      }
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[feed] addPost failed:', e)
    }
  },

  editPost: async (postNo, newBody) => {
    const clean = newBody.trim()
    if (!clean) return false

    const state = get()
    const target =
      state.posts.find((p) => p.no === postNo) ??
      Object.values(state.pendingReplies).flat().find((p) => p.no === postNo)
    if (!target || editRemainingSec(target) <= 0) return false

    const editedAt = new Date().toISOString()
    const nextPending: Record<number, Post[]> = {}
    for (const [k, arr] of Object.entries(state.pendingReplies)) {
      nextPending[Number(k)] = arr.map((p) =>
        p.no === postNo ? { ...p, body: clean, editedAt } : p,
      )
    }

    set({
      posts: state.posts.map((p) =>
        p.no === postNo ? { ...p, body: clean, editedAt } : p,
      ),
      pendingReplies: nextPending,
    })

    try {
      await supabase.from('posts').update({ body: clean }).eq('no', postNo)
    } catch {
      // Keep optimistic edit locally if offline or RLS restricts update
    }
    return true
  },

  settlePositionPosts: async (input) => {
    const cleanPoster = input.posterId.trim().toLowerCase()
    if (!cleanPoster) return

    const state = get()
    const updatedNos: Post[] = []

    const nextPosts = state.posts.map((p) => {
      if (p.replyTo) return p
      if ((p.posterId ?? '').trim().toLowerCase() !== cleanPoster) return p

      // Match open Jupiter Perp post
      if (p.jupPosition && p.jupPosition.isOpen) {
        const pubkeyMatch = Boolean(input.positionPubkey && p.jupPosition.positionPubkey === input.positionPubkey)
        const coinSideMatch = Boolean(
          input.coin &&
          p.jupPosition.coin.toUpperCase() === input.coin.toUpperCase() &&
          (!input.side || p.jupPosition.side === input.side),
        )
        if (pubkeyMatch || coinSideMatch) {
          const isBigWin = input.pnlUsd >= 10_000
          const updated: Post = {
            ...p,
            pnl: input.pnlUsd,
            platinum: p.platinum || isBigWin,
            platAwardedAt: isBigWin && !p.platAwardedAt ? new Date().toISOString() : p.platAwardedAt,
            jupPosition: {
              ...p.jupPosition,
              pnl: input.pnlUsd,
              isOpen: false,
              closedPx: input.exitPx && input.exitPx > 0 ? input.exitPx : p.jupPosition.closedPx,
            },
          }
          updatedNos.push(updated)
          return updated
        }
      }

      // Match open Jupiter Prediction post
      if (p.predPosition && p.predPosition.isOpen) {
        const pubkeyMatch = Boolean(input.positionPubkey && p.predPosition.positionPubkey === input.positionPubkey)
        const marketMatch = Boolean(input.marketId && p.predPosition.marketId === input.marketId)
        if (pubkeyMatch || marketMatch) {
          const isBigWin = input.pnlUsd >= 10_000
          const updated: Post = {
            ...p,
            pnl: input.pnlUsd,
            platinum: p.platinum || isBigWin,
            platAwardedAt: isBigWin && !p.platAwardedAt ? new Date().toISOString() : p.platAwardedAt,
            predPosition: {
              ...p.predPosition,
              pnl: input.pnlUsd,
              isOpen: false,
              markPx: input.exitPx != null && input.exitPx >= 0 ? input.exitPx : p.predPosition.markPx,
            },
          }
          updatedNos.push(updated)
          return updated
        }
      }

      return p
    })

    if (updatedNos.length === 0) return

    set({
      posts: nextPosts,
      userTierStats: buildTierStatsFromPosts(nextPosts),
    })

    // Persist settled state to Supabase (best-effort; skips mock posts)
    for (const post of updatedNos) {
      if (post.no >= 9000 && post.no <= 9999) continue
      const posPayload = post.jupPosition ?? post.predPosition
      try {
        await supabase
          .from('posts')
          .update({
            pnl: post.pnl ?? null,
            platinum: Boolean(post.platinum),
            ...(post.platAwardedAt ? { plat_awarded_at: post.platAwardedAt } : {}),
            ...(posPayload ? { hl_position: posPayload } : {}),
          })
          .eq('no', post.no)
      } catch {
        // Keep optimistic settled state if RLS/offline blocks update
      }
    }
  },
}))
