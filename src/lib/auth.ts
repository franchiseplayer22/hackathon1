import { supabase } from './supabase'

export async function isUsernameAvailable(username: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('users')
    .select('privy_id')
    .eq('username', username.toLowerCase())
    .maybeSingle()
  if (error) throw error
  return data === null
}

/**
 * Register a new user.
 *
 * Production note: pass `accessToken` to a Supabase Edge Function that verifies
 * the Privy JWT (via https://auth.privy.io/.well-known/jwks.json) before inserting.
 * For now we insert directly — swap this call for a fetch() to your edge function.
 */
export async function registerUser(params: {
  privyId:     string
  address:     string
  username:    string
  accessToken: string   // Privy JWT — verify this server-side before trusting
}): Promise<void> {
  const { error } = await supabase.from('users').insert({
    privy_id: params.privyId,
    address:  params.address,
    username: params.username.toLowerCase(),
  })
  if (error) throw error
}

export async function findUserByPrivyId(privyId: string): Promise<{ username: string; address: string } | null> {
  const { data, error } = await supabase
    .from('users')
    .select('username, address')
    .eq('privy_id', privyId)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function findUserByAddress(address: string): Promise<{ username: string; address: string } | null> {
  const clean = address.trim()
  if (!clean) return null
  const { data, error } = await supabase
    .from('users')
    .select('username, address')
    .ilike('address', clean)
    .maybeSingle()
  if (error) throw error
  return data
}

export interface SocialLink {
  label: string
  url: string
}

export interface ProfileMeta {
  displayName?: string
  bio?: string
  avatarUrl?: string
  bannerUrl?: string
  socialLinks: SocialLink[]
  showPnl: boolean
  showPositions: boolean
}

export async function saveProfileMetaRemote(
  privyId: string,
  meta: ProfileMeta,
): Promise<void> {
  try {
    await supabase
      .from('users')
      .update({
        display_name: meta.displayName?.trim() || null,
        bio: meta.bio?.trim() || null,
        avatar_url: meta.avatarUrl?.trim() || null,
        banner_url: meta.bannerUrl?.trim() || null,
        social_links: meta.socialLinks,
        show_pnl: meta.showPnl,
        show_positions: meta.showPositions,
      })
      .eq('privy_id', privyId)
  } catch {
    // Columns may not be migrated in Supabase yet; local SecureStore still holds profile
  }
}

export async function findUserByUsername(username: string): Promise<{
  username: string
  address: string
  created_at?: string
  display_name?: string | null
  bio?: string | null
  avatar_url?: string | null
  banner_url?: string | null
  social_links?: SocialLink[] | null
  show_pnl?: boolean | null
  show_positions?: boolean | null
} | null> {
  const clean = username.trim()
  if (!clean) return null
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .ilike('username', clean)
    .maybeSingle()
  if (error || !data) return null
  return data as any
}

export async function updateUsername(params: {
  privyId: string
  username: string
  address?: string
}): Promise<string> {
  const clean = params.username.trim().toLowerCase()
  if (!/^[a-z0-9_]{3,20}$/.test(clean)) {
    throw new Error('3–20 chars, lowercase letters, numbers, or underscores only')
  }

  const existing = await findUserByPrivyId(params.privyId).catch(() => null)
  if (existing && existing.username.toLowerCase() === clean) {
    return clean
  }

  const available = await isUsernameAvailable(clean)
  if (!available) {
    throw new Error('That username is already taken')
  }

  if (existing) {
    const { error } = await supabase
      .from('users')
      .update({ username: clean })
      .eq('privy_id', params.privyId)
    if (error) throw error
  } else {
    const { error } = await supabase.from('users').insert({
      privy_id: params.privyId,
      address: params.address ?? '',
      username: clean,
    })
    if (error) throw error
  }

  return clean
}

export async function syncUserWalletAddress(
  privyId: string,
  address: string,
): Promise<void> {
  if (!privyId || !address || address === '0x0000000000000000000000000000000000000000') return
  try {
    await supabase
      .from('users')
      .update({ address })
      .eq('privy_id', privyId)
  } catch {
    // ignore network/RLS errors
  }
}

export async function searchUsers(query: string): Promise<{ username: string; address: string }[]> {
  if (!query.trim()) return []
  const { data, error } = await supabase
    .from('users')
    .select('username, address')
    .ilike('username', `%${query.trim()}%`)
    .limit(20)
  if (error) return []
  return data ?? []
}
