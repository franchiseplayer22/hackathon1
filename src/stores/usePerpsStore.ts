import { create } from 'zustand'
import {
  fetchPerpsMarkets,
  fetchSpotMarkets,
  fetchUserState,
  setCachedHlMarkets,
  type HlPerpMarket,
  type HlSpotMarket,
  type HlUserState,
} from '@/lib/hyperliquid'

interface PerpsState {
  perps: HlPerpMarket[]
  spots: HlSpotMarket[]
  userState: HlUserState | null
  loadingMarkets: boolean
  loadingAccount: boolean
  lastMarketsRefresh: number
  lastAccountRefresh: number

  refreshMarkets: () => Promise<void>
  refreshAccount: (address: string) => Promise<void>
  clear: () => void
}

export const usePerpsStore = create<PerpsState>((set, get) => ({
  perps: [],
  spots: [],
  userState: null,
  loadingMarkets: false,
  loadingAccount: false,
  lastMarketsRefresh: 0,
  lastAccountRefresh: 0,

  refreshMarkets: async () => {
    const now = Date.now()
    if (get().loadingMarkets) return
    if (now - get().lastMarketsRefresh < 15_000) return // throttle 15s
    set({ loadingMarkets: true })
    try {
      const [perps, spots] = await Promise.all([
        fetchPerpsMarkets(),
        fetchSpotMarkets(),
      ])
      setCachedHlMarkets(perps, spots)
      set({ perps, spots, lastMarketsRefresh: Date.now() })
    } catch {
      // silent — keep stale data
    } finally {
      set({ loadingMarkets: false })
    }
  },

  refreshAccount: async (address: string) => {
    if (get().loadingAccount) return
    set({ loadingAccount: true })
    try {
      const userState = await fetchUserState(address)
      set({ userState, lastAccountRefresh: Date.now() })
    } catch {
      // silent
    } finally {
      set({ loadingAccount: false })
    }
  },

  clear: () => set({
    userState: null,
    lastAccountRefresh: 0,
  }),
}))
