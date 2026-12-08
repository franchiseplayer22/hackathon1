import { useEffect, useMemo, useRef, useState } from 'react'
import { type PerpCoin } from '@/lib/jupPerps'

const HL_INFO_URL = 'https://api.hyperliquid.xyz/info'
const HL_WS_URL = 'wss://api.hyperliquid.xyz/ws'
const GEIST = "'Geist', system-ui, sans-serif"

const ASK_COLOR = '#EF4444'
const ASK_BAR = 'rgba(239, 68, 68, 0.16)'
const BID_COLOR = '#22C55E'
const BID_BAR = 'rgba(34, 197, 94, 0.15)'

interface RawLevel {
  px: string
  sz: string
  n: number
}

interface BookLevel {
  px: number
  sz: number
  usd: number
  totalUsd: number
  totalSz: number
}

interface TradePrint {
  id: string
  px: number
  sz: number
  usd: number
  side: 'B' | 'A'
  time: number
}

interface PerpOrderBookProps {
  coin: PerpCoin
  /** Number of levels per side (default 14 for desktop rail, 10 for mobile). */
  levels?: number
  /** Compact embedded mode (e.g. inside mobile tab) vs sticky full-height desktop rail card. */
  embedded?: boolean
  onSelectPrice?: (px: number, side: 'long' | 'short') => void
}

function fmtBookPrice(px: number): string {
  if (!Number.isFinite(px) || px <= 0) return '—'
  if (px >= 10000) return px.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  if (px >= 1000) return px.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  if (px >= 100) return px.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (px >= 1) return px.toFixed(3)
  return px.toFixed(5)
}

