// Vercel Cron / Serverless Endpoint: GET /api/cron/sync-reels
// Video-only Reels pipeline ported from Nexus/Priced + matched to live Jupiter Prediction & Perps markets:
//   1. Rotates through batches of 8 accounts from the 179 Nexus curated accounts (priority clippers first)
//   2. Queries xAI Grok (`POST https://api.x.ai/v1/responses` + `x_search`) STRICTLY for video tweets
//   3. Hydrates every candidate via FxTwitter (checking videos, media.all video/gif, AND quote-tweet videos)
//   4. Drops anything without a verified MP4 `video_url` — Reels is 100% video-only
//   5. Matches verified video reels to live Jupiter Prediction markets + SOL/ETH/BTC perps (strict relevance)
//   6. Caches into Supabase `twitter_posts`

// Curated 179 accounts from Nexus/Priced (inlined here so Vercel Node ESM has zero cross-dir import issues;
// mirrors src/data/curatedAccounts.ts).
const CURATED_ACCOUNTS: Record<string, string[]> = {
  crypto: [
    'AshCrypto', 'DeItaone', 'Cointelegraph', 'CoinDesk', 'CoinMarketCap',
    'WatcherGuru', 'MartiniGuyYT', 'CryptoKaleo',
    'lookonchain', 'frankdegods', 'banditxbt', 'cz_binance', 'APompliano', 'balajis',
    'Pentosh1', 'DonAlt', 'rektcapital', 'Jampzey',
    'DefiLlama', 'haydenzadams', 'StaniKulechov',
    'roundtablespace',
  ],
  politics: [
    // ★ Priority clippers — scanned first
    'warmonitors', 'WarMonitorClips', 'sentdefender', 'clashreport', 'Visegrad24',
    'Acyn', 'MarioNawfal', 'CollinRugg', 'RNCResearch',
    'EndWokeness', 'CensoredMen', 'Breaking911',
    'AutisticClip', 'clippedszn', 'whitesocksclips',
    'Reuters', 'FoxNews', 'cspan', 'TIME', 'ABC', 'KTLA',
    'axios', 'politico', 'PunchbowlNews', 'Overton_news',
    'mkraju', 'JakeTapper', 'KenRoth', 'ProPublica',
    'NateSilver538', 'Rasmussen_Poll',
    'unusual_whales', 'JoshKraushaar', 'wendyp4545', 'BadlandsMedia_',
    'disclosetv',
    'gc22gc', 'Bannons_WarRoom', 'seanhannity', 'realcandaceo',
    'dom_lucre', 'amconmag', 'realstewpeters', 'WhiteHouse',
    'AOC', 'SenSanders', 'ProudSocialist',
    'TexasTribune',
    'Osint613', 'bricsinfo', 'RT_com', 'OC_Scanner',
    'AdameMedia', 'ME_Observer_', 'jvnior', 'tmt_arabic', 'upholdreality',
    'GlobeEyeNews', 'TheInsiderPaper', 'remarks',
    'factpostnews', 'GeneralMCNews',
    'VigilantFox', 'atrupar', 'thechiefnerd',
    'JimHansonDC', 'cwebbonline', 'iAnonPatriot',
    'krystalball', 'megynkelly', 'RealAlexJones', 'joeroganhq',
    'ProjectLincoln', 'RpsAgainstTrump', 'afneil',
    'krassenstein', 'landpalestine', 'samanthataghoy', 'disclosureorg',
  ],
  macro: [
    'KobeissiLetter', 'zerohedge', 'FirstSquawk',
    'DianeSwonk', 'charliebilello', 'stlouisfed',
    'Micro2Macr0', 'MikybullCrypto', 'SvartHette', 'elerianm',
    'SpencerHakimian',
    'MilkRoadMacro', 'BrianFeroldi',
    'dlacalle_IA', 'Stefan_B_Trades',
  ],
  sports: [
    'ShamsCharania', 'ChrisBHaynes', 'TheSteinLine', 'anthonyVslater',
    'ByJayKing', 'klchouinard',
    'AdamSchefter', 'RapSheet', 'TomPelissero', 'MikeGarafolo',
    'JayGlazer', 'schadjoe', 'TroyRenck', 'BoBrack',
    'JeffPassan', 'JonHeyman', 'PitchingNinja',
    'FabrizioRomano', 'diMarzio',
    'VincenzoLandino',
    'Rivals', 'CollegeFBPortal',
    'HLTVorg', 'TheCSTimes',
    'FriedgeHNIC', 'PierreVLeBrun',
    'arielhelwani',
    'Olympics', 'Bachscore', 'iocmedia', 'TeamCanada',
    'BleacherReport', 'ESPN', 'EmmanuelAcho',
    'FadeAwayMedia', 'barstoolsports',
    'thehoopcentral', 'fullcourtpass', 'brickcenter_',
    'happypunch', 'champdsrds',
  ],
  weather: [
    'ryanhallyall', 'MatthewCappucci', 'MaxVelocityWX',
    'SCweather_wx', 'rushtropicalwx',
    'JimCantore',
    'judah47', 'NWSWPC', 'RyanMaue', 'CIMSS_satellite',
    'NWS', 'NOAANSSL',
    'wfaaweather', 'BigJoeBastardi',
  ],
  culture: [
    'SaycheeseDGTL', 'ViralVideos',
    'Akademiks', 'Rap', 'DailyLoud',
    'PopCrave', 'PopBase', 'TheShadeRoom', 'Bossip',
    'billboard', 'pitchfork', 'Complex',
    'THR', 'Variety',
    'DramaAlert', 'Fasc1nate', 'HeatCulture13',
    'EsposaViral', 'VintageFB',
    'xxl', 'tmz', 'fearedbuck', 'killakreww',
  ],
  tech: [
    'AnthropicAI', 'OpenAI', 'GoogleAI', 'NVIDIAAI',
    'gdb', 'karpathy', 'mattshumer_',
    'pmarca',
    'TechCrunch', 'WIRED', 'verge', 'chrissyfarr', 'oliviasolon',
    'Ronald_vanLoon', 'KirkDBorne', 'baxiabhishek',
    'shiri_shh', 'furkangozukara',
  ],
  polymarket: [
    'Polymarket', 'Kalshi',
    '0x_Discover', 'CarOnPolymarket', 'MrWhale',
    'nikitabier', 'LunarCrush', 'AlliumLabs', 'Barchart', 'neilksethi',
    'rawsalerts',
  ],
}

