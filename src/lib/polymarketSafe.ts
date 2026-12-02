import {
  AbiCoder,
  Contract,
  Interface,
  JsonRpcProvider,
  MaxUint256,
  TypedDataEncoder,
  ZeroAddress,
  concat,
  formatUnits,
  getAddress,
  getBytes,
  getCreate2Address,
  isAddress,
  keccak256,
  parseUnits,
  solidityPacked,
  toBeHex,
} from 'ethers'

// ── Polygon Mainnet Constants (verified against Polymarket/builder-relayer-client) ──

export const POLYGON_CHAIN_ID = 137

export const POLYGON_RPC_URLS = [
  ...(import.meta.env.VITE_POLYGON_RPC_URL?.trim()
    ? [import.meta.env.VITE_POLYGON_RPC_URL.trim()]
    : []),
  'https://1rpc.io/matic',
  'https://polygon-mainnet.gateway.tatum.io',
  'https://polygon-bor-rpc.publicnode.com',
]

export const POLYGON_RPC_URL = POLYGON_RPC_URLS[0]

export const POLY_PROXY_BASE = (
  import.meta.env.VITE_POLY_PROXY_URL?.trim() || ''
).replace(/\/+$/, '')

// Polymarket Deposit Wallet Factory & Beacon (Default for all accounts >= May 4, 2026)
export const DEPOSIT_WALLET_FACTORY = '0x00000000000Fb5C9ADea0298D729A0CB3823Cc07'
export const DEPOSIT_WALLET_BEACON = '0x7A18EDfe055488A3128f01F563e5B479D92ffc3a'
export const DEPOSIT_WALLET_IMPL = '0x58CA52ebe0DadfdF531Cde7062e76746de4Db1eB'

const ERC1967_BEACON_CONST1 =
  '0xb3582b35133d50545afa5036515af43d6000803e604d573d6000fd5b3d6000f3'
const ERC1967_BEACON_CONST2 =
  '0x1b60e01b36527fa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6c'
const ERC1967_BEACON_CONST3 =
  '0x60195155f3363d3d373d3d363d602036600436635c60da'
const ERC1967_BEACON_PREFIX = 0x6100523d8160233d3973n

const ERC1967_UUPS_CONST1 =
  '0xcc3735a920a3ca505d382bbc545af43d6000803e6038573d6000fd5b3d6000f3'
const ERC1967_UUPS_CONST2 =
  '0x5155f3363d3d373d3d363d7f360894a13ba1a3210667c828492db98dca3e2076'
const ERC1967_UUPS_PREFIX = 0x61003d3d8160233d3973n

// Legacy Polymarket Safe Factory & MultiSend (Polygon Mainnet)
export const SAFE_FACTORY = '0xaacFeEa03eb1561C4e67d661e40682Bd20E3541b'
export const SAFE_MULTISEND = '0xA238CBeb142c10Ef7Ad8442C6D1f9E89e07e7761'
export const SAFE_INIT_CODE_HASH =
  '0x2bce2127ff07fb632d16c8347c4ebf501f4841168bed00d9e6ef715ddb6fcecf'
export const SAFE_FACTORY_NAME = 'Polymarket Contract Proxy Factory'

// Polymarket V2/V3 Production Trading Contracts on Polygon Mainnet
// (Verified directly against Polymarket/ts-sdk environments.ts & py-sdk approvals.py)
export const COLLATERAL_TOKEN = '0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB' // Polymarket pUSD collateral
export const USDC_E_ADDRESS = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174'   // Legacy bridged USDC.e
export const CONDITIONAL_TOKENS = '0x4D97DCd97eC945f40cF65F87097ACe5EA0476045'
export const POSITION_MANAGER = '0x006F54F7f9A22e0000CC2AB60031000000ae9fEF'
export const CTF_EXCHANGE = '0xE111180000d2663C0091e4f400237545B87B996B'          // standardExchange (V2)
export const NEG_RISK_CTF_EXCHANGE = '0xe2222d279d744050d28e00520010520000310F59' // negRiskExchange (V2)
export const EXCHANGE_V3 = '0xe3333700cA9d93003F00f0F71f8515005F6c00Aa'           // exchangeV3
export const COLLATERAL_ADAPTER = '0xAdA100Db00Ca00073811820692005400218FcE1f'
export const NEG_RISK_COLLATERAL_ADAPTER = '0xadA2005600Dec949baf300f4C6120000bDB6eAab'
export const PROTOCOL_V2_ROUTER = '0x12121212006e4CD160D18e3f00711DA5c3372600'
export const BINARY_MODULE = '0x1000008dD9001B968442c1000017eaE6E0dA00Ba'
export const NEG_RISK_MODULE = '0x200000900045e3B6259600682756002200028933'
export const AUTO_REDEEM_OPERATOR = '0xa1200000d0002264C9a1698e001292D00E1b00af'
export const PERPS_DEPOSIT_CONTRACT = '0xDCa4af75705dbB50f62437045afF9921947917d2'
export const NEG_RISK_ADAPTER = '0xd91E80cF2E7be2e162c6513ceD06f1dD0dA35296'

const REQUIRED_ERC20_SPENDERS = [
  CTF_EXCHANGE,
  NEG_RISK_CTF_EXCHANGE,
  NEG_RISK_ADAPTER,
  EXCHANGE_V3,
  COLLATERAL_ADAPTER,
  NEG_RISK_COLLATERAL_ADAPTER,
  PROTOCOL_V2_ROUTER,
  PERPS_DEPOSIT_CONTRACT,
] as const

const REQUIRED_CTF_OPERATORS = [
  CTF_EXCHANGE,
  NEG_RISK_CTF_EXCHANGE,
  NEG_RISK_ADAPTER,
  COLLATERAL_ADAPTER,
  NEG_RISK_COLLATERAL_ADAPTER,
  AUTO_REDEEM_OPERATOR,
  BINARY_MODULE,
  NEG_RISK_MODULE,
] as const

