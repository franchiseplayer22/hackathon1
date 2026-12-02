import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { C } from '@/constants/tokens'
import { CURATED_BOARDS } from '@/constants/boards'
import type { ForumThread } from '@/constants/models'
import PostCard from '@/components/PostCard'
import PostComposer from '@/components/PostComposer'
import { useFeedStore } from '@/stores/useFeedStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { rankAndFilterPosts } from '@/lib/ranking'

type Channel =
  | { kind: 'feed'; id: 'foryou' | 'tracked' }
  | { kind: 'board'; slug: string }

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export default function HomeView() {
  const [channel, setChannel] = useState<Channel>({ kind: 'feed', id: 'foryou' })
  const [composing, setComposing] = useState(false)

  const posts = useFeedStore((s) => s.posts)
  const loading = useFeedStore((s) => s.loading)
  const load = useFeedStore((s) => s.load)
  const upvotes = useVoteStore((s) => s.upvotes)
  const downvotes = useVoteStore((s) => s.downvotes)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)

  useEffect(() => { load({ sort: 'hot', holdersOnly: false }) }, [])

  useEffect(() => {
    const keys = posts.map((p) => `post:${p.no}`)
    if (keys.length) loadVotes(keys, username)
  }, [posts.length])

  const boardPosts = (() => {
    if (channel.kind === 'board') {
      return posts.filter((p) => p.threadSlug === channel.slug && !p.replyTo)
    }
    return posts.filter((p) => !p.replyTo)
  })()

  const ranked = rankAndFilterPosts(boardPosts, { upvotes, downvotes }, { sort: 'hot', holdersOnly: false })

  const activeBoard = channel.kind === 'board' ? channel.slug : null

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Top rail — matches iOS: For you ▾ | Tracked | #Politics | #Crypto … */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 10,
        backgroundColor: 'rgba(6,6,7,0.95)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        paddingTop: 'var(--safe-top)',
      }}>
        <div style={{
          display: 'flex', overflowX: 'auto', scrollbarWidth: 'none',
          borderBottom: `1px solid ${C.divider}`,
          paddingLeft: 4, paddingRight: 4,
        }}>
          {/* For you tab */}
          <button
            onClick={() => setChannel({ kind: 'feed', id: 'foryou' })}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: '12px 10px',
              display: 'flex', alignItems: 'center', gap: 3,
              borderBottom: channel.kind === 'feed' && channel.id === 'foryou'
                ? '2px solid #fff'
                : '2px solid transparent',
              flexShrink: 0,
            }}
          >
            <span style={{
              fontSize: 15, fontWeight: channel.kind === 'feed' && channel.id === 'foryou' ? 700 : 400,
              color: channel.kind === 'feed' && channel.id === 'foryou' ? '#fff' : C.secondary,
              whiteSpace: 'nowrap',
            }}>
              For you
            </span>
            <ChevronDown
              size={13}
              color={channel.kind === 'feed' && channel.id === 'foryou' ? '#fff' : C.secondary}
            />
          </button>

          {/* Tracked tab */}
          <button
            onClick={() => setChannel({ kind: 'feed', id: 'tracked' })}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: '12px 10px',
              borderBottom: channel.kind === 'feed' && channel.id === 'tracked'
                ? '2px solid #fff'
                : '2px solid transparent',
              flexShrink: 0,
            }}
          >
            <span style={{
              fontSize: 15, fontWeight: channel.kind === 'feed' && channel.id === 'tracked' ? 700 : 400,
              color: channel.kind === 'feed' && channel.id === 'tracked' ? '#fff' : C.secondary,
              whiteSpace: 'nowrap',
            }}>
              Tracked
            </span>
          </button>

          {/* Board tabs */}
          {CURATED_BOARDS.map((board) => {
            const active = channel.kind === 'board' && channel.slug === board.slug
            const label = `#${capitalize(board.slug)}`
            return (
              <button
                key={board.slug}
                onClick={() => setChannel({ kind: 'board', slug: board.slug })}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  padding: '12px 10px',
                  borderBottom: active ? '2px solid #fff' : '2px solid transparent',
                  flexShrink: 0,
                }}
              >
                <span style={{
                  fontSize: 15, fontWeight: active ? 700 : 400,
                  color: active ? '#fff' : C.secondary,
                  whiteSpace: 'nowrap',
                }}>
                  {label}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Feed */}
      {loading && ranked.length === 0 ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
          <div className="spin" style={{ width: 24, height: 24, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : channel.kind === 'feed' && channel.id === 'tracked' ? (
        <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>
          Follow people to see their calls here.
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