const JUP_PRED_BASE = 'https://api.jup.ag/prediction/v1'
const XAI_RESPONSES_URL = 'https://api.x.ai/v1/responses'
const XAI_CHAT_URL = 'https://api.x.ai/v1/chat/completions'
const ACCOUNTS_PER_BATCH = 8

interface LiveJupMarket {
  marketId: string
  question: string
  category: string
  yesPct: number
}

interface RawGrokTweet {
  author: string
  text: string
  url: string
  has_video?: boolean
  category: string
}

interface FxMediaResult {
  imageUrl: string | null
  videoUrl: string | null
}

// Build handle -> category lookup + batched queries per category
const ACCOUNT_CATEGORY = new Map<string, string>()
const BATCHES_BY_CATEGORY: Record<string, string[]> = {}

for (const [cat, handles] of Object.entries(CURATED_ACCOUNTS)) {
  const normCat = cat === 'polymarket' ? 'crypto' : cat === 'weather' ? 'macro' : cat
  for (const h of handles) ACCOUNT_CATEGORY.set(h.toLowerCase(), normCat)
  const batches: string[] = []
  for (let i = 0; i < handles.length; i += ACCOUNTS_PER_BATCH) {
    const slice = handles.slice(i, i + ACCOUNTS_PER_BATCH)
    batches.push(slice.map((h) => `from:@${h}`).join(' OR '))
  }
  BATCHES_BY_CATEGORY[cat] = batches
}

