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
  wordSet: Set<string>
}

const MATCH_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were', 'will', 'have', 'has', 'had',
  'not', 'but', 'you', 'your', 'they', 'their', 'about', 'into', 'over', 'after', 'before', 'just', 'breaking',
  'news', 'update', 'says', 'said', 'report', 'reports', 'according', 'more', 'than', 'been', 'being', 'would',
  'could', 'should', 'what', 'when', 'where', 'who', 'why', 'how', 'all', 'any', 'out', 'new', 'now', 'today',
  'year', 'years', 'month', 'week', 'day', 'time', 'first', 'last', 'next', 'under', 'most', 'very', 'also',
  'here', 'there', 'only', 'still', 'back', 'even', 'much', 'many', 'make', 'made', 'take', 'get', 'got', 'via',
  'per', 'yes', 'no', 'can', 'does', 'did', 'its', 'his', 'her', 'our', 'which', 'while', 'during', 'between',
])

const MATCH_AMBIGUOUS = new Set([
  'academy', 'city', 'state', 'united', 'national', 'world', 'open', 'gold', 'cup', 'league', 'series',
  'game', 'match', 'winner', 'champion', 'final', 'round', 'season', 'team', 'club', 'prize', 'host',
  'chicago', 'boston', 'miami', 'dallas', 'houston', 'denver', 'seattle', 'atlanta', 'detroit', 'phoenix',
  'angeles', 'francisco', 'washington', 'california', 'texas', 'florida', 'york', 'american', 'america',
  'white', 'green', 'black', 'red', 'blue', 'king', 'young', 'hill', 'long', 'wood', 'smith', 'james', 'john',
  '2025', '2026', '2027', '2028', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'high', 'low', 'price', 'market', 'hit', 'reach', 'before',
])

const MATCH_ALIASES: Record<string, string[]> = {
  btc: ['bitcoin'], bitcoin: ['btc'], eth: ['ethereum'], ethereum: ['eth'], sol: ['solana'], solana: ['sol'],
  fomc: ['fed', 'rate', 'powell'], fed: ['fomc', 'powell', 'federal'], cpi: ['inflation'],
  oil: ['crude', 'wti'], crude: ['oil', 'wti'], wti: ['oil', 'crude'],
  gta: ['gta6', 'grand', 'theft', 'auto', 'rockstar'], gta6: ['gta', 'grand', 'theft', 'auto', 'rockstar'],
  nvda: ['nvidia'], tsla: ['tesla'], elon: ['musk'], musk: ['elon'],
  lebanon: ['beirut'], beirut: ['lebanon'],
}

const SPORTS_CATS = new Set(['sports', 'esports'])

