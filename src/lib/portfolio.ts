/**
 * Portfolio value of a Solana wallet in USD:
 * SOL + USDC balances + Jupiter perp equity (collateral + PnL) + open prediction positions.
 */
import { fetchJupPositions, fetchMarketStats, USDC_MINT, type JupPerpPosition } from '@/lib/jupPerps'
import { fetchPredPositions, type PredPosition } from '@/lib/jupPredict'

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const JUP_PRICE_BASE = (import.meta.env.VITE_JUP_API_KEY ?? '').trim()
  ? 'https://api.jup.ag'
  : 'https://lite-api.jup.ag'

export interface ExtraToken {
  mint: string
  uiAmount: number
  decimals: number
  usd: number
  isStable: boolean
}

async function fetchTokenPrices(mints: string[]): Promise<Record<string, number>> {
  if (mints.length === 0) return {}
  try {
    const res = await fetch(`${JUP_PRICE_BASE}/price/v2?ids=${mints.join(',')}`)
    if (!res.ok) return {}
    const data = await res.json() as { data: Record<string, { price: string } | null> }
    const out: Record<string, number> = {}
    for (const [mint, info] of Object.entries(data.data ?? {})) {
      if (info?.price) out[mint] = parseFloat(info.price) || 0
    }
    return out
  } catch {
    return {}
  }
}

/** All non-USDC, non-zero-balance tokens in a wallet with USD prices. */
export async function fetchExtraTokens(address: string): Promise<ExtraToken[]> {
  const [{ PublicKey }, conn] = await Promise.all([import('@solana/web3.js'), getConnection()])
  const owner = new PublicKey(address)
  type ParsedAccounts = Awaited<ReturnType<typeof conn.getParsedTokenAccountsByOwner>>
  const accounts: ParsedAccounts = await conn
    .getParsedTokenAccountsByOwner(owner, { programId: new PublicKey(TOKEN_PROGRAM) })
    .catch(() => ({ value: [], context: { slot: 0 } } as ParsedAccounts))

  const raw: Array<{ mint: string; uiAmount: number; decimals: number }> = []
  for (const a of accounts.value) {
    const info = a.account.data.parsed?.info as Record<string, unknown> | undefined
    const mint = info?.mint as string | undefined
    const ta = info?.tokenAmount as Record<string, unknown> | undefined
    const uiAmount = (ta?.uiAmount as number | null) ?? 0
    const decimals = (ta?.decimals as number) ?? 6
    if (mint && mint !== USDC_MINT && uiAmount > 0.001) {
      raw.push({ mint, uiAmount, decimals })
    }
  }

  if (raw.length === 0) return []
  const prices = await fetchTokenPrices(raw.slice(0, 30).map((t) => t.mint))
  return raw
    .map((t) => {
      const price = prices[t.mint] ?? 0
      return {
        mint: t.mint,
        uiAmount: t.uiAmount,
        decimals: t.decimals,
        usd: t.uiAmount * price,
        isStable: price >= 0.93 && price <= 1.07,
      }
    })
    .filter((t) => t.usd > 0.01)
}

export const SOLANA_RPC =
  (import.meta.env.VITE_SOLANA_RPC_URL ?? '').trim() ||
  (typeof window !== 'undefined' && !import.meta.env.DEV
    ? `${window.location.origin}/api/rpc`
    : 'https://solana-rpc.publicnode.com')

let connPromise: Promise<import('@solana/web3.js').Connection> | null = null
export function getConnection() {
  connPromise ??= import('@solana/web3.js').then(({ Connection }) => new Connection(SOLANA_RPC, 'confirmed'))
  return connPromise
}

let solPx: { at: number; p: Promise<number> } | null = null
function solPriceUsd(): Promise<number> {
  if (!solPx || Date.now() - solPx.at > 60_000) {
    const p = fetchMarketStats('SOL').then((s) => s.price)
    p.catch(() => { solPx = null })
    solPx = { at: Date.now(), p }
  }
  return solPx.p
}

/** USDC balance held in a Solana wallet, in USD. */
export async function fetchUsdcBalance(address: string): Promise<number> {
  const [{ PublicKey }, conn] = await Promise.all([import('@solana/web3.js'), getConnection()])
  const owner = new PublicKey(address)
  return conn.getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(USDC_MINT) })
    .then((r) => r.value.reduce((s, a) => s + (a.account.data.parsed?.info?.tokenAmount?.uiAmount ?? 0), 0))
    .catch(() => 0)
}

export interface WalletBalances {
  sol: number
  usdc: number
  solPrice: number
  totalUsd: number
}

/** SOL + USDC token amounts and combined USD value held in a Solana wallet. */
export async function fetchWalletBalances(address: string): Promise<WalletBalances> {
  const [{ PublicKey }, conn, px] = await Promise.all([
    import('@solana/web3.js'),
    getConnection(),
    solPriceUsd().catch(() => 150),
  ])
  const owner = new PublicKey(address)
  const [lamports, usdc] = await Promise.all([
    conn.getBalance(owner).catch(() => 0),
    conn.getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(USDC_MINT) })
      .then((r) => r.value.reduce((s, a) => s + (a.account.data.parsed?.info?.tokenAmount?.uiAmount ?? 0), 0))
      .catch(() => 0),
  ])
  const sol = Number(lamports) / 1e9
  return { sol, usdc, solPrice: px, totalUsd: sol * px + usdc }
}

/** SOL + USDC + all other tokens in the wallet, in USD. */
export async function fetchWalletUsd(address: string): Promise<number> {
  const [b, extras] = await Promise.all([
    fetchWalletBalances(address),
    fetchExtraTokens(address).catch(() => [] as ExtraToken[]),
  ])
  const extrasUsd = extras.reduce((s, t) => s + t.usd, 0)
  return b.totalUsd + extrasUsd
}

export function positionsEquityUsd(perps: JupPerpPosition[], preds: PredPosition[]): number {
  return perps.reduce((s, p) => s + p.collateralUsd + p.pnlUsd, 0)
    + preds.filter((p) => !p.claimed).reduce((s, p) => s + (p.valueUsd || p.payoutUsd), 0)
}

const cache = new Map<string, { at: number; p: Promise<number> }>()
const TTL = 60_000

/** Full portfolio value for any wallet, cached for a minute. */
export function fetchPortfolioUsd(address: string): Promise<number> {
  const hit = cache.get(address)
  if (hit && Date.now() - hit.at < TTL) return hit.p
  const p = Promise.all([
    fetchWalletUsd(address).catch(() => 0),
    fetchJupPositions(address).catch(() => [] as JupPerpPosition[]),
    fetchPredPositions(address).catch(() => [] as PredPosition[]),
  ]).then(([wallet, perps, preds]) => wallet + positionsEquityUsd(perps, preds))
  cache.set(address, { at: Date.now(), p })
  return p
}

export function fmtPortfolio(usd: number): string {
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(1)}M`
  if (usd >= 10_000) return `$${Math.round(usd / 1_000)}K`
  if (usd >= 1_000) return `$${(usd / 1_000).toFixed(1)}K`
  return `$${Math.round(usd)}`
}
