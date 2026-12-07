import { useEffect, useMemo, useState } from 'react'
import { usePrivy } from '@privy-io/react-auth'
import { VersionedTransaction } from '@solana/web3.js'
import { ExternalLink } from 'lucide-react'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { usePositionStore } from '@/stores/usePositionStore'
import { useDepositModalStore } from '@/stores/useDepositModalStore'
import { fetchWalletBalances, type WalletBalances } from '@/lib/portfolio'
import { GAS_RESERVE_SOL } from '@/lib/jupSwap'
import {
  buildOpenPosition,
  executeSignedTx,
  fetchMarketStats,
  isJupCoin,
  MIN_COLLATERAL_USD,
  MIN_LEVERAGE,
  PERP_META,
  type JupMarketStats,
  type OpenPositionQuote,
  type PayToken,
  type PerpCoin,
} from '@/lib/jupPerps'

const GEIST = "'Geist', system-ui, sans-serif"
const LONG_GREEN = '#22C55E'
const SHORT_RED = '#EF4444'
const PCT_STOPS = [0, 25, 50, 75, 100]

type Phase =
  | { kind: 'idle' }
  | { kind: 'signing' }
  | { kind: 'submitting' }
  | { kind: 'done'; txid: string }
  | { kind: 'error'; message: string }

interface PerpTradePanelProps {
  coin: PerpCoin
  side: 'long' | 'short'
  onSideChange: (side: 'long' | 'short') => void
}