function getBatchesForRun(rotation: number): Array<{ category: string; query: string }> {
  // Always hit priority video clippers across 4 diverse categories per run so it fits comfortably inside Vercel timeout
  const catOrder = ['politics', 'crypto', 'sports', 'culture', 'macro', 'tech', 'polymarket']
  const picks: Array<{ category: string; query: string }> = []
  // Always include batch 0 (priority clippers) or rotated politics + crypto + sports/culture + macro/tech
  const chosenCats = [
    'politics',
    'crypto',
    rotation % 2 === 0 ? 'sports' : 'culture',
    catOrder[4 + (rotation % 3)],
  ]
  for (const cat of chosenCats) {
    const batches = BATCHES_BY_CATEGORY[cat]
    if (!batches || batches.length === 0) continue
    const idx = rotation % batches.length
    picks.push({
      category: cat === 'polymarket' ? 'crypto' : cat,
      query: batches[idx],
    })
  }
  return picks
}

async function fetchLiveJupMarkets(): Promise<LiveJupMarket[]> {
  const apiKey = (process.env.VITE_JUP_API_KEY || process.env.JUP_API_KEY || '').trim()
  const headers: Record<string, string> = {}
  if (apiKey) headers['x-api-key'] = apiKey

  const queries = [
    '/events?includeMarkets=true&filter=trending&start=0&end=30',
    '/events?includeMarkets=true&filter=live&start=0&end=20',
    '/events?includeMarkets=true&category=politics&start=0&end=20',
    '/events?includeMarkets=true&category=crypto&start=0&end=20',
    '/events?includeMarkets=true&category=economics&start=0&end=15',
    '/events?includeMarkets=true&category=sports&start=0&end=15',
    '/events?includeMarkets=true&category=culture&start=0&end=12',
    '/events?includeMarkets=true&category=tech&start=0&end=12',
  ]

  const settled = await Promise.allSettled(
    queries.map((q) => fetch(`${JUP_PRED_BASE}${q}`, { headers }).then((r) => (r.ok ? r.json() : null))),
  )

  const seen = new Set<string>()
  const out: LiveJupMarket[] = []

  for (const res of settled) {
    if (res.status !== 'fulfilled' || !res.value?.data) continue
    for (const ev of res.value.data) {
      const evTitle = String(ev?.metadata?.title ?? '')
      const cat = String(ev?.category ?? 'crypto').toLowerCase()
      const markets: any[] = Array.isArray(ev?.markets) ? ev.markets : []
      // Cap 3 submarkets per event so a single multi-outcome event never crowds out other categories
      let addedFromEvent = 0
      for (const m of markets) {
        if (m?.status !== 'open' || !m?.marketId) continue
        const id = String(m.marketId)
        if (seen.has(id)) continue
        seen.add(id)
        const buyYes = Number(m?.pricing?.buyYesPriceUsd ?? 500_000) / 1_000_000
        const mTitle = String(m.title ?? '')
        const question =
          markets.length > 1 && mTitle && mTitle !== evTitle ? `${evTitle} — ${mTitle}` : evTitle || mTitle
        if (!question) continue
        out.push({
          marketId: id,
          question: question.slice(0, 120),
          category: cat,
          yesPct: Math.round(Math.max(1, Math.min(99, buyYes * 100))),
        })
        addedFromEvent++
        if (out.length >= 110) return out
        if (addedFromEvent >= 3) break
      }
    }
  }
  return out
}

function extractResponseText(json: any): string {
  if (typeof json?.output_text === 'string' && json.output_text.trim()) return json.output_text
  const outputs: any[] = Array.isArray(json?.output) ? json.output : []
  const chunks: string[] = []
  for (const item of outputs) {
    if (typeof item?.text === 'string') chunks.push(item.text)
    if (Array.isArray(item?.content)) {
      for (const c of item.content) {
        if (typeof c?.text === 'string') chunks.push(c.text)
      }
    }
  }
  return chunks.join('\n')
}

