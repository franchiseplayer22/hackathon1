// Mad Lib markets — client state (built during the hackathon).
import { create } from 'zustand'
import { fetchMarkets, runKeeper, type MadlibMarket, type MadlibPosition } from './api'

interface MadlibState {
  markets: MadlibMarket[]
  positions: Record<string, MadlibPosition>
  balance: number | null
  owner: string | null
  loaded: boolean
  error: string | null
  /** Address of a market to scroll to / highlight after posting. */
  focus: string | null
  refresh: (owner?: string | null) => Promise<void>
  setFocus: (addr: string | null) => void
}

let lastKeeper = 0

export const useMadlibStore = create<MadlibState>((set, get) => ({
  markets: [],
  positions: {},
  balance: null,
  owner: null,
  loaded: false,
  error: null,
  focus: null,
  async refresh(owner) {
    const who = owner === undefined ? get().owner : owner
    try {
      const r = await fetchMarkets(who)
      const positions: Record<string, MadlibPosition> = {}
      for (const p of r.positions) positions[p.market] = p
      set({ markets: r.markets, positions, balance: r.balance, owner: who ?? null, loaded: true, error: null })

      // Nudge the keeper (resolve finished / happened markets) at most every 2 minutes.
      const now = Date.now() / 1000
      const needsKeeper = r.markets.some((m) => m.status === 'open' && (now >= m.eventEnd || m.cutoffTs === m.eventEnd))
      if (needsKeeper && Date.now() - lastKeeper > 120_000) {
        lastKeeper = Date.now()
        runKeeper().then(() => get().refresh(who)).catch(() => {})
      }
    } catch (e: any) {
      set({ loaded: true, error: e?.message ?? 'Could not load markets' })
    }
  },
  setFocus: (focus) => set({ focus }),
}))
