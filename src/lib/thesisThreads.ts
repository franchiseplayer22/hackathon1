import type { Post } from '@/constants/models'

export function thesisThreadKey(posterId: string, marketSlug: string): string {
  return `${posterId.trim().toLowerCase()}::${marketSlug.trim().toLowerCase()}`
}

export interface GroupedThesisPost {
  /** The single post displayed in the feed (pinned if set, else most recent) */
  post: Post
  /** All immutable thesis entries by this user on this market (newest first) */
  entries: Post[]
  /** Number of additional entries beyond the displayed one */
  olderCount: number
  /** Whether the displayed post was explicitly pinned by the author */
  isPinned: boolean
  /** Stable key `${posterId}::${marketSlug}` if this post belongs to a market */
  threadKey?: string
}

/**
 * Collapses multiple posts by the same user on the same market into a single feed card:
 * - Displays the user's pinned thesis if one is pinned, otherwise their most recent entry.
 * - Preserves every older entry in `entries` so the full immutable thread stays alive.
 * - Standalone posts without a market pass through untouched.
 */
export function groupThesisPosts(
  posts: Post[],
  pins: Record<string, number>,
): GroupedThesisPost[] {
  const byKey = new Map<string, Post[]>()

  for (const p of posts) {
    const slug = p.market?.slug
    if (!slug) continue
    const key = thesisThreadKey(p.posterId, slug)
    const bucket = byKey.get(key)
    if (bucket) {
      bucket.push(p)
    } else {
      byKey.set(key, [p])
    }
  }

  // Sort every group newest-first
  for (const list of byKey.values()) {
    list.sort((a, b) => {
      const dt = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      return dt !== 0 ? dt : b.no - a.no
    })
  }

  const emitted = new Set<string>()
  const out: GroupedThesisPost[] = []

  for (const p of posts) {
    const slug = p.market?.slug
    if (!slug) {
      out.push({ post: p, entries: [p], olderCount: 0, isPinned: false })
      continue
    }

    const key = thesisThreadKey(p.posterId, slug)
    if (emitted.has(key)) continue
    emitted.add(key)

    const entries = byKey.get(key) ?? [p]
    const pinnedNo = pins[key]
    const pinnedPost = pinnedNo != null ? entries.find((e) => e.no === pinnedNo) : undefined
    const featured = pinnedPost ?? entries[0]

    out.push({
      post: featured,
      entries,
      olderCount: Math.max(0, entries.length - 1),
      isPinned: Boolean(pinnedPost),
      threadKey: key,
    })
  }

  return out
}
