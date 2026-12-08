import { useNavigate } from 'react-router-dom'
import { ChevronRight, ExternalLink } from 'lucide-react'
import type { MarketRef } from '@/constants/models'
import type { PredCallStats } from '@/lib/jupPredict'
import { usePredictSheetStore } from '@/stores/usePredictSheetStore'

const JUP_PREDICT_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'

const YES_SOLID    = '#15994E'
const NO_SOLID     = '#C93B44'
const TEAM_A_SOLID = '#2978C4'
const TEAM_B_SOLID = '#C47725'
const GAIN = '#00C805'
const LOSS = '#EB2E2B'

const GEIST = "'Geist', system-ui, sans-serif"

type MarketVariant = 'standard' | 'chrome' | 'rekt'

interface Props {
  market: MarketRef
  /** The poster's call on this market, if the post carries one. */
  call?: PredCallStats
  posterHandle?: string
  positionPubkey?: string
  cardVariant?: MarketVariant
  showTradeButtons?: boolean
}

/** Outcome colors: Yes/No markets are green/red, two-sided (team) markets blue/orange. */
export function outcomeColors(market: Pick<MarketRef, 'outcomes'>): [string, string] {
  const a = market.outcomes?.[0]?.trim().toLowerCase()
  const b = market.outcomes?.[1]?.trim().toLowerCase()
  return a === 'yes' && b === 'no' ? [YES_SOLID, NO_SOLID] : [TEAM_A_SOLID, TEAM_B_SOLID]
}

function fmtPnl(pnl: number): string {
  const abs = Math.abs(pnl)
  return `${pnl >= 0 ? '+' : '-'}$${abs >= 10 ? Math.round(abs).toLocaleString('en-US') : abs.toFixed(2)}`
}

function fmtUsd(v: number): string {
  return `$${v >= 10 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)}`
}

const cents = (px: number) => `${Math.round(px * 100)}¢`

