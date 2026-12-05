import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import type { ProfileMeta } from '@/lib/auth'

const PROFILE_META_PREFIX = 'yuso_profile_meta_v1_'

const DEFAULT_PROFILE: ProfileMeta = {
  displayName: '',
  bio: '',
  avatarUrl: '',
  bannerUrl: '',
  socialLinks: [],
  showPnl: true,
  showPositions: true,
}

function profileStorageKey(privyId: string): string {
  return `${PROFILE_META_PREFIX}${privyId.replace(/[^a-zA-Z0-9._-]/g, '_')}`
}

interface AuthState {
  username: string | null
  createdAt: string | null
  fetchingUsername: boolean
  fetchedForId: string | null
  profile: ProfileMeta

  fetchUsername: (privyUserId: string) => Promise<void>
  setUsername: (username: string) => void
  setProfile: (privyUserId: string | undefined, profile: ProfileMeta) => Promise<void>
  clear: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  username: null,
  createdAt: null,
  fetchingUsername: false,
  fetchedForId: null,
  profile: DEFAULT_PROFILE,

  fetchUsername: async (privyUserId: string) => {
    const cleanId = privyUserId.trim()
    set({ fetchingUsername: true })
    try {
      let localProfile: ProfileMeta | null = null
      try {
        const raw = localStorage.getItem(profileStorageKey(cleanId))
        if (raw) localProfile = { ...DEFAULT_PROFILE, ...JSON.parse(raw) }
      } catch {}

      const { data: row } = await supabase
        .from('users')
        .select('*')
        .eq('privy_id', cleanId)
        .maybeSingle()

      const mergedProfile: ProfileMeta = {
        ...DEFAULT_PROFILE,
        ...(localProfile ?? {}),
        ...(row?.display_name ? { displayName: row.display_name } : {}),
        ...(row?.bio ? { bio: row.bio } : {}),
        ...(row?.avatar_url ? { avatarUrl: row.avatar_url } : {}),
        ...(row?.banner_url ? { bannerUrl: row.banner_url } : {}),
        ...(Array.isArray(row?.social_links) && row.social_links.length > 0
          ? { socialLinks: row.social_links }
          : {}),
        ...(typeof row?.show_pnl === 'boolean' ? { showPnl: row.show_pnl } : {}),
        ...(typeof row?.show_positions === 'boolean' ? { showPositions: row.show_positions } : {}),
      }

      set({
        username: row?.username ?? null,
        createdAt: row?.created_at ?? null,
        fetchedForId: cleanId,
        profile: mergedProfile,
      })
    } catch {
      set({ username: null, createdAt: null, fetchedForId: cleanId })
    } finally {
      set({ fetchingUsername: false })
    }
  },

  setUsername: (username) => set({ username }),

  setProfile: async (privyUserId, profile) => {
    set({ profile })
    if (privyUserId) {
      try {
        localStorage.setItem(profileStorageKey(privyUserId), JSON.stringify(profile))
      } catch {}
    }
  },

  clear: () => set({ username: null, createdAt: null, fetchingUsername: false, fetchedForId: null, profile: DEFAULT_PROFILE }),
}))
