import { create } from 'zustand'

export interface SlipLeg {
  id: string            // `${tokenId}`
  slug: string          // event/market slug
  title: string         // event title
  submarketLabel: string
  side: 'yes' | 'no'
  tokenId: string
  price: number         // 0..1 reference probability
  negRisk?: boolean
  imageUrl?: string
}

const MAX_SLIP_LEGS = 6

interface SlipState {
  legs: SlipLeg[]
  sheetOpen: boolean

  addLeg: (leg: SlipLeg) => { added: boolean; reason?: string }
  removeLeg: (id: string) => void
  toggleLeg: (leg: SlipLeg) => { added: boolean; reason?: string }
  clearSlip: () => void
  setSheetOpen: (open: boolean) => void
}

export const useSlipStore = create<SlipState>((set, get) => ({
  legs: [],
  sheetOpen: false,

  addLeg: (leg) => {
    const cur = get().legs
    if (cur.some((l) => l.id === leg.id)) {
      return { added: false, reason: 'Already in slip' }
    }
    if (cur.length >= MAX_SLIP_LEGS) {
      return { added: false, reason: `Max ${MAX_SLIP_LEGS} legs per slip` }
    }
    set({ legs: [...cur, leg] })
    return { added: true }
  },

  removeLeg: (id) => {
    set((s) => ({ legs: s.legs.filter((l) => l.id !== id) }))
  },

  toggleLeg: (leg) => {
    const cur = get().legs
    if (cur.some((l) => l.id === leg.id)) {
      set({ legs: cur.filter((l) => l.id !== leg.id) })
      return { added: false }
    }
    if (cur.length >= MAX_SLIP_LEGS) {
      return { added: false, reason: `Max ${MAX_SLIP_LEGS} legs per slip` }
    }
    set({ legs: [...cur, leg] })
    return { added: true }
  },

  clearSlip: () => set({ legs: [] }),

  setSheetOpen: (open) => set({ sheetOpen: open }),
}))
