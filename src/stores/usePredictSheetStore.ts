import { create } from 'zustand'

export interface PredictSheetPrefill {
  /** Jupiter marketId. */
  marketId: string
  isYes: boolean
  /** Handle of the poster whose call is being tailed, if any. */
  from?: string
}

interface PredictSheetState {
  prefill: PredictSheetPrefill | null
  open: (prefill: PredictSheetPrefill) => void
  close: () => void
}

export const usePredictSheetStore = create<PredictSheetState>((set) => ({
  prefill: null,
  open: (prefill) => set({ prefill }),
  close: () => set({ prefill: null }),
}))
