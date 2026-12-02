import { keccak256 } from 'ethers'
import type { EIP1193Provider } from '@/lib/polymarketSafe'

const HL_INFO_URL = 'https://api.hyperliquid.xyz/info'
const HL_EXCHANGE_URL = 'https://api.hyperliquid.xyz/exchange'

export const HL_BUILDER_ADDRESS = import.meta.env.VITE_HL_BUILDER_ADDRESS ?? ''
const HL_BUILDER_FEE_BPS = 1 // 0.01% — registered builder earns this per fill

// ── TYPES ────────────────────────────────────────────────────────────────────

export interface HlAssetMeta {
  name: string
  szDecimals: number
  maxLeverage?: number
  onlyIsolated?: boolean
}

interface HlMetaRaw {
  universe: HlAssetMeta[]
}

interface HlAssetCtxRaw {
  funding: string
  openInterest: string
  prevDayPx: string
  dayNtlVlm: string
  markPx: string
  midPx?: string
  oraclePx?: string
}

export interface HlPerpMarket {
  name: string
  assetIndex: number
  szDecimals: number
  maxLeverage: number
  markPx: number
  prevDayPx: number
  change24h: number
  pctChange24h: number
  fundingRate: number  // hourly, positive = longs pay shorts
  openInterest: number // USD
  volume24h: number    // USD
  isSpot: false
}

interface HlSpotTokenRaw {
  name: string
  szDecimals: number
  weiDecimals: number
  index: number
  tokenId: string
  isCanonical?: boolean
}

interface HlSpotUniverseRaw {
  name: string
  tokens: [number, number]
  index: number
  isCanonical?: boolean
}

interface HlSpotMetaRaw {
  tokens: HlSpotTokenRaw[]
  universe: HlSpotUniverseRaw[]
}

interface HlSpotCtxRaw {
  prevDayPx: string
  dayNtlVlm: string
  markPx: string
  midPx?: string
}

export interface HlSpotMarket {
  name: string
  fullName: string
  assetIndex: number
  szDecimals: number
  markPx: number
  prevDayPx: number
  change24h: number
  pctChange24h: number
  volume24h: number
  isSpot: true
}

export type HlMarket = HlPerpMarket | HlSpotMarket

export interface HlOpenPosition {
  coin: string
  szi: string
  entryPx: string
  positionValue: string
  unrealizedPnl: string
  returnOnEquity: string
  liquidationPx: string | null
  leverage: { type: 'cross' | 'isolated'; value: number }
}

export interface HlUserState {
  assetPositions: Array<{ position: HlOpenPosition; type: string }>
  crossMarginSummary: {
    accountValue: string
    totalNtlPos: string
    totalRawUsd: string
    totalMarginUsed: string
  }
  marginSummary: {
    accountValue: string
    totalNtlPos: string
    totalRawUsd: string
    totalMarginUsed: string
  }
  withdrawable: string
}

export interface HlFill {
  coin: string
  px: string
  sz: string
  side: 'B' | 'A'
  time: number
  dir: string
  closedPnl: string
  fee: string
}

export interface PlaceOrderParams {
  assetIndex: number
  szDecimals: number
  isSpot?: boolean
  isBuy: boolean
  sz: number        // size in base asset units
  limitPx: number   // price in USD
  tif: 'Gtc' | 'Ioc' | 'Alo'
  reduceOnly?: boolean
}

export interface OrderResult {
  success: boolean
  error?: string
  oid?: number
  filled?: { totalSz: string; avgPx: string }
}

// ── MINIMAL MSGPACK ENCODER ───────────────────────────────────────────────────
// Handles the subset of types HL uses: null, bool, int, string, array, map

