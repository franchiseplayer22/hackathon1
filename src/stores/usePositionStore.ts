import { create } from 'zustand'
import { fetchJupPositions, type JupPerpPosition } from '@/lib/jupPerps'

/** The viewer's open Jupiter Perps positions — drives the $20 posting gate. */
interface PositionState {
  walletAddress: string | null
  positions: JupPerpPosition[]
  openNotionalUsd: number
  loading: boolean
  error: string | null
  lastRefreshedAt: number

  refresh: (walletAddress: string) => Promise<void>
  clear: () => void
}

export const usePositionStore = create<PositionState>((set, get) => ({
  walletAddress: null,
  positions: [],
  openNotionalUsd: 0,
  loading: false,
  error: null,
  lastRefreshedAt: 0,

  refresh: async (walletAddress) => {
    if (get().loading && get().walletAddress === walletAddress) return
    if (get().walletAddress !== walletAddress) {
      set({ walletAddress, positions: [], openNotionalUsd: 0 })
    }
    set({ loading: true, error: null })
    try {
      const positions = await fetchJupPositions(walletAddress)
      if (get().walletAddress !== walletAddress) return // wallet switched mid-flight
      set({
        positions,
        openNotionalUsd: positions.reduce((s, p) => s + p.sizeUsd, 0),
        lastRefreshedAt: Date.now(),
      })
    } catch (e) {
      set({ error: e instanceof Error ? e.message : 'Failed to load positions' }) // keep last known positions
    } finally {
      set({ loading: false })
    }
  },

  clear: () => set({ walletAddress: null, positions: [], openNotionalUsd: 0, error: null, lastRefreshedAt: 0 }),
}))
