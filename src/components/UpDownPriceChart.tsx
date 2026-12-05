import { useEffect, useRef, useState } from 'react'
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LastPriceAnimationMode,
  LineStyle,
  LineType,
  createChart,
  type AreaData,
  type CandlestickData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import { CandlestickChart, TrendingUp } from 'lucide-react'
import { CANDLE_BG, CANDLE_DOWN, CANDLE_UP } from '@/components/PerpCandleChart'
import {
  ALL_UPDOWN_TFS,
  fetchUpDownCandles,
  fmtCountdown,
  fmtUpDownSpot,
  UPDOWN_CHART_INTERVALS,
  UPDOWN_COIN_META,
  UPDOWN_TF_LABEL,
  type UpDownCandle,
  type UpDownChartInterval,
  type UpDownCoin,
  type UpDownRound,
  type UpDownTf,
} from '@/lib/jupUpDown'

const GEIST = "'Geist', system-ui, sans-serif"
const UP_GREEN = '#22C55E'
const DOWN_RED = '#EF4444'
const BEAT_AMBER = '#F59E0B'

/** Slight playhead delay (ms) so ticks buffer ahead and both X and Y glide in one continuous fluid 60/120fps motion. */
const FLUID_DELAY_MS = 1100
/** Visible history span in fluid 1s mode (ms). */
const FLUID_WINDOW_MS = 75_000
/** Right breathing room ahead of the live dot (ms). */
const FLUID_RIGHT_PAD_MS = 9_000

export type UpDownChartStyle = 'line' | 'candles'

interface UpDownPriceChartProps {
  coin: UpDownCoin
  /** Ref mutated on every sub-second WS tick for zero-lag 60/120fps chart animation. */
  liveTickRef: React.MutableRefObject<{ price: number; ts: number } | null>
  livePrice: number | null
  priceToBeat: number | null
  activeRound: UpDownRound | null
  roundsForTf: UpDownRound[]
  availableTfs: UpDownTf[]
  /** Jupiter Up/Down market round timeframe (5m/15m/1h/4h/1d). */
  marketTf: UpDownTf
  nowMs: number
  height?: number
  onSelectMarketTf: (tf: UpDownTf) => void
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

function fmtAxisSec(ms: number): string {
  const d = new Date(ms)
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  const s = String(d.getSeconds()).padStart(2, '0')
  return `${h}:${m}:${s}`
}

function fmtAxisPx(px: number, decimals: number): string {
  if (px >= 1000) return px.toLocaleString('en-US', { minimumFractionDigits: Math.min(decimals, 2), maximumFractionDigits: Math.min(decimals, 2) })
  return px.toFixed(decimals)
}

function intervalSec(iv: UpDownChartInterval): number {
  return UPDOWN_CHART_INTERVALS.find((x) => x.id === iv)?.sec ?? 1
}

/**
 * Samples the buffered tick array at an arbitrary millisecond timestamp `t` using cosine-eased
 * interpolation between surrounding ticks so price flows without sharp corners or 1s snapping.
 */
function sampleSmoothPrice(pts: Array<{ t: number; p: number }>, t: number): number | null {
  const n = pts.length
  if (n === 0) return null
  if (t <= pts[0].t) return pts[0].p
  if (t >= pts[n - 1].t) return pts[n - 1].p

  // Binary search for segment [lo, hi] bracketing t
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (pts[mid].t <= t) lo = mid
    else hi = mid
  }
  const a = pts[lo]
  const b = pts[hi]
  const dt = b.t - a.t
  if (dt <= 0) return b.p
  const frac = Math.max(0, Math.min(1, (t - a.t) / dt))
  // Cosine ease gives silky S-curve velocity between ticks
  const u = 0.5 - 0.5 * Math.cos(Math.PI * frac)
  return a.p + (b.p - a.p) * u
}

/** Draws a smooth monotone cubic spline through screen coordinates (no overshooting, no kinks). */
function traceSmoothCurve(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>) {
  const n = pts.length
  if (n === 0) return
  ctx.moveTo(pts[0].x, pts[0].y)
  if (n === 1) return
  if (n === 2) {
    ctx.lineTo(pts[1].x, pts[1].y)
    return
  }

  // Fritsch-Carlson monotone cubic tangents (exact curve math used by D3 curveMonotoneX / Polymarket)
  const dx: number[] = new Array(n - 1)
  const dy: number[] = new Array(n - 1)
  const slope: number[] = new Array(n - 1)
  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(0.001, pts[i + 1].x - pts[i].x)
    dy[i] = pts[i + 1].y - pts[i].y
    slope[i] = dy[i] / dx[i]
  }

  const m: number[] = new Array(n)
  m[0] = slope[0]
  m[n - 1] = slope[n - 2]
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) {
      m[i] = 0
    } else {
      const w1 = 2 * dx[i] + dx[i - 1]
      const w2 = dx[i] + 2 * dx[i - 1]
      m[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i])
    }
  }

  for (let i = 0; i < n - 1; i++) {
    const seg = dx[i] / 3
    const cp1x = pts[i].x + seg
    const cp1y = pts[i].y + m[i] * seg
    const cp2x = pts[i + 1].x - seg
    const cp2y = pts[i + 1].y - m[i + 1] * seg
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, pts[i + 1].x, pts[i + 1].y)
  }
}