function msgpackEncode(value: unknown): Uint8Array {
  const chunks: Uint8Array[] = []

  function enc(v: unknown): void {
    if (v === null || v === undefined) {
      push([0xc0])
    } else if (typeof v === 'boolean') {
      push([v ? 0xc3 : 0xc2])
    } else if (typeof v === 'number') {
      encNum(v)
    } else if (typeof v === 'string') {
      encStr(v)
    } else if (Array.isArray(v)) {
      encArr(v)
    } else if (typeof v === 'object') {
      encMap(v as Record<string, unknown>)
    }
  }

  function push(bytes: number[]) { chunks.push(new Uint8Array(bytes)) }

  function encNum(n: number) {
    if (!Number.isInteger(n)) {
      const b = new Uint8Array(9)
      b[0] = 0xcb
      new DataView(b.buffer).setFloat64(1, n, false)
      chunks.push(b)
      return
    }
    if (n >= 0) {
      if (n <= 0x7f) { push([n]); return }
      if (n <= 0xff) { push([0xcc, n]); return }
      if (n <= 0xffff) {
        const b = new Uint8Array(3); b[0] = 0xcd; new DataView(b.buffer).setUint16(1, n, false); chunks.push(b); return
      }
      if (n <= 0xffffffff) {
        const b = new Uint8Array(5); b[0] = 0xce; new DataView(b.buffer).setUint32(1, n, false); chunks.push(b); return
      }
      const b = new Uint8Array(9); b[0] = 0xcf; new DataView(b.buffer).setBigUint64(1, BigInt(n), false); chunks.push(b)
    } else {
      if (n >= -32) { push([n & 0xff]); return }
      if (n >= -128) { push([0xd0, n & 0xff]); return }
      if (n >= -32768) {
        const b = new Uint8Array(3); b[0] = 0xd1; new DataView(b.buffer).setInt16(1, n, false); chunks.push(b); return
      }
      if (n >= -2147483648) {
        const b = new Uint8Array(5); b[0] = 0xd2; new DataView(b.buffer).setInt32(1, n, false); chunks.push(b); return
      }
      const b = new Uint8Array(9); b[0] = 0xd3; new DataView(b.buffer).setBigInt64(1, BigInt(n), false); chunks.push(b)
    }
  }

  function encStr(s: string) {
    const bytes = new TextEncoder().encode(s)
    const len = bytes.length
    if (len <= 31) { push([0xa0 | len]) }
    else if (len <= 0xff) { push([0xd9, len]) }
    else {
      const b = new Uint8Array(3); b[0] = 0xda; new DataView(b.buffer).setUint16(1, len, false); chunks.push(b)
    }
    chunks.push(bytes)
  }

  function encArr(arr: unknown[]) {
    const len = arr.length
    if (len <= 15) { push([0x90 | len]) }
    else { const b = new Uint8Array(3); b[0] = 0xdc; new DataView(b.buffer).setUint16(1, len, false); chunks.push(b) }
    for (const item of arr) enc(item)
  }

  function encMap(obj: Record<string, unknown>) {
    const keys = Object.keys(obj)
    const len = keys.length
    if (len <= 15) { push([0x80 | len]) }
    else { const b = new Uint8Array(3); b[0] = 0xde; new DataView(b.buffer).setUint16(1, len, false); chunks.push(b) }
    for (const key of keys) { encStr(key); enc(obj[key]) }
  }

  enc(value)

  let total = 0
  for (const c of chunks) total += c.length
  const result = new Uint8Array(total)
  let off = 0
  for (const c of chunks) { result.set(c, off); off += c.length }
  return result
}

// ── SIGNING ───────────────────────────────────────────────────────────────────

function floatToWire(x: number): string {
  if (x === 0) return '0'
  const r = Math.round(x * 1e8) / 1e8
  if (r === Math.floor(r)) return String(Math.floor(r))
  return r.toFixed(8).replace(/\.?0+$/, '')
}

/**
 * Rounds a price to Hyperliquid's tick rules:
 * - Integer prices are always valid
 * - Otherwise at most 5 significant figures and at most (isSpot ? 8 : 6) - szDecimals decimals
 */
export function roundHlPrice(px: number, szDecimals: number, isSpot = false): number {
  if (!Number.isFinite(px) || px <= 0) return 0
  if (px >= 100_000) return Math.round(px)
  const sig = Number(px.toPrecision(5))
  const maxDecimals = Math.max(0, (isSpot ? 8 : 6) - szDecimals)
  const factor = Math.pow(10, maxDecimals)
  return Math.round(sig * factor) / factor
}

function hashAction(action: unknown, nonce: number): string {
  const actionBytes = msgpackEncode(action)
  const buf = new Uint8Array(actionBytes.length + 9)
  buf.set(actionBytes, 0)
  new DataView(buf.buffer, actionBytes.length).setBigUint64(0, BigInt(nonce), false)
  buf[actionBytes.length + 8] = 0 // no vault
  return keccak256(buf) // returns 0x prefixed hex
}

async function signL1Action(
  provider: EIP1193Provider,
  address: string,
  action: unknown,
  nonce: number,
): Promise<{ r: string; s: string; v: number }> {
  const connectionId = hashAction(action, nonce)

  const typedData = {
    domain: {
      chainId: 1337,
      name: 'Exchange',
      verifyingContract: '0x0000000000000000000000000000000000000000',
      version: '1',
    },
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      Agent: [
        { name: 'source', type: 'string' },
        { name: 'connectionId', type: 'bytes32' },
      ],
    },
    primaryType: 'Agent',
    message: {
      source: 'a', // mainnet
      connectionId,
    },
  }

  const sig: string = await provider.request({
    method: 'eth_signTypedData_v4',
    params: [address, JSON.stringify(typedData)],
  })

  const r = sig.slice(0, 66)
  const s = '0x' + sig.slice(66, 130)
  const v = parseInt(sig.slice(130, 132), 16)
  return { r, s, v: v < 27 ? v + 27 : v }
}