async function searchVideoTweetsBatch(
  apiKey: string,
  model: string,
  batch: { category: string; query: string },
): Promise<RawGrokTweet[]> {
  const fromDate = new Date(Date.now() - 48 * 3600 * 1000).toISOString().slice(0, 10)
  const toDate = new Date().toISOString().slice(0, 10)

  try {
    const res = await fetch(XAI_RESPONSES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        instructions:
          'Search X for the NEWEST tweets from these curated accounts that contain an EMBEDDED VIDEO or VIDEO CLIP. ' +
          'ONLY return tweets with video (skip text-only and photo-only tweets). Max 10 tweets, sorted newest first. ' +
          'Return STRICT JSON only: {"tweets":[{"author":"@handle","text":"full tweet text","url":"https://x.com/handle/status/123","has_video":true}]}. No commentary.',
        input: batch.query,
        tools: [{ type: 'x_search', from_date: fromDate, to_date: toDate }],
        temperature: 0,
        max_output_tokens: 2400,
      }),
    })
    if (!res.ok) return []
    const json = await res.json()
    const text = extractResponseText(json)
    const match = text.match(/\{[\s\S]*\}/)
    if (!match) return []
    const parsed = JSON.parse(match[0])
    const list: any[] = Array.isArray(parsed?.tweets) ? parsed.tweets : []
    return list
      .filter((t) => t?.url && /\/status\/\d+/.test(String(t.url)))
      .slice(0, 10)
      .map((t) => ({
        author: String(t.author ?? '').replace(/^@/, ''),
        text: String(t.text ?? '').trim(),
        url: String(t.url).split('?')[0],
        has_video: t.has_video !== false,
        category: batch.category,
      }))
  } catch {
    return []
  }
}

// Nexus exact FxTwitter video extractor (checks videos, media.all video/gif, AND quoted tweet videos)
function extractVideoFromFxTweet(tweetObj: any): FxMediaResult | null {
  if (!tweetObj?.media) return null
  const videos = tweetObj.media.videos
  if (Array.isArray(videos) && videos.length > 0 && videos[0]?.url) {
    return {
      imageUrl: videos[0].thumbnail_url ?? null,
      videoUrl: videos[0].url,
    }
  }
  const all = tweetObj.media.all
  if (Array.isArray(all)) {
    const vid = all.find((m: any) => (m?.type === 'video' || m?.type === 'gif') && m?.url)
    if (vid) {
      return {
        imageUrl: vid.thumbnail_url ?? null,
        videoUrl: vid.url,
      }
    }
  }
  return null
}

async function hydrateVideoTweet(raw: RawGrokTweet) {
  const m = raw.url.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,20})\/status\/(\d+)/i)
  if (!m) return null
  const [, handle, tweetId] = m

  try {
    const res = await fetch(`https://api.fxtwitter.com/${handle}/status/${tweetId}`, {
      headers: { 'User-Agent': 'yuso-reels/1.0' },
    })
    if (!res.ok) return null
    const json: any = await res.json()
    const t = json?.tweet
    if (!t?.text) return null

    // Check main tweet media first, then quoted tweet media (e.g. quoting an ESPN/clip video)
    const media = extractVideoFromFxTweet(t) ?? (t.quote ? extractVideoFromFxTweet(t.quote) : null)
    // VIDEO-ONLY GATE: skip anything without a real playable video_url
    if (!media?.videoUrl) return null

    const resolvedHandle = String(t.author?.screen_name ?? handle)
    const mappedCat = ACCOUNT_CATEGORY.get(resolvedHandle.toLowerCase()) ?? raw.category
    const category = ['crypto', 'politics', 'macro', 'sports', 'culture', 'tech'].includes(mappedCat)
      ? mappedCat
      : 'crypto'

    return {
      tweet_id: String(t.id ?? tweetId),
      author_handle: resolvedHandle,
      author_name: String(t.author?.name ?? resolvedHandle),
      author_avatar: t.author?.avatar_url ?? null,
      author_verified: Boolean(t.author?.verified ?? true),
      body: String(t.text).trim(),
      media_url: media.imageUrl,
      video_url: media.videoUrl,
      tweet_url: `https://x.com/${resolvedHandle}/status/${tweetId}`,
      category,
      created_at: t.created_timestamp
        ? new Date(Number(t.created_timestamp) * 1000).toISOString()
        : new Date().toISOString(),
      cached_at: new Date().toISOString(),
      source: 'grok-reels-video',
    }
  } catch {
    return null
  }
}