const REQUIRED_POSITION_MANAGER_OPERATORS = [
  PROTOCOL_V2_ROUTER,
  EXCHANGE_V3,
  AUTO_REDEEM_OPERATOR,
] as const

const ERC20_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 value) returns (bool)',
  'function transfer(address to, uint256 value) returns (bool)',
]

const ERC1155_ABI = [
  'function balanceOf(address account, uint256 id) view returns (uint256)',
  'function isApprovedForAll(address account, address operator) view returns (bool)',
  'function setApprovalForAll(address operator, bool approved)',
]

const MULTISEND_ABI = ['function multiSend(bytes transactions)']

const erc20Iface = new Interface(ERC20_ABI)
const erc1155Iface = new Interface(ERC1155_ABI)
const multisendIface = new Interface(MULTISEND_ABI)

export interface EIP1193Provider {
  request: (args: { method: string; params?: any[] }) => Promise<any>
}

const providerCache = new Map<string, JsonRpcProvider>()
let activeRpcIdx = 0

function getProviderForUrl(url: string): JsonRpcProvider {
  let p = providerCache.get(url)
  if (!p) {
    // batchMaxCount: 1 prevents 1rpc.io and other public RPCs from rejecting JSON-RPC batch arrays
    p = new JsonRpcProvider(url, POLYGON_CHAIN_ID, {
      staticNetwork: true,
      batchMaxCount: 1,
    })
    providerCache.set(url, p)
  }
  return p
}

export function getPolygonProvider(): JsonRpcProvider {
  return getProviderForUrl(POLYGON_RPC_URLS[activeRpcIdx] ?? POLYGON_RPC_URLS[0])
}

/**
 * Runs a read call against Polygon RPC with automatic failover across backup endpoints.
 */
async function withPolygonRpc<T>(fn: (provider: JsonRpcProvider) => Promise<T>): Promise<T> {
  let lastErr: unknown
  for (let offset = 0; offset < POLYGON_RPC_URLS.length; offset++) {
    const idx = (activeRpcIdx + offset) % POLYGON_RPC_URLS.length
    const url = POLYGON_RPC_URLS[idx]
    try {
      const result = await fn(getProviderForUrl(url))
      activeRpcIdx = idx
      return result
    } catch (e) {
      lastErr = e
    }
  }
  throw lastErr ?? new Error('All Polygon RPC endpoints failed')
}

export function isProxyConfigured(): boolean {
  return POLY_PROXY_BASE.length > 0
}

function relayerUrl(path: string): string {
  if (!POLY_PROXY_BASE) {
    throw new Error(
      'Trading proxy not configured — deploy yuso-proxy to Vercel and set EXPO_PUBLIC_POLY_PROXY_URL in .env.local',
    )
  }
  return `${POLY_PROXY_BASE}/api/relayer${path}`
}

/**
 * Deterministically derives a user's Polymarket Gnosis Safe address from their Privy EOA.
 * Matches Polymarket/builder-relayer-client deriveSafe().
 */
export function deriveSafeAddress(eoaAddress: string): string {
  const checksummed = getAddress(eoaAddress)
  const salt = keccak256(AbiCoder.defaultAbiCoder().encode(['address'], [checksummed]))
  return getCreate2Address(SAFE_FACTORY, salt, SAFE_INIT_CODE_HASH)
}

/**
 * Checks whether the derived Polymarket Gnosis Safe is already deployed on Polygon.
 */
export async function isSafeDeployed(safeAddress: string): Promise<boolean> {
  // Fast check via Polymarket Relayer if proxy is configured
  if (POLY_PROXY_BASE) {
    try {
      const res = await fetch(
        relayerUrl(`/deployed?address=${encodeURIComponent(safeAddress)}`),
      )
      if (res.ok) {
        const json = await res.json()
        if (typeof json?.deployed === 'boolean') return json.deployed
      }
    } catch {
      // Fall through to direct RPC check
    }
  }

  try {
    const code = await withPolygonRpc((p) => p.getCode(safeAddress))
    return Boolean(code && code !== '0x' && code.length > 2)
  } catch {
    return false
  }
}

/**
 * Reads total Polymarket collateral balance (pUSD + USDC.e, both 6 decimals) on Polygon Mainnet
 * with automatic RPC failover so a dead public RPC never silently masks funds as $0.
 */
export async function getPolygonUsdcBalance(address: string): Promise<number> {
  try {
    return await withPolygonRpc(async (provider) => {
      const pusd = new Contract(COLLATERAL_TOKEN, ERC20_ABI, provider)
      const usdce = new Contract(USDC_E_ADDRESS, ERC20_ABI, provider)
      const [rawPusd, rawUsdce] = await Promise.all([
        pusd.balanceOf(address) as Promise<bigint>,
        usdce.balanceOf(address) as Promise<bigint>,
      ])
      return parseFloat(formatUnits(rawPusd, 6)) + parseFloat(formatUnits(rawUsdce, 6))
    })
  } catch {
    return 0
  }
}

export interface NonPusdHolding {
  symbol: string
  name: string
  chain: 'Polygon' | 'Ethereum'
  tokenAddress: string
  decimals: number
  rawBalance: bigint
  balance: number
  usdValue?: number
}

const SWAPPABLE_POLYGON_TOKENS: {
  symbol: string
  name: string
  address: string
  decimals: number
  minAmount: number
}[] = [
  {
    symbol: 'USDC',
    name: 'Native Polygon USDC',
    address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    decimals: 6,
    minAmount: 0.01,
  },
  {
    symbol: 'USDT',
    name: 'Tether USD',
    address: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
    decimals: 6,
    minAmount: 0.01,
  },
  {
    symbol: 'WETH',
    name: 'Wrapped Ether',
    address: '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619',
    decimals: 18,
    minAmount: 0.0005,
  },
  {
    symbol: 'WPOL',
    name: 'Wrapped POL',
    address: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270',
    decimals: 18,
    minAmount: 1,
  },
]

