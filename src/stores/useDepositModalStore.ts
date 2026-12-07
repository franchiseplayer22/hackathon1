import { create } from 'zustand'

export type DepositAsset = 'SOL' | 'USDC'

interface DepositModalState {
  isOpen: boolean
  asset: DepositAsset
  open: (asset?: DepositAsset) => void
  close: () => void
}

export const useDepositModalStore = create<DepositModalState>((set) => ({
  isOpen: false,
  asset: 'SOL',
  open: (asset = 'SOL') => set({ isOpen: true, asset }),
  close: () => set({ isOpen: false }),
}))