function fmtPx(px: number): string {
  if (!px || !Number.isFinite(px)) return '—'
  if (px >= 1000) return `$${px.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  if (px >= 1) return `$${px.toFixed(2)}`
  return `$${px.toFixed(4)}`
}

function fmtUsd(v: number): string {
  if (!Number.isFinite(v)) return '$0.00'
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export default function PerpTradePanel({ coin, side, onSideChange }: PerpTradePanelProps) {
  const { authenticated, login, connectWallet } = usePrivy()
  const wallet = useActiveSolanaWallet()
  const refreshPositions = usePositionStore((s) => s.refresh)
  const openNotionalUsd = usePositionStore((s) => s.openNotionalUsd)

  const meta = PERP_META[coin]
  const isCoreJlp = isJupCoin(coin)
  const maxLev = meta.maxLev

  const [leverage, setLeverage] = useState(5)
  const [amountStr, setAmountStr] = useState('50')
  const [payToken, setPayToken] = useState<PayToken>('SOL')
  const [stats, setStats] = useState<JupMarketStats | null>(null)
  const [solPrice, setSolPrice] = useState<number | null>(null)
  const [balances, setBalances] = useState<WalletBalances | null>(null)
  const [quote, setQuote] = useState<OpenPositionQuote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })

  // Clamp leverage when switching coins (e.g. ZEC max 25x)
  useEffect(() => {
    setLeverage((l) => Math.min(maxLev, Math.max(MIN_LEVERAGE, l)))
    setQuote(null)
    setQuoteError(null)
    setPhase({ kind: 'idle' })
  }, [coin, maxLev])

  useEffect(() => {
    const ctrl = new AbortController()
    const load = () => {
      fetchMarketStats(coin, ctrl.signal).then(setStats).catch(() => {})
      fetchMarketStats('SOL', ctrl.signal).then((s) => setSolPrice(s.price)).catch(() => {})
    }
    load()
    const id = window.setInterval(load, 10_000)
    return () => { ctrl.abort(); window.clearInterval(id) }
  }, [coin])

  useEffect(() => {
    if (!wallet?.address) { setBalances(null); return }
    let active = true
    fetchWalletBalances(wallet.address)
      .then((bal) => {
        if (!active) return
        setBalances(bal)
        // Auto-pick whichever asset actually has spendable funds
        const spendableSolUsd = Math.max(0, bal.sol - GAS_RESERVE_SOL) * bal.solPrice
        if (bal.usdc >= MIN_COLLATERAL_USD && spendableSolUsd < MIN_COLLATERAL_USD) {
          setPayToken('USDC')
        } else if (spendableSolUsd >= MIN_COLLATERAL_USD && bal.usdc < MIN_COLLATERAL_USD) {
          setPayToken('SOL')
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [wallet?.address])

  const usdcBalance = balances?.usdc ?? null
  const spendableSolUsd = balances ? Math.max(0, balances.sol - GAS_RESERVE_SOL) * balances.solPrice : null
  const activePayBalanceUsd = payToken === 'SOL' ? spendableSolUsd : usdcBalance

  const amount = Math.max(0, parseFloat(amountStr) || 0)
  const payPrice = payToken === 'USDC' ? 1 : solPrice
  const belowMin = amount < MIN_COLLATERAL_USD
  const insufficientBalance = Boolean(
    isCoreJlp && authenticated && wallet && activePayBalanceUsd != null && amount > activePayBalanceUsd + 0.01,
  )
  const busy = phase.kind === 'signing' || phase.kind === 'submitting'
  const sideColor = side === 'long' ? LONG_GREEN : SHORT_RED

  // Live Jupiter JLP quote
  useEffect(() => {
    setQuote(null)
    setQuoteError(null)
    if (!isJupCoin(coin) || !wallet || belowMin || insufficientBalance || !payPrice || phase.kind === 'done') return
    const ctrl = new AbortController()
    const t = window.setTimeout(() => {
      buildOpenPosition({
        walletAddress: wallet.address,
        coin,
        side,
        leverage: Math.min(leverage, maxLev),
        collateralUsd: amount,
        payToken,
        payTokenPriceUsd: payPrice,
      }, ctrl.signal)
        .then((b) => setQuote(b.quote))
        .catch((e) => {
          if (!ctrl.signal.aborted) setQuoteError(e instanceof Error ? e.message : 'Quote failed')
        })
    }, 380)
    return () => { ctrl.abort(); window.clearTimeout(t) }
  }, [coin, wallet?.address, side, leverage, maxLev, amount, payToken, payPrice, belowMin, insufficientBalance, phase.kind])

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
  const sliderMax = activePayBalanceUsd && activePayBalanceUsd >= MIN_COLLATERAL_USD ? activePayBalanceUsd : 500
  const sliderPct = Math.min(100, Math.max(0, Math.round((amount / sliderMax) * 100)))
  const coinQty = shown.entryPx > 0 ? shown.sizeUsd / shown.entryPx : 0

  const levPresets = useMemo(
    () => [2, 5, 10, 25, 50].filter((l) => l <= maxLev),
    [maxLev],
  )

  async function submit() {
    if (!isJupCoin(coin)) {
      window.open(`https://jup.ag/perps/${side}/USDC-${coin}`, '_blank', 'noopener,noreferrer')
      return
    }
    if (!authenticated) { login(); return }
    if (!wallet) { connectWallet(); return }
    if (belowMin || insufficientBalance || !payPrice || busy) return
    try {
      setPhase({ kind: 'signing' })
      const built = await buildOpenPosition({
        walletAddress: wallet.address,
        coin,
        side,
        leverage: Math.min(leverage, maxLev),
        collateralUsd: amount,
        payToken,
        payTokenPriceUsd: payPrice,
      })
      const tx = VersionedTransaction.deserialize(Buffer.from(built.serializedTxBase64, 'base64'))
      const signed = await wallet.signTransaction(tx)
      setPhase({ kind: 'submitting' })
      const txid = await executeSignedTx(Buffer.from(signed.serialize()).toString('base64'))
      setPhase({ kind: 'done', txid })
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
          ? `Min $${MIN_COLLATERAL_USD} collateral`
          : insufficientBalance
            ? 'Insufficient balance'
            : phase.kind === 'signing'
              ? 'Confirm in wallet…'
              : phase.kind === 'submitting'
                ? 'Submitting…'
                : `${side === 'long' ? 'Long' : 'Short'} ${coin} · ${leverage}×`

  const buttonDisabled = isCoreJlp && (busy || (authenticated && !!wallet && (belowMin || insufficientBalance)))

  return (
    <div
      style={{
        background: '#050507',
        border: '1px solid #22232A',
        borderRadius: 14,
        padding: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        alignSelf: 'start',
        flexShrink: 0,
        maxHeight: '100%',
        overflowY: 'auto',
        scrollbarWidth: 'none',
        fontFamily: GEIST,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {/* Long / Short Segmented Toggle (Axiom style) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 6,
          padding: 3,
          background: '#0C0C10',
          borderRadius: 10,
          border: '1px solid #1C1C23',
        }}
      >
        {(['long', 'short'] as const).map((s) => {
          const on = side === s
          const bg = s === 'long' ? LONG_GREEN : SHORT_RED
          return (
            <button
              key={s}
              type="button"
              onClick={() => { onSideChange(s); setPhase({ kind: 'idle' }) }}
              style={{
                height: 34,
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                background: on ? bg : 'transparent',
                color: on ? '#050507' : '#A1A1AA',
                fontSize: 13,
                fontWeight: 700,
                fontFamily: GEIST,
                transition: 'background-color 120ms, color 120ms',
              }}
            >
              {s === 'long' ? 'Long' : 'Short'}
            </button>
          )
        })}
      </div>

      {/* Mode + Leverage Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ color: '#fff', fontWeight: 600, borderBottom: '1.5px solid #fff', paddingBottom: 2 }}>
            Market
          </span>
          <span style={{ color: '#52525B', fontWeight: 500 }}>
            {isCoreJlp ? 'JLP' : 'GUM'}
          </span>
        </div>
        <div
          style={{
            padding: '3px 8px',
            borderRadius: 6,
            background: '#111116',
            border: '1px solid #23232B',
            color: '#E4E4E7',
            fontSize: 11.5,
            fontWeight: 600,
          }}
        >
          Leverage: <span style={{ color: '#fff' }}>{leverage}×</span>
        </div>
      </div>

      {/* Collateral Amount Box */}
      <div
        style={{
          background: '#0B0B0F',
          border: '1px solid #1E1E26',
          borderRadius: 10,
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: '#71717A' }}>
          <span>Collateral</span>
          <div style={{ display: 'inline-flex', gap: 4 }}>
            {(['USDC', 'SOL'] as const).map((tok) => {
              const on = payToken === tok
              return (
                <button
                  key={tok}
                  type="button"
                  onClick={() => setPayToken(tok)}
                  style={{
                    background: on ? '#1D1D25' : 'transparent',
                    border: on ? '1px solid #2F2F3B' : '1px solid transparent',
                    borderRadius: 5,
                    padding: '1px 6px',
                    fontSize: 10.5,
                    fontWeight: 600,
                    color: on ? '#fff' : '#71717A',
                    cursor: 'pointer',
                    fontFamily: GEIST,
                  }}
                >
                  {tok}
                </button>
              )
            })}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <input
            type="text"
            inputMode="decimal"
            value={amountStr}
            onChange={(e) => { setAmountStr(e.target.value.replace(/[^0-9.]/g, '')); setPhase({ kind: 'idle' }) }}
            placeholder="0.00"
            style={{
              width: '100%',
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: '#FFFFFF',
              fontSize: 18,
              fontWeight: 600,
              fontFamily: GEIST,
            }}
          />
          <span style={{ fontSize: 12, fontWeight: 600, color: '#A1A1AA', flexShrink: 0 }}>
            USD
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: '#71717A' }}>
          <span>Size</span>
          <span style={{ color: '#D4D4D8', fontWeight: 500 }}>
            {coinQty > 0 ? `${coinQty >= 10 ? coinQty.toFixed(2) : coinQty.toFixed(4)} ${coin}` : `0 ${coin}`}
          </span>
        </div>
      </div>

      {/* Percentage Slider (0% - 100%) — visible gray track + milestone dots + crisp small thumb */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '2px 0' }}>
        <div style={{ position: 'relative', height: 16, display: 'flex', alignItems: 'center' }}>
          {/* Full gray track line */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              height: 2,
              borderRadius: 999,
              background: '#383844',
              pointerEvents: 'none',
            }}
          />
          {/* Filled active segment */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              width: `${sliderPct}%`,
              height: 2,
              borderRadius: 999,
              background: sideColor,
              pointerEvents: 'none',
            }}
          />
          {/* Milestone stop dots along the line */}
          {PCT_STOPS.map((p) => {
            const reached = sliderPct >= p
            return (
              <span
                key={p}
                style={{
                  position: 'absolute',
                  left: `${p}%`,
                  transform: 'translateX(-50%)',
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: reached ? sideColor : '#2B2B35',
                  border: `1.5px solid ${reached ? sideColor : '#4A4A58'}`,
                  pointerEvents: 'none',
                  zIndex: 1,
                }}
              />
            )
          })}
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={sliderPct}
            onChange={(e) => {
              const pct = Number(e.target.value)
              const val = Math.round((sliderMax * pct) / 100)
              setAmountStr(String(val))
              setPhase({ kind: 'idle' })
            }}
            className="term-slider"
            style={{
              ['--term-accent' as string]: sideColor,
            }}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#71717A' }}>
          {PCT_STOPS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                const val = p === 0 ? MIN_COLLATERAL_USD : Math.round((sliderMax * p) / 100)
                setAmountStr(String(val))
                setPhase({ kind: 'idle' })
              }}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                color: Math.abs(sliderPct - p) <= 3 ? '#fff' : '#71717A',
                fontSize: 10.5,
                fontWeight: Math.abs(sliderPct - p) <= 3 ? 600 : 500,
                fontFamily: GEIST,
              }}
            >
              {p}%
            </button>
          ))}
        </div>
      </div>

      {/* Leverage Quick Selector */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: '#71717A' }}>
          <span>Leverage</span>
          <span style={{ color: '#A1A1AA' }}>Max {maxLev}×</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${levPresets.length}, 1fr)`, gap: 5 }}>
          {levPresets.map((l) => {
            const on = leverage === l
            return (
              <button
                key={l}
                type="button"
                onClick={() => setLeverage(l)}
                style={{
                  height: 26,
                  borderRadius: 6,
                  background: on ? 'rgba(255,255,255,0.12)' : '#0D0D12',
                  border: on ? '1px solid rgba(255,255,255,0.35)' : '1px solid #1C1C23',
                  color: on ? '#fff' : '#8E8E93',
                  fontSize: 11.5,
                  fontWeight: on ? 700 : 500,
                  fontFamily: GEIST,
                  cursor: 'pointer',
                }}
              >
                {l}×
              </button>
            )
          })}
        </div>
      </div>

      {/* Execute CTA */}
      <button
        type="button"
        disabled={buttonDisabled}
        onClick={submit}
        className="pressable"
        style={{
          width: '100%',
          height: 42,
          borderRadius: 10,
          border: 'none',
          cursor: buttonDisabled ? 'not-allowed' : 'pointer',
          opacity: buttonDisabled && !insufficientBalance ? 0.45 : 1,
          background: insufficientBalance ? '#22232A' : (isCoreJlp ? sideColor : '#FFFFFF'),
          color: insufficientBalance ? '#71717A' : '#050507',
          fontSize: 13.5,
          fontWeight: 700,
          fontFamily: GEIST,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
        }}
      >
        {buttonLabel}
      </button>

      {/* Quote / Status Feedback */}
      {phase.kind === 'done' && (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 8,
            background: 'rgba(34, 197, 94, 0.1)',
            border: '1px solid rgba(34, 197, 94, 0.35)',
            fontSize: 11.5,
            color: '#22C55E',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>Order filled</span>
          <a
            href={`https://solscan.io/tx/${phase.txid}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: '#22C55E', display: 'inline-flex', alignItems: 'center', gap: 3, textDecoration: 'none', fontWeight: 600 }}
          >
            Solscan <ExternalLink size={11} />
          </a>
        </div>
      )}

      {(phase.kind === 'error' || quoteError) && (
        <div style={{ fontSize: 11.5, color: SHORT_RED, lineHeight: '15px' }}>
          {phase.kind === 'error' ? phase.message : quoteError}
        </div>
      )}

      {/* Order Summary Breakdown (Axiom bottom rows) */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
          paddingTop: 10,
          borderTop: '1px solid #18181F',
          fontSize: 11.5,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#71717A' }}>Position Size</span>
          <span style={{ color: '#E4E4E7', fontWeight: 600 }}>{fmtUsd(shown.sizeUsd)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#71717A' }}>Entry Price</span>
          <span style={{ color: '#E4E4E7', fontWeight: 500 }}>{fmtPx(shown.entryPx)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#71717A' }}>Est. Liq. Price</span>
          <span style={{ color: '#F59E0B', fontWeight: 600 }}>{shown.liqPx ? fmtPx(shown.liqPx) : '—'}</span>
        </div>
        {fees != null && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#71717A' }}>Est. Fees</span>
            <span style={{ color: '#A1A1AA' }}>{fmtUsd(fees)}</span>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid #14141A' }}>
          <span style={{ color: '#71717A' }}>Available {payToken}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: '#E4E4E7', fontWeight: 500 }}>
              {payToken === 'SOL'
                ? balances != null
                  ? `${balances.sol.toFixed(3)} SOL`
                  : '—'
                : usdcBalance != null
                  ? fmtUsd(usdcBalance)
                  : '—'}
            </span>
            <button
              type="button"
              onClick={() => useDepositModalStore.getState().open(payToken)}
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: 'none',
                borderRadius: 999,
                padding: '1px 7px',
                color: '#FFFFFF',
                fontSize: 10.5,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: GEIST,
              }}
            >
              + Deposit
            </button>
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#71717A' }}>Open Exposure</span>
          <span style={{ color: '#E4E4E7', fontWeight: 500 }}>{fmtUsd(openNotionalUsd)}</span>
        </div>
      </div>
    </div>
  )
}
