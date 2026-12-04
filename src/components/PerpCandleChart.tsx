import { useEffect, useMemo, useRef, useState } from 'react'
import type { JupCoin } from '@/lib/jupPerps'

// Exact Nexus candlestick palette: pure black canvas, white UP candles, electric blue DOWN candles
export const CANDLE_BG = '#000000'
export const CANDLE_UP = '#e4e4e7'
export const CANDLE_DOWN = '#3b82f6'

const GEIST = "'Geist', system-ui, sans-serif"

export type CandleInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d'

const INTERVALS: Array<{ id: CandleInterval; label: string; coinbaseGran: number }> = [
  { id: '1m',  label: '1m',  coinbaseGran: 60 },
  { id: '5m',  label: '5m',  coinbaseGran: 300 },
  { id: '15m', label: '15m', coinbaseGran: 900 },
  { id: '1h',  label: '1H',  coinbaseGran: 3600 },
  { id: '4h',  label: '4H',  coinbaseGran: 21600 },
  { id: '1d',  label: '1D',  coinbaseGran: 86400 },
]

export interface OhlcCandle {
  /** Unix timestamp in seconds. */
  t: number
  o: number
  h: number
  l: number
  c: number
}

const klineCache = new Map<string, { at: number; candles: OhlcCandle[] }>()

async function fetchCandles(coin: JupCoin, interval: CandleInterval, limit: number, signal?: AbortSignal): Promise<OhlcCandle[]> {
  const key = `${coin}:${interval}:${limit}`
  const cached = klineCache.get(key)
  if (cached && Date.now() - cached.at < 4_500) return cached.candles

  // 1) Binance global market-data mirror (works worldwide including US IPs, zero key needed)
  try {
    const url = `https://data-api.binance.vision/api/v3/klines?symbol=${coin}USDT&interval=${interval}&limit=${limit}`
    const res = await fetch(url, { signal })
    if (res.ok) {
      const raw = await res.json() as any[]
      if (Array.isArray(raw) && raw.length >= 2) {
        const candles: OhlcCandle[] = raw
          .map((row) => ({
            t: Math.floor(Number(row[0]) / 1000),
            o: Number(row[1]),
            h: Number(row[2]),
            l: Number(row[3]),
            c: Number(row[4]),
          }))
          .filter((x) => Number.isFinite(x.o) && Number.isFinite(x.c) && x.h >= x.l)
        if (candles.length >= 2) {
          klineCache.set(key, { at: Date.now(), candles })
          return candles
        }
      }
    }
  } catch {
    // Fall through to Coinbase Exchange fallback
  }

  // 2) Coinbase Exchange public candles fallback
  try {
    const gran = INTERVALS.find((x) => x.id === interval)?.coinbaseGran ?? 900
    const res = await fetch(`https://api.exchange.coinbase.com/products/${coin}-USD/candles?granularity=${gran}`, { signal })
    if (res.ok) {
      const raw = await res.json() as any[]
      if (Array.isArray(raw) && raw.length >= 2) {
        // Coinbase returns newest-first: [time, low, high, open, close, volume]
        const candles: OhlcCandle[] = raw
          .slice(0, limit)
          .reverse()
          .map((row) => ({
            t: Number(row[0]),
            l: Number(row[1]),
            h: Number(row[2]),
            o: Number(row[3]),
            c: Number(row[4]),
          }))
          .filter((x) => Number.isFinite(x.o) && Number.isFinite(x.c) && x.h >= x.l)
        if (candles.length >= 2) {
          klineCache.set(key, { at: Date.now(), candles })
          return candles
        }
      }
    }
  } catch {
    // Keep previous candles on error
  }

  return cached?.candles ?? []
}

function fmtPrice(px: number): string {
  if (!Number.isFinite(px) || px <= 0) return '—'
  if (px >= 10_000) return px.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  if (px >= 100) return px.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return px.toFixed(2)
}

