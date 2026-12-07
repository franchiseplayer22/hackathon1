import { useEffect, useMemo, useState } from 'react'
import { usePrivy } from '@privy-io/react-auth'
import { VersionedTransaction } from '@solana/web3.js'
import { ExternalLink } from 'lucide-react'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { usePositionStore } from '@/stores/usePositionStore'
import { useUpDownStore } from '@/stores/useUpDownStore'
import { useDepositModalStore } from '@/stores/useDepositModalStore'
import { fetchWalletBalances, fetchExtraTokens, type WalletBalances } from '@/lib/portfolio'
import { ensureUsdcForBet, GAS_RESERVE_SOL } from '@/lib/jupSwap'
import {
  buildBuyOrder,
  buildClosePosition,
  executePredTx,
  sendSignedToRpc,
  fmtCents,
  MIN_ORDER_USD,
  simulateBuyLiquidity,
} from '@/lib/jupPredict'
import { fmtCountdown, UPDOWN_TF_LABEL, type UpDownRound } from '@/lib/jupUpDown'

const GEIST = "'Geist', system-ui, sans-serif"
const UP_GREEN = '#22C55E'
const DOWN_RED = '#EF4444'
const PCT_STOPS = [0, 25, 50, 75, 100]
const QUICK_AMOUNTS = [10, 25, 50, 100]

type Phase =
  | { kind: 'idle' }
  | { kind: 'swapping' }
  | { kind: 'signing' }
  | { kind: 'submitting' }
  | { kind: 'done'; txid: string }
  | { kind: 'error'; message: string }

interface UpDownTradePanelProps {
  round: UpDownRound | null
  side: 'up' | 'down'
  onSideChange: (side: 'up' | 'down') => void
}

