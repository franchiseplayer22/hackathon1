import { create } from 'zustand'
import { Post, ForumThread, MarketRef } from '../constants/models'
import { CURATED_BOARDS, CURATED_BOARD_SLUGS, BOARD_SLUG_REMAP, inferBoard, inferBoardsForMarket } from '../constants/boards'
import { fetchMarkets } from '../lib/polymarket'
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
}

const MOCK_THREADS: ForumThread[] = CURATED_BOARDS.map((b) => ({ ...b }))

type RawPost = Omit<Post, 'market'> & { polymarketSlug?: string }

function normalizePostBoardSlug(rawSlug: string | undefined, market?: Post['market'], body?: string): string {
  const clean = (rawSlug ?? '').trim().toLowerCase()
  if (clean && CURATED_BOARD_SLUGS.has(clean)) return clean
  if (clean && BOARD_SLUG_REMAP[clean]) return BOARD_SLUG_REMAP[clean]
  if (market) return inferBoard(market, `${body ?? ''} ${market.slug}`)
  if (clean && clean !== 'everyone') return inferBoard(undefined, clean)
  return 'misc'
}

const HIDDEN_POST_NOS = new Set<number>([4609, 4476])

// Directional bet receipts for legacy seeded market posts that pre-dated position columns
const SEEDED_BET_ENRICHMENTS: Record<
  number,
  { calledSide: string; calledAt: number; pnl: number; calledShares?: number; threadSlug?: string }
> = {
  4473: { calledSide: 'Yes', calledAt: 0.46, pnl: 1890,   calledShares: 3000 },
  4490: { calledSide: 'No',  calledAt: 0.64, pnl: 3120,   calledShares: 4000 },
  4521: { calledSide: 'Yes', calledAt: 0.68, pnl: 1100,   calledShares: 1600, threadSlug: 'macro' },
  4534: { calledSide: 'Yes', calledAt: 0.68, pnl: 1280,   calledShares: 1800 },
  4555: { calledSide: 'Yes', calledAt: 0.41, pnl: 520,    calledShares: 1200 },
  4595: { calledSide: 'Yes', calledAt: 0.61, pnl: 660,    calledShares: 1400 },
  4487: { calledSide: 'Yes', calledAt: 0.79, pnl: 940,    calledShares: 1100 },
  4480: { calledSide: 'No',  calledAt: 0.78, pnl: 1650,   calledShares: 2000 },
  4510: { calledSide: 'No',  calledAt: 0.62, pnl: 710,    calledShares: 1100 },
  4620: { calledSide: 'Yes', calledAt: 0.14, pnl: -620,   calledShares: 4500 },
  4668: { calledSide: 'Yes', calledAt: 0.52, pnl: 2200,   calledShares: 3800 },
  4694: { calledSide: 'No',  calledAt: 0.19, pnl: 820,    calledShares: 2200, threadSlug: 'macro' },
  4715: { calledSide: 'No',  calledAt: 0.58, pnl: -380,   calledShares: 1500 },
  4740: { calledSide: 'Yes', calledAt: 0.68, pnl: -820,   calledShares: 1600 },
  4748: { calledSide: 'Yes', calledAt: 0.81, pnl: -440,   calledShares: 1200 },
  4756: { calledSide: 'Yes', calledAt: 0.68, pnl: -4100,  calledShares: 3500 },
}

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
    if (p.platinum || p.market?.resolvedOutcome) {
      cur.resolvedCount = Math.max(cur.resolvedCount, 1)
    }
    map[key] = cur
  }
  return map
}

const GRANDMA_WSB_BODY =
  '>grandma asks what bitcoin is over turkey\n' +
  '>dad launches into a 20 min lecture about "macro liquidity"\n' +
  '>grandma: "so it\'s not real money"\n' +
  '>me sitting on $40k of 42¢ Yes shares under the table: "pass the gravy"\n' +
  'Not selling a single contract until 100k prints. See you in Valhalla or behind the Wendy\'s.'