/**
 * Ultra-smooth 60/120fps Polymarket/Kalshi-style fluid live line canvas.
 * Buffers live ticks behind a tiny 1.1s playhead delay so BOTH X (time) and Y (price)
 * flow continuously every frame with zero 1-second snapping or staircase jumps.
 */
function FluidLiveLineCanvas({
  coin,
  liveTickRef,
  priceToBeat,
  height,
  decimals,
  onHoverPrice,
}: {
  coin: UpDownCoin
  liveTickRef: React.MutableRefObject<{ price: number; ts: number } | null>
  priceToBeat: number | null
  height: number
  decimals: number
  onHoverPrice: (px: number | null) => void
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [loading, setLoading] = useState(true)

  const beatRef = useRef<number | null>(priceToBeat)
  useEffect(() => { beatRef.current = priceToBeat }, [priceToBeat])

  const hoverRef = useRef<{ x: number; y: number } | null>(null)
  const onHoverRef = useRef(onHoverPrice)
  useEffect(() => { onHoverRef.current = onHoverPrice }, [onHoverPrice])

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return

    let alive = true
    const ctrl = new AbortController()
    setLoading(true)

    // Raw timestamped tick buffer (ms)
    const ticks: Array<{ t: number; p: number }> = []
    let lastIngestedTs = 0
    let lastIngestedPx = 0

    // Smoothed camera & tip state (eased every frame)
    let viewMin = 0
    let viewMax = 0
    let smoothTipPx: number | null = null
    let width = wrap.clientWidth || 600

    const resize = () => {
      width = Math.max(240, Math.floor(wrap.clientWidth || 600))
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(wrap)

    // Seed initial 240s of native 1s history (Binance 1s / HL fallback)
    fetchUpDownCandles(coin, '1s', ctrl.signal)
      .then((bars) => {
        if (!alive || ctrl.signal.aborted) return
        for (const b of bars) {
          const tMs = b.t * 1000
          if (ticks.length === 0 || tMs > ticks[ticks.length - 1].t) {
            ticks.push({ t: tMs, p: b.c })
          }
        }
        if (ticks.length > 0) {
          const last = ticks[ticks.length - 1]
          lastIngestedTs = last.t
          lastIngestedPx = last.p
          smoothTipPx = last.p
        }
        setLoading(false)
      })
      .catch(() => {
        if (alive) setLoading(false)
      })

    let rafId = 0
    let lastHoverEmitMs = 0

    const draw = () => {
      rafId = window.requestAnimationFrame(draw)
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const now = Date.now()
      // Ingest any new sub-second WS tick into the buffer
      const incoming = liveTickRef.current
      if (incoming && Number.isFinite(incoming.price) && incoming.price > 0) {
        const ts = Math.max(incoming.ts, lastIngestedTs + 1)
        if (incoming.ts > lastIngestedTs || incoming.price !== lastIngestedPx) {
          ticks.push({ t: ts, p: incoming.price })
          lastIngestedTs = ts
          lastIngestedPx = incoming.price
          if (ticks.length === 1) {
            smoothTipPx = incoming.price
            setLoading(false)
          }
        }
      }

      // Prune old ticks far outside the visible window (> 3.5 min old)
      const pruneBefore = now - 210_000
      while (ticks.length > 4 && ticks[1].t < pruneBefore) {
        ticks.shift()
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      ctx.save()
      ctx.scale(dpr, dpr)

      // Pure black canvas
      ctx.fillStyle = CANDLE_BG
      ctx.fillRect(0, 0, width, height)

      if (ticks.length < 2) {
        ctx.restore()
        return
      }

      const padL = 8
      const padR = 68
      const padT = 26
      const padB = 24
      const plotW = Math.max(60, width - padL - padR)
      const plotH = Math.max(60, height - padT - padB)

      // Fluid delayed playhead: glides smoothly at 60/120fps through buffered ticks
      const playheadMs = now - FLUID_DELAY_MS
      const winStart = playheadMs - FLUID_WINDOW_MS
      const winEnd = playheadMs + FLUID_RIGHT_PAD_MS
      const winSpan = winEnd - winStart

      // Sample smoothly interpolated leading price at playheadMs + subtle exponential easing
      const rawTipPx = sampleSmoothPrice(ticks, playheadMs) ?? ticks[ticks.length - 1].p
      if (smoothTipPx == null) smoothTipPx = rawTipPx
      else smoothTipPx += (rawTipPx - smoothTipPx) * 0.22

      // Build visible polyline up to playheadMs (every ~550ms sample for clean spline without noise)
      const visPts: Array<{ t: number; p: number }> = []
      const firstIdx = Math.max(0, ticks.findIndex((pt) => pt.t >= winStart) - 1)
      let lastPushedT = -Infinity
      for (let i = firstIdx; i < ticks.length; i++) {
        const pt = ticks[i]
        if (pt.t > playheadMs - 120) break
        // Keep ~1 point per 650ms so monotone spline is ultra-smooth, not jittery
        if (pt.t - lastPushedT >= 650 || i === firstIdx) {
          visPts.push(pt)
          lastPushedT = pt.t
        }
      }
      visPts.push({ t: playheadMs, p: smoothTipPx })

      // Target Y-axis range covering visible curve + Price to Beat
      let tMin = Infinity
      let tMax = -Infinity
      for (const pt of visPts) {
        if (pt.p < tMin) tMin = pt.p
        if (pt.p > tMax) tMax = pt.p
      }
      const beat = beatRef.current
      if (beat != null && Number.isFinite(beat) && beat > 0) {
        // Include beat line unless it's wildly far off (> 4% away) so short-term moves stay crisp
        const mid = (tMin + tMax) / 2
        if (Math.abs(beat - mid) / Math.max(mid, 1e-6) < 0.04) {
          tMin = Math.min(tMin, beat)
          tMax = Math.max(tMax, beat)
        }
      }
      const rawSpan = tMax - tMin
      const minSpan = Math.max(smoothTipPx * 0.0007, Math.pow(10, -decimals) * 8)
      const effSpan = Math.max(rawSpan, minSpan)
      const padY = effSpan * 0.18
      const desiredMin = (tMin + tMax) / 2 - effSpan / 2 - padY
      const desiredMax = (tMin + tMax) / 2 + effSpan / 2 + padY

      // Smoothly ease Y-axis bounds every frame (never snaps vertically!)
      if (viewMax <= viewMin || Math.abs(desiredMax - viewMax) > effSpan * 4) {
        viewMin = desiredMin
        viewMax = desiredMax
      } else {
        viewMin += (desiredMin - viewMin) * 0.08
        viewMax += (desiredMax - viewMax) * 0.08
      }
      const viewSpan = Math.max(viewMax - viewMin, 1e-9)

      const xOf = (t: number) => padL + ((t - winStart) / winSpan) * plotW
      const yOf = (p: number) => padT + (1 - (p - viewMin) / viewSpan) * plotH

      // 1. Subtle horizontal grid + right Y-axis labels
      ctx.font = `500 10.5px ${GEIST}`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'left'
      const yTickCount = 4
      for (let i = 0; i <= yTickCount; i++) {
        const frac = i / yTickCount
        const y = padT + frac * plotH
        const val = viewMax - frac * viewSpan
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(padL, y)
        ctx.lineTo(padL + plotW, y)
        ctx.stroke()

        ctx.fillStyle = '#63636E'
        ctx.fillText(fmtAxisPx(val, decimals), padL + plotW + 6, y)
      }

      // 2. Smoothly sliding vertical time grid + HH:MM:SS labels (every 15s)
      const stepMs = 15_000
      const firstGridT = Math.ceil(winStart / stepMs) * stepMs
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      for (let gt = firstGridT; gt <= winEnd; gt += stepMs) {
        const gx = xOf(gt)
        if (gx < padL + 24 || gx > padL + plotW - 18) continue
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(gx, padT)
        ctx.lineTo(gx, padT + plotH)
        ctx.stroke()

        ctx.fillStyle = '#52525B'
        ctx.fillText(fmtAxisSec(gt), gx, padT + plotH + 7)
      }

      // Clip plot area so curve never bleeds over axes
      ctx.save()
      ctx.beginPath()
      ctx.rect(padL, padT - 4, plotW, plotH + 8)
      ctx.clip()

      // 3. Dashed amber Price-to-Beat line
      const beatY = beat != null ? yOf(beat) : null
      if (beatY != null && beatY >= padT - 4 && beatY <= padT + plotH + 4) {
        ctx.save()
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)'
        ctx.lineWidth = 1.2
        ctx.setLineDash([5, 4])
        ctx.beginPath()
        ctx.moveTo(padL, beatY)
        ctx.lineTo(padL + plotW, beatY)
        ctx.stroke()
        ctx.restore()
      }

      // 4. Smooth Monotone Cubic Spline Curve + Rich Visible Gradient Fill
      //    Portions above Price-to-Beat glow emerald green; portions below glow crimson red.
      const isUp = beat != null ? smoothTipPx >= beat : smoothTipPx >= visPts[0].p
      const strokeColor = isUp ? UP_GREEN : DOWN_RED
      const screenPts = visPts.map((pt) => ({ x: xOf(pt.t), y: yOf(pt.p) }))
      const tip = screenPts[screenPts.length - 1]
      const first = screenPts[0]

      // Anchor gradient top to the actual highest point of the curve so the fill is ALWAYS vivid
      let curveTopY = padT + plotH
      for (const sp of screenPts) {
        if (sp.y < curveTopY) curveTopY = sp.y
      }
      const gradTop = Math.max(padT, curveTopY - 6)
      const gradBottom = padT + plotH

      const drawStyledSpline = (color: string, topRgba: string, midRgba: string) => {
        const grad = ctx.createLinearGradient(0, gradTop, 0, gradBottom)
        grad.addColorStop(0, topRgba)
        grad.addColorStop(0.55, midRgba)
        grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)')

        ctx.beginPath()
        traceSmoothCurve(ctx, screenPts)
        ctx.lineTo(tip.x, gradBottom)
        ctx.lineTo(first.x, gradBottom)
        ctx.closePath()
        ctx.fillStyle = grad
        ctx.fill()

        ctx.save()
        ctx.shadowColor = color
        ctx.shadowBlur = 8
        ctx.beginPath()
        traceSmoothCurve(ctx, screenPts)
        ctx.strokeStyle = color
        ctx.lineWidth = 2.2
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        ctx.stroke()
        ctx.restore()
      }

      if (beatY != null && beatY > padT && beatY < padT + plotH) {
        // Above Price-to-Beat: green line + green gradient
        ctx.save()
        ctx.beginPath()
        ctx.rect(padL, padT - 4, plotW, Math.max(0, beatY - (padT - 4)))
        ctx.clip()
        drawStyledSpline(UP_GREEN, 'rgba(34, 197, 94, 0.44)', 'rgba(34, 197, 94, 0.16)')
        ctx.restore()

        // Below Price-to-Beat: red line + red gradient
        ctx.save()
        ctx.beginPath()
        ctx.rect(padL, beatY, plotW, Math.max(0, padT + plotH + 4 - beatY))
        ctx.clip()
        drawStyledSpline(DOWN_RED, 'rgba(239, 68, 68, 0.42)', 'rgba(239, 68, 68, 0.15)')
        ctx.restore()
      } else {
        drawStyledSpline(
          strokeColor,
          isUp ? 'rgba(34, 197, 94, 0.44)' : 'rgba(239, 68, 68, 0.42)',
          isUp ? 'rgba(34, 197, 94, 0.16)' : 'rgba(239, 68, 68, 0.15)',
        )
      }

      // 5. Pulsing glowing live tip dot (Polymarket/Kalshi signature radar pulse)
      const pulsePhase = (now % 1400) / 1400
      const pulseRadius = 4 + pulsePhase * 9
      const pulseAlpha = (1 - pulsePhase) * 0.45
      ctx.beginPath()
      ctx.arc(tip.x, tip.y, pulseRadius, 0, Math.PI * 2)
      ctx.fillStyle = isUp ? `rgba(34, 197, 94, ${pulseAlpha.toFixed(3)})` : `rgba(239, 68, 68, ${pulseAlpha.toFixed(3)})`
      ctx.fill()

      ctx.beginPath()
      ctx.arc(tip.x, tip.y, 3.6, 0, Math.PI * 2)
      ctx.fillStyle = strokeColor
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = '#000000'
      ctx.stroke()

      // 6. Optional hover crosshair
      const hv = hoverRef.current
      if (hv && hv.x >= padL && hv.x <= tip.x) {
        const hvT = winStart + ((hv.x - padL) / plotW) * winSpan
        const hvPx = sampleSmoothPrice(ticks, Math.min(hvT, playheadMs))
        if (hvPx != null) {
          const hvY = yOf(hvPx)
          ctx.save()
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)'
          ctx.lineWidth = 1
          ctx.setLineDash([3, 3])
          ctx.beginPath()
          ctx.moveTo(hv.x, padT)
          ctx.lineTo(hv.x, padT + plotH)
          ctx.moveTo(padL, hvY)
          ctx.lineTo(padL + plotW, hvY)
          ctx.stroke()
          ctx.restore()

          ctx.beginPath()
          ctx.arc(hv.x, hvY, 4, 0, Math.PI * 2)
          ctx.fillStyle = '#FFFFFF'
          ctx.fill()
          ctx.lineWidth = 2
          ctx.strokeStyle = strokeColor
          ctx.stroke()

          if (now - lastHoverEmitMs > 90) {
            lastHoverEmitMs = now
            onHoverRef.current(hvPx)
          }
        }
      }

      ctx.restore() // end plot clip

      // Right axis border line
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(padL + plotW, 0)
      ctx.lineTo(padL + plotW, padT + plotH)
      ctx.moveTo(0, padT + plotH)
      ctx.lineTo(width, padT + plotH)
      ctx.stroke()

      // 7. Right-axis Price-to-Beat pill + Live Price pill
      const drawAxisPill = (y: number, label: string, bg: string, fg: string) => {
        const clampedY = Math.max(padT + 9, Math.min(padT + plotH - 9, y))
        const pillX = padL + plotW + 3
        const pillW = padR - 6
        const pillH = 18
        ctx.fillStyle = bg
        ctx.beginPath()
        ctx.roundRect(pillX, clampedY - pillH / 2, pillW, pillH, 4)
        ctx.fill()
        ctx.fillStyle = fg
        ctx.font = `700 10px ${GEIST}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(label, pillX + pillW / 2, clampedY + 0.5)
      }

      if (beatY != null && beat != null) {
        drawAxisPill(beatY, fmtAxisPx(beat, decimals), BEAT_AMBER, '#050507')
      }
      drawAxisPill(tip.y, fmtAxisPx(smoothTipPx, decimals), strokeColor, '#050507')

      ctx.restore()
    }

    rafId = window.requestAnimationFrame(draw)

    return () => {
      alive = false
      ctrl.abort()
      window.cancelAnimationFrame(rafId)
      ro.disconnect()
    }
  }, [coin, height, decimals, liveTickRef])

  return (
    <div
      ref={wrapRef}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        hoverRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
      }}
      onMouseLeave={() => {
        hoverRef.current = null
        onHoverPrice(null)
      }}
      style={{ position: 'relative', width: '100%', height, backgroundColor: CANDLE_BG, cursor: 'crosshair' }}
    >
      {loading && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div className="spin" style={{ width: 20, height: 20, border: '2px solid #222', borderTopColor: UP_GREEN, borderRadius: '50%' }} />
        </div>
      )}
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />
    </div>
  )
}

export default function UpDownPriceChart({
  coin,
  liveTickRef,
  livePrice,
  priceToBeat,
  activeRound,
  roundsForTf,
  availableTfs,
  marketTf,
  nowMs,
  height = 350,
  onSelectMarketTf,
  onSelectRound,
}: UpDownPriceChartProps) {
  const [chartStyle, setChartStyle] = useState<UpDownChartStyle>('line')
  const [chartInterval, setChartInterval] = useState<UpDownChartInterval>('1s')
  const [loading, setLoading] = useState(true)
  const [hoveredPx, setHoveredPx] = useState<number | null>(null)
  const [hoveredOhlc, setHoveredOhlc] = useState<UpDownCandle | null>(null)
  const [latestCandle, setLatestCandle] = useState<UpDownCandle | null>(null)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const areaRef = useRef<ISeriesApi<'Area'> | null>(null)
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const beatLineRef = useRef<IPriceLine | null>(null)

  const lastBarRef = useRef<UpDownCandle | null>(null)
  const displayedPxRef = useRef<number | null>(null)
  const seededRef = useRef(false)

  const isFluid1sLine = chartStyle === 'line' && chartInterval === '1s'
  const decimals = UPDOWN_COIN_META[coin]?.decimals ?? 2
  const minMove = Math.pow(10, -decimals)

  const currentPx = hoveredPx ?? livePrice ?? latestCandle?.c ?? null
  const isWinningUp = priceToBeat != null && currentPx != null ? currentPx >= priceToBeat : true
  const accentColor = isWinningUp ? UP_GREEN : DOWN_RED

  // Lightweight-charts effect — used for Candles mode (any interval) and Line mode on 1m..1d
  useEffect(() => {
    if (isFluid1sLine) return
    const el = containerRef.current
    if (!el) return

    seededRef.current = false
    lastBarRef.current = null
    displayedPxRef.current = null
    beatLineRef.current = null
    setHoveredPx(null)
    setHoveredOhlc(null)
    setLatestCandle(null)
    setLoading(true)

    const is1s = chartInterval === '1s'

    const chart = createChart(el, {
      width: el.clientWidth || 560,
      height,
      layout: {
        background: { type: ColorType.Solid, color: CANDLE_BG },
        textColor: '#71717A',
        fontFamily: GEIST,
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.035)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.045)' },
      },
      crosshair: {
        mode: CrosshairMode.Magnet,
        vertLine: { color: 'rgba(255, 255, 255, 0.25)', width: 1, labelBackgroundColor: '#1E1E24' },
        horzLine: { color: 'rgba(255, 255, 255, 0.25)', width: 1, labelBackgroundColor: '#1E1E24' },
      },
      rightPriceScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        scaleMargins: { top: 0.14, bottom: 0.12 },
        autoScale: true,
      },
      timeScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        timeVisible: true,
        secondsVisible: is1s,
        rightOffset: is1s ? 10 : 6,
        barSpacing: is1s ? 5 : 7,
        shiftVisibleRangeOnNewBar: true,
      },
      handleScroll: {
        mouseWheel: false,
        pressedMouseMove: false,
        horzTouchDrag: false,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: { time: false, price: false },
        axisDoubleClickReset: { time: false, price: false },
        mouseWheel: false,
        pinch: false,
      },
    })

    chartRef.current = chart
    areaRef.current = null
    candleRef.current = null

    if (chartStyle === 'line') {
      const area = chart.addSeries(AreaSeries, {
        lineColor: isWinningUp ? UP_GREEN : DOWN_RED,
        topColor: isWinningUp ? 'rgba(34, 197, 94, 0.42)' : 'rgba(239, 68, 68, 0.40)',
        bottomColor: 'rgba(0, 0, 0, 0.0)',
        lineWidth: 2,
        lineType: LineType.Curved,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 4,
        priceLineVisible: false,
        lastValueVisible: true,
        lastPriceAnimation: LastPriceAnimationMode.Continuous,
        priceFormat: { type: 'price', precision: decimals, minMove },
      })
      areaRef.current = area

      chart.subscribeCrosshairMove((param) => {
        if (!param.time) { setHoveredPx(null); return }
        const pt = param.seriesData.get(area) as AreaData<UTCTimestamp> | undefined
        if (pt && typeof pt.value === 'number') setHoveredPx(pt.value)
        else setHoveredPx(null)
      })
    } else {
      const candles = chart.addSeries(CandlestickSeries, {
        upColor: CANDLE_UP,
        downColor: CANDLE_DOWN,
        borderUpColor: CANDLE_UP,
        borderDownColor: CANDLE_DOWN,
        wickUpColor: CANDLE_UP,
        wickDownColor: CANDLE_DOWN,
        priceLineVisible: true,
        priceLineColor: 'rgba(255, 255, 255, 0.35)',
        priceLineWidth: 1,
        priceFormat: { type: 'price', precision: decimals, minMove },
      })
      candleRef.current = candles

      chart.subscribeCrosshairMove((param) => {
        if (!param.time) { setHoveredOhlc(null); setHoveredPx(null); return }
        const bar = param.seriesData.get(candles) as CandlestickData<UTCTimestamp> | undefined
        if (bar && typeof bar.close === 'number') {
          setHoveredOhlc({ t: Number(param.time), o: bar.open, h: bar.high, l: bar.low, c: bar.close })
          setHoveredPx(bar.close)
        } else {
          setHoveredOhlc(null)
          setHoveredPx(null)
        }
      })
    }

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width
      if (w && w > 0) chart.applyOptions({ width: Math.floor(w) })
    })
    ro.observe(el)

    const ctrl = new AbortController()
    fetchUpDownCandles(coin, chartInterval, ctrl.signal)
      .then((bars) => {
        if (ctrl.signal.aborted || bars.length === 0) return
        const dedup: UpDownCandle[] = []
        let prevT = -1
        for (const b of bars) {
          if (b.t > prevT) {
            dedup.push(b)
            prevT = b.t
          }
        }
        if (dedup.length === 0) return

        const last = dedup[dedup.length - 1]
        lastBarRef.current = { ...last }
        displayedPxRef.current = last.c
        setLatestCandle(last)

        if (areaRef.current) {
          areaRef.current.setData(dedup.map((b) => ({ time: b.t as UTCTimestamp, value: b.c })))
        } else if (candleRef.current) {
          candleRef.current.setData(
            dedup.map((b) => ({ time: b.t as UTCTimestamp, open: b.o, high: b.h, low: b.l, close: b.c })),
          )
        }

        const visibleBars = is1s ? 85 : 68
        if (dedup.length > visibleBars) {
          chart.timeScale().setVisibleLogicalRange({
            from: dedup.length - visibleBars,
            to: dedup.length + (is1s ? 8 : 6),
          })
        } else {
          chart.timeScale().fitContent()
        }

        seededRef.current = true
        setLoading(false)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setLoading(false)
      })

    const ivSec = intervalSec(chartInterval)
    let rafId = 0
    let lastHoverEmitMs = 0
    let lastPushMs = 0

    const animate = (frameMs: number) => {
      rafId = window.requestAnimationFrame(animate)
      if (!seededRef.current) return

      const tick = liveTickRef.current
      const last = lastBarRef.current
      if (!tick || !Number.isFinite(tick.price) || tick.price <= 0) return

      const targetPx = tick.price
      const prevDisp = displayedPxRef.current ?? targetPx
      const nextDisp = chartStyle === 'line'
        ? (Math.abs(targetPx - prevDisp) < minMove * 0.15 ? targetPx : prevDisp + (targetPx - prevDisp) * 0.18)
        : targetPx

      const nowSec = Math.floor(Date.now() / 1000)
      const bucketSec = Math.floor(nowSec / ivSec) * ivSec
      const barTime = last ? Math.max(last.t, bucketSec) : bucketSec

      const timeAdvanced = !last || barTime > last.t
      const priceMoved = Math.abs(nextDisp - prevDisp) >= minMove * 0.05
      if (!timeAdvanced && !priceMoved) return
      if (!timeAdvanced && frameMs - lastPushMs < 33) return
      lastPushMs = frameMs
      displayedPxRef.current = nextDisp

      if (areaRef.current) {
        const nextBar: UpDownCandle = timeAdvanced
          ? { t: barTime, o: nextDisp, h: nextDisp, l: nextDisp, c: nextDisp }
          : { ...last!, h: Math.max(last!.h, nextDisp), l: Math.min(last!.l, nextDisp), c: nextDisp }
        lastBarRef.current = nextBar
        try { areaRef.current.update({ time: barTime as UTCTimestamp, value: nextDisp }) } catch { /* ignore */ }
      } else if (candleRef.current) {
        const nextBar: UpDownCandle = timeAdvanced
          ? { t: barTime, o: last ? last.c : targetPx, h: Math.max(last ? last.c : targetPx, targetPx), l: Math.min(last ? last.c : targetPx, targetPx), c: targetPx }
          : { ...last!, h: Math.max(last!.h, targetPx), l: Math.min(last!.l, targetPx), c: targetPx }
        lastBarRef.current = nextBar
        try {
          candleRef.current.update({
            time: barTime as UTCTimestamp,
            open: nextBar.o,
            high: nextBar.h,
            low: nextBar.l,
            close: nextBar.c,
          })
        } catch { /* ignore */ }
      }
    }

    rafId = window.requestAnimationFrame(animate)

    return () => {
      ctrl.abort()
      window.cancelAnimationFrame(rafId)
      ro.disconnect()
      chart.remove()
      chartRef.current = null
      areaRef.current = null
      candleRef.current = null
      beatLineRef.current = null
    }
  }, [isFluid1sLine, coin, chartStyle, chartInterval, height, decimals, minMove, liveTickRef])

  // Sync dashed amber Price-to-Beat line for lightweight-charts mode
  useEffect(() => {
    if (isFluid1sLine) return
    const activeSeries = areaRef.current ?? candleRef.current
    if (!activeSeries) return
    if (beatLineRef.current) {
      try { activeSeries.removePriceLine(beatLineRef.current) } catch { /* ignore */ }
      beatLineRef.current = null
    }
    if (priceToBeat != null && Number.isFinite(priceToBeat) && priceToBeat > 0) {
      beatLineRef.current = activeSeries.createPriceLine({
        price: priceToBeat,
        color: BEAT_AMBER,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'BEAT',
      })
    }
  }, [isFluid1sLine, priceToBeat, coin, chartStyle, chartInterval])

  // Flip area color green/red in 1m..1d line mode
  useEffect(() => {
    if (isFluid1sLine || !areaRef.current || chartStyle !== 'line') return
    areaRef.current.applyOptions({
      lineColor: isWinningUp ? UP_GREEN : DOWN_RED,
      topColor: isWinningUp ? 'rgba(34, 197, 94, 0.42)' : 'rgba(239, 68, 68, 0.40)',
      bottomColor: 'rgba(0, 0, 0, 0.0)',
    })
  }, [isFluid1sLine, isWinningUp, chartStyle])

  const delta = priceToBeat != null && currentPx != null ? currentPx - priceToBeat : null
  const deltaPct = priceToBeat && delta != null ? (delta / priceToBeat) * 100 : null
  const timeLeftMs = activeRound ? Math.max(0, activeRound.windowEndMs - nowMs) : 0
  const isUpcoming = activeRound ? nowMs < activeRound.windowStartMs : false
  const startsInMs = activeRound ? Math.max(0, activeRound.windowStartMs - nowMs) : 0
  const displayOhlc = hoveredOhlc ?? latestCandle

  return (
    <div
      style={{
        backgroundColor: CANDLE_BG,
        borderRadius: 14,
        border: '1px solid rgba(255, 255, 255, 0.09)',
        overflow: 'hidden',
        fontFamily: GEIST,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {/* Row 1: Market Round Selector (5M / 15M / 1H / 4H / 1D) + Rolling Round Pills */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 12px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600, color: '#52525B', textTransform: 'uppercase', letterSpacing: 0.4, marginRight: 4 }}>
            Market
          </span>
          {ALL_UPDOWN_TFS.map((tf) => {
            const on = tf === marketTf
            const avail = availableTfs.length === 0 || availableTfs.includes(tf)
            return (
              <button
                key={tf}
                type="button"
                disabled={!avail}
                onClick={() => onSelectMarketTf(tf)}
                style={{
                  background: on ? 'rgba(255, 255, 255, 0.14)' : 'none',
                  border: 'none',
                  borderRadius: 6,
                  padding: '3px 8px',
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

        {/* Rolling Round Window Pills */}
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
                  height: 23,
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

      {/* Row 2: Independent Chart Interval (1s / 1m / 5m / 15m / 1h / 4h / 1d) + Line / Candles Toggle */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '7px 12px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
          background: '#050507',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600, color: '#52525B', textTransform: 'uppercase', letterSpacing: 0.4, marginRight: 5 }}>
            Chart
          </span>
          {UPDOWN_CHART_INTERVALS.map((iv) => {
            const on = iv.id === chartInterval
            return (
              <button
                key={iv.id}
                type="button"
                onClick={() => setChartInterval(iv.id)}
                style={{
                  background: on ? 'rgba(255, 255, 255, 0.13)' : 'none',
                  border: 'none',
                  borderRadius: 6,
                  padding: '3px 7px',
                  fontSize: 11.5,
                  fontWeight: on ? 700 : 500,
                  color: on ? '#fff' : '#71717A',
                  fontFamily: GEIST,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                {iv.id === '1s' && (
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      background: on ? accentColor : '#52525B',
                    }}
                  />
                )}
                {iv.label}
              </button>
            )
          })}
        </div>

        {/* Line Gradient vs Nexus Candles Toggle */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
            padding: 2,
            borderRadius: 7,
            background: '#0E0E13',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          {([
            { id: 'line' as const, label: 'Line', Icon: TrendingUp },
            { id: 'candles' as const, label: 'Candles', Icon: CandlestickChart },
          ]).map(({ id, label, Icon }) => {
            const on = chartStyle === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setChartStyle(id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  height: 22,
                  padding: '0 8px',
                  borderRadius: 5,
                  border: 'none',
                  background: on ? 'rgba(255,255,255,0.13)' : 'transparent',
                  color: on ? '#fff' : '#71717A',
                  fontSize: 11,
                  fontWeight: on ? 600 : 500,
                  fontFamily: GEIST,
                  cursor: 'pointer',
                }}
              >
                <Icon size={12} />
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Live Canvas Container */}
      <div style={{ position: 'relative', width: '100%', height, backgroundColor: CANDLE_BG }}>
        {/* Top-left overlay: Target / Delta (Line mode) or OHLC + Target (Candles mode) */}
        <div
          style={{
            position: 'absolute',
            top: 7,
            left: 10,
            zIndex: 4,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            flexWrap: 'wrap',
            fontSize: 11,
            background: 'rgba(0, 0, 0, 0.62)',
            padding: '2px 7px',
            borderRadius: 5,
          }}
        >
          <span style={{ color: '#A1A1AA' }}>
            Target{' '}
            <strong style={{ color: BEAT_AMBER, fontWeight: 700 }}>
              {priceToBeat != null ? fmtUpDownSpot(priceToBeat, coin) : isUpcoming ? 'At open' : '—'}
            </strong>
          </span>

          {chartStyle === 'candles' && displayOhlc ? (
            <>
              <span style={{ color: '#71717A' }}>O <strong style={{ color: '#E4E4E7', fontWeight: 600 }}>{fmtUpDownSpot(displayOhlc.o, coin)}</strong></span>
              <span style={{ color: '#71717A' }}>H <strong style={{ color: CANDLE_UP, fontWeight: 600 }}>{fmtUpDownSpot(displayOhlc.h, coin)}</strong></span>
              <span style={{ color: '#71717A' }}>L <strong style={{ color: CANDLE_DOWN, fontWeight: 600 }}>{fmtUpDownSpot(displayOhlc.l, coin)}</strong></span>
              <span style={{ color: '#71717A' }}>C <strong style={{ color: displayOhlc.c >= displayOhlc.o ? CANDLE_UP : CANDLE_DOWN, fontWeight: 600 }}>{fmtUpDownSpot(displayOhlc.c, coin)}</strong></span>
            </>
          ) : delta != null && deltaPct != null ? (
            <span style={{ color: delta >= 0 ? UP_GREEN : DOWN_RED, fontWeight: 700 }}>
              {delta >= 0 ? '+' : ''}
              {delta.toFixed(decimals)} ({delta >= 0 ? '+' : ''}
              {deltaPct.toFixed(2)}%)
            </span>
          ) : null}

          {activeRound && (
            <span style={{ color: '#71717A' }}>
              {isUpcoming ? `Starts ${fmtCountdown(startsInMs)}` : `Ends ${fmtCountdown(timeLeftMs)}`}
            </span>
          )}
        </div>

        {isFluid1sLine ? (
          <FluidLiveLineCanvas
            coin={coin}
            liveTickRef={liveTickRef}
            priceToBeat={priceToBeat}
            height={height}
            decimals={decimals}
            onHoverPrice={setHoveredPx}
          />
        ) : (
          <>
            {loading && (
              <div style={{ position: 'absolute', inset: 0, zIndex: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                <div className="spin" style={{ width: 20, height: 20, border: '2px solid #222', borderTopColor: accentColor, borderRadius: '50%' }} />
              </div>
            )}
            <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
          </>
        )}
      </div>
    </div>
  )
}
