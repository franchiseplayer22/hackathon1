import { create } from 'zustand'
import { supabase } from '@/lib/supabase'

function pairKey(viewer: string, target: string) {
  return `${viewer.trim().toLowerCase()}::${target.trim().toLowerCase()}`
}

interface FollowState {
  followerCounts:  Record<string, number>
  followingCounts: Record<string, number>
  followingMap:    Record<string, boolean>

  loadProfileFollows: (profileId: string, viewerId?: string | null) => Promise<void>
  toggleFollow:       (viewerId: string, targetId: string) => Promise<void>
}

export const useFollowStore = create<FollowState>((set, get) => ({
  followerCounts:  {},
  followingCounts: {},
  followingMap:    {},

  loadProfileFollows: async (profileId, viewerId) => {
    const cleanProfile = profileId.trim().toLowerCase()
    const cleanViewer  = viewerId?.trim().toLowerCase() ?? null
    if (!cleanProfile) return

    try {
      const [followersRes, followingRes, relationRes] = await Promise.all([
        supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('following_id', cleanProfile),
        supabase
          .from('follows')
          .select('*', { count: 'exact', head: true })
          .eq('follower_id', cleanProfile),
        cleanViewer && cleanViewer !== cleanProfile
          ? supabase
              .from('follows')
              .select('follower_id')
              .eq('follower_id', cleanViewer)
              .eq('following_id', cleanProfile)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ])

      if (followersRes.error || followingRes.error) return

      const nextFollowers  = { ...get().followerCounts,  [cleanProfile]: followersRes.count ?? 0 }
      const nextFollowing  = { ...get().followingCounts, [cleanProfile]: followingRes.count ?? 0 }
      const nextMap        = { ...get().followingMap }

      if (cleanViewer && cleanViewer !== cleanProfile && !relationRes.error) {
        nextMap[pairKey(cleanViewer, cleanProfile)] = relationRes.data !== null
      }

      set({
        followerCounts:  nextFollowers,
        followingCounts: nextFollowing,
        followingMap:    nextMap,
      })
    } catch {
      // Silently ignore if offline or table not yet created
    }
  },

  toggleFollow: async (viewerId, targetId) => {
    const cleanViewer = viewerId.trim().toLowerCase()
    const cleanTarget = targetId.trim().toLowerCase()
    if (!cleanViewer || !cleanTarget || cleanViewer === cleanTarget) return

    const key          = pairKey(cleanViewer, cleanTarget)
    const wasFollowing = get().followingMap[key] ?? false
    const nextState    = !wasFollowing
    const delta        = nextState ? 1 : -1

    const prevTargetFollowers = get().followerCounts[cleanTarget] ?? 0
    const prevViewerFollowing = get().followingCounts[cleanViewer] ?? 0

    // Optimistic update
    set({
      followingMap:    { ...get().followingMap, [key]: nextState },
      followerCounts:  { ...get().followerCounts,  [cleanTarget]: Math.max(0, prevTargetFollowers + delta) },
      followingCounts: { ...get().followingCounts, [cleanViewer]: Math.max(0, prevViewerFollowing + delta) },
    })

    try {
      if (nextState) {
        await supabase
          .from('follows')
          .upsert(
            { follower_id: cleanViewer, following_id: cleanTarget },
            { onConflict: 'follower_id,following_id' }
          )
      } else {
        await supabase
          .from('follows')
          .delete()
          .eq('follower_id', cleanViewer)
          .eq('following_id', cleanTarget)
      }
    } catch {
      // Keep optimistic state if offline
    }
  },
}))