const MOCK_POSTS: RawPost[] = [
  // 1 — normal BTC up
  { no: 4473, threadSlug: 'crypto',   posterId: 'wQ1a', createdAt: '2026-11-25T20:00:00Z', body: 'btc dip before year end is priced in', replyCount: 7, repostCount: 1, platinum: false, calledSide: 'Yes', calledAt: 0.46, pnl: 1890, calledShares: 3000, polymarketSlug: 'what-price-will-bitcoin-hit-before-2027' },
  // 2 — normal ETH up
  { no: 4490, threadSlug: 'crypto',   posterId: 'mR4t', createdAt: '2026-11-25T19:00:00Z', body: 'eth is cooked. sub 1300 by december.', replyCount: 44, repostCount: 9, platinum: false, calledSide: 'No', calledAt: 0.64, pnl: 3120, calledShares: 4000, polymarketSlug: 'what-price-will-ethereum-hit-in-2025' },
  // 3 — live loss Solana
  { no: 4740, threadSlug: 'crypto',   posterId: 'rX7p', createdAt: '2026-11-25T18:00:00Z', body: 'solana was supposed to flip eth this cycle. still think it happens. just not yet.', replyCount: 29, repostCount: 5, platinum: false, calledSide: 'Yes', calledAt: 0.68, pnl: -820, calledShares: 1600, polymarketSlug: 'what-price-will-solana-hit-before-2027' },
  // 4 — normal BTC up (cV1x adding to position)
  { no: 4668, threadSlug: 'crypto',   posterId: 'cV1x', createdAt: '2026-11-25T17:00:00Z', body: 'added more here. this is the last time you see sub 150k.', replyCount: 88, repostCount: 31, platinum: false, calledSide: 'Yes', calledAt: 0.52, pnl: 2200, calledShares: 3800, polymarketSlug: 'what-price-will-bitcoin-hit-before-2027' },
  // 6 — normal Fed cut
  { no: 4480, threadSlug: 'macro',    posterId: 'bK5q', createdAt: '2026-11-25T15:00:00Z', body: 'fed has no choice. another cut is coming.', replyCount: 88, repostCount: 22, platinum: false, calledSide: 'No', calledAt: 0.78, pnl: 1650, calledShares: 2000, polymarketSlug: 'fed-rate-cut-by' },
  // 7 — live loss ETH slightly down
  { no: 4715, threadSlug: 'crypto',   posterId: 'nF3r', createdAt: '2026-11-25T14:00:00Z', body: 'eth holders ngmi this cycle. sub 1200 by q1.', replyCount: 338, repostCount: 91, platinum: false, calledSide: 'No', calledAt: 0.58, pnl: -380, calledShares: 1500, polymarketSlug: 'what-price-will-ethereum-hit-in-2025' },
  // 8 — normal Election
  { no: 4487, threadSlug: 'politics', posterId: 'wd2q', createdAt: '2026-11-25T13:00:00Z', body: '>everyone said it was impossible\n>here we are\ngm', replyCount: 44, repostCount: 11, platinum: false, calledSide: 'Yes', calledAt: 0.79, pnl: 940, calledShares: 1100, polymarketSlug: 'presidential-election-winner-2024' },
  // 9 — normal Chiefs SB
  { no: 4595, threadSlug: 'sports',   posterId: 'k5Rp', createdAt: '2026-11-25T12:00:00Z', body: 'chiefs are going to the super bowl again. not a question.', replyCount: 23, repostCount: 4, platinum: false, calledSide: 'Yes', calledAt: 0.61, pnl: 660, calledShares: 1400, polymarketSlug: 'super-bowl-champion-2026-731' },
  // 10 — BIG RED BTC -112K (viral loss, not chrome)
  { no: 4710, threadSlug: 'crypto',   posterId: 'nF3r', createdAt: '2026-11-25T11:00:00Z', body: 'averaged down on no five times. prayed. lost $112k. still think i was right on the fundamentals.', replyCount: 503, repostCount: 144, platinum: false, pnl: -112_000, calledAt: 0.71, calledShares: 2800, calledSide: 'No', polymarketSlug: 'what-price-will-bitcoin-hit-before-2027' },
  // 11 — live loss Nvidia
  { no: 4620, threadSlug: 'macro',    posterId: 'dK2m', createdAt: '2026-11-25T10:00:00Z', body: 'nvidia transition is basically done at this point', replyCount: 61, repostCount: 14, platinum: false, calledSide: 'Yes', calledAt: 0.14, pnl: -620, calledShares: 4500, polymarketSlug: 'new-nvidia-ceo-named-by-december-31-2026' },
  // 12 — normal OpenAI GPT-5 No
  { no: 4694, threadSlug: 'macro',    posterId: 'jM9q', createdAt: '2026-11-25T09:00:00Z', body: 'gpt-5 no is the trade of the year. they are not shipping.', replyCount: 29, repostCount: 8, platinum: false, calledSide: 'No', calledAt: 0.19, pnl: 820, calledShares: 2200, polymarketSlug: 'will-openai-release-gpt-5-in-2024' },
  // 13 — normal Anthropic AI model
  { no: 4521, threadSlug: 'macro',    posterId: 'rX7p', createdAt: '2026-11-25T08:00:00Z', body: "everyone's sleeping on claude. not for long.", replyCount: 3, repostCount: 0, platinum: false, calledSide: 'Yes', calledAt: 0.68, pnl: 1100, calledShares: 1600, polymarketSlug: 'which-company-has-best-ai-model-end-of-2026' },
  // 14 — CHROME Senate +142K
  { no: 4681, threadSlug: 'politics', posterId: 'jM9q', createdAt: '2026-11-24T22:00:00Z', body: 'you can always tell the difference between someone who trades and someone who just opines. one of them is accounting for tail risk.', replyCount: 67, repostCount: 19, platinum: true, pnl: 142_000, calledAt: 0.22, calledShares: 4200, calledSide: 'Yes', polymarketSlug: 'of-republican-senate-seats-after-election' },
  // 15 — normal Netanyahu
  { no: 4510, threadSlug: 'politics', posterId: 'y8Hm', createdAt: '2026-11-24T20:00:00Z', body: 'netanyahu is not going anywhere', replyCount: 33, repostCount: 7, platinum: false, calledSide: 'No', calledAt: 0.62, pnl: 710, calledShares: 1100, polymarketSlug: 'netanyahu-out-before-2027' },
  // 16 — live loss Senate
  { no: 4748, threadSlug: 'politics', posterId: 'bK5q', createdAt: '2026-11-24T18:00:00Z', body: 'senate race looking tighter than i expected. still holding.', replyCount: 14, repostCount: 2, platinum: false, calledSide: 'Yes', calledAt: 0.81, pnl: -440, calledShares: 1200, polymarketSlug: 'of-republican-senate-seats-after-election' },
  // 17 — normal Chiefs SB
  { no: 4534, threadSlug: 'sports',   posterId: 'bK5q', createdAt: '2026-11-24T16:00:00Z', body: '>chiefs cover again\n>as expected\nnever fade mahomes on thanksgiving', replyCount: 19, repostCount: 4, platinum: false, calledSide: 'Yes', calledAt: 0.68, pnl: 1280, calledShares: 1800, polymarketSlug: 'super-bowl-champion-2026-731' },
  // 18 — normal Iran ceasefire
  { no: 4555, threadSlug: 'politics', posterId: 'wd2q', createdAt: '2026-11-24T14:00:00Z', body: 'iran market is way underpriced', replyCount: 19, repostCount: 4, platinum: false, calledSide: 'Yes', calledAt: 0.41, pnl: 520, calledShares: 1200, polymarketSlug: 'israel-x-iran-ceasefire-continues-throughptptpt-20260716224448963' },
  // 19 — BIG RED REKT Chiefs -4K
  { no: 4756, threadSlug: 'sports',   posterId: 'dK2m', createdAt: '2026-11-24T12:00:00Z', body: '>put 4k on the chiefs to cover\n>they win by 1\nnfl is rigged', replyCount: 61, repostCount: 18, platinum: false, polymarketSlug: 'will-the-chiefs-cover-the-spread-in-week-12-20261125' },
  // ── HL Perp posts ──────────────────────────────────────────────────────────
  { no: 9001, threadSlug: 'crypto', posterId: 'franklinrex', createdAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(), body: 'btc breaking out of this wedge cleanly. targeting 115k this cycle, macro tailwinds are real rn', replyCount: 7, repostCount: 2, upvotes: 24, hasPosition: true, hlPosition: { coin: 'BTC', side: 'long', leverage: 10, entryPx: 94820, sz: 0.042, pnl: 312.44, isOpen: true } },
  { no: 9002, threadSlug: 'crypto', posterId: 'mireille_x', createdAt: new Date(Date.now() - 52 * 60 * 1000).toISOString(), body: 'eth feels heavy rn. everyone expects the flippening but on-chain flows are not confirming. fading the narrative', replyCount: 14, repostCount: 5, upvotes: 31, hasPosition: true, hlPosition: { coin: 'ETH', side: 'short', leverage: 5, entryPx: 3410, sz: -1.8, pnl: 144.00, isOpen: true } },
  { no: 9003, threadSlug: 'crypto', posterId: 'solviking', createdAt: new Date(Date.now() - 110 * 60 * 1000).toISOString(), body: 'closed my sol long from earlier, took +1840 off the table. still think we see 400 eoy but gonna wait for the retrace', replyCount: 22, repostCount: 11, upvotes: 88, hasPosition: true, pnl: 1840, hlPosition: { coin: 'SOL', side: 'long', leverage: 8, entryPx: 182.40, sz: 12.5, pnl: 1840.00, isOpen: false, closedPx: 329.60 } },
  { no: 9004, threadSlug: 'crypto', posterId: 'hypemaxxoor', createdAt: new Date(Date.now() - 180 * 60 * 1000).toISOString(), body: 'hype perp printing rn. team is based, fees are real, fundamentals actually there for once lmao', replyCount: 9, repostCount: 3, upvotes: 17, hasPosition: true, hlPosition: { coin: 'HYPE', side: 'long', leverage: 3, entryPx: 28.14, sz: 22.0, pnl: 44.00, isOpen: true } },
  // ── Sports Showcase posts (Moneyline, Spread, Total, Player Props, UFC, Soccer, Futures, Resolved) ──
  { no: 9101, threadSlug: 'sports', posterId: 'sharpkelce', createdAt: new Date(Date.now() - 18 * 60 * 1000).toISOString(), body: 'mahomes at home in december is literally free money. bills secondary is banged up and cant cover the middle of the field', replyCount: 31, repostCount: 6, upvotes: 49, hasPosition: true, calledSide: 'Chiefs', calledAt: 0.48, calledShares: 1200, pnl: 350, polymarketSlug: 'nfl-chiefs-vs-bills-moneyline' },
  { no: 9102, threadSlug: 'sports', posterId: 'lukamagic77', createdAt: new Date(Date.now() - 34 * 60 * 1000).toISOString(), body: 'luka averaging 36 against phoenix over his last 7. he takes this matchup personally every single time, hammering the over', replyCount: 19, repostCount: 4, upvotes: 38, hasPosition: true, calledSide: 'Over 31.5', calledAt: 0.51, calledShares: 850, pnl: 283, polymarketSlug: 'nba-prop-luka-doncic-points-31-5' },
  { no: 9103, threadSlug: 'sports', posterId: 'bostonfade', createdAt: new Date(Date.now() - 48 * 60 * 1000).toISOString(), body: 'celtics shooting 4 for 22 from three in the first half is disgusting. still think they go on an 18-4 run in Q3 and cover', replyCount: 42, repostCount: 8, upvotes: 27, hasPosition: true, calledSide: 'Celtics -6.5', calledAt: 0.54, calledShares: 1500, pnl: -417, polymarketSlug: 'nba-spread-celtics-knicks-6-5' },
  { no: 9104, threadSlug: 'sports', posterId: 'overlord99', createdAt: new Date(Date.now() - 65 * 60 * 1000).toISOString(), body: 'lamar vs burrow in clear weather with two bottom-10 pass defenses. this game is clearing 60 easy', replyCount: 15, repostCount: 3, upvotes: 34, hasPosition: true, calledSide: 'Over 50.5', calledAt: 0.52, calledShares: 2100, pnl: 767, polymarketSlug: 'nfl-total-ravens-bengals-50-5' },
  { no: 9105, threadSlug: 'sports', posterId: 'phillyspecial', createdAt: new Date(Date.now() - 82 * 60 * 1000).toISOString(), body: 'eagles inside the 5 are just handing it to saquon. easiest anytime TD sweat on the entire slate', replyCount: 11, repostCount: 2, upvotes: 22, hasPosition: true, calledSide: 'Yes', calledAt: 0.56, calledShares: 600, pnl: 193, polymarketSlug: 'nfl-prop-saquon-barkley-anytime-td' },
  { no: 9106, threadSlug: 'sports', posterId: 'octagonedge', createdAt: new Date(Date.now() - 95 * 60 * 1000).toISOString(), body: 'volk chin is not surviving topuria pocket boxing twice. line should be -350 honestly', replyCount: 28, repostCount: 5, upvotes: 41, hasPosition: true, calledSide: 'Topuria', calledAt: 0.58, calledShares: 2500, pnl: 646, polymarketSlug: 'ufc-312-topuria-vs-volkanovski-2' },
  { no: 9107, threadSlug: 'sports', posterId: 'kopite_fc', createdAt: new Date(Date.now() - 125 * 60 * 1000).toISOString(), body: 'liverpool transition pace is gonna cook arsenal high line on the counter. salah goal + assist incoming', replyCount: 23, repostCount: 4, upvotes: 29, hasPosition: true, calledSide: 'Liverpool', calledAt: 0.49, calledShares: 950, pnl: 136, polymarketSlug: 'epl-arsenal-vs-liverpool-winner' },
  { no: 9108, threadSlug: 'sports', posterId: 'splashbro30', createdAt: new Date(Date.now() - 150 * 60 * 1000).toISOString(), body: 'steph hit 7 threes by the third quarter. easiest 10k prop print of the season', replyCount: 54, repostCount: 14, upvotes: 96, platinum: true, hasPosition: true, calledSide: 'Over 4.5', calledAt: 0.34, calledShares: 5200, pnl: 10094, polymarketSlug: 'nba-prop-steph-curry-threes-4-5' },
  { no: 9109, threadSlug: 'sports', posterId: 'dallasrekt', createdAt: new Date(Date.now() - 195 * 60 * 1000).toISOString(), body: 'never betting on dallas again. up 10 in the 4th and still found a way to blow the cover', replyCount: 68, repostCount: 19, upvotes: 73, hasPosition: true, calledSide: 'Cowboys -3.5', calledAt: 0.55, calledShares: 3200, pnl: -3200, polymarketSlug: 'nfl-spread-cowboys-eagles-3-5' },
  { no: 9110, threadSlug: 'sports', posterId: 'thunderup', createdAt: new Date(Date.now() - 220 * 60 * 1000).toISOString(), body: 'okc is +12 net rating with chet barely back. 31c is still dirt cheap for the best defense in basketball', replyCount: 17, repostCount: 3, upvotes: 33, hasPosition: true, calledSide: 'Yes', calledAt: 0.19, calledShares: 1800, pnl: 1137, polymarketSlug: 'nba-futures-okc-thunder-championship-2026' },
]

