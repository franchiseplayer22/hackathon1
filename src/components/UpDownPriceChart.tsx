import { useMemo, useRef, useState } from 'react'
import {
  ALL_UPDOWN_TFS,
  fmtCountdown,
  fmtUpDownSpot,
  UPDOWN_TF_LABEL,
  type SpotPoint,
  type UpDownCoin,
  type UpDownRound,
  type UpDownTf,
} from '@/lib/jupUpDown'

const GEIST = "'Geist', system-ui, sans-serif"
const UP_GREEN = '#22C55E'
const DOWN_RED = '#EF4444'

interface UpDownPriceChartProps {
  coin: UpDownCoin
  points: SpotPoint[]
  livePrice: number | null
  priceToBeat: number | null
  activeRound: UpDownRound | null
  roundsForTf: UpDownRound[]
  availableTfs: UpDownTf[]
  timeframe: UpDownTf
  nowMs: number
  height?: number
  onSelectTf: (tf: UpDownTf) => void
  onSelectRound: (eventId: string) => void
}

function fmtShortEt(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms))
}

function fmtCrosshairTime(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date(ms))
}

export default function UpDownPriceChart({
  coin,
  points,
  livePrice,
  priceToBeat,
  activeRound,
  roundsForTf,
  availableTfs,
  timeframe,
  nowMs,
  height = 350,
  onSelectTf,
  onSelectRound,
}: UpDownPriceChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const series = useMemo(() => {
    if (points.length === 0) return []
    if (livePrice && Number.isFinite(livePrice) && livePrice > 0) {
      const last = points[points.length - 1]
      if (nowMs - last.t > 1000 || Math.abs(last.p - livePrice) > 0) {
        return [...points, { t: Math.max(nowMs, last.t + 1000), p: livePrice }]
      }
    }
    return points
  }, [points, livePrice, nowMs])

  const currentPx = livePrice ?? (series.length > 0 ? series[series.length - 1].p : null)
  const isWinningUp = priceToBeat != null && currentPx != null ? currentPx >= priceToBeat : true
  const lineColor = isWinningUp ? UP_GREEN : DOWN_RED

  const W = 720
  const H = height
  const padL = 10
  const padR = 72
  const padT = 28
  const padB = 26
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const geometry = useMemo(() => {
    if (series.length < 2) return null
    let minP = Infinity
    let maxP = -Infinity
    for (const pt of series) {
      if (pt.p < minP) minP = pt.p
      if (pt.p > maxP) maxP = pt.p
    }
    if (priceToBeat != null && Number.isFinite(priceToBeat)) {
      minP = Math.min(minP, priceToBeat)
      maxP = Math.max(maxP, priceToBeat)
    }
    const rawSpan = maxP - minP
    const pad = rawSpan > 0 ? rawSpan * 0.16 : Math.max(maxP * 0.002, 0.01)
    const yMin = minP - pad
    const yMax = maxP + pad
    const ySpan = Math.max(yMax - yMin, 1e-9)

    const tMin = series[0].t
    const tMax = Math.max(series[series.length - 1].t, tMin + 1000)
    const tSpan = tMax - tMin

    const xOf = (t: number) => padL + ((t - tMin) / tSpan) * plotW
    const yOf = (p: number) => padT + (1 - (p - yMin) / ySpan) * plotH

    const coords = series.map((pt) => ({ x: xOf(pt.t), y: yOf(pt.p), t: pt.t, p: pt.p }))
    const pathD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' ')
    const areaD = `${pathD} L${coords[coords.length - 1].x.toFixed(2)},${(padT + plotH).toFixed(2)} L${coords[0].x.toFixed(2)},${(padT + plotH).toFixed(2)} Z`

    const beatY = priceToBeat != null ? yOf(priceToBeat) : null
    const roundStartX =
      activeRound && activeRound.windowStartMs >= tMin && activeRound.windowStartMs <= tMax
        ? xOf(activeRound.windowStartMs)
        : null

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
      const p = yMax - frac * ySpan
      return { y: padT + frac * plotH, p }
    })

    const xTickCount = 4
    const xTicks = Array.from({ length: xTickCount + 1 }, (_, i) => {
      const frac = i / xTickCount
      const t = tMin + frac * tSpan
      return { x: padL + frac * plotW, t }
    })

    return { coords, pathD, areaD, beatY, roundStartX, yTicks, xTicks }
  }, [series, priceToBeat, activeRound, plotW, plotH])

  const hovered = hoverIdx != null && geometry?.coords[hoverIdx] ? geometry.coords[hoverIdx] : null
  const displayPx = hovered?.p ?? currentPx
  const delta = priceToBeat != null && displayPx != null ? displayPx - priceToBeat : null
  const deltaPct = priceToBeat && delta != null ? (delta / priceToBeat) * 100 : null

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!geometry || !svgRef.current) return
    const rect = svgRef.current.getBoundingClientRect()
    const relX = ((e.clientX - rect.left) / rect.width) * W
    let best = 0
    let bestDist = Infinity
    for (let i = 0; i < geometry.coords.length; i++) {
      const d = Math.abs(geometry.coords[i].x - relX)
      if (d < bestDist) {
        bestDist = d
        best = i
      }
    }
    setHoverIdx(best)
  }

  const timeLeftMs = activeRound ? Math.max(0, activeRound.windowEndMs - nowMs) : 0
  const isUpcoming = activeRound ? nowMs < activeRound.windowStartMs : false
  const startsInMs = activeRound ? Math.max(0, activeRound.windowStartMs - nowMs) : 0

  return (
    <div
      style={{
        backgroundColor: '#000000',
        borderRadius: 14,
        border: '1px solid rgba(255, 255, 255, 0.09)',
        overflow: 'hidden',
        fontFamily: GEIST,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {/* Top Toolbar: Timeframes (5M/15M/1H/4H/1D) + Rolling Round Windows */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '9px 12px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
          flexWrap: 'wrap',
        }}
      >
        {/* Timeframe Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          {ALL_UPDOWN_TFS.map((tf) => {
            const on = tf === timeframe
            const avail = availableTfs.length === 0 || availableTfs.includes(tf)
            return (
              <button
                key={tf}
                type="button"
                disabled={!avail}
                onClick={() => onSelectTf(tf)}
                style={{
                  background: on ? 'rgba(255, 255, 255, 0.14)' : 'none',
                  border: 'none',
                  borderRadius: 6,
                  padding: '4px 8px',
                  fontSize: 11.5,
                  fontWeight: on ? 700 : 500,
                  color: on ? '#fff' : avail ? '#71717A' : '#32323B',
                  fontFamily: GEIST,
                  cursor: avail ? 'pointer' : 'not-allowed',
                }}
              >
                {UPDOWN_TF_LABEL[tf]}
              </button>
            )
          })}
        </div>

        {/* Rolling Round Window Pills (Nexus timeline) */}
        <div className="no-scrollbar" style={{ display: 'flex', alignItems: 'center', gap: 5, overflowX: 'auto', maxWidth: '100%' }}>
          {roundsForTf.slice(0, 4).map((r) => {
            const on = activeRound?.eventId === r.eventId
            const liveNow = nowMs >= r.windowStartMs && nowMs < r.windowEndMs
            return (
              <button
                key={r.eventId}
                type="button"
                onClick={() => onSelectRound(r.eventId)}
                style={{
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  height: 24,
                  padding: '0 8px',
                  borderRadius: 6,
                  background: on ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.03)',
                  border: on ? '1px solid rgba(255,255,255,0.28)' : '1px solid rgba(255,255,255,0.07)',
                  color: on ? '#fff' : '#8E8E93',
                  fontSize: 11,
                  fontWeight: on ? 600 : 500,
                  fontFamily: GEIST,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {liveNow && (
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      background: UP_GREEN,
                      boxShadow: '0 0 6px rgba(34, 197, 94, 0.8)',
                    }}
                  />
                )}
                {liveNow ? 'Live' : fmtShortEt(r.windowStartMs)}
              </button>
            )
          })}
        </div>
      </div>

      {/* Live Spot Canvas with Dashed "Price to Beat" Line */}
      <div style={{ position: 'relative', width: '100%', height, backgroundColor: '#000000' }}>
        {/* Top-left Nexus Readout Badge */}
        <div
          style={{
            position: 'absolute',
            top: 8,
            left: 12,
            zIndex: 4,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            fontSize: 11.5,
            background: 'rgba(0, 0, 0, 0.65)',
            padding: '3px 8px',
            borderRadius: 6,
          }}
        >
          <span style={{ color: '#A1A1AA' }}>
            Target{' '}
            <strong style={{ color: '#F59E0B', fontWeight: 700 }}>
              {priceToBeat != null ? fmtUpDownSpot(priceToBeat, coin) : isUpcoming ? 'Sets at open' : '—'}
            </strong>
          </span>
          {delta != null && deltaPct != null && (
            <span style={{ color: delta >= 0 ? UP_GREEN : DOWN_RED, fontWeight: 700 }}>
              {delta >= 0 ? '+' : ''}
              {delta.toFixed(coin === 'DOGE' ? 5 : coin === 'XRP' ? 4 : 2)} ({delta >= 0 ? '+' : ''}
              {deltaPct.toFixed(2)}%)
            </span>
          )}
          {hovered ? (
            <span style={{ color: '#71717A' }}>{fmtCrosshairTime(hovered.t)}</span>
          ) : activeRound ? (
            <span style={{ color: '#71717A' }}>
              {isUpcoming ? `Starts in ${fmtCountdown(startsInMs)}` : `Ends in ${fmtCountdown(timeLeftMs)}`}
            </span>
          ) : null}
        </div>

        {!geometry ? (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="spin" style={{ width: 20, height: 20, border: '2px solid #222', borderTopColor: '#fff', borderRadius: '50%' }} />
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setHoverIdx(null)}
            style={{ width: '100%', height: '100%', display: 'block', cursor: 'crosshair' }}
          >
            <defs>
              <linearGradient id={`ud-fill-${coin}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={lineColor} stopOpacity="0.22" />
                <stop offset="100%" stopColor={lineColor} stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Subtle grid lines + right price axis */}
            {geometry.yTicks.map((tk, i) => (
              <g key={i}>
                <line
                  x1={padL}
                  y1={tk.y}
                  x2={W - padR}
                  y2={tk.y}
                  stroke="rgba(255,255,255,0.045)"
                  strokeWidth={1}
                />
                <text
                  x={W - padR + 6}
                  y={tk.y + 3.5}
                  fill="#63636E"
                  fontSize={10.5}
                  fontFamily={GEIST}
                >
                  {tk.p >= 1000
                    ? tk.p.toLocaleString('en-US', { maximumFractionDigits: 1 })
                    : tk.p >= 1
                      ? tk.p.toFixed(2)
                      : tk.p.toFixed(4)}
                </text>
              </g>
            ))}

            {/* Bottom X-axis time labels */}
            {geometry.xTicks.map((tk, i) => (
              <text
                key={i}
                x={tk.x}
                y={H - 7}
                textAnchor={i === 0 ? 'start' : i === geometry.xTicks.length - 1 ? 'end' : 'middle'}
                fill="#52525B"
                fontSize={10}
                fontFamily={GEIST}
              >
                {fmtShortEt(tk.t)}
              </text>
            ))}

            {/* Vertical marker where active round started */}
            {geometry.roundStartX != null && (
              <line
                x1={geometry.roundStartX}
                y1={padT}
                x2={geometry.roundStartX}
                y2={padT + plotH}
                stroke="rgba(255,255,255,0.12)"
                strokeDasharray="3 4"
                strokeWidth={1}
              />
            )}

            {/* Area fill under live spot line */}
            <path d={geometry.areaD} fill={`url(#ud-fill-${coin})`} />

            {/* Dashed horizontal Price-to-Beat line */}
            {geometry.beatY != null && priceToBeat != null && (
              <g>
                <line
                  x1={padL}
                  y1={geometry.beatY}
                  x2={W - padR}
                  y2={geometry.beatY}
                  stroke="#F59E0B"
                  strokeOpacity={0.78}
                  strokeWidth={1.2}
                  strokeDasharray="5 4"
                />
                <rect
                  x={W - padR + 3}
                  y={geometry.beatY - 9}
                  width={66}
                  height={18}
                  rx={4}
                  fill="#F59E0B"
                />
                <text
                  x={W - padR + 36}
                  y={geometry.beatY + 3.5}
                  textAnchor="middle"
                  fill="#050507"
                  fontSize={10}
                  fontWeight={700}
                  fontFamily={GEIST}
                >
                  {priceToBeat >= 1000
                    ? priceToBeat.toLocaleString('en-US', { maximumFractionDigits: 1 })
                    : priceToBeat >= 1
                      ? priceToBeat.toFixed(2)
                      : priceToBeat.toFixed(4)}
                </text>
              </g>
            )}

            {/* Live Spot Price Line */}
            <path
              d={geometry.pathD}
              fill="none"
              stroke={lineColor}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Leading live price dot + right-axis price pill */}
            {geometry.coords.length > 0 && (() => {
              const tip = geometry.coords[geometry.coords.length - 1]
              return (
                <g>
                  <circle cx={tip.x} cy={tip.y} r={6} fill={lineColor} fillOpacity={0.22} />
                  <circle cx={tip.x} cy={tip.y} r={3.2} fill={lineColor} stroke="#000" strokeWidth={1.2} />
                  <rect
                    x={W - padR + 3}
                    y={tip.y - 9}
                    width={66}
                    height={18}
                    rx={4}
                    fill={lineColor}
                  />
                  <text
                    x={W - padR + 36}
                    y={tip.y + 3.5}
                    textAnchor="middle"
                    fill="#050507"
                    fontSize={10}
                    fontWeight={700}
                    fontFamily={GEIST}
                  >
                    {tip.p >= 1000
                      ? tip.p.toLocaleString('en-US', { maximumFractionDigits: 1 })
                      : tip.p >= 1
                        ? tip.p.toFixed(2)
                        : tip.p.toFixed(4)}
                  </text>
                </g>
              )
            })()}

            {/* Hover crosshair */}
            {hovered && (
              <g>
                <line
                  x1={hovered.x}
                  y1={padT}
                  x2={hovered.x}
                  y2={padT + plotH}
                  stroke="rgba(255,255,255,0.28)"
                  strokeDasharray="2 3"
                  strokeWidth={1}
                />
                <circle cx={hovered.x} cy={hovered.y} r={4} fill="#FFFFFF" stroke={lineColor} strokeWidth={2} />
              </g>
            )}
          </svg>
        )}
      </div>
    </div>
  )
}
