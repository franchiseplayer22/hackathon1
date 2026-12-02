// SecureStore replaced with localStorage
import {
  AbiCoder,
  ZeroAddress,
  computeHmac,
  concat,
  decodeBase64,
  encodeBase64,
  getAddress,
  getBytes,
  hexlify,
  keccak256,
  parseUnits,
  randomBytes,
  toBeHex,
  toUtf8Bytes,
} from 'ethers'
import type { OrderBook } from '@/lib/polymarket'
import {
  CTF_EXCHANGE,
  EXCHANGE_V3,
  NEG_RISK_CTF_EXCHANGE,
  POLYGON_CHAIN_ID,
  POLY_PROXY_BASE,
  type EIP1193Provider,
} from '@/lib/polymarketSafe'

const DATA_API = 'https://data-api.polymarket.com/v2'
const DIRECT_CLOB = 'https://clob.polymarket.com'

const CLOB_AUTH_MESSAGE = 'This message attests that I control the given wallet'
const CREDS_KEY_PREFIX = 'yuso_poly_clob_creds_v1_'

export interface ClobApiCreds {
  apiKey: string
  secret: string
  passphrase: string
  address: string
}

function clobBaseUrl(): string {
  if (POLY_PROXY_BASE) return `${POLY_PROXY_BASE}/api/clob`
  return DIRECT_CLOB
}

function credsStorageKey(eoaAddress: string): string {
  // SecureStore keys allow [a-zA-Z0-9._-]
  return `${CREDS_KEY_PREFIX}${eoaAddress.toLowerCase().replace(/[^a-z0-9]/g, '')}`
}

// ── HMAC-SHA256 L2 Auth Signature ──