// All slugs are real Polymarket event slugs — Gamma API returns the image.
// We override displayQuestion/category to match the 2026 app context.
// Exception: the rekt Chiefs spread card uses a fake slug so we can set resolvedOutcome.
const STATIC_MARKET_DATA = new Map<string, MarketRef>([
  // ── real event slugs (Gamma provides image) ──
  ['what-price-will-bitcoin-hit-before-2027', {
    id: 'what-price-will-bitcoin-hit-before-2027', slug: 'what-price-will-bitcoin-hit-before-2027',
    question: 'What price will Bitcoin hit before 2027?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Will BTC break $150K before 2027?', category: 'Crypto',
    endDate: '2026-12-31',
  }],
  ['what-price-will-ethereum-hit-in-2025', {
    id: 'what-price-will-ethereum-hit-in-2025', slug: 'what-price-will-ethereum-hit-in-2025',
    question: 'What price will Ethereum hit in 2025?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Will ETH reclaim $4K this cycle?', category: 'Crypto',
    endDate: '2026-12-31',
  }],
  ['what-price-will-solana-hit-before-2027', {
    id: 'what-price-will-solana-hit-before-2027', slug: 'what-price-will-solana-hit-before-2027',
    question: 'What price will Solana hit in 2026?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Will Solana flip Ethereum by market cap in 2026?', category: 'Crypto',
    endDate: '2026-12-31',
  }],
  ['presidential-election-winner-2024', {
    id: 'presidential-election-winner-2024', slug: 'presidential-election-winner-2024',
    question: 'Presidential Election Winner 2024', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Will Trump dominate the 2028 primary?', category: 'Politics',
    endDate: '2027-11-02',
  }],
  ['of-republican-senate-seats-after-election', {
    id: 'of-republican-senate-seats-after-election', slug: 'of-republican-senate-seats-after-election',
    question: '# of Republican Senate seats after Election?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Will Republicans maintain Senate majority through 2028?', category: 'Politics',
    endDate: '2027-01-20',
  }],
  ['super-bowl-champion-2026-731', {
    id: 'super-bowl-champion-2026-731', slug: 'super-bowl-champion-2026-731',
    question: 'Big Game Champion 2026', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Chiefs to win Super Bowl LX?', category: 'Sports',
    endDate: '2027-02-07',
  }],
  ['will-openai-release-gpt-5-in-2024', {
    id: 'will-openai-release-gpt-5-in-2024', slug: 'will-openai-release-gpt-5-in-2024',
    question: 'Will OpenAI release GPT-5 in 2024?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Will OpenAI ship before Anthropic in 2026?', category: 'Tech',
    endDate: '2026-12-31',
  }],
  ['which-company-has-best-ai-model-end-of-2026', {
    id: 'which-company-has-best-ai-model-end-of-2026', slug: 'which-company-has-best-ai-model-end-of-2026',
    question: 'Which company has best AI model end of 2026?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: "Will Anthropic's valuation hit $3T by end of year?", category: 'Tech',
    endDate: '2026-12-31',
  }],
  ['new-nvidia-ceo-named-by-december-31-2026', {
    id: 'new-nvidia-ceo-named-by-december-31-2026', slug: 'new-nvidia-ceo-named-by-december-31-2026',
    question: 'New NVIDIA CEO named by December 31, 2026?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Will Jensen Huang resign as NVIDIA CEO in 2026?', category: 'Tech',
    endDate: '2026-12-31',
  }],
  ['fed-rate-cut-by', {
    id: 'fed-rate-cut-by', slug: 'fed-rate-cut-by',
    question: 'Fed rate cut by?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Will the Fed cut rates 50bps after the December meeting?', category: 'Macro',
    endDate: '2026-12-18',
  }],
  ['netanyahu-out-before-2027', {
    id: 'netanyahu-out-before-2027', slug: 'netanyahu-out-before-2027',
    question: 'Netanyahu out before 2027?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Is Netanyahu out before 2027?', category: 'Politics',
    endDate: '2026-12-31',
  }],
  ['israel-x-iran-ceasefire-continues-throughptptpt-20260716224448963', {
    id: 'israel-x-iran-ceasefire-continues-throughptptpt-20260716224448963',
    slug: 'israel-x-iran-ceasefire-continues-throughptptpt-20260716224448963',
    question: 'Israel x Iran ceasefire continues?', outcomes: ['Yes', 'No'], isMulti: false,
    displayQuestion: 'Israel x Iran ceasefire holds through December 2026?', category: 'Politics',
    endDate: '2026-12-31',
  }],
  // ── fake slug: rekt card needs resolvedOutcome + KC logo ──
  ['will-the-chiefs-cover-the-spread-in-week-12-20261125', {
    id: 'will-the-chiefs-cover-the-spread-in-week-12-20261125', slug: 'will-the-chiefs-cover-the-spread-in-week-12-20261125',
    question: 'Will the Chiefs cover the spread in Week 12?', outcomes: ['Yes', 'No'], isMulti: false,
    category: 'Sports', imageUrl: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/NFL+Team+Logos/KC.png',
    resolvedOutcome: 'No',
  }],
  // ── Sports Showcase Markets (Moneyline, Props, Spreads, Totals, UFC, Soccer, Futures) ──
  ['nfl-chiefs-vs-bills-moneyline', {
    id: 'nfl-chiefs-vs-bills-moneyline', slug: 'nfl-chiefs-vs-bills-moneyline',
    question: 'Chiefs vs Bills — Winner', displayQuestion: 'Chiefs vs Bills — Moneyline',
    outcomes: ['Chiefs', 'Bills'], leadingProbability: 0.62, isMulti: false,
    category: 'NFL · Moneyline', imageUrl: 'https://a.espncdn.com/i/teamlogos/nfl/500/kc.png',
    endDate: new Date(Date.now() + 5 * 3600 * 1000).toISOString(),
  }],
  ['nba-prop-luka-doncic-points-31-5', {
    id: 'nba-prop-luka-doncic-points-31-5', slug: 'nba-prop-luka-doncic-points-31-5',
    question: 'Luka Dončić Points vs Suns', displayQuestion: 'Luka Dončić — 31.5 Points',
    outcomes: ['Over 31.5', 'Under 31.5'], leadingProbability: 0.68, isMulti: false,
    category: 'NBA · Player Prop', imageUrl: 'https://a.espncdn.com/i/headshots/nba/players/full/3945274.png',
    endDate: new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
  }],
  ['nba-spread-celtics-knicks-6-5', {
    id: 'nba-spread-celtics-knicks-6-5', slug: 'nba-spread-celtics-knicks-6-5',
    question: 'Celtics vs Knicks — Point Spread', displayQuestion: 'Celtics (-6.5) vs Knicks',
    outcomes: ['Celtics -6.5', 'Knicks +6.5'], leadingProbability: 0.39, isMulti: false,
    category: 'NBA · Spread', imageUrl: 'https://a.espncdn.com/i/teamlogos/nba/500/bos.png',
    endDate: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
  }],
  ['nfl-total-ravens-bengals-50-5', {
    id: 'nfl-total-ravens-bengals-50-5', slug: 'nfl-total-ravens-bengals-50-5',
    question: 'Ravens @ Bengals — Total Points', displayQuestion: 'Ravens @ Bengals — Total 50.5',
    outcomes: ['Over 50.5', 'Under 50.5'], leadingProbability: 0.71, isMulti: false,
    category: 'NFL · Total', imageUrl: 'https://a.espncdn.com/i/teamlogos/nfl/500/bal.png',
    endDate: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
  }],
  ['nfl-prop-saquon-barkley-anytime-td', {
    id: 'nfl-prop-saquon-barkley-anytime-td', slug: 'nfl-prop-saquon-barkley-anytime-td',
    question: 'Saquon Barkley Anytime Touchdown', displayQuestion: 'Saquon Barkley — Anytime TD?',
    outcomes: ['Yes', 'No'], leadingProbability: 0.74, isMulti: false,
    category: 'NFL · Player Prop', imageUrl: 'https://a.espncdn.com/i/headshots/nfl/players/full/3929630.png',
    endDate: new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
  }],
  ['ufc-312-topuria-vs-volkanovski-2', {
    id: 'ufc-312-topuria-vs-volkanovski-2', slug: 'ufc-312-topuria-vs-volkanovski-2',
    question: 'UFC 312 Main Event Winner', displayQuestion: 'UFC 312: Topuria vs Volkanovski 2',
    outcomes: ['Topuria', 'Volkanovski'], leadingProbability: 0.73, isMulti: false,
    category: 'UFC · Moneyline', imageUrl: 'https://a.espncdn.com/i/teamlogos/leagues/500/ufc.png',
    endDate: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
  }],
  ['epl-arsenal-vs-liverpool-winner', {
    id: 'epl-arsenal-vs-liverpool-winner', slug: 'epl-arsenal-vs-liverpool-winner',
    question: 'Arsenal vs Liverpool — Match Winner', displayQuestion: 'Arsenal vs Liverpool — Moneyline',
    outcomes: ['Arsenal', 'Liverpool'], leadingProbability: 0.44, isMulti: false,
    category: 'EPL · Moneyline', imageUrl: 'https://a.espncdn.com/i/teamlogos/soccer/500/364.png',
    endDate: new Date(Date.now() + 18 * 3600 * 1000).toISOString(),
  }],
  ['nba-prop-steph-curry-threes-4-5', {
    id: 'nba-prop-steph-curry-threes-4-5', slug: 'nba-prop-steph-curry-threes-4-5',
    question: 'Steph Curry 3-Pointers Made (4.5)', displayQuestion: 'Steph Curry — Over 4.5 Threes',
    outcomes: ['Over 4.5', 'Under 4.5'], leadingProbability: 1.0, isMulti: false,
    category: 'NBA · Player Prop', imageUrl: 'https://a.espncdn.com/i/headshots/nba/players/full/3975.png',
    resolvedOutcome: 'Over 4.5',
  }],
  ['nfl-spread-cowboys-eagles-3-5', {
    id: 'nfl-spread-cowboys-eagles-3-5', slug: 'nfl-spread-cowboys-eagles-3-5',
    question: 'Cowboys (-3.5) vs Eagles', displayQuestion: 'Cowboys (-3.5) vs Eagles',
    outcomes: ['Cowboys -3.5', 'Eagles +3.5'], leadingProbability: 0.0, isMulti: false,
    category: 'NFL · Spread', imageUrl: 'https://a.espncdn.com/i/teamlogos/nfl/500/dal.png',
    resolvedOutcome: 'Eagles +3.5',
  }],
  ['nba-futures-okc-thunder-championship-2026', {
    id: 'nba-futures-okc-thunder-championship-2026', slug: 'nba-futures-okc-thunder-championship-2026',
    question: 'OKC Thunder to win 2026 NBA Finals?', displayQuestion: 'OKC Thunder to win 2026 NBA Finals?',
    outcomes: ['Yes', 'No'], leadingProbability: 0.31, isMulti: false,
    category: 'NBA · Futures', imageUrl: 'https://a.espncdn.com/i/teamlogos/nba/500/okc.png',
    endDate: '2026-06-20',
  }],
])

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
      const markets = await fetchMarkets(slugs)

      const posts: Post[] = postRows
        .filter((r: any) => !HIDDEN_POST_NOS.has(Number(r.no)))
        .map((r: any) => {
          const no = Number(r.no) || 0
          const rawReplies = r.reply_count ?? 0
          const rawSlug = typeof r.polymarket_slug === 'string' ? r.polymarket_slug.trim() : ''
          const apiMarket = rawSlug ? markets.get(rawSlug) : undefined
          const staticMarket = rawSlug ? STATIC_MARKET_DATA.get(rawSlug) : undefined
          const market: Post['market'] = rawSlug
            ? apiMarket
              ? {
                  ...apiMarket,
                  imageUrl:        apiMarket.imageUrl || staticMarket?.imageUrl,
                  displayQuestion: staticMarket?.displayQuestion ?? apiMarket.displayQuestion,
                  category:        staticMarket?.category ?? apiMarket.category,
                }
              : staticMarket ?? {
                  id: rawSlug,
                  slug: rawSlug,
                  question: rawSlug
                    .replace(/-/g, ' ')
                    .replace(/\b\w/g, (c: string) => c.toUpperCase()),
                  outcomes: ['Yes', 'No'],
                  isMulti: false,
                }
            : undefined
          const cleanBody = no === 4476
            ? GRANDMA_WSB_BODY
            : String(r.body ?? '').replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n')
          const enrich = SEEDED_BET_ENRICHMENTS[no]
          const calledAt = r.called_at ?? enrich?.calledAt
          const calledSide = enrich?.calledSide ?? r.called_side ?? undefined
          const calledShares = enrich?.calledShares ?? r.called_shares ?? undefined
          const pnl = enrich?.pnl ?? r.pnl ?? undefined
          const hlPosition = r.hl_position && typeof r.hl_position === 'object' ? r.hl_position : undefined
          const hasPosition = Boolean(
            r.has_position || r.platinum || calledAt != null || pnl != null || calledSide != null || hlPosition,
          )
          return {
            no,
            threadSlug:    enrich?.threadSlug ?? normalizePostBoardSlug(r.thread_slug, market, cleanBody),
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
            calledAt,
            calledSide,
            calledShares,
            replyTo:       r.reply_to ?? undefined,
            market,
            hlPosition,
          }
        })

      const injectedMockPosts: Post[] = MOCK_POSTS
        .filter(p => p.hlPosition || p.no >= 9100)
        .map(({ polymarketSlug, ...p }) => ({
          ...p,
          hasPosition: true,
          platAwardedAt: p.platinum ? p.createdAt : undefined,
          market: polymarketSlug ? STATIC_MARKET_DATA.get(polymarketSlug) : undefined,
        }))

      const allPosts = [...injectedMockPosts, ...posts]
      const initialTierStats = {
        ...get().userTierStats,
        ...buildTierStatsFromPosts(allPosts),
      }
      set({ threads, posts: allPosts, avatarByUser, userTierStats: initialTierStats, loading: false })
    } catch {
      // Fall back to mock data if Supabase fails
      const slugs = [...new Set(MOCK_POSTS.map(p => p.polymarketSlug).filter(Boolean))] as string[]
      const markets = await fetchMarkets(slugs).catch(() => new Map())
      const posts: Post[] = MOCK_POSTS.map(({ polymarketSlug, ...p }) => ({
        ...p,
        hasPosition: Boolean(p.platinum || p.calledAt != null || p.pnl != null || p.hlPosition),
        platAwardedAt: p.platinum ? p.createdAt : undefined,
        market: (() => {
          if (!polymarketSlug) return undefined
          const api  = markets.get(polymarketSlug)
          const stat = STATIC_MARKET_DATA.get(polymarketSlug)
          if (api) return { ...api, imageUrl: api.imageUrl || stat?.imageUrl, displayQuestion: stat?.displayQuestion ?? api.displayQuestion, category: stat?.category ?? api.category }
          return stat ?? { id: polymarketSlug, slug: polymarketSlug, question: polymarketSlug.replace(/-/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()), outcomes: ['Yes', 'No'], isMulti: false }
        })(),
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

      const mapped: Post[] = data
        .filter((r: any) => !HIDDEN_POST_NOS.has(Number(r.no)))
        .map((r: any) => ({
          no:            Number(r.no) || 0,
          threadSlug:    r.thread_slug ?? 'random',
          posterId:      r.poster_id ?? 'anon',
          createdAt:     r.created_at ?? new Date().toISOString(),
          body:          Number(r.no) === 4476
            ? GRANDMA_WSB_BODY
            : String(r.body ?? '').replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n'),
          imageUrl:      r.image_url ?? undefined,
          replyCount:    Number(r.no) === 4476 && (r.reply_count ?? 0) > 50 ? 24 : (r.reply_count ?? 0),
          repostCount:   r.repost_count ?? 0,
          platinum:      Boolean(r.platinum),
          hasPosition:   Boolean(r.has_position || r.platinum || r.called_at != null || r.pnl != null),
          platAwardedAt: r.plat_awarded_at ?? undefined,
          pnl:           r.pnl ?? undefined,
          calledAt:      r.called_at ?? undefined,
          calledSide:    r.called_side ?? undefined,
          replyTo:       r.reply_to ?? undefined,
          market:        r.polymarket_slug
            ? { id: r.polymarket_slug, slug: r.polymarket_slug, question: r.polymarket_slug, outcomes: ['Yes', 'No'], isMulti: false }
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
      const { data } = await supabase.from('posts').insert({
        thread_slug: reply.threadSlug,
        poster_id:   reply.posterId,
        body:        reply.body,
        image_url:   reply.imageUrl ?? null,
        reply_to:    parentNo,
      }).select('no').single()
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
        has_position: Boolean(post.hasPosition || post.hlPosition),
        ...(post.hlPosition ? { hl_position: post.hlPosition } : {}),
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
}))