export default function MarketEmbed({
  market, call, posterHandle, positionPubkey, cardVariant = 'standard', showTradeButtons = true,
}: Props) {
  const navigate = useNavigate()
  const openBet = usePredictSheetStore((s) => s.open)
  const resolved = !!market.resolvedOutcome
  const tradable = market.source === 'jup' && !market.closed && !resolved && showTradeButtons
  const question = market.displayQuestion ?? market.question
  const category = (market.category ?? '').toLowerCase()

  const prob0 = Math.max(0, Math.min(1, market.leadingProbability ?? 0.5))
  const pct0  = Math.round(prob0 * 100)
  const pct1  = 100 - pct0

  const out0 = market.outcomes?.[0]?.trim() || 'Yes'
  const out1 = market.outcomes?.[1]?.trim() || 'No'
  const [col0, col1] = outcomeColors(market)

  const winnerIdx: 0 | 1 | null = resolved
    ? (market.resolvedOutcome ?? '').trim().toLowerCase() === out1.toLowerCase() ? 1 : 0
    : null

  const multiSubs = market.isMulti && market.submarkets && market.submarkets.length > 2
    ? [...market.submarkets].sort((a, b) => b.probability - a.probability).slice(0, 3)
    : null

  const variantClass = cardVariant === 'chrome' ? 'chrome-card' : cardVariant === 'rekt' ? 'rekt-card' : 'standard-card'
  // A chrome (big win) card is a trophy: no outcome pills under it.
  const showPills = cardVariant !== 'chrome'

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation()
    navigate(`/market/${market.slug}`)
  }
  const bet = (marketId: string, isYes: boolean) => (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!tradable) { handleOpen(e); return }
    openBet({ marketId, isYes, from: posterHandle })
  }

  const pnlColor = call && call.pnl >= 0 ? GAIN : LOSS

  return (
    <div
      onClick={handleOpen}
      className={`pressable ${variantClass}`}
      style={{ backgroundColor: cardVariant === 'standard' ? '#0D0D10' : undefined, borderRadius: 12, marginTop: 10, cursor: 'pointer', overflow: 'hidden' }}
    >
      {/* Header: thumb | category + question | chevron */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: 10 }}>
        {market.imageUrl ? (
          <img src={market.imageUrl} alt="" style={{ width: 46, height: 46, borderRadius: 9, objectFit: 'cover', flexShrink: 0 }} />
        ) : (
          <div style={{ width: 46, height: 46, borderRadius: 9, backgroundColor: '#1E1E24', flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          {(category || call || positionPubkey) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
              {category && (
                <span style={{ fontSize: 11, color: '#686870', lineHeight: '14px' }}>{category}</span>
              )}
              {(call || positionPubkey || market.source === 'jup') && (
                <a
                  href={`https://solscan.io/account/${positionPubkey || JUP_PREDICT_PROGRAM}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 10.5, color: '#7C7C88', textDecoration: 'none' }}
                  aria-label="Verify on Solscan"
                >
                  Solscan <ExternalLink size={9.5} />
                </a>
              )}
            </div>
          )}
          <div style={{ fontSize: 14, color: '#EDEDF0', fontWeight: 600, lineHeight: '19px', letterSpacing: -0.1 }}>
            {question}
          </div>
        </div>
        <ChevronRight size={15} color="#636366" style={{ flexShrink: 0, marginTop: 2 }} />
      </div>

      {/* Call row: open → "Position $X", settled → "handle: entry¢ → exit¢" */}
      {call && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '9px 10px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          {call.open ? (
            <span style={{ fontSize: 13, fontFamily: GEIST }}>
              <span style={{ color: '#686870' }}>Position </span>
              <span style={{ color: '#EDEDF0', fontWeight: 500 }}>{fmtUsd(call.valueUsd)}</span>
            </span>
          ) : (
            <span style={{ fontSize: 13, color: '#EDEDF0', fontFamily: GEIST }}>
              {posterHandle}: {cents(call.avgPx)} → {cents(call.exitPx)}
            </span>
          )}
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexShrink: 0 }}>
            <span style={{ fontSize: 14, fontWeight: 500, color: pnlColor, fontFamily: GEIST }}>{fmtPnl(call.pnl)}</span>
            <span style={{ fontSize: 12.5, fontWeight: 500, color: pnlColor, fontFamily: GEIST }}>
              {call.pnlPct >= 0 ? '+' : '-'}{Math.round(Math.abs(call.pnlPct))}%
            </span>
          </div>
        </div>
      )}

      {/* Outcomes */}
      {!showPills ? null : multiSubs ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '0 10px 10px' }}>
          {multiSubs.map((sub) => (
            <div key={sub.id} onClick={bet(sub.id, true)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
              <span style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.94)', flex: 1, marginRight: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub.label}</span>
              <span style={{ fontSize: 12.5, color: TEAM_A_SOLID, fontWeight: 600 }}>{Math.round(sub.probability * 100)}%</span>
            </div>
          ))}
        </div>
      ) : resolved ? (
        /* Resolved: winner filled in its color, loser dark */
        <div style={{ display: 'flex', gap: 8, padding: '0 10px 10px' }}>
          {([out0, out1] as const).map((label, idx) => {
            const isWinner = winnerIdx === idx
            return (
              <div
                key={idx}
                style={{
                  flex: 1, height: 40, borderRadius: 20,
                  backgroundColor: isWinner ? (idx === 0 ? col0 : col1) : '#15151B',
                  border: isWinner ? 'none' : '1px solid #272731',
                  padding: '0 14px',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 700, color: isWinner ? '#fff' : '#6E6E7A', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {isWinner ? `✓ ${label}` : label}
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: isWinner ? '#fff' : '#6E6E7A', marginLeft: 4, flexShrink: 0 }}>
                  {isWinner ? '100%' : '0%'}
                </span>
              </div>
            )
          })}
        </div>
      ) : (
        /* Live: white-outline pills with odds */
        <div style={{ display: 'flex', gap: 8, padding: '4px 10px 10px' }}>
          {([
            { label: out0, pct: pct0 },
            { label: out1, pct: pct1 },
          ] as const).map(({ label, pct }, idx) => (
            <div
              key={idx}
              onClick={bet(market.id, idx === 0)}
              className={tradable ? 'bet-pill' : undefined}
              style={{
                flex: 1, padding: 8, borderRadius: 999,
                border: '1.5px solid rgba(255,255,255,0.75)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <span style={{ fontSize: 14, fontWeight: 600, color: '#FFFFFF', letterSpacing: -0.1 }}>
                {pct}% {label}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
