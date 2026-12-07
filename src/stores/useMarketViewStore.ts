import { create } from 'zustand'
import type { PredMarket, PredEvent } from '@/lib/jupPredict'

interface MarketViewStore {
  market: PredMarket | null
  event: PredEvent | null
  setMarket: (market: PredMarket | null, event?: PredEvent | null) => void
}

export const useMarketViewStore = create<MarketViewStore>((set) => ({
  market: null,
  event: null,
  setMarket: (market, event = null) => set({ market, event }),
}))