function fmtUsdCol(v: number): string {
  if (!Number.isFinite(v)) return '0'
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`
  if (v >= 1000) return Math.round(v).toLocaleString('en-US')
  if (v >= 10) return Math.round(v).toLocaleString('en-US')
  return v.toFixed(1)
}

function fmtCoinCol(sz: number): string {
  if (!Number.isFinite(sz)) return '0'
  if (sz >= 1000) return sz.toLocaleString('en-US', { maximumFractionDigits: 1 })
  if (sz >= 1) return sz.toFixed(2)
  return sz.toFixed(4)
}

function fmtTime(ms: number): string {
  const d = new Date(ms)
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  const s = String(d.getSeconds()).padStart(2, '0')
  return `${h}:${m}:${s}`
}

function processSide(raw: RawLevel[], limit: number): BookLevel[] {
  const sliced = raw.slice(0, limit)
  let runUsd = 0
  let runSz = 0
  return sliced.map((lvl) => {
    const px = parseFloat(lvl.px) || 0
    const sz = parseFloat(lvl.sz) || 0
    const usd = px * sz
    runUsd += usd
    runSz += sz
    return { px, sz, usd, totalUsd: runUsd, totalSz: runSz }
  })
}

export default function PerpOrderBook({
  coin,
  levels = 14,
  embedded = false,
  onSelectPrice,
}: PerpOrderBookProps) {
  const [tab, setTab] = useState<'book' | 'trades'>('book')
  const [unit, setUnit] = useState<'USD' | 'COIN'>('USD')
  const [sigFigs, setSigFigs] = useState<5 | 4 | 3>(5)
  const [rawBids, setRawBids] = useState<RawLevel[]>([])
  const [rawAsks, setRawAsks] = useState<RawLevel[]>([])
  const [trades, setTrades] = useState<TradePrint[]>([])
  const [live, setLive] = useState(false)
  const wsConnectedRef = useRef(false)

  useEffect(() => {
    setRawBids([])
    setRawAsks([])
    setTrades([])
    setLive(false)
    wsConnectedRef.current = false

    let dead = false
    const ctrl = new AbortController()

    const fetchSnapshot = async () => {
      try {
        const [bookRes, tradesRes] = await Promise.all([
          fetch(HL_INFO_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'l2Book', coin, nSigFigs: sigFigs }),
            signal: ctrl.signal,
          }),
          fetch(HL_INFO_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'recentTrades', coin }),
            signal: ctrl.signal,
          }),
        ])
        if (dead) return
        if (bookRes.ok) {
          const json = (await bookRes.json()) as { levels?: [RawLevel[], RawLevel[]] }
          if (json?.levels?.[0] && json?.levels?.[1]) {
            setRawBids(json.levels[0])
            setRawAsks(json.levels[1])
          }
        }
        if (tradesRes.ok) {
          const list = (await tradesRes.json()) as Array<{
            px: string; sz: string; side: 'B' | 'A'; time: number; tid?: number; hash?: string
          }>
          if (Array.isArray(list)) {
            const parsed: TradePrint[] = list.slice(0, 32).map((t, idx) => {
              const px = parseFloat(t.px) || 0
              const sz = parseFloat(t.sz) || 0
              return {
                id: `${t.tid ?? t.hash ?? t.time}-${idx}`,
                px,
                sz,
                usd: px * sz,
                side: t.side === 'B' ? 'B' : 'A',
                time: t.time || Date.now(),
              }
            })
            setTrades(parsed)
          }
        }
      } catch {
        // Non-fatal
      }
    }

    fetchSnapshot()

    // Live Hyperliquid WebSocket for sub-second l2Book & trades streaming
    let ws: WebSocket | null = null
    let pingId: number | null = null
    let pollId: number | null = null

    try {
      ws = new WebSocket(HL_WS_URL)
      ws.onopen = () => {
        if (dead || !ws) return
        wsConnectedRef.current = true
        setLive(true)
        ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'l2Book', coin, nSigFigs: sigFigs } }))
        ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin } }))
        pingId = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ method: 'ping' }))
          }
        }, 25_000)
      }
      ws.onmessage = (ev) => {
        if (dead) return
        try {
          const msg = JSON.parse(String(ev.data)) as {
            channel?: string
            data?: unknown
          }
          if (msg.channel === 'l2Book') {
            const d = msg.data as { coin?: string; levels?: [RawLevel[], RawLevel[]] }
            if (d?.coin?.toUpperCase() === coin && d?.levels?.[0] && d?.levels?.[1]) {
              setRawBids(d.levels[0])
              setRawAsks(d.levels[1])
            }
          } else if (msg.channel === 'trades') {
            const arr = msg.data as Array<{ coin?: string; px: string; sz: string; side: 'B' | 'A'; time: number; tid?: number; hash?: string }>
            if (Array.isArray(arr) && arr.length > 0) {
              const next: TradePrint[] = arr
                .filter((t) => !t.coin || t.coin.toUpperCase() === coin)
                .map((t, i) => {
                  const px = parseFloat(t.px) || 0
                  const sz = parseFloat(t.sz) || 0
                  return {
                    id: `${t.tid ?? t.hash ?? t.time}-${i}-${Math.random().toString(36).slice(2, 6)}`,
                    px,
                    sz,
                    usd: px * sz,
                    side: (t.side === 'B' ? 'B' : 'A') as 'B' | 'A',
                    time: t.time || Date.now(),
                  }
                })
                .reverse()
              if (next.length > 0) {
                setTrades((prev) => [...next, ...prev].slice(0, 36))
              }
            }
          }
        } catch {
          // Ignore malformed WS frame
        }
      }
      ws.onclose = () => {
        wsConnectedRef.current = false
        if (!dead) setLive(false)
      }
      ws.onerror = () => {
        wsConnectedRef.current = false
      }
    } catch {
      // Fallback to REST poll below
    }

    // Fallback REST refresh only when WS isn't connected
    pollId = window.setInterval(() => {
      if (!wsConnectedRef.current && !dead) fetchSnapshot()
    }, 2_500)

    return () => {
      dead = true
      ctrl.abort()
      if (pingId != null) window.clearInterval(pingId)
      if (pollId != null) window.clearInterval(pollId)
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        try { ws.close() } catch { /* ignore */ }
      }
    }
  }, [coin, sigFigs])

  const { asksDesc, bids, maxTotal, spreadPx, spreadPct } = useMemo(() => {
    const bidsArr = processSide(rawBids, levels)
    const asksAsc = processSide(rawAsks, levels)
    const maxB = bidsArr.length ? bidsArr[bidsArr.length - 1].totalUsd : 0
    const maxA = asksAsc.length ? asksAsc[asksAsc.length - 1].totalUsd : 0
    const bestBid = bidsArr[0]?.px ?? 0
    const bestAsk = asksAsc[0]?.px ?? 0
    const mid = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : 0
    const sp = bestBid > 0 && bestAsk > 0 ? Math.max(0, bestAsk - bestBid) : 0
    const spPct = mid > 0 ? (sp / mid) * 100 : 0
    return {
      asksDesc: [...asksAsc].reverse(),
      bids: bidsArr,
      maxTotal: Math.max(maxB, maxA, 1),
      spreadPx: sp,
      spreadPct: spPct,
    }
  }, [rawBids, rawAsks, levels])

  const cycleSigFigs = () => {
    setSigFigs((s) => (s === 5 ? 4 : s === 4 ? 3 : 5))
  }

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
      {/* Top Tabs + Controls */}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, height: '100%' }}>
          {(['book', 'trades'] as const).map((t) => {
            const on = tab === t
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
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
                {t === 'book' ? 'Order Book' : 'Trades'}
                {on && (
                  <span
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: 2,
                      background: '#FFFFFF',
                      borderRadius: 1,
                    }}
                  />
                )}
              </button>
            )
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {tab === 'book' && (
            <button
              type="button"
              onClick={cycleSigFigs}
              aria-label="Price grouping precision"
              style={{
                height: 22,
                padding: '0 7px',
                borderRadius: 5,
                background: '#111116',
                border: '1px solid #23232B',
                color: '#A1A1AA',
                fontSize: 10.5,
                fontWeight: 600,
                fontFamily: GEIST,
                cursor: 'pointer',
              }}
            >
              {sigFigs === 5 ? '0.1×' : sigFigs === 4 ? '1×' : '10×'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setUnit((u) => (u === 'USD' ? 'COIN' : 'USD'))}
            aria-label="Toggle USD / base size"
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
            {unit === 'USD' ? 'USD' : coin}
          </button>
        </div>
      </div>

      {tab === 'book' ? (
        <>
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
            <span style={{ textAlign: 'right' }}>Size ({unit === 'USD' ? '$' : coin})</span>
            <span style={{ textAlign: 'right' }}>Total ({unit === 'USD' ? '$' : coin})</span>
          </div>

          {/* Asks (Top Half, red — anchored right above Spread so best ask never clips) */}
          <div
            style={
              embedded
                ? { display: 'flex', flexDirection: 'column', minHeight: levels * 21 }
                : { flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }
            }
          >
            {asksDesc.length === 0 ? (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, color: '#52525B' }}>
                Connecting {coin} book…
              </div>
            ) : (
              asksDesc.map((lvl, idx) => {
                const pct = Math.min(100, (lvl.totalUsd / maxTotal) * 100)
                return (
                  <div
                    key={`a-${idx}-${lvl.px}`}
                    onClick={() => onSelectPrice?.(lvl.px, 'long')}
                    style={{
                      position: 'relative',
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr 1fr',
                      alignItems: 'center',
                      height: 21,
                      padding: '0 9px',
                      fontSize: 11,
                      lineHeight: '21px',
                      cursor: onSelectPrice ? 'pointer' : 'default',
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
                    <span style={{ position: 'relative', color: ASK_COLOR, fontWeight: 500 }}>
                      {fmtBookPrice(lvl.px)}
                    </span>
                    <span style={{ position: 'relative', textAlign: 'right', color: '#E4E4E7' }}>
                      {unit === 'USD' ? fmtUsdCol(lvl.usd) : fmtCoinCol(lvl.sz)}
                    </span>
                    <span style={{ position: 'relative', textAlign: 'right', color: '#A1A1AA' }}>
                      {unit === 'USD' ? fmtUsdCol(lvl.totalUsd) : fmtCoinCol(lvl.totalSz)}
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
              {spreadPx > 0 ? fmtBookPrice(spreadPx) : '—'}
            </span>
            <span style={{ color: '#A1A1AA', fontWeight: 500 }}>
              {spreadPx > 0 ? `${spreadPct.toFixed(3)}%` : '—'}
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
                  onClick={() => onSelectPrice?.(lvl.px, 'short')}
                  style={{
                    position: 'relative',
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr 1fr',
                    alignItems: 'center',
                    height: 21,
                    padding: '0 12px',
                    fontSize: 11.5,
                    lineHeight: '21px',
                    cursor: onSelectPrice ? 'pointer' : 'default',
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
                  <span style={{ position: 'relative', color: BID_COLOR, fontWeight: 500 }}>
                    {fmtBookPrice(lvl.px)}
                  </span>
                  <span style={{ position: 'relative', textAlign: 'right', color: '#E4E4E7' }}>
                    {unit === 'USD' ? fmtUsdCol(lvl.usd) : fmtCoinCol(lvl.sz)}
                  </span>
                  <span style={{ position: 'relative', textAlign: 'right', color: '#A1A1AA' }}>
                    {unit === 'USD' ? fmtUsdCol(lvl.totalUsd) : fmtCoinCol(lvl.totalSz)}
                  </span>
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <>
          {/* Live Trades Tape */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr 72px',
              padding: '7px 12px 5px',
              fontSize: 10.5,
              fontWeight: 500,
              color: '#63636E',
            }}
          >
            <span>Price</span>
            <span style={{ textAlign: 'right' }}>Size ({unit === 'USD' ? 'USD' : coin})</span>
            <span style={{ textAlign: 'right' }}>Time</span>
          </div>

          <div
            style={
              embedded
                ? { display: 'flex', flexDirection: 'column', height: levels * 21 * 2 + 34, overflow: 'hidden', paddingBottom: 6 }
                : { flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', paddingBottom: 4 }
            }
          >
            {trades.length === 0 ? (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, color: '#52525B' }}>
                Streaming {coin} trades…
              </div>
            ) : (
              trades.map((t) => (
                <div
                  key={t.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr 72px',
                    alignItems: 'center',
                    height: 21,
                    padding: '0 12px',
                    fontSize: 11.5,
                    lineHeight: '21px',
                    flexShrink: 0,
                  }}
                >
                  <span style={{ color: t.side === 'B' ? BID_COLOR : ASK_COLOR, fontWeight: 500 }}>
                    {fmtBookPrice(t.px)}
                  </span>
                  <span style={{ textAlign: 'right', color: '#E4E4E7' }}>
                    {unit === 'USD' ? fmtUsdCol(t.usd) : fmtCoinCol(t.sz)}
                  </span>
                  <span style={{ textAlign: 'right', color: '#71717A', fontSize: 11 }}>
                    {fmtTime(t.time)}
                  </span>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {/* Subtle footer status */}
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
              background: live ? '#22C55E' : '#71717A',
              boxShadow: live ? '0 0 6px rgba(34, 197, 94, 0.7)' : 'none',
            }}
          />
          {live ? 'Live L2' : 'Synced'}
        </span>
        <span>Hyperliquid depth · {coin}-PERP</span>
      </div>
    </div>
  )
}
