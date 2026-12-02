import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Plus } from 'lucide-react'
import { C } from '@/constants/tokens'
import PostCard from '@/components/PostCard'
import FeedControlBar from '@/components/FeedControlBar'
import PostComposer from '@/components/PostComposer'
import { useFeedStore } from '@/stores/useFeedStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { rankAndFilterPosts } from '@/lib/ranking'
import { CURATED_BOARDS } from '@/constants/boards'

const BOARD_COLORS: Record<string, string> = {
  politics: '#6B9CF6', crypto: '#F7A545', sports: '#5EC97E',
  macro: '#B08EF5', culture: '#F06292', misc: '#7A8899',
}

export default function ThreadDetailView() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const [sort, setSort] = useState<'hot' | 'new'>('hot')
  const [holdersOnly, setHoldersOnly] = useState(false)
  const [composing, setComposing] = useState(false)

  const posts = useFeedStore((s) => s.posts)
  const load = useFeedStore((s) => s.load)
  const upvotes = useVoteStore((s) => s.upvotes)
  const downvotes = useVoteStore((s) => s.downvotes)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)

  useEffect(() => { load({ sort, holdersOnly }) }, [slug])

  const boardPosts = posts.filter((p) => p.threadSlug === slug && !p.replyTo)
  const ranked = rankAndFilterPosts(boardPosts, { upvotes, downvotes }, { sort, holdersOnly })

  useEffect(() => {
    const keys = ranked.map((p) => `post:${p.no}`)
    if (keys.length) loadVotes(keys, username)
  }, [ranked.length])

  const board = CURATED_BOARDS.find((b) => b.slug === slug)
  const color = BOARD_COLORS[slug ?? ''] ?? C.secondary
  const title = board?.title ?? `#${slug}`

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: C.header, paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '10px 16px', gap: 12 }}>
          <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <ArrowLeft size={22} color='#fff' />
          </button>
          <span style={{ fontSize: 17, fontWeight: 700, color }}>{title}</span>
          <div style={{ flex: 1 }} />
          <button
            onClick={() => setComposing(true)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6 }}
          >
            <Plus size={22} color='#fff' />
          </button>
        </div>
        <FeedControlBar sort={sort} holdersOnly={holdersOnly} onSortChange={setSort} onHoldersOnlyChange={setHoldersOnly} />
      </div>

      {ranked.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No posts yet.</div>
      ) : (
        ranked.map((post) => <PostCard key={post.no} post={post} showMarket />)
      )}

      {composing && <PostComposer boardSlug={slug} onClose={() => setComposing(false)} />}
    </div>
  )
}
