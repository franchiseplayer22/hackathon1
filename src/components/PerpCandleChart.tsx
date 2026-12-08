import { useEffect, useRef, useState } from 'react'
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  createChart,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import { RotateCcw, ChevronUp, ChevronDown, Plus, Minus } from 'lucide-react'
import type { PerpCoin } from '@/lib/jupPerps'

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
  { id: '1h',  label: '1h',  coinbaseGran: 3600 },
  { id: '4h',  label: '4h',  coinbaseGran: 21600 },
  { id: '1d',  label: '1d',  coinbaseGran: 86400 },
]

export interface OhlcCandle {
  t: number
  o: number
  h: number
  l: number
  c: number
}

const klineCache = new Map<string, { at: number; candles: OhlcCandle[] }>()

async function fetchCandles(coin: PerpCoin, interval: CandleInterval, limit: number, signal?: AbortSignal): Promise<OhlcCandle[]> {
  const key = `${coin}:${interval}:${limit}`
  const cached = klineCache.get(key)
  if (cached && Date.now() - cached.at < 3_500) return cached.candles

  // 0) HYPE live OHLC candles via Hyperliquid public candleSnapshot
  if (coin === 'HYPE') {
    try {
      const granSec = INTERVALS.find((x) => x.id === interval)?.coinbaseGran ?? 900
      const endTime = Date.now()
      const startTime = endTime - granSec * limit * 1000
      const res = await fetch('https://api.hyperliquid.xyz/info', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'candleSnapshot',
          req: { coin: 'HYPE', interval, startTime, endTime },
        }),
        signal,
      })
      if (res.ok) {
        const raw = await res.json() as any[]
        if (Array.isArray(raw) && raw.length >= 2) {
          const candles: OhlcCandle[] = raw
            .map((r) => ({
              t: Math.floor(Number(r.t) / 1000),
              o: Number(r.o),
              h: Number(r.h),
              l: Number(r.l),
              c: Number(r.c),
            }))
            .filter((x) => Number.isFinite(x.o) && Number.isFinite(x.c) && x.h >= x.l)
            .sort((a, b) => a.t - b.t)
          if (candles.length >= 2) {
            klineCache.set(key, { at: Date.now(), candles })
            return candles
          }
        }
      }
    } catch {
      // Fall through
    }
    return cached?.candles ?? []
  }

  // 1) Binance global market-data mirror (zero API key, works globally incl. US)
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
          .sort((a, b) => a.t - b.t)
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
        const candles: OhlcCandle[] = raw
          .slice(0, limit)
          .map((row) => ({
            t: Number(row[0]),
            l: Number(row[1]),
            h: Number(row[2]),
            o: Number(row[3]),
            c: Number(row[4]),
          }))
          .filter((x) => Number.isFinite(x.o) && Number.isFinite(x.c) && x.h >= x.l)
          .sort((a, b) => a.t - b.t)
        if (candles.length >= 2) {
          klineCache.set(key, { at: Date.now(), candles })
          return candles
        }
      }
    }
  } catch {
    // Keep previous candles on transient failure
  }

  return cached?.candles ?? []
}

function toLwCandle(c: OhlcCandle): CandlestickData<UTCTimestamp> {
  return {
    time: c.t as UTCTimestamp,
    open: c.o,
    high: c.h,
    low: c.l,
    close: c.c,
  }
}

function fmtPrice(px: number): string {
  if (!Number.isFinite(px) || px <= 0) return '—'
  if (px >= 10_000) return px.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  if (px >= 100) return px.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (px >= 1) return px.toFixed(2)
  return px.toFixed(4)
}

interface Props {
  coin: PerpCoin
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
  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const lastCandleRef = useRef<OhlcCandle | null>(null)

