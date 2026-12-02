import { useState, useRef } from 'react'
import { X, Send, Image as ImageIcon, ChevronDown } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { CURATED_BOARDS } from '@/constants/boards'

interface Props {
  boardSlug?: string
  onClose: () => void
}

export default function PostComposer({ boardSlug: initialBoard, onClose }: Props) {
  const [body, setBody] = useState('')
  const [board, setBoard] = useState(initialBoard ?? 'misc')
  const [submitting, setSubmitting] = useState(false)
  const username = useAuthStore((s) => s.username)
  const addPost = useFeedStore((s) => s.addPost)

  async function handleSubmit() {
    const clean = body.trim()
    if (!clean || !username || submitting) return
    setSubmitting(true)
    const post: Post = {
      no: Date.now(),
      threadSlug: board,
      posterId: username,
      createdAt: new Date().toISOString(),
      body: clean,
      replyCount: 0,
      repostCount: 0,
    }
    await addPost(post)
    setSubmitting(false)
    onClose()
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="bottom-sheet"
        style={{ width: '100%', maxWidth: 430, padding: '16px 16px calc(16px + var(--safe-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 16, fontWeight: 600, color: '#fff' }}>New post</span>
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer' }}>
            <X size={20} color={C.secondary} />
          </button>
        </div>

        {/* Board selector */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
          {CURATED_BOARDS.map((b) => (
            <button
              key={b.slug}
              onClick={() => setBoard(b.slug)}
              style={{
                background: board === b.slug ? 'rgba(255,255,255,0.15)' : 'transparent',
                border: `1px solid ${board === b.slug ? '#fff4' : C.divider}`,
                borderRadius: 20,
                padding: '4px 10px',
                fontSize: 12.5,
                color: board === b.slug ? '#fff' : C.secondary,
                cursor: 'pointer',
              }}
            >
              {b.title}
            </button>
          ))}
        </div>

        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="What's your call?"
          rows={5}
          style={{
            width: '100%',
            background: 'transparent',
            border: `1px solid ${C.divider}`,
            borderRadius: 10,
            padding: '10px 12px',
            fontSize: 14.5,
            color: '#fff',
            resize: 'none',
            fontFamily: 'inherit',
            outline: 'none',
          }}
        />

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
          <button
            onClick={handleSubmit}
            disabled={!body.trim() || submitting || !username}
            style={{
              background: body.trim() && username ? '#fff' : '#333',
              color: body.trim() && username ? '#000' : C.secondary,
              border: 'none',
              borderRadius: 20,
              padding: '8px 20px',
              fontSize: 14,
              fontWeight: 600,
              cursor: body.trim() && username ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {submitting ? <div className="spin" style={{ width: 14, height: 14, border: '2px solid #000', borderTopColor: 'transparent', borderRadius: '50%' }} /> : <Send size={14} />}
            Post
          </button>
        </div>
      </div>
    </div>
  )
}
