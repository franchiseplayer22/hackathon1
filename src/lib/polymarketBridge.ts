/**
 * Polymarket Multi-Chain Bridge client (`https://bridge.polymarket.com`).
 *
 * Generates personal cross-chain deposit addresses (Solana, Ethereum, Base, BNB, Polygon)
 * that automatically bridge + swap incoming tokens (SOL, ETH, BNB, USDC, USDT, etc.)
 * into Polymarket USD collateral (pUSD) inside the user's Polygon Safe in the background.
 *
 * Also supports cross-chain withdrawals (Safe USD -> SOL / ETH / Base ETH / BNB / USDC)
 * and real-time bridge transfer status polling.
 */

export const POLY_BRIDGE_BASE = 'https://bridge.polymarket.com'

export type DepositChainId =
  | 'polygon'
  | 'ethereum'
  | 'solana'
  | 'bnb'
  | 'hyperliquid'

export interface DepositChainOption {
  id: DepositChainId
  label: string
  shortLabel: string
  addressType: 'svm' | 'evm'
  tokensLabel: string
  minUsd: number
  etaLabel: string
}

export const DEPOSIT_CHAINS: DepositChainOption[] = [
  {
    id: 'polygon',
    label: 'Polygon',
    shortLabel: 'POL',
    addressType: 'evm',
    tokensLabel: 'USDC · USDC.e · POL · USDT',
    minUsd: 2,
    etaLabel: '~10–20s',
  },
  {
    id: 'ethereum',
    label: 'Ethereum',
    shortLabel: 'ETH',
    addressType: 'evm',
    tokensLabel: 'ETH · USDC · USDT',
    minUsd: 3,
    etaLabel: '~1–3m',
  },
  {
    id: 'solana',
    label: 'Solana',
    shortLabel: 'SOL',
    addressType: 'svm',
    tokensLabel: 'SOL · USDC · USDT',
    minUsd: 2,
    etaLabel: '~15–30s',
  },
  {
    id: 'bnb',
    label: 'BNB Chain',
    shortLabel: 'BNB',
    addressType: 'evm',
    tokensLabel: 'BNB · USDT · USDC',
    minUsd: 2,
    etaLabel: '~20–45s',
  },
  {
    id: 'hyperliquid',
    label: 'Hyperliquid',
    shortLabel: 'HYPE',
    addressType: 'evm',
    tokensLabel: 'HYPE · USDC · UETH',
    minUsd: 2,
    etaLabel: '~15–30s',
  },
]

export type WithdrawRouteId =
  | 'solana_sol'
  | 'solana_usdc'
  | 'eth_eth'
  | 'bnb_bnb'
  | 'polygon_direct'

export interface WithdrawRouteOption {
  id: WithdrawRouteId
  label: string
  shortLabel: string
  networkName: string
  addressKind: 'svm' | 'evm'
  direct: boolean
  toChainId?: string
  toTokenAddress?: string
  minUsd: number
}

export const WITHDRAW_ROUTES: WithdrawRouteOption[] = [
  {
    id: 'solana_sol',
    label: 'SOL (Solana)',
    shortLabel: 'SOL',
    networkName: 'Solana',
    addressKind: 'svm',
    direct: false,
    toChainId: '1151111081099710',
    toTokenAddress: '11111111111111111111111111111111',
    minUsd: 2,
  },
  {
    id: 'solana_usdc',
    label: 'USDC (Solana)',
    shortLabel: 'SOL USDC',
    networkName: 'Solana',
    addressKind: 'svm',
    direct: false,
    toChainId: '1151111081099710',
    toTokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    minUsd: 2,
  },
  {
    id: 'eth_eth',
    label: 'ETH (Ethereum)',
    shortLabel: 'ETH',
    networkName: 'Ethereum',
    addressKind: 'evm',
    direct: false,
    toChainId: '1',
    toTokenAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
    minUsd: 3,
  },
  {
    id: 'bnb_bnb',
    label: 'BNB (BNB Chain)',
    shortLabel: 'BNB',
    networkName: 'BNB Smart Chain',
    addressKind: 'evm',
    direct: false,
    toChainId: '56',
    toTokenAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
    minUsd: 2,
  },
  {
    id: 'polygon_direct',
    label: 'USD (Polygon)',
    shortLabel: 'POL',
    networkName: 'Polygon',
    addressKind: 'evm',
    direct: true,
    minUsd: 0.01,
  },
]

export interface BridgeDepositAddresses {
  evm: string
  svm: string
  tron?: string
  btc?: string
}

export interface BridgeStatusTx {
  id?: string
  fromChainId?: string
  fromTokenAddress?: string
  fromAmountBaseUnit?: string
  toChainId?: string
  status?: string // e.g. 'DEPOSIT_DETECTED' | 'PROCESSING' | 'ORIGIN_TX_CONFIRMED' | 'SUBMITTED' | 'COMPLETED' | 'FAILED'
  txHash?: string
  createdTimeMs?: number
}

const depositAddrCache = new Map<string, BridgeDepositAddresses>()

/**
 * Fetches (and caches) the user's personal cross-chain deposit addresses tied to their Polymarket Safe.
 */
export async function fetchBridgeDepositAddresses(
  safeAddress: string,
): Promise<BridgeDepositAddresses> {
  const key = safeAddress.toLowerCase()
  const cached = depositAddrCache.get(key)
  if (cached) return cached

  const res = await fetch(`${POLY_BRIDGE_BASE}/deposit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address: safeAddress }),
  })

  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    throw new Error(`Bridge deposit lookup failed (${res.status}): ${txt.slice(0, 120)}`)
  }

  const json = await res.json()
  const addr = json?.address
  if (!addr?.evm || !addr?.svm) {
    throw new Error('Bridge returned incomplete deposit addresses')
  }

  const result: BridgeDepositAddresses = {
    evm: addr.evm,
    svm: addr.svm,
    tron: addr.tron,
    btc: addr.btc,
  }
  depositAddrCache.set(key, result)
  return result
}

/**
 * Requests a Polygon bridge target address that automatically swaps and forwards
 * Polymarket Safe collateral to the user's chosen destination chain & token.
 */
export async function requestBridgeWithdrawAddress(params: {
  safeAddress: string
  toChainId: string
  toTokenAddress: string
  recipientAddr: string
}): Promise<string> {
  const res = await fetch(`${POLY_BRIDGE_BASE}/withdraw`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address: params.safeAddress,
      toChainId: params.toChainId,
      toTokenAddress: params.toTokenAddress,
      recipientAddr: params.recipientAddr,
    }),
  })

  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    throw new Error(`Bridge withdraw route failed (${res.status}): ${txt.slice(0, 160)}`)
  }

  const json = await res.json()
  const evmTarget = json?.address?.evm
  if (!evmTarget) {
    throw new Error('Bridge did not return a Polygon target address')
  }
  return evmTarget
}

/**
 * Polls live status of incoming/recent cross-chain bridge transactions for a deposit address.
 */
export async function fetchBridgeStatus(depositAddress: string): Promise<BridgeStatusTx[]> {
  try {
    const res = await fetch(
      `${POLY_BRIDGE_BASE}/status/${encodeURIComponent(depositAddress)}`,
    )
    if (!res.ok) return []
    const json = await res.json()
    return Array.isArray(json?.transactions) ? json.transactions : []
  } catch {
    return []
  }
}

export function isValidSolanaAddress(addr: string): boolean {
  const trimmed = addr.trim()
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)
}

export function isValidEvmAddress(addr: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(addr.trim())
}
