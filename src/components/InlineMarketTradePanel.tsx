import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { usePrivy } from '@privy-io/react-auth'
import { VersionedTransaction } from '@solana/web3.js'
import { ExternalLink, AlertTriangle, ArrowLeft } from 'lucide-react'
import { C } from '@/constants/tokens'
import type { Post } from '@/constants/models'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { usePositionStore } from '@/stores/usePositionStore'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { useMarketViewStore } from '@/stores/useMarketViewStore'
import { fetchWalletBalances, fetchExtraTokens, type WalletBalances } from '@/lib/portfolio'
import { ensureUsdcForBet, GAS_RESERVE_SOL } from '@/lib/jupSwap'
import {
  buildBuyOrder,
  buildClosePosition,
  executePredTx,
  sendSignedToRpc,
  fetchOrderbook,
  fmtCents,
  toMarketRef,
  MIN_ORDER_USD,
  simulateBuyLiquidity,
  type PredMarket,
  type PredOrderbook,
} from '@/lib/jupPredict'

const YES_COLOR = '#15994E'
const NO_COLOR = '#C93B44'
const GEIST = "'Geist', system-ui, sans-serif"
const SLIDER_STEPS = 1000

type TradeMode = 'buy' | 'sell'
type Phase =
  | { kind: 'idle' }
  | { kind: 'compose'; draft: string; withPost: boolean }
  | { kind: 'swapping' }
  | { kind: 'signing' }
  | { kind: 'submitting' }
  | { kind: 'done'; txid: string }
  | { kind: 'error'; message: string }