function fmtCandleTime(tsSec: number, interval: CandleInterval): string {
  const d = new Date(tsSec * 1000)
  if (interval === '1d') {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

interface Props {
  coin: JupCoin
  livePrice?: number | null
  compact?: boolean
  defaultInterval?: CandleInterval
  height?: number
}

export default function PerpCandleChart({
  coin,
  livePrice,
  compact = false,
  defaultInterval = '15m',
  height: heightProp,
}: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(360)
  const [interval, setIntervalState] = useState<CandleInterval>(defaultInterval)
  const [candles, setCandles] = useState<OhlcCandle[]>([])
  const [loading, setLoading] = useState(true)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const height = heightProp ?? (compact ? 168 : 264)
  const limit = compact ? 48 : 72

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

  useEffect(() => {
    const ctrl = new AbortController()
    let first = true
    const run = () => {
      if (first) setLoading(true)
      fetchCandles(coin, interval, limit, ctrl.signal)
        .then((data) => {
          if (!ctrl.signal.aborted && data.length > 0) setCandles(data)
        })
        .finally(() => {
          if (!ctrl.signal.aborted && first) {
            setLoading(false)
            first = false
          }
        })
    }
    run()
    const id = window.setInterval(run, 5_000)
    return () => { ctrl.abort(); window.clearInterval(id) }
  }, [coin, interval, limit])

  // Blend latest Jupiter mark price into the active last candle so chart & mark stay in lockstep
  const displayCandles = useMemo(() => {
    if (candles.length === 0) return []
    if (!livePrice || !Number.isFinite(livePrice) || livePrice <= 0) return candles
    const copy = [...candles]
    const last = copy[copy.length - 1]
    copy[copy.length - 1] = {
      ...last,
      c: livePrice,
      h: Math.max(last.h, livePrice),
      l: Math.min(last.l, livePrice),
    }
    return copy
  }, [candles, livePrice])

  const padTop = 12
  const padBottom = 14
  const padLeft = 4
  const priceGutter = compact ? 54 : 62
  const plotW = Math.max(120, width - padLeft - priceGutter)
  const plotH = height - padTop - padBottom

  const geom = useMemo(() => {
    if (displayCandles.length === 0) return null
    let minP = Infinity
    let maxP = -Infinity
    for (const c of displayCandles) {
      if (c.l < minP) minP = c.l
      if (c.h > maxP) maxP = c.h
    }
    const rawSpan = Math.max(maxP - minP, maxP * 0.002)
    const yMin = minP - rawSpan * 0.08
    const yMax = maxP + rawSpan * 0.08
    const ySpan = Math.max(1e-6, yMax - yMin)

    const yOf = (p: number) => padTop + (1 - (p - yMin) / ySpan) * plotH
    const stepX = plotW / displayCandles.length
    const bodyW = Math.max(2, Math.min(9, stepX * 0.66))

    const ticks = [0.15, 0.5, 0.85].map((f) => ({
      y: padTop + f * plotH,
      price: yMax - f * ySpan,
    }))

    return { yMin, yMax, yOf, stepX, bodyW, ticks }
  }, [displayCandles, plotW, plotH])

  const activeCandle = hoverIdx != null && displayCandles[hoverIdx]
    ? displayCandles[hoverIdx]
    : displayCandles[displayCandles.length - 1] ?? null

  const firstCandle = displayCandles[0] ?? null
  const lastCandle = displayCandles[displayCandles.length - 1] ?? null
  const changePct = firstCandle && lastCandle && firstCandle.o > 0
    ? ((lastCandle.c - firstCandle.o) / firstCandle.o) * 100
    : null

  function handlePointer(clientX: number) {
    const el = wrapRef.current
    if (!el || displayCandles.length === 0) return
    const rect = el.getBoundingClientRect()
    const relX = clientX - rect.left - padLeft
    const idx = Math.floor((relX / plotW) * displayCandles.length)
    setHoverIdx(Math.max(0, Math.min(displayCandles.length - 1, idx)))
  }

  return (
    <div
      style={{
        backgroundColor: CANDLE_BG,
        borderRadius: compact ? 12 : 14,
        border: '1px solid rgba(255, 255, 255, 0.09)',
        overflow: 'hidden',
      }}
    >
      {/* Top OHLC / Interval bar */}
      <div
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          padding: compact ? '7px 10px 4px' : '10px 12px 6px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, fontFamily: GEIST, minWidth: 0 }}>
          {hoverIdx != null && activeCandle ? (
            <>
              <span style={{ color: '#71717A' }}>{fmtCandleTime(activeCandle.t, interval)}</span>
              <span style={{ color: '#A1A1AA' }}>O <strong style={{ color: '#fff', fontWeight: 600 }}>{fmtPrice(activeCandle.o)}</strong></span>
              <span style={{ color: '#A1A1AA' }}>H <strong style={{ color: CANDLE_UP, fontWeight: 600 }}>{fmtPrice(activeCandle.h)}</strong></span>
              <span style={{ color: '#A1A1AA' }}>L <strong style={{ color: CANDLE_DOWN, fontWeight: 600 }}>{fmtPrice(activeCandle.l)}</strong></span>
              <span style={{ color: '#A1A1AA' }}>C <strong style={{ color: activeCandle.c >= activeCandle.o ? CANDLE_UP : CANDLE_DOWN, fontWeight: 600 }}>{fmtPrice(activeCandle.c)}</strong></span>
            </>
          ) : (
            <>
              <span style={{ fontSize: compact ? 13 : 14, fontWeight: 700, color: '#fff' }}>
                {lastCandle ? `$${fmtPrice(lastCandle.c)}` : '—'}
              </span>
              {changePct != null && (
                <span style={{ fontSize: 11.5, fontWeight: 600, color: changePct >= 0 ? CANDLE_UP : CANDLE_DOWN }}>
                  {changePct >= 0 ? '+' : ''}{changePct.toFixed(2)}%
                </span>
              )}
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 4, fontSize: 10.5, color: '#71717A' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 1.5, background: CANDLE_UP }} />Up
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 1.5, background: CANDLE_DOWN }} />Down
                </span>
              </span>
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {INTERVALS.map((iv) => {
            const on = iv.id === interval
            return (
              <button
                key={iv.id}
                type="button"
                onClick={() => setIntervalState(iv.id)}
                style={{
                  background: on ? 'rgba(255,255,255,0.12)' : 'none',
                  border: 'none',
                  borderRadius: 5,
                  padding: compact ? '2px 6px' : '3px 7px',
                  fontSize: 11,
                  fontWeight: on ? 700 : 500,
                  color: on ? '#fff' : '#71717A',
                  fontFamily: GEIST,
                  cursor: 'pointer',
                }}
              >
                {iv.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Pure black candlestick plot */}
      <div
        ref={wrapRef}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId)
          handlePointer(e.clientX)
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || hoverIdx != null) {
            handlePointer(e.clientX)
          }
        }}
        onPointerUp={() => setHoverIdx(null)}
        onPointerCancel={() => setHoverIdx(null)}
        onPointerLeave={() => setHoverIdx(null)}
        style={{
          position: 'relative',
          width: '100%',
          height,
          backgroundColor: CANDLE_BG,
          touchAction: 'pan-y',
          userSelect: 'none',
          cursor: 'crosshair',
        }}
      >
        {loading && displayCandles.length === 0 ? (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="spin" style={{ width: 20, height: 20, border: '2px solid #222', borderTopColor: CANDLE_UP, borderRadius: '50%' }} />
          </div>
        ) : geom && (
          <svg width={width} height={height} style={{ display: 'block' }}>
            {/* Subtle horizontal grid + right price labels */}
            {geom.ticks.map((tk, i) => (
              <g key={i}>
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={tk.y}
                  y2={tk.y}
                  stroke="rgba(255,255,255,0.05)"
                  strokeDasharray="2 4"
                />
                <text
                  x={padLeft + plotW + 6}
                  y={tk.y + 3.5}
                  fill="#63636B"
                  fontSize={10.5}
                  fontFamily={GEIST}
                >
                  {fmtPrice(tk.price)}
                </text>
              </g>
            ))}

            {/* Candles: Nexus exact white UP (#e4e4e7) & blue DOWN (#3b82f6) */}
            {displayCandles.map((c, idx) => {
              const isUp = c.c >= c.o
              const col = isUp ? CANDLE_UP : CANDLE_DOWN
              const cx = padLeft + (idx + 0.5) * geom.stepX
              const yHigh = geom.yOf(c.h)
              const yLow = geom.yOf(c.l)
              const yOpen = geom.yOf(c.o)
              const yClose = geom.yOf(c.c)
              const bodyTop = Math.min(yOpen, yClose)
              const bodyH = Math.max(1.5, Math.abs(yClose - yOpen))
              const dimmed = hoverIdx != null && hoverIdx !== idx
              return (
                <g key={c.t} opacity={dimmed ? 0.55 : 1}>
                  <line
                    x1={cx}
                    x2={cx}
                    y1={yHigh}
                    y2={yLow}
                    stroke={col}
                    strokeWidth={1.15}
                  />
                  <rect
                    x={cx - geom.bodyW / 2}
                    y={bodyTop}
                    width={geom.bodyW}
                    height={bodyH}
                    rx={0.8}
                    fill={col}
                    stroke={col}
                    strokeWidth={0.5}
                  />
                </g>
              )
            })}

            {/* Live last-price line + tag */}
            {lastCandle && (() => {
              const ly = geom.yOf(lastCandle.c)
              const isUp = lastCandle.c >= lastCandle.o
              const col = isUp ? CANDLE_UP : CANDLE_DOWN
              return (
                <g>
                  <line
                    x1={padLeft}
                    x2={padLeft + plotW}
                    y1={ly}
                    y2={ly}
                    stroke={col}
                    strokeOpacity={0.35}
                    strokeDasharray="3 3"
                  />
                  <rect
                    x={padLeft + plotW + 2}
                    y={ly - 9}
                    width={priceGutter - 4}
                    height={18}
                    rx={4}
                    fill={col}
                  />
                  <text
                    x={padLeft + plotW + priceGutter / 2}
                    y={ly + 3.5}
                    textAnchor="middle"
                    fill={isUp ? '#000000' : '#FFFFFF'}
                    fontSize={10.5}
                    fontWeight={700}
                    fontFamily={GEIST}
                  >
                    {fmtPrice(lastCandle.c)}
                  </text>
                </g>
              )
            })()}

            {/* Active hover crosshair */}
            {hoverIdx != null && activeCandle && (() => {
              const hx = padLeft + (hoverIdx + 0.5) * geom.stepX
              const hy = geom.yOf(activeCandle.c)
              return (
                <g>
                  <line x1={hx} x2={hx} y1={padTop} y2={height - padBottom} stroke="rgba(255,255,255,0.22)" strokeWidth={1} />
                  <line x1={padLeft} x2={padLeft + plotW} y1={hy} y2={hy} stroke="rgba(255,255,255,0.18)" strokeDasharray="2 3" strokeWidth={1} />
                </g>
              )
            })()}
          </svg>
        )}
      </div>
    </div>
  )
}
