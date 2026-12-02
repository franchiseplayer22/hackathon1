import { create } from 'zustand'
import { supabase } from '@/lib/supabase'

export type VoteDir = 1 | -1

interface VoteState {
  totals:    Record<string, number>
  upvotes:   Record<string, number>
  downvotes: Record<string, number>
  myVotes:   Record<string, VoteDir>

  loadVotes: (postKeys: string[], voterId?: string | null) => Promise<void>
  castVote:  (postKey: string, voterId: string, dir: VoteDir) => Promise<void>
}

export const useVoteStore = create<VoteState>((set, get) => ({
  totals:    {},
  upvotes:   {},
  downvotes: {},
  myVotes:   {},

  loadVotes: async (postKeys, voterId) => {
    const keys = Array.from(new Set(postKeys.filter(Boolean)))
    if (keys.length === 0) return

    try {
      const { data, error } = await supabase
        .from('post_votes')
        .select('post_key, voter_id, value')
        .in('post_key', keys)

      if (error || !data) return

      const cleanVoter = voterId?.trim().toLowerCase() ?? null
      const nextTotals: Record<string, number> = { ...get().totals }
      const nextUps: Record<string, number> = { ...get().upvotes }
      const nextDowns: Record<string, number> = { ...get().downvotes }
      const nextMyVotes: Record<string, VoteDir> = { ...get().myVotes }

      // Initialize requested keys to 0 / unset before tallying fresh DB rows
      for (const k of keys) {
        nextTotals[k] = 0
        nextUps[k] = 0
        nextDowns[k] = 0
        delete nextMyVotes[k]
      }

      for (const row of data as Array<{ post_key: string; voter_id: string; value: number }>) {
        const val = row.value === 1 ? 1 : row.value === -1 ? -1 : 0
        nextTotals[row.post_key] = (nextTotals[row.post_key] ?? 0) + val
        if (val === 1) nextUps[row.post_key] = (nextUps[row.post_key] ?? 0) + 1
        if (val === -1) nextDowns[row.post_key] = (nextDowns[row.post_key] ?? 0) + 1
        if (cleanVoter && row.voter_id.toLowerCase() === cleanVoter && (val === 1 || val === -1)) {
          nextMyVotes[row.post_key] = val
        }
      }

      set({
        totals: nextTotals,
        upvotes: nextUps,
        downvotes: nextDowns,
        myVotes: nextMyVotes,
      })
    } catch {
      // Silently ignore if offline or table not yet created
    }
  },

  castVote: async (postKey, voterId, dir) => {
    const cleanVoter = voterId.trim().toLowerCase()
    if (!postKey || !cleanVoter) return

    const prevVote  = get().myVotes[postKey] ?? 0
    const nextVote: VoteDir | 0 = prevVote === dir ? 0 : dir
    const delta     = nextVote - prevVote
    const prevTotal = get().totals[postKey] ?? 0
    const prevUp    = get().upvotes[postKey] ?? 0
    const prevDown  = get().downvotes[postKey] ?? 0

    let nextUp = prevUp
    let nextDown = prevDown
    if (prevVote === 1) nextUp = Math.max(0, nextUp - 1)
    if (prevVote === -1) nextDown = Math.max(0, nextDown - 1)
    if (nextVote === 1) nextUp += 1
    if (nextVote === -1) nextDown += 1

    // Optimistic update
    const updatedMyVotes = { ...get().myVotes }
    if (nextVote === 0) delete updatedMyVotes[postKey]
    else updatedMyVotes[postKey] = nextVote

    set({
      totals:    { ...get().totals, [postKey]: prevTotal + delta },
      upvotes:   { ...get().upvotes, [postKey]: nextUp },
      downvotes: { ...get().downvotes, [postKey]: nextDown },
      myVotes:   updatedMyVotes,
    })

    try {
      if (nextVote === 0) {
        await supabase
          .from('post_votes')
          .delete()
          .eq('post_key', postKey)
          .eq('voter_id', cleanVoter)
      } else {
        await supabase
          .from('post_votes')
          .upsert(
            { post_key: postKey, voter_id: cleanVoter, value: nextVote },
            { onConflict: 'post_key,voter_id' }
          )
      }
    } catch {
      // Keep optimistic state if offline
    }
  },
}))
