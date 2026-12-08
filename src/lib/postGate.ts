import type { Post } from '@/constants/models'

/** Minimum open Jupiter perps notional or prediction stake (USD) to post or vote: one minimum Jupiter Prediction bet ($5). */
export const MIN_POSITION_USD = 5

/** A post is allowed on the feed only if it carries a position — attached to the post or held in the background. */
export function postHasPosition(post: Post): boolean {
  return Boolean(post.jupPosition || post.hasPosition)
}

/** Notional (USD) of an attached Jup perp position. */
export function positionNotionalUsd(p: NonNullable<Post['jupPosition']>): number {
  return Math.abs(p.sz) * p.entryPx
}

export function canPost(openNotionalUsd: number): boolean {
  return openNotionalUsd >= MIN_POSITION_USD
}