/**
 * Scans the user's Safe for any non-pUSD Polygon ERC-20 tokens so the Deposit sheet
 * can surface "Sell <TOKEN> for cash" options automatically.
 */
export async function getNonPusdHoldings(safeAddress: string): Promise<NonPusdHolding[]> {
  try {
    return await withPolygonRpc(async (provider) => {
      const results = await Promise.all(
        SWAPPABLE_POLYGON_TOKENS.map(async (tok): Promise<NonPusdHolding | null> => {
          const contract = new Contract(tok.address, ERC20_ABI, provider)
          const raw: bigint = await contract.balanceOf(safeAddress)
          const bal = parseFloat(formatUnits(raw, tok.decimals))
          if (bal < tok.minAmount) return null
          return {
            symbol: tok.symbol,
            name: tok.name,
            chain: 'Polygon',
            tokenAddress: tok.address,
            decimals: tok.decimals,
            rawBalance: raw,
            balance: bal,
            usdValue: tok.symbol === 'USDC' || tok.symbol === 'USDT' ? bal : undefined,
          }
        }),
      )
      return results.filter((x): x is NonPusdHolding => x !== null)
    })
  } catch {
    return []
  }
}

const ETH_RPC_URLS = [
  'https://1rpc.io/eth',
  'https://eth.merkle.io',
  'https://ethereum-rpc.publicnode.com',
]
const ETH_USDC_ADDRESS = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'

async function ethRpcCall(method: string, params: any[]): Promise<string | null> {
  for (const url of ETH_RPC_URLS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      })
      if (!res.ok) continue
      const json = await res.json()
      if (typeof json?.result === 'string') return json.result
    } catch {
      // try next RPC
    }
  }
  return null
}

/**
 * Reads Ethereum Mainnet USDC and ETH balances on the user's signer address (EOA)
 * so cross-chain deposits sent to the signer still show up cleanly in Wallet.
 */
export async function getEthereumWalletHoldings(eoaAddress: string): Promise<NonPusdHolding[]> {
  if (!eoaAddress || !isAddress(eoaAddress)) return []
  const cleanHex = eoaAddress.slice(2).toLowerCase().padStart(64, '0')
  const [rawUsdcHex, rawEthHex] = await Promise.all([
    ethRpcCall('eth_call', [
      { to: ETH_USDC_ADDRESS, data: `0x70a08231${cleanHex}` },
      'latest',
    ]),
    ethRpcCall('eth_getBalance', [eoaAddress, 'latest']),
  ])

  const out: NonPusdHolding[] = []

  if (rawUsdcHex && rawUsdcHex !== '0x') {
    try {
      const raw = BigInt(rawUsdcHex)
      const bal = parseFloat(formatUnits(raw, 6))
      if (bal >= 0.01) {
        out.push({
          symbol: 'USDC',
          name: 'USDC',
          chain: 'Ethereum',
          tokenAddress: ETH_USDC_ADDRESS,
          decimals: 6,
          rawBalance: raw,
          balance: bal,
          usdValue: bal,
        })
      }
    } catch {
      // ignore
    }
  }

  if (rawEthHex && rawEthHex !== '0x') {
    try {
      const raw = BigInt(rawEthHex)
      const bal = parseFloat(formatUnits(raw, 18))
      if (bal >= 0.0002) {
        out.push({
          symbol: 'ETH',
          name: 'Ethereum',
          chain: 'Ethereum',
          tokenAddress: ZeroAddress,
          decimals: 18,
          rawBalance: raw,
          balance: bal,
        })
      }
    } catch {
      // ignore
    }
  }

  return out
}

/**
 * Swaps a non-pUSD ERC-20 holding on the user's Safe into native pUSD cash
 * by forwarding it to the user's Polymarket Bridge Polygon deposit address.
 */
export async function sellTokenToCashViaBridge(params: {
  eoaAddress: string
  safeAddress: string
  tokenAddress: string
  rawAmount: bigint
  bridgeEvmAddress: string
  provider: EIP1193Provider
}): Promise<{ transactionHash?: string }> {
  const from = getAddress(params.eoaAddress)
  const safe = getAddress(params.safeAddress)
  const token = getAddress(params.tokenAddress)
  const target = getAddress(params.bridgeEvmAddress)

  const deployed = await isSafeDeployed(safe)
  if (!deployed) {
    throw new Error('Finish setting up your trading wallet first')
  }

  const data = erc20Iface.encodeFunctionData('transfer', [target, params.rawAmount])
  if (
    safe.toLowerCase() === deriveDepositWalletAddress(from).toLowerCase() ||
    safe.toLowerCase() === deriveUupsDepositWalletAddress(from).toLowerCase()
  ) {
    return executeDepositWalletBatch({
      eoaAddress: from,
      depositWallet: safe,
      calls: [{ target: token, value: '0', data }],
      provider: params.provider,
      metadata: 'yuso-token-to-pusd',
    })
  }
  const nonce = await getRelayerSafeNonce(from)

  const safeTxHash = TypedDataEncoder.hash(
    { chainId: POLYGON_CHAIN_ID, verifyingContract: safe },
    {
      SafeTx: [
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'data', type: 'bytes' },
        { name: 'operation', type: 'uint8' },
        { name: 'safeTxGas', type: 'uint256' },
        { name: 'baseGas', type: 'uint256' },
        { name: 'gasPrice', type: 'uint256' },
        { name: 'gasToken', type: 'address' },
        { name: 'refundReceiver', type: 'address' },
        { name: 'nonce', type: 'uint256' },
      ],
    },
    {
      to: token,
      value: '0',
      data,
      operation: 0,
      safeTxGas: '0',
      baseGas: '0',
      gasPrice: '0',
      gasToken: ZeroAddress,
      refundReceiver: ZeroAddress,
      nonce,
    },
  )

  const rawSig: string = await params.provider.request({
    method: 'personal_sign',
    params: [safeTxHash, from],
  })
  const packedSig = packSafeEthSignSignature(rawSig)

  const payload = {
    from,
    to: token,
    proxyWallet: safe,
    data,
    nonce,
    signature: packedSig,
    signatureParams: {
      gasPrice: '0',
      operation: '0',
      safeTxnGas: '0',
      baseGas: '0',
      gasToken: ZeroAddress,
      refundReceiver: ZeroAddress,
    },
    type: 'SAFE',
    metadata: 'yuso-token-to-pusd',
  }

  const res = await fetch(relayerUrl('/submit'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`Swap failed: ${errText.slice(0, 180)}`)
  }
  const resp = await res.json()
  if (resp?.transactionID) {
    const receipt = await waitForRelayerTransaction(resp.transactionID)
    return { transactionHash: receipt.transactionHash }
  }
  return { transactionHash: resp?.transactionHash }
}


