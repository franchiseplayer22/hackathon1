/**
 * Jupiter Swap API v1 — SOL ↔ USDC swaps on Solana mainnet.
 * Used both for 1-tap manual SOL ↔ USDC swaps in DepositModal and for automatic
 * SOL → USDC conversion when placing a Prediction / Up-Down bet with pure SOL.
 */
import { VersionedTransaction } from '@solana/web3.js'
import { SOL_MINT, USDC_MINT } from '@/lib/jupPerps'
import { fetchWalletBalances, getConnection } from '@/lib/portfolio'

const API_KEY = (import.meta.env.VITE_JUP_API_KEY ?? '').trim()
const SWAP_BASE = API_KEY ? 'https://api.jup.ag/swap/v1' : 'https://lite-api.jup.ag/swap/v1'

export const GAS_RESERVE_SOL = 0.012

export interface SignableSolanaWallet {
  address: string
  signTransaction: (tx: VersionedTransaction) => Promise<VersionedTransaction>
}

export interface JupQuoteResponse {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  priceImpactPct?: string
  [key: string]: unknown
}

function jupHeaders(json = false): Record<string, string> {
  const h: Record<string, string> = {}
  if (API_KEY) h['x-api-key'] = API_KEY
  if (json) h['content-type'] = 'application/json'
  return h
}

async function readJupError(res: Response): Promise<string> {
  try {
    const j = await res.json()
    return j.error || j.message || `Jupiter swap error ${res.status}`
  } catch {
    return `Jupiter swap error ${res.status}`
  }
}

export async function fetchSwapQuote(p: {
  inputMint: string
  outputMint: string
  amountAtomic: string
  slippageBps?: number
}, signal?: AbortSignal): Promise<JupQuoteResponse> {
  const qs = new URLSearchParams({
    inputMint: p.inputMint,
    outputMint: p.outputMint,
    amount: p.amountAtomic,
    slippageBps: String(p.slippageBps ?? 100),
  })
  const res = await fetch(`${SWAP_BASE}/quote?${qs}`, {
    headers: jupHeaders(),
    signal,
  })
  if (!res.ok) throw new Error(await readJupError(res))
  return res.json() as Promise<JupQuoteResponse>
}

export async function executeSwapQuote(
  wallet: SignableSolanaWallet,
  quoteResponse: JupQuoteResponse,
): Promise<string> {
  const res = await fetch(`${SWAP_BASE}/swap`, {
    method: 'POST',
    headers: jupHeaders(true),
    body: JSON.stringify({
      quoteResponse,
      userPublicKey: wallet.address,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: 'auto',
    }),
  })
  if (!res.ok) throw new Error(await readJupError(res))
  const data = (await res.json()) as { swapTransaction?: string; lastValidBlockHeight?: number }
  if (!data.swapTransaction) throw new Error('Jupiter returned no swap transaction')

  const tx = VersionedTransaction.deserialize(Buffer.from(data.swapTransaction, 'base64'))
  const signed = await wallet.signTransaction(tx)

  const conn = await getConnection()
  const latest = await conn.getLatestBlockhash('confirmed')
  const sig = await conn.sendRawTransaction(signed.serialize(), {
    skipPreflight: false,
    maxRetries: 3,
  })
  await conn.confirmTransaction(
    {
      signature: sig,
      blockhash: latest.blockhash,
      lastValidBlockHeight: data.lastValidBlockHeight ?? latest.lastValidBlockHeight,
    },
    'confirmed',
  )
  return sig
}

/**
 * Ensures the wallet holds at least `requiredUsd` USDC before placing a bet.
 * Priority: existing USDC → swap any other stablecoin → swap SOL.
 */
export async function ensureUsdcForBet(p: {
  wallet: SignableSolanaWallet
  requiredUsd: number
  onSwapping?: (fromToken: string, approx: number) => void
}): Promise<{ swapped: boolean; sig?: string }> {
  const { fetchExtraTokens } = await import('@/lib/portfolio')
  const [balances, extras] = await Promise.all([
    fetchWalletBalances(p.wallet.address),
    fetchExtraTokens(p.wallet.address).catch(() => [] as import('@/lib/portfolio').ExtraToken[]),
  ])

  if (balances.usdc >= p.requiredUsd - 0.01) return { swapped: false }

  const shortfall = Math.max(0.5, p.requiredUsd - balances.usdc)

  // Try stablecoin swap first (JupUSD, USDT, etc.) — cheaper than SOL swap
  const stables = extras.filter((t) => t.isStable && t.usd >= shortfall * 0.98)
  const bestStable = stables.sort((a, b) => a.usd - b.usd).find((t) => t.usd >= shortfall * 0.98)
  if (bestStable) {
    const atomicNeeded = Math.ceil(Math.min(bestStable.uiAmount, shortfall * 1.02) * Math.pow(10, bestStable.decimals))
    p.onSwapping?.(bestStable.mint, bestStable.uiAmount)
    const quote = await fetchSwapQuote({
      inputMint: bestStable.mint,
      outputMint: USDC_MINT,
      amountAtomic: String(Math.max(1, atomicNeeded)),
      slippageBps: 100,
    })
    const sig = await executeSwapQuote(p.wallet, quote)
    await new Promise((r) => setTimeout(r, 700))
    return { swapped: true, sig }
  }

  // Fall back to SOL
  const spendableSol = Math.max(0, balances.sol - GAS_RESERVE_SOL)
  const solPrice = balances.solPrice > 0 ? balances.solPrice : 150
  const neededSol = (shortfall * 1.02) / solPrice

  if (spendableSol < neededSol) {
    const stableTotal = extras.filter((t) => t.isStable).reduce((s, t) => s + t.usd, 0)
    const totalAvail = balances.usdc + stableTotal + spendableSol * solPrice
    throw new Error(
      `Insufficient balance ($${totalAvail.toFixed(2)} available, need $${p.requiredUsd.toFixed(2)}). Tap Deposit to fund.`,
    )
  }

  p.onSwapping?.('SOL', neededSol)
  const lamports = Math.max(1_000_000, Math.ceil(neededSol * 1e9))
  const quote = await fetchSwapQuote({
    inputMint: SOL_MINT,
    outputMint: USDC_MINT,
    amountAtomic: String(lamports),
    slippageBps: 100,
  })
  const sig = await executeSwapQuote(p.wallet, quote)
  await new Promise((r) => setTimeout(r, 700))
  return { swapped: true, sig }
}
