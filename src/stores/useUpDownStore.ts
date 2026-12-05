import { create } from 'zustand'
import {
  fetchAllUpDownRounds,
  type UpDownCoin,
  type UpDownRound,
  type UpDownTf,
} from '@/lib/jupUpDown'
import { fetchOrderbook, type PredOrderbook } from '@/lib/jupPredict'

interface UpDownStoreState {
  rounds: UpDownRound[]
  loadingRounds: boolean
  lastFetchedAt: number
  timeframe: UpDownTf
  /** Optional explicit round selection (when user clicks an upcoming window pill). */
  selectedEventId: string | null
  side: 'up' | 'down'
  book: PredOrderbook | null
  bookMarketId: string | null

  setTimeframe: (tf: UpDownTf) => void
  setSelectedEventId: (eventId: string | null) => void
  setSide: (side: 'up' | 'down') => void
  refreshRounds: (force?: boolean) => Promise<void>
  refreshBook: (marketId: string, signal?: AbortSignal) => Promise<void>
}

let inFlightRounds: Promise<void> | null = null

export const useUpDownStore = create<UpDownStoreState>((set, get) => ({
  rounds: [],
  loadingRounds: false,
  lastFetchedAt: 0,
  timeframe: '5m',
  selectedEventId: null,
  side: 'up',
  book: null,
  bookMarketId: null,

  setTimeframe: (tf) => set({ timeframe: tf, selectedEventId: null }),
  setSelectedEventId: (eventId) => set({ selectedEventId: eventId }),
  setSide: (side) => set({ side }),

  refreshRounds: async (force = false) => {
    const now = Date.now()
    if (!force && now - get().lastFetchedAt < 8_000 && get().rounds.length > 0) return
    if (inFlightRounds) return inFlightRounds

    set({ loadingRounds: get().rounds.length === 0 })
    inFlightRounds = fetchAllUpDownRounds()
      .then((rounds) => {
        set({ rounds, loadingRounds: false, lastFetchedAt: Date.now() })
      })
      .catch(() => {
        set({ loadingRounds: false })
      })
      .finally(() => {
        inFlightRounds = null
      })
    return inFlightRounds
  },

  refreshBook: async (marketId, signal) => {
    if (!marketId) return
    const b = await fetchOrderbook(marketId, signal)
    if (b) {
      set({ book: b, bookMarketId: marketId })
    }
  },
}))

/** Resolves the active Up/Down round for a given coin + timeframe (+ optional explicit eventId). */
export function selectActiveRound(
  rounds: UpDownRound[],
  coin: UpDownCoin,
  tf: UpDownTf,
  selectedEventId: string | null,
): { active: UpDownRound | null; coinTfRounds: UpDownRound[]; availableTfs: UpDownTf[] } {
  const now = Date.now()
  const forCoin = rounds.filter((r) => r.coin === coin && r.windowEndMs > now)
  const tfSet = new Set<UpDownTf>(forCoin.map((r) => r.timeframe))
  const availableTfs = (['5m', '15m', '1h', '4h', '1d'] as UpDownTf[]).filter((t) => tfSet.has(t))

  let coinTfRounds = forCoin.filter((r) => r.timeframe === tf)
  if (coinTfRounds.length === 0 && availableTfs.length > 0) {
    coinTfRounds = forCoin.filter((r) => r.timeframe === availableTfs[0])
  }

  const explicit = selectedEventId ? coinTfRounds.find((r) => r.eventId === selectedEventId) : null
  const liveNow = coinTfRounds.find((r) => r.windowStartMs <= now && r.windowEndMs > now)
  const active = explicit ?? liveNow ?? coinTfRounds[0] ?? null

  return { active, coinTfRounds: coinTfRounds.slice(0, 6), availableTfs }
}
