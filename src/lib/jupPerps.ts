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

// ───────────────────────────── Trading ─────────────────────────────

export type JupCoin = 'SOL' | 'ETH' | 'BTC'
export type PayToken = 'SOL' | 'USDC'

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const SOL_MINT = 'So11111111111111111111111111111111111111112'

export const COIN_MINT: Record<JupCoin, string> = {
  SOL: SOL_MINT,
  ETH: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
  BTC: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh',
}

const PAY_TOKEN: Record<PayToken, { mint: string; decimals: number }> = {
  SOL:  { mint: SOL_MINT,  decimals: 9 },
  USDC: { mint: USDC_MINT, decimals: 6 },
}

/** Jupiter rejects new positions with less than $10 of collateral. */
export const MIN_COLLATERAL_USD = 10
export const MIN_LEVERAGE = 1.1
export const MAX_LEVERAGE = 100

export function isJupCoin(c: string): c is JupCoin {
  return c === 'SOL' || c === 'ETH' || c === 'BTC'
}

export interface JupMarketStats {
  price: number
  change24hPct: number
}

export async function fetchMarketStats(coin: JupCoin, signal?: AbortSignal): Promise<JupMarketStats> {
  const res = await fetch(`${JUP_PERPS_API}/market-stats?mint=${COIN_MINT[coin]}`, { signal })
  if (!res.ok) throw new Error(`Jupiter market stats ${res.status}`)
  const j = await res.json()
  return { price: num(j.price), change24hPct: num(j.priceChange24H) }
}

export interface OpenPositionParams {
  walletAddress: string
  coin: JupCoin
  side: 'long' | 'short'
  leverage: number
  /** Collateral to post, in USD. */
  collateralUsd: number
  payToken: PayToken
  /** USD price of the pay token (1 for USDC). */
  payTokenPriceUsd: number
  maxSlippageBps?: number
}

export interface OpenPositionQuote {
  entryPx: number
  liqPx: number
  leverage: number
  sizeUsd: number
  collateralUsd: number
  openFeeUsd: number
  priceImpactFeeUsd: number
}

export interface BuiltOpenPosition {
  quote: OpenPositionQuote
  serializedTxBase64: string
}

async function readError(res: Response): Promise<string> {
  try {
    const j = await res.json()
    return j.message || j.error || `Jupiter error ${res.status}`
  } catch {
    return `Jupiter error ${res.status}`
  }
}

/** Builds an unsigned open-position tx + quote. Longs are collateralized in the market asset, shorts in USDC. */
export async function buildOpenPosition(p: OpenPositionParams, signal?: AbortSignal): Promise<BuiltOpenPosition> {
  const pay = PAY_TOKEN[p.payToken]
  const tokenAmount = Math.floor((p.collateralUsd / p.payTokenPriceUsd) * 10 ** pay.decimals)
  const body = {
    walletAddress: p.walletAddress,
    marketMint: COIN_MINT[p.coin],
    collateralMint: p.side === 'long' ? COIN_MINT[p.coin] : USDC_MINT,
    inputMint: pay.mint,
    collateralTokenDelta: String(tokenAmount),
    leverage: p.leverage.toFixed(1),
    side: p.side,
    maxSlippageBps: String(p.maxSlippageBps ?? 100),
  }
  const res = await fetch(`${JUP_PERPS_API}/positions/increase`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok) throw new Error(await readError(res))
  const j = await res.json()
  const q = j.quote ?? {}
  return {
    serializedTxBase64: j.serializedTxBase64,
    quote: {
      entryPx: num(q.entryPriceUsd),
      liqPx: num(q.liquidationPriceUsd),
      leverage: num(q.leverage),
      sizeUsd: num(q.positionSizeUsd),
      collateralUsd: num(q.positionCollateralSizeUsd),
      openFeeUsd: num(q.openFeeUsd),
      priceImpactFeeUsd: num(q.priceImpactFeeUsd),
    },
  }
}

/** Submits a user-signed tx to Jupiter's keeper for co-signing and execution. Returns the tx id. */
export async function executeSignedTx(signedTxBase64: string, action = 'increase-position'): Promise<string> {
  const res = await fetch(`${JUP_PERPS_API}/transaction/execute`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, serializedTxBase64: signedTxBase64 }),
  })
  if (!res.ok) throw new Error(await readError(res))
  const j = await res.json()
  return j.txid as string
}