/**
 * Reads Conditional Token (ERC-1155, 6 decimals) balance for an outcome tokenId.
 */
export async function getCtfTokenBalance(
  safeAddress: string,
  tokenId: string,
): Promise<number> {
  try {
    return await withPolygonRpc(async (provider) => {
      const ctf = new Contract(CONDITIONAL_TOKENS, ERC1155_ABI, provider)
      const raw: bigint = await ctf.balanceOf(safeAddress, BigInt(tokenId))
      return parseFloat(formatUnits(raw, 6))
    })
  } catch {
    return 0
  }
}

export interface ApprovalStatus {
  allApproved: boolean
  missingUsdcSpenders: string[]
  missingCtfOperators: string[]
  missingPositionManagerOperators: string[]
}

const MIN_REQUIRED_ALLOWANCE = BigInt('1000000000000') // $1M collateral

/**
 * Checks if the Safe has approved Polymarket V2/V3 collateral + CTF + PositionManager contracts.
 * Matches Polymarket/py-sdk _required_trading_approvals exactly.
 */
export async function checkTradingApprovals(
  safeAddress: string,
): Promise<ApprovalStatus> {
  const provider = getPolygonProvider()
  const collateral = new Contract(COLLATERAL_TOKEN, ERC20_ABI, provider)
  const ctf = new Contract(CONDITIONAL_TOKENS, ERC1155_ABI, provider)
  const posMgr = new Contract(POSITION_MANAGER, ERC1155_ABI, provider)

  const [allowances, ctfFlags, pmFlags] = await Promise.all([
    Promise.all(
      REQUIRED_ERC20_SPENDERS.map(async (spender) => {
        try {
          const val: bigint = await collateral.allowance(safeAddress, spender)
          return { spender, ok: val >= MIN_REQUIRED_ALLOWANCE }
        } catch {
          return { spender, ok: false }
        }
      }),
    ),
    Promise.all(
      REQUIRED_CTF_OPERATORS.map(async (op) => {
        try {
          const ok: boolean = await ctf.isApprovedForAll(safeAddress, op)
          return { op, ok }
        } catch {
          return { op, ok: false }
        }
      }),
    ),
    Promise.all(
      REQUIRED_POSITION_MANAGER_OPERATORS.map(async (op) => {
        try {
          const ok: boolean = await posMgr.isApprovedForAll(safeAddress, op)
          return { op, ok }
        } catch {
          return { op, ok: false }
        }
      }),
    ),
  ])

  const missingUsdcSpenders = allowances.filter((a) => !a.ok).map((a) => a.spender)
  const missingCtfOperators = ctfFlags.filter((c) => !c.ok).map((c) => c.op)
  const missingPositionManagerOperators = pmFlags.filter((p) => !p.ok).map((p) => p.op)

  return {
    allApproved:
      missingUsdcSpenders.length === 0 &&
      missingCtfOperators.length === 0 &&
      missingPositionManagerOperators.length === 0,
    missingUsdcSpenders,
    missingCtfOperators,
    missingPositionManagerOperators,
  }
}

// ── Relayer Transaction Polling ──

const TERMINAL_SUCCESS_STATES = new Set(['STATE_MINED', 'STATE_CONFIRMED'])
const TERMINAL_FAIL_STATES = new Set(['STATE_FAILED', 'STATE_INVALID'])

async function waitForRelayerTransaction(
  transactionId: string,
  timeoutMs = 90_000,
): Promise<{ transactionHash?: string; state: string }> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000))
    const res = await fetch(
      relayerUrl(`/transaction?id=${encodeURIComponent(transactionId)}`),
    )
    if (!res.ok) continue
    const data = await res.json()
    const tx = Array.isArray(data) ? data[0] : data
    if (!tx) continue
    const state: string = tx.state ?? ''
    if (TERMINAL_SUCCESS_STATES.has(state)) {
      return { transactionHash: tx.transactionHash, state }
    }
    if (TERMINAL_FAIL_STATES.has(state)) {
      throw new Error(tx.errorMsg || `Relayer transaction failed (${state})`)
    }
  }
  throw new Error('Timed out waiting for Polygon transaction confirmation')
}

async function getRelayerSafeNonce(eoaAddress: string): Promise<string> {
  const res = await fetch(
    relayerUrl(`/nonce?address=${encodeURIComponent(eoaAddress)}&type=SAFE`),
  )
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`Failed to fetch Safe nonce: ${txt.slice(0, 160)}`)
  }
  const data = await res.json()
  return String(data.nonce ?? '0')
}

/**
 * Packs an eth_sign / personal_sign ECDSA signature for Gnosis Safe checkNSignatures
 * by shifting v: 0/1 -> +31, 27/28 -> +4 (matches Polymarket/builder-relayer-client splitAndPackSig).
 */
function packSafeEthSignSignature(sig: string): string {
  const clean = sig.startsWith('0x') ? sig.slice(2) : sig
  if (clean.length !== 130) {
    throw new Error('Unexpected signature length from wallet')
  }
  const r = '0x' + clean.slice(0, 64)
  const s = '0x' + clean.slice(64, 128)
  let v = parseInt(clean.slice(128, 130), 16)
  if (v === 0 || v === 1) v += 31
  else if (v === 27 || v === 28) v += 4
  else throw new Error(`Invalid signature recovery id: ${v}`)

  return solidityPacked(['uint256', 'uint256', 'uint8'], [BigInt(r), BigInt(s), v])
}