  const [interval, setIntervalState] = useState<CandleInterval>(defaultInterval)
  const [collapsed, setCollapsed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [hovered, setHovered] = useState<OhlcCandle | null>(null)
  const [latest, setLatest] = useState<OhlcCandle | null>(null)

  const chartHeight = heightProp ?? (compact ? 185 : 340)
  const fetchLimit = compact ? 150 : 300

  // Create interactive TradingView lightweight-charts canvas (pan, pinch/wheel zoom, price-axis shrink/stretch)
  useEffect(() => {
    const el = containerRef.current
    if (!el || collapsed) return

    const chart = createChart(el, {
      width: el.clientWidth || 360,
      height: chartHeight,
      layout: {
        background: { type: ColorType.Solid, color: CANDLE_BG },
        textColor: '#71717A',
        fontFamily: GEIST,
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.04)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.04)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(255, 255, 255, 0.25)',
          width: 1,
          labelBackgroundColor: '#1E1E24',
        },
        horzLine: {
          color: 'rgba(255, 255, 255, 0.25)',
          width: 1,
          labelBackgroundColor: '#1E1E24',
        },
      },
      rightPriceScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        scaleMargins: { top: 0.12, bottom: 0.12 },
        autoScale: true,
      },
      timeScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        barSpacing: compact ? 6 : 8,
        minBarSpacing: 2,
      },
      handleScroll: {
        mouseWheel: false,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
        mouseWheel: false,
        pinch: true,
      },
    })

    const series = chart.addSeries(CandlestickSeries, {
      upColor: CANDLE_UP,
      downColor: CANDLE_DOWN,
      borderUpColor: CANDLE_UP,
      borderDownColor: CANDLE_DOWN,
      wickUpColor: CANDLE_UP,
      wickDownColor: CANDLE_DOWN,
      priceLineVisible: true,
      lastValueVisible: true,
      priceLineColor: 'rgba(228, 228, 231, 0.35)',
    })

    chartRef.current = chart
    seriesRef.current = series

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHovered(null)
        return
      }
      const d = param.seriesData.get(series) as CandlestickData<UTCTimestamp> | undefined
      if (d && typeof d.open === 'number') {
        setHovered({ t: Number(param.time), o: d.open, h: d.high, l: d.low, c: d.close })
      } else {
        setHovered(null)
      }
    })

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0) {
        chart.applyOptions({ width: el.clientWidth, height: chartHeight })
      }
    })
    ro.observe(el)

    // Let normal vertical scroll pass through to scroll the page; pinch (ctrlKey) or Cmd+wheel zooms candles.
    const onWheelZoom = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const ts = chart.timeScale()
      const range = ts.getVisibleLogicalRange()
      if (!range) return
      const span = range.to - range.from
      const factor = e.deltaY > 0 ? 1.18 : 0.85
      const nextSpan = Math.max(12, Math.min(320, span * factor))
      const anchor = range.to
      ts.setVisibleLogicalRange({ from: anchor - nextSpan, to: anchor })
    }
    el.addEventListener('wheel', onWheelZoom, { passive: false })

    return () => {
      el.removeEventListener('wheel', onWheelZoom)
      ro.disconnect()
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [chartHeight, compact, collapsed])

  // Load full historical candles on coin/interval change, then live-update last candle every 4s without resetting zoom/pan
  useEffect(() => {
    if (collapsed) return
    const ctrl = new AbortController()
    let initialized = false
    setLoading(true)

    const sync = async () => {
      const data = await fetchCandles(coin, interval, fetchLimit, ctrl.signal)
      if (ctrl.signal.aborted || data.length === 0) return

      const series = seriesRef.current
      const chart = chartRef.current
      if (!series || !chart) return

      const last = data[data.length - 1]
      lastCandleRef.current = last
      setLatest(last)

      if (!initialized) {
        series.setData(data.map(toLwCandle))
        // Show crisp recent window (~65 candles) while keeping all 300 candles pannable to the left
        const visibleBars = compact ? 42 : 68
        if (data.length > visibleBars) {
          chart.timeScale().setVisibleLogicalRange({
            from: data.length - visibleBars,
            to: data.length + 4,
          })
        } else {
          chart.timeScale().fitContent()
        }
        initialized = true
        setLoading(false)
      } else {
        // Live incremental update preserves user's pan & zoom!
        series.update(toLwCandle(last))
      }
    }

    sync().finally(() => {
      if (!ctrl.signal.aborted) setLoading(false)
    })
    const id = window.setInterval(sync, 4_000)
    return () => { ctrl.abort(); window.clearInterval(id) }
  }, [coin, interval, fetchLimit, compact, collapsed])

  // Blend real-time Jupiter mark price tick into the live candle
  useEffect(() => {
    if (!livePrice || !Number.isFinite(livePrice) || livePrice <= 0) return
    const series = seriesRef.current
    const last = lastCandleRef.current
    if (!series || !last) return
    const next: OhlcCandle = {
      ...last,
      c: livePrice,
      h: Math.max(last.h, livePrice),
      l: Math.min(last.l, livePrice),
    }
    lastCandleRef.current = next
    setLatest(next)
    try {
      series.update(toLwCandle(next))
    } catch {
      // Ignore if series is mid-reset
    }
  }, [livePrice])

  function handleResetView() {
    const chart = chartRef.current
    if (!chart) return
    chart.priceScale('right').applyOptions({ autoScale: true })
    chart.timeScale().resetTimeScale()
  }

  function handleZoom(factor: number) {
    const chart = chartRef.current
    if (!chart) return
    const ts = chart.timeScale()
    const range = ts.getVisibleLogicalRange()
    if (!range) return
    const span = range.to - range.from
    const nextSpan = Math.max(12, Math.min(320, span * factor))
    ts.setVisibleLogicalRange({ from: range.to - nextSpan, to: range.to })
  }

  const display = hovered ?? latest
  const candleChgPct = display && display.o > 0 ? ((display.c - display.o) / display.o) * 100 : null

  return (
    <div
      style={{
        backgroundColor: CANDLE_BG,
        borderRadius: compact ? 12 : 14,
        border: '1px solid rgba(255, 255, 255, 0.09)',
        overflow: 'hidden',
      }}
    >
      {/* Top Toolbar: Candle Tick Intervals + Reset + Collapse */}
      <div
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6,
          padding: compact ? '7px 10px' : '9px 12px',
          borderBottom: collapsed ? 'none' : '1px solid rgba(255, 255, 255, 0.06)',
        }}
      >
        {/* Real Candle Tick Selectors */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {INTERVALS.map((iv) => {
            const on = iv.id === interval
            return (
              <button
                key={iv.id}
                type="button"
                onClick={() => {
                  if (collapsed) setCollapsed(false)
                  setIntervalState(iv.id)
                }}
                style={{
                  background: on ? 'rgba(255, 255, 255, 0.13)' : 'none',
                  border: 'none',
                  borderRadius: 6,
                  padding: compact ? '3px 7px' : '4px 8px',
                  fontSize: 11.5,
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

        {/* Right Controls: Zoom - / + + Auto/Reset Scale + Collapse/Expand */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          {!collapsed && (
            <>
              <button
                type="button"
                onClick={() => handleZoom(1.28)}
                aria-label="Zoom out"
                style={{
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  width: 24, height: 24, borderRadius: 6,
                  background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)',
                  color: '#A1A1AA', cursor: 'pointer',
                }}
              >
                <Minus size={12} />
              </button>
              <button
                type="button"
                onClick={() => handleZoom(0.76)}
                aria-label="Zoom in"
                style={{
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  width: 24, height: 24, borderRadius: 6,
                  background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)',
                  color: '#A1A1AA', cursor: 'pointer',
                }}
              >
                <Plus size={12} />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                aria-label="Reset zoom & price scale"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                  height: 24, padding: '0 8px', borderRadius: 6,
                  background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)',
                  color: '#A1A1AA', fontSize: 11, fontWeight: 600, fontFamily: GEIST, cursor: 'pointer',
                }}
              >
                <RotateCcw size={10.5} /> Auto
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand chart' : 'Collapse chart'}
            style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: 24, height: 24, borderRadius: 6,
              background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)',
              color: '#A1A1AA', cursor: 'pointer',
            }}
          >
            {collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </button>
        </div>
      </div>

      {/* Live OHLC Readout + Interactive Lightweight-Charts Canvas */}
      {!collapsed && (
        <div style={{ position: 'relative', width: '100%', height: chartHeight, backgroundColor: CANDLE_BG }}>
          {display && (
            <div
              style={{
                position: 'absolute', top: 6, left: 10, zIndex: 4, pointerEvents: 'none',
                display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                fontSize: 11, fontFamily: GEIST,
                background: 'rgba(0, 0, 0, 0.55)', padding: '2px 6px', borderRadius: 5,
              }}
            >
              <span style={{ color: '#71717A' }}>O <strong style={{ color: '#E4E4E7', fontWeight: 600 }}>{fmtPrice(display.o)}</strong></span>
              <span style={{ color: '#71717A' }}>H <strong style={{ color: CANDLE_UP, fontWeight: 600 }}>{fmtPrice(display.h)}</strong></span>
              <span style={{ color: '#71717A' }}>L <strong style={{ color: CANDLE_DOWN, fontWeight: 600 }}>{fmtPrice(display.l)}</strong></span>
              <span style={{ color: '#71717A' }}>C <strong style={{ color: display.c >= display.o ? CANDLE_UP : CANDLE_DOWN, fontWeight: 600 }}>{fmtPrice(display.c)}</strong></span>
              {candleChgPct != null && (
                <span style={{ fontWeight: 600, color: candleChgPct >= 0 ? CANDLE_UP : CANDLE_DOWN }}>
                  {candleChgPct >= 0 ? '+' : ''}{candleChgPct.toFixed(2)}%
                </span>
              )}
            </div>
          )}

          {loading && !latest && (
            <div style={{ position: 'absolute', inset: 0, zIndex: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
              <div className="spin" style={{ width: 20, height: 20, border: '2px solid #222', borderTopColor: CANDLE_UP, borderRadius: '50%' }} />
            </div>
          )}

          <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        </div>
      )}
    </div>
  )
}
