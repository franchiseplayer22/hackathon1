import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { VersionedTransaction } from '@solana/web3.js'
import { X, ArrowUpRight, ExternalLink, CandlestickChart } from 'lucide-react'
import { C } from '@/constants/tokens'
import { COIN_LOGO } from '@/components/PostCard'
import PerpCandleChart from '@/components/PerpCandleChart'
import { useTradeSheetStore, type TradeSheetPrefill } from '@/stores/useTradeSheetStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { useIsDesktop } from '@/lib/useIsDesktop'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { COPY_FEE_BPS, computeCopyFeeUsd, recordCopyTrade } from '@/lib/copyFee'
import {
  buildOpenPosition, executeSignedTx, fetchMarketStats, isJupCoin, PERP_META,
  MAX_LEVERAGE, MIN_COLLATERAL_USD, MIN_LEVERAGE,
  type JupMarketStats, type OpenPositionQuote, type PayToken,
} from '@/lib/jupPerps'

const LONG = '#00C805'
const SHORT = '#EB2E2B'
const GEIST = "'Geist', system-ui, sans-serif"
const AMOUNT_CHIPS = [20, 50, 100, 250]
const LEV_CHIPS = [2, 5, 10, 25, 50, 100]

type Phase =
  | { kind: 'idle' }
  | { kind: 'signing' }
  | { kind: 'submitting' }
  | { kind: 'done'; txid: string }
  | { kind: 'error'; message: string }