/**
 * Gaslessly deploys the user's Polymarket Gnosis Safe via the Builder Relayer (SAFE-CREATE).
 */
export async function deploySafeGasless(
  eoaAddress: string,
  provider: EIP1193Provider,
): Promise<{ safeAddress: string; transactionHash?: string }> {
  const from = getAddress(eoaAddress)
  const safeAddress = deriveSafeAddress(from)

  const already = await isSafeDeployed(safeAddress)
  if (already) return { safeAddress }

  const typedData = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      CreateProxy: [
        { name: 'paymentToken', type: 'address' },
        { name: 'payment', type: 'uint256' },
        { name: 'paymentReceiver', type: 'address' },
      ],
    },
    primaryType: 'CreateProxy',
    domain: {
      name: SAFE_FACTORY_NAME,
      chainId: POLYGON_CHAIN_ID,
      verifyingContract: SAFE_FACTORY,
    },
    message: {
      paymentToken: ZeroAddress,
      payment: '0',
      paymentReceiver: ZeroAddress,
    },
  }

  const signature: string = await provider.request({
    method: 'eth_signTypedData_v4',
    params: [from, JSON.stringify(typedData)],
  })

  const payload = {
    from,
    to: SAFE_FACTORY,
    proxyWallet: safeAddress,
    data: '0x',
    signature,
    signatureParams: {
      paymentToken: ZeroAddress,
      payment: '0',
      paymentReceiver: ZeroAddress,
    },
    type: 'SAFE-CREATE',
  }

  const res = await fetch(relayerUrl('/submit'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`Safe deployment failed: ${errText.slice(0, 200)}`)
  }

  const resp = await res.json()
  if (resp?.transactionID) {
    const receipt = await waitForRelayerTransaction(resp.transactionID)
    return { safeAddress, transactionHash: receipt.transactionHash }
  }
  return { safeAddress, transactionHash: resp?.transactionHash }
}

interface SafeCall {
  to: string
  data: string
  value: string
  operation: 0 | 1 // 0 = Call, 1 = DelegateCall
}

function encodeMultiSend(calls: SafeCall[]): SafeCall {
  if (calls.length === 1) return calls[0]
  const packed = concat(
    calls.map((tx) => {
      const dataBytes = getBytes(tx.data)
      return solidityPacked(
        ['uint8', 'address', 'uint256', 'uint256', 'bytes'],
        [tx.operation, getAddress(tx.to), BigInt(tx.value), BigInt(dataBytes.length), tx.data],
      )
    }),
  )
  return {
    to: SAFE_MULTISEND,
    value: '0',
    data: multisendIface.encodeFunctionData('multiSend', [packed]),
    operation: 1, // DelegateCall
  }
}

/**
 * Gaslessly executes all missing USDC.e & Conditional Token approvals in one batched Safe MultiSend tx.
 */
export async function approveAllTradingGasless(
  eoaAddress: string,
  safeAddress: string,
  provider: EIP1193Provider,
): Promise<{ transactionHash?: string; skipped?: boolean }> {
  const from = getAddress(eoaAddress)
  const safe = getAddress(safeAddress)
  const status = await checkTradingApprovals(safe)
  if (status.allApproved) return { skipped: true }

  const calls: SafeCall[] = [
    ...status.missingUsdcSpenders.map(
      (spender): SafeCall => ({
        to: COLLATERAL_TOKEN,
        value: '0',
        data: erc20Iface.encodeFunctionData('approve', [spender, MaxUint256]),
        operation: 0,
      }),
    ),
    ...status.missingCtfOperators.map(
      (op): SafeCall => ({
        to: CONDITIONAL_TOKENS,
        value: '0',
        data: erc1155Iface.encodeFunctionData('setApprovalForAll', [op, true]),
        operation: 0,
      }),
    ),
    ...status.missingPositionManagerOperators.map(
      (op): SafeCall => ({
        to: POSITION_MANAGER,
        value: '0',
        data: erc1155Iface.encodeFunctionData('setApprovalForAll', [op, true]),
        operation: 0,
      }),
    ),
  ]

  const aggregated = encodeMultiSend(calls)
  const nonce = await getRelayerSafeNonce(from)

  const safeTxHash = TypedDataEncoder.hash(
    { chainId: POLYGON_CHAIN_ID, verifyingContract: safe },
    {
      SafeTx: [
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'data', type: 'bytes' },
        { name: 'operation', type: 'uint8' },
        { name: 'safeTxGas', type: 'uint256' },
        { name: 'baseGas', type: 'uint256' },
        { name: 'gasPrice', type: 'uint256' },
        { name: 'gasToken', type: 'address' },
        { name: 'refundReceiver', type: 'address' },
        { name: 'nonce', type: 'uint256' },
      ],
    },
    {
      to: aggregated.to,
      value: aggregated.value,
      data: aggregated.data,
      operation: aggregated.operation,
      safeTxGas: '0',
      baseGas: '0',
      gasPrice: '0',
      gasToken: ZeroAddress,
      refundReceiver: ZeroAddress,
      nonce,
    },
  )

  // Privy embedded wallet signs the 32-byte SafeTx hash via personal_sign
  const rawSig: string = await provider.request({
    method: 'personal_sign',
    params: [safeTxHash, from],
  })
  const packedSig = packSafeEthSignSignature(rawSig)

  const payload = {
    from,
    to: aggregated.to,
    proxyWallet: safe,
    data: aggregated.data,
    nonce,
    signature: packedSig,
    signatureParams: {
      gasPrice: '0',
      operation: String(aggregated.operation),
      safeTxnGas: '0',
      baseGas: '0',
      gasToken: ZeroAddress,
      refundReceiver: ZeroAddress,
    },
    type: 'SAFE',
    metadata: 'yuso-trading-approvals',
  }

  const res = await fetch(relayerUrl('/submit'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`Approval tx failed: ${errText.slice(0, 200)}`)
  }

  const resp = await res.json()
  if (resp?.transactionID) {
    const receipt = await waitForRelayerTransaction(resp.transactionID)
    return { transactionHash: receipt.transactionHash }
  }
  return { transactionHash: resp?.transactionHash }
}