function buildL2HmacSignature(
  secret: string,
  timestamp: string,
  method: string,
  requestPath: string,
  body?: string,
): string {
  let message = `${timestamp}${method.toUpperCase()}${requestPath}`
  if (body && body.length > 0) message += body
  // Normalize base64url -> standard padded base64 for ethers.decodeBase64
  let b64 = secret.replace(/-/g, '+').replace(/_/g, '/')
  while (b64.length % 4 !== 0) b64 += '='
  const keyBytes = decodeBase64(b64)
  const hmacHex = computeHmac('sha256', keyBytes, toUtf8Bytes(message))
  const sig = encodeBase64(getBytes(hmacHex))
  return sig.replace(/\+/g, '-').replace(/\//g, '_')
}

function buildL2Headers(
  creds: ClobApiCreds,
  method: string,
  requestPath: string,
  body?: string,
): Record<string, string> {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = buildL2HmacSignature(creds.secret, timestamp, method, requestPath, body)
  return {
    POLY_ADDRESS: getAddress(creds.address),
    POLY_SIGNATURE: signature,
    POLY_TIMESTAMP: timestamp,
    POLY_API_KEY: creds.apiKey,
    POLY_PASSPHRASE: creds.passphrase,
  }
}

// ── Cached L2 API Credentials ──

export async function getCachedClobCreds(eoaAddress: string): Promise<ClobApiCreds | null> {
  try {
    const raw = localStorage.getItem(credsStorageKey(eoaAddress))
    if (!raw) return null
    const parsed = JSON.parse(raw) as ClobApiCreds
    if (!parsed?.apiKey || !parsed?.secret || !parsed?.passphrase) return null
    return parsed
  } catch {
    return null
  }
}

export async function clearCachedClobCreds(eoaAddress: string): Promise<void> {
  try { localStorage.removeItem(credsStorageKey(eoaAddress)) } catch {}
}

/**
 * Reads Polymarket CLOB collateral balance directly from Polymarket's servers (via yuso-proxy),
 * acting as a zero-RPC cross-check alongside on-chain Polygon balance reads.
 */
export async function fetchClobCollateralBalance(
  eoaAddress: string,
  signatureType: 0 | 1 | 2 | 3 = 3,
): Promise<number> {
  try {
    const creds = await getCachedClobCreds(eoaAddress)
    if (!creds) return 0
    const path = `/balance-allowance?asset_type=COLLATERAL&signature_type=${signatureType}`
    const headers = buildL2Headers(creds, 'GET', '/balance-allowance')
    const res = await fetch(`${clobBaseUrl()}${path}`, { headers })
    if (!res.ok) return 0
    const json = await res.json()
    const raw = Number(json?.balance ?? 0)
    if (!Number.isFinite(raw) || raw <= 0) return 0
    // CLOB returns 6-decimal base units (e.g. "25000000" for $25.00)
    return raw > 100_000 ? raw / 1e6 : raw
  } catch {
    return 0
  }
}

/**
 * Tells Polymarket CLOB to refresh its cached on-chain collateral allowance
 * right after trading approvals are submitted for a Deposit Wallet / Safe.
 */
export async function syncClobCollateralAllowance(
  eoaAddress: string,
  signatureType: 0 | 1 | 2 | 3 = 3,
): Promise<void> {
  try {
    const creds = await getCachedClobCreds(eoaAddress)
    if (!creds) return
    const path = `/balance-allowance/update?asset_type=COLLATERAL&signature_type=${signatureType}`
    const headers = buildL2Headers(creds, 'GET', '/balance-allowance/update')
    await fetch(`${clobBaseUrl()}${path}`, { headers })
  } catch {
    // non-fatal
  }
}

/**
 * Derives (or creates) Polymarket CLOB L2 API credentials via EIP-712 ClobAuth signature.
 */
export async function ensureClobApiCreds(
  eoaAddress: string,
  provider: EIP1193Provider,
  forceRefresh = false,
): Promise<ClobApiCreds> {
  const address = getAddress(eoaAddress)
  if (!forceRefresh) {
    const cached = await getCachedClobCreds(address)
    if (cached) return cached
  }

  const timestamp = String(Math.floor(Date.now() / 1000))
  const nonce = 0

  const typedData = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
      ],
      ClobAuth: [
        { name: 'address', type: 'address' },
        { name: 'timestamp', type: 'string' },
        { name: 'nonce', type: 'uint256' },
        { name: 'message', type: 'string' },
      ],
    },
    primaryType: 'ClobAuth',
    domain: {
      name: 'ClobAuthDomain',
      version: '1',
      chainId: POLYGON_CHAIN_ID,
    },
    message: {
      address,
      timestamp,
      nonce: String(nonce),
      message: CLOB_AUTH_MESSAGE,
    },
  }

  const signature: string = await provider.request({
    method: 'eth_signTypedData_v4',
    params: [address, JSON.stringify(typedData)],
  })

  const l1Headers: Record<string, string> = {
    Accept: 'application/json',
    POLY_ADDRESS: address,
    POLY_SIGNATURE: signature,
    POLY_TIMESTAMP: timestamp,
    POLY_NONCE: String(nonce),
  }

  // Try deriving existing API key first, fall back to creating one
  let res = await fetch(`${clobBaseUrl()}/auth/derive-api-key`, {
    method: 'GET',
    headers: l1Headers,
  })

  if (!res.ok) {
    res = await fetch(`${clobBaseUrl()}/auth/api-key`, {
      method: 'POST',
      headers: l1Headers,
    })
  }

  if (!res.ok) {
    const errText = await res.text()
    throw new Error(friendlyOrderError(errText, res.status))
  }

  const data = await res.json()
  const creds: ClobApiCreds = {
    apiKey: data.apiKey,
    secret: data.secret,
    passphrase: data.passphrase,
    address,
  }

  localStorage.setItem(credsStorageKey(address), JSON.stringify(creds))
  return creds
}

// ── Live Market Order Book Simulation ──

export interface MarketFillPreview {
  estShares: number
  estUsd: number
  avgPrice: number
  worstPrice: number
  limitPrice: number // Worst price + slippage cap (clamped to tick size & [0.01, 0.99])
  priceImpactPct: number
  insufficientLiquidity: boolean
}

