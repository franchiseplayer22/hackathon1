import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import { fetchPortfolioUsd, positionsEquityUsd } from '@/lib/portfolio'
import { usePositionStore } from '@/stores/usePositionStore'

/** Demo portfolio values for the seeded feed accounts (they have no real wallets). */
const SEEDED_PORTFOLIO: Record<string, number> = {
  solviking: 48_200, mireille_x: 21_500, franklinrex: 9_800, chromesol: 186_000, rektmax: 1_240,
  bearmode69: 6_400, solana_ape: 12_800, ethbull69: 15_300, owen: 212_000, marcus: 3_880,
  ryan: 2_700, theo: 18_400, trey: 11_200, kyle_m: 2_140, zack: 4_600, mason: 7_300,
  wd2q: 33_100, jm9q: 64_500, bk5q: 8_900, bonkmaxi: 5_200, sharpkelce: 3_100, cv1x: 92_000,
}

interface PortfolioState {
  /** Lowercased username → portfolio USD (real wallets only). */
  valueByUser: Record<string, number>
  requested: Set<string>
  ensure: (username: string) => void
  /** Records the viewer's Solana address so other people's feeds can show their portfolio. */
  registerOwnAddress: (username: string, address: string) => void
}

let pending = new Set<string>()
let flushTimer: ReturnType<typeof setTimeout> | null = null

export const usePortfolioStore = create<PortfolioState>((set, get) => ({
  valueByUser: {},
  requested: new Set(),

  ensure: (username) => {
    const key = username.trim().toLowerCase()
    if (!key || key in SEEDED_PORTFOLIO || get().requested.has(key)) return
    get().requested.add(key)
    pending.add(key)
    // Batch every card that mounts in the same tick into one users query.
    flushTimer ??= setTimeout(async () => {
      const names = [...pending]
      pending = new Set()
      flushTimer = null
      // `solana_address` may not exist yet (needs the column); failing quietly just hides the pill.
      const { data, error } = await supabase.from('users').select('username, solana_address').in('username', names)
      if (error || !data) return
      for (const row of data as Array<{ username?: string; solana_address?: string | null }>) {
        const u = (row.username ?? '').trim().toLowerCase()
        const addr = (row.solana_address ?? '').trim()
        if (!u || !addr) continue
        fetchPortfolioUsd(addr)
          .then((v) => set({ valueByUser: { ...get().valueByUser, [u]: v } }))
          .catch(() => {})
      }
    }, 50)
  },

  registerOwnAddress: (username, address) => {
    supabase.from('users').update({ solana_address: address }).eq('username', username).then(() => {}, () => {})
  },
}))

/** Portfolio value to show next to a poster's name, or null when unknown. */
export function usePortfolioUsd(username: string, isMe: boolean): number | null {
  const key = username.trim().toLowerCase()
  const other = usePortfolioStore((s) => s.valueByUser[key])
  const mine = usePositionStore((s) =>
    s.walletAddress && s.walletUsd != null ? s.walletUsd + positionsEquityUsd(s.positions, s.predPositions) : null)
  if (isMe && mine != null) return mine
  return other ?? SEEDED_PORTFOLIO[key] ?? null
}
