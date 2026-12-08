import { create } from 'zustand'
import type { MarketRef } from '@/constants/models'
import type { JupCoin } from '@/lib/jupPerps'
import { supabase } from '@/lib/supabase'
import {
  fetchFreshTwitterWire,
  importTweetFromUrl,
  normalizeCachedRow,
  type PortedTweet,
} from '@/lib/twitterFeed'
import {
  getJupPredictionPool,
  matchTweetToJupiter,
} from '@/lib/twitterMarketMatcher'

export interface MatchedTweet extends PortedTweet {
  matchedMarket?: MarketRef | null
  matchedPerp?: JupCoin | null
}

const LOCAL_CACHE_KEY = 'yuso_twitter_wire_v4'
const REFRESH_COOLDOWN_MS = 90_000

function extractStatusId(url: string): string | null {
  const m = url.match(/\/status\/(\d+)/i)
  return m ? m[1] : null
}

function bodyFingerprint(body: string): string {
  return body
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^(\*|breaking:|just in:|alert:|update:|rt\s+@\w+:?)\s*/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 72)
}

function dedupeTweets<T extends PortedTweet>(items: T[]): T[] {
  // Prefer richer entries first: has videoUrl, has matchedMarketId, newer createdAt
  const ranked = [...items].sort((a, b) => {
    const vidDiff = Number(Boolean(b.videoUrl)) - Number(Boolean(a.videoUrl))
    if (vidDiff !== 0) return vidDiff
    const mktDiff = Number(Boolean(b.matchedMarketId)) - Number(Boolean(a.matchedMarketId))
    if (mktDiff !== 0) return mktDiff
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })

  const seenIds = new Set<string>()
  const seenVideos = new Set<string>()
  const seenBodies = new Set<string>()
  const out: T[] = []

  for (const t of ranked) {
    const statusId = extractStatusId(t.tweetUrl)
    const vidKey = t.videoUrl ? t.videoUrl.split('?')[0] : null
    const fp = bodyFingerprint(t.body)

    if (seenIds.has(t.tweetId)) continue
    if (statusId && seenIds.has(statusId)) continue
    if (vidKey && seenVideos.has(vidKey)) continue
    if (fp.length >= 24 && seenBodies.has(fp)) continue

    seenIds.add(t.tweetId)
    if (statusId) seenIds.add(statusId)
    if (vidKey) seenVideos.add(vidKey)
    if (fp.length >= 24) seenBodies.add(fp)
    out.push(t)
  }

  return out.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
}

function loadLocalCache(): MatchedTweet[] {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? dedupeTweets(parsed) : []
  } catch {
    return []
  }
}

function saveLocalCache(items: MatchedTweet[]) {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(items.slice(0, 60)))
  } catch {}
}

async function upsertTweetsToSupabase(items: MatchedTweet[]) {
  if (items.length === 0) return
  try {
    const rows = items.slice(0, 45).map((t) => ({
      tweet_id: t.tweetId,
      author_handle: t.authorHandle,
      author_name: t.authorName,
      author_avatar: t.authorAvatar ?? null,
      author_verified: t.authorVerified,
      body: t.body,
      media_url: t.mediaUrl ?? null,
      video_url: t.videoUrl ?? null,
      tweet_url: t.tweetUrl,
      category: t.category,
      created_at: t.createdAt,
      cached_at: new Date().toISOString(),
      matched_market_id: t.matchedMarket?.id ?? t.matchedMarketId ?? null,
      matched_perp_coin: t.matchedPerp ?? t.matchedPerpCoin ?? null,
      match_score: t.matchScore ?? null,
      match_reason: t.matchReason ?? null,
      source: t.source ?? 'wire',
    }))
    await supabase.from('twitter_posts').upsert(rows, { onConflict: 'tweet_id' })
  } catch {
    // Table may not be migrated yet; localStorage cache still works seamlessly
  }
}

interface TwitterFeedState {
  tweets: MatchedTweet[]
  loading: boolean
  refreshing: boolean
  importing: boolean
  error: string | null
  lastRefreshedAt: number

  load: (force?: boolean) => Promise<void>
  importTweet: (url: string) => Promise<MatchedTweet>
  /** Looks an X post up and matches it to a live market without adding it to the feed or caching it. */
  lookupTweet: (url: string) => Promise<MatchedTweet>
  setManualMarket: (tweetId: string, market: MarketRef) => Promise<void>
}