export function simulateMarketOrder(
  book: OrderBook | null,
  side: 'BUY' | 'SELL',
  inputAmount: number, // USD for BUY, shares for SELL
  fallbackPrice: number,
  slippagePct = 0.02,
): MarketFillPreview {
  const safeFallback = Math.max(0.01, Math.min(0.99, fallbackPrice || 0.5))

  if (inputAmount <= 0) {
    return {
      estShares: 0,
      estUsd: 0,
      avgPrice: safeFallback,
      worstPrice: safeFallback,
      limitPrice: safeFallback,
      priceImpactPct: 0,
      insufficientLiquidity: false,
    }
  }

  if (side === 'BUY') {
    const asks = book?.asks ?? []
    if (asks.length === 0) {
      const estShares = inputAmount / safeFallback
      const limitPrice = Math.min(0.99, roundToTick(safeFallback * (1 + slippagePct), 0.01, 'up'))
      return {
        estShares,
        estUsd: inputAmount,
        avgPrice: safeFallback,
        worstPrice: safeFallback,
        limitPrice,
        priceImpactPct: 0,
        insufficientLiquidity: false,
      }
    }

    let remainingUsd = inputAmount
    let totalShares = 0
    let worstPrice = asks[0].price
    const bestPrice = asks[0].price

    for (const lvl of asks) {
      if (remainingUsd <= 0.0001) break
      const lvlUsd = lvl.price * lvl.size
      if (lvlUsd >= remainingUsd) {
        totalShares += remainingUsd / lvl.price
        worstPrice = lvl.price
        remainingUsd = 0
      } else {
        totalShares += lvl.size
        worstPrice = lvl.price
        remainingUsd -= lvlUsd
      }
    }

    const filledUsd = inputAmount - remainingUsd
    const avgPrice = totalShares > 0 ? filledUsd / totalShares : bestPrice
    const limitPrice = Math.min(0.99, roundToTick(worstPrice * (1 + slippagePct), 0.01, 'up'))
    const priceImpactPct = bestPrice > 0 ? Math.max(0, ((avgPrice - bestPrice) / bestPrice) * 100) : 0

    return {
      estShares: totalShares,
      estUsd: filledUsd,
      avgPrice,
      worstPrice,
      limitPrice,
      priceImpactPct,
      insufficientLiquidity: remainingUsd > 0.05,
    }
  } else {
    // SELL inputAmount = shares
    const bids = book?.bids ?? []
    if (bids.length === 0) {
      const estUsd = inputAmount * safeFallback
      const limitPrice = Math.max(0.01, roundToTick(safeFallback * (1 - slippagePct), 0.01, 'down'))
      return {
        estShares: inputAmount,
        estUsd,
        avgPrice: safeFallback,
        worstPrice: safeFallback,
        limitPrice,
        priceImpactPct: 0,
        insufficientLiquidity: false,
      }
    }

    let remainingShares = inputAmount
    let totalUsd = 0
    let worstPrice = bids[0].price
    const bestPrice = bids[0].price

    for (const lvl of bids) {
      if (remainingShares <= 0.0001) break
      if (lvl.size >= remainingShares) {
        totalUsd += remainingShares * lvl.price
        worstPrice = lvl.price
        remainingShares = 0
      } else {
        totalUsd += lvl.size * lvl.price
        worstPrice = lvl.price
        remainingShares -= lvl.size
      }
    }

    const filledShares = inputAmount - remainingShares
    const avgPrice = filledShares > 0 ? totalUsd / filledShares : bestPrice
    const limitPrice = Math.max(0.01, roundToTick(worstPrice * (1 - slippagePct), 0.01, 'down'))
    const priceImpactPct = bestPrice > 0 ? Math.max(0, ((bestPrice - avgPrice) / bestPrice) * 100) : 0

    return {
      estShares: filledShares,
      estUsd: totalUsd,
      avgPrice,
      worstPrice,
      limitPrice,
      priceImpactPct,
      insufficientLiquidity: remainingShares > 0.05,
    }
  }
}

// ── Tick Size, NegRisk, FeeRate Dynamic Lookups ──

type TickSizeStr = '0.1' | '0.01' | '0.001' | '0.0001'

interface RoundConfig {
  price: number
  size: number
  amount: number
}

const ROUNDING_CONFIG: Record<TickSizeStr, RoundConfig> = {
  '0.1': { price: 1, size: 2, amount: 3 },
  '0.01': { price: 2, size: 2, amount: 4 },
  '0.001': { price: 3, size: 2, amount: 5 },
  '0.0001': { price: 4, size: 2, amount: 6 },
}