// ── API HELPERS ───────────────────────────────────────────────────────────────

async function hlInfo<T>(body: object): Promise<T> {
  const res = await fetch(HL_INFO_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`HL info error ${res.status}`)
  return res.json() as Promise<T>
}

async function hlExchange(body: object): Promise<unknown> {
  const res = await fetch(HL_EXCHANGE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`HL exchange error ${res.status}`)
  return res.json()
}

// ── READ APIs ─────────────────────────────────────────────────────────────────

export async function fetchPerpsMarkets(): Promise<HlPerpMarket[]> {
  const [meta, ctxs] = await hlInfo<[HlMetaRaw, HlAssetCtxRaw[]]>({
    type: 'metaAndAssetCtxs',
  })
  return meta.universe.map((asset, i) => {
    const ctx = ctxs[i]
    if (!ctx) return null
    const mark = parseFloat(ctx.markPx || '0')
    const prev = parseFloat(ctx.prevDayPx || '0')
    const change = mark - prev
    const pct = prev > 0 ? (change / prev) * 100 : 0
    return {
      name: asset.name,
      assetIndex: i,
      szDecimals: asset.szDecimals,
      maxLeverage: asset.maxLeverage ?? 50,
      markPx: mark,
      prevDayPx: prev,
      change24h: change,
      pctChange24h: pct,
      fundingRate: parseFloat(ctx.funding || '0'),
      openInterest: parseFloat(ctx.openInterest || '0') * mark,
      volume24h: parseFloat(ctx.dayNtlVlm || '0'),
      isSpot: false as const,
    }
  }).filter(Boolean) as HlPerpMarket[]
}

export async function fetchSpotMarkets(): Promise<HlSpotMarket[]> {
  const [meta, ctxs] = await hlInfo<[HlSpotMetaRaw, HlSpotCtxRaw[]]>({
    type: 'spotMetaAndAssetCtxs',
  })
  return meta.universe.map((entry, i) => {
    const ctx = ctxs[i]
    if (!ctx) return null
    const baseTokenIdx = entry.tokens[0]
    const baseToken = meta.tokens[baseTokenIdx]
    if (!baseToken) return null
    const mark = parseFloat(ctx.markPx || '0')
    const prev = parseFloat(ctx.prevDayPx || '0')
    const change = mark - prev
    const pct = prev > 0 ? (change / prev) * 100 : 0
    // Strip /USDC suffix for display name
    const displayName = baseToken.name.replace(/\/USDC$/, '').replace(/@\d+$/, '')
    return {
      name: displayName,
      fullName: entry.name,
      // Hyperliquid spot orders require 10000 + spot universe index
      assetIndex: 10000 + entry.index,
      szDecimals: baseToken.szDecimals,
      markPx: mark,
      prevDayPx: prev,
      change24h: change,
      pctChange24h: pct,
      volume24h: parseFloat(ctx.dayNtlVlm || '0'),
      isSpot: true as const,
    }
  }).filter((m): m is HlSpotMarket => m !== null && m.markPx > 0)
}

export async function fetchAllMarkets(): Promise<HlMarket[]> {
  const [perps, spots] = await Promise.all([
    fetchPerpsMarkets().catch(() => [] as HlPerpMarket[]),
    fetchSpotMarkets().catch(() => [] as HlSpotMarket[]),
  ])
  return [...perps, ...spots]
}

export async function fetchUserState(address: string): Promise<HlUserState | null> {
  try {
    return await hlInfo<HlUserState>({ type: 'clearinghouseState', user: address })
  } catch {
    return null
  }
}

export async function fetchUserFills(address: string): Promise<HlFill[]> {
  try {
    return await hlInfo<HlFill[]>({ type: 'userFills', user: address })
  } catch {
    return []
  }
}

// ── TRADING ───────────────────────────────────────────────────────────────────

export async function updateLeverage(
  assetIndex: number,
  leverage: number,
  isCross: boolean,
  provider: EIP1193Provider,
  address: string,
): Promise<{ success: boolean; error?: string }> {
  const nonce = Date.now()
  const action = {
    type: 'updateLeverage',
    asset: assetIndex,
    isCross,
    leverage: Math.max(1, Math.round(leverage)),
  }
  try {
    const sig = await signL1Action(provider, address, action, nonce)
    const result = await hlExchange({ action, nonce, signature: sig, vaultAddress: null }) as {
      status?: string
      response?: string
    }
    if (result?.status !== 'ok') {
      return { success: false, error: typeof result?.response === 'string' ? result.response : 'Failed to update leverage' }
    }
    return { success: true }
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Failed to update leverage' }
  }
}

