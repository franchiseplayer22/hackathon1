import { useEffect, useRef, useState } from 'react'
import { UPDOWN_COIN_META, type UpDownCoin, type UpDownTf } from '@/lib/jupUpDown'

const HL_WS_URL = 'wss://api.hyperliquid.xyz/ws'
const POLY_RTDS_URL = 'wss://ws-live-data.polymarket.com'
const BINANCE_WS_BASE = 'wss://data-stream.binance.vision/ws'

export interface LiveFeedTick {
  price: number
  timestamp: number
  source: 'chainlink' | 'binance' | 'hyperliquid'
}

/**
 * Dual-feed sub-second WebSocket stream (ported from Nexus useUpDownLiveFeed):
 * 1. Polymarket RTDS (wss://ws-live-data.polymarket.com) — exact Chainlink oracle for 5m/15m,
 *    Binance spot for 1h/4h/1d.
 * 2. Hyperliquid allMids (wss://api.hyperliquid.xyz/ws) — sub-second ticks between oracle frames
 *    so the 1s line glides continuously with zero stalls.
 *
 * Calls `onTick` synchronously on every price tick (for zero-lag 60fps chart animation) while
 * throttling React header state updates to 200ms.
 */
export function useUpDownLiveFeed(
  coin: UpDownCoin,
  marketTf: UpDownTf,
  enabled: boolean,
  onTick?: (tick: LiveFeedTick) => void,
) {
  const [livePrice, setLivePrice] = useState<number | null>(null)
  const [feedSource, setFeedSource] = useState<'chainlink' | 'binance' | 'hyperliquid'>('hyperliquid')
  const [connected, setConnected] = useState(false)

  const onTickRef = useRef(onTick)
  useEffect(() => { onTickRef.current = onTick }, [onTick])

  const useChainlink = marketTf === '5m' || marketTf === '15m'

  useEffect(() => {
    if (!enabled) return
    const meta = UPDOWN_COIN_META[coin]
    let alive = true
    let rtdsActive = false
    let lastRtdsMs = 0
    let pendingPx: number | null = null
    let pendingSrc: 'chainlink' | 'binance' | 'hyperliquid' = 'hyperliquid'

    setLivePrice(null)
    setConnected(false)

    let hlWs: WebSocket | null = null
    let bnWs: WebSocket | null = null
    let rtdsWs: WebSocket | null = null
    let rtdsPing: number | null = null
    let hlReconnect: number | null = null
    let bnReconnect: number | null = null
    let rtdsReconnect: number | null = null
    let lastBnMs = 0

    const emit = (price: number, source: 'chainlink' | 'binance' | 'hyperliquid') => {
      if (!alive || !Number.isFinite(price) || price <= 0) return
      const now = Date.now()
      // Prioritize high-frequency Binance spot stream (matches 1s kline seed seamlessly),
      // falling back to Chainlink RTDS / Hyperliquid allMids without starving live ticks.
      if (source === 'binance') {
        lastBnMs = now
      } else if (source === 'hyperliquid') {
        if (now - lastBnMs < 1500) return
        if (rtdsActive && now - lastRtdsMs < 500) return
      } else if (source === 'chainlink') {
        rtdsActive = true
        lastRtdsMs = now
        if (now - lastBnMs < 600) return
      }
      pendingPx = price
      pendingSrc = source
      onTickRef.current?.({ price, timestamp: now, source })
    }

    const flushId = window.setInterval(() => {
      if (!alive || pendingPx == null) return
      setLivePrice(pendingPx)
      setFeedSource(pendingSrc)
    }, 180)

    // High-frequency Binance spot trade stream (~5–15 ticks/sec, matches 1s kline seed with zero jump)
    const connectBinance = () => {
      if (!alive || !meta.binanceSymbol) return
      try {
        bnWs = new WebSocket(`${BINANCE_WS_BASE}/${meta.binanceSymbol.toLowerCase()}@aggTrade`)
        let lastEmit = 0
        bnWs.onopen = () => {
          if (alive) setConnected(true)
        }
        bnWs.onmessage = (evt) => {
          const now = Date.now()
          if (now - lastEmit < 120) return
          try {
            const msg = JSON.parse(String(evt.data)) as { p?: string }
            const p = parseFloat(String(msg?.p ?? ''))
            if (Number.isFinite(p) && p > 0) {
              lastEmit = now
              emit(p, 'binance')
            }
          } catch {
            // ignore
          }
        }
        bnWs.onclose = () => {
          if (alive) bnReconnect = window.setTimeout(connectBinance, 2000)
        }
        bnWs.onerror = () => {
          try { bnWs?.close() } catch { /* ignore */ }
        }
      } catch {
        if (alive) bnReconnect = window.setTimeout(connectBinance, 3000)
      }
    }

    const connectHL = () => {
      if (!alive) return
      try {
        hlWs = new WebSocket(HL_WS_URL)
        hlWs.onopen = () => {
          if (!alive || !hlWs) return
          setConnected(true)
          hlWs.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'allMids' } }))
        }
        hlWs.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data)) as { channel?: string; data?: { mids?: Record<string, string> } }
            if (msg?.channel === 'allMids' && msg?.data?.mids) {
              const raw = msg.data.mids[meta.hlCoin]
              if (raw !== undefined) {
                const p = parseFloat(String(raw))
                if (Number.isFinite(p) && p > 0) emit(p, 'hyperliquid')
              }
            }
          } catch {
            // ignore
          }
        }
        hlWs.onclose = () => {
          if (alive) hlReconnect = window.setTimeout(connectHL, 2000)
        }
        hlWs.onerror = () => {
          try { hlWs?.close() } catch { /* ignore */ }
        }
      } catch {
        if (alive) hlReconnect = window.setTimeout(connectHL, 3000)
      }
    }

    const connectRTDS = () => {
      if (!alive) return
      if (!useChainlink && !meta.binanceSymbol) return
      try {
        rtdsWs = new WebSocket(POLY_RTDS_URL)
        const topic = useChainlink ? 'crypto_prices_chainlink' : 'crypto_prices'
        const filters = useChainlink
          ? JSON.stringify({ symbol: meta.chainlinkSymbol })
          : (meta.binanceSymbol ?? '').toLowerCase()

        rtdsWs.onopen = () => {
          if (!alive || !rtdsWs) return
          setConnected(true)
          rtdsWs.send(
            JSON.stringify({
              action: 'subscribe',
              subscriptions: [{ topic, type: '*', filters }],
            }),
          )
          rtdsPing = window.setInterval(() => {
            if (rtdsWs?.readyState === WebSocket.OPEN) {
              rtdsWs.send('PING')
            }
          }, 5_000)
        }
        rtdsWs.onmessage = (evt) => {
          if (evt.data === 'PONG') return
          try {
            const msg = JSON.parse(String(evt.data)) as { payload?: { value?: number | string } }
            const val = Number(msg?.payload?.value)
            if (Number.isFinite(val) && val > 0) {
              emit(val, useChainlink ? 'chainlink' : 'binance')
            }
          } catch {
            // ignore
          }
        }
        rtdsWs.onclose = () => {
          if (rtdsPing != null) { window.clearInterval(rtdsPing); rtdsPing = null }
          if (alive) rtdsReconnect = window.setTimeout(connectRTDS, 2500)
        }
        rtdsWs.onerror = () => {
          try { rtdsWs?.close() } catch { /* ignore */ }
        }
      } catch {
        if (alive) rtdsReconnect = window.setTimeout(connectRTDS, 3500)
      }
    }

    connectBinance()
    connectHL()
    connectRTDS()

    return () => {
      alive = false
      window.clearInterval(flushId)
      if (bnReconnect != null) window.clearTimeout(bnReconnect)
      if (hlReconnect != null) window.clearTimeout(hlReconnect)
      if (rtdsReconnect != null) window.clearTimeout(rtdsReconnect)
      if (rtdsPing != null) window.clearInterval(rtdsPing)
      if (bnWs) { bnWs.onclose = null; bnWs.onerror = null; try { bnWs.close() } catch { /* ignore */ } }
      if (hlWs) { hlWs.onclose = null; hlWs.onerror = null; try { hlWs.close() } catch { /* ignore */ } }
      if (rtdsWs) { rtdsWs.onclose = null; rtdsWs.onerror = null; try { rtdsWs.close() } catch { /* ignore */ } }
    }
  }, [coin, useChainlink, enabled])

  return { livePrice, feedSource, connected }
}
