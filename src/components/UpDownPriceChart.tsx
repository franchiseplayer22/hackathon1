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

export type UpDownChartStyle = 'line' | 'candles'

interface UpDownPriceChartProps {
  coin: UpDownCoin
  /** Ref mutated on every sub-second WS tick for zero-lag 60fps chart animation. */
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

function intervalSec(iv: UpDownChartInterval): number {
  return UPDOWN_CHART_INTERVALS.find((x) => x.id === iv)?.sec ?? 1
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

  // Live animation state refs (mutated inside rAF, zero React re-renders)
  const lastBarRef = useRef<UpDownCandle | null>(null)
  const displayedPxRef = useRef<number | null>(null)
  const seededRef = useRef(false)
  const priceToBeatRef = useRef<number | null>(priceToBeat)
  useEffect(() => { priceToBeatRef.current = priceToBeat }, [priceToBeat])

  const decimals = UPDOWN_COIN_META[coin]?.decimals ?? 2
  const minMove = Math.pow(10, -decimals)

  const currentPx = hoveredPx ?? livePrice ?? latestCandle?.c ?? null
  const isWinningUp = priceToBeat != null && currentPx != null ? currentPx >= priceToBeat : true
  const accentColor = isWinningUp ? UP_GREEN : DOWN_RED

  // 1. Create chart + active series (recreates cleanly only on coin / chartStyle / chartInterval / height change)
  useEffect(() => {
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
        scaleMargins: { top: 0.14, bottom: 0.12 },
        autoScale: true,
      },
      timeScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        timeVisible: true,
        secondsVisible: is1s,
        rightOffset: is1s ? 14 : 6,
        barSpacing: is1s ? 3.5 : 7,
        shiftVisibleRangeOnNewBar: true,
      },
      // Up/Down keeps vertical scroll unblocked and pan/zoom strictly perp-exclusive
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
      const initUp = true
      const c = initUp ? UP_GREEN : DOWN_RED
      const area = chart.addSeries(AreaSeries, {
        lineColor: c,
        topColor: initUp ? 'rgba(34, 197, 94, 0.26)' : 'rgba(239, 68, 68, 0.26)',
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

    // 2. Seed historical bars for chosen chart interval (Binance 1s..1d / HL fallback)
    const ctrl = new AbortController()
    fetchUpDownCandles(coin, chartInterval, ctrl.signal)
      .then((bars) => {
        if (ctrl.signal.aborted || bars.length === 0) return
        // Deduplicate & ensure strictly increasing timestamps for lightweight-charts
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
          areaRef.current.setData(
            dedup.map((b) => ({ time: b.t as UTCTimestamp, value: b.c })),
          )
        } else if (candleRef.current) {
          candleRef.current.setData(
            dedup.map((b) => ({
              time: b.t as UTCTimestamp,
              open: b.o,
              high: b.h,
              low: b.l,
              close: b.c,
            })),
          )
        }

        // Show crisp recent window: ~120s for 1s Polymarket/Kalshi feel, ~68 bars for 1m+ candles
        const visibleBars = is1s ? 110 : 68
        if (dedup.length > visibleBars) {
          chart.timeScale().setVisibleLogicalRange({
            from: dedup.length - visibleBars,
            to: dedup.length + (is1s ? 14 : 6),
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

    // 3. Silky 60fps rAF loop: smoothly eases the leading tip toward every sub-second WS tick
    const ivSec = intervalSec(chartInterval)
    let rafId = 0
    let lastPushMs = 0

    const animate = (frameMs: number) => {
      rafId = window.requestAnimationFrame(animate)
      if (!seededRef.current) return

      const tick = liveTickRef.current
      const last = lastBarRef.current
      if (!tick || !Number.isFinite(tick.price) || tick.price <= 0) return

      const targetPx = tick.price
      const prevDisp = displayedPxRef.current ?? targetPx
      // Smooth exponential glide (~60fps) so 1s line flows like Polymarket/Kalshi instead of jumping
      const diff = targetPx - prevDisp
      const nextDisp =
        chartStyle === 'line'
          ? (Math.abs(diff) < minMove * 0.15 ? targetPx : prevDisp + diff * 0.18)
          : targetPx

      const nowSec = Math.floor(Date.now() / 1000)
      const bucketSec = Math.floor(nowSec / ivSec) * ivSec
      const barTime = last ? Math.max(last.t, bucketSec) : bucketSec

      const timeAdvanced = !last || barTime > last.t
      const priceMoved = Math.abs(nextDisp - prevDisp) >= minMove * 0.05

      // Push at up to 30fps while gliding, or immediately on each new 1s/interval bucket
      if (!timeAdvanced && !priceMoved) return
      if (!timeAdvanced && frameMs - lastPushMs < 33) return
      lastPushMs = frameMs
      displayedPxRef.current = nextDisp

      if (areaRef.current) {
        const nextBar: UpDownCandle = timeAdvanced
          ? { t: barTime, o: nextDisp, h: nextDisp, l: nextDisp, c: nextDisp }
          : { ...last!, h: Math.max(last!.h, nextDisp), l: Math.min(last!.l, nextDisp), c: nextDisp }
        lastBarRef.current = nextBar
        try {
          areaRef.current.update({ time: barTime as UTCTimestamp, value: nextDisp })
        } catch {
          // ignore mid-reset
        }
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
        } catch {
          // ignore mid-reset
        }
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
  }, [coin, chartStyle, chartInterval, height, decimals, minMove, liveTickRef])

  // 4. Sync dashed amber "Price to Beat" horizontal reference line without recreating the chart
  useEffect(() => {
    const activeSeries = areaRef.current ?? candleRef.current
    if (!activeSeries) return
    if (beatLineRef.current) {
      try { activeSeries.removePriceLine(beatLineRef.current) } catch { /* ignore */ }
      beatLineRef.current = null
    }
    if (priceToBeat != null && Number.isFinite(priceToBeat) && priceToBeat > 0) {
      beatLineRef.current = activeSeries.createPriceLine({
        price: priceToBeat,
        color: '#F59E0B',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'BEAT',
      })
    }
  }, [priceToBeat, coin, chartStyle, chartInterval])

  // 5. Dynamically flip gradient line green/red when spot crosses Price to Beat
  useEffect(() => {
    if (!areaRef.current || chartStyle !== 'line') return
    areaRef.current.applyOptions({
      lineColor: isWinningUp ? UP_GREEN : DOWN_RED,
      topColor: isWinningUp ? 'rgba(34, 197, 94, 0.28)' : 'rgba(239, 68, 68, 0.28)',
      bottomColor: 'rgba(0, 0, 0, 0.0)',
    })
  }, [isWinningUp, chartStyle])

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
            <strong style={{ color: '#F59E0B', fontWeight: 700 }}>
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

        {loading && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
            <div className="spin" style={{ width: 20, height: 20, border: '2px solid #222', borderTopColor: accentColor, borderRadius: '50%' }} />
          </div>
        )}

        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      </div>
    </div>
  )
}
