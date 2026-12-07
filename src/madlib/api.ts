// Mad Lib markets — browser client for /api/madlib (built during the hackathon).
import type { BlankValues } from './core/templates'

export interface MadlibMarket {
  address: string
  templateId: number
  slug: string
  sentence: string
  blanks: Record<string, string>
  sourceLabel: string
  creator: string
  createdAt: number
  eventStart: number
  eventEnd: number
  cutoffTs: number
  fairYesBps: number
  yesPriceBps: number
  noPriceBps: number
  volume: number
  yesShares: number
  noShares: number
  exposure: number
  maxYes: number
  maxNo: number
  walletCap: number
  status: 'open' | 'resolved'
  outcome: 'none' | 'yes' | 'no' | 'void'
}

export interface MadlibPosition { market: string; yes: number; no: number; cost: number; claimed: boolean }

export interface MadlibQuote {
  exists: boolean
  market?: MadlibMarket
  address?: string
  fairYesBps?: number
  basis?: string
  yesPriceBps?: number
  noPriceBps?: number
  marginBps?: number
  cutoffTs?: number
  eventStart?: number
  eventEnd?: number
  sourceLabel?: string
  cutoffNote?: string
  walletCap?: number
  marketCap?: number
}

export interface SignerWallet {
  address: string
  signTransaction: (tx: any) => Promise<any>
}

async function call<T>(action: string, body?: unknown, query = ''): Promise<T> {
  const res = await fetch(`/api/madlib?action=${action}${query}`, body === undefined
    ? undefined
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({ error: `Request failed (${res.status})` }))
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`)
  return json as T
}

export const fetchMarkets = (owner?: string | null) =>
  call<{ marginBps: number; markets: MadlibMarket[]; positions: MadlibPosition[]; balance: number | null }>(
    'markets', undefined, owner ? `&owner=${owner}` : '')

export const fetchQuote = (templateId: number, values: BlankValues) => call<MadlibQuote>('quote', { templateId, values })

export const runKeeper = () => call<unknown>('keeper')

export const requestFaucet = (owner: string) => call<{ signature: string; amount: number }>('faucet', { owner })

/** Partially signed tx from the API → user signs → API relays to devnet. */
export async function signAndSend(txB64: string, wallet: SignerWallet): Promise<string> {
  const { VersionedTransaction } = await import('@solana/web3.js')
  const tx = VersionedTransaction.deserialize(Buffer.from(txB64, 'base64'))
  let signed
  try {
    signed = await wallet.signTransaction(tx)
  } catch (e: any) {
    const msg = String(e?.message ?? e ?? '')
    throw new Error(/reject|denied|cancel|closed/i.test(msg) ? 'Cancelled in wallet' : msg || 'Signing failed')
  }
  const raw = Buffer.from(signed.serialize()).toString('base64')
  const { signature } = await call<{ signature: string }>('send', { tx: raw })
  return signature
}

export async function createMarket(
  templateId: number, values: BlankValues, wallet: SignerWallet, firstBet?: { side: 'yes' | 'no'; usdc: number },
): Promise<{ address: string; existed: boolean; signature?: string }> {
  const r = await call<{ exists: boolean; address: string; tx?: string }>('create', {
    templateId, values, creator: wallet.address, ...(firstBet ?? {}),
  })
  if (r.exists || !r.tx) return { address: r.address, existed: true }
  const signature = await signAndSend(r.tx, wallet)
  return { address: r.address, existed: false, signature }
}

export async function placeBet(market: string, side: 'yes' | 'no', usdcAmt: number, wallet: SignerWallet) {
  const r = await call<{ tx: string }>('buy', { market, owner: wallet.address, side, usdc: usdcAmt })
  return signAndSend(r.tx, wallet)
}

export async function claimWinnings(market: string, wallet: SignerWallet) {
  const r = await call<{ tx: string }>('claim', { market, owner: wallet.address })
  return signAndSend(r.tx, wallet)
}
