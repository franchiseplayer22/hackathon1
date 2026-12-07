import { Fragment, useState, useEffect, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronDown, Plus, Hash } from 'lucide-react'
import { C } from '@/constants/tokens'
import { CURATED_BOARDS } from '@/constants/boards'
import PostCard from '@/components/PostCard'
import { useFeedStore } from '@/stores/useFeedStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFollowStore } from '@/stores/useFollowStore'
import { rankAndFilterPosts } from '@/lib/ranking'
import { postHasPosition } from '@/lib/postGate'
import { useIsDesktop, useIsCompactSidebar } from '@/lib/useIsDesktop'
import { useComposerStore } from '@/stores/useComposerStore'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import MadLibCard from '@/madlib/MadLibCard'
import { useMadlibStore } from '@/madlib/useMadlibStore'

type Channel =
  | { kind: 'feed'; id: 'foryou' | 'tracked' }
  | { kind: 'board'; slug: string }

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export default function HomeView() {
  const isDesktop = useIsDesktop()
  const isCompactSidebar = useIsCompactSidebar()
  const showTopBoardTabs = !isDesktop || isCompactSidebar
  const [params, setParams] = useSearchParams()
  const boardParam = params.get('board')
  const [feedId, setFeedId] = useState<'foryou' | 'tracked'>('foryou')
  const channel: Channel = boardParam ? { kind: 'board', slug: boardParam } : { kind: 'feed', id: feedId }
  const setChannel = (c: Channel) => {
    if (c.kind === 'board') setParams({ board: c.slug })
    else { setFeedId(c.id); setParams({}) }
  }
  const showComposer = useComposerStore((s) => s.show)

  const posts = useFeedStore((s) => s.posts)
  const loading = useFeedStore((s) => s.loading)
  const load = useFeedStore((s) => s.load)
  const upvotes = useVoteStore((s) => s.upvotes)
  const downvotes = useVoteStore((s) => s.downvotes)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)
  const followingMap = useFollowStore((s) => s.followingMap)

  useEffect(() => { load({ sort: 'hot', holdersOnly: false }) }, [])

  // Mad Lib markets (hackathon feature): interleaved into the For you feed.
  const madlibMarkets = useMadlibStore((s) => s.markets)
  const refreshMadlib = useMadlibStore((s) => s.refresh)
  const madlibOwner = useActiveSolanaWallet()?.address ?? null
  useEffect(() => {
    refreshMadlib(madlibOwner)
    const id = setInterval(() => refreshMadlib(madlibOwner), 20_000)
    return () => clearInterval(id)
  }, [madlibOwner])

  useEffect(() => {
    const keys = posts.map((p) => `post:${p.no}`)
    if (keys.length) loadVotes(keys, username)
  }, [posts.length, username])

  const trackedHandles = useMemo(() => {
    if (!username) return new Set<string>()
    const prefix = `${username.trim().toLowerCase()}::`
    const out = new Set<string>()
    for (const [key, isFollowing] of Object.entries(followingMap)) {
      if (isFollowing && key.startsWith(prefix)) out.add(key.slice(prefix.length))
    }
    return out
  }, [followingMap, username])

  // No position, no post: only position-backed posts reach the feed.
  const boardPosts = posts.filter((p) => {
    if (p.replyTo || !postHasPosition(p)) return false
    if (channel.kind === 'board') return p.threadSlug === channel.slug
    if (channel.kind === 'feed' && channel.id === 'tracked') {
      return trackedHandles.has((p.posterId ?? '').trim().toLowerCase())
    }
    return true
  })

  const ranked = rankAndFilterPosts(boardPosts, { upvotes, downvotes }, { sort: 'hot', holdersOnly: false })
  const showMadlib = channel.kind === 'feed' && channel.id === 'foryou'
  // Open markets first (newest first), then settled ones; one market after every 3 posts.
  const madlibFeed = showMadlib
    ? [...madlibMarkets].sort((a, b) => (a.status === b.status ? b.createdAt - a.createdAt : a.status === 'open' ? -1 : 1))
    : []
  const MADLIB_EVERY = 3

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Top rail — matches iOS: For you ▾ | Tracked | #Politics | #Crypto … */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 10,
        backgroundColor: 'rgba(6,6,7,0.95)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        paddingTop: isDesktop ? 12 : 'var(--safe-top)',
      }}>
        {isDesktop && channel.kind === 'board' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px 14px', borderBottom: `1px solid ${C.divider}` }}>
            <div style={{ width: 44, height: 44, borderRadius: 22, background: '#1C1C22', border: '1px solid #2A2A32', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Hash size={20} color="#EDEDF0" />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#fff', letterSpacing: -0.4 }}>#{channel.slug}</div>
              <div style={{ fontSize: 12.5, color: C.secondary }}>{ranked.length} position-backed posts</div>
            </div>
            <button
              onClick={() => showComposer(channel.slug)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, height: 36, padding: '0 16px', borderRadius: 999, background: '#fff', color: '#000', border: 'none', fontWeight: 700, fontSize: 13.5, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              <Plus size={16} /> Post
            </button>
          </div>
        )}
        {!(isDesktop && !isCompactSidebar && channel.kind === 'board') && <div style={{
          display: 'flex', alignItems: 'center',
          borderBottom: `1px solid ${C.divider}`,
        }}>
        <div style={{
          display: 'flex', overflowX: 'auto', scrollbarWidth: 'none', flex: 1, minWidth: 0,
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

          {/* Board tabs (wide desktop uses the left sidebar; compact/mobile uses top rail) */}
          {showTopBoardTabs && CURATED_BOARDS.map((board) => {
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
        </div>}
      </div>

      {/* Feed */}
      {loading && ranked.length === 0 ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
          <div className="spin" style={{ width: 24, height: 24, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : channel.kind === 'feed' && channel.id === 'tracked' && ranked.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>
          Track traders from their profile to see their calls here.
        </div>
      ) : ranked.length === 0 && madlibFeed.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No posts yet.</div>
      ) : (
        <div style={isDesktop ? { paddingTop: 8 } : undefined}>
          {ranked.map((post, i) => (
            <Fragment key={post.no}>
              {i % MADLIB_EVERY === 0 && madlibFeed[i / MADLIB_EVERY] && (
                <MadLibCard market={madlibFeed[i / MADLIB_EVERY]} />
              )}
              {isDesktop && i > 0 && <div className="post-sep" />}
              <PostCard
                post={post}
                showMarket
                onSelectBoard={(slug) => setChannel({ kind: 'board', slug })}
              />
            </Fragment>
          ))}
          {madlibFeed.slice(Math.ceil(ranked.length / MADLIB_EVERY)).map((m) => (
            <MadLibCard key={m.address} market={m} />
          ))}
        </div>
      )}

      {/* Mobile compose trigger (desktop uses the header Create button) */}
      {!isDesktop && (
        <button
          onClick={() => showComposer(channel.kind === 'board' ? channel.slug : 'crypto')}
          className="pressable"
          aria-label="New call"
          style={{
            position: 'fixed',
            bottom: 'calc(84px + var(--safe-bottom))',
            right: 'max(18px, calc(50% - 215px + 18px))',
            width: 48,
            height: 48,
            borderRadius: '50%',
            backgroundColor: '#FFFFFF',
            color: '#000000',
            border: 'none',
            boxShadow: '0 4px 16px rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            zIndex: 18,
          }}
        >
          <Plus size={22} strokeWidth={2.5} color="#000" />
        </button>
      )}
    </div>
  )
}
