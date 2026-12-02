import { create } from 'zustand'
import { thesisThreadKey } from '@/lib/thesisThreads'

const STORAGE_KEY = 'yuso_thesis_pins_v1'

interface ThesisPinState {
  hydrated: boolean
  pins: Record<string, number>
  hydrate: () => void
  pinPost: (posterId: string, marketSlug: string, postNo: number) => void
  unpinPost: (posterId: string, marketSlug: string) => void
}

export const useThesisPinStore = create<ThesisPinState>((set, get) => ({
  hydrated: false,
  pins: {},

  hydrate: () => {
    if (get().hydrated) return
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') {
          set({ pins: parsed, hydrated: true })
          return
        }
      }
    } catch {}
    set({ hydrated: true })
  },

  pinPost: (posterId, marketSlug, postNo) => {
    const key = thesisThreadKey(posterId, marketSlug)
    const next = { ...get().pins, [key]: postNo }
    set({ pins: next, hydrated: true })
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
  },

  unpinPost: (posterId, marketSlug) => {
    const key = thesisThreadKey(posterId, marketSlug)
    const next = { ...get().pins }
    delete next[key]
    set({ pins: next, hydrated: true })
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
  },
}))
