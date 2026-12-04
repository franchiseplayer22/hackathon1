import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { usePrivy } from '@privy-io/react-auth'
import { VersionedTransaction } from '@solana/web3.js'
import { X, ArrowUpRight, ExternalLink, AlertTriangle, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { C } from '@/constants/tokens'
import { usePredictSheetStore, type PredictSheetPrefill } from '@/stores/usePredictSheetStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { COPY_FEE_BPS, computeCopyFeeUsd, recordCopyTrade } from '@/lib/copyFee'
import { fetchUsdcBalance } from '@/lib/portfolio'
import {
  buildBuyOrder, executePredTx, fetchEvent, fetchMarket, fetchOrderbook, fmtCents,
  MIN_ORDER_USD, simulateBuyLiquidity,
  type PredEvent, type PredMarket, type PredOrderbook, type PredOrderQuote,
} from '@/lib/jupPredict'

const YES = '#15994E'
const NO = '#C93B44'
const GEIST = "'Geist', system-ui, sans-serif"
const FALLBACK_SLIDER_MAX = 250

type Phase =
  | { kind: 'idle' }
  | { kind: 'signing' }
  | { kind: 'submitting' }
  | { kind: 'done'; txid: string; contracts: number }
  | { kind: 'error'; message: string }

function fmtUsd(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtCompactUsd(v: number): string {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`
  return fmtUsd(v)
}

const SLIDER_STEPS = 1000

/** Smooth log curve for large liquidity books so small & whale bets are equally easy to dial in. */
function sliderPosToUsd(pos: number, min: number, max: number): number {
  if (max <= min) return min
  if (pos <= 0) return min
  if (pos >= SLIDER_STEPS) return max
  const t = pos / SLIDER_STEPS
  const raw = max <= 250
    ? min + t * (max - min)
    : min * Math.pow(max / min, t)
  const snap =
    raw < 50 ? 1
      : raw < 250 ? 5
        : raw < 1_000 ? 10
          : raw < 5_000 ? 25
            : raw < 25_000 ? 100
              : 250
  return Math.max(min, Math.min(max, Math.round(raw / snap) * snap))
}

function usdToSliderPos(usd: number, min: number, max: number): number {
  if (max <= min) return 0
  const clamped = Math.max(min, Math.min(max, usd))
  const t = max <= 250
    ? (clamped - min) / (max - min)
    : Math.log(clamped / min) / Math.log(max / min)
  return Math.round(Math.max(0, Math.min(1, t)) * SLIDER_STEPS)
}

export default function PredictSheet() {
  const prefill = usePredictSheetStore((s) => s.prefill)
  const close = usePredictSheetStore((s) => s.close)
  if (!prefill) return null
  return <PredictSheetInner key={`${prefill.marketId}-${prefill.isYes}-${prefill.from ?? ''}`} prefill={prefill} onClose={close} />
}

function PredictSheetInner({ prefill, onClose }: { prefill: PredictSheetPrefill; onClose: () => void }) {
  const isDesktop = useIsDesktop()
  const { authenticated, login, connectWallet } = usePrivy()
  const wallet = useActiveSolanaWallet()
  const refreshPositions = usePositionStore((s) => s.refresh)

  const { from } = prefill
  const [activeMarketId, setActiveMarketId] = useState(prefill.marketId)
  const [pickerOpen, setPickerOpen] = useState(false)
  const pillRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const stripRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ active: boolean; startX: number; startLeft: number; moved: boolean }>({
    active: false, startX: 0, startLeft: 0, moved: false,
  })
  const [scrollEdges, setScrollEdges] = useState<{ left: boolean; right: boolean }>({ left: false, right: false })
  const [isYes, setIsYes] = useState(prefill.isYes)
  const [amountStr, setAmountStr] = useState('10')
  const [market, setMarket] = useState<PredMarket | null>(null)
  const [event, setEvent] = useState<PredEvent | null>(null)
  const [orderbook, setOrderbook] = useState<PredOrderbook | null>(null)
  const [usdcBalance, setUsdcBalance] = useState<number | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [quote, setQuote] = useState<PredOrderQuote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })

  const amount = Math.max(0, parseFloat(amountStr) || 0)
  const busy = phase.kind === 'signing' || phase.kind === 'submitting'
  const belowMin = amount < MIN_ORDER_USD
  const sideColor = isYes ? YES : NO
  const outcomes = market?.outcomes ?? ['Yes', 'No']
  const sideLabel = isYes ? outcomes[0] : outcomes[1]
  const price = market ? (isYes ? market.buyYes : market.buyNo) : 0
  const tradable = market?.status === 'open' && price > 0

  // Live prices + live orderbook depth
  useEffect(() => {
    const ctrl = new AbortController()
    const load = () => {
      fetchMarket(activeMarketId, ctrl.signal)
        .then((m) => {
          if (ctrl.signal.aborted) return
          setMarket(m)
          setLoadError(null)
          if (m.eventId) fetchEvent(m.eventId).then((ev) => { if (!ctrl.signal.aborted) setEvent(ev) }).catch(() => {})
        })
        .catch((e) => { if (!ctrl.signal.aborted) setLoadError(e instanceof Error ? e.message : 'Market unavailable') })
      fetchOrderbook(activeMarketId, ctrl.signal)
        .then((ob) => { if (!ctrl.signal.aborted && ob) setOrderbook(ob) })
        .catch(() => {})
    }
    load()
    const id = setInterval(load, 15_000)
    return () => { ctrl.abort(); clearInterval(id) }
  }, [activeMarketId])

  const submarkets = useMemo(() => {
    if (!event || event.markets.length <= 1) return []
    return event.markets
      .filter((m) => m.status === 'open' || m.marketId === activeMarketId)
      .sort((a, b) => (b.buyYes || b.sellYes || 0) - (a.buyYes || a.sellYes || 0))
  }, [event, activeMarketId])

  const updateScrollEdges = useCallback(() => {
    const el = stripRef.current
    if (!el) return
    const left = el.scrollLeft > 4
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    setScrollEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
  }, [])

  useEffect(() => {
    const el = stripRef.current
    if (!el || pickerOpen) return
    updateScrollEdges()
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY
        e.preventDefault()
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('resize', updateScrollEdges)
    return () => {
      el.removeEventListener('wheel', onWheel)
      window.removeEventListener('resize', updateScrollEdges)
    }
  }, [submarkets.length, pickerOpen, updateScrollEdges])

  useEffect(() => {
    const el = pillRefs.current[activeMarketId]
    if (el) el.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    const t = setTimeout(updateScrollEdges, 220)
    return () => clearTimeout(t)
  }, [activeMarketId, submarkets.length, updateScrollEdges])

  function nudgeStrip(dir: -1 | 1) {
    const el = stripRef.current
    if (!el) return
    el.scrollBy({ left: dir * 180, behavior: 'smooth' })
  }

  function selectSubmarket(m: PredMarket) {
    if (busy || dragRef.current.moved) return
    setPickerOpen(false)
    if (m.marketId === activeMarketId) return
    setActiveMarketId(m.marketId)
    setMarket(m)
    setOrderbook(null)
    setQuote(null)
    setQuoteError(null)
    setLoadError(null)
    setPhase({ kind: 'idle' })
  }

  useEffect(() => {
    if (!wallet?.address) { setUsdcBalance(null); return }
    let cancelled = false
    fetchUsdcBalance(wallet.address)
      .then((bal) => { if (!cancelled) setUsdcBalance(bal) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [wallet?.address])

  const liquidity = useMemo(
    () => (orderbook ? simulateBuyLiquidity(orderbook, isYes, amount) : null),
    [orderbook, isYes, amount],
  )
  const blockedByLiquidity = Boolean(liquidity?.insufficientLiquidity)

  // Real quote from Jupiter (needs a wallet), debounced.
  useEffect(() => {
    setQuote(null)
    setQuoteError(null)
    if (!wallet || belowMin || !tradable || blockedByLiquidity || phase.kind === 'done') return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      buildBuyOrder({ ownerPubkey: wallet.address, marketId: activeMarketId, isYes, amountUsd: amount }, ctrl.signal)
        .then((b) => setQuote(b.quote))
        .catch((e) => { if (!ctrl.signal.aborted) setQuoteError(e instanceof Error ? e.message : 'Quote failed') })
    }, 400)
    return () => { ctrl.abort(); clearTimeout(t) }
  }, [wallet?.address, activeMarketId, isYes, amount, tradable, blockedByLiquidity])

  const estContracts = quote?.contracts ?? (liquidity && liquidity.estContracts > 0 ? liquidity.estContracts : (price > 0 ? amount / price : 0))
  const payout = quote?.payoutUsd || estContracts
  const profit = payout - amount
  const copyFeeUsd = computeCopyFeeUsd(amount, Boolean(from))
  const username = useAuthStore((s) => s.username)

  async function submit() {
    if (!authenticated) { login(); return }
    if (!wallet) { connectWallet(); return }
    if (belowMin || !tradable || blockedByLiquidity || busy) return
    try {
      setPhase({ kind: 'signing' })
      // Rebuild right before signing so the blockhash and price are fresh.
      const built = await buildBuyOrder({ ownerPubkey: wallet.address, marketId: activeMarketId, isYes, amountUsd: amount })
      const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64'))
      const signed = await wallet.signTransaction(tx)
      setPhase({ kind: 'submitting' })
      const txid = await executePredTx(Buffer.from(signed.serialize()).toString('base64'), built.context)
      setPhase({ kind: 'done', txid, contracts: built.quote.contracts })
      if (from) {
        recordCopyTrade({
          copier: username,
          leader: from,
          kind: 'pred',
          asset: activeMarketId,
          side: isYes ? 'yes' : 'no',
          notionalUsd: amount,
          feeUsd: computeCopyFeeUsd(amount, true),
          txSignature: txid,
        })
      }
      // Fills land a few slots later; refresh now and again shortly.
      refreshPositions(wallet.address)
      setTimeout(() => refreshPositions(wallet.address), 6_000)
    } catch (e) {
      setPhase({ kind: 'error', message: e instanceof Error ? e.message : 'Order failed' })
    }
  }

  const multi = !!event && event.markets.length > 1
  const title = event?.title || market?.title || '…'
  const subtitle = multi ? market?.title : null
  const image = market?.imageUrl || event?.imageUrl

  // Slider max = real liquidity available to bet (bounded by wallet USDC balance if funded)
  const bookMax = liquidity && !liquidity.noLiquidity ? Math.floor(liquidity.totalAvailableUsd) : null
  const walletCap = usdcBalance != null && usdcBalance >= MIN_ORDER_USD ? Math.floor(usdcBalance) : null
  const effectiveSliderMax = Math.max(
    MIN_ORDER_USD,
    bookMax != null && walletCap != null
      ? Math.min(bookMax, walletCap)
      : bookMax ?? walletCap ?? FALLBACK_SLIDER_MAX,
  )

  const buttonLabel = !authenticated
    ? 'Sign in to trade'
    : !wallet
      ? 'Connect Solana wallet'
      : market && !tradable
        ? 'Market closed'
        : liquidity?.noLiquidity
          ? 'No liquidity'
          : liquidity?.insufficientLiquidity
            ? `Max liquidity ${fmtUsd(liquidity.totalAvailableUsd)}`
            : belowMin
              ? `Min ${fmtUsd(MIN_ORDER_USD)}`
              : phase.kind === 'signing'
                ? 'Confirm in wallet…'
                : phase.kind === 'submitting'
                  ? 'Submitting…'
                  : `Buy ${sideLabel} · ${fmtUsd(amount)}`
  const buttonDisabled = busy || (authenticated && !!wallet && (belowMin || !tradable || blockedByLiquidity))

  return (
    <div className={isDesktop ? 'modal-center-overlay' : 'modal-overlay'} onClick={busy ? undefined : onClose}>
      <div
        className="bottom-sheet fade-in no-scrollbar"
        style={isDesktop
          ? { width: 440, maxWidth: 'calc(100vw - 32px)', maxHeight: '90dvh', overflowY: 'auto', padding: 20, borderRadius: 18, border: `1px solid ${C.divider}` }
          : { width: '100%', maxWidth: 430, maxHeight: '90dvh', overflowY: 'auto', padding: '16px 16px calc(20px + var(--safe-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: '#1E1E24', overflow: 'hidden', flexShrink: 0 }}>
            {image && <img src={image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#fff', lineHeight: '19px' }} className="line-clamp-2">{title}</div>
            {subtitle && submarkets.length > 1 ? (
              <button
                type="button"
                onClick={() => !busy && setPickerOpen((v) => !v)}
                disabled={busy}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 3, maxWidth: '100%',
                  padding: 0, background: 'none', border: 'none', cursor: busy ? 'default' : 'pointer',
                  fontSize: 13, fontWeight: 500, color: '#D1D1D6', fontFamily: 'inherit', textAlign: 'left',
                }}
              >
                <span className="truncate">{subtitle}</span>
                <ChevronDown
                  size={14}
                  color={C.secondary}
                  style={{ flexShrink: 0, transform: pickerOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.16s ease' }}
                />
                <span style={{ fontSize: 11.5, color: C.secondary, flexShrink: 0 }}>· {submarkets.length}</span>
              </button>
            ) : subtitle ? (
              <div style={{ fontSize: 13, color: C.secondary, marginTop: 2 }}>{subtitle}</div>
            ) : null}
          </div>
          <button onClick={onClose} disabled={busy} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <X size={20} color={C.secondary} />
          </button>
        </div>

        {/* Quick submarket switcher (multi-outcome events) */}
        {submarkets.length > 1 && phase.kind !== 'done' && (
          pickerOpen ? (
            <div
              className="no-scrollbar"
              style={{
                marginTop: 12, maxHeight: 224, overflowY: 'auto',
                display: 'flex', flexDirection: 'column', gap: 8,
              }}
            >
              {submarkets.map((m) => {
                const active = m.marketId === activeMarketId
                const px = m.buyYes || m.sellYes || 0
                return (
                  <button
                    key={m.marketId}
                    type="button"
                    disabled={busy}
                    onClick={() => selectSubmarket(m)}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                      width: '100%', minHeight: 48, padding: '8px 12px', borderRadius: 12,
                      background: active ? 'rgba(0, 200, 5, 0.08)' : 'transparent',
                      border: active ? '1.5px solid #00C805' : '1px solid rgba(255, 255, 255, 0.22)',
                      cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit', textAlign: 'left',
                    }}
                  >
                    <span style={{ fontSize: 14, fontWeight: 600, color: '#fff', flex: 1, minWidth: 0 }} className="truncate">
                      {m.title}
                    </span>
                    <span
                      style={{
                        flexShrink: 0, minWidth: 46, height: 28, padding: '0 10px', borderRadius: 999,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        border: '1.5px solid #00C805', background: 'transparent',
                        fontSize: 13, fontWeight: 700, color: '#00C805', fontFamily: GEIST,
                      }}
                    >
                      {px > 0 ? fmtCents(px) : '—'}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div style={{ position: 'relative', marginTop: 12 }}>
              <div
                ref={stripRef}
                className="no-scrollbar"
                onScroll={updateScrollEdges}
                onPointerDown={(e) => {
                  if (e.pointerType !== 'mouse' || !stripRef.current) return
                  dragRef.current = { active: true, startX: e.clientX, startLeft: stripRef.current.scrollLeft, moved: false }
                }}
                onPointerMove={(e) => {
                  if (!dragRef.current.active || !stripRef.current) return
                  const dx = e.clientX - dragRef.current.startX
                  if (Math.abs(dx) > 4) dragRef.current.moved = true
                  if (dragRef.current.moved) {
                    stripRef.current.scrollLeft = dragRef.current.startLeft - dx
                  }
                }}
                onPointerUp={() => {
                  dragRef.current.active = false
                  requestAnimationFrame(() => { dragRef.current.moved = false })
                }}
                onPointerCancel={() => { dragRef.current.active = false; dragRef.current.moved = false }}
                onPointerLeave={() => { dragRef.current.active = false }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  overflowX: 'auto', WebkitOverflowScrolling: 'touch',
                  paddingLeft: scrollEdges.left ? 4 : 0,
                  paddingRight: scrollEdges.right ? 28 : 0,
                  paddingBottom: 1,
                  cursor: 'grab',
                  userSelect: 'none',
                }}
              >
                {submarkets.map((m) => {
                  const active = m.marketId === activeMarketId
                  const px = m.buyYes || m.sellYes || 0
                  return (
                    <button
                      key={m.marketId}
                      ref={(el) => { pillRefs.current[m.marketId] = el }}
                      type="button"
                      disabled={busy}
                      onClick={() => selectSubmarket(m)}
                      style={{
                        flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6,
                        height: 32, padding: '0 11px', borderRadius: 999,
                        border: active ? '1.5px solid #00C805' : '1px solid rgba(255, 255, 255, 0.16)',
                        background: active ? 'rgba(0, 200, 5, 0.10)' : 'rgba(255, 255, 255, 0.03)',
                        color: active ? '#fff' : '#D1D1D6',
                        fontSize: 12.5, fontWeight: active ? 650 : 500, fontFamily: 'inherit',
                        cursor: busy ? 'default' : 'pointer', whiteSpace: 'nowrap',
                        transition: 'border-color 0.12s ease, background-color 0.12s ease',
                      }}
                    >
                      <span style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.title}</span>
                      {px > 0 && (
                        <span style={{ fontSize: 12, fontWeight: 700, color: active ? '#00C805' : C.secondary, fontFamily: GEIST }}>
                          {fmtCents(px)}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
              {scrollEdges.left && (
                <button
                  type="button"
                  aria-label="Scroll left"
                  onClick={() => nudgeStrip(-1)}
                  style={{
                    position: 'absolute', left: 0, top: 0, bottom: 0, width: 34,
                    display: 'flex', alignItems: 'center', justifyContent: 'flex-start',
                    paddingLeft: 2, border: 'none', cursor: 'pointer',
                    background: 'linear-gradient(to right, #141414 48%, rgba(20, 20, 20, 0))',
                  }}
                >
                  <ChevronLeft size={16} color="#D1D1D6" />
                </button>
              )}
              {scrollEdges.right && (
                <button
                  type="button"
                  aria-label="Scroll right"
                  onClick={() => nudgeStrip(1)}
                  style={{
                    position: 'absolute', right: 0, top: 0, bottom: 0, width: 38,
                    display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
                    paddingRight: 2, border: 'none', cursor: 'pointer',
                    background: 'linear-gradient(to left, #141414 48%, rgba(20, 20, 20, 0))',
                  }}
                >
                  <ChevronRight size={16} color="#D1D1D6" />
                </button>
              )}
            </div>
          )
        )}

        {from && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 12, fontSize: 12.5, color: C.secondary }}>
            <ArrowUpRight size={14} />
            Tailing <span style={{ color: '#EDEDF0', fontWeight: 600 }}>{from}</span>
            · {prefill.isYes ? outcomes[0] : outcomes[1]}
          </div>
        )}

        {loadError && !market ? (
          <div style={{ padding: '28px 0 8px', textAlign: 'center', fontSize: 13.5, color: NO }}>{loadError}</div>
        ) : phase.kind === 'done' ? (
          <div style={{ textAlign: 'center', padding: '28px 0 8px' }}>
            <div style={{ fontSize: 18, fontWeight: 700, color: sideColor }}>Order placed</div>
            <div style={{ fontSize: 13.5, color: C.secondary, marginTop: 6 }}>
              {sideLabel} · {phase.contracts > 0 ? `${phase.contracts.toFixed(2)} contracts` : fmtUsd(amount)}
            </div>
            <a
              href={`https://solscan.io/tx/${phase.txid}`} target="_blank" rel="noreferrer"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 12, fontSize: 13, color: C.mention }}
            >
              View transaction <ExternalLink size={13} />
            </a>
            <button onClick={onClose} className="trade-submit" style={{ marginTop: 20, background: '#fff', color: '#000' }}>Done</button>
          </div>
        ) : (
          <>
            {/* Side toggle — full pills */}
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
              {([true, false] as const).map((yes) => {
                const on = isYes === yes
                const col = yes ? YES : NO
                const px = market ? (yes ? market.buyYes : market.buyNo) : 0
                return (
                  <button
                    key={String(yes)}
                    onClick={() => setIsYes(yes)}
                    disabled={busy}
                    style={{
                      flex: 1, height: 44, borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit',
                      fontSize: 14.5, fontWeight: 700,
                      border: on ? `1px solid ${col}` : `1px solid ${C.divider}`,
                      background: on ? col : 'transparent',
                      color: on ? '#fff' : C.secondary,
                      transition: 'background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease',
                    }}
                  >
                    {yes ? outcomes[0] : outcomes[1]} {px > 0 ? fmtCents(px) : ''}
                  </button>
                )
              })}
            </div>

            {/* Amount */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 }}>
              <span className="trade-label">Amount</span>
              <span style={{ fontSize: 12, color: C.secondary, fontFamily: GEIST }}>
                {usdcBalance != null ? `Bal ${fmtUsd(usdcBalance)} USDC` : 'Paid in USDC'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 8, height: 48, padding: '0 14px', borderRadius: 12, background: '#0B0B0E', border: `1px solid ${C.divider}` }}>
              <span style={{ fontSize: 22, fontWeight: 600, color: C.secondary, fontFamily: GEIST }}>$</span>
              <input
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9.]/g, ''))}
                inputMode="decimal"
                disabled={busy}
                style={{ flex: 1, minWidth: 0, border: 'none', fontSize: 22, fontWeight: 600, fontFamily: GEIST }}
              />
            </div>
            {(() => {
              const sliderAccent = isYes ? '#00C805' : '#EB2E2B'
              const sliderGlow = isYes ? 'rgba(0, 200, 5, 0.5)' : 'rgba(235, 46, 43, 0.5)'
              const sliderPos = usdToSliderPos(amount || MIN_ORDER_USD, MIN_ORDER_USD, effectiveSliderMax)
              const fillPct = (sliderPos / SLIDER_STEPS) * 100
              return (
                <div style={{ marginTop: 14 }}>
                  <input
                    type="range"
                    className="pred-slider"
                    min={0}
                    max={SLIDER_STEPS}
                    step={1}
                    value={sliderPos}
                    disabled={busy || Boolean(liquidity?.noLiquidity)}
                    onChange={(e) => {
                      const next = sliderPosToUsd(Number(e.target.value), MIN_ORDER_USD, effectiveSliderMax)
                      setAmountStr(String(next))
                    }}
                    style={{
                      background: `linear-gradient(to right, ${sliderAccent} 0%, ${sliderAccent} ${fillPct}%, #27272E ${fillPct}%, #27272E 100%)`,
                      ['--slider-accent' as string]: sliderAccent,
                      ['--slider-glow' as string]: sliderGlow,
                    } as CSSProperties}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, fontSize: 11.5, color: C.secondary, fontFamily: GEIST }}>
                    <button
                      type="button"
                      disabled={busy || Boolean(liquidity?.noLiquidity)}
                      onClick={() => setAmountStr(String(MIN_ORDER_USD))}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: C.secondary, fontSize: 11.5, fontFamily: GEIST }}
                    >
                      ${MIN_ORDER_USD}
                    </button>
                    <button
                      type="button"
                      disabled={busy || Boolean(liquidity?.noLiquidity)}
                      onClick={() => setAmountStr(String(effectiveSliderMax))}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: C.secondary, fontSize: 11.5, fontFamily: GEIST }}
                    >
                      {fmtCompactUsd(effectiveSliderMax)} max
                    </button>
                  </div>
                </div>
              )
            })()}

            {/* Summary */}
            <div style={{ marginTop: 16, padding: '12px 14px', borderRadius: 12, background: '#0B0B0E', border: `1px solid ${C.divider}`, display: 'flex', flexDirection: 'column', gap: 7 }}>
              <SummaryRow
                label={liquidity && liquidity.slippageCents >= 1 ? 'Avg fill price' : 'Price'}
                value={
                  liquidity?.avgFillPx
                    ? fmtCents(liquidity.avgFillPx)
                    : price > 0
                      ? fmtCents(price)
                      : '—'
                }
              />
              {liquidity && (
                <SummaryRow
                  label="Book liquidity"
                  value={liquidity.noLiquidity ? 'No depth' : `${fmtCompactUsd(liquidity.totalAvailableUsd)} available`}
                  valueColor={
                    liquidity.insufficientLiquidity
                      ? NO
                      : liquidity.lowLiquidityWarning
                        ? '#F59E0B'
                        : undefined
                  }
                />
              )}
              {liquidity && !liquidity.insufficientLiquidity && liquidity.slippageCents >= 1 && (
                <SummaryRow
                  label="Price impact"
                  value={`+${liquidity.slippageCents.toFixed(1)}¢ (${liquidity.slippagePct.toFixed(1)}%)`}
                  valueColor={liquidity.slippageCents >= 3 || liquidity.slippagePct >= 8 ? '#F59E0B' : undefined}
                />
              )}
              <SummaryRow label={quote ? 'Contracts' : 'Contracts (est.)'} value={estContracts > 0 ? estContracts.toFixed(2) : '—'} />
              <SummaryRow
                label={`Payout if ${sideLabel}`}
                value={payout > 0 ? `${fmtUsd(payout)}${profit > 0 ? `  (+${fmtUsd(profit)})` : ''}` : '—'}
                valueColor={profit > 0 ? '#00C805' : undefined}
              />
              {quote && quote.feeUsd > 0 && <SummaryRow label="Jupiter fees" value={fmtUsd(quote.feeUsd)} />}
              {from && copyFeeUsd > 0 && (
                <SummaryRow label={`yuso routing (${(COPY_FEE_BPS / 100).toFixed(2)}%)`} value={fmtUsd(copyFeeUsd)} />
              )}
            </div>

            {/* Hard liquidity block or thin-book slippage warning */}
            {liquidity?.noLiquidity ? (
              <div style={{
                marginTop: 10, padding: '9px 11px', borderRadius: 10,
                background: 'rgba(201, 59, 68, 0.12)', border: '1px solid rgba(201, 59, 68, 0.35)',
                display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, color: '#FCA5A5', lineHeight: '17px',
              }}>
                <AlertTriangle size={15} color={NO} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>No orderbook liquidity on {sideLabel} right now — this bet cannot fill.</span>
              </div>
            ) : liquidity?.insufficientLiquidity ? (
              <div style={{
                marginTop: 10, padding: '9px 11px', borderRadius: 10,
                background: 'rgba(201, 59, 68, 0.12)', border: '1px solid rgba(201, 59, 68, 0.35)',
                display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, color: '#FCA5A5', lineHeight: '17px',
              }}>
                <AlertTriangle size={15} color={NO} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>Only {fmtUsd(liquidity.totalAvailableUsd)} of liquidity on {sideLabel}. Lower your bet to fill.</span>
              </div>
            ) : liquidity?.lowLiquidityWarning ? (
              <div style={{
                marginTop: 10, padding: '9px 11px', borderRadius: 10,
                background: 'rgba(245, 158, 11, 0.10)', border: '1px solid rgba(245, 158, 11, 0.32)',
                display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, color: '#FDE68A', lineHeight: '17px',
              }}>
                <AlertTriangle size={15} color="#F59E0B" style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  {liquidity.slippageCents >= 3 || liquidity.slippagePct >= 8
                    ? `Thin book — ~${liquidity.slippageCents.toFixed(1)}¢ slippage (avg fill ${fmtCents(liquidity.avgFillPx ?? price)} vs ${fmtCents(liquidity.bestAskPx ?? price)} top ask).`
                    : `Low liquidity (${fmtCompactUsd(liquidity.totalAvailableUsd)} on ${sideLabel}) — larger orders may move the price.`}
                </span>
              </div>
            ) : null}

            {(phase.kind === 'error' || quoteError) && (
              <div style={{ marginTop: 10, fontSize: 12.5, color: NO, lineHeight: '17px' }}>
                {phase.kind === 'error' ? phase.message : quoteError}
              </div>
            )}

            <button
              onClick={submit}
              disabled={buttonDisabled}
              className="trade-submit"
              style={{
                marginTop: 16,
                background: buttonDisabled ? '#26262C' : (authenticated && wallet ? sideColor : '#fff'),
                color: buttonDisabled ? C.secondary : (authenticated && wallet ? '#fff' : '#000'),
                boxShadow: buttonDisabled || !(authenticated && wallet) ? 'none' : `0 0 18px ${sideColor}55`,
              }}
            >
              {busy && <span className="spin" style={{ width: 14, height: 14, border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block' }} />}
              {buttonLabel}
            </button>
            <div style={{ marginTop: 10, fontSize: 11.5, color: '#55555E', textAlign: 'center' }}>
              Executed on Jupiter Prediction. Each contract pays $1 if it wins.
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function SummaryRow({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
      <span style={{ color: C.secondary }}>{label}</span>
      <span style={{ color: valueColor ?? '#EDEDF0', fontFamily: GEIST, fontWeight: 500, whiteSpace: 'pre' }}>{value}</span>
    </div>
  )
}