export async function placeOrder(
  params: PlaceOrderParams,
  provider: EIP1193Provider,
  address: string,
): Promise<OrderResult> {
  const nonce = Date.now()
  const roundedPx = roundHlPrice(params.limitPx, params.szDecimals, Boolean(params.isSpot))

  // Omit `c` (cloid) when unused — Hyperliquid rejects `c: null` in msgpack hash/wire schema
  const wireOrder = {
    a: params.assetIndex,
    b: params.isBuy,
    p: floatToWire(roundedPx),
    s: floatToWire(params.sz),
    r: params.reduceOnly ?? false,
    t: { limit: { tif: params.tif } },
  }

  const action: Record<string, unknown> = {
    type: 'order',
    orders: [wireOrder],
    grouping: 'na',
  }

  if (HL_BUILDER_ADDRESS) {
    action.builder = { b: HL_BUILDER_ADDRESS.toLowerCase(), f: HL_BUILDER_FEE_BPS }
  }

  try {
    const sig = await signL1Action(provider, address, action, nonce)

    const payload = {
      action,
      nonce,
      signature: sig,
      vaultAddress: null,
    }

    const result = await hlExchange(payload) as {
      status: string
      response?: { type: string; data?: { statuses: Array<{ resting?: { oid: number }; filled?: { totalSz: string; avgPx: string }; error?: string }> } }
    }

    if (result.status !== 'ok') {
      return { success: false, error: 'Exchange returned non-ok status' }
    }

    const status = result.response?.data?.statuses?.[0]
    if (!status) return { success: true }
    if (status.error) return { success: false, error: status.error }
    if (status.filled) return { success: true, filled: status.filled }
    if (status.resting) return { success: true, oid: status.resting.oid }
    return { success: true }
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Order failed' }
  }
}

export async function cancelOrder(
  assetIndex: number,
  oid: number,
  provider: EIP1193Provider,
  address: string,
): Promise<{ success: boolean; error?: string }> {
  const nonce = Date.now()
  const action = {
    type: 'cancel',
    cancels: [{ a: assetIndex, o: oid }],
  }
  try {
    const sig = await signL1Action(provider, address, action, nonce)
    await hlExchange({ action, nonce, signature: sig, vaultAddress: null })
    return { success: true }
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Cancel failed' }
  }
}

// ── HELPERS ───────────────────────────────────────────────────────────────────

export function calcMarketOrderPx(
  markPx: number,
  isBuy: boolean,
  slippagePct = 3,
  szDecimals = 2,
  isSpot = false,
): number {
  const raw = isBuy ? markPx * (1 + slippagePct / 100) : markPx * (1 - slippagePct / 100)
  return roundHlPrice(raw, szDecimals, isSpot)
}

export function calcLiqPrice(
  entryPx: number,
  leverage: number,
  isBuy: boolean,
  maxLeverage = 50,
): number {
  // Hyperliquid maintenance margin rate = 1 / (2 * maxLeverage)
  const mmr = 1 / (2 * Math.max(2, maxLeverage))
  const lev = Math.max(1, leverage)
  const factor = isBuy
    ? Math.max(0, 1 - (1 / lev) + mmr)
    : 1 + (1 / lev) - mmr
  return entryPx * factor
}

export function formatFundingRate(hourly: number): string {
  const annualized = hourly * 24 * 365 * 100
  const sign = annualized >= 0 ? '+' : ''
  return `${sign}${annualized.toFixed(2)}% APR`
}

export function formatHlNumber(n: number, prefix = '$'): string {
  if (!Number.isFinite(n) || n === 0) return `${prefix}0`
  if (Math.abs(n) >= 1_000_000_000) return `${prefix}${(n / 1_000_000_000).toFixed(2)}B`
  if (Math.abs(n) >= 1_000_000) return `${prefix}${(n / 1_000_000).toFixed(2)}M`
  if (Math.abs(n) >= 1_000) return `${prefix}${(n / 1_000).toFixed(1)}K`
  return `${prefix}${n.toFixed(2)}`
}

// Cache for fast search
let _cachedPerps: HlPerpMarket[] = []
let _cachedSpots: HlSpotMarket[] = []

export function setCachedHlMarkets(perps: HlPerpMarket[], spots: HlSpotMarket[]): void {
  _cachedPerps = perps
  _cachedSpots = spots
}

export function searchHlMarkets(query: string, limit = 8): HlMarket[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const all: HlMarket[] = [..._cachedPerps, ..._cachedSpots]
  const exact: HlMarket[] = []
  const prefix: HlMarket[] = []
  const fuzzy: HlMarket[] = []
  for (const m of all) {
    const name = m.name.toLowerCase()
    if (name === q) exact.push(m)
    else if (name.startsWith(q)) prefix.push(m)
    else if (name.includes(q)) fuzzy.push(m)
  }
  return [...exact, ...prefix, ...fuzzy].slice(0, limit)
}
