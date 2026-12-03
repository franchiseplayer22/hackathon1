import type { ForumThread, Post } from '@/constants/models'

export type FeedSort = 'hot' | 'new'

export interface FeedQueryParams {
  sort: FeedSort
  holdersOnly: boolean
}

export interface RankableInput {
  upvotes: number
  downvotes: number
  replyCount: number
  createdAt: Date | string
  hasPosition: boolean
  isPlat: boolean
  platAwardedAt?: Date | string | null
  marketResolvedAt?: Date | string | null
}

export interface VoteCounts {
  upvotes: Record<string, number>
  downvotes: Record<string, number>
}

export function toTimestampMs(d?: Date | string | null): number {
  if (!d) return 0
  if (d instanceof Date) {
    const t = d.getTime()
    return Number.isFinite(t) ? t : 0
  }
  const t = new Date(d).getTime()
  return Number.isFinite(t) ? t : 0
}

/**
 * Returns true if a post has a verified active position or Plat attached.
 * Non-holder open comments have none of these fields and evaluate to false.
 */
export function postHasVerifiedPosition(post: Post): boolean {
  return Boolean(
    post.hasPosition ||
      post.jupPosition ||
      post.predPosition ||
      post.platinum ||
      post.calledAt != null ||
      post.pnl != null,
  )
}

/**
 * Hacker News-style Hot ranking formula:
 *
 *   base_score  = ((upvotes + downvotes) + (reply_count * 2)) / ((hours_since_anchor + 2) ^ 1.5)
 *   final_score = base_score * multiplier
 *
 * Multipliers & anchor_time:
 *   - Standard post (no position): multiplier = 1.0, anchor_time = created_at
 *   - Holder post (verified pos):  multiplier = 1.5, anchor_time = created_at
 *   - Plat post (resolved & won):  multiplier = 2.0, anchor_time = plat_awarded_at || market_resolved_at || created_at
 *
 * Both upvotes AND downvotes contribute positively to heat so heavily ratioed takes still rise.
 */
export function computeHotScore(input: RankableInput, nowMs: number = Date.now()): number {
  const isPlat = Boolean(input.isPlat)
  const hasPos = Boolean(input.hasPosition)

  const multiplier = isPlat ? 2.0 : hasPos ? 1.5 : 1.0
  const anchorSource = isPlat
    ? input.platAwardedAt ?? input.marketResolvedAt ?? input.createdAt
    : input.createdAt

  const anchorMs = toTimestampMs(anchorSource)
  const hoursSinceAnchor = Math.max(0, (nowMs - anchorMs) / 3_600_000)

  const heat =
    Math.max(0, input.upvotes || 0) +
    Math.max(0, input.downvotes || 0) +
    Math.max(0, input.replyCount || 0) * 2

  const baseScore = heat / Math.pow(hoursSinceAnchor + 2, 1.5)
  return baseScore * multiplier
}

export function computePostHotScore(
  post: Post,
  votes: VoteCounts,
  nowMs: number = Date.now(),
): number {
  const key = `post:${post.no}`
  const up = votes.upvotes[key] ?? post.upvotes ?? 0
  const down = votes.downvotes[key] ?? post.downvotes ?? 0

  return computeHotScore(
    {
      upvotes: up,
      downvotes: down,
      replyCount: post.replyCount ?? 0,
      createdAt: post.createdAt,
      hasPosition: postHasVerifiedPosition(post),
      isPlat: Boolean(post.platinum),
      platAwardedAt: post.platAwardedAt,
      marketResolvedAt: post.marketResolvedAt,
    },
    nowMs,
  )
}

export function rankAndFilterPosts(
  posts: Post[],
  votes: VoteCounts,
  params: FeedQueryParams,
  nowMs: number = Date.now(),
): Post[] {
  const filtered = params.holdersOnly
    ? posts.filter(postHasVerifiedPosition)
    : posts

  if (params.sort === 'new') {
    return [...filtered].sort(
      (a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt),
    )
  }

  return [...filtered]
    .map((post) => ({
      post,
      score: computePostHotScore(post, votes, nowMs),
      createdMs: toTimestampMs(post.createdAt),
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return b.createdMs - a.createdMs
    })
    .map((x) => x.post)
}

/**
 * Ranks and filters main-board threads (HomeView) using the exact same Hot/New + Holders rules.
 * - Holders ON: only threads that have at least 1 verified Holder or Plat post.
 * - Hot: sorts threads by peak hot score (plus modest aggregate heat) so Plat resurrection & heated threads float to the top.
 * - New: sorts threads by latest post timestamp DESC.
 */
export function rankAndFilterThreads(
  threads: ForumThread[],
  posts: Post[],
  votes: VoteCounts,
  params: FeedQueryParams,
  nowMs: number = Date.now(),
): ForumThread[] {
  const bySlug = new Map<string, Post[]>()
  for (const p of posts) {
    if (p.replyTo != null) continue
    const arr = bySlug.get(p.threadSlug)
    if (arr) arr.push(p)
    else bySlug.set(p.threadSlug, [p])
  }

  const scored = threads
    .map((thread) => {
      const threadPosts = bySlug.get(thread.slug) ?? []
      const relevant = params.holdersOnly
        ? threadPosts.filter(postHasVerifiedPosition)
        : threadPosts

      if (params.holdersOnly && relevant.length === 0) {
        return null
      }

      let maxHot = 0
      let sumHot = 0
      let latestMs = 0
      for (const p of relevant) {
        const s = computePostHotScore(p, votes, nowMs)
        if (s > maxHot) maxHot = s
        sumHot += s
        const t = toTimestampMs(p.createdAt)
        if (t > latestMs) latestMs = t
      }

      return {
        thread,
        hotScore: maxHot + sumHot * 0.25,
        latestMs,
      }
    })
    .filter((x): x is { thread: ForumThread; hotScore: number; latestMs: number } => x !== null)

  scored.sort((a, b) => {
    if (params.sort === 'new') {
      return b.latestMs - a.latestMs
    }
    if (b.hotScore !== a.hotScore) return b.hotScore - a.hotScore
    return b.latestMs - a.latestMs
  })

  return scored.map((x) => x.thread)
}
