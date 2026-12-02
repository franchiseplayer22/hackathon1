import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import type { MarketRef } from '@/constants/models'

const YES_SOLID    = '#15994E'
const NO_SOLID     = '#C93B44'
const TEAM_A_SOLID = '#2978C4'
const TEAM_B_SOLID = '#C47725'

const GEIST = "'Geist', system-ui, sans-serif"

function formatCompactVol(vol?: number) {
  if (!vol || !Number.isFinite(vol) || vol <= 0) return ''
  if (vol >= 1_000_000) return `$${(vol / 1_000_000).toFixed(1)}M Vol`
  if (vol >= 1_000) return `$${(vol / 1_000).toFixed(1)}k Vol`
  return `$${Math.round(vol)} Vol`
}

function slugToGenre(slug: string): string {
  const prefix = slug.split('-')[0].toLowerCase()
  const map: Record<string, string> = {
    nfl: 'nfl', nba: 'nba', mlb: 'mlb', nhl: 'nhl',
    crypto: 'crypto', btc: 'crypto', eth: 'crypto',
    politics: 'politics', election: 'politics',
    tech: 'tech', ai: 'ai', sports: 'sports',
  }
  return map[prefix] ?? ''
}

type MarketVariant = 'standard' | 'chrome' | 'rekt'

interface Props {
  market: MarketRef
  calledSide?: string
  calledAt?: number
  pnl?: number
  posterHandle?: string
  cardVariant?: MarketVariant
  showTradeButtons?: boolean
}

