import { create } from 'zustand'

/**
 * The viewer's open Jupiter perps exposure, used for the $20 posting gate.
 * TODO: populate from Jupiter Perps positions for the connected Solana wallet.
 */
interface PositionState {
  openNotionalUsd: number
  setOpenNotionalUsd: (usd: number) => void
}

export const usePositionStore = create<PositionState>((set) => ({
  openNotionalUsd: 0,
  setOpenNotionalUsd: (usd) => set({ openNotionalUsd: Math.max(0, usd) }),
}))
