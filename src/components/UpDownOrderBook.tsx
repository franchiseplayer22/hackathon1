import { useEffect, useMemo, useState } from 'react'
import { useUpDownStore } from '@/stores/useUpDownStore'
import { UPDOWN_TF_LABEL, type UpDownRound } from '@/lib/jupUpDown'
import type { BookLevel } from '@/lib/jupPredict'

const GEIST = "'Geist', system-ui, sans-serif"
const ASK_COLOR = '#EF4444'
const ASK_BAR = 'rgba(239, 68, 68, 0.16)'
const BID_COLOR = '#22C55E'
const BID_BAR = 'rgba(34, 197, 94, 0.15)'

interface ProcessedLevel {
  px: number
  shares: number
  usd: number
  totalUsd: number
  totalShares: number
}

interface UpDownOrderBookProps {
  round: UpDownRound | null
  side: 'up' | 'down'
  onSelectSide: (side: 'up' | 'down') => void
  levels?: number
  embedded?: boolean
}

function fmtCentsPx(px: number): string {
  const c = px * 100
  if (c >= 99.5) return '99¢'
  if (c <= 0.5) return '1¢'
  return Number.isInteger(Math.round(c * 10) / 10) && Math.abs(c - Math.round(c)) < 0.05
    ? `${Math.round(c)}¢`
    : `${c.toFixed(1)}¢`
}

