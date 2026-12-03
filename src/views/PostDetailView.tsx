import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, MessageCircle } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import PostCard from '@/components/PostCard'
import ReplyComposer from '@/components/ReplyComposer'
import { useFeedStore } from '@/stores/useFeedStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { postHasVerifiedPosition } from '@/lib/ranking'

export default function PostDetailView() {
  const { no } = useParams<{ no: string }>()
  const navigate = useNavigate()
  const postNo = Number(no)

  const posts = useFeedStore((s) => s.posts)
  const fetchReplies = useFeedStore((s) => s.fetchRepliesForPost)
  const getReplies = useFeedStore((s) => s.getRepliesFor)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)
  const [replyOpen, setReplyOpen] = useState(false)

  const post = posts.find((p) => p.no === postNo)

  useEffect(() => {
    if (!postNo) return
    fetchReplies(postNo)
  }, [postNo])

  useEffect(() => {
    if (!post) return
    const keys = [`post:${postNo}`, ...getReplies(postNo).map((r) => `post:${r.no}`)]
    loadVotes(keys, username)
  }, [postNo, post])

  // Anyone can comment; commenters with open positions sort to the top
  const replies = getReplies(postNo).sort((a, b) => {
    const aHolder = postHasVerifiedPosition(a) || Boolean(a.jupPosition?.isOpen || a.predPosition?.isOpen) ? 1 : 0
    const bHolder = postHasVerifiedPosition(b) || Boolean(b.jupPosition?.isOpen || b.predPosition?.isOpen) ? 1 : 0
    if (bHolder !== aHolder) return bHolder - aHolder
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  })

  if (!post) {
    return (
      <div style={{ minHeight: '100%', backgroundColor: C.screen, padding: 32, textAlign: 'center' }}>
        <div style={{ color: C.secondary, fontSize: 14 }}>Post not found.</div>
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Header */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: C.header, paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '10px 16px', gap: 12 }}>
          <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <ArrowLeft size={22} color='#fff' />
          </button>
          <span style={{ fontSize: 17, fontWeight: 600, color: '#fff' }}>Post</span>
        </div>
      </div>

      {/* Root post */}
      <PostCard post={post} showMarket />

      {/* Replies */}
      {replies.length > 0 && (
        <div style={{ borderTop: `4px solid ${C.divider}` }}>
          {replies.map((reply) => (
            <PostCard key={reply.no} post={reply} showMarket={false} />
          ))}
        </div>
      )}

      {/* Reply button */}
      <div style={{ padding: '12px 16px', borderTop: `1px solid ${C.divider}` }}>
        <button
          onClick={() => setReplyOpen(true)}
          style={{
            display: 'flex', alignItems: 'center', gap: 10,
            width: '100%', backgroundColor: '#1C1C1E', border: `1px solid ${C.divider}`,
            borderRadius: 20, padding: '10px 16px', cursor: 'pointer',
          }}
        >
          <MessageCircle size={16} color={C.secondary} />
          <span style={{ fontSize: 14, color: C.secondary }}>Write a reply…</span>
        </button>
      </div>

      {replyOpen && <ReplyComposer parent={post} onClose={() => setReplyOpen(false)} />}
    </div>
  )
}