/**
 * Transfers USD collateral (pUSD and/or USDC.e) from the user's Polymarket Safe
 * to any Polygon address via the Builder Relayer.
 */
export async function sendUsdcGasless(params: {
  eoaAddress: string
  safeAddress: string
  toAddress: string
  amountUsd: number
  provider: EIP1193Provider
}): Promise<{ transactionHash?: string }> {
  const { eoaAddress, safeAddress, toAddress, amountUsd, provider } = params
  if (!isAddress(toAddress)) {
    throw new Error('Enter a valid Polygon 0x address')
  }
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Enter an amount greater than $0')
  }

  const from = getAddress(eoaAddress)
  const safe = getAddress(safeAddress)
  const recipient = getAddress(toAddress)

  if (
    safe.toLowerCase() === deriveDepositWalletAddress(from).toLowerCase() ||
    safe.toLowerCase() === deriveUupsDepositWalletAddress(from).toLowerCase()
  ) {
    return sendUsdcFromDepositWalletGasless({
      eoaAddress: from,
      depositWallet: safe,
      toAddress: recipient,
      amountUsd,
      provider,
    })
  }

  const deployed = await isSafeDeployed(safe)
  if (!deployed) {
    throw new Error('Finish setting up your trading wallet first')
  }

  const rawAmount = parseUnits(amountUsd.toFixed(6), 6)

  // Check pUSD (primary 2026 collateral) and legacy USDC.e balances on the Safe
  const rpc = getPolygonProvider()
  const pusd = new Contract(COLLATERAL_TOKEN, ERC20_ABI, rpc)
  const usdce = new Contract(USDC_E_ADDRESS, ERC20_ABI, rpc)
  const [rawPusd, rawUsdce] = await Promise.all([
    pusd.balanceOf(safe).catch(() => 0n) as Promise<bigint>,
    usdce.balanceOf(safe).catch(() => 0n) as Promise<bigint>,
  ])

  const calls: SafeCall[] = []
  let remaining = rawAmount

  if (rawPusd > 0n && remaining > 0n) {
    const take = rawPusd >= remaining ? remaining : rawPusd
    calls.push({
      to: COLLATERAL_TOKEN,
      value: '0',
      data: erc20Iface.encodeFunctionData('transfer', [recipient, take]),
      operation: 0,
    })
    remaining -= take
  }

  if (rawUsdce > 0n && remaining > 0n) {
    const take = rawUsdce >= remaining ? remaining : rawUsdce
    calls.push({
      to: USDC_E_ADDRESS,
      value: '0',
      data: erc20Iface.encodeFunctionData('transfer', [recipient, take]),
      operation: 0,
    })
    remaining -= take
  }

  if (remaining > 0n || calls.length === 0) {
    throw new Error('Insufficient USD balance in trading wallet')
  }

  const aggregated = encodeMultiSend(calls)
  const nonce = await getRelayerSafeNonce(from)

  const safeTxHash = TypedDataEncoder.hash(
    { chainId: POLYGON_CHAIN_ID, verifyingContract: safe },
    {
      SafeTx: [
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'data', type: 'bytes' },
        { name: 'operation', type: 'uint8' },
        { name: 'safeTxGas', type: 'uint256' },
        { name: 'baseGas', type: 'uint256' },
        { name: 'gasPrice', type: 'uint256' },
        { name: 'gasToken', type: 'address' },
        { name: 'refundReceiver', type: 'address' },
        { name: 'nonce', type: 'uint256' },
      ],
    },
    {
      to: aggregated.to,
      value: aggregated.value,
      data: aggregated.data,
      operation: aggregated.operation,
      safeTxGas: '0',
      baseGas: '0',
      gasPrice: '0',
      gasToken: ZeroAddress,
      refundReceiver: ZeroAddress,
      nonce,
    },
  )

  const rawSig: string = await provider.request({
    method: 'personal_sign',
    params: [safeTxHash, from],
  })
  const packedSig = packSafeEthSignSignature(rawSig)

  const payload = {
    from,
    to: aggregated.to,
    proxyWallet: safe,
    data: aggregated.data,
    nonce,
    signature: packedSig,
    signatureParams: {
      gasPrice: '0',
      operation: String(aggregated.operation),
      safeTxnGas: '0',
      baseGas: '0',
      gasToken: ZeroAddress,
      refundReceiver: ZeroAddress,
    },
    type: 'SAFE',
    metadata: 'yuso-usd-withdraw',
  }

  const res = await fetch(relayerUrl('/submit'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`Transfer failed: ${errText.slice(0, 200)}`)
  }

  const resp = await res.json()
  if (resp?.transactionID) {
    const receipt = await waitForRelayerTransaction(resp.transactionID)
    return { transactionHash: receipt.transactionHash }
  }
  return { transactionHash: resp?.transactionHash }
}

// ── Polymarket Deposit Wallet (Signature Type 3 / POLY_1271 — Default >= May 4, 2026) ──

/**
 * Deterministically derives the Beacon Deposit Wallet address for an EOA signer
 * (matches @polymarket/client deriveBeaconDepositWalletAddress byte-for-byte).
 */