function roundToTick(val: number, tick: number, dir: 'up' | 'down' | 'nearest'): number {
  const inv = Math.round(1 / tick)
  if (dir === 'up') return Math.ceil(val * inv) / inv
  if (dir === 'down') return Math.floor(val * inv) / inv
  return Math.round(val * inv) / inv
}

function roundDown(n: number, decimals: number): number {
  const f = 10 ** decimals
  return Math.floor(n * f) / f
}

function roundNormal(n: number, decimals: number): number {
  const f = 10 ** decimals
  return Math.round(n * f) / f
}

function buildOrderAmounts(
  side: 'BUY' | 'SELL',
  price: number,
  size: number,
  tickSize: string,
): { makerAmount: string; takerAmount: string } {
  const rc = ROUNDING_CONFIG[tickSize as TickSizeStr] ?? ROUNDING_CONFIG['0.01']
  const rawPrice = Math.max(0.001, Math.min(0.999, roundNormal(price, rc.price)))

  if (side === 'BUY') {
    const rawTaker = roundDown(size, rc.size)
    const buyMakerDecimals = Math.min(2, rc.price)
    const rawMaker = roundDown(rawTaker * rawPrice, buyMakerDecimals)
    return {
      makerAmount: parseUnits(rawMaker.toFixed(buyMakerDecimals), 6).toString(),
      takerAmount: parseUnits(rawTaker.toFixed(rc.size), 6).toString(),
    }
  } else {
    const rawMaker = roundDown(size, rc.size)
    const rawTaker = roundDown(rawMaker * rawPrice, rc.amount)
    return {
      makerAmount: parseUnits(rawMaker.toFixed(rc.size), 6).toString(),
      takerAmount: parseUnits(rawTaker.toFixed(rc.amount), 6).toString(),
    }
  }
}

