import { create } from 'zustand'
import { fetchJupPositions, type JupPerpPosition } from '@/lib/jupPerps'
import { fetchPredPositions, type PredPosition } from '@/lib/jupPredict'

/** The viewer's open Jupiter positions (perps + prediction markets) — drives the $20 posting gate. */
interface PositionState {
  walletAddress: string | null
  positions: JupPerpPosition[]
  predPositions: PredPosition[]
  /** Perp notional + current value of open prediction positions, in USD. */
  openNotionalUsd: number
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
  predPositions: [],
  openNotionalUsd: 0,
  loading: false,
  error: null,
  lastRefreshedAt: 0,

  refresh: async (walletAddress) => {
    if (get().loading && get().walletAddress === walletAddress) return
    if (get().walletAddress !== walletAddress) {
      set({ walletAddress, positions: [], predPositions: [], openNotionalUsd: 0 })
    }
    set({ loading: true, error: null })
    // Fetch both independently so one API failing keeps the other's last-known data.
    const [perps, preds] = await Promise.allSettled([
      fetchJupPositions(walletAddress),
      fetchPredPositions(walletAddress),
    ])
    if (get().walletAddress !== walletAddress) { set({ loading: false }); return } // wallet switched mid-flight
    const positions = perps.status === 'fulfilled' ? perps.value : get().positions
    const predPositions = preds.status === 'fulfilled' ? preds.value : get().predPositions
    const failed = [perps, preds].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined
    set({
      positions,
      predPositions,
      openNotionalUsd:
        positions.reduce((s, p) => s + p.sizeUsd, 0) +
        predPositions.filter(isLivePred).reduce((s, p) => s + (p.valueUsd || p.costUsd), 0),
      lastRefreshedAt: Date.now(),
      error: failed ? (failed.reason instanceof Error ? failed.reason.message : 'Failed to load positions') : null,
      loading: false,
    })
  },

  clear: () => set({ walletAddress: null, positions: [], predPositions: [], openNotionalUsd: 0, error: null, lastRefreshedAt: 0 }),
}))