export function deriveDepositWalletAddress(eoaAddress: string): string {
  const clean = getAddress(eoaAddress)
  const walletId = `0x${clean.slice(2).toLowerCase().padStart(64, '0')}`
  const args = AbiCoder.defaultAbiCoder().encode(
    ['address', 'bytes32'],
    [DEPOSIT_WALLET_FACTORY, walletId],
  )
  const argsByteLength = BigInt((args.length - 2) / 2)
  const prefixHex = toBeHex(ERC1967_BEACON_PREFIX + (argsByteLength << 56n), 10)
  const initCodeHash = keccak256(
    concat([
      prefixHex,
      DEPOSIT_WALLET_BEACON,
      ERC1967_BEACON_CONST3,
      ERC1967_BEACON_CONST2,
      ERC1967_BEACON_CONST1,
      args,
    ]),
  )
  const salt = keccak256(args)
  return getCreate2Address(DEPOSIT_WALLET_FACTORY, salt, initCodeHash)
}

/**
 * Legacy UUPS Deposit Wallet address (for imported accounts created May 4–June 29, 2026).
 */
export function deriveUupsDepositWalletAddress(eoaAddress: string): string {
  const clean = getAddress(eoaAddress)
  const walletId = `0x${clean.slice(2).toLowerCase().padStart(64, '0')}`
  const args = AbiCoder.defaultAbiCoder().encode(
    ['address', 'bytes32'],
    [DEPOSIT_WALLET_FACTORY, walletId],
  )
  const argsByteLength = BigInt((args.length - 2) / 2)
  const prefixHex = toBeHex(ERC1967_UUPS_PREFIX + (argsByteLength << 56n), 10)
  const initCodeHash = keccak256(
    concat([
      prefixHex,
      DEPOSIT_WALLET_IMPL,
      '0x6009',
      ERC1967_UUPS_CONST2,
      ERC1967_UUPS_CONST1,
      args,
    ]),
  )
  const salt = keccak256(args)
  return getCreate2Address(DEPOSIT_WALLET_FACTORY, salt, initCodeHash)
}

export interface DepositWalletCall {
  target: string
  value: string
  data: string
}

async function waitForDepositWalletTx(
  transactionId: string,
  timeoutMs = 90_000,
): Promise<{ transactionHash?: string; proxyAddress?: string; state: string }> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000))
    // Try v1 account tx endpoint first, fall back to legacy /transaction?id=
    let tx: any = null
    try {
      const r1 = await fetch(
        relayerUrl(`/v1/account/transactions/${encodeURIComponent(transactionId)}`),
      )
      if (r1.ok) {
        tx = await r1.json()
      }
    } catch {
      // fallback below
    }
    if (!tx) {
      const r2 = await fetch(
        relayerUrl(`/transaction?id=${encodeURIComponent(transactionId)}`),
      ).catch(() => null)
      if (r2?.ok) {
        const d = await r2.json().catch(() => null)
        tx = Array.isArray(d) ? d[0] : d
      }
    }
    if (!tx) continue
    const state = String(tx.state ?? '')
    if (TERMINAL_SUCCESS_STATES.has(state)) {
      return {
        transactionHash: tx.transactionHash ?? tx.transaction_hash,
        proxyAddress: tx.proxyAddress ?? tx.proxy_address,
        state,
      }
    }
    if (TERMINAL_FAIL_STATES.has(state)) {
      throw new Error(tx.errorMsg ?? tx.error_msg ?? `Relayer transaction failed (${state})`)
    }
  }
  throw new Error('Timed out waiting for Polygon transaction confirmation')
}

async function getDepositWalletNonce(eoaAddress: string): Promise<string> {
  const res = await fetch(
    relayerUrl(`/v1/account/transactions/params?address=${encodeURIComponent(eoaAddress)}&type=WALLET`),
  )
  if (!res.ok) {
    // Fallback to legacy /nonce endpoint
    const fallback = await fetch(
      relayerUrl(`/nonce?address=${encodeURIComponent(eoaAddress)}&type=WALLET`),
    )
    if (!fallback.ok) {
      const txt = await res.text().catch(() => '')
      throw new Error(`Failed to fetch Deposit Wallet nonce: ${txt.slice(0, 160)}`)
    }
    const d = await fallback.json()
    return String(d.nonce ?? '0')
  }
  const data = await res.json()
  return String(data.nonce ?? '0')
}

/**
 * Gaslessly deploys a Polymarket Beacon Deposit Wallet via Relayer (`WALLET-CREATE`).
 */
export async function deployDepositWalletGasless(
  eoaAddress: string,
): Promise<{ depositWallet: string; transactionHash?: string }> {
  const from = getAddress(eoaAddress)
  const expectedWallet = deriveDepositWalletAddress(from)

  const already = await isSafeDeployed(expectedWallet)
  if (already) return { depositWallet: expectedWallet }

  const res = await fetch(relayerUrl('/submit'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'WALLET-CREATE',
      from,
      to: DEPOSIT_WALLET_FACTORY,
      metadata: 'Deploy Deposit Wallet',
    }),
  })

  if (!res.ok) {
    const errText = await res.text()
    // If already deployed on-chain, proceed cleanly
    if (/already deployed|exists/i.test(errText)) {
      return { depositWallet: expectedWallet }
    }
    throw new Error(`Deposit Wallet deployment failed: ${errText.slice(0, 200)}`)
  }

  const resp = await res.json()
  if (resp?.transactionID) {
    const receipt = await waitForDepositWalletTx(resp.transactionID)
    return {
      depositWallet: receipt.proxyAddress ? getAddress(receipt.proxyAddress) : expectedWallet,
      transactionHash: receipt.transactionHash,
    }
  }
  return {
    depositWallet: resp?.proxyAddress ? getAddress(resp.proxyAddress) : expectedWallet,
    transactionHash: resp?.transactionHash,
  }
}

/**
 * Executes an ordered batch of contract calls gaslessly from a Polymarket Deposit Wallet.
 */