function fmtCol(v: number): string {
  if (!Number.isFinite(v)) return '0'
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`
  if (v >= 1000) return Math.round(v).toLocaleString('en-US')
  if (v >= 10) return Math.round(v).toLocaleString('en-US')
  return v.toFixed(1)
}

function buildDepth(raw: BookLevel[], limit: number): ProcessedLevel[] {
  let runUsd = 0
  let runShares = 0
  return raw.slice(0, limit).map((lvl) => {
    const usd = lvl.price * lvl.size
    runUsd += usd
    runShares += lvl.size
    return {
      px: lvl.price,
      shares: lvl.size,
      usd,
      totalUsd: runUsd,
      totalShares: runShares,
    }
  })
}

export default function UpDownOrderBook({
  round,
  side,
  onSelectSide,
  levels = 16,
  embedded = false,
}: UpDownOrderBookProps) {
  const [unit, setUnit] = useState<'USD' | 'SHARES'>('USD')
  const book = useUpDownStore((s) => s.book)
  const bookMarketId = useUpDownStore((s) => s.bookMarketId)
  const refreshBook = useUpDownStore((s) => s.refreshBook)

  const upMarketId = round?.upMarket.marketId ?? null

  useEffect(() => {
    if (!upMarketId) return
    const ctrl = new AbortController()
    refreshBook(upMarketId, ctrl.signal)
    const id = window.setInterval(() => refreshBook(upMarketId, ctrl.signal), 2_500)
    return () => {
      ctrl.abort()
      window.clearInterval(id)
    }
  }, [upMarketId, refreshBook])

  const activeBook = bookMarketId === upMarketId ? book : null

  const { asksDesc, bids, maxTotal, spreadCents, spreadPct } = useMemo(() => {
    if (!activeBook) {
      return { asksDesc: [] as ProcessedLevel[], bids: [] as ProcessedLevel[], maxTotal: 1, spreadCents: 0, spreadPct: 0 }
    }
    // Binary orderbook equivalence:
    // Up book:   bids = yesBids (desc), asks = inverted noBids (1 - px, asc)
    // Down book: bids = noBids (desc),  asks = inverted yesBids (1 - px, asc)
    const rawBids = side === 'up' ? activeBook.yesBids : activeBook.noBids
    const oppositeBids = side === 'up' ? activeBook.noBids : activeBook.yesBids
    const rawAsks: BookLevel[] = oppositeBids
      .map((b) => ({ price: Math.max(0.001, Math.min(0.999, 1 - b.price)), size: b.size }))
      .sort((a, b) => a.price - b.price)

    const bidsArr = buildDepth(rawBids, levels)
    const asksAsc = buildDepth(rawAsks, levels)
    const maxB = bidsArr.length ? bidsArr[bidsArr.length - 1].totalUsd : 0
    const maxA = asksAsc.length ? asksAsc[asksAsc.length - 1].totalUsd : 0
    const bestBid = bidsArr[0]?.px ?? 0
    const bestAsk = asksAsc[0]?.px ?? 0
    const sp = bestBid > 0 && bestAsk > 0 ? Math.max(0, bestAsk - bestBid) : 0
    const mid = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : 0
    const spPct = mid > 0 ? (sp / mid) * 100 : 0

    return {
      asksDesc: [...asksAsc].reverse(),
      bids: bidsArr,
      maxTotal: Math.max(maxB, maxA, 1),
      spreadCents: sp * 100,
      spreadPct: spPct,
    }
  }, [activeBook, side, levels])

  return (
    <div
      style={{
        background: '#050507',
        border: embedded ? '1px solid #1C1C22' : '1px solid #22232A',
        borderRadius: embedded ? 12 : 14,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        height: embedded ? 'auto' : '100%',
        fontFamily: GEIST,
        fontVariantNumeric: 'tabular-nums',
        userSelect: 'none',
      }}
    >
      {/* Top Tabs: Up Book | Down Book + Unit Toggle */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 12px',
          height: 40,
          borderBottom: '1px solid #1A1A20',
          background: '#070709',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, height: '100%' }}>
          {(['up', 'down'] as const).map((s) => {
            const on = side === s
            return (
              <button
                key={s}
                type="button"
                onClick={() => onSelectSide(s)}
                style={{
                  position: 'relative',
                  height: '100%',
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  fontSize: 12.5,
                  fontWeight: on ? 600 : 500,
                  color: on ? '#FFFFFF' : '#71717A',
                  fontFamily: GEIST,
                }}
              >
                {s === 'up' ? 'Up Book' : 'Down Book'}
                {on && (
                  <span
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: 2,
                      background: s === 'up' ? BID_COLOR : ASK_COLOR,
                      borderRadius: 1,
                    }}
                  />
                )}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={() => setUnit((u) => (u === 'USD' ? 'SHARES' : 'USD'))}
          aria-label="Toggle USD / Shares"
          style={{
            height: 22,
            padding: '0 7px',
            borderRadius: 5,
            background: '#111116',
            border: '1px solid #23232B',
            color: '#D4D4D8',
            fontSize: 10.5,
            fontWeight: 600,
            fontFamily: GEIST,
            cursor: 'pointer',
          }}
        >
          {unit === 'USD' ? 'USD' : 'Shr'}
        </button>
      </div>

      {/* Column Headers */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr',
          padding: '7px 9px 5px',
          fontSize: 10,
          fontWeight: 500,
          color: '#63636E',
          letterSpacing: 0.1,
          whiteSpace: 'nowrap',
        }}
      >
        <span>Price</span>
        <span style={{ textAlign: 'right' }}>{unit === 'USD' ? 'Size ($)' : 'Shares'}</span>
        <span style={{ textAlign: 'right' }}>{unit === 'USD' ? 'Total ($)' : 'Total'}</span>
      </div>

      {/* Asks (Top Half, red — anchored right above Spread) */}
      <div
        style={
          embedded
            ? { display: 'flex', flexDirection: 'column', minHeight: levels * 21 }
            : { flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }
        }
      >
        {asksDesc.length === 0 ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, color: '#52525B' }}>
            {round ? `Loading ${round.coin} Jupiter book…` : 'Waiting for live round…'}
          </div>
        ) : (
          asksDesc.map((lvl, idx) => {
            const pct = Math.min(100, (lvl.totalUsd / maxTotal) * 100)
            return (
              <div
                key={`a-${idx}-${lvl.px}`}
                onClick={() => onSelectSide(side)}
                style={{
                  position: 'relative',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr 1fr',
                  alignItems: 'center',
                  height: 21,
                  padding: '0 9px',
                  fontSize: 11,
                  lineHeight: '21px',
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 1,
                    bottom: 1,
                    width: `${pct.toFixed(1)}%`,
                    background: ASK_BAR,
                    pointerEvents: 'none',
                    transition: 'width 120ms ease-out',
                  }}
                />
                <span style={{ position: 'relative', color: ASK_COLOR, fontWeight: 600 }}>
                  {fmtCentsPx(lvl.px)}
                </span>
                <span style={{ position: 'relative', textAlign: 'right', color: '#E4E4E7' }}>
                  {unit === 'USD' ? fmtCol(lvl.usd) : fmtCol(lvl.shares)}
                </span>
                <span style={{ position: 'relative', textAlign: 'right', color: '#A1A1AA' }}>
                  {unit === 'USD' ? fmtCol(lvl.totalUsd) : fmtCol(lvl.totalShares)}
                </span>
              </div>
            )
          })
        )}
      </div>

      {/* Spread Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 12px',
          margin: '3px 0',
          background: '#0D0D12',
          borderTop: '1px solid #18181F',
          borderBottom: '1px solid #18181F',
          fontSize: 11,
          color: '#A1A1AA',
        }}
      >
        <span style={{ color: '#71717A', fontWeight: 500 }}>Spread</span>
        <span style={{ color: '#E4E4E7', fontWeight: 600 }}>
          {spreadCents > 0 ? `${spreadCents.toFixed(spreadCents < 1 ? 1 : 0)}¢` : '—'}
        </span>
        <span style={{ color: '#A1A1AA', fontWeight: 500 }}>
          {spreadPct > 0 ? `${spreadPct.toFixed(1)}%` : '—'}
        </span>
      </div>

      {/* Bids (Bottom Half, green — anchored right below Spread) */}
      <div
        style={
          embedded
            ? { display: 'flex', flexDirection: 'column', minHeight: levels * 21, paddingBottom: 6 }
            : { flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', paddingBottom: 4 }
        }
      >
        {bids.map((lvl, idx) => {
          const pct = Math.min(100, (lvl.totalUsd / maxTotal) * 100)
          return (
            <div
              key={`b-${idx}-${lvl.px}`}
              onClick={() => onSelectSide(side)}
              style={{
                position: 'relative',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr',
                alignItems: 'center',
                height: 21,
                padding: '0 9px',
                fontSize: 11,
                lineHeight: '21px',
                cursor: 'pointer',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 1,
                  bottom: 1,
                  width: `${pct.toFixed(1)}%`,
                  background: BID_BAR,
                  pointerEvents: 'none',
                  transition: 'width 120ms ease-out',
                }}
              />
              <span style={{ position: 'relative', color: BID_COLOR, fontWeight: 600 }}>
                {fmtCentsPx(lvl.px)}
              </span>
              <span style={{ position: 'relative', textAlign: 'right', color: '#E4E4E7' }}>
                {unit === 'USD' ? fmtCol(lvl.usd) : fmtCol(lvl.shares)}
              </span>
              <span style={{ position: 'relative', textAlign: 'right', color: '#A1A1AA' }}>
                {unit === 'USD' ? fmtCol(lvl.totalUsd) : fmtCol(lvl.totalShares)}
              </span>
            </div>
          )
        })}
      </div>

      {/* Footer status */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 12px',
          borderTop: '1px solid #16161C',
          background: '#070709',
          fontSize: 10.5,
          color: '#52525B',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: activeBook ? BID_COLOR : '#71717A',
              boxShadow: activeBook ? '0 0 6px rgba(34, 197, 94, 0.7)' : 'none',
            }}
          />
          Jupiter CLOB
        </span>
        <span>
          {round ? `${round.coin} · ${UPDOWN_TF_LABEL[round.timeframe]}` : 'Up/Down'}
        </span>
      </div>
    </div>
  )
}
