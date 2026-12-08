import { create } from 'zustand'
import {
  fetchJupPositions,
  fetchJupClosedTrades,
  type JupPerpPosition,
  type JupClosedTrade,
} from '@/lib/jupPerps'
import { fetchPredPositions, type PredPosition } from '@/lib/jupPredict'
import { fetchWalletUsd } from '@/lib/portfolio'

/** The viewer's open & settled Jupiter positions (perps + prediction markets) — drives the $5 gate (positions + wallet balance) and on-chain PnL/tier. */
interface PositionState {
  walletAddress: string | null
  positions: JupPerpPosition[]
  closedTrades: JupClosedTrade[]
  predPositions: PredPosition[]
  /** SOL + USDC held in the wallet, in USD (null until loaded). */
  walletUsd: number | null
  /** Perp notional + current value of open prediction positions, in USD. */
  openNotionalUsd: number
  /** What the posting/voting gate counts: open positions plus everything in the wallet (USDC, JupUSD, other tokens, SOL). */
  gateUsd: number
  /** Realized PnL from closed perps + settled prediction markets. */
  realizedPnlUsd: number
  /** Combined open + realized PnL across Jupiter Perps & Prediction Markets. */
  totalPnlUsd: number
  /** Number of settled trades/markets (used by tier computation). */
  resolvedCount: number
  loading: boolean
  error: string | null
  lastRefreshedAt: number

  refresh: (walletAddress: string) => Promise<void>
  clear: () => void
}

/** Prediction positions that still count as skin in the game (open, not yet settled/claimed). */
export function isLivePred(p: PredPosition): boolean {
  return p.contracts > 0 && !p.claimed && !p.claimable
}

export const usePositionStore = create<PositionState>((set, get) => ({
  walletAddress: null,
  positions: [],
  closedTrades: [],
  predPositions: [],
  walletUsd: null,
  openNotionalUsd: 0,
  gateUsd: 0,
  realizedPnlUsd: 0,
  totalPnlUsd: 0,
  resolvedCount: 0,
  loading: false,
  error: null,
  lastRefreshedAt: 0,

  refresh: async (walletAddress) => {
    if (get().loading && get().walletAddress === walletAddress) return
    if (get().walletAddress !== walletAddress) {
      set({
        walletAddress,
        positions: [],
        closedTrades: [],
        predPositions: [],
        walletUsd: null,
        openNotionalUsd: 0,
        gateUsd: 0,
        realizedPnlUsd: 0,
        totalPnlUsd: 0,
        resolvedCount: 0,
      })
    }
    set({ loading: true, error: null })
    // Fetch independently so one API failing keeps the others' last-known data.
    const [perps, closed, preds, wallet] = await Promise.allSettled([
      fetchJupPositions(walletAddress),
      fetchJupClosedTrades(walletAddress),
      fetchPredPositions(walletAddress),
      fetchWalletUsd(walletAddress),
    ])
    if (get().walletAddress !== walletAddress) { set({ loading: false }); return }

    const positions = perps.status === 'fulfilled' ? perps.value : get().positions
    const closedTrades = closed.status === 'fulfilled' ? closed.value : get().closedTrades
    const predPositions = preds.status === 'fulfilled' ? preds.value : get().predPositions
    const walletUsd = wallet.status === 'fulfilled' ? wallet.value : get().walletUsd

    const livePreds = predPositions.filter(isLivePred)
    const settledPreds = predPositions.filter((p) => !isLivePred(p))

    const openPnlUsd =
      positions.reduce((s, p) => s + (p.pnlUsd || 0), 0) +
      livePreds.reduce((s, p) => s + (p.pnlUsd || 0), 0)
    const realizedPnlUsd =
      closedTrades.reduce((s, t) => s + (t.pnlUsd || 0), 0) +
      settledPreds.reduce((s, p) => s + (p.pnlUsd || 0), 0)
    const resolvedCount = closedTrades.length + settledPreds.length

    const openNotionalUsd =
      positions.reduce((s, p) => s + p.sizeUsd, 0) +
      livePreds.reduce((s, p) => s + (p.valueUsd || p.costUsd), 0)

    const failed = [perps, preds].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined
    set({
      positions,
      closedTrades,
      predPositions,
      walletUsd,
      openNotionalUsd,
      gateUsd: openNotionalUsd + (walletUsd ?? 0),
      realizedPnlUsd,
      totalPnlUsd: openPnlUsd + realizedPnlUsd,
      resolvedCount,
      lastRefreshedAt: Date.now(),
      error: failed ? (failed.reason instanceof Error ? failed.reason.message : 'Failed to load positions') : null,
      loading: false,
    })
  },

  clear: () => set({
    walletAddress: null,
    positions: [],
    closedTrades: [],
    predPositions: [],
    walletUsd: null,
    openNotionalUsd: 0,
    gateUsd: 0,
    realizedPnlUsd: 0,
    totalPnlUsd: 0,
    resolvedCount: 0,
    error: null,
    lastRefreshedAt: 0,
  }),
}))
