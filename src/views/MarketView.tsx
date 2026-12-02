import { useEffect, useState, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Share2 } from 'lucide-react'
import { VersionedTransaction } from '@solana/web3.js'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import PostCard from '@/components/PostCard'
import FeedControlBar from '@/components/FeedControlBar'
import ReplyComposer from '@/components/ReplyComposer'
import { useFeedStore } from '@/stores/useFeedStore'
import { useVoteStore } from '@/stores/useVoteStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { usePredictSheetStore } from '@/stores/usePredictSheetStore'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import {
  buildClaim, buildClosePosition, executePredTx, fetchEvent, fetchMarket, fmtCents,
  isJupMarketId, sendSignedToRpc, yesProbability,
  type PredEvent, type PredMarket, type PredPosition,
} from '@/lib/jupPredict'
import { rankAndFilterPosts } from '@/lib/ranking'

const YES = '#15994E'
const NO = '#C93B44'
const GEIST = "'Geist', system-ui, sans-serif"

type MarketTab = 'Feed' | 'Info'

function fmtUsd(v: number): string {
  const abs = Math.abs(v)
  return `${v < 0 ? '-' : ''}$${abs >= 1000 ? Math.round(abs).toLocaleString('en-US') : abs.toFixed(2)}`
}

function fmtVol(v: number): string {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}k`
  return `$${Math.round(v)}`
}

export default function MarketView() {
  const { slug = '' } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const [market, setMarket] = useState<PredMarket | null>(null)
  const [event, setEvent] = useState<PredEvent | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState<MarketTab>('Feed')
  const [sort, setSort] = useState<'hot' | 'new'>('hot')
  const [holdersOnly, setHoldersOnly] = useState(false)
  const [replyTarget, setReplyTarget] = useState<Post | null>(null)

  const posts = useFeedStore((s) => s.posts)
  const fetchMarketPosts = useFeedStore((s) => s.fetchMarketPosts)
  const upvotes = useVoteStore((s) => s.upvotes)
  const downvotes = useVoteStore((s) => s.downvotes)
  const loadVotes = useVoteStore((s) => s.loadVotes)
  const username = useAuthStore((s) => s.username)
  const openBet = usePredictSheetStore((s) => s.open)
  const predPositions = usePositionStore((s) => s.predPositions)
  const myPositions = predPositions.filter((p) => p.marketId === slug && p.contracts > 0 && !p.claimed)

  const isJup = isJupMarketId(slug)
  const loading = isJup && !market && !loadError

  useEffect(() => {
    setMarket(null); setEvent(null); setLoadError(null)
    fetchMarketPosts([slug])
    if (!isJup) return
    const ctrl = new AbortController()
    const load = () => fetchMarket(slug, ctrl.signal)
      .then((m) => {
        setMarket(m)
        if (m.eventId) fetchEvent(m.eventId).then(setEvent).catch(() => {})
      })
      .catch((e) => { if (!ctrl.signal.aborted) setLoadError(e instanceof Error ? e.message : 'Market unavailable') })
    load()
    const id = setInterval(load, 15_000)
    return () => { ctrl.abort(); clearInterval(id) }
  }, [slug])

  const marketPosts = useMemo(() =>
    posts.filter((p) => p.market?.slug === slug && !p.replyTo),
    [posts, slug]
  )
  const ranked = rankAndFilterPosts(marketPosts, { upvotes, downvotes }, { sort, holdersOnly })

  useEffect(() => {
    const keys = ranked.map((p) => `post:${p.no}`)
    if (keys.length) loadVotes(keys, username)
  }, [ranked.length])

  const multi = !!event && event.markets.length > 1
  const siblings = multi
    ? [...event!.markets].filter((m) => m.status === 'open').sort((a, b) => yesProbability(b) - yesProbability(a))
    : []
  const title = event?.title || market?.title || slug
  const outcomes = market?.outcomes ?? ['Yes', 'No']
  const prob = market ? yesProbability(market) : 0.5
  const resolved = market?.result
  const open = market?.status === 'open'

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Header */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'rgba(6,6,7,0.95)', backdropFilter: 'blur(12px)', paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '10px 16px', gap: 12 }}>
          <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <ArrowLeft size={22} color='#fff' />
          </button>
          <span style={{ fontSize: 15, fontWeight: 600, color: '#fff', flex: 1 }} className="line-clamp-1">{title}</span>
          <button onClick={() => navigator.share?.({ url: window.location.href }).catch(() => {})} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6 }}>
            <Share2 size={18} color={C.secondary} />
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 60 }}>
          <div className="spin" style={{ width: 28, height: 28, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : (
        <>
          {market ? (
            <div style={{ padding: '16px 16px 12px' }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                {(market.imageUrl || event?.imageUrl) && (
                  <img src={market.imageUrl || event?.imageUrl || ''} alt="" style={{ width: 48, height: 48, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600, color: '#fff', lineHeight: '21px' }}>{title}</div>
                  {multi && <div style={{ fontSize: 14, color: C.secondary, marginTop: 3 }}>{market.title}</div>}
                </div>
              </div>

              {resolved ? (
                <div style={{ display: 'inline-flex', marginTop: 12, backgroundColor: 'rgba(0,200,5,0.12)', borderRadius: 8, padding: '4px 10px', border: '1px solid rgba(0,200,5,0.3)' }}>
                  <span style={{ fontSize: 13, color: '#00C805', fontWeight: 600 }}>Resolved: {resolved === 'yes' ? outcomes[0] : outcomes[1]}</span>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 12 }}>
                    <span style={{ fontSize: 28, fontWeight: 800, color: prob >= 0.5 ? YES : NO, fontFamily: GEIST }}>{Math.round(prob * 100)}%</span>
                    <span style={{ fontSize: 14, color: C.secondary }}>chance {outcomes[0]}</span>
                  </div>
                  {open && (
                    <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                      {([true, false] as const).map((yes) => (
                        <button
                          key={String(yes)}
                          onClick={() => openBet({ marketId: market.marketId, isYes: yes })}
                          style={{
                            flex: 1, height: 44, borderRadius: 12, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                            background: yes ? YES : NO, color: '#fff', fontSize: 15, fontWeight: 700,
                          }}
                        >
                          Buy {yes ? outcomes[0] : outcomes[1]} {fmtCents(yes ? market.buyYes : market.buyNo)}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {myPositions.length > 0 && (
                <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="trade-label">Your position</div>
                  {myPositions.map((p) => <PositionRow key={p.pubkey} p={p} outcomes={outcomes} marketOpen={open} />)}
                </div>
              )}
            </div>
          ) : (
            <div style={{ padding: 16, fontSize: 13.5, color: C.secondary }}>
              {loadError ?? 'This market isn’t on Jupiter Prediction. Older posts are shown below.'}
            </div>
          )}

          {/* Other outcomes in the same event */}
          {siblings.length > 1 && (
            <div style={{ borderTop: `1px solid ${C.divider}`, padding: '8px 0' }}>
              <div className="trade-label" style={{ padding: '6px 16px' }}>Outcomes</div>
              {siblings.slice(0, 8).map((m) => {
                const on = m.marketId === slug
                return (
                  <button
                    key={m.marketId}
                    onClick={() => navigate(`/market/${m.marketId}`, { replace: true })}
                    className="pressable"
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '9px 16px',
                      background: on ? 'rgba(255,255,255,0.05)' : 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                    }}
                  >
                    <span style={{ flex: 1, minWidth: 0, fontSize: 14, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.title}</span>
                    <span style={{ fontSize: 14, fontWeight: 700, color: '#fff', fontFamily: GEIST }}>{Math.round(yesProbability(m) * 100)}%</span>
                  </button>
                )
              })}
            </div>
          )}

          {/* Tabs */}
          <div style={{ display: 'flex', borderBottom: `1px solid ${C.divider}`, marginTop: 4 }}>
            {(['Feed', 'Info'] as MarketTab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                style={{
                  flex: 1, background: 'none', border: 'none', cursor: 'pointer',
                  padding: '10px 0', fontSize: 14, fontWeight: tab === t ? 600 : 400,
                  color: tab === t ? '#fff' : C.secondary,
                  borderBottom: tab === t ? '2px solid #fff' : '2px solid transparent',
                }}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === 'Feed' ? (
            <>
              <FeedControlBar sort={sort} holdersOnly={holdersOnly} onSortChange={setSort} onHoldersOnlyChange={setHoldersOnly} />
              {ranked.length === 0 ? (
                <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No posts on this market yet.</div>
              ) : (
                ranked.map((post) => (
                  <PostCard key={post.no} post={post} showMarket={false} />
                ))
              )}
            </>
          ) : (
            <div style={{ padding: 16 }}>
              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginBottom: 14 }}>
                {event && event.volumeUsd > 0 && <Stat label="Volume" value={fmtVol(event.volumeUsd)} />}
                {market?.closeTime && <Stat label="Closes" value={new Date(market.closeTime * 1000).toLocaleDateString()} />}
                {market?.provider && <Stat label="Source" value={market.provider[0].toUpperCase() + market.provider.slice(1)} />}
              </div>
              {market?.rules && (
                <div style={{ fontSize: 13.5, color: C.secondary, lineHeight: '20px', whiteSpace: 'pre-wrap' }}>{market.rules}</div>
              )}
            </div>
          )}
        </>
      )}

      {replyTarget && <ReplyComposer parent={replyTarget} onClose={() => setReplyTarget(null)} />}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 11.5, color: C.secondary }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 600, color: '#fff' }}>{value}</div>
    </div>
  )
}

/** One of the viewer's positions in this market, with sell (before resolution) or claim (after). */
function PositionRow({ p, outcomes, marketOpen }: { p: PredPosition; outcomes: string[]; marketOpen: boolean }) {
  const wallet = useActiveSolanaWallet()
  const refresh = usePositionStore((s) => s.refresh)
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'done' | 'error'; msg?: string }>({ kind: 'idle' })
  const side = p.isYes ? outcomes[0] : outcomes[1]
  const action = p.claimable ? 'claim' : marketOpen ? 'sell' : null

  async function run() {
    if (!wallet || !action || state.kind === 'busy') return
    setState({ kind: 'busy' })
    try {
      if (action === 'claim') {
        const built = await buildClaim(p.pubkey, wallet.address)
        const signed = await wallet.signTransaction(VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64')))
        await sendSignedToRpc(signed.serialize())
      } else {
        const built = await buildClosePosition(p.pubkey, wallet.address)
        const signed = await wallet.signTransaction(VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64')))
        await executePredTx(Buffer.from(signed.serialize()).toString('base64'), built.context)
      }
      setState({ kind: 'done', msg: action === 'claim' ? 'Claimed' : 'Sold' })
      setTimeout(() => refresh(wallet.address), 4_000)
    } catch (e) {
      setState({ kind: 'error', msg: e instanceof Error ? e.message : 'Failed' })
    }
  }

  return (
    <div style={{ padding: '10px 12px', borderRadius: 12, background: '#0B0B0E', border: `1px solid ${C.divider}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontFamily: GEIST, color: '#EDEDF0' }}>
          <span style={{ fontWeight: 700, color: p.isYes ? YES : NO }}>{side}</span>
          {' · '}{p.contracts.toFixed(2)} @ {fmtCents(p.avgPx)}
          <div style={{ fontSize: 12.5, color: C.secondary, marginTop: 2 }}>
            Value {fmtUsd(p.valueUsd)} · <span style={{ color: p.pnlUsd >= 0 ? '#00C805' : '#EB2E2B' }}>{p.pnlUsd >= 0 ? '+' : ''}{fmtUsd(p.pnlUsd)}</span>
          </div>
        </div>
        {action && state.kind !== 'done' && (
          <button
            onClick={run}
            disabled={state.kind === 'busy'}
            className="trade-chip on"
            style={{ height: 32, padding: '0 14px' }}
          >
            {state.kind === 'busy' ? '…' : action === 'claim' ? `Claim ${fmtUsd(p.payoutUsd || p.contracts)}` : 'Sell'}
          </button>
        )}
        {state.kind === 'done' && <span style={{ fontSize: 12.5, color: '#00C805', fontWeight: 600 }}>{state.msg}</span>}
      </div>
      {state.kind === 'error' && <div style={{ fontSize: 12, color: NO, marginTop: 6 }}>{state.msg}</div>}
    </div>
  )
}
