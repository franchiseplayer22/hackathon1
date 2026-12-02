/**
 * Jupiter Perps read API — open positions for a Solana wallet.
 * GET https://perps-api.jup.ag/v1/positions?walletAddress=<pubkey>
 * Decimal strings (`size`, `collateral`, `entryPrice`, `pnlAfterFeesUsd`, …) are already in USD.
 */

const JUP_PERPS_API = 'https://perps-api.jup.ag/v1'

/** Jupiter Perps market mints → ticker. */
export const JUP_MARKET_MINTS: Record<string, string> = {
  So11111111111111111111111111111111111111112: 'SOL',
  '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs': 'ETH',
  '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh': 'BTC',
}

export interface JupPerpPosition {
  pubkey: string
  coin: string
  side: 'long' | 'short'
  leverage: number
  entryPx: number
  markPx: number
  liqPx: number | null
  /** Position notional in USD. */
  sizeUsd: number
  /** Margin posted, in USD. */
  collateralUsd: number
  pnlUsd: number
  pnlPct: number
  openedAt: number
}

interface RawPosition {
  positionPubkey: string
  marketMint: string
  side: string
  leverage: string
  entryPrice: string
  markPrice: string
  liquidationPrice?: string
  size: string
  collateral: string
  pnlAfterFeesUsd: string
  pnlChangePctAfterFees: string
  createdTime: number
}

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : 0
}

function parsePosition(r: RawPosition): JupPerpPosition {
  const liq = num(r.liquidationPrice)
  return {
    pubkey: r.positionPubkey,
    coin: JUP_MARKET_MINTS[r.marketMint] ?? r.marketMint.slice(0, 4),
    side: r.side === 'short' ? 'short' : 'long',
    leverage: num(r.leverage),
    entryPx: num(r.entryPrice),
    markPx: num(r.markPrice),
    liqPx: liq > 0 ? liq : null,
    sizeUsd: num(r.size),
    collateralUsd: num(r.collateral),
    pnlUsd: num(r.pnlAfterFeesUsd),
    pnlPct: num(r.pnlChangePctAfterFees),
    openedAt: num(r.createdTime) * 1000,
  }
}

export async function fetchJupPositions(walletAddress: string, signal?: AbortSignal): Promise<JupPerpPosition[]> {
  const url = `${JUP_PERPS_API}/positions?walletAddress=${encodeURIComponent(walletAddress)}`
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`Jupiter perps API ${res.status}`)
  const json = (await res.json()) as { dataList?: RawPosition[] }
  return (json.dataList ?? []).map(parsePosition)
}