function fmtUsd(v: number): string {
  if (!Number.isFinite(v)) return '$0.00'
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export default function UpDownTradePanel({ round, side, onSideChange }: UpDownTradePanelProps) {
  const { authenticated, login, connectWallet } = usePrivy()
  const wallet = useActiveSolanaWallet()
  const refreshPositions = usePositionStore((s) => s.refresh)
  const predPositions = usePositionStore((s) => s.predPositions)
  const book = useUpDownStore((s) => s.book)
  const bookMarketId = useUpDownStore((s) => s.bookMarketId)

  const [tradeMode, setTradeMode] = useState<'buy' | 'sell'>('buy')
  const [amountStr, setAmountStr] = useState('25')
  const [balances, setBalances] = useState<WalletBalances | null>(null)
  const [extraStablesUsd, setExtraStablesUsd] = useState(0)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    setPhase({ kind: 'idle' })
  }, [round?.eventId, side, tradeMode])

  useEffect(() => {
    if (!wallet?.address) { setBalances(null); setExtraStablesUsd(0); return }
    let active = true
    fetchWalletBalances(wallet.address).then((bal) => { if (active) setBalances(bal) }).catch(() => {})
    fetchExtraTokens(wallet.address)
      .then((tokens) => { if (active) setExtraStablesUsd(tokens.filter((t) => t.isStable).reduce((s, t) => s + t.usd, 0)) })
      .catch(() => {})
    return () => { active = false }
  }, [wallet?.address])

  const usdcBalance = balances?.usdc ?? null
  const spendableSolUsd = balances ? Math.max(0, balances.sol - GAS_RESERVE_SOL) * balances.solPrice : 0
  const totalSpendableUsd = balances ? balances.usdc + extraStablesUsd + spendableSolUsd : null

  const targetMarketIdForSell =
    side === 'up'
      ? round?.upMarket.marketId
      : (round?.downMarket ?? round?.upMarket)?.marketId
  const openPosition = predPositions.find(
    (p) => p.marketId === targetMarketIdForSell && p.contracts > 0,
  ) ?? null

  const activeBook = round && bookMarketId === round.upMarket.marketId ? book : null
  const amount = Math.max(0, parseFloat(amountStr) || 0)
  const belowMin = amount < MIN_ORDER_USD
  const insufficientBalance = Boolean(
    authenticated && wallet && totalSpendableUsd != null && amount > totalSpendableUsd + 0.01,
  )
  const busy = phase.kind === 'swapping' || phase.kind === 'signing' || phase.kind === 'submitting'
  const willAutoSwap = Boolean(
    balances && amount >= MIN_ORDER_USD && balances.usdc < amount - 0.01 && totalSpendableUsd != null && totalSpendableUsd >= amount,
  )
  const willAutoSwapSol = willAutoSwap && extraStablesUsd < amount - (balances?.usdc ?? 0) - 0.01
  const sideColor = side === 'up' ? UP_GREEN : DOWN_RED

  // Live best-ask & liquidity simulation from Jupiter CLOB
  const liq = useMemo(() => {
    if (!activeBook) return null
    return simulateBuyLiquidity(activeBook, side === 'up', amount || MIN_ORDER_USD)
  }, [activeBook, side, amount])

  const upAsk = useMemo(() => {
    if (activeBook && activeBook.noBids.length > 0) {
      return Math.max(0.01, Math.min(0.99, 1 - activeBook.noBids[0].price))
    }
    return round?.upPrice ?? 0.5
  }, [activeBook, round?.upPrice])

  const downAsk = useMemo(() => {
    if (activeBook && activeBook.yesBids.length > 0) {
      return Math.max(0.01, Math.min(0.99, 1 - activeBook.yesBids[0].price))
    }
    return round?.downPrice ?? 0.5
  }, [activeBook, round?.downPrice])

  const avgPx = liq?.avgFillPx ?? (side === 'up' ? upAsk : downAsk)
  const estShares = liq && amount > 0 ? liq.estContracts : avgPx > 0 ? amount / avgPx : 0
  const maxPayout = estShares
  const estProfitPct = amount > 0 && maxPayout > amount ? ((maxPayout - amount) / amount) * 100 : 0

  const bookMaxUsd = liq?.totalAvailableUsd ?? 500
  const sliderMax = Math.max(
    MIN_ORDER_USD,
    Math.min(
      bookMaxUsd >= MIN_ORDER_USD ? bookMaxUsd : 500,
      totalSpendableUsd != null && totalSpendableUsd >= MIN_ORDER_USD ? totalSpendableUsd : 500,
    ),
  )
  const sliderPct = Math.min(100, Math.max(0, Math.round((amount / sliderMax) * 100)))

  const targetMarket =
    side === 'up'
      ? round?.upMarket ?? null
      : round?.downMarket ?? round?.upMarket ?? null
  // Jupiter Up/Down events split into two dedicated markets: `-0` (Up, buyYes: true) and `-1` (Down, buyYes: true).
  const targetIsYes = side === 'up' ? true : round?.downMarket ? true : false

  const timeLeftMs = round ? Math.max(0, round.windowEndMs - nowMs) : 0
  const isUpcoming = round ? nowMs < round.windowStartMs : false

  async function submit() {
    if (!round || !targetMarket) return
    if (!authenticated) { login(); return }
    if (!wallet) { connectWallet(); return }
    if (belowMin || insufficientBalance || busy) return
    try {
      await ensureUsdcForBet({
        wallet,
        requiredUsd: amount,
        onSwapping: () => setPhase({ kind: 'swapping' }),
      })
      setPhase({ kind: 'signing' })
      const built = await buildBuyOrder({
        ownerPubkey: wallet.address,
        marketId: targetMarket.marketId,
        isYes: targetIsYes,
        amountUsd: amount,
      })
      const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64'))
      const signed = await wallet.signTransaction(tx)
      setPhase({ kind: 'submitting' })
      const txid = await executePredTx(Buffer.from(signed.serialize()).toString('base64'), built.context)
      setPhase({ kind: 'done', txid })
      refreshPositions(wallet.address)
      fetchWalletBalances(wallet.address).then(setBalances).catch(() => {})
    } catch (e) {
      setPhase({ kind: 'error', message: e instanceof Error ? e.message : 'Order failed' })
    }
  }

  async function submitSell() {
    if (!openPosition) return
    if (!authenticated) { login(); return }
    if (!wallet) { connectWallet(); return }
    if (busy) return
    try {
      setPhase({ kind: 'signing' })
      const built = await buildClosePosition(openPosition.pubkey, wallet.address)
      const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64'))
      const signed = await wallet.signTransaction(tx)
      const signedBytes = signed.serialize()
      setPhase({ kind: 'submitting' })
      let txid: string
      if (built.context) {
        txid = await executePredTx(Buffer.from(signedBytes).toString('base64'), built.context)
      } else {
        txid = await sendSignedToRpc(signedBytes)
      }
      setPhase({ kind: 'done', txid })
      refreshPositions(wallet.address)
      setTimeout(() => refreshPositions(wallet.address), 5_000)
      setTimeout(() => refreshPositions(wallet.address), 12_000)
    } catch (e) {
      setPhase({ kind: 'error', message: e instanceof Error ? e.message : 'Close failed' })
    }
  }

  const buttonLabel = !round
    ? 'Loading live round…'
    : !authenticated
      ? 'Sign in to trade'
      : !wallet
        ? 'Connect Solana wallet'
        : belowMin
          ? `Min $${MIN_ORDER_USD} order`
          : insufficientBalance
            ? 'Insufficient balance'
            : phase.kind === 'swapping'
              ? 'Swapping → USDC…'
              : phase.kind === 'signing'
                ? 'Confirm in wallet…'
                : phase.kind === 'submitting'
                  ? 'Submitting…'
                  : willAutoSwap
                    ? `Swap & Buy ${side === 'up' ? 'Up' : 'Down'}`
                    : `Buy ${side === 'up' ? 'Up' : 'Down'} · ${fmtCents(avgPx)}`

  const buttonDisabled = !round || busy || (authenticated && !!wallet && (belowMin || insufficientBalance || Boolean(liq?.noLiquidity)))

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
      {/* Buy / Sell Mode Toggle */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 4,
          padding: 3,
          background: '#0C0C10',
          borderRadius: 10,
          border: '1px solid #1C1C23',
        }}
      >
        {(['buy', 'sell'] as const).map((m) => {
          const on = tradeMode === m
          return (
            <button
              key={m}
              type="button"
              onClick={() => setTradeMode(m)}
              style={{
                height: 30,
                borderRadius: 7,
                border: 'none',
                cursor: 'pointer',
                background: on ? (m === 'buy' ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)') : 'transparent',
                color: on ? (m === 'buy' ? UP_GREEN : DOWN_RED) : '#52525B',
                fontSize: 12,
                fontWeight: 700,
                fontFamily: GEIST,
                transition: 'background-color 120ms, color 120ms',
              }}
            >
              {m === 'buy' ? 'Buy' : 'Sell'}
            </button>
          )
        })}
      </div>

      {/* Up / Down Segmented Toggle (same geometry as Long / Short) */}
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
        {(['up', 'down'] as const).map((s) => {
          const on = side === s
          const bg = s === 'up' ? UP_GREEN : DOWN_RED
          const pxLabel = fmtCents(s === 'up' ? upAsk : downAsk)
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
              {s === 'up' ? `Up ${pxLabel}` : `Down ${pxLabel}`}
            </button>
          )
        })}
      </div>

      {/* ── SELL MODE ── */}
      {tradeMode === 'sell' && (
        <>
          {!openPosition ? (
            <div
              style={{
                padding: '24px 0',
                textAlign: 'center',
                fontSize: 13,
                color: '#52525B',
              }}
            >
              No open {side === 'up' ? 'Up' : 'Down'} position
            </div>
          ) : (
            <>
              {/* Position summary */}
              <div
                style={{
                  background: '#0B0B0F',
                  border: '1px solid #1E1E26',
                  borderRadius: 10,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  fontSize: 11.5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#71717A' }}>Contracts</span>
                  <span style={{ color: '#E4E4E7', fontWeight: 600 }}>{openPosition.contracts.toFixed(2)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#71717A' }}>Entry Price</span>
                  <span style={{ color: '#E4E4E7', fontWeight: 600 }}>{fmtCents(openPosition.avgPx)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#71717A' }}>Current Value</span>
                  <span style={{ color: '#E4E4E7', fontWeight: 600 }}>${openPosition.valueUsd.toFixed(2)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6, borderTop: '1px solid #14141A' }}>
                  <span style={{ color: '#71717A' }}>P&L</span>
                  <span style={{
                    color: openPosition.pnlUsd >= 0 ? UP_GREEN : DOWN_RED,
                    fontWeight: 700,
                  }}>
                    {openPosition.pnlUsd >= 0 ? '+' : ''}{openPosition.pnlUsd.toFixed(2)} ({openPosition.pnlPct >= 0 ? '+' : ''}{openPosition.pnlPct.toFixed(1)}%)
                  </span>
                </div>
              </div>

              {/* Sell CTA */}
              <button
                type="button"
                disabled={busy || !authenticated || !wallet}
                onClick={submitSell}
                className="pressable"
                style={{
                  width: '100%',
                  height: 42,
                  borderRadius: 10,
                  border: 'none',
                  cursor: busy ? 'not-allowed' : 'pointer',
                  opacity: busy ? 0.5 : 1,
                  background: DOWN_RED,
                  color: '#fff',
                  fontSize: 13.5,
                  fontWeight: 700,
                  fontFamily: GEIST,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                {!authenticated
                  ? 'Sign in to trade'
                  : !wallet
                    ? 'Connect wallet'
                    : phase.kind === 'signing'
                      ? 'Confirm in wallet…'
                      : phase.kind === 'submitting'
                        ? 'Submitting…'
                        : `Sell ${side === 'up' ? 'Up' : 'Down'} · ${openPosition.contracts.toFixed(2)} contracts`}
              </button>
            </>
          )}

          {/* Fill / Error Feedback (shared) */}
          {phase.kind === 'done' && (
            <div style={{ padding: '8px 10px', borderRadius: 8, background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.35)', fontSize: 11.5, color: UP_GREEN, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>Position closed</span>
              <a href={`https://solscan.io/tx/${phase.txid}`} target="_blank" rel="noopener noreferrer" style={{ color: UP_GREEN, display: 'inline-flex', alignItems: 'center', gap: 3, textDecoration: 'none', fontWeight: 600 }}>
                Solscan <ExternalLink size={11} />
              </a>
            </div>
          )}
          {phase.kind === 'error' && (
            <div style={{ fontSize: 11.5, color: DOWN_RED, lineHeight: '15px' }}>{phase.message}</div>
          )}
        </>
      )}

      {/* ── BUY MODE ── */}
      {tradeMode === 'buy' && <>

      {/* Mode + Round Countdown Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ color: '#fff', fontWeight: 600, borderBottom: '1.5px solid #fff', paddingBottom: 2 }}>
            Market
          </span>
          <span style={{ color: '#52525B', fontWeight: 500 }}>
            {round ? UPDOWN_TF_LABEL[round.timeframe] : 'Up/Down'}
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
          {round ? (isUpcoming ? 'Upcoming' : fmtCountdown(timeLeftMs)) : '—'}
        </div>
      </div>

      {/* Amount Box */}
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
          <span>Amount</span>
          <span style={{ color: '#A1A1AA', fontWeight: 600 }}>USDC</span>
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
          <span>Est. Shares</span>
          <span style={{ color: '#D4D4D8', fontWeight: 500 }}>
            {estShares > 0 ? `${estShares.toFixed(1)} ${side === 'up' ? 'Up' : 'Down'}` : '0'}
          </span>
        </div>
      </div>

      {/* Money Terminal Slider (visible gray track + milestone dots + crisp 11px thumb) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '2px 0' }}>
        <div style={{ position: 'relative', height: 16, display: 'flex', alignItems: 'center' }}>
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
            style={{ ['--term-accent' as string]: sideColor }}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#71717A' }}>
          {PCT_STOPS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                const val = p === 0 ? MIN_ORDER_USD : Math.round((sliderMax * p) / 100)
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

      {/* Quick Dollar Presets */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
        {QUICK_AMOUNTS.map((v) => {
          const on = Math.round(amount) === v
          return (
            <button
              key={v}
              type="button"
              onClick={() => { setAmountStr(String(v)); setPhase({ kind: 'idle' }) }}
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
              ${v}
            </button>
          )
        })}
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
          background: insufficientBalance ? '#22232A' : sideColor,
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

      {/* Fill / Error Feedback */}
      {phase.kind === 'done' && (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 8,
            background: 'rgba(34, 197, 94, 0.1)',
            border: '1px solid rgba(34, 197, 94, 0.35)',
            fontSize: 11.5,
            color: UP_GREEN,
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
            style={{ color: UP_GREEN, display: 'inline-flex', alignItems: 'center', gap: 3, textDecoration: 'none', fontWeight: 600 }}
          >
            Solscan <ExternalLink size={11} />
          </a>
        </div>
      )}

      {phase.kind === 'error' && (
        <div style={{ fontSize: 11.5, color: DOWN_RED, lineHeight: '15px' }}>
          {phase.message}
        </div>
      )}

      {/* Payout & Orderbook Breakdown */}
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
          <span style={{ color: '#71717A' }}>Avg Price</span>
          <span style={{ color: '#E4E4E7', fontWeight: 600 }}>{fmtCents(avgPx)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#71717A' }}>Max Payout</span>
          <span style={{ color: UP_GREEN, fontWeight: 700 }}>
            {fmtUsd(maxPayout)}
            {estProfitPct > 0 ? ` (+${Math.round(estProfitPct)}%)` : ''}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#71717A' }}>Book Liquidity</span>
          <span style={{ color: '#E4E4E7', fontWeight: 500 }}>
            {liq ? fmtUsd(liq.totalAvailableUsd) : '—'}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid #14141A' }}>
          <span style={{ color: '#71717A' }}>
            {willAutoSwap ? 'Wallet (auto-swap)' : 'Available Balance'}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: '#E4E4E7', fontWeight: 500 }}>
              {totalSpendableUsd != null
                ? fmtUsd(totalSpendableUsd)
                : usdcBalance != null
                  ? fmtUsd(usdcBalance)
                  : '—'}
            </span>
            <button
              type="button"
              onClick={() => useDepositModalStore.getState().open('SOL')}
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
      </div>

      </> /* end buy mode */}
    </div>
  )
}