export const useTwitterFeedStore = create<TwitterFeedState>((set, get) => ({
  tweets: loadLocalCache(),
  loading: false,
  refreshing: false,
  importing: false,
  error: null,
  lastRefreshedAt: 0,

  load: async (force = false) => {
    const state = get()
    if (state.refreshing) return
    if (!force && state.tweets.length > 0 && Date.now() - state.lastRefreshedAt < REFRESH_COOLDOWN_MS) {
      return
    }

    set({
      loading: state.tweets.length === 0,
      refreshing: true,
      error: null,
    })

    try {
      // 1) Query Supabase specifically for verified matched video reels + matched wire posts
      //    so unmatched rows in twitter_posts can NEVER starve/push matched reels out of the limit!
      const [supaVideosRes, supaMatchedRes, freshWire, jupPool] = await Promise.all([
        Promise.resolve(
          supabase
            .from('twitter_posts')
            .select('*')
            .not('video_url', 'is', null)
            .not('matched_market_id', 'is', null)
            .gte('match_score', 8)
            .order('created_at', { ascending: false })
            .limit(60),
        ).catch(() => ({ data: null, error: true })),
        Promise.resolve(
          supabase
            .from('twitter_posts')
            .select('*')
            .or('and(matched_market_id.not.is.null,match_score.gte.8),matched_perp_coin.not.is.null')
            .order('created_at', { ascending: false })
            .limit(80),
        ).catch(() => ({ data: null, error: true })),
        fetchFreshTwitterWire().catch(() => [] as PortedTweet[]),
        getJupPredictionPool(force).catch(() => []),
      ])

      const supaVideos: PortedTweet[] = Array.isArray((supaVideosRes as any)?.data)
        ? (supaVideosRes as any).data.map(normalizeCachedRow)
        : []
      const supaMatched: PortedTweet[] = Array.isArray((supaMatchedRes as any)?.data)
        ? (supaMatchedRes as any).data.map(normalizeCachedRow)
        : []

      // Merge matched video reels + matched posts + fresh wire (preserve videoUrl + verified Grok matches)
      const byId = new Map<string, PortedTweet>()
      for (const t of [...supaVideos, ...supaMatched]) byId.set(t.tweetId, t)
      for (const t of freshWire) {
        const existing = byId.get(t.tweetId)
        byId.set(t.tweetId, {
          ...t,
          videoUrl: existing?.videoUrl ?? t.videoUrl ?? null,
          mediaUrl: existing?.mediaUrl ?? t.mediaUrl ?? null,
          matchedMarketId: existing?.matchedMarketId ?? t.matchedMarketId ?? null,
          matchedPerpCoin: existing?.matchedPerpCoin ?? t.matchedPerpCoin ?? null,
          matchScore: existing?.matchScore ?? t.matchScore ?? null,
          matchReason: existing?.matchReason ?? t.matchReason ?? null,
        })
      }

      // Dedupe across tweetId, canonical status ID, videoUrl, and normalized headline text
      const allSorted = dedupeTweets(Array.from(byId.values()))
      const videoItems = allSorted.filter((t) => Boolean(t.videoUrl)).slice(0, 50)
      const nonVideoItems = allSorted.filter((t) => !t.videoUrl).slice(0, 35)
      const merged = [...videoItems, ...nonVideoItems]

      // 2) Pre-hydrate unique cached Jupiter marketIds in gentle batches of 4
      //    (prevents keyless 429 bursts that would otherwise drop valid reels!)
      const existingById = new Map(get().tweets.map((t) => [t.tweetId, t]))
      const poolMarketIds = new Set<string>()
      for (const ev of jupPool) {
        poolMarketIds.add(ev.eventId)
        for (const m of ev.markets) poolMarketIds.add(m.marketId)
      }
      const uniqueIdsToWarm = Array.from(
        new Set(
          merged
            .map((t) => (t.matchedMarketId && (t.matchScore ?? 0) >= 8 ? t.matchedMarketId : null))
            .filter((id): id is string => Boolean(id) && !poolMarketIds.has(id!)),
        ),
      )
      for (let i = 0; i < uniqueIdsToWarm.length; i += 4) {
        const batch = uniqueIdsToWarm.slice(i, i + 4)
        await Promise.all(
          batch.map((id) =>
            matchTweetToJupiter({ body: '', category: 'news', cachedMarketId: id, pool: jupPool }).catch(() => null),
          ),
        )
      }

      // 3) Match every tweet to live Jupiter Prediction markets + Jupiter Perps
      const matched: MatchedTweet[] = await Promise.all(
        merged.map(async (tweet) => {
          const prev = existingById.get(tweet.tweetId)
          if (!force && prev?.matchedMarket && !tweet.matchedMarketId) {
            return { ...tweet, matchedMarket: prev.matchedMarket, matchedPerp: prev.matchedPerp }
          }
          const isGrokVerified = tweet.source === 'grok-reels-video'
          // Only trust LLM-verified matches (>= 8) or manual user picks (10) from cache;
          const trustedMarketId =
            tweet.matchedMarketId && tweet.matchScore != null && tweet.matchScore >= 8
              ? tweet.matchedMarketId
              : null
          if (isGrokVerified && !trustedMarketId && !tweet.matchedPerpCoin) {
            return { ...tweet, matchedMarket: null, matchedMarketId: null, matchedPerp: null }
          }
          const res = await matchTweetToJupiter({
            body: tweet.body,
            category: tweet.category,
            cachedMarketId: trustedMarketId,
            cachedPerpCoin: tweet.matchedPerpCoin,
            pool: jupPool,
            allowRemoteSearch: false,
          })
          // If Jupiter transiently failed for a previously hydrated verified reel, keep previous market
          const finalMarket = res.market ?? (prev?.matchedMarket && prev.matchedMarketId === trustedMarketId ? prev.matchedMarket : null)
          return {
            ...tweet,
            matchedMarket: finalMarket,
            matchedMarketId: finalMarket?.id ?? trustedMarketId ?? null,
            matchedPerp: res.perpCoin,
            matchedPerpCoin: res.perpCoin ?? tweet.matchedPerpCoin ?? null,
            matchScore: res.score || tweet.matchScore || null,
          }
        }),
      )

      set({
        tweets: matched,
        loading: false,
        refreshing: false,
        lastRefreshedAt: Date.now(),
      })
      saveLocalCache(matched)
    } catch (e: any) {
      set({
        loading: false,
        refreshing: false,
        error: e?.message ?? 'Failed to load Twitter feed',
      })
    }
  },

  lookupTweet: async (url) => {
    const tweet = await importTweetFromUrl(url, { preview: true })
    const jupPool = await getJupPredictionPool().catch(() => [])
    const res = await matchTweetToJupiter({
      body: tweet.body,
      category: tweet.category,
      pool: jupPool,
      allowRemoteSearch: true,
    })
    return {
      ...tweet,
      matchedMarket: res.market,
      matchedMarketId: res.market?.id ?? null,
      matchedPerp: res.perpCoin,
      matchedPerpCoin: res.perpCoin ?? null,
      matchScore: res.score,
    }
  },

  importTweet: async (url) => {
    set({ importing: true, error: null })
    try {
      const tweet = await importTweetFromUrl(url)
      const jupPool = await getJupPredictionPool().catch(() => [])
      const res = await matchTweetToJupiter({
        body: tweet.body,
        category: tweet.category,
        pool: jupPool,
        allowRemoteSearch: true,
      })

      const enriched: MatchedTweet = {
        ...tweet,
        matchedMarket: res.market,
        matchedMarketId: res.market?.id ?? null,
        matchedPerp: res.perpCoin,
        matchedPerpCoin: res.perpCoin ?? null,
        matchScore: res.score,
      }

      const next = [enriched, ...get().tweets.filter((t) => t.tweetId !== enriched.tweetId)]
      set({ tweets: next, importing: false })
      saveLocalCache(next)
      upsertTweetsToSupabase([enriched])
      return enriched
    } catch (e: any) {
      set({ importing: false, error: e?.message ?? 'Could not import tweet' })
      throw e
    }
  },

  setManualMarket: async (tweetId, market) => {
    const next = get().tweets.map((t) =>
      t.tweetId === tweetId
        ? { ...t, matchedMarket: market, matchedMarketId: market.id, matchScore: 10 }
        : t,
    )
    set({ tweets: next })
    saveLocalCache(next)
    try {
      await supabase
        .from('twitter_posts')
        .update({ matched_market_id: market.id, match_score: 10 })
        .eq('tweet_id', tweetId)
    } catch {}
  },
}))