async function fetchTokenMeta(
  tokenId: string,
  hintNegRisk?: boolean,
): Promise<{ tickSize: string; negRisk: boolean; feeRateBps: number }> {
  const base = clobBaseUrl()
  const [tickRes, negRes, feeRes] = await Promise.all([
    fetch(`${base}/tick-size?token_id=${encodeURIComponent(tokenId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    hintNegRisk !== undefined
      ? Promise.resolve({ neg_risk: hintNegRisk })
      : fetch(`${base}/neg-risk?token_id=${encodeURIComponent(tokenId)}`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
    fetch(`${base}/fee-rate?token_id=${encodeURIComponent(tokenId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ])

  const rawTick = String(tickRes?.minimum_tick_size ?? '0.01')
  const tickSize = rawTick in ROUNDING_CONFIG ? rawTick : '0.01'
  const negRisk = Boolean(negRes?.neg_risk ?? hintNegRisk ?? false)
  const feeRateBps = Number(feeRes?.base_fee ?? feeRes?.fee_rate_bps ?? 0) || 0

  return { tickSize, negRisk, feeRateBps }
}

function generateSalt(): number {
  try {
    const bytes = randomBytes(6)
    let val = 0
    for (let i = 0; i < bytes.length; i++) {
      val = val * 256 + bytes[i]
    }
    if (val > 0) return val
  } catch {
    // fallback below
  }
  return Math.floor(Math.random() * 1_000_000_000_000) + 1
}

// ── Execute Real Polymarket Market Order ──

export interface PlaceMarketOrderParams {
  eoaAddress: string
  safeAddress: string
  provider: EIP1193Provider
  tokenId: string
  side: 'BUY' | 'SELL'
  limitPrice: number // Slippage-buffered price (0.01..0.99)
  sizeShares: number // Shares to buy or sell
  negRisk?: boolean
  orderType?: 'FAK' | 'FOK'
  signatureType?: 0 | 1 | 2 | 3 // 3 = Deposit Wallet (POLY_1271), 2 = Safe, 1 = Magic Proxy, 0 = EOA
}

const POLY_ORDER_TYPE_STR =
  'Order(uint256 salt,address maker,address signer,uint256 tokenId,uint256 makerAmount,uint256 takerAmount,uint8 side,uint8 signatureType,uint256 timestamp,bytes32 metadata,bytes32 builder)'
const POLY_EIP712_DOMAIN_TYPE_STR =
  'EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)'

/**
 * Wraps an EOA's ERC-7739 TypedDataSign signature into the exact envelope verified on-chain
 * by Polymarket Deposit Wallets' EIP-1271 `isValidSignature` (signatureType = 3).
 */
function wrapDepositWalletOrderSignature(
  exchangeDomain: { name: string; version: string; chainId: number; verifyingContract: string },
  order: {
    salt: string
    maker: string
    signer: string
    tokenId: string
    makerAmount: string
    takerAmount: string
    side: number
    signatureType: number
    timestamp: string
    metadata: string
    builder: string
  },
  innerSignature: string,
): string {
  const coder = AbiCoder.defaultAbiCoder()
  const appDomainSeparator = keccak256(
    coder.encode(
      ['bytes32', 'bytes32', 'bytes32', 'uint256', 'address'],
      [
        keccak256(toUtf8Bytes(POLY_EIP712_DOMAIN_TYPE_STR)),
        keccak256(toUtf8Bytes(exchangeDomain.name)),
        keccak256(toUtf8Bytes(exchangeDomain.version)),
        BigInt(exchangeDomain.chainId),
        exchangeDomain.verifyingContract,
      ],
    ),
  )
  const contentsHash = keccak256(
    coder.encode(
      [
        'bytes32',
        'uint256',
        'address',
        'address',
        'uint256',
        'uint256',
        'uint256',
        'uint8',
        'uint8',
        'uint256',
        'bytes32',
        'bytes32',
      ],
      [
        keccak256(toUtf8Bytes(POLY_ORDER_TYPE_STR)),
        BigInt(order.salt),
        order.maker,
        order.signer,
        BigInt(order.tokenId),
        BigInt(order.makerAmount),
        BigInt(order.takerAmount),
        order.side,
        order.signatureType,
        BigInt(order.timestamp),
        order.metadata,
        order.builder,
      ],
    ),
  )
  const orderTypeHex = hexlify(toUtf8Bytes(POLY_ORDER_TYPE_STR))
  const orderTypeLenHex = toBeHex(POLY_ORDER_TYPE_STR.length, 2)
  return concat([
    innerSignature,
    appDomainSeparator,
    contentsHash,
    orderTypeHex,
    orderTypeLenHex,
  ])
}

export interface PlaceOrderResult {
  orderId: string
  status: string
  takingAmount?: string
  makingAmount?: string
  transactionHashes?: string[]
}

export async function placeMarketOrder(
  params: PlaceMarketOrderParams,
): Promise<PlaceOrderResult> {
  if (!POLY_PROXY_BASE) {
    throw new Error(
      'Trading proxy not configured — deploy yuso-proxy to Vercel and set EXPO_PUBLIC_POLY_PROXY_URL in .env.local',
    )
  }

  const signer = getAddress(params.eoaAddress)
  const maker = getAddress(params.safeAddress)

  const [creds, meta] = await Promise.all([
    ensureClobApiCreds(signer, params.provider),
    fetchTokenMeta(params.tokenId, params.negRisk),
  ])

  const { makerAmount, takerAmount } = buildOrderAmounts(
    params.side,
    params.limitPrice,
    params.sizeShares,
    meta.tickSize,
  )

  if (BigInt(makerAmount) <= 0n || BigInt(takerAmount) <= 0n) {
    throw new Error('Order size too small — increase amount')
  }

  const salt = generateSalt()
  const sideNum = params.side === 'BUY' ? 0 : 1
  const isV2Pos = params.tokenId.startsWith('0x') || params.tokenId.startsWith('0X')
  const protocolVersion = isV2Pos ? '3' : '2'
  const verifyingContract = isV2Pos
    ? EXCHANGE_V3
    : meta.negRisk
      ? NEG_RISK_CTF_EXCHANGE
      : CTF_EXCHANGE
  const timestampMs = Date.now().toString()
  const bytes32Zero = '0x0000000000000000000000000000000000000000000000000000000000000000'

  const sigType = params.signatureType ?? 3
  const orderSigner = sigType === 3 ? maker : signer

  // Polymarket V2/V3 Exchange Order (verified against docs.polymarket.com/trading/place-orders.md)
  // signatureType: 3 = DEPOSIT_WALLET (POLY_1271), 2 = GNOSIS_SAFE, 1 = POLY_PROXY, 0 = EOA
  const orderMessage = {
    salt: String(salt),
    maker,
    signer: orderSigner,
    tokenId: params.tokenId,
    makerAmount,
    takerAmount,
    side: sideNum,
    signatureType: sigType,
    timestamp: timestampMs,
    metadata: bytes32Zero,
    builder: bytes32Zero,
  }

  const exchangeDomain = {
    name: 'Polymarket CTF Exchange',
    version: protocolVersion,
    chainId: POLYGON_CHAIN_ID,
    verifyingContract,
  }

  const orderFields = [
    { name: 'salt', type: 'uint256' },
    { name: 'maker', type: 'address' },
    { name: 'signer', type: 'address' },
    { name: 'tokenId', type: 'uint256' },
    { name: 'makerAmount', type: 'uint256' },
    { name: 'takerAmount', type: 'uint256' },
    { name: 'side', type: 'uint8' },
    { name: 'signatureType', type: 'uint8' },
    { name: 'timestamp', type: 'uint256' },
    { name: 'metadata', type: 'bytes32' },
    { name: 'builder', type: 'bytes32' },
  ]

  const typedData =
    sigType === 3
      ? {
          types: {
            EIP712Domain: [
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
              { name: 'chainId', type: 'uint256' },
              { name: 'verifyingContract', type: 'address' },
            ],
            Order: orderFields,
            TypedDataSign: [
              { name: 'contents', type: 'Order' },
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
              { name: 'chainId', type: 'uint256' },
              { name: 'verifyingContract', type: 'address' },
              { name: 'salt', type: 'bytes32' },
            ],
          },
          primaryType: 'TypedDataSign',
          domain: exchangeDomain,
          message: {
            contents: orderMessage,
            name: 'DepositWallet',
            version: '1',
            chainId: POLYGON_CHAIN_ID,
            verifyingContract: maker,
            salt: bytes32Zero,
          },
        }
      : {
          types: {
            EIP712Domain: [
              { name: 'name', type: 'string' },
              { name: 'version', type: 'string' },
              { name: 'chainId', type: 'uint256' },
              { name: 'verifyingContract', type: 'address' },
            ],
            Order: orderFields,
          },
          primaryType: 'Order',
          domain: exchangeDomain,
          message: orderMessage,
        }

  const rawSignature: string = await params.provider.request({
    method: 'eth_signTypedData_v4',
    params: [signer, JSON.stringify(typedData)],
  })
  const signature =
    sigType === 3
      ? wrapDepositWalletOrderSignature(exchangeDomain, orderMessage, rawSignature)
      : rawSignature

  const payload = {
    deferExec: false,
    order: {
      builder: bytes32Zero,
      expiration: '0',
      maker,
      makerAmount,
      metadata: bytes32Zero,
      salt,
      side: params.side,
      signature,
      signatureType: sigType,
      signer: orderSigner,
      takerAmount,
      timestamp: timestampMs,
      tokenId: params.tokenId,
    },
    orderType: params.orderType ?? 'FAK',
    owner: creds.apiKey,
  }

  const body = JSON.stringify(payload)
  const l2Headers = buildL2Headers(creds, 'POST', '/order', body)

  const res = await fetch(`${clobBaseUrl()}/order`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...l2Headers,
    },
    body,
  })

  const text = await res.text()
  let parsed: any = null
  try {
    parsed = JSON.parse(text)
  } catch {
    // keep raw text
  }

  if (!res.ok || parsed?.success === false || parsed?.errorMsg) {
    const rawErr = parsed?.errorMsg || parsed?.error || text || 'Order failed'
    throw new Error(friendlyOrderError(String(rawErr), res.status))
  }

  return {
    orderId: parsed?.orderID || parsed?.id || 'filled',
    status: parsed?.status || 'matched',
    takingAmount: parsed?.takingAmount,
    makingAmount: parsed?.makingAmount,
    transactionHashes: parsed?.transactionsHashes,
  }
}

// ── Live User Positions from Polymarket Data API ──

export interface LivePolymarketPosition {
  asset: string // CLOB tokenId
  conditionId: string
  slug: string
  eventSlug: string
  title: string
  outcome: string
  icon?: string
  size: number
  avgPrice: number
  curPrice: number
  initialValue: number
  currentValue: number
  cashPnl: number
  percentPnl: number
  realizedPnl?: number
  redeemable?: boolean
  negativeRisk?: boolean
  closed?: boolean
}

export async function fetchLiveUserPositions(
  safeAddress: string,
): Promise<LivePolymarketPosition[]> {
  try {
    const res = await fetch(
      `${DATA_API}/positions?user=${encodeURIComponent(safeAddress)}&status=OPEN&limit=100`,
    )
    if (!res.ok) return []
    const json = await res.json()
    const rows = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : []

    return rows
      .map((r: any): LivePolymarketPosition => {
        const size = Number(r.current_size ?? r.size ?? 0)
        const avgPrice = Number(r.avg_price ?? r.avgPrice ?? 0)
        const curPrice = Number(r.current_price ?? r.curPrice ?? avgPrice)
        const initialValue = Number(r.entry_cost_usdc ?? r.initialValue ?? size * avgPrice)
        const currentValue = Number(r.current_value ?? r.currentValue ?? size * curPrice)
        const cashPnl = Number(
          r.unrealized_pnl ?? r.total_pnl ?? r.cashPnl ?? currentValue - initialValue,
        )
        const percentPnl = Number(
          r.percent_pnl ??
            r.percentPnl ??
            (initialValue > 0 ? (cashPnl / initialValue) * 100 : 0),
        )
        const realizedRaw = r.realized_pnl ?? r.realizedPnl
        return {
          asset: String(r.token_id ?? r.asset ?? ''),
          conditionId: String(r.condition_id ?? r.conditionId ?? ''),
          slug: String(r.slug ?? r.event_slug ?? r.eventSlug ?? ''),
          eventSlug: String(r.event_slug ?? r.eventSlug ?? r.slug ?? ''),
          title: String(r.title ?? 'Polymarket position'),
          outcome: String(r.outcome ?? 'Yes'),
          icon: r.icon || undefined,
          size,
          avgPrice,
          curPrice,
          initialValue,
          currentValue,
          cashPnl,
          percentPnl,
          realizedPnl: realizedRaw != null ? Number(realizedRaw) : undefined,
          redeemable: Boolean(r.redeemable),
          negativeRisk: Boolean(r.negative_risk ?? r.negativeRisk),
          closed: false,
        }
      })
      .filter((p: LivePolymarketPosition) => p.size > 0.005)
  } catch {
    return []
  }
}

export async function fetchClosedUserPositions(
  safeAddress: string,
): Promise<LivePolymarketPosition[]> {
  try {
    const res = await fetch(
      `${DATA_API}/positions?user=${encodeURIComponent(safeAddress)}&status=CLOSED&limit=50`,
    )
    if (!res.ok) return []
    const json = await res.json()
    const rows = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : []

    return rows.map((r: any): LivePolymarketPosition => {
      const size = Number(r.total_bought ?? r.totalBought ?? r.current_size ?? r.size ?? 0)
      const avgPrice = Number(r.avg_price ?? r.avgPrice ?? 0)
      const realizedPnl = Number(r.realized_pnl ?? r.total_pnl ?? r.realizedPnl ?? 0)
      const initialValue = Number(r.entry_cost_usdc ?? r.initialValue ?? size * avgPrice)
      const curPrice = Number(r.current_price ?? r.curPrice ?? (realizedPnl >= 0 ? 1 : 0))
      const currentValue = Number(
        r.current_value ?? r.currentValue ?? Math.max(0, initialValue + realizedPnl),
      )
      const percentPnl = Number(
        r.percent_pnl ??
          r.percentPnl ??
          (initialValue > 0 ? (realizedPnl / initialValue) * 100 : 0),
      )
      return {
        asset: String(r.token_id ?? r.asset ?? ''),
        conditionId: String(r.condition_id ?? r.conditionId ?? ''),
        slug: String(r.slug ?? r.event_slug ?? r.eventSlug ?? ''),
        eventSlug: String(r.event_slug ?? r.eventSlug ?? r.slug ?? ''),
        title: String(r.title ?? 'Closed position'),
        outcome: String(r.outcome ?? 'Yes'),
        icon: r.icon || undefined,
        size,
        avgPrice,
        curPrice,
        initialValue,
        currentValue,
        cashPnl: realizedPnl,
        percentPnl,
        realizedPnl,
        closed: true,
      }
    })
  } catch {
    return []
  }
}

export interface LivePolymarketActivity {
  id: string
  type: string // TRADE | SPLIT | MERGE | REDEEM | REWARD | CONVERSION
  side?: string // BUY | SELL
  title: string
  outcome?: string
  slug?: string
  eventSlug?: string
  icon?: string
  usdcSize: number
  size: number
  price: number
  timestamp: number // unix sec
  txHash?: string
}

export async function fetchUserActivity(
  safeAddress: string,
  limit = 25,
): Promise<LivePolymarketActivity[]> {
  try {
    const res = await fetch(
      `${DATA_API}/activity?user=${encodeURIComponent(safeAddress)}&limit=${limit}`,
    )
    if (!res.ok) return []
    const json = await res.json()
    const rows = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : []

    return rows.map((r: any, idx: number): LivePolymarketActivity => {
      const txHash = r.transaction_hash ?? r.transactionHash
      const eventSlug = r.event_slug ?? r.eventSlug ?? r.slug
      return {
        id: `${txHash ?? 'act'}-${r.timestamp ?? idx}-${idx}`,
        type: String(r.type ?? 'TRADE').toUpperCase(),
        side: r.side ? String(r.side).toUpperCase() : undefined,
        title: String(r.title || r.name || 'Polymarket Activity'),
        outcome: r.outcome ? String(r.outcome) : undefined,
        slug: r.slug ? String(r.slug) : undefined,
        eventSlug: eventSlug ? String(eventSlug) : undefined,
        icon: r.icon || undefined,
        usdcSize: Number(r.usdc_size ?? r.usdcSize ?? 0),
        size: Number(r.size ?? 0),
        price: Number(r.price ?? 0),
        timestamp: Number(r.timestamp ?? Math.floor(Date.now() / 1000)),
        txHash: txHash ? String(txHash) : undefined,
      }
    })
  } catch {
    return []
  }
}

// ── Friendly Error Mapping ──

const ERROR_PATTERNS: [RegExp, string][] = [
  [/couldn.?t be fully filled|FOK.*(filled|killed)|FAK/i, 'Not enough liquidity at this price — try a smaller amount'],
  [/insufficient\s*(funds|balance)|not\s*enough\s*(balance|funds|collateral)|balance\s*too\s*low/i, 'Insufficient USDC.e balance in your trading wallet'],
  [/allowance/i, 'Trading approval needed — tap Enable Trading first'],
  [/min(imum)?\s*order\s*size|order\s*size\s*(too\s*small|below)/i, 'Order below Polymarket minimum size ($1 / 5 shares)'],
  [/market\s*(closed|resolved|expired|not\s*active)/i, 'This market is closed for trading'],
  [/trading restricted|restricted in your region|geoblock/i, 'Order blocked by region — make sure yuso-proxy is deployed in EU (arn1)'],
  [/unauthorized|invalid\s*api\s*key/i, 'Trading session expired — tap Enable Trading to reconnect'],
  [/rate\s*limit|too\s*many\s*requests|429/i, 'Too many requests — wait a few seconds and retry'],
  [/invalid\s*signature/i, 'Wallet signature mismatch — retry or re-enable trading'],
  [/no\s*liquidity|empty\s*book/i, 'No active liquidity on the order book right now'],
]

export function friendlyOrderError(raw: string, status?: number): string {
  for (const [re, msg] of ERROR_PATTERNS) {
    if (re.test(raw)) return msg
  }
  if (status === 401) return 'Trading session expired — reconnect in Wallet'
  if (status === 403) return 'Region restricted — check your Vercel EU proxy URL'
  if (status === 429) return 'Rate limited — wait a few seconds'
  if (status && status >= 500) return 'Polymarket is temporarily unavailable'
  return raw.length > 140 ? `${raw.slice(0, 140)}…` : raw
}
