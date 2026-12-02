import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { C } from '@/constants/tokens'
import type { MarketRef } from '@/constants/models'

const YES_SOLID    = '#15994E'
const NO_SOLID     = '#C93B44'
const TEAM_A_SOLID = '#2978C4'
const TEAM_B_SOLID = '#C47725'

function formatCompactVol(vol?: number) {
  if (!vol || !Number.isFinite(vol) || vol <= 0) return ''
  if (vol >= 1_000_000) return `$${(vol / 1_000_000).toFixed(1)}M Vol`
  if (vol >= 1_000) return `$${(vol / 1_000).toFixed(1)}k Vol`
  return `$${Math.round(vol)} Vol`
}

interface Props {
  market: MarketRef
  calledSide?: string
  showTradeButtons?: boolean
}

export default function MarketEmbed({ market, calledSide, showTradeButtons = true }: Props) {
  const navigate = useNavigate()
  const resolved = !!market.resolvedOutcome
  const question = market.displayQuestion ?? market.question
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

  const displayPct0 = resolvedWinnerIdx === 0 ? 100 : resolvedWinnerIdx === 1 ? 0 : pct0
  const displayPct1 = resolvedWinnerIdx === 1 ? 100 : resolvedWinnerIdx === 0 ? 0 : pct1

  const col0 = isYesNo ? YES_SOLID : TEAM_A_SOLID
  const col1 = isYesNo ? NO_SOLID : TEAM_B_SOLID

  const vol = formatCompactVol(market.volume)

  const calledLower = (calledSide ?? '').trim().toLowerCase()
  const isCallOut0 = calledLower === 'yes' || calledLower === rawOut0.toLowerCase()
  const isCallOut1 = calledLower === 'no'  || calledLower === rawOut1.toLowerCase()

  const multiSubs = market.isMulti && market.submarkets && market.submarkets.length > 2
    ? [...market.submarkets].sort((a, b) => b.probability - a.probability).slice(0, 3)
    : null

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation()
    navigate(`/market/${market.slug}`)
  }

  return (
    <div
      onClick={handleOpen}
      className="pressable"
      style={{
        backgroundColor: '#0E0E10',
        borderRadius: 12,
        border: `1px solid ${C.divider}`,
        padding: '10px 12px',
        marginTop: 8,
        cursor: 'pointer',
      }}
    >
      {/* Image + question */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 10 }}>
        {market.imageUrl && (
          <img
            src={market.imageUrl}
            alt=""
            style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
          />
        )}
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 12.5, color: C.secondary, marginBottom: 2 }}>
            {resolved ? `Resolved: ${market.resolvedOutcome}` : vol}
          </div>
          <div style={{ fontSize: 13.5, color: C.text, lineHeight: '17px', fontWeight: 500 }}>
            {question}
          </div>
        </div>
      </div>

      {multiSubs ? (
        /* Multi-outcome */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {multiSubs.map((sub) => {
            const pct = Math.round(sub.probability * 100)
            return (
              <div key={sub.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12.5, color: C.text, flex: 1, marginRight: 8 }} className="truncate">{sub.label}</span>
                <span style={{ fontSize: 12.5, color: TEAM_A_SOLID, fontWeight: 600 }}>{pct}%</span>
              </div>
            )
          })}
        </div>
      ) : (
        /* Binary outcome pills */
        <div style={{ display: 'flex', gap: 6 }}>
          <Pill
            label={rawOut0}
            pct={displayPct0}
            color={col0}
            highlight={isCallOut0}
            showTradeButton={showTradeButtons && !resolved}
            onClick={handleOpen}
          />
          <Pill
            label={rawOut1}
            pct={displayPct1}
            color={col1}
            highlight={isCallOut1}
            showTradeButton={showTradeButtons && !resolved}
            onClick={handleOpen}
          />
        </div>
      )}
    </div>
  )
}

function Pill({
  label, pct, color, highlight, showTradeButton, onClick,
}: {
  label: string; pct: number; color: string; highlight: boolean; showTradeButton: boolean; onClick: (e: React.MouseEvent) => void
}) {
  return (
    <div
      onClick={onClick}
      style={{
        flex: 1,
        backgroundColor: highlight ? color : `${color}22`,
        borderRadius: 8,
        padding: '6px 10px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        border: highlight ? 'none' : `1px solid ${color}44`,
        cursor: showTradeButton ? 'pointer' : 'default',
      }}
    >
      <span style={{ fontSize: 12.5, color: highlight ? '#fff' : color, fontWeight: 600, flex: 1 }} className="truncate">{label}</span>
      <span style={{ fontSize: 13, color: highlight ? '#fff' : color, fontWeight: 700, marginLeft: 4 }}>{pct}%</span>
    </div>
  )
}
