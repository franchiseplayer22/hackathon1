import { supabase } from './supabase'
import type { AppNotif, Post } from '@/constants/models'

function rowToPost(r: any): Post {
  return {
    no:          r.no,
    threadSlug:  r.thread_slug,
    posterId:    r.poster_id,
    createdAt:   r.created_at,
    body:        r.body,
    replyCount:  r.reply_count,
    repostCount: r.repost_count,
    platinum:    r.platinum,
    pnl:         r.pnl ?? undefined,
    calledAt:    r.called_at ?? undefined,
    calledSide:  r.called_side ?? undefined,
    replyTo:     r.reply_to ?? undefined,
  }
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

export async function fetchNotifications(username: string): Promise<AppNotif[]> {
  if (!username) return []

  // Get this user's post numbers + thread slugs
  const { data: myPostRows } = await supabase
    .from('posts')
    .select('no, thread_slug')
    .eq('poster_id', username)

  const myNos = (myPostRows ?? []).map((r: any) => r.no as number)
  const myNoToThread = Object.fromEntries((myPostRows ?? []).map((r: any) => [r.no, r.thread_slug]))

  const results: AppNotif[] = []

  // Replies to my posts
  if (myNos.length > 0) {
    const { data: replyRows } = await supabase
      .from('posts')
      .select('*')
      .in('reply_to', myNos)
      .neq('poster_id', username)
      .order('created_at', { ascending: false })
      .limit(30)

    for (const r of replyRows ?? []) {
      const post = rowToPost(r)
      const threadTitle = `#${myNoToThread[r.reply_to] ?? r.thread_slug}`
      results.push({
        id:          r.no,
        kind:        { type: 'reply', post, threadTitle },
        triggererId: r.poster_id,
        time:        relativeTime(r.created_at),
        isRead:      false,
      })
    }
  }

  // Mentions of @username
  const { data: mentionRows } = await supabase
    .from('posts')
    .select('*')
    .ilike('body', `%@${username}%`)
    .neq('poster_id', username)
    .order('created_at', { ascending: false })
    .limit(20)

  for (const r of mentionRows ?? []) {
    const post = rowToPost(r)
    results.push({
      id:          r.no + 1000000,
      kind:        { type: 'mention', post, threadTitle: `#${r.thread_slug}` },
      triggererId: r.poster_id,
      time:        relativeTime(r.created_at),
      isRead:      false,
    })
  }

  // Sort all by most recent first
  return results.sort((a, b) => {
    const tA = a.kind.type === 'reply' || a.kind.type === 'mention' ? new Date((a.kind as any).post.createdAt).getTime() : 0
    const tB = b.kind.type === 'reply' || b.kind.type === 'mention' ? new Date((b.kind as any).post.createdAt).getTime() : 0
    return tB - tA
  })
}