function fmtUsd(v: number) {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function sliderPosToUsd(pos: number, min: number, max: number): number {
  if (max <= min || pos <= 0) return min
  if (pos >= SLIDER_STEPS) return max
  const t = pos / SLIDER_STEPS
  const raw = max <= 250 ? min + t * (max - min) : min * Math.pow(max / min, t)
  const snap = raw < 50 ? 1 : raw < 250 ? 5 : raw < 1000 ? 10 : 25
  return Math.max(min, Math.min(max, Math.round(raw / snap) * snap))
}

function usdToSliderPos(usd: number, min: number, max: number): number {
  if (max <= min) return 0
  const c = Math.max(min, Math.min(max, usd))
  const t = max <= 250 ? (c - min) / (max - min) : Math.log(c / min) / Math.log(max / min)
  return Math.round(Math.max(0, Math.min(1, t)) * SLIDER_STEPS)
}

const NO_THESIS_KEY = 'yuso_no_thesis'
function getNoThesis() { try { return localStorage.getItem(NO_THESIS_KEY) === '1' } catch { return false } }
function setNoThesis(v: boolean) { try { localStorage.setItem(NO_THESIS_KEY, v ? '1' : '0') } catch {} }

function Row({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
      <span style={{ color: '#71767B' }}>{label}</span>
      <span style={{ color: color ?? '#EDEDF0', fontFamily: GEIST, fontWeight: 400 }}>{value}</span>
    </div>
  )
}

export default function InlineMarketTradePanel({ market }: { market: PredMarket }) {
  const { authenticated, login, connectWallet } = usePrivy()
  const wallet = useActiveSolanaWallet()
  const refreshPositions = usePositionStore((s) => s.refresh)
  const predPositions = usePositionStore((s) => s.predPositions)
  const username = useAuthStore((s) => s.username)
  const addPost = useFeedStore((s) => s.addPost)
  const marketEvent = useMarketViewStore((s) => s.event)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [noThesis, setNoThesisState] = useState(getNoThesis)

  function toggleNoThesis() {
    const next = !noThesis
    setNoThesisState(next)
    setNoThesis(next)
  }

  const [tradeMode, setTradeMode] = useState<TradeMode>('buy')
  const [isYes, setIsYes] = useState(true)
  const [amountStr, setAmountStr] = useState('10')
  const [balances, setBalances] = useState<WalletBalances | null>(null)
  const [extraStablesUsd, setExtraStablesUsd] = useState(0)
  const [orderbook, setOrderbook] = useState<PredOrderbook | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })

  const outcomes = market.outcomes ?? ['Yes', 'No']
  const open = market.status === 'open'
  const price = isYes ? market.buyYes : market.buyNo
  const sideColor = isYes ? YES_COLOR : NO_COLOR

  useEffect(() => {
    setPhase({ kind: 'idle' })
  }, [market.marketId, isYes, tradeMode])

  useEffect(() => {
    if (!wallet?.address) { setBalances(null); setExtraStablesUsd(0); return }
    let active = true
    fetchWalletBalances(wallet.address).then((b) => { if (active) setBalances(b) }).catch(() => {})
    fetchExtraTokens(wallet.address)
      .then((tokens) => { if (active) setExtraStablesUsd(tokens.filter((t) => t.isStable).reduce((s, t) => s + t.usd, 0)) })
      .catch(() => {})
    return () => { active = false }
  }, [wallet?.address])

  useEffect(() => {
    const ctrl = new AbortController()
    fetchOrderbook(market.marketId, ctrl.signal)
      .then((ob) => { if (!ctrl.signal.aborted && ob) setOrderbook(ob) })
      .catch(() => {})
    const id = setInterval(() => {
      fetchOrderbook(market.marketId, ctrl.signal)
        .then((ob) => { if (!ctrl.signal.aborted && ob) setOrderbook(ob) })
        .catch(() => {})
    }, 15_000)
    return () => { ctrl.abort(); clearInterval(id) }
  }, [market.marketId])

  const spendableSolUsd = balances ? Math.max(0, balances.sol - GAS_RESERVE_SOL) * balances.solPrice : 0
  const totalSpendableUsd = balances ? balances.usdc + extraStablesUsd + spendableSolUsd : null

  const amount = Math.max(0, parseFloat(amountStr) || 0)
  const busy = phase.kind === 'swapping' || phase.kind === 'signing' || phase.kind === 'submitting'
  const belowMin = amount < MIN_ORDER_USD
  const insufficientBalance = Boolean(authenticated && wallet && totalSpendableUsd != null && amount > totalSpendableUsd + 0.01)
  const willAutoSwap = Boolean(balances && amount >= MIN_ORDER_USD && balances.usdc < amount - 0.01 && totalSpendableUsd != null && totalSpendableUsd >= amount)
  const willAutoSwapSol = willAutoSwap && extraStablesUsd < amount - balances!.usdc - 0.01

  const liquidity = useMemo(
    () => orderbook ? simulateBuyLiquidity(orderbook, isYes, amount) : null,
    [orderbook, isYes, amount],
  )
  const blockedByLiquidity = Boolean(liquidity?.insufficientLiquidity)
  const estContracts = liquidity && liquidity.estContracts > 0 ? liquidity.estContracts : (price > 0 ? amount / price : 0)
  const payout = estContracts
  const profit = payout - amount

  const bookMax = liquidity && !liquidity.noLiquidity ? Math.floor(liquidity.totalAvailableUsd) : null
  const walletCap = totalSpendableUsd != null && totalSpendableUsd >= MIN_ORDER_USD ? Math.floor(totalSpendableUsd) : null
  const sliderMax = Math.max(MIN_ORDER_USD, bookMax != null && walletCap != null ? Math.min(bookMax, walletCap) : bookMax ?? walletCap ?? 250)
  const sliderPos = usdToSliderPos(amount || MIN_ORDER_USD, MIN_ORDER_USD, sliderMax)
  const fillPct = (sliderPos / SLIDER_STEPS) * 100

  const openPosition = predPositions.find((p) => p.marketId === market.marketId && p.contracts > 0 && !p.claimed) ?? null

  function openCompose() {
    if (!authenticated) { login(); return }
    if (!wallet) { connectWallet(); return }
    if (belowMin || insufficientBalance || !open || blockedByLiquidity || busy) return
    if (noThesis) { executeBuy(''); return }
    setPhase({ kind: 'compose', draft: '', withPost: false })
    setTimeout(() => textareaRef.current?.focus(), 80)
  }

  async function executeBuy(draft: string) {
    if (!authenticated || !wallet) return
    try {
      await ensureUsdcForBet({ wallet, requiredUsd: amount, onSwapping: () => setPhase({ kind: 'swapping' }) })
      setPhase({ kind: 'signing' })
      const built = await buildBuyOrder({ ownerPubkey: wallet.address, marketId: market.marketId, isYes, amountUsd: amount })
      const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64'))
      const signed = await wallet.signTransaction(tx)
      setPhase({ kind: 'submitting' })
      const txid = await executePredTx(Buffer.from(signed.serialize()).toString('base64'), built.context)
      setPhase({ kind: 'done', txid })
      refreshPositions(wallet.address)
      fetchWalletBalances(wallet.address).then(setBalances).catch(() => {})
      setTimeout(() => refreshPositions(wallet.address), 6_000)
      if (draft.trim() && username) {
        const marketRef = toMarketRef(market, marketEvent ?? undefined)
        const post: Post = {
          no: Date.now(),
          threadSlug: (marketEvent?.category ?? 'politics').toLowerCase(),
          posterId: username,
          createdAt: new Date().toISOString(),
          body: draft.trim(),
          replyCount: 0, repostCount: 0, upvotes: 1,
          hasPosition: true,
          market: marketRef,
          predPosition: {
            kind: 'pred',
            marketId: market.marketId,
            isYes,
            avgPx: built.quote.maxPx || price,
            contracts: built.quote.contracts,
            markPx: built.quote.maxPx || price,
            pnl: 0,
            isOpen: true,
          },
        }
        addPost(post).catch(() => {})
      }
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
      const serializedTx = Buffer.from(built.transaction, 'base64')
      const tx = VersionedTransaction.deserialize(serializedTx)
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

  const ctaLabel = !authenticated
    ? 'Sign in to trade'
    : !wallet
      ? 'Connect wallet'
      : !open
        ? 'Market closed'
        : liquidity?.noLiquidity
          ? 'No liquidity'
          : blockedByLiquidity
            ? `Max ${fmtUsd(liquidity!.totalAvailableUsd)}`
            : belowMin
              ? `Min ${fmtUsd(MIN_ORDER_USD)}`
              : insufficientBalance
                ? 'Insufficient balance'
                : phase.kind === 'swapping'
                  ? 'Swapping…'
                  : phase.kind === 'signing'
                    ? 'Confirm in wallet…'
                    : phase.kind === 'submitting'
                      ? 'Submitting…'
                      : willAutoSwap
                        ? `Swap & Buy ${isYes ? outcomes[0] : outcomes[1]}`
                        : `Buy ${isYes ? outcomes[0] : outcomes[1]} · ${fmtUsd(amount)}`

  const ctaDisabled = busy || (authenticated && !!wallet && (belowMin || insufficientBalance || !open || blockedByLiquidity))

  return (
    <div
      className="rail-card"
      style={{
        padding: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        fontFamily: GEIST,
        fontWeight: 400,
        fontSize: 13,
      }}
    >
      {/* Buy / Sell toggle */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, padding: 3, background: '#0C0C10', borderRadius: 10, border: `1px solid ${C.divider}` }}>
        {(['buy', 'sell'] as const).map((m) => {
          const on = tradeMode === m
          return (
            <button
              key={m}
              type="button"
              onClick={() => setTradeMode(m)}
              style={{
                height: 30, borderRadius: 7, border: 'none', cursor: 'pointer',
                background: on ? (m === 'buy' ? 'rgba(21,153,78,0.18)' : 'rgba(201,59,68,0.18)') : 'transparent',
                color: on ? (m === 'buy' ? YES_COLOR : NO_COLOR) : '#52525B',
                fontSize: 12.5, fontWeight: 600, fontFamily: GEIST,
                transition: 'all 120ms',
              }}
            >
              {m === 'buy' ? 'Buy' : 'Sell'}
            </button>
          )
        })}
      </div>

      {/* ── COMPOSE STEP (pre-trade take) ── */}
      {tradeMode === 'buy' && phase.kind === 'compose' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Trade summary chip */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => setPhase({ kind: 'idle' })}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center' }}
            >
              <ArrowLeft size={16} color="#71767B" />
            </button>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              padding: '4px 10px', borderRadius: 999,
              background: isYes ? 'rgba(21,153,78,0.12)' : 'rgba(201,59,68,0.12)',
              border: `1px solid ${isYes ? 'rgba(21,153,78,0.4)' : 'rgba(201,59,68,0.4)'}`,
            }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: isYes ? YES_COLOR : NO_COLOR }}>
                {isYes ? outcomes[0] : outcomes[1]}
              </span>
              <span style={{ fontSize: 11.5, color: '#71767B' }}>·</span>
              <span style={{ fontSize: 12, color: '#EDEDF0', fontFamily: GEIST }}>{fmtUsd(amount)}</span>
              <span style={{ fontSize: 11.5, color: '#71767B' }}>@ {fmtCents(price)}</span>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            value={phase.draft}
            onChange={(e) => setPhase({ ...phase, draft: e.target.value })}
            placeholder="What's your take? (optional)"
            rows={5}
            style={{
              width: '100%',
              background: 'transparent',
              border: `1px solid ${C.divider}`,
              borderRadius: 10,
              padding: '10px 12px',
              fontSize: 14,
              fontWeight: 400,
              color: '#fff',
              resize: 'none',
              fontFamily: GEIST,
              outline: 'none',
              lineHeight: '21px',
              boxSizing: 'border-box',
            }}
          />

          <div style={{ display: 'flex', gap: 7 }}>
            <button
              type="button"
              onClick={() => executeBuy(phase.draft)}
              className="trade-submit"
              style={{
                flex: 1,
                background: sideColor,
                color: '#fff',
                boxShadow: `0 0 16px ${sideColor}44`,
                marginTop: 0,
                fontSize: 13,
              }}
            >
              {phase.draft.trim() ? 'Post + Trade' : 'Trade'}
            </button>
            <button
              type="button"
              onClick={() => executeBuy('')}
              style={{
                height: 42, padding: '0 14px', borderRadius: 10,
                background: 'transparent',
                border: `1px solid ${C.divider}`,
                color: '#71767B', fontSize: 12.5, cursor: 'pointer',
                fontFamily: GEIST, whiteSpace: 'nowrap',
              }}
            >
              Skip
            </button>
          </div>

          <button
            type="button"
            onClick={toggleNoThesis}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              width: '100%', background: 'none', border: 'none', cursor: 'pointer',
              padding: '2px 0', fontFamily: GEIST,
            }}
          >
            <span style={{ fontSize: 11.5, color: '#52525B' }}>Don't ask again (No thesis)</span>
            <div style={{
              width: 28, height: 16, borderRadius: 999,
              background: noThesis ? '#fff' : '#2A2A35',
              border: `1px solid ${noThesis ? '#fff' : '#3A3A46'}`,
              position: 'relative', transition: 'background 150ms', flexShrink: 0,
            }}>
              <div style={{
                position: 'absolute', top: 2,
                left: noThesis ? 12 : 2,
                width: 10, height: 10, borderRadius: '50%',
                background: noThesis ? '#000' : '#52525B',
                transition: 'left 150ms',
              }} />
            </div>
          </button>
        </div>
      )}

      {/* ── BUY MODE: in-flight spinner shown when signing/submitting ── */}
      {tradeMode === 'buy' && (phase.kind === 'swapping' || phase.kind === 'signing' || phase.kind === 'submitting') && (
        <div style={{ padding: '12px 0', textAlign: 'center', fontSize: 13, color: '#71767B' }}>
          <span className="spin" style={{ width: 16, height: 16, border: '2px solid #3A3A44', borderTopColor: '#fff', borderRadius: '50%', display: 'inline-block', verticalAlign: 'middle', marginRight: 8 }} />
          {phase.kind === 'swapping' ? 'Swapping → USDC…' : phase.kind === 'signing' ? 'Confirm in wallet…' : 'Submitting…'}
        </div>
      )}

      {/* ── BUY MODE ── */}
      {tradeMode === 'buy' && phase.kind !== 'done' && phase.kind !== 'compose' && phase.kind !== 'swapping' && phase.kind !== 'signing' && phase.kind !== 'submitting' && (
        <>
          {/* Yes / No selector */}
          <div style={{ display: 'flex', gap: 7 }}>
            {([true, false] as const).map((yes) => {
              const on = isYes === yes
              const col = yes ? YES_COLOR : NO_COLOR
              const px = yes ? market.buyYes : market.buyNo
              return (
                <button
                  key={String(yes)}
                  type="button"
                  onClick={() => setIsYes(yes)}
                  disabled={busy}
                  style={{
                    flex: 1, height: 40, borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 13.5, fontWeight: 600,
                    border: on ? `1px solid ${col}` : `1px solid ${C.divider}`,
                    background: on ? col : 'transparent',
                    color: on ? '#fff' : '#71767B',
                    transition: 'all 0.14s ease',
                  }}
                >
                  {yes ? outcomes[0] : outcomes[1]} {px > 0 ? fmtCents(px) : ''}
                </button>
              )
            })}
          </div>

          {/* Amount */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, height: 44, padding: '0 12px', borderRadius: 10, background: '#0B0B0E', border: `1px solid ${C.divider}` }}>
            <span style={{ fontSize: 20, fontWeight: 600, color: '#52525B', fontFamily: GEIST }}>$</span>
            <input
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9.]/g, ''))}
              inputMode="decimal"
              disabled={busy}
              placeholder="0"
              style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontSize: 20, fontWeight: 600, fontFamily: GEIST, color: '#fff' }}
            />
            {totalSpendableUsd != null && (
              <span style={{ fontSize: 11, color: '#52525B', fontFamily: GEIST, flexShrink: 0 }}>
                bal {fmtUsd(totalSpendableUsd)}
              </span>
            )}
          </div>

          {/* Slider */}
          <input
            type="range"
            className="pred-slider"
            min={0}
            max={SLIDER_STEPS}
            step={1}
            value={sliderPos}
            disabled={busy || Boolean(liquidity?.noLiquidity)}
            onChange={(e) => {
              const next = sliderPosToUsd(Number(e.target.value), MIN_ORDER_USD, sliderMax)
              setAmountStr(String(next))
            }}
            style={{
              background: `linear-gradient(to right, ${sideColor} 0%, ${sideColor} ${fillPct}%, #27272E ${fillPct}%, #27272E 100%)`,
              ['--slider-accent' as string]: sideColor,
              ['--slider-glow' as string]: isYes ? 'rgba(21,153,78,0.5)' : 'rgba(201,59,68,0.5)',
            } as CSSProperties}
          />

          {/* Summary */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '8px 10px', borderRadius: 8, background: '#0B0B0E', border: `1px solid ${C.divider}` }}>
            <Row
              label={liquidity?.avgFillPx ? 'Avg fill' : 'Price'}
              value={fmtCents(liquidity?.avgFillPx ?? price)}
            />
            <Row
              label="Contracts"
              value={estContracts > 0 ? estContracts.toFixed(2) : '—'}
            />
            <Row
              label={`Payout if ${isYes ? outcomes[0] : outcomes[1]}`}
              value={payout > 0 ? `${fmtUsd(payout)}${profit > 0 ? ` (+${fmtUsd(profit)})` : ''}` : '—'}
              color={profit > 0 ? '#00C805' : undefined}
            />
          </div>

          {liquidity?.noLiquidity && (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: 11.5, color: '#FCA5A5', padding: '7px 9px', background: 'rgba(201,59,68,0.1)', borderRadius: 8, border: '1px solid rgba(201,59,68,0.3)' }}>
              <AlertTriangle size={13} color={NO_COLOR} style={{ flexShrink: 0, marginTop: 1 }} />
              No liquidity on {isYes ? outcomes[0] : outcomes[1]} right now.
            </div>
          )}
          {liquidity?.insufficientLiquidity && (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: 11.5, color: '#FCA5A5', padding: '7px 9px', background: 'rgba(201,59,68,0.1)', borderRadius: 8, border: '1px solid rgba(201,59,68,0.3)' }}>
              <AlertTriangle size={13} color={NO_COLOR} style={{ flexShrink: 0, marginTop: 1 }} />
              Only {fmtUsd(liquidity.totalAvailableUsd)} available. Lower your bet.
            </div>
          )}

          {phase.kind === 'error' && (
            <div style={{ fontSize: 11.5, color: NO_COLOR, lineHeight: '15px' }}>{phase.message}</div>
          )}

          {/* No thesis toggle */}
          <button
            type="button"
            onClick={toggleNoThesis}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              width: '100%', background: 'none', border: 'none', cursor: 'pointer',
              padding: '2px 0', fontFamily: GEIST,
            }}
          >
            <span style={{ fontSize: 12, color: '#52525B' }}>No thesis</span>
            <div style={{
              width: 32, height: 18, borderRadius: 999,
              background: noThesis ? '#fff' : '#2A2A35',
              border: `1px solid ${noThesis ? '#fff' : '#3A3A46'}`,
              position: 'relative', transition: 'background 150ms',
              flexShrink: 0,
            }}>
              <div style={{
                position: 'absolute', top: 2,
                left: noThesis ? 15 : 2,
                width: 12, height: 12, borderRadius: '50%',
                background: noThesis ? '#000' : '#52525B',
                transition: 'left 150ms',
              }} />
            </div>
          </button>

          <button
            type="button"
            disabled={ctaDisabled}
            onClick={openCompose}
            className="trade-submit"
            style={{
              marginTop: 2,
              background: ctaDisabled ? '#26262C' : (authenticated && wallet ? sideColor : '#fff'),
              color: ctaDisabled ? '#52525B' : (authenticated && wallet ? '#fff' : '#000'),
              boxShadow: ctaDisabled || !(authenticated && wallet) ? 'none' : `0 0 16px ${sideColor}44`,
            }}
          >
            {busy && <span className="spin" style={{ width: 13, height: 13, border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block' }} />}
            {ctaLabel}
          </button>
        </>
      )}

      {/* Buy done */}
      {tradeMode === 'buy' && phase.kind === 'done' && (
        <div style={{ textAlign: 'center', padding: '12px 0' }}>
          <div style={{ fontSize: 16, fontWeight: 600, color: sideColor }}>Order placed</div>
          <a
            href={`https://solscan.io/tx/${phase.txid}`}
            target="_blank"
            rel="noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 8, fontSize: 12.5, color: '#71767B', textDecoration: 'none' }}
          >
            Solscan <ExternalLink size={12} />
          </a>
          <button
            type="button"
            onClick={() => setPhase({ kind: 'idle' })}
            style={{ display: 'block', margin: '10px auto 0', fontSize: 12.5, fontWeight: 600, color: '#fff', background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: 8, padding: '5px 14px', cursor: 'pointer', fontFamily: 'inherit' }}
          >
            Trade again
          </button>
        </div>
      )}

      {/* ── SELL MODE ── */}
      {tradeMode === 'sell' && (
        <>
          {!openPosition ? (
            <div style={{ padding: '20px 0', textAlign: 'center', fontSize: 13, color: '#52525B' }}>
              No open position in this market
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 11px', background: '#0B0B0E', borderRadius: 10, border: `1px solid ${C.divider}`, fontSize: 12.5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#71767B' }}>Side</span>
                  <span style={{ fontWeight: 600, color: openPosition.isYes ? YES_COLOR : NO_COLOR }}>
                    {openPosition.isYes ? outcomes[0] : outcomes[1]}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#71767B' }}>Contracts</span>
                  <span style={{ color: '#EDEDF0', fontWeight: 600 }}>{openPosition.contracts.toFixed(2)} @ {fmtCents(openPosition.avgPx)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#71767B' }}>Value</span>
                  <span style={{ color: '#EDEDF0', fontWeight: 600 }}>{fmtUsd(openPosition.valueUsd)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 5, borderTop: '1px solid #18181F' }}>
                  <span style={{ color: '#71767B' }}>P&L</span>
                  <span style={{ fontWeight: 600, color: openPosition.pnlUsd >= 0 ? '#00C805' : NO_COLOR }}>
                    {openPosition.pnlUsd >= 0 ? '+' : ''}{fmtUsd(openPosition.pnlUsd)}
                    {Number.isFinite(openPosition.pnlPct) ? ` (${openPosition.pnlPct >= 0 ? '+' : ''}${Math.round(openPosition.pnlPct)}%)` : ''}
                  </span>
                </div>
              </div>

              {phase.kind === 'done' ? (
                <div style={{ padding: '10px 0', textAlign: 'center', fontSize: 13.5, color: '#00C805', fontWeight: 600 }}>
                  Position closed ✓
                  <a
                    href={`https://solscan.io/tx/${phase.txid}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: 6, fontSize: 11.5, color: '#71767B', textDecoration: 'none' }}
                  >
                    Solscan <ExternalLink size={11} />
                  </a>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy || !authenticated || !wallet}
                  onClick={submitSell}
                  className="trade-submit"
                  style={{
                    marginTop: 2,
                    background: (busy || !authenticated || !wallet) ? '#26262C' : NO_COLOR,
                    color: (busy || !authenticated || !wallet) ? '#52525B' : '#fff',
                  }}
                >
                  {!authenticated ? 'Sign in to sell' : !wallet ? 'Connect wallet' : phase.kind === 'signing' ? 'Confirm in wallet…' : phase.kind === 'submitting' ? 'Submitting…' : `Sell · ${openPosition.contracts.toFixed(2)} contracts`}
                </button>
              )}
            </>
          )}

          {phase.kind === 'error' && (
            <div style={{ fontSize: 11.5, color: NO_COLOR, lineHeight: '15px' }}>{phase.message}</div>
          )}
        </>
      )}

      <div style={{ fontSize: 10.5, color: '#3D3D45', textAlign: 'center' }}>
        Jupiter Prediction · each contract pays $1 if it wins
      </div>
    </div>
  )
}