function extractMatchWords(text: string): Set<string> {
  const cleaned = text.replace(/https?:\/\/\S+/gi, ' ').replace(/[^a-zA-Z0-9\s]/g, ' ').toLowerCase()
  const out = new Set<string>()
  for (const w of cleaned.split(/\s+/)) {
    if (w.length < 3 || MATCH_STOPWORDS.has(w)) continue
    out.add(w)
    const exp = MATCH_ALIASES[w]
    if (exp) for (const e of exp) out.add(e)
  }
  return out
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

const TOPIC_VIDEO_QUERIES: Array<{ category: string; query: string }> = [
  { category: 'crypto', query: '(bitcoin OR solana OR ethereum OR polymarket) filter:native_video' },
  { category: 'politics', query: '(trump OR tariff OR iran OR ukraine OR senate) filter:native_video' },
  { category: 'macro', query: '(fed OR powell OR oil OR recession OR inflation OR cpi) filter:native_video' },
  { category: 'sports', query: '(nba OR nfl OR ufc OR premier league OR champions league) filter:native_video' },
  { category: 'tech', query: '(openai OR nvidia OR tesla OR anthropic OR elon musk) filter:native_video' },
]

function getBatchesForRun(rotation: number): Array<{ category: string; query: string }> {
  // 3 rotating curated clipper batches + 1 high-yield market-topic video query per run
  const catOrder = ['politics', 'crypto', 'sports', 'culture', 'macro', 'tech', 'polymarket']
  const picks: Array<{ category: string; query: string }> = []
  const chosenCats = [
    'politics',
    'crypto',
    catOrder[2 + (rotation % 5)],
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
  picks.push(TOPIC_VIDEO_QUERIES[rotation % TOPIC_VIDEO_QUERIES.length])
  return picks
}

const SPORTS_TEXT_RE = /\b(nba|nfl|mlb|nhl|ufc|mma|f1|formula 1|premier league|champions league|world cup|super bowl|playoffs|espn|lakers|celtics|warriors|knicks|thunder|nuggets|bucks|heat|sixers|chiefs|eagles|bills|ravens|cowboys|49ers|dodgers|yankees|mets|arsenal|liverpool|chelsea|madrid|barcelona|lebron|curry|mahomes|ohtani|jokic|wembanyama|knockout|touchdown|dunk|home run|counter-strike|cs2|valorant|esports)\b/i

function jupHeaders(): Record<string, string> {
  const apiKey = (process.env.VITE_JUP_API_KEY || process.env.JUP_API_KEY || '').trim()
  return apiKey ? { 'x-api-key': apiKey } : {}
}

function parseJupEventsToMarkets(events: any[], seen: Set<string>, capPerEvent = 4): LiveJupMarket[] {
  const out: LiveJupMarket[] = []
  for (const ev of events) {
    const evTitle = String(ev?.metadata?.title ?? '').trim()
    const cat = String(ev?.category ?? 'crypto').toLowerCase()
    const markets: any[] = Array.isArray(ev?.markets) ? ev.markets : []
    let addedFromEvent = 0
    for (const m of markets) {
      if (m?.status !== 'open' || !m?.marketId) continue
      const id = String(m.marketId)
      if (seen.has(id)) continue
      const buyYes = Number(m?.pricing?.buyYesPriceUsd ?? 0) / 1_000_000
      const sellYes = Number(m?.pricing?.sellYesPriceUsd ?? 0) / 1_000_000
      const prob = buyYes > 0 && sellYes > 0 ? (buyYes + sellYes) / 2 : (buyYes || sellYes || 0.5)
      const yesPct = Math.round(Math.max(1, Math.min(99, prob * 100)))
      if (markets.length > 1 && yesPct < 4) continue
      seen.add(id)
      const mTitle = String(m.title ?? '').trim()
      const question =
        markets.length > 1 && mTitle && mTitle !== evTitle ? `${evTitle} — ${mTitle}` : evTitle || mTitle
      if (!question) continue
      out.push({
        marketId: id,
        question: question.slice(0, 140),
        category: cat,
        yesPct,
        wordSet: extractMatchWords(`${evTitle} ${mTitle}`),
      })
      addedFromEvent++
      if (addedFromEvent >= capPerEvent) break
    }
  }
  return out
}

async function fetchLiveJupMarkets(): Promise<LiveJupMarket[]> {
  const headers = jupHeaders()
  const queries = [
    '/events?includeMarkets=true&filter=trending&start=0&end=45',
    '/events?includeMarkets=true&filter=live&start=0&end=30',
    '/events?includeMarkets=true&category=politics&start=0&end=40',
    '/events?includeMarkets=true&category=crypto&start=0&end=40',
    '/events?includeMarkets=true&category=economics&start=0&end=35',
    '/events?includeMarkets=true&category=sports&start=0&end=35',
    '/events?includeMarkets=true&category=culture&start=0&end=35',
    '/events?includeMarkets=true&category=tech&start=0&end=35',
  ]

  const settled = await Promise.allSettled(
    queries.map((q) => fetch(`${JUP_PRED_BASE}${q}`, { headers }).then((r) => (r.ok ? r.json() : null))),
  )

  const seen = new Set<string>()
  const out: LiveJupMarket[] = []
  for (const res of settled) {
    if (res.status !== 'fulfilled' || !Array.isArray(res.value?.data)) continue
    out.push(...parseJupEventsToMarkets(res.value.data, seen, 4))
    if (out.length >= 450) break
  }
  return out.slice(0, 450)
}

const liveSearchCache = new Map<string, LiveJupMarket[]>()

function buildJupiterSearchQueries(body: string): string[] {
  const cleaned = body.replace(/https?:\/\/\S+/gi, ' ').replace(/@[A-Za-z0-9_]+/g, ' ').replace(/[^\w\s$'-]/g, ' ')
  const tokens = cleaned.split(/\s+/).filter(Boolean)
  const proper: string[] = []
  for (const raw of tokens) {
    const clean = raw.replace(/^\$/, '').replace(/^['-]+|['-]+$/g, '')
    const low = clean.toLowerCase()
    if (clean.length < 3 || MATCH_STOPWORDS.has(low) || MATCH_AMBIGUOUS.has(low)) continue
    if (/^[A-Z]/.test(clean) || raw.startsWith('$') || /^[A-Z0-9]{2,6}$/.test(clean)) {
      if (!proper.includes(clean)) proper.push(clean)
    }
  }
  const fallbackWords = Array.from(extractMatchWords(body)).filter((w) => !MATCH_AMBIGUOUS.has(w))
  const queries: string[] = []
  if (proper.length >= 2) queries.push(proper.slice(0, 2).join(' '))
  if (proper.length >= 1) queries.push(proper[0])
  if (queries.length === 0 && fallbackWords.length > 0) queries.push(fallbackWords.slice(0, 2).join(' '))
  return Array.from(new Set(queries)).slice(0, 2)
}

async function searchLiveJupForTweet(body: string): Promise<LiveJupMarket[]> {
  const queries = buildJupiterSearchQueries(body)
  if (queries.length === 0) return []
  const headers = jupHeaders()
  const seen = new Set<string>()
  const out: LiveJupMarket[] = []
  for (const q of queries) {
    const key = q.toLowerCase()
    let found = liveSearchCache.get(key)
    if (!found) {
      try {
        const res = await fetch(`${JUP_PRED_BASE}/events/search?query=${encodeURIComponent(q)}&limit=10`, { headers })
        const json = res.ok ? await res.json() : null
        found = parseJupEventsToMarkets(Array.isArray(json?.data) ? json.data : [], new Set<string>(), 3)
      } catch {
        found = []
      }
      liveSearchCache.set(key, found)
    }
    for (const m of found) {
      if (!seen.has(m.marketId)) { seen.add(m.marketId); out.push(m) }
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

// Nexus 2-stage grounded matcher: Stage 1 static + live Jupiter /events/search -> Stage 2 per-tweet numbered LLM judge
async function getCandidatesForVideo(body: string, tweetCat: string, markets: LiveJupMarket[]): Promise<LiveJupMarket[]> {
  const words = extractMatchWords(body)
  if (words.size === 0) return []
  const isSportsTweet = tweetCat === 'sports' || SPORTS_TEXT_RE.test(body)

  const scorePool = (pool: LiveJupMarket[], requireOverlap: boolean) => {
    const scored: Array<{ market: LiveJupMarket; score: number }> = []
    for (const m of pool) {
      if (SPORTS_CATS.has(m.category) && !isSportsTweet) continue
      if (tweetCat === 'sports' && !SPORTS_CATS.has(m.category) && !SPORTS_TEXT_RE.test(m.question)) continue
      let total = 0
      let specific = 0
      for (const w of words) {
        if (m.wordSet.has(w)) {
          total++
          if (!MATCH_AMBIGUOUS.has(w)) specific++
        }
      }
      if (requireOverlap && specific === 0 && total < 3) continue
      if (!requireOverlap && specific === 0 && total < 1) continue
      scored.push({ market: m, score: specific * 3 + total })
    }
    return scored
  }

  const merged = new Map<string, { market: LiveJupMarket; score: number }>()
  for (const s of scorePool(markets, true).sort((a, b) => b.score - a.score).slice(0, 6)) {
    merged.set(s.market.marketId, s)
  }
  if (merged.size < 4) {
    const searched = await searchLiveJupForTweet(body)
    for (const s of scorePool(searched, false)) {
      const prev = merged.get(s.market.marketId)
      if (!prev || s.score > prev.score) merged.set(s.market.marketId, s)
    }
  }
  return Array.from(merged.values()).sort((a, b) => b.score - a.score).slice(0, 8).map((s) => s.market)
}

async function matchVideosToJupMarkets(
  apiKey: string,
  model: string,
  videos: Array<{ tweet_id: string; body: string; category: string }>,
  markets: LiveJupMarket[],
): Promise<Map<string, { marketId: string | null; question: string | null; perpCoin: 'SOL' | 'ETH' | 'BTC' | null; reason: string | null }>> {
  const out = new Map<string, { marketId: string | null; question: string | null; perpCoin: 'SOL' | 'ETH' | 'BTC' | null; reason: string | null }>()
  if (videos.length === 0 || markets.length === 0) return out

  const openaiKey = (process.env.OPENAI_API_KEY || '').trim()
  const useOpenAI = Boolean(openaiKey && process.env.PREFER_OPENAI !== 'false')
  const chatUrl = useOpenAI ? 'https://api.openai.com/v1/chat/completions' : XAI_CHAT_URL
  const chatKey = useOpenAI ? openaiKey : apiKey
  const chatModel = useOpenAI ? (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim() : model

  const CONCURRENCY = 6
  for (let i = 0; i < videos.length; i += CONCURRENCY) {
    const slice = videos.slice(i, i + CONCURRENCY)
    await Promise.all(
      slice.map(async (v) => {
        const perpCoin = detectPerpCoin(v.body)
        const candidates = await getCandidatesForVideo(v.body, v.category, markets)
        if (candidates.length === 0) {
          out.set(v.tweet_id, { marketId: null, question: null, perpCoin, reason: null })
          return
        }
        const list = candidates
          .map((c, idx) => `${idx + 1}. [${c.category}] ${c.question} (${c.yesPct}% Yes)`)
          .join('\n')
        const prompt = [
          'You are a sharp, accurate financial prediction market matcher.',
          `Pick a number (1-${candidates.length}) if the video tweet is genuinely relevant to that market (news, clip, commentary, or data about that same person, policy, asset, team, conflict, or event).`,
          'Return {"choice":0,"reason":null} if NONE of the candidates actually relate to what the tweet is about (never force unrelated matches on a single coincidental word).',
          '',
          `TWEET: "${v.body.replace(/\s+/g, ' ').slice(0, 320)}"`,
          '',
          'CANDIDATE MARKETS:',
          list,
          '',
          `Return STRICT JSON only: {"choice": 0-${candidates.length}, "reason": "5-word connection or null"}`,
        ].join('\n')

        try {
          const res = await fetch(chatUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chatKey}` },
            body: JSON.stringify({
              model: chatModel,
              messages: [{ role: 'user', content: prompt }],
              temperature: 0,
              max_tokens: 120,
            }),
          })
          if (!res.ok) {
            out.set(v.tweet_id, { marketId: null, question: null, perpCoin, reason: null })
            return
          }
          const json: any = await res.json()
          const content = String(json?.choices?.[0]?.message?.content ?? '')
          const m = content.match(/\{[\s\S]*\}/)
          const parsed = m ? JSON.parse(m[0]) : null
          const choice = Number(parsed?.choice ?? 0)
          if (Number.isInteger(choice) && choice >= 1 && choice <= candidates.length) {
            const chosen = candidates[choice - 1]
            const reason = parsed?.reason ? String(parsed.reason).slice(0, 120) : null
            out.set(v.tweet_id, { marketId: chosen.marketId, question: chosen.question, perpCoin, reason })
          } else {
            out.set(v.tweet_id, { marketId: null, question: null, perpCoin, reason: null })
          }
        } catch {
          out.set(v.tweet_id, { marketId: null, question: null, perpCoin, reason: null })
        }
      }),
    )
  }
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

    const sampleMatches = rows
      .filter((r) => Boolean(r.matched_market_id || r.matched_perp_coin))
      .slice(0, 15)
      .map((r) => ({
        handle: `@${r.author_handle}`,
        tweet: r.body.replace(/\s+/g, ' ').slice(0, 90),
        market: matches.get(r.tweet_id)?.question ?? null,
        perp: r.matched_perp_coin,
      }))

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
      sampleMatches,
      ranAt: new Date().toISOString(),
    })
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e?.message ?? 'Sync failed' })
  }
}