export default function MarketEmbed({
  market, calledSide, calledAt, pnl, posterHandle,
  cardVariant = 'standard', showTradeButtons = true,
}: Props) {
  const navigate = useNavigate()
  const resolved = !!market.resolvedOutcome
  const question = market.displayQuestion ?? market.question
  const genre = market.category ?? slugToGenre(market.slug)

  const prob0 = Math.max(0.01, Math.min(0.99, market.leadingProbability ?? 0.5))
  const pct0  = Math.round(prob0 * 100)
  const pct1  = Math.max(1, Math.min(99, 100 - pct0))

  const rawOut0 = market.outcomes?.[0]?.trim() || 'Yes'
  const rawOut1 = market.outcomes?.[1]?.trim() || 'No'
  const isYesNo = rawOut0.toLowerCase() === 'yes' && rawOut1.toLowerCase() === 'no'

  const resolvedWinnerIdx: 0 | 1 | null = resolved
    ? (() => {
        const r = (market.resolvedOutcome ?? '').trim().toLowerCase()
        if (r === rawOut0.toLowerCase()) return 0
        if (r === rawOut1.toLowerCase()) return 1
        return prob0 >= 0.5 ? 0 : 1
      })()
    : null

  const col0 = isYesNo ? YES_SOLID : TEAM_A_SOLID
  const col1 = isYesNo ? NO_SOLID  : TEAM_B_SOLID

  const calledLower = (calledSide ?? '').trim().toLowerCase()
  const isCallOut0 = isYesNo
    ? (calledLower === 'yes' || calledLower === rawOut0.toLowerCase())
    : calledLower === rawOut0.toLowerCase()
  const isCallOut1 = isYesNo
    ? (calledLower === 'no' || calledLower === rawOut1.toLowerCase())
    : calledLower === rawOut1.toLowerCase()

  const multiSubs = market.isMulti && market.submarkets && market.submarkets.length > 2
    ? [...market.submarkets].sort((a, b) => b.probability - a.probability).slice(0, 3)
    : null

  // Determine exit price for stats row
  let resolvedSidePrice: number | null = null
  if (cardVariant === 'chrome') resolvedSidePrice = 1.0
  else if (cardVariant === 'rekt') resolvedSidePrice = 0.0
  else if (resolved && resolvedWinnerIdx != null && calledSide) {
    const callerWon = (isCallOut0 && resolvedWinnerIdx === 0) || (isCallOut1 && resolvedWinnerIdx === 1)
    resolvedSidePrice = callerWon ? 1.0 : 0.0
  }

  const pctGain = resolvedSidePrice != null && calledAt != null && calledAt > 0
    ? (resolvedSidePrice - calledAt) / calledAt * 100
    : null

  const borderStyle = cardVariant === 'chrome'
    ? { border: '1.5px solid rgba(80,180,255,0.4)', boxShadow: '0 0 14px rgba(80,180,255,0.18)' }
    : cardVariant === 'rekt'
      ? { border: '1.5px solid rgba(220,30,40,0.55)', boxShadow: '0 0 12px rgba(220,30,40,0.22)' }
      : { border: '1px solid rgba(255,255,255,0.07)' }

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation()
    navigate(`/market/${market.slug}`)
  }

  const vol = formatCompactVol(market.volume)
  const categoryLabel = resolved
    ? `Resolved: ${market.resolvedOutcome}`
    : (genre || vol || null)

  return (
    <div
      onClick={handleOpen}
      className="pressable"
      style={{ backgroundColor: '#0D0D10', borderRadius: 12, marginTop: 10, cursor: 'pointer', overflow: 'hidden', ...borderStyle }}
    >
      {/* Header row: thumb | category+question | chevron */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 10px 8px' }}>
        {market.imageUrl ? (
          <img src={market.imageUrl} alt="" style={{ width: 46, height: 46, borderRadius: 9, objectFit: 'cover', flexShrink: 0 }} />
        ) : (
          <div style={{ width: 46, height: 46, borderRadius: 9, backgroundColor: '#1E1E24', flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          {categoryLabel && (
            <div style={{ fontSize: 9.5, color: '#686870', lineHeight: '12px', marginBottom: 2 }}>
              {categoryLabel.toLowerCase()}
            </div>
          )}
          <div style={{ fontSize: 13, color: '#EDEDF0', fontWeight: 600, lineHeight: '17px', letterSpacing: -0.1 }}>
            {question}
          </div>
        </div>
        <ChevronRight size={15} color="#636366" style={{ flexShrink: 0, marginTop: 2 }} />
      </div>

      {/* Stats row: posterHandle: entry¢ → exit¢  |  pnl + % */}
      {calledAt != null && posterHandle && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 10px 8px', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 8 }}>
          <span style={{ fontSize: 13, color: '#EDEDF0', fontFamily: GEIST }}>
            {posterHandle}: {Math.round(calledAt * 100)}¢{resolvedSidePrice != null ? ` → ${Math.round(resolvedSidePrice * 100)}¢` : ''}
          </span>
          <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexShrink: 0 }}>
            {pnl != null && (
              <span style={{ fontSize: 14, fontWeight: 500, color: pnl >= 0 ? '#00C805' : '#EB2E2B', fontFamily: GEIST }}>
                {pnl >= 0 ? '+' : '-'}${Math.abs(pnl) >= 10 ? Math.round(Math.abs(pnl)).toLocaleString() : Math.abs(pnl).toFixed(2)}
              </span>
            )}
            {pctGain != null && pnl != null && (
              <span style={{ fontSize: 12.5, fontWeight: 500, color: pnl >= 0 ? '#00C805' : '#EB2E2B', fontFamily: GEIST }}>
                {pnl >= 0 ? '+' : '-'}{Math.round(Math.abs(pctGain))}%
              </span>
            )}
          </div>
        </div>
      )}

      {/* Outcome pills */}
      {multiSubs ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '0 10px 10px' }}>
          {multiSubs.map((sub) => (
            <div key={sub.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.94)', flex: 1, marginRight: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub.label}</span>
              <span style={{ fontSize: 12.5, color: TEAM_A_SOLID, fontWeight: 600 }}>{Math.round(sub.probability * 100)}%</span>
            </div>
          ))}
        </div>
      ) : resolved ? (
        /* Resolved: winner filled, loser dark */
        <div style={{ display: 'flex', gap: 8, padding: '0 10px 10px' }}>
          {([rawOut0, rawOut1] as const).map((label, idx) => {
            const isWinner = idx === 0 ? resolvedWinnerIdx === 0 : resolvedWinnerIdx === 1
            const winBg = idx === 0 ? col0 : col1
            return (
              <div
                key={idx}
                style={{
                  flex: 1, height: 36, borderRadius: 18,
                  backgroundColor: isWinner ? winBg : '#15151B',
                  border: isWinner ? 'none' : '1px solid #272731',
                  paddingLeft: 12, paddingRight: 12,
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 700, color: isWinner ? '#fff' : '#6E6E7A', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {isWinner ? `✓ ${label}` : label}
                </span>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: isWinner ? '#fff' : '#6E6E7A', marginLeft: 4, flexShrink: 0 }}>
                  {isWinner ? '100%' : '0%'}
                </span>
              </div>
            )
          })}
        </div>
      ) : (
        /* Live (unresolved): white-outline pills showing probability */
        <div style={{ display: 'flex', gap: 8, padding: '4px 10px 10px' }}>
          {([
            { label: rawOut0, pct: pct0 },
            { label: rawOut1, pct: pct1 },
          ] as const).map(({ label, pct }, idx) => (
            <div
              key={idx}
              onClick={handleOpen}
              style={{
                flex: 1, paddingTop: 8, paddingBottom: 8, paddingLeft: 8, paddingRight: 8,
                borderRadius: 999,
                border: '1.5px solid rgba(255,255,255,0.75)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 600, color: '#FFFFFF', letterSpacing: -0.1 }}>
                {pct}% {label}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
