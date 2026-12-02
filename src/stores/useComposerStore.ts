import { create } from 'zustand'

interface ComposerState {
  open: boolean
  board: string
  show: (board?: string) => void
  close: () => void
}

export const useComposerStore = create<ComposerState>((set) => ({
  open: false,
  board: 'crypto',
  show: (board) => set({ open: true, board: board ?? 'crypto' }),
  close: () => set({ open: false }),
}))
