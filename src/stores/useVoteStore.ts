import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import { usePositionStore, isLivePred } from '@/stores/usePositionStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { MIN_POSITION_USD, canPost } from '@/lib/postGate'
import { fmtCents } from '@/lib/jupPredict'

export type VoteDir = 1 | -1

export interface PublicLike {
  postKey: string
  voterId: string
  positionLabel?: string
  coin?: string
  marketId?: string
  hasOpenPosition: boolean
  createdAt?: string
}

export interface CastVoteResult {
  ok: boolean
  reason?: string
}

// Seeded public likers for demo posts — merged with live DB upvotes on loadVotes.
// Dislikes are never stored here (strictly anonymous).
const SEEDED_LIKES: Record<string, PublicLike[]> = {
  'post:9001': [
    { postKey: 'post:9001', voterId: 'chromesol',   coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Long SOL 15× @ $95.20' },
    { postKey: 'post:9001', voterId: 'solana_ape',  coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Long SOL 5× @ $157.60' },
    { postKey: 'post:9001', voterId: 'franklinrex', coin: 'BTC', hasOpenPosition: true,  positionLabel: 'holds Long BTC 10× @ $94,820' },
    { postKey: 'post:9001', voterId: 'cV1x',        coin: 'BTC', hasOpenPosition: true,  positionLabel: 'holds Long BTC 5× @ $91,400' },
    { postKey: 'post:9001', voterId: 'jM9q',        coin: 'ETH', hasOpenPosition: false, positionLabel: 'closed Short ETH @ $3,180' },
  ],
  'post:9002': [
    { postKey: 'post:9002', voterId: 'bearmode69',  coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Short SOL 3× @ $198.40' },
    { postKey: 'post:9002', voterId: 'jM9q',        coin: 'ETH', hasOpenPosition: true,  positionLabel: 'holds Short ETH 4× @ $3,440' },
    { postKey: 'post:9002', voterId: 'solviking',   coin: 'SOL', hasOpenPosition: false, positionLabel: 'closed Long SOL @ $329.60' },
  ],
  'post:9003': [
    { postKey: 'post:9003', voterId: 'cV1x',        coin: 'BTC', hasOpenPosition: true,  positionLabel: 'holds Long BTC 5× @ $91,400' },
    { postKey: 'post:9003', voterId: 'chromesol',   coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Long SOL 15× @ $95.20' },
    { postKey: 'post:9003', voterId: 'solana_ape',  coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Long SOL 5× @ $157.60' },
  ],
  'post:9004': [
    { postKey: 'post:9004', voterId: 'cV1x',        coin: 'BTC', hasOpenPosition: true,  positionLabel: 'holds Long BTC 5× @ $91,400' },
    { postKey: 'post:9004', voterId: 'jM9q',        coin: 'ETH', hasOpenPosition: true,  positionLabel: 'holds Short ETH 4× @ $3,440' },
    { postKey: 'post:9004', voterId: 'solviking',   coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Long SOL 8× @ $182.40' },
    { postKey: 'post:9004', voterId: 'solana_ape',  coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Long SOL 5× @ $157.60' },
    { postKey: 'post:9004', voterId: 'mireille_x',  coin: 'ETH', hasOpenPosition: true,  positionLabel: 'holds Short ETH 5× @ $3,410' },
  ],
  'post:9005': [
    { postKey: 'post:9005', voterId: 'bearmode69',  coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Short SOL 3× @ $198.40' },
    { postKey: 'post:9005', voterId: 'ethbull69',   coin: 'ETH', hasOpenPosition: false, positionLabel: 'closed Long ETH @ $3,700' },
  ],
  'post:9006': [
    { postKey: 'post:9006', voterId: 'mireille_x',  coin: 'ETH', hasOpenPosition: true,  positionLabel: 'holds Short ETH 5× @ $3,410' },
    { postKey: 'post:9006', voterId: 'rektmax',     coin: 'BTC', hasOpenPosition: false, positionLabel: 'closed Long BTC @ $85,600' },
  ],
  'post:9007': [
    { postKey: 'post:9007', voterId: 'chromesol',   coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Long SOL 15× @ $95.20' },
    { postKey: 'post:9007', voterId: 'solviking',   coin: 'SOL', hasOpenPosition: true,  positionLabel: 'holds Long SOL 8× @ $182.40' },
    { postKey: 'post:9007', voterId: 'franklinrex', coin: 'BTC', hasOpenPosition: true,  positionLabel: 'holds Long BTC 10× @ $94,820' },
  ],
  'post:9008': [
    { postKey: 'post:9008', voterId: 'mireille_x',  coin: 'ETH', hasOpenPosition: true,  positionLabel: 'holds Short ETH 5× @ $3,410' },
    { postKey: 'post:9008', voterId: 'cV1x',        coin: 'BTC', hasOpenPosition: true,  positionLabel: 'holds Long BTC 5× @ $91,400' },
  ],
}

interface VoteContext {
  coin?: string
  marketId?: string
}

interface VoteState {
  totals:         Record<string, number>
  upvotes:        Record<string, number>
  downvotes:      Record<string, number>
  myVotes:        Record<string, VoteDir>
  // Public likes only — dislikes stay anonymous
  upvotersByPost: Record<string, PublicLike[]>

  loadVotes:      (postKeys: string[], voterId?: string | null) => Promise<void>
  castVote:       (postKey: string, voterId: string, dir: VoteDir, ctx?: VoteContext) => Promise<CastVoteResult>
  getLikesByUser: (username: string) => PublicLike[]
}

export const useVoteStore = create<VoteState>((set, get) => ({
  totals:         {},
  upvotes:        {},
  downvotes:      {},
  myVotes:        {},
  upvotersByPost: { ...SEEDED_LIKES },

  loadVotes: async (postKeys, voterId) => {
    const keys = Array.from(new Set(postKeys.filter(Boolean)))
    if (keys.length === 0) return

    try {
      const { data, error } = await supabase
        .from('post_votes')
        .select('*')
        .in('post_key', keys)

      if (error || !data) return

      const feedPosts = useFeedStore.getState().posts
      const inferPositionForVoter = (voterId: string): { positionLabel: string; coin?: string; marketId?: string } => {
        const key = voterId.trim().toLowerCase()
        const latest = feedPosts.find(
          (p) => !p.replyTo && (p.posterId ?? '').trim().toLowerCase() === key && (p.jupPosition || p.predPosition),
        )
        if (latest?.jupPosition) {
          const j = latest.jupPosition
          const px = j.entryPx >= 1000 ? `$${Math.round(j.entryPx).toLocaleString('en-US')}` : `$${j.entryPx.toFixed(2)}`
          return {
            positionLabel: `${j.isOpen ? 'holds' : 'closed'} ${j.side === 'long' ? 'Long' : 'Short'} ${j.coin} ${j.leverage}× @ ${px}`,
            coin: j.coin,
          }
        }
        if (latest?.predPosition) {
          const pr = latest.predPosition
          return {
            positionLabel: `${pr.isOpen ? 'holds' : 'closed'} ${pr.isYes ? 'Yes' : 'No'} @ ${fmtCents(pr.avgPx)}`,
            marketId: pr.marketId,
          }
        }
        return { positionLabel: 'holds open position' }
      }

      const cleanVoter = voterId?.trim().toLowerCase() ?? null
      const nextTotals: Record<string, number> = { ...get().totals }
      const nextUps: Record<string, number> = { ...get().upvotes }
      const nextDowns: Record<string, number> = { ...get().downvotes }
      const nextMyVotes: Record<string, VoteDir> = { ...get().myVotes }
      const nextUpvoters: Record<string, PublicLike[]> = { ...get().upvotersByPost }

      for (const k of keys) {
        nextTotals[k] = 0
        nextUps[k] = 0
        nextDowns[k] = 0
        delete nextMyVotes[k]
        nextUpvoters[k] = SEEDED_LIKES[k] ? [...SEEDED_LIKES[k]] : []
      }

      for (const row of data as Array<{
        post_key: string
        voter_id: string
        value: number
        position_label?: string | null
        coin?: string | null
        market_id?: string | null
        created_at?: string | null
      }>) {
        const val = row.value === 1 ? 1 : row.value === -1 ? -1 : 0
        nextTotals[row.post_key] = (nextTotals[row.post_key] ?? 0) + val
        if (val === 1) {
          nextUps[row.post_key] = (nextUps[row.post_key] ?? 0) + 1
          const existing = nextUpvoters[row.post_key] ?? []
          if (!existing.some((l) => l.voterId.toLowerCase() === row.voter_id.toLowerCase())) {
            const inferred = row.position_label
              ? { positionLabel: row.position_label, coin: row.coin ?? undefined, marketId: row.market_id ?? undefined }
              : inferPositionForVoter(row.voter_id)
            existing.unshift({
              postKey: row.post_key,
              voterId: row.voter_id,
              hasOpenPosition: true,
              positionLabel: inferred.positionLabel,
              coin: inferred.coin,
              marketId: inferred.marketId,
              createdAt: row.created_at ?? undefined,
            })
            nextUpvoters[row.post_key] = existing
          }
        }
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
        upvotersByPost: nextUpvoters,
      })
    } catch {
      // Silently ignore if offline or table not yet created
    }
  },

  castVote: async (postKey, voterId, dir, ctx) => {
    const cleanVoter = voterId.trim().toLowerCase()
    if (!postKey || !cleanVoter) {
      return { ok: false, reason: 'Sign in to vote' }
    }

    const posState = usePositionStore.getState()
    const prevVote = get().myVotes[postKey] ?? 0
    const nextVote: VoteDir | 0 = prevVote === dir ? 0 : dir

    // Anti-sybil gate: require $20+ open Jupiter Perps or Prediction position
    if (nextVote !== 0 && !canPost(posState.openNotionalUsd)) {
      return {
        ok: false,
        reason: `Open a $${MIN_POSITION_USD}+ Jupiter position to vote`,
      }
    }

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

    const updatedMyVotes = { ...get().myVotes }
    if (nextVote === 0) delete updatedMyVotes[postKey]
    else updatedMyVotes[postKey] = nextVote

    // Update public likers (dislikes stay anonymous)
    const curLikers = (get().upvotersByPost[postKey] ?? []).filter(
      (l) => l.voterId.toLowerCase() !== cleanVoter,
    )
    if (nextVote === 1) {
      const livePreds = posState.predPositions.filter(isLivePred)
      const matchingPred = ctx?.marketId
        ? livePreds.find((p) => p.marketId === ctx.marketId)
        : undefined
      const matchingPerp = ctx?.coin
        ? posState.positions.find((p) => p.coin.toUpperCase() === ctx.coin!.toUpperCase())
        : undefined
      const fallbackPerp = posState.positions[0]
      const fallbackPred = livePreds[0]

      let positionLabel = 'holds open position'
      let coin: string | undefined
      let marketId: string | undefined

      if (matchingPred) {
        positionLabel = `holds ${matchingPred.isYes ? 'Yes' : 'No'} @ ${fmtCents(matchingPred.avgPx)}`
        marketId = matchingPred.marketId
      } else if (matchingPerp) {
        const px = matchingPerp.entryPx >= 1000
          ? `$${Math.round(matchingPerp.entryPx).toLocaleString('en-US')}`
          : `$${matchingPerp.entryPx.toFixed(2)}`
        positionLabel = `holds ${matchingPerp.side === 'long' ? 'Long' : 'Short'} ${matchingPerp.coin} ${Math.round(matchingPerp.leverage * 10) / 10}× @ ${px}`
        coin = matchingPerp.coin
      } else if (fallbackPerp) {
        const px = fallbackPerp.entryPx >= 1000
          ? `$${Math.round(fallbackPerp.entryPx).toLocaleString('en-US')}`
          : `$${fallbackPerp.entryPx.toFixed(2)}`
        positionLabel = `holds ${fallbackPerp.side === 'long' ? 'Long' : 'Short'} ${fallbackPerp.coin} ${Math.round(fallbackPerp.leverage * 10) / 10}× @ ${px}`
        coin = fallbackPerp.coin
      } else if (fallbackPred) {
        positionLabel = `holds ${fallbackPred.isYes ? 'Yes' : 'No'} @ ${fmtCents(fallbackPred.avgPx)}`
        marketId = fallbackPred.marketId
      }

      curLikers.unshift({
        postKey,
        voterId: cleanVoter,
        coin,
        marketId,
        hasOpenPosition: posState.openNotionalUsd >= MIN_POSITION_USD,
        positionLabel,
        createdAt: new Date().toISOString(),
      })
    }

    set({
      totals:         { ...get().totals, [postKey]: prevTotal + delta },
      upvotes:        { ...get().upvotes, [postKey]: nextUp },
      downvotes:      { ...get().downvotes, [postKey]: nextDown },
      myVotes:        updatedMyVotes,
      upvotersByPost: { ...get().upvotersByPost, [postKey]: curLikers },
    })

    try {
      if (nextVote === 0) {
        await supabase
          .from('post_votes')
          .delete()
          .eq('post_key', postKey)
          .eq('voter_id', cleanVoter)
      } else {
        const likeMeta = nextVote === 1 ? curLikers[0] : null
        const extended = {
          post_key: postKey,
          voter_id: cleanVoter,
          value: nextVote,
          // Only save public position metadata for upvotes; dislikes stay strictly anonymous
          position_label: likeMeta?.positionLabel ?? null,
          coin: likeMeta?.coin ?? null,
          market_id: likeMeta?.marketId ?? null,
        }
        const { error } = await supabase
          .from('post_votes')
          .upsert(extended, { onConflict: 'post_key,voter_id' })
        if (error) {
          await supabase
            .from('post_votes')
            .upsert(
              { post_key: postKey, voter_id: cleanVoter, value: nextVote },
              { onConflict: 'post_key,voter_id' },
            )
        }
      }
    } catch {
      // Keep optimistic state if offline
    }

    return { ok: true }
  },

  getLikesByUser: (username) => {
    const clean = username.trim().toLowerCase()
    if (!clean) return []
    const all = get().upvotersByPost
    const matches: PublicLike[] = []
    for (const list of Object.values(all)) {
      for (const like of list) {
        if (like.voterId.toLowerCase() === clean) {
          matches.push(like)
        }
      }
    }
    return matches
  },
}))
