import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, RefreshCw } from 'lucide-react'
import { C } from '@/constants/tokens'
import { CURATED_BOARDS } from '@/constants/boards'
import type { ForumThread } from '@/constants/models'
import PostCard from '@/components/PostCard'
import FeedControlBar from '@/components/FeedControlBar'
import PostComposer from '@/components/PostComposer'
import { useFeedStore } from '@/stores/useFeedStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { rankAndFilterPosts } from '@/lib/ranking'

const BOARD_COLORS: Record<string, string> = {
  politics: '#6B9CF6',
  crypto:   '#F7A545',
  sports:   '#5EC97E',
  macro:    '#B08EF5',
  culture:  '#F06292',
  misc:     '#7A8899',
}

type Channel = { kind: 'feed'; id: 'hot' | 'new' | 'following' } | { kind: 'board'; slug: string }

export default function HomeView() {
  const navigate = useNavigate()
  const [channel, setChannel] = useState<Channel>({ kind: 'feed', id: 'hot' })
  const [sort, setSort] = useState<'hot' | 'new'>('hot')
  const [holdersOnly, setHoldersOnly] = useState(false)
  const [composing, setComposing] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const posts = useFeedStore((s) => s.posts)
  const loading = useFeedStore((s) => s.loading)
  const load = useFeedStore((s) => s.load)
  const upvotes = useVoteStore((s) => s.upvotes)
  const downvotes = useVoteStore((s) => s.downvotes)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)

  useEffect(() => { load({ sort, holdersOnly }) }, [])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    await load({ sort, holdersOnly })
    setRefreshing(false)
  }, [sort, holdersOnly])

  // Load votes when posts change
  useEffect(() => {
    const keys = posts.map((p) => `post:${p.no}`)
    if (keys.length) loadVotes(keys, username)
  }, [posts.length])

  const boardPosts = (() => {
    if (channel.kind === 'board') {
      return posts.filter((p) => p.threadSlug === channel.slug && !p.replyTo)
    }
    if (channel.kind === 'feed' && channel.id === 'following') {
      return posts.filter((p) => !p.replyTo)
    }
    return posts.filter((p) => !p.replyTo)
  })()

  const ranked = rankAndFilterPosts(boardPosts, { upvotes, downvotes }, { sort, holdersOnly })

  const activeBoard = channel.kind === 'board' ? channel.slug : null

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Header */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'rgba(6,6,7,0.92)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', paddingTop: 'var(--safe-top)' }}>
        <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 16, paddingRight: 16, height: 44 }}>
          <span style={{ fontSize: 18, fontWeight: 700, color: '#fff', letterSpacing: -0.3 }}>yuso</span>
          <div style={{ flex: 1 }} />
          <button onClick={refresh} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6 }}>
            <RefreshCw size={18} color={C.secondary} className={refreshing ? 'spin' : ''} />
          </button>
          <button
            onClick={() => setComposing(true)}
            style={{ background: '#fff', border: 'none', borderRadius: 20, padding: '5px 14px', fontSize: 13.5, fontWeight: 600, color: '#000', cursor: 'pointer', marginLeft: 8 }}
          >
            Post
          </button>
        </div>

        {/* Board tabs */}
        <div style={{ display: 'flex', overflowX: 'auto', scrollbarWidth: 'none', borderBottom: `1px solid ${C.divider}` }}>
          <div style={{ display: 'flex', padding: '0 12px', gap: 2, minWidth: 'max-content' }}>
            {/* Feed tabs */}
            {(['hot', 'new'] as const).map((id) => {
              const active = channel.kind === 'feed' && channel.id === id
              return (
                <button
                  key={id}
                  onClick={() => { setChannel({ kind: 'feed', id }); setSort(id) }}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer',
                    padding: '8px 10px',
                    fontSize: 13.5,
                    fontWeight: active ? 700 : 400,
                    color: active ? '#fff' : C.secondary,
                    borderBottom: active ? '2px solid #fff' : '2px solid transparent',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {id === 'hot' ? 'Hot' : 'New'}
                </button>
              )
            })}

            <div style={{ width: 1, background: C.divider, margin: '8px 4px' }} />

            {/* Board tabs */}
            {CURATED_BOARDS.map((board) => {
              const active = channel.kind === 'board' && channel.slug === board.slug
              const color = BOARD_COLORS[board.slug] ?? C.secondary
              return (
                <button
                  key={board.slug}
                  onClick={() => setChannel({ kind: 'board', slug: board.slug })}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer',
                    padding: '8px 10px',
                    fontSize: 13.5,
                    fontWeight: active ? 700 : 400,
                    color: active ? color : C.secondary,
                    borderBottom: active ? `2px solid ${color}` : '2px solid transparent',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {board.title}
                </button>
              )
            })}
          </div>
        </div>

        <FeedControlBar sort={sort} holdersOnly={holdersOnly} onSortChange={setSort} onHoldersOnlyChange={setHoldersOnly} />
      </div>

      {/* Feed */}
      {loading && ranked.length === 0 ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
          <div className="spin" style={{ width: 24, height: 24, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : ranked.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No posts yet.</div>
      ) : (
        <div>
          {ranked.map((post) => (
            <PostCard
              key={post.no}
              post={post}
              showMarket
              onSelectBoard={(slug) => setChannel({ kind: 'board', slug })}
            />
          ))}
        </div>
      )}

      {composing && (
        <PostComposer boardSlug={activeBoard ?? 'misc'} onClose={() => setComposing(false)} />
      )}
    </div>
  )
}
