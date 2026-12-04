import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChartRange, PricePoint } from '@/lib/jupPredict'

export const OUTCOME_COLORS = ['#00C805', '#38BDF8', '#F59E0B'] as const
const RANGES: ChartRange[] = ['1H', '6H', '1D', '1W', '1M', 'MAX']
const GEIST = "'Geist', system-ui, sans-serif"

export interface ChartSeries {
  id: string
  label: string
  color: string
  currentProb: number
  points: PricePoint[]
}

interface Props {
  series: ChartSeries[]
  range: ChartRange
  onRangeChange: (r: ChartRange) => void
  volumeLabel?: string | null
  loading?: boolean
  /** Shows each series' short name under/over its right-hand % endpoint (used on head-to-head sports charts). */
  showSeriesName?: boolean
}

function fmtScrubTime(tsSec: number, range: ChartRange): string {
  const d = new Date(tsSec * 1000)
  if (range === '1H' || range === '6H' || range === '1D') {
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** Binary search for the nearest point value at timestamp `t`. */
function sampleAt(pts: PricePoint[], t: number): number {
  if (pts.length === 0) return 0
  if (t <= pts[0].t) return pts[0].p
  if (t >= pts[pts.length - 1].t) return pts[pts.length - 1].p
  let lo = 0
  let hi = pts.length - 1
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1
    if (pts[mid].t <= t) lo = mid
    else hi = mid
  }
  const a = pts[lo]
  const b = pts[hi]
  const span = b.t - a.t
  if (span <= 0) return b.p
  const f = (t - a.t) / span
  return a.p + (b.p - a.p) * f
}

export default function MultiOutcomeChart({ series, range, onRangeChange, volumeLabel, loading, showSeriesName = false }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(360)
  const [scrubFrac, setScrubFrac] = useState<number | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => {
      const w = el.getBoundingClientRect().width
      if (w > 80) setWidth(Math.round(w))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const height = 192
  const padTop = 18
  const padBottom = 14
  const padLeft = 2
  const labelGutter = showSeriesName ? 76 : 46
  const plotW = Math.max(120, width - padLeft - labelGutter)
  const plotH = height - padTop - padBottom

  const geometry = useMemo(() => {
    let minT = Infinity
    let maxT = -Infinity
    let minP = Infinity
    let maxP = -Infinity

    for (const s of series) {
      for (const pt of s.points) {
        if (pt.t < minT) minT = pt.t
        if (pt.t > maxT) maxT = pt.t
        if (pt.p < minP) minP = pt.p
        if (pt.p > maxP) maxP = pt.p
      }
      if (s.points.length === 0) {
        if (s.currentProb < minP) minP = s.currentProb
        if (s.currentProb > maxP) maxP = s.currentProb
      }
    }

    const nowSec = Math.floor(Date.now() / 1000)
    if (!Number.isFinite(minT) || !Number.isFinite(maxT) || maxT <= minT) {
      minT = nowSec - 86400
      maxT = nowSec
    }
    if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
      minP = 0
      maxP = 1
    }

    // Add comfortable vertical headroom so lines breathe
    const rawSpan = maxP - minP
    const padP = Math.max(0.06, rawSpan * 0.14)
    const yMin = Math.max(0, minP - padP)
    const yMax = Math.min(1, maxP + padP)
    const ySpan = Math.max(0.08, yMax - yMin)

    const xOf = (t: number) => padLeft + ((t - minT) / (maxT - minT)) * plotW
    const yOf = (p: number) => padTop + (1 - (p - yMin) / ySpan) * plotH

    const paths = series.map((s) => {
      const pts = s.points.length >= 2
        ? s.points
        : [{ t: minT, p: s.currentProb }, { t: maxT, p: s.currentProb }]
      let d = ''
      for (let i = 0; i < pts.length; i++) {
        const x = xOf(pts[i].t)
        const y = yOf(pts[i].p)
        d += i === 0 ? `M${x.toFixed(1)},${y.toFixed(1)}` : `L${x.toFixed(1)},${y.toFixed(1)}`
      }
      const lastPt = pts[pts.length - 1]
      return {
        ...s,
        pts,
        d,
        endX: xOf(lastPt.t),
        endY: yOf(lastPt.p),
        endP: lastPt.p,
      }
    })

    return { minT, maxT, xOf, yOf, paths }
  }, [series, plotW, plotH])

  const scrubTs = scrubFrac != null
    ? geometry.minT + scrubFrac * (geometry.maxT - geometry.minT)
    : null
  const scrubX = scrubFrac != null ? padLeft + scrubFrac * plotW : null

  // Compute endpoint (or scrubbed) values & resolve right-label vertical collisions
  const labelRows = useMemo(() => {
    const raw = geometry.paths.map((s) => {
      const p = scrubTs != null ? sampleAt(s.pts, scrubTs) : s.currentProb
      return {
        id: s.id,
        label: s.label,
        color: s.color,
        prob: p,
        dotX: scrubX ?? s.endX,
        dotY: geometry.yOf(p),
        labelY: geometry.yOf(p),
      }
    })
    const sorted = [...raw].sort((a, b) => a.labelY - b.labelY)
    const minGap = showSeriesName ? 38 : 18
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].labelY - sorted[i - 1].labelY < minGap) {
        sorted[i].labelY = sorted[i - 1].labelY + minGap
      }
    }
    const maxY = height - (showSeriesName ? 18 : 8)
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i].labelY > maxY) sorted[i].labelY = maxY
      if (i > 0 && sorted[i].labelY - sorted[i - 1].labelY < minGap) {
        sorted[i - 1].labelY = Math.max(showSeriesName ? 18 : 12, sorted[i].labelY - minGap)
      }
    }
    return sorted
  }, [geometry, scrubTs, scrubX, showSeriesName])

  function updateScrubFromClientX(clientX: number) {
    const el = wrapRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const frac = (clientX - rect.left - padLeft) / plotW
    setScrubFrac(Math.max(0, Math.min(1, frac)))
  }

  const isSingle = geometry.paths.length === 1
  const singleAreaD = isSingle && geometry.paths[0]
    ? `${geometry.paths[0].d}L${geometry.paths[0].endX.toFixed(1)},${(height - padBottom).toFixed(1)}L${padLeft},${(height - padBottom).toFixed(1)}Z`
    : null

  return (
    <div style={{ marginTop: 10 }}>
      {/* Interactive SVG chart */}
      <div
        ref={wrapRef}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId)
          updateScrubFromClientX(e.clientX)
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || scrubFrac != null) {
            updateScrubFromClientX(e.clientX)
          }
        }}
        onPointerUp={() => setScrubFrac(null)}
        onPointerCancel={() => setScrubFrac(null)}
        onPointerLeave={() => setScrubFrac(null)}
        style={{ position: 'relative', width: '100%', height, touchAction: 'pan-y', userSelect: 'none', cursor: 'crosshair' }}
      >
        {scrubTs != null && (
          <div
            style={{
              position: 'absolute', top: 0, left: 0, zIndex: 2,
              fontSize: 11.5, fontWeight: 500, color: '#A1A1AA', fontFamily: GEIST,
              pointerEvents: 'none',
            }}
          >
            {fmtScrubTime(scrubTs, range)}
          </div>
        )}

        <svg width={width} height={height} style={{ display: 'block', overflow: 'visible' }}>
          <defs>
            {isSingle && geometry.paths[0] && (
              <linearGradient id="yusoSingleArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={geometry.paths[0].color} stopOpacity="0.22" />
                <stop offset="100%" stopColor={geometry.paths[0].color} stopOpacity="0" />
              </linearGradient>
            )}
          </defs>

          {/* Subtle horizontal guide lines */}
          {[0.25, 0.5, 0.75].map((f) => {
            const y = padTop + f * plotH
            return (
              <line
                key={f}
                x1={padLeft}
                x2={padLeft + plotW}
                y1={y}
                y2={y}
                stroke="rgba(255,255,255,0.05)"
                strokeDasharray="2 4"
              />
            )
          })}

          {singleAreaD && <path d={singleAreaD} fill="url(#yusoSingleArea)" />}

          {/* Probability lines */}
          {geometry.paths.map((s) => (
            <path
              key={s.id}
              d={s.d}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={loading ? 0.45 : 1}
              style={{ transition: 'opacity 0.2s ease' }}
            />
          ))}

          {/* Scrub hairline */}
          {scrubX != null && (
            <line
              x1={scrubX}
              x2={scrubX}
              y1={padTop}
              y2={height - padBottom}
              stroke="rgba(255,255,255,0.25)"
              strokeWidth={1}
            />
          )}

          {/* Active dots + right-aligned % (and optional team name) labels */}
          {labelRows.map((row) => (
            <g key={row.id}>
              <circle cx={row.dotX} cy={row.dotY} r={7} fill={row.color} opacity={0.22} />
              <circle cx={row.dotX} cy={row.dotY} r={3.5} fill={row.color} />
              {showSeriesName ? (
                <>
                  <text
                    x={padLeft + plotW + 10}
                    y={row.labelY - 1}
                    fill={row.color}
                    fontSize={16}
                    fontWeight={800}
                    fontFamily={GEIST}
                  >
                    {Math.round(row.prob * 100)}%
                  </text>
                  <text
                    x={padLeft + plotW + 10}
                    y={row.labelY + 13}
                    fill={row.color}
                    fontSize={11.5}
                    fontWeight={600}
                    opacity={0.9}
                    fontFamily="inherit"
                  >
                    {row.label.length > 10 ? `${row.label.slice(0, 9)}…` : row.label}
                  </text>
                </>
              ) : (
                <text
                  x={padLeft + plotW + 10}
                  y={row.labelY + 4}
                  fill={row.color}
                  fontSize={13}
                  fontWeight={700}
                  fontFamily={GEIST}
                >
                  {Math.round(row.prob * 100)}%
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>

      {/* Volume + Timeframe row */}
      <div
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 8, marginTop: 8, paddingBottom: 12, borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <div style={{ fontSize: 12.5, fontWeight: 500, color: '#8E8E93', fontFamily: GEIST, whiteSpace: 'nowrap' }}>
          {volumeLabel || ''}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {RANGES.map((r) => {
            const on = r === range
            return (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                style={{
                  background: on ? 'rgba(255,255,255,0.10)' : 'none',
                  border: 'none',
                  borderRadius: 6,
                  padding: '4px 7px',
                  cursor: 'pointer',
                  fontSize: 11.5,
                  fontWeight: on ? 700 : 500,
                  color: on ? '#fff' : '#71717A',
                  fontFamily: GEIST,
                  transition: 'color 0.12s ease, background-color 0.12s ease',
                }}
              >
                {r}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
