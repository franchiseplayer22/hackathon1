import { useState, useRef, useEffect } from 'react'
import { X, Send } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import { canPost } from '@/lib/postGate'
import { resolveHandle } from '@/lib/handles'

interface Props {
  parent: Post
  onClose: () => void
}

export default function ReplyComposer({ parent, onClose }: Props) {
  const isDesktop = useIsDesktop()
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const username = useAuthStore((s) => s.username)
  const addReply = useFeedStore((s) => s.addReply)
  const openNotionalUsd = usePositionStore((s) => s.openNotionalUsd)
  const positions = usePositionStore((s) => s.positions)
  const hasOpenPos = canPost(openNotionalUsd)

  useEffect(() => { textRef.current?.focus() }, [])

  async function handleSubmit() {
    const clean = body.trim()
    if (!clean || !username || submitting) return
    setSubmitting(true)
    const parentCoin = parent.jupPosition?.coin?.toUpperCase()
    const matchingPos =
      (parentCoin ? positions.find((p) => p.coin.toUpperCase() === parentCoin) : undefined) ??
      positions[0]

    const reply: Post = {
      no: Date.now(),
      threadSlug: parent.threadSlug,
      posterId: username,
      createdAt: new Date().toISOString(),
      body: clean,
      replyCount: 0,
      repostCount: 0,
      replyTo: parent.no,
      hasPosition: hasOpenPos || Boolean(matchingPos),
    }
    await addReply(parent.no, reply)
    setSubmitting(false)
    onClose()
  }

  return (
    <div className={isDesktop ? 'modal-center-overlay' : 'modal-overlay'} onClick={onClose}>
      <div
        className="bottom-sheet"
        style={{
          width: '100%',
          maxWidth: isDesktop ? 480 : 430,
          borderRadius: isDesktop ? 16 : undefined,
          border: isDesktop ? `1px solid ${C.divider}` : undefined,
          padding: isDesktop ? '16px 18px 18px' : '16px 16px calc(16px + var(--safe-bottom))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 14, color: C.secondary }}>
            Replying to <span style={{ color: C.text }}>@{resolveHandle(parent.posterId)}</span>
          </span>
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer' }}>
            <X size={20} color={C.secondary} />
          </button>
        </div>

        {hasOpenPos && (
          <div style={{ fontSize: 11.5, color: '#00C805', marginBottom: 8 }}>
            Open position verified · your reply sorts to the top
          </div>
        )}

        <textarea
          ref={textRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a reply..."
          rows={4}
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
            {submitting
              ? <div className="spin" style={{ width: 14, height: 14, border: '2px solid #000', borderTopColor: 'transparent', borderRadius: '50%' }} />
              : <Send size={14} />}
            Reply
          </button>
        </div>
      </div>
    </div>
  )
}
