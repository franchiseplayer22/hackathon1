import { useState } from 'react'
import { X, Send, Lock } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { usePositionStore, isLivePred } from '@/stores/usePositionStore'
import { fetchMarketRef, fmtCents } from '@/lib/jupPredict'
import { CURATED_BOARDS } from '@/constants/boards'
import { MIN_POSITION_USD, canPost } from '@/lib/postGate'
import { useIsDesktop } from '@/lib/useIsDesktop'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import MadLibComposer from '@/madlib/MadLibComposer'

interface Props {
  boardSlug?: string
  onClose: () => void
}

export default function PostComposer({ boardSlug: initialBoard, onClose }: Props) {
  const isDesktop = useIsDesktop()
  const [body, setBody] = useState('')
  const [board, setBoard] = useState(initialBoard ?? 'misc')
  const [submitting, setSubmitting] = useState(false)
  // Hackathon feature: compose a Mad Lib market instead of a post.
  const [mode, setMode] = useState<'post' | 'market'>('post')
  const username = useAuthStore((s) => s.username)
  const addPost = useFeedStore((s) => s.addPost)
  const openNotionalUsd = usePositionStore((s) => s.openNotionalUsd)
  const positions = usePositionStore((s) => s.positions)
  const walletAddress = usePositionStore((s) => s.walletAddress)
  const unlocked = canPost(openNotionalUsd)
  const predPositions = usePositionStore((s) => s.predPositions)
  const sortedPositions = [...positions].sort((a, b) => b.sizeUsd - a.sizeUsd)
  const livePreds = predPositions.filter(isLivePred).sort((a, b) => b.valueUsd - a.valueUsd)
  // Attach the biggest position by default; null = keep it in the background.
  const [attachKey, setAttachKey] = useState<string | null>(sortedPositions[0]?.pubkey ?? livePreds[0]?.pubkey ?? null)
  const attached = sortedPositions.find((p) => p.pubkey === attachKey) ?? null
  const attachedPred = livePreds.find((p) => p.pubkey === attachKey) ?? null
  const ready = unlocked && !!username && body.trim().length > 0 && !submitting

  async function handleSubmit() {
    const clean = body.trim()
    if (!ready) return
    setSubmitting(true)
    const market = attachedPred ? await fetchMarketRef(attachedPred.marketId).catch(() => undefined) : undefined
    const post: Post = {
      no: Date.now(),
      threadSlug: board,
      posterId: username!,
      createdAt: new Date().toISOString(),
      body: clean,
      replyCount: 0,
      repostCount: 0,
      hasPosition: true,
      ...(attached ? {
        pnl: attached.pnlUsd,
        jupPosition: {
          coin: attached.coin,
          side: attached.side,
          leverage: Math.round(attached.leverage * 10) / 10,
          entryPx: attached.entryPx,
          sz: attached.entryPx > 0 ? attached.sizeUsd / attached.entryPx : 0,
          pnl: attached.pnlUsd,
          isOpen: true,
          liqPx: attached.liqPx ?? undefined,
          positionPubkey: attached.pubkey || undefined,
        },
      } : {}),
      ...(attachedPred ? {
        pnl: attachedPred.pnlUsd,
        market,
        predPosition: {
          kind: 'pred' as const,
          marketId: attachedPred.marketId,
          isYes: attachedPred.isYes,
          avgPx: attachedPred.avgPx,
          contracts: attachedPred.contracts,
          markPx: attachedPred.markPx ?? attachedPred.avgPx,
          pnl: attachedPred.pnlUsd,
          isOpen: true,
          positionPubkey: attachedPred.pubkey || undefined,
        },
      } : {}),
    }
    await addPost(post)
    setSubmitting(false)
    onClose()
  }

  const openTrade = useTradeSheetStore((s) => s.open)
  const goTrade = (side: 'long' | 'short') => {
    onClose()
    openTrade({ coin: 'SOL', side, leverage: 5 })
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
          <div style={{ display: 'flex', padding: 3, borderRadius: 999, background: '#0E0E10', border: `1px solid ${C.divider}` }}>
            {(['post', 'market'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                style={{
                  border: 'none', cursor: 'pointer', borderRadius: 999, padding: '6px 14px', fontSize: 13.5, fontWeight: 600,
                  fontFamily: 'inherit', background: mode === m ? '#fff' : 'transparent', color: mode === m ? '#000' : C.secondary,
                }}
              >
                {m === 'post' ? 'Post' : 'Mad Lib market'}
              </button>
            ))}
          </div>
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer' }}>
            <X size={20} color={C.secondary} />
          </button>
        </div>

        {mode === 'market' ? (
          <MadLibComposer onClose={onClose} />
        ) : !unlocked ? (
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
              You need at least ${MIN_POSITION_USD} in open Jupiter perps or prediction bets to post.
              <br />{walletAddress
                ? <>Your open size: ${openNotionalUsd.toFixed(2)}</>
                : 'Connect a Solana wallet so we can see your positions.'}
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

            {/* Position attach */}
            <div style={{ fontSize: 11.5, color: C.secondary, textTransform: 'uppercase', letterSpacing: 1, margin: '4px 0 6px' }}>Attach position</div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
              {sortedPositions.map((p) => {
                const on = attachKey === p.pubkey
                return (
                  <button
                    key={p.pubkey}
                    onClick={() => setAttachKey(p.pubkey)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6,
                      background: on ? 'rgba(255,255,255,0.12)' : 'transparent',
                      border: `1px solid ${on ? '#fff6' : C.divider}`,
                      borderRadius: 10, padding: '6px 10px', cursor: 'pointer', fontFamily: 'inherit',
                    }}
                  >
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: '#fff' }}>{p.coin}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: p.side === 'long' ? '#00C805' : '#EB2E2B' }}>
                      {p.leverage.toFixed(1)}× {p.side}
                    </span>
                    <span style={{ fontSize: 12, color: C.secondary }}>${Math.round(p.sizeUsd).toLocaleString('en-US')}</span>
                  </button>
                )
              })}
              {livePreds.map((p) => {
                const on = attachKey === p.pubkey
                return (
                  <button
                    key={p.pubkey}
                    onClick={() => setAttachKey(p.pubkey)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6, maxWidth: '100%',
                      background: on ? 'rgba(255,255,255,0.12)' : 'transparent',
                      border: `1px solid ${on ? '#fff6' : C.divider}`,
                      borderRadius: 10, padding: '6px 10px', cursor: 'pointer', fontFamily: 'inherit',
                    }}
                  >
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: p.isYes ? '#15994E' : '#C93B44', flexShrink: 0 }}>
                      {p.isYes ? 'Yes' : 'No'} {fmtCents(p.avgPx)}
                    </span>
                    <span style={{ fontSize: 12.5, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}>
                      {p.title || p.eventTitle || p.marketId}
                    </span>
                    <span style={{ fontSize: 12, color: C.secondary, flexShrink: 0 }}>${Math.round(p.valueUsd || p.costUsd).toLocaleString('en-US')}</span>
                  </button>
                )
              })}
              <button
                onClick={() => setAttachKey(null)}
                style={{
                  background: attachKey === null ? 'rgba(255,255,255,0.12)' : 'transparent',
                  border: `1px solid ${attachKey === null ? '#fff6' : C.divider}`,
                  borderRadius: 10, padding: '6px 10px', cursor: 'pointer',
                  fontSize: 12.5, color: attachKey === null ? '#fff' : C.secondary, fontFamily: 'inherit',
                }}
              >
                Keep in background
              </button>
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
