import { create } from 'zustand'
import type { PerpCoin } from '@/lib/jupPerps'

export interface TradeSheetPrefill {
  coin: PerpCoin
  side: 'long' | 'short'
  leverage: number
  /** Handle of the poster whose trade is being tailed, if any. */
  from?: string
}

interface TradeSheetState {
  prefill: TradeSheetPrefill | null
  open: (prefill: TradeSheetPrefill) => void
  close: () => void
}

export const useTradeSheetStore = create<TradeSheetState>((set) => ({
  prefill: null,
  open: (prefill) => set({ prefill }),
  close: () => set({ prefill: null }),
}))