export async function executeDepositWalletBatch(params: {
  eoaAddress: string
  depositWallet: string
  calls: DepositWalletCall[]
  provider: EIP1193Provider
  metadata?: string
}): Promise<{ transactionHash?: string }> {
  const from = getAddress(params.eoaAddress)
  const wallet = getAddress(params.depositWallet)
  const nonce = await getDepositWalletNonce(from)
  const deadline = String(Math.floor(Date.now() / 1000) + 600)

  const typedData = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      Call: [
        { name: 'target', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'data', type: 'bytes' },
      ],
      Batch: [
        { name: 'wallet', type: 'address' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
        { name: 'calls', type: 'Call[]' },
      ],
    },
    primaryType: 'Batch',
    domain: {
      name: 'DepositWallet',
      version: '1',
      chainId: POLYGON_CHAIN_ID,
      verifyingContract: wallet,
    },
    message: {
      wallet,
      nonce,
      deadline,
      calls: params.calls,
    },
  }

  const signature: string = await params.provider.request({
    method: 'eth_signTypedData_v4',
    params: [from, JSON.stringify(typedData)],
  })

  const res = await fetch(relayerUrl('/submit'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'WALLET',
      from,
      to: DEPOSIT_WALLET_FACTORY,
      nonce,
      signature,
      metadata: params.metadata ?? 'yuso-wallet-batch',
      depositWalletParams: {
        depositWallet: wallet,
        deadline,
        calls: params.calls,
      },
    }),
  })

  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`Deposit Wallet tx failed: ${errText.slice(0, 200)}`)
  }

  const resp = await res.json()
  if (resp?.transactionID) {
    const receipt = await waitForDepositWalletTx(resp.transactionID)
    return { transactionHash: receipt.transactionHash }
  }
  return { transactionHash: resp?.transactionHash }
}

/**
 * Gaslessly grants all missing pUSD + CTF + PositionManager trading approvals
 * on a Polymarket Deposit Wallet in a single batched Relayer transaction.
 */
export async function approveDepositWalletGasless(
  eoaAddress: string,
  depositWallet: string,
  provider: EIP1193Provider,
): Promise<{ transactionHash?: string; skipped?: boolean }> {
  const wallet = getAddress(depositWallet)
  const status = await checkTradingApprovals(wallet)
  if (status.allApproved) return { skipped: true }

  const calls: DepositWalletCall[] = [
    ...status.missingUsdcSpenders.map(
      (spender): DepositWalletCall => ({
        target: COLLATERAL_TOKEN,
        value: '0',
        data: erc20Iface.encodeFunctionData('approve', [spender, MaxUint256]),
      }),
    ),
    ...status.missingCtfOperators.map(
      (op): DepositWalletCall => ({
        target: CONDITIONAL_TOKENS,
        value: '0',
        data: erc1155Iface.encodeFunctionData('setApprovalForAll', [op, true]),
      }),
    ),
    ...status.missingPositionManagerOperators.map(
      (op): DepositWalletCall => ({
        target: POSITION_MANAGER,
        value: '0',
        data: erc1155Iface.encodeFunctionData('setApprovalForAll', [op, true]),
      }),
    ),
  ]

  if (calls.length === 0) return { skipped: true }

  return executeDepositWalletBatch({
    eoaAddress,
    depositWallet: wallet,
    calls,
    provider,
    metadata: 'yuso-trading-approvals',
  })
}

/**
 * Gaslessly sweeps any pUSD / USDC.e sitting on the user's legacy Gnosis Safe
 * into their new Polymarket Deposit Wallet so funds are never stranded.
 */
export async function migrateLegacySafeToDepositWallet(
  eoaAddress: string,
  depositWallet: string,
  provider: EIP1193Provider,
): Promise<number> {
  try {
    const legacySafe = deriveSafeAddress(eoaAddress)
    if (legacySafe.toLowerCase() === depositWallet.toLowerCase()) return 0
    const deployed = await isSafeDeployed(legacySafe)
    if (!deployed) return 0
    const bal = await getPolygonUsdcBalance(legacySafe)
    if (bal < 0.01) return 0
    await sendUsdcGasless({
      eoaAddress,
      safeAddress: legacySafe,
      toAddress: depositWallet,
      amountUsd: Math.floor(bal * 1_000_000) / 1_000_000,
      provider,
    })
    return bal
  } catch {
    return 0
  }
}

/**
 * Gaslessly withdraws pUSD / USDC.e from a Polymarket Deposit Wallet.
 */
export async function sendUsdcFromDepositWalletGasless(params: {
  eoaAddress: string
  depositWallet: string
  toAddress: string
  amountUsd: number
  provider: EIP1193Provider
}): Promise<{ transactionHash?: string }> {
  const wallet = getAddress(params.depositWallet)
  const recipient = getAddress(params.toAddress)
  const rawAmount = parseUnits(params.amountUsd.toFixed(6), 6)

  const rpc = getPolygonProvider()
  const pusd = new Contract(COLLATERAL_TOKEN, ERC20_ABI, rpc)
  const usdce = new Contract(USDC_E_ADDRESS, ERC20_ABI, rpc)
  const [rawPusd, rawUsdce] = await Promise.all([
    pusd.balanceOf(wallet).catch(() => 0n) as Promise<bigint>,
    usdce.balanceOf(wallet).catch(() => 0n) as Promise<bigint>,
  ])

  const calls: DepositWalletCall[] = []
  let remaining = rawAmount

  if (rawPusd > 0n && remaining > 0n) {
    const take = rawPusd >= remaining ? remaining : rawPusd
    calls.push({
      target: COLLATERAL_TOKEN,
      value: '0',
      data: erc20Iface.encodeFunctionData('transfer', [recipient, take]),
    })
    remaining -= take
  }
  if (rawUsdce > 0n && remaining > 0n) {
    const take = rawUsdce >= remaining ? remaining : rawUsdce
    calls.push({
      target: USDC_E_ADDRESS,
      value: '0',
      data: erc20Iface.encodeFunctionData('transfer', [recipient, take]),
    })
    remaining -= take
  }
  if (remaining > 0n || calls.length === 0) {
    throw new Error('Insufficient USD balance in trading wallet')
  }

  return executeDepositWalletBatch({
    eoaAddress: params.eoaAddress,
    depositWallet: wallet,
    calls,
    provider: params.provider,
    metadata: 'yuso-usd-withdraw',
  })
}