function fmtPx(px: number): string {
  if (!px) return '—'
  if (px >= 1000) return `$${px.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  if (px >= 1) return `$${px.toFixed(2)}`
  return `$${px.toFixed(4)}`
}

function fmtUsd(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function clampLev(l: number): number {
  return Math.min(MAX_LEVERAGE, Math.max(MIN_LEVERAGE, Math.round(l * 10) / 10))
}

export default function TradeSheet() {
  const prefill = useTradeSheetStore((s) => s.prefill)
  const close = useTradeSheetStore((s) => s.close)
  if (!prefill) return null
  // Keyed so every open starts fresh from the prefill.
  return <TradeSheetInner key={`${prefill.coin}-${prefill.side}-${prefill.leverage}-${prefill.from ?? ''}`} prefill={prefill} onClose={close} />
}

function TradeSheetInner({ prefill, onClose }: { prefill: TradeSheetPrefill; onClose: () => void }) {
  const navigate = useNavigate()
  const isDesktop = useIsDesktop()
  const { authenticated, login, connectWallet } = usePrivy()
  const wallet = useActiveSolanaWallet()
  const refreshPositions = usePositionStore((s) => s.refresh)

  const { coin, from } = prefill
  const [showChart, setShowChart] = useState(true)
  const [side, setSide] = useState(prefill.side)
  const [leverage, setLeverage] = useState(clampLev(prefill.leverage || 5))
  const [amountStr, setAmountStr] = useState('25')
  const [payToken, setPayToken] = useState<PayToken>('SOL')
  const [stats, setStats] = useState<JupMarketStats | null>(null)
  const [solPrice, setSolPrice] = useState<number | null>(null)
  const [quote, setQuote] = useState<OpenPositionQuote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })

  const amount = Math.max(0, parseFloat(amountStr) || 0)
  const sideColor = side === 'long' ? LONG : SHORT
  const busy = phase.kind === 'signing' || phase.kind === 'submitting'
  const payPrice = payToken === 'USDC' ? 1 : solPrice
  const belowMin = amount < MIN_COLLATERAL_USD

  // Mark price for the market + SOL price for converting the pay amount.
  useEffect(() => {
    const ctrl = new AbortController()
    const load = () => {
      fetchMarketStats(coin, ctrl.signal).then(setStats).catch(() => {})
      fetchMarketStats('SOL', ctrl.signal).then((s) => setSolPrice(s.price)).catch(() => {})
    }
    load()
    const id = setInterval(load, 15_000)
    return () => { ctrl.abort(); clearInterval(id) }
  }, [coin])

  const isCoreJlp = isJupCoin(coin)
  const maxCoinLev = PERP_META[coin].maxLev

  // Live quote from Jupiter JLP (needs a wallet; GUM beta markets route to jup.ag/perps).
  useEffect(() => {
    setQuote(null)
    setQuoteError(null)
    if (!isJupCoin(coin) || !wallet || belowMin || !payPrice || phase.kind === 'done') return
    const jupCoin = coin
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      buildOpenPosition({
        walletAddress: wallet.address, coin: jupCoin, side, leverage: Math.min(leverage, maxCoinLev),
        collateralUsd: amount, payToken, payTokenPriceUsd: payPrice,
      }, ctrl.signal)
        .then((b) => setQuote(b.quote))
        .catch((e) => { if (!ctrl.signal.aborted) setQuoteError(e instanceof Error ? e.message : 'Quote failed') })
    }, 400)
    return () => { ctrl.abort(); clearTimeout(t) }
  }, [coin, wallet?.address, side, leverage, maxCoinLev, amount, payToken, payPrice])

  // Local estimate until a quote arrives (or when no wallet is connected).
  const est = useMemo(() => {
    const px = stats?.price ?? 0
    return {
      entryPx: px,
      sizeUsd: amount * leverage,
      liqPx: px ? (side === 'long' ? px * (1 - 1 / leverage) : px * (1 + 1 / leverage)) : 0,
    }
  }, [stats?.price, amount, leverage, side])

  const shown = quote ?? est
  const fees = quote ? quote.openFeeUsd + quote.priceImpactFeeUsd : null
  const copyFeeUsd = computeCopyFeeUsd(shown.sizeUsd, Boolean(from))
  const username = useAuthStore((s) => s.username)

  async function submit() {
    if (!isJupCoin(coin)) {
      window.open(`https://jup.ag/perps/${side}/USDC-${coin}`, '_blank', 'noopener,noreferrer')
      return
    }
    if (!authenticated) { login(); return }
    if (!wallet) { connectWallet(); return }
    if (belowMin || !payPrice || busy) return
    try {
      setPhase({ kind: 'signing' })
      // Rebuild right before signing so the blockhash and price are fresh.
      const built = await buildOpenPosition({
        walletAddress: wallet.address, coin, side, leverage: Math.min(leverage, maxCoinLev),
        collateralUsd: amount, payToken, payTokenPriceUsd: payPrice,
      })
      const tx = VersionedTransaction.deserialize(Buffer.from(built.serializedTxBase64, 'base64'))
      const signed = await wallet.signTransaction(tx)
      setPhase({ kind: 'submitting' })
      const txid = await executeSignedTx(Buffer.from(signed.serialize()).toString('base64'))
      setPhase({ kind: 'done', txid })
      if (from) {
        const notional = built.quote.sizeUsd || shown.sizeUsd
        recordCopyTrade({
          copier: username,
          leader: from,
          kind: 'perp',
          asset: `${coin}-PERP`,
          side,
          notionalUsd: notional,
          feeUsd: computeCopyFeeUsd(notional, true),
          txSignature: txid,
        })
      }
      refreshPositions(wallet.address)
    } catch (e) {
      setPhase({ kind: 'error', message: e instanceof Error ? e.message : 'Trade failed' })
    }
  }

  const buttonLabel = !isCoreJlp
    ? `Trade ${coin} on Jupiter GUM ↗`
    : !authenticated
      ? 'Sign in to trade'
      : !wallet
        ? 'Connect Solana wallet'
        : belowMin
          ? `Min ${fmtUsd(MIN_COLLATERAL_USD)} collateral`
          : phase.kind === 'signing'
            ? 'Confirm in wallet…'
            : phase.kind === 'submitting'
              ? 'Submitting…'
              : `${side === 'long' ? 'Long' : 'Short'} ${coin} ${leverage.toFixed(1)}×`
  const buttonDisabled = isCoreJlp && (busy || (authenticated && !!wallet && belowMin))

  return (
    <div className={isDesktop ? 'modal-center-overlay' : 'modal-overlay'} onClick={busy ? undefined : onClose}>
      <div
        className="bottom-sheet fade-in no-scrollbar"
        style={isDesktop
          ? { width: 456, maxWidth: 'calc(100vw - 32px)', maxHeight: '92dvh', overflowY: 'auto', padding: 20, borderRadius: 18, border: `1px solid ${C.divider}` }
          : { width: '100%', maxWidth: 430, maxHeight: '92dvh', overflowY: 'auto', padding: '16px 16px calc(20px + var(--safe-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: '#1E1E24', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {COIN_LOGO[coin] ? <img src={COIN_LOGO[coin]} alt="" style={{ width: 26, height: 26, objectFit: 'contain' }} /> : <span style={{ fontWeight: 700 }}>{coin[0]}</span>}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>{coin}-PERP</div>
            <div style={{ fontSize: 13, fontFamily: GEIST, color: C.secondary }}>
              {stats ? fmtPx(stats.price) : '…'}
              {stats && (
                <span style={{ marginLeft: 6, color: stats.change24hPct >= 0 ? LONG : SHORT }}>
                  {stats.change24hPct >= 0 ? '+' : ''}{stats.change24hPct.toFixed(2)}%
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label={showChart ? 'Hide chart' : 'Show live chart'}
            onClick={() => setShowChart((v) => !v)}
            style={{
              height: 30, padding: '0 9px', borderRadius: 999,
              background: showChart ? 'rgba(255,255,255,0.12)' : 'transparent',
              border: `1px solid ${C.divider}`,
              color: showChart ? '#fff' : C.secondary,
              display: 'inline-flex', alignItems: 'center', gap: 4,
              fontSize: 11.5, fontWeight: 600, cursor: 'pointer',
            }}
          >
            <CandlestickChart size={14} />
          </button>
          <button
            type="button"
            aria-label="Open full chart"
            onClick={() => { onClose(); navigate(`/perp/${coin}`) }}
            style={{
              height: 30, padding: '0 10px', borderRadius: 999,
              background: 'transparent', border: `1px solid ${C.divider}`,
              color: C.secondary, fontSize: 11.5, fontWeight: 600, cursor: 'pointer',
            }}
          >
            Full ↗
          </button>
          <button onClick={onClose} disabled={busy} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <X size={20} color={C.secondary} />
          </button>
        </div>

        {showChart && phase.kind !== 'done' && (
          <div style={{ marginTop: 12 }}>
            <PerpCandleChart coin={coin} livePrice={stats?.price} compact height={154} />
          </div>
        )}

        {from && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 12, fontSize: 12.5, color: C.secondary }}>
            <ArrowUpRight size={14} />
            Tailing <span style={{ color: '#EDEDF0', fontWeight: 600 }}>{from}</span>
            · {prefill.leverage}× {prefill.side}
          </div>
        )}

        {phase.kind === 'done' ? (
          <div style={{ textAlign: 'center', padding: '28px 0 8px' }}>
            <div style={{ fontSize: 18, fontWeight: 700, color: sideColor }}>Position opened</div>
            <div style={{ fontSize: 13.5, color: C.secondary, marginTop: 6 }}>
              {side === 'long' ? 'Long' : 'Short'} {coin} {leverage.toFixed(1)}× · {fmtUsd(shown.sizeUsd)} size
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
            {/* Side toggle */}
            <div style={{ display: 'flex', gap: 6, marginTop: 16, padding: 4, borderRadius: 12, background: '#0B0B0E', border: `1px solid ${C.divider}` }}>
              {(['long', 'short'] as const).map((s) => {
                const on = side === s
                const col = s === 'long' ? LONG : SHORT
                return (
                  <button
                    key={s}
                    onClick={() => setSide(s)}
                    disabled={busy}
                    style={{
                      flex: 1, height: 36, borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
                      fontSize: 14, fontWeight: 700,
                      border: on ? `1px solid ${col}66` : '1px solid transparent',
                      background: on ? `${col}1F` : 'transparent',
                      color: on ? col : C.secondary,
                    }}
                  >
                    {s === 'long' ? 'Long' : 'Short'}
                  </button>
                )
              })}
            </div>

            {/* Collateral */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 }}>
              <span className="trade-label">Collateral</span>
              <div style={{ display: 'flex', gap: 4 }}>
                {(['SOL', 'USDC'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setPayToken(t)}
                    disabled={busy}
                    className={`trade-chip${payToken === t ? ' on' : ''}`}
                  >
                    Pay {t}
                  </button>
                ))}
              </div>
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
              {payToken === 'SOL' && solPrice ? (
                <span style={{ fontSize: 12.5, color: C.secondary, fontFamily: GEIST }}>≈ {(amount / solPrice).toFixed(3)} SOL</span>
              ) : null}
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              {AMOUNT_CHIPS.map((a) => (
                <button key={a} onClick={() => setAmountStr(String(a))} disabled={busy} className={`trade-chip${amount === a ? ' on' : ''}`} style={{ flex: 1 }}>
                  ${a}
                </button>
              ))}
            </div>

            {/* Leverage */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 }}>
              <span className="trade-label">Leverage</span>
              <span style={{ fontSize: 15, fontWeight: 700, color: sideColor, fontFamily: GEIST }}>{leverage.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              className="lev-slider"
              min={MIN_LEVERAGE} max={MAX_LEVERAGE} step={0.1}
              value={leverage}
              disabled={busy}
              onChange={(e) => setLeverage(clampLev(parseFloat(e.target.value)))}
              style={{ accentColor: sideColor, width: '100%', marginTop: 10 }}
            />
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              {LEV_CHIPS.map((l) => (
                <button key={l} onClick={() => setLeverage(l)} disabled={busy} className={`trade-chip${leverage === l ? ' on' : ''}`} style={{ flex: 1 }}>
                  {l}×
                </button>
              ))}
            </div>

            {/* Summary */}
            <div style={{ marginTop: 18, padding: '12px 14px', borderRadius: 12, background: '#0B0B0E', border: `1px solid ${C.divider}`, display: 'flex', flexDirection: 'column', gap: 7 }}>
              <SummaryRow label="Size" value={fmtUsd(shown.sizeUsd)} />
              <SummaryRow label={quote ? 'Entry' : 'Entry (est.)'} value={fmtPx(shown.entryPx)} />
              <SummaryRow label={quote ? 'Liq. price' : 'Liq. price (est.)'} value={fmtPx(shown.liqPx)} valueColor={SHORT} />
              {fees != null && <SummaryRow label="Jupiter fees" value={fmtUsd(fees)} />}
              {from && copyFeeUsd > 0 && (
                <SummaryRow label={`yuso routing (${(COPY_FEE_BPS / 100).toFixed(2)}%)`} value={fmtUsd(copyFeeUsd)} />
              )}
            </div>

            {(phase.kind === 'error' || quoteError) && (
              <div style={{ marginTop: 10, fontSize: 12.5, color: SHORT, lineHeight: '17px' }}>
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
              Executed on Jupiter Perps. Leverage can liquidate you fast.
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
      <span style={{ color: valueColor ?? '#EDEDF0', fontFamily: GEIST, fontWeight: 500 }}>{value}</span>
    </div>
  )
}
