import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, Send, Lock } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { CURATED_BOARDS } from '@/constants/boards'
import { MIN_POSITION_USD, canPost } from '@/lib/postGate'
import { useIsDesktop } from '@/lib/useIsDesktop'

interface Props {
  boardSlug?: string
  onClose: () => void
}

export default function PostComposer({ boardSlug: initialBoard, onClose }: Props) {
  const navigate = useNavigate()
  const isDesktop = useIsDesktop()
  const [body, setBody] = useState('')
  const [board, setBoard] = useState(initialBoard ?? 'misc')
  const [submitting, setSubmitting] = useState(false)
  const username = useAuthStore((s) => s.username)
  const addPost = useFeedStore((s) => s.addPost)
  const openNotionalUsd = usePositionStore((s) => s.openNotionalUsd)
  const unlocked = canPost(openNotionalUsd)
  const ready = unlocked && !!username && body.trim().length > 0 && !submitting

  async function handleSubmit() {
    const clean = body.trim()
    if (!ready) return
    setSubmitting(true)
    const post: Post = {
      no: Date.now(),
      threadSlug: board,
      posterId: username!,
      createdAt: new Date().toISOString(),
      body: clean,
      replyCount: 0,
      repostCount: 0,
      hasPosition: true,
    }
    await addPost(post)
    setSubmitting(false)
    onClose()
  }

  const goTrade = (side: 'long' | 'short') => {
    onClose()
    navigate(`/market/jup-sol?side=${side}`)
  }

  return (
    <div className={isDesktop ? 'modal-center-overlay' : 'modal-overlay'} onClick={onClose}>
      <div
        className="bottom-sheet"
        style={isDesktop
          ? { width: 600, maxWidth: 'calc(100vw - 32px)', padding: 20, borderRadius: 18, border: `1px solid ${C.divider}` }
          : { width: '100%', maxWidth: 430, padding: '16px 16px calc(16px + var(--safe-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 16, fontWeight: 600, color: '#fff' }}>New post</span>
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer' }}>
            <X size={20} color={C.secondary} />
          </button>
        </div>

        {!unlocked ? (
          <div style={{ textAlign: 'center', padding: '18px 8px 6px' }}>
            <div style={{
              width: 48, height: 48, borderRadius: 24, margin: '0 auto 12px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              backgroundColor: '#1A1A20', border: '1px solid #2A2A34',
            }}>
              <Lock size={20} color="#EDEDF0" />
            </div>
            <div style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>Skin in the game required</div>
            <div style={{ fontSize: 13.5, color: C.secondary, marginTop: 6, lineHeight: '19px' }}>
              You need an open Jupiter perp of at least ${MIN_POSITION_USD} to post.
              <br />Your open size: ${openNotionalUsd.toFixed(2)}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
              <button onClick={() => goTrade('long')} className="pill-btn pill-long">Long SOL</button>
              <button onClick={() => goTrade('short')} className="pill-btn pill-short">Short SOL</button>
            </div>
          </div>
        ) : (
          <>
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
              rows={isDesktop ? 6 : 5}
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
                disabled={!ready}
                style={{
                  background: ready ? '#fff' : '#333',
                  color: ready ? '#000' : C.secondary,
                  border: 'none',
                  borderRadius: 20,
                  padding: '8px 20px',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: ready ? 'pointer' : 'not-allowed',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {submitting ? <div className="spin" style={{ width: 14, height: 14, border: '2px solid #000', borderTopColor: 'transparent', borderRadius: '50%' }} /> : <Send size={14} />}
                Post
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
