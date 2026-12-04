import { useEffect, useState } from 'react'
import { usePrivy } from '@privy-io/react-auth'
import { VersionedTransaction } from '@solana/web3.js'
import { X, ArrowUpRight, ExternalLink } from 'lucide-react'
import { C } from '@/constants/tokens'
import { usePredictSheetStore, type PredictSheetPrefill } from '@/stores/usePredictSheetStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { COPY_FEE_BPS, computeCopyFeeUsd, recordCopyTrade } from '@/lib/copyFee'
import {
  buildBuyOrder, executePredTx, fetchEvent, fetchMarket, fmtCents,
  MIN_ORDER_USD, type PredEvent, type PredMarket, type PredOrderQuote,
} from '@/lib/jupPredict'

const YES = '#15994E'
const NO = '#C93B44'
const GEIST = "'Geist', system-ui, sans-serif"
const SLIDER_MAX = 250

type Phase =
  | { kind: 'idle' }
  | { kind: 'signing' }
  | { kind: 'submitting' }
  | { kind: 'done'; txid: string; contracts: number }
  | { kind: 'error'; message: string }

function fmtUsd(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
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

  const { marketId, from } = prefill
  const [isYes, setIsYes] = useState(prefill.isYes)
  const [amountStr, setAmountStr] = useState('10')
  const [market, setMarket] = useState<PredMarket | null>(null)
  const [event, setEvent] = useState<PredEvent | null>(null)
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

  // Live prices.
  useEffect(() => {
    const ctrl = new AbortController()
    const load = () => fetchMarket(marketId, ctrl.signal)
      .then((m) => {
        setMarket(m)
        setLoadError(null)
        if (m.eventId) fetchEvent(m.eventId).then(setEvent).catch(() => {})
      })
      .catch((e) => { if (!ctrl.signal.aborted) setLoadError(e instanceof Error ? e.message : 'Market unavailable') })
    load()
    const id = setInterval(load, 15_000)
    return () => { ctrl.abort(); clearInterval(id) }
  }, [marketId])

  // Real quote from Jupiter (needs a wallet), debounced.
  useEffect(() => {
    setQuote(null)
    setQuoteError(null)
    if (!wallet || belowMin || !tradable || phase.kind === 'done') return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      buildBuyOrder({ ownerPubkey: wallet.address, marketId, isYes, amountUsd: amount }, ctrl.signal)
        .then((b) => setQuote(b.quote))
        .catch((e) => { if (!ctrl.signal.aborted) setQuoteError(e instanceof Error ? e.message : 'Quote failed') })
    }, 400)
    return () => { ctrl.abort(); clearTimeout(t) }
  }, [wallet?.address, marketId, isYes, amount, tradable])

  const estContracts = quote?.contracts ?? (price > 0 ? amount / price : 0)
  const payout = quote?.payoutUsd || estContracts
  const profit = payout - amount
  const copyFeeUsd = computeCopyFeeUsd(amount, Boolean(from))
  const username = useAuthStore((s) => s.username)

  async function submit() {
    if (!authenticated) { login(); return }
    if (!wallet) { connectWallet(); return }
    if (belowMin || !tradable || busy) return
    try {
      setPhase({ kind: 'signing' })
      // Rebuild right before signing so the blockhash and price are fresh.
      const built = await buildBuyOrder({ ownerPubkey: wallet.address, marketId, isYes, amountUsd: amount })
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
          asset: marketId,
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

  const buttonLabel = !authenticated
    ? 'Sign in to trade'
    : !wallet
      ? 'Connect Solana wallet'
      : market && !tradable
        ? 'Market closed'
        : belowMin
          ? `Min ${fmtUsd(MIN_ORDER_USD)}`
          : phase.kind === 'signing'
            ? 'Confirm in wallet…'
            : phase.kind === 'submitting'
              ? 'Submitting…'
              : `Buy ${sideLabel} · ${fmtUsd(amount)}`
  const buttonDisabled = busy || (authenticated && !!wallet && (belowMin || !tradable))

  return (
    <div className={isDesktop ? 'modal-center-overlay' : 'modal-overlay'} onClick={busy ? undefined : onClose}>
      <div
        className="bottom-sheet fade-in"
        style={isDesktop
          ? { width: 440, maxWidth: 'calc(100vw - 32px)', padding: 20, borderRadius: 18, border: `1px solid ${C.divider}` }
          : { width: '100%', maxWidth: 430, padding: '16px 16px calc(20px + var(--safe-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: '#1E1E24', overflow: 'hidden', flexShrink: 0 }}>
            {image && <img src={image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#fff', lineHeight: '19px' }} className="line-clamp-2">{title}</div>
            {subtitle && <div style={{ fontSize: 13, color: C.secondary, marginTop: 2 }}>{subtitle}</div>}
          </div>
          <button onClick={onClose} disabled={busy} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <X size={20} color={C.secondary} />
          </button>
        </div>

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
              <span style={{ fontSize: 12, color: C.secondary }}>Paid in USDC</span>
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
            <div style={{ marginTop: 12 }}>
              <input
                type="range"
                className="lev-slider"
                min={MIN_ORDER_USD}
                max={SLIDER_MAX}
                step={1}
                value={Math.min(SLIDER_MAX, Math.max(MIN_ORDER_USD, Math.round(amount) || MIN_ORDER_USD))}
                disabled={busy}
                onChange={(e) => setAmountStr(e.target.value)}
                style={{ accentColor: sideColor, width: '100%' }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 11.5, color: C.secondary, fontFamily: GEIST }}>
                <span>${MIN_ORDER_USD}</span>
                <span>${SLIDER_MAX}</span>
              </div>
            </div>

            {/* Summary */}
            <div style={{ marginTop: 18, padding: '12px 14px', borderRadius: 12, background: '#0B0B0E', border: `1px solid ${C.divider}`, display: 'flex', flexDirection: 'column', gap: 7 }}>
              <SummaryRow label="Price" value={price > 0 ? fmtCents(price) : '—'} />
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