function detectPerpCoin(text: string): 'SOL' | 'ETH' | 'BTC' | null {
  const s = text.toLowerCase()
  if (/(\$sol\b|\bsolana\b|\bjupiter\b|\bjlp\b|\bphantom\b)/.test(s)) return 'SOL'
  if (/(\$btc\b|\bbitcoin\b|\bibit\b|\bmicrostrategy\b)/.test(s)) return 'BTC'
  if (/(\$eth\b|\bethereum\b|\bvitalik\b|\bether\b)/.test(s)) return 'ETH'
  return null
}

// Strict Nexus-style Grok semantic matcher in one batched chat call
async function matchVideosToJupMarkets(
  apiKey: string,
  model: string,
  videos: Array<{ tweet_id: string; body: string; category: string }>,
  markets: LiveJupMarket[],
): Promise<Map<string, { marketId: string | null; perpCoin: 'SOL' | 'ETH' | 'BTC' | null; reason: string | null }>> {
  const out = new Map<string, { marketId: string | null; perpCoin: 'SOL' | 'ETH' | 'BTC' | null; reason: string | null }>()
  if (videos.length === 0 || markets.length === 0) return out

  const validById = new Map(markets.map((m) => [m.marketId, m]))
  const marketLines = markets.slice(0, 100).map((m) => `${m.marketId} | [${m.category}] ${m.question} (${m.yesPct}% Yes)`).join('\n')
  const tweetLines = videos.map((v) => `${v.tweet_id} | [${v.category}] ${v.body.replace(/\s+/g, ' ').slice(0, 260)}`).join('\n')

  const openaiKey = (process.env.OPENAI_API_KEY || '').trim()
  const useOpenAI = Boolean(openaiKey && process.env.PREFER_OPENAI !== 'false')
  const chatUrl = useOpenAI ? 'https://api.openai.com/v1/chat/completions' : XAI_CHAT_URL
  const chatKey = useOpenAI ? openaiKey : apiKey
  const chatModel = useOpenAI ? (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim() : model

  const prompt = [
    'You are an ultra-strict financial prediction market & perps matcher.',
    'Match a video tweet to a Jupiter marketId ONLY if watching the clip gives a trader directly actionable info that moves that exact market.',
    'STRICT REJECTION RULES (return marketId: null whenever in doubt):',
    '- NEVER match based on a single shared word (e.g. "Academy", "City", "United", "Open", "Gold", "Chicago").',
    '- NEVER match war/geopolitics/politics/crypto/tech/news tweets to sports or esports markets (or vice versa).',
    '- Set perpCoin to "SOL", "ETH", or "BTC" ONLY if the video directly discusses or moves that crypto asset (otherwise null).',
    '',
    'LIVE JUPITER MARKETS:',
    marketLines,
    '',
    'VIDEO TWEETS:',
    tweetLines,
    '',
    'Return STRICT JSON array only: [{"tweet_id":"...","marketId":"...|null","perpCoin":"SOL|ETH|BTC|null","reason":"5-word angle or null"}]',
  ].join('\n')

  try {
    const res = await fetch(chatUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${chatKey}`,
      },
      body: JSON.stringify({
        model: chatModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0,
        max_tokens: 1600,
      }),
    })
    if (!res.ok) return out
    const json: any = await res.json()
    const content = String(json?.choices?.[0]?.message?.content ?? '')
    const start = content.indexOf('[')
    const end = content.lastIndexOf(']')
    if (start === -1 || end <= start) return out
    const parsed = JSON.parse(content.slice(start, end + 1))
    if (!Array.isArray(parsed)) return out

    const videoCatMap = new Map(videos.map((v) => [v.tweet_id, v.category]))
    for (const item of parsed) {
      const id = String(item?.tweet_id ?? '')
      if (!id) continue
      const rawMid = item?.marketId ? String(item.marketId) : null
      const mkt = rawMid ? validById.get(rawMid) : null
      const vCat = videoCatMap.get(id) ?? 'crypto'
      const mCat = mkt?.category ?? ''
      const crossSportsBad =
        ((mCat === 'sports' || mCat === 'esports') && vCat !== 'sports') ||
        (vCat === 'sports' && mCat !== 'sports' && mCat !== 'esports')
      const marketId = mkt && !crossSportsBad ? mkt.marketId : null
      const perpCoin =
        item?.perpCoin === 'SOL' || item?.perpCoin === 'ETH' || item?.perpCoin === 'BTC'
          ? item.perpCoin
          : null
      const reason = marketId && item?.reason ? String(item.reason).slice(0, 120) : null
      out.set(id, { marketId, perpCoin, reason })
    }
  } catch {}
  return out
}

async function upsertRows(rows: any[]): Promise<{ ok: boolean; status: number }> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key || rows.length === 0) return { ok: false, status: 0 }

  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates',
  }

  let res = await fetch(`${url}/rest/v1/twitter_posts?on_conflict=tweet_id`, {
    method: 'POST',
    headers,
    body: JSON.stringify(rows),
  })

  if (!res.ok) {
    const stripped = rows.map(({ video_url: _v, match_reason: _r, ...rest }) => rest)
    res = await fetch(`${url}/rest/v1/twitter_posts?on_conflict=tweet_id`, {
      method: 'POST',
      headers,
      body: JSON.stringify(stripped),
    })
  }
  return { ok: res.ok, status: res.status }
}

export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'application/json')

  const cronSecret = (process.env.CRON_SECRET || '').trim()
  if (cronSecret) {
    const authHeader = String(req.headers?.authorization ?? '')
    const querySecret = String(req.query?.secret ?? '')
    if (authHeader !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      res.status(401).json({ error: 'Unauthorized' })
      return
    }
  }

  const xaiKey = (process.env.XAI_API_KEY || '').trim()
  if (!xaiKey) {
    res.status(200).json({
      ok: false,
      skipped: true,
      reason: 'Set XAI_API_KEY in Vercel env vars to activate Grok video Reels sync.',
    })
    return
  }

  try {
    const model = (process.env.XAI_MODEL || 'grok-4.20-0309-non-reasoning').trim()
    const rotation = req.query?.rotation != null
      ? Number(req.query.rotation) || 0
      : Math.floor(Date.now() / (15 * 60 * 1000))

    const batches = getBatchesForRun(rotation)

    // 1) Fetch live Jupiter markets + Grok video tweet batches in parallel
    const [markets, ...batchResults] = await Promise.all([
      fetchLiveJupMarkets(),
      ...batches.map((b) => searchVideoTweetsBatch(xaiKey, model, b)),
    ])

    // Dedupe raw candidate tweets by status URL
    const rawByUrl = new Map<string, RawGrokTweet>()
    for (const list of batchResults) {
      for (const item of list) {
        if (!rawByUrl.has(item.url)) rawByUrl.set(item.url, item)
      }
    }
    const candidates = Array.from(rawByUrl.values()).slice(0, 32)

    // 2) Hydrate via FxTwitter & enforce STRICT VIDEO-ONLY gate
    const hydratedVideos = (
      await Promise.all(candidates.map((c) => hydrateVideoTweet(c)))
    ).filter((x): x is NonNullable<typeof x> => x !== null)

    const byId = new Map(hydratedVideos.map((v) => [v.tweet_id, v]))
    const uniqueVideos = Array.from(byId.values())

    // 3) Strict semantic match to live Jupiter Prediction markets + Perps
    const matches = await matchVideosToJupMarkets(xaiKey, model, uniqueVideos, markets)

    const rows = uniqueVideos.map((v) => {
      const m = matches.get(v.tweet_id)
      const perpCoin = m?.perpCoin ?? detectPerpCoin(v.body)
      return {
        ...v,
        matched_market_id: m?.marketId ?? null,
        matched_perp_coin: perpCoin,
        match_score: m?.marketId ? 9.5 : perpCoin ? 8.0 : 0,
        match_reason: m?.reason ?? null,
      }
    })

    const db = await upsertRows(rows)

    res.status(200).json({
      ok: true,
      mode: 'video-only',
      model,
      rotation,
      batchesScanned: batches.map((b) => b.category),
      marketsIndexed: markets.length,
      grokCandidates: candidates.length,
      verifiedVideos: rows.length,
      matchedToJupiter: rows.filter((r) => Boolean(r.matched_market_id || r.matched_perp_coin)).length,
      supabaseStatus: db.status,
      ranAt: new Date().toISOString(),
    })
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? 'Sync failed' })
  }
}
