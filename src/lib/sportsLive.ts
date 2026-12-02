import { supabase } from '@/lib/supabase'
import { cacheGammaEvents } from '@/lib/polymarket'
import {
  fetchClosedUserPositions,
  fetchLiveUserPositions,
  type LivePolymarketPosition,
} from '@/lib/polymarketTrading'

export interface EspnLiveTeam {
  abbr: string
  name: string
  logo?: string
  record?: string
  score: number
  color?: string
  hasPossession?: boolean
}

export interface EspnLiveGame {
  id: string
  league: string
  state: 'pre' | 'in' | 'post'
  isLive: boolean
  statusText: string
  situationText?: string
  startTimeIso?: string
  away: EspnLiveTeam
  home: EspnLiveTeam
}

export interface UserStreak {
  count: number
  kind: 'W' | 'L'
  label: string // e.g. '5W' or '0-7'
}

export interface GameSweatPosition {
  id: string
  username: string
  side: 'A' | 'B'
  teamLabel: string
  shares: number
  avgPrice: number
  currentValue: number
  maxPayout: number
  unrealizedPnl: number
  streak?: UserStreak
}

export interface AuthorGamePosition {
  side: 'A' | 'B'
  usdValue: number
  shares: number
  avgPrice: number
  pnl: number
}

export interface GameVerifiedAnalytics {
  teamAUsd: number
  teamBUsd: number
  sweats: GameSweatPosition[]
  pnlByAuthor: Record<string, number>
  streakByAuthor: Record<string, UserStreak>
  positionByAuthor: Record<string, AuthorGamePosition>
}

export interface SportsTickerItem {
  slug: string
  teamAAbbr: string
  teamBAbbr: string
  teamAName: string
  teamBName: string
  isLive: boolean
  scoreA?: number
  scoreB?: number
  statusShort: string // e.g. 'Q2 2:21' | 'Final' | '7:30p'
}

export interface LiveTapeFill {
  id: string
  teamSide: 'A' | 'B'
  teamAbbr: string
  tradeSide: 'BUY' | 'SELL'
  usdValue: number
  shares: number
  price: number // 0..1
  timestamp: number // unix sec
}

export type PlayIconKind = 'pass' | 'rush' | 'incomplete' | 'fg' | 'score' | 'turnover' | 'penalty' | 'other'

export interface EspnPlayItem {
  id: string
  headline: string
  text: string
  clock: string
  period: number
  periodLabel: string // e.g. 'Quarter 2', 'Q4', 'Period 3'
  downDistance?: string
  kind: PlayIconKind
  scoringPlay: boolean
  awayScore: number
  homeScore: number
  teamAbbr?: string
  teamLogo?: string
}

export interface EspnDriveGroup {
  id: string
  title: string
  subtitle: string
  teamAbbr?: string
  teamLogo?: string
  isLive: boolean
  plays: EspnPlayItem[]
}

export interface EspnPlayByPlay {
  isFootball: boolean
  drives: EspnDriveGroup[]
  scoringPlays: EspnPlayItem[]
}

// ── Common pro team abbreviations for crisp fallback badges ──
const TEAM_ABBR_MAP: Record<string, string> = {
  // NFL
  cardinals: 'ARI', falcons: 'ATL', ravens: 'BAL', bills: 'BUF', panthers: 'CAR',
  bears: 'CHI', bengals: 'CIN', browns: 'CLE', cowboys: 'DAL', broncos: 'DEN',
  lions: 'DET', packers: 'GB', texans: 'HOU', colts: 'IND', jaguars: 'JAX',
  chiefs: 'KC', raiders: 'LV', chargers: 'LAC', rams: 'LAR', dolphins: 'MIA',
  vikings: 'MIN', patriots: 'NE', saints: 'NO', giants: 'NYG', jets: 'NYJ',
  eagles: 'PHI', steelers: 'PIT', '49ers': 'SF', seahawks: 'SEA', buccaneers: 'TB',
  titans: 'TEN', commanders: 'WAS',
  // NBA
  hawks: 'ATL', celtics: 'BOS', nets: 'BKN', hornets: 'CHA', bulls: 'CHI',
  cavaliers: 'CLE', cavs: 'CLE', mavericks: 'DAL', mavs: 'DAL', nuggets: 'DEN',
  pistons: 'DET', warriors: 'GSW', rockets: 'HOU', pacers: 'IND', clippers: 'LAC',
  lakers: 'LAL', grizzlies: 'MEM', heat: 'MIA', bucks: 'MIL', timberwolves: 'MIN',
  wolves: 'MIN', pelicans: 'NOP', knicks: 'NYK', thunder: 'OKC', magic: 'ORL',
  '76ers': 'PHI', sixers: 'PHI', suns: 'PHX', blazers: 'POR', 'trail blazers': 'POR',
  kings: 'SAC', spurs: 'SAS', raptors: 'TOR', jazz: 'UTA', wizards: 'WAS',
  // MLB
  diamondbacks: 'ARI', braves: 'ATL', orioles: 'BAL', 'red sox': 'BOS', cubs: 'CHC',
  'white sox': 'CWS', reds: 'CIN', guardians: 'CLE', rockies: 'COL', tigers: 'DET',
  astros: 'HOU', royals: 'KC', angels: 'LAA', dodgers: 'LAD', marlins: 'MIA',
  brewers: 'MIL', twins: 'MIN', mets: 'NYM', yankees: 'NYY', athletics: 'ATH',
  phillies: 'PHI', pirates: 'PIT', padres: 'SD', mariners: 'SEA', rays: 'TB',
  rangers: 'TEX', 'blue jays': 'TOR', nationals: 'WSH',
  // NHL
  ducks: 'ANA', bruins: 'BOS', sabres: 'BUF', flames: 'CGY', hurricanes: 'CAR',
  blackhawks: 'CHI', avalanche: 'COL', 'blue jackets': 'CBJ', stars: 'DAL',
  'red wings': 'DET', oilers: 'EDM', kraken: 'SEA', maple: 'TOR', canadiens: 'MTL',
  predators: 'NSH', devils: 'NJD', islanders: 'NYI', senators: 'OTT', flyers: 'PHI',
  penguins: 'PIT', sharks: 'SJS', blues: 'STL', lightning: 'TBL', canucks: 'VAN',
  'golden knights': 'VGK', capitals: 'WSH',
  // Soccer
  arsenal: 'ARS', chelsea: 'CHE', liverpool: 'LIV', 'man city': 'MCI',
  'manchester city': 'MCI', 'man united': 'MUN', 'manchester united': 'MUN',
  tottenham: 'TOT', 'real madrid': 'RMA', barcelona: 'BAR', psg: 'PSG',
  bayern: 'BAY', juventus: 'JUV', inter: 'INT', milan: 'MIL',
}

export function deriveTeamAbbr(name: string): string {
  const clean = name.trim().toLowerCase()
  if (TEAM_ABBR_MAP[clean]) return TEAM_ABBR_MAP[clean]
  for (const [k, abbr] of Object.entries(TEAM_ABBR_MAP)) {
    if (clean.includes(k)) return abbr
  }
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    return (words[0][0] + words[words.length - 1].slice(0, 2)).toUpperCase()
  }
  return name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'TM'
}

// ── ESPN Public Scoreboard JSON (12-second TTL cache per league) ──

const ESPN_LEAGUE_ENDPOINTS: Record<string, string> = {
  nfl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
  nba: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard',
  mlb: 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard',
  nhl: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard',
  cfb: 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard',
  cbb: 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard',
  ufc: 'https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard',
  epl: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard',
  ucl: 'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/scoreboard',
  lal: 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard',
}

const espnCache = new Map<string, { fetchedAt: number; events: any[] }>()
const ESPN_TTL_MS = 12_000

async function fetchEspnLeagueEvents(leagueKey: string): Promise<any[]> {
  const url = ESPN_LEAGUE_ENDPOINTS[leagueKey]
  if (!url) return []
  const cached = espnCache.get(leagueKey)
  if (cached && Date.now() - cached.fetchedAt < ESPN_TTL_MS) {
    return cached.events
  }
  try {
    const res = await fetch(url)
    if (!res.ok) return cached?.events ?? []
    const json = await res.json()
    const events = Array.isArray(json?.events) ? json.events : []
    espnCache.set(leagueKey, { fetchedAt: Date.now(), events })
    return events
  } catch {
    return cached?.events ?? []
  }
}

function guessEspnLeagues(slug: string, teamA: string, teamB: string): string[] {
  const s = `${slug} ${teamA} ${teamB}`.toLowerCase()
  if (/^nfl-|\b(nfl|raiders|browns|chiefs|eagles|49ers|seahawks|cowboys|ravens|bills|lions|packers|steelers|patriots|chargers|broncos|dolphins|texans|bengals|vikings|rams|saints|falcons|panthers|bears|commanders|giants|jets|titans|colts|jaguars|cardinals|buccaneers)\b/.test(s)) {
    return ['nfl']
  }
  if (/^nba-|\b(nba|clippers|warriors|lakers|celtics|knicks|nuggets|bucks|thunder|suns|heat|mavericks|cavaliers|timberwolves|grizzlies|rockets|spurs|nets|hawks|bulls|pistons|pacers|magic|76ers|blazers|kings|raptors|jazz|wizards|hornets|pelicans)\b/.test(s)) {
    return ['nba']
  }
  if (/^nhl-|\b(nhl|oilers|bruins|rangers|maple leafs|avalanche|penguins|capitals|canadiens|blackhawks|red wings|flyers|devils|islanders|kraken|canucks|flames|senators|sabres|hurricanes|lightning|sharks|ducks|stars|blues|wild|predators|golden knights)\b/.test(s)) {
    return ['nhl']
  }
  if (/^mlb-|\b(mlb|yankees|dodgers|phillies|astros|mets|braves|cubs|red sox|white sox|padres|mariners|orioles|guardians|tigers|twins|royals|rangers|blue jays|brewers|cardinals|diamondbacks|pirates|reds|rockies|angels|marlins|rays|nationals|athletics)\b/.test(s)) {
    return ['mlb']
  }
  if (/^ufc-|\b(ufc|mma)\b/.test(s)) return ['ufc']
  if (/^cfb-|\b(cfb|college football)\b/.test(s)) return ['cfb']
  if (/^cbb-|\b(cbb|ncaa|march madness)\b/.test(s)) return ['cbb']
  if (/^(epl|ucl|lal|soccer)-|\b(arsenal|chelsea|liverpool|barcelona|real madrid|manchester|tottenham|psg|bayern)\b/.test(s)) {
    return ['epl', 'ucl', 'lal']
  }
  return ['nfl', 'nba', 'nhl', 'mlb']
}

function teamMatchesCompetitor(teamName: string, comp: any): boolean {
  const target = teamName.trim().toLowerCase()
  if (!target) return false
  const t = comp?.team ?? {}
  const candidates = [
    t.shortDisplayName,
    t.name,
    t.displayName,
    t.abbreviation,
    t.location,
  ]
    .filter(Boolean)
    .map((x: any) => String(x).toLowerCase())

  return candidates.some(
    (c) => c === target || c.includes(target) || target.includes(c),
  )
}

function parseEspnCompetitor(comp: any, possessionTeamId?: string): EspnLiveTeam {
  const t = comp?.team ?? {}
  const overallRec = Array.isArray(comp?.records)
    ? comp.records.find((r: any) => r.type === 'total' || r.name === 'overall')?.summary ??
      comp.records[0]?.summary
    : undefined
  return {
    abbr: String(t.abbreviation ?? deriveTeamAbbr(t.shortDisplayName || t.name || 'TM')),
    name: String(t.shortDisplayName ?? t.name ?? t.displayName ?? 'Team'),
    logo: typeof t.logo === 'string' && t.logo ? t.logo : undefined,
    record: overallRec ? String(overallRec) : undefined,
    score: Number(comp?.score ?? 0) || 0,
    color: typeof t.color === 'string' && t.color ? `#${t.color.replace(/^#/, '')}` : undefined,
    hasPossession: Boolean(possessionTeamId && String(comp?.id) === String(possessionTeamId)),
  }
}

export async function fetchEspnMatchup(
  teamAName: string,
  teamBName: string,
  slug: string,
): Promise<EspnLiveGame | null> {
  const leagues = guessEspnLeagues(slug, teamAName, teamBName)
  const lists = await Promise.all(leagues.map((l) => fetchEspnLeagueEvents(l)))

  for (let i = 0; i < leagues.length; i++) {
    const league = leagues[i]
    const events = lists[i]
    for (const ev of events) {
      const comp = ev?.competitions?.[0]
      const competitors: any[] = Array.isArray(comp?.competitors) ? comp.competitors : []
      if (competitors.length < 2) continue

      const matchA = competitors.find((c) => teamMatchesCompetitor(teamAName, c))
      const matchB = competitors.find((c) => c !== matchA && teamMatchesCompetitor(teamBName, c))
      if (!matchA || !matchB) continue

      const awayComp =
        competitors.find((c) => c.homeAway === 'away') ?? matchA
      const homeComp =
        competitors.find((c) => c.homeAway === 'home') ?? matchB

      const statusObj = comp?.status ?? ev?.status ?? {}
      const statusType = statusObj?.type ?? {}
      const rawState = String(statusType.state ?? 'pre').toLowerCase()
      const state: 'pre' | 'in' | 'post' =
        rawState === 'in' ? 'in' : rawState === 'post' ? 'post' : 'pre'

      const clock = statusObj.displayClock ? String(statusObj.displayClock) : ''
      const period = Number(statusObj.period ?? 0)
      const shortDetail = String(statusType.shortDetail ?? statusType.detail ?? '').trim()

      let statusText = shortDetail
      if (state === 'in') {
        if (league === 'nfl' || league === 'nba' || league === 'cfb') {
          statusText = period > 4 ? `OT • ${clock}` : `Q${period} • ${clock}`
        } else if (league === 'nhl') {
          statusText = period > 3 ? `OT • ${clock}` : `P${period} • ${clock}`
        } else if (shortDetail) {
          statusText = shortDetail.replace(' - ', ' • ')
        }
      }

      const sit = comp?.situation
      const situationText: string | undefined =
        sit?.downDistanceText ||
        sit?.shortDownDistanceText ||
        sit?.lastPlay?.text ||
        undefined

      return {
        id: String(ev.id ?? slug),
        league,
        state,
        isLive: state === 'in',
        statusText: statusText || (state === 'post' ? 'Final' : 'Scheduled'),
        situationText: situationText ? String(situationText).slice(0, 48) : undefined,
        startTimeIso: typeof ev.date === 'string' ? ev.date : undefined,
        away: parseEspnCompetitor(awayComp, sit?.possession),
        home: parseEspnCompetitor(homeComp, sit?.possession),
      }
    }
  }

  return null
}

// ── Verified Money Split, Sweats & User Streaks (45s TTL cache) ──

const analyticsCache = new Map<string, { fetchedAt: number; data: GameVerifiedAnalytics }>()
const ANALYTICS_TTL_MS = 45_000
const ZERO_ADDR = '0x0000000000000000000000000000000000000000'

function computeStreak(closed: LivePolymarketPosition[]): UserStreak | undefined {
  if (!closed || closed.length === 0) return undefined
  let count = 0
  let kind: 'W' | 'L' | null = null
  for (const pos of closed) {
    const pnl = pos.realizedPnl ?? pos.cashPnl
    const isWin = pnl > 0
    const cur: 'W' | 'L' = isWin ? 'W' : 'L'
    if (kind === null) {
      kind = cur
      count = 1
    } else if (kind === cur) {
      count += 1
    } else {
      break
    }
  }
  if (!kind || count < 2) return undefined
  return {
    count,
    kind,
    label: kind === 'W' ? `${count}W` : `0-${count}`,
  }
}

export async function fetchGameVerifiedAnalytics(params: {
  eventSlug: string
  marketSlug: string
  tokenA?: string
  tokenB?: string
  teamAName: string
  teamBName: string
  myUsername?: string | null
  myWallet?: string | null
  myLivePositions?: LivePolymarketPosition[]
  myClosedPositions?: LivePolymarketPosition[]
}): Promise<GameVerifiedAnalytics> {
  const cacheKey = `${params.eventSlug}::${params.myWallet ?? ''}`
  const cached = analyticsCache.get(cacheKey)
  if (cached && Date.now() - cached.fetchedAt < ANALYTICS_TTL_MS) {
    return cached.data
  }

  let teamAUsd = 0
  let teamBUsd = 0
  const sweats: GameSweatPosition[] = []
  const pnlByAuthor: Record<string, number> = {}
  const streakByAuthor: Record<string, UserStreak> = {}
  const positionByAuthor: Record<string, AuthorGamePosition> = {}

  try {
    // Load verified users with real on-chain wallets (capped to 25 for fast mobile fan-out)
    const { data: users } = await supabase
      .from('users')
      .select('username, address')
      .neq('address', ZERO_ADDR)
      .limit(25)

    const userList: { username: string; address: string }[] = []
    const seenAddrs = new Set<string>()

    if (params.myUsername && params.myWallet && params.myWallet.toLowerCase() !== ZERO_ADDR) {
      seenAddrs.add(params.myWallet.toLowerCase())
      userList.push({ username: params.myUsername, address: params.myWallet })
    }
    for (const u of (users ?? []) as any[]) {
      const addr = String(u.address ?? '').trim()
      const uname = String(u.username ?? '').trim()
      if (!addr || !uname || addr.toLowerCase() === ZERO_ADDR) continue
      if (seenAddrs.has(addr.toLowerCase())) continue
      seenAddrs.add(addr.toLowerCase())
      userList.push({ username: uname, address: addr })
    }

    const normA = params.teamAName.toLowerCase()
    const normB = params.teamBName.toLowerCase()
    const slugSet = new Set([params.eventSlug, params.marketSlug].filter(Boolean))

    await Promise.all(
      userList.map(async (u) => {
        const isMe =
          params.myWallet &&
          u.address.toLowerCase() === params.myWallet.toLowerCase()

        const [openPos, closedPos] = await Promise.all([
          isMe && params.myLivePositions
            ? Promise.resolve(params.myLivePositions)
            : fetchLiveUserPositions(u.address),
          isMe && params.myClosedPositions
            ? Promise.resolve(params.myClosedPositions)
            : fetchClosedUserPositions(u.address),
        ])

        const streak = computeStreak(closedPos)
        if (streak) {
          streakByAuthor[u.username.toLowerCase()] = streak
        }

        for (const p of openPos) {
          const matchesTokenA = Boolean(params.tokenA && p.asset === params.tokenA)
          const matchesTokenB = Boolean(params.tokenB && p.asset === params.tokenB)
          const matchesSlug = slugSet.has(p.eventSlug) || slugSet.has(p.slug)
          if (!matchesTokenA && !matchesTokenB && !matchesSlug) continue

          const outLower = p.outcome.toLowerCase()
          const isSideA =
            matchesTokenA ||
            (!matchesTokenB &&
              (outLower === normA ||
                normA.includes(outLower) ||
                outLower === 'yes'))

          if (isSideA) {
            teamAUsd += p.currentValue
          } else {
            teamBUsd += p.currentValue
          }

          const key = u.username.toLowerCase()
          pnlByAuthor[key] = (pnlByAuthor[key] ?? 0) + p.cashPnl

          const prevPos = positionByAuthor[key]
          if (!prevPos || p.currentValue > prevPos.usdValue) {
            positionByAuthor[key] = {
              side: isSideA ? 'A' : 'B',
              usdValue: (prevPos?.usdValue ?? 0) + p.currentValue,
              shares: (prevPos?.shares ?? 0) + p.size,
              avgPrice: p.avgPrice,
              pnl: (prevPos?.pnl ?? 0) + p.cashPnl,
            }
          } else {
            positionByAuthor[key] = {
              ...prevPos,
              usdValue: prevPos.usdValue + p.currentValue,
              shares: prevPos.shares + p.size,
              pnl: prevPos.pnl + p.cashPnl,
            }
          }

          sweats.push({
            id: `${u.username}-${p.asset || p.conditionId}`,
            username: u.username,
            side: isSideA ? 'A' : 'B',
            teamLabel: isSideA ? params.teamAName : params.teamBName,
            shares: p.size,
            avgPrice: p.avgPrice,
            currentValue: p.currentValue,
            maxPayout: p.size, // $1.00 per winning share
            unrealizedPnl: p.cashPnl,
            streak,
          })
        }
      }),
    )

    // Sort Sweats by highest max payout / lowest entry odds
    sweats.sort((a, b) => {
      const scoreA = a.maxPayout * (1 / Math.max(0.05, a.avgPrice))
      const scoreB = b.maxPayout * (1 / Math.max(0.05, b.avgPrice))
      return scoreB - scoreA
    })
  } catch {
    // Graceful empty fallback if offline
  }

  const data: GameVerifiedAnalytics = {
    teamAUsd,
    teamBUsd,
    sweats,
    pnlByAuthor,
    streakByAuthor,
    positionByAuthor,
  }
  analyticsCache.set(cacheKey, { fetchedAt: Date.now(), data })
  return data
}

// ── Multi-Game Sports Ticker (Polymarket sports matchups + ESPN live scores) ──

let tickerCache: { fetchedAt: number; items: SportsTickerItem[] } | null = null
const TICKER_TTL_MS = 20_000

function parseTickerTeams(title: string): [string, string] | null {
  const cleaned = title
    .replace(/^(nfl|nba|mlb|nhl|ufc|epl|ucl|mls|ncaa|cfb|cbb)\s*:\s*/i, '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .trim()
  const m = cleaned.match(/^(.+?)\s+(?:vs\.?|v\.?|@)\s+(.+?)(?:\?|$)/i)
  if (!m) return null
  const a = m[1].trim()
  const b = m[2].trim()
  if (!a || !b || a.length > 36 || b.length > 36) return null
  return [a, b]
}

function formatShortKickoff(iso?: string): string {
  if (!iso) return 'UPCOMING'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return 'UPCOMING'
  const hrs = dt.getHours()
  const mins = dt.getMinutes()
  const ampm = hrs >= 12 ? 'p' : 'a'
  const h12 = hrs % 12 === 0 ? 12 : hrs % 12
  return `${h12}:${String(mins).padStart(2, '0')}${ampm}`
}

export async function fetchSportsTickerGames(): Promise<SportsTickerItem[]> {
  if (tickerCache && Date.now() - tickerCache.fetchedAt < TICKER_TTL_MS) {
    return tickerCache.items
  }
  try {
    const [gammaRes, nflEvs, nbaEvs, nhlEvs, mlbEvs] = await Promise.all([
      fetch(
        'https://gamma-api.polymarket.com/events?tag_slug=sports&active=true&closed=false&order=volume24hr&ascending=false&limit=40',
      )
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => []),
      fetchEspnLeagueEvents('nfl'),
      fetchEspnLeagueEvents('nba'),
      fetchEspnLeagueEvents('nhl'),
      fetchEspnLeagueEvents('mlb'),
    ])

    const allEspn = [...nflEvs, ...nbaEvs, ...nhlEvs, ...mlbEvs]
    const rawEvents: any[] = Array.isArray(gammaRes) ? gammaRes : []
    cacheGammaEvents(rawEvents)
    const items: SportsTickerItem[] = []
    const seenSlugs = new Set<string>()

    for (const ev of rawEvents) {
      const slug = String(ev?.slug ?? '').trim()
      const title = String(ev?.title ?? '').trim()
      if (!slug || !title || seenSlugs.has(slug)) continue
      const teams = parseTickerTeams(title)
      if (!teams) continue
      seenSlugs.add(slug)

      const [nameA, nameB] = teams
      let teamAAbbr = deriveTeamAbbr(nameA)
      let teamBAbbr = deriveTeamAbbr(nameB)
      let isLive = false
      let scoreA: number | undefined
      let scoreB: number | undefined
      let statusShort = formatShortKickoff(ev.startTime || ev.gameStartTime || ev.endDate)

      // Try enriching with ESPN live score/status
      for (const espnEv of allEspn) {
        const comp = espnEv?.competitions?.[0]
        const comps: any[] = Array.isArray(comp?.competitors) ? comp.competitors : []
        if (comps.length < 2) continue
        const mA = comps.find((c) => teamMatchesCompetitor(nameA, c))
        const mB = comps.find((c) => c !== mA && teamMatchesCompetitor(nameB, c))
        if (!mA || !mB) continue

        teamAAbbr = String(mA?.team?.abbreviation ?? teamAAbbr)
        teamBAbbr = String(mB?.team?.abbreviation ?? teamBAbbr)
        const statusObj = comp?.status ?? espnEv?.status ?? {}
        const rawState = String(statusObj?.type?.state ?? 'pre').toLowerCase()
        if (rawState === 'in' || rawState === 'post') {
          isLive = rawState === 'in'
          scoreA = Number(mA?.score ?? 0) || 0
          scoreB = Number(mB?.score ?? 0) || 0
          const period = Number(statusObj?.period ?? 0)
          const clk = statusObj?.displayClock ? String(statusObj.displayClock) : ''
          statusShort =
            rawState === 'post'
              ? 'FINAL'
              : period > 0 && clk
                ? `Q${period} ${clk}`
                : String(statusObj?.type?.shortDetail ?? 'LIVE').slice(0, 12)
        } else if (typeof espnEv?.date === 'string') {
          statusShort = formatShortKickoff(espnEv.date)
        }
        break
      }

      items.push({
        slug,
        teamAAbbr,
        teamBAbbr,
        teamAName: nameA,
        teamBName: nameB,
        isLive,
        scoreA,
        scoreB,
        statusShort,
      })
      if (items.length >= 16) break
    }

    // Float live games to the front
    items.sort((a, b) => Number(b.isLive) - Number(a.isLive))
    tickerCache = { fetchedAt: Date.now(), items }
    return items
  } catch {
    return tickerCache?.items ?? []
  }
}

// ── Live Polymarket CLOB Trade Tape (Data API v2 /v2/trades) ──

export async function fetchLiveMarketTrades(params: {
  conditionId?: string
  tokenA?: string
  tokenB?: string
  teamAAbbr: string
  teamBAbbr: string
  teamAName: string
  limit?: number
}): Promise<LiveTapeFill[]> {
  if (!params.conditionId) return []
  try {
    const limit = params.limit ?? 25
    const url = `https://data-api.polymarket.com/v2/trades?condition_id=${encodeURIComponent(params.conditionId)}&limit=${limit}`
    const res = await fetch(url)
    if (!res.ok) return []
    const json = await res.json()
    const rows: any[] = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : []

    const normA = params.teamAName.toLowerCase()
    return rows
      .map((r, idx): LiveTapeFill => {
        const tokenId = String(r.token_id ?? r.asset ?? '')
        const outLower = String(r.outcome ?? '').toLowerCase()
        const isA =
          (params.tokenA && tokenId === params.tokenA) ||
          (!params.tokenB &&
            (outLower === normA || normA.includes(outLower) || outLower === 'yes'))
        const shares = Number(r.size ?? 0)
        const price = Number(r.price ?? 0)
        const usdValue = shares * price
        const tradeSide: 'BUY' | 'SELL' =
          String(r.side ?? 'BUY').toUpperCase() === 'SELL' ? 'SELL' : 'BUY'
        return {
          id: `${r.transaction_hash ?? 'tr'}-${r.timestamp ?? idx}-${idx}`,
          teamSide: isA ? 'A' : 'B',
          teamAbbr: isA ? params.teamAAbbr : params.teamBAbbr,
          tradeSide,
          usdValue,
          shares,
          price,
          timestamp: Number(r.timestamp ?? Math.floor(Date.now() / 1000)),
        }
      })
      .filter((t) => t.usdValue >= 0.5)
  } catch {
    return []
  }
}

// ── Live ESPN Play-by-Play Summary (10-second TTL cache) ──

const ESPN_SUMMARY_BASE: Record<string, string> = {
  nfl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary',
  nba: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary',
  mlb: 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/summary',
  nhl: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/summary',
  cfb: 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/summary',
  cbb: 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary',
  epl: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/summary',
  ucl: 'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/summary',
  lal: 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/summary',
}

const pbpCache = new Map<string, { fetchedAt: number; data: EspnPlayByPlay }>()
const PBP_TTL_MS = 10_000

function classifyPlayKind(typeText: string, playText: string, scoring: boolean): PlayIconKind {
  const s = `${typeText} ${playText}`.toLowerCase()
  if (s.includes('field goal')) return 'fg'
  if (s.includes('incomplete')) return 'incomplete'
  if (s.includes('interception') || s.includes('fumble') || s.includes('turnover')) return 'turnover'
  if (s.includes('penalty')) return 'penalty'
  if (scoring || s.includes('touchdown') || s.includes('goal') || s.includes('made') || s.includes('home run')) {
    return 'score'
  }
  if (s.includes('pass') || s.includes('spike') || s.includes('sack')) return 'pass'
  if (s.includes('rush') || s.includes('run')) return 'rush'
  return 'other'
}

function buildPlayHeadline(p: any): string {
  const typeText = String(p?.type?.text ?? '').trim()
  const text = String(p?.text ?? '').trim()
  const yards = Number(p?.statYardage)

  if (/incomplete/i.test(typeText) || /incomplete/i.test(text)) return 'Incomplete'
  if (/spike/i.test(text) || /spike/i.test(typeText)) return 'Spike'
  if (/field goal/i.test(typeText)) return typeText
  if (/touchdown/i.test(typeText)) return typeText
  if (/pass/i.test(typeText) && Number.isFinite(yards) && yards > 0) return `${yards} yard pass`
  if (/rush/i.test(typeText) && Number.isFinite(yards) && yards !== 0) return `${yards} yard rush`
  if (typeText && typeText.length <= 32) return typeText
  return text.slice(0, 32) || 'Play'
}

function formatPeriodLabel(league: string, periodNum: number): string {
  if (league === 'nhl') return periodNum > 3 ? 'Overtime' : `Period ${periodNum}`
  if (league === 'mlb') return `Inning ${periodNum}`
  if (league === 'epl' || league === 'ucl' || league === 'lal') {
    return periodNum === 1 ? '1st Half' : '2nd Half'
  }
  return periodNum > 4 ? 'Overtime' : `Quarter ${periodNum}`
}

export async function fetchEspnPlayByPlay(
  league: string,
  eventId: string,
): Promise<EspnPlayByPlay | null> {
  const base = ESPN_SUMMARY_BASE[league]
  if (!base || !eventId) return null

  const key = `${league}:${eventId}`
  const cached = pbpCache.get(key)
  if (cached && Date.now() - cached.fetchedAt < PBP_TTL_MS) {
    return cached.data
  }

  try {
    const res = await fetch(`${base}?event=${encodeURIComponent(eventId)}`)
    if (!res.ok) return cached?.data ?? null
    const json = await res.json()

    const isFootball = league === 'nfl' || league === 'cfb'
    const teamLogoById = new Map<string, { abbr: string; logo?: string }>()
    const headerComps = json?.header?.competitions?.[0]?.competitors ?? []
    for (const c of headerComps) {
      const tid = String(c?.id ?? c?.team?.id ?? '')
      if (tid) {
        teamLogoById.set(tid, {
          abbr: String(c?.team?.abbreviation ?? ''),
          logo: c?.team?.logos?.[0]?.href ?? c?.team?.logo,
        })
      }
    }

    const mapPlay = (p: any, idx: number, fallbackTeam?: { abbr?: string; logo?: string }): EspnPlayItem => {
      const period = Number(p?.period?.number ?? p?.period ?? 1) || 1
      const clock = String(p?.clock?.displayValue ?? p?.clock ?? '').trim()
      const text = String(p?.text ?? '').trim()
      const typeText = String(p?.type?.text ?? '').trim()
      const scoringPlay = Boolean(p?.scoringPlay)
      const downDistance =
        p?.start?.shortDownDistanceText ||
        p?.start?.downDistanceText ||
        undefined
      const tid = String(p?.team?.id ?? '')
      const tMeta = tid ? teamLogoById.get(tid) : undefined

      return {
        id: String(p?.id ?? `${period}-${clock}-${idx}`),
        headline: buildPlayHeadline(p),
        text: text || typeText || 'Play',
        clock,
        period,
        periodLabel: formatPeriodLabel(league, period),
        downDistance: downDistance ? String(downDistance) : undefined,
        kind: classifyPlayKind(typeText, text, scoringPlay),
        scoringPlay,
        awayScore: Number(p?.awayScore ?? 0) || 0,
        homeScore: Number(p?.homeScore ?? 0) || 0,
        teamAbbr: tMeta?.abbr ?? fallbackTeam?.abbr,
        teamLogo: tMeta?.logo ?? fallbackTeam?.logo,
      }
    }

    const drives: EspnDriveGroup[] = []
    const scoringPlays: EspnPlayItem[] = []

    if (isFootball && json?.drives) {
      const rawDrives: { raw: any; isLive: boolean }[] = []
      if (json.drives.current && Array.isArray(json.drives.current.plays)) {
        rawDrives.push({ raw: json.drives.current, isLive: true })
      }
      const prev: any[] = Array.isArray(json.drives.previous) ? [...json.drives.previous].reverse() : []
      for (const d of prev) {
        rawDrives.push({ raw: d, isLive: false })
      }

      for (let i = 0; i < rawDrives.length; i++) {
        const { raw, isLive } = rawDrives[i]
        const teamObj = raw?.team ?? {}
        const tLogo = teamObj?.logos?.[0]?.href ?? teamObj?.logo
        const tAbbr = teamObj?.abbreviation
        const rawPlays: any[] = Array.isArray(raw?.plays) ? [...raw.plays].reverse() : []
        const plays = rawPlays.map((p, idx) =>
          mapPlay(p, idx, { abbr: tAbbr, logo: tLogo }),
        )
        const latestPlay = plays[0]
        const title =
          isLive && latestPlay?.downDistance
            ? latestPlay.downDistance
            : String(raw?.description || raw?.result || `${tAbbr ?? ''} Drive`).trim()
        const subtitle =
          isLive && latestPlay
            ? latestPlay.headline
            : String(raw?.displayResult || raw?.result || `${plays.length} plays`).trim()

        drives.push({
          id: String(raw?.id ?? `drv-${i}`),
          title,
          subtitle,
          teamAbbr: tAbbr,
          teamLogo: tLogo,
          isLive,
          plays,
        })
      }

      const rawScoring: any[] = Array.isArray(json?.scoringPlays) ? json.scoringPlays : []
      for (let i = 0; i < rawScoring.length; i++) {
        scoringPlays.push(mapPlay(rawScoring[i], i))
      }
    } else {
      // Non-football (NBA, NHL, MLB, CBB, Soccer): group plays by period/quarter
      const rawPlays: any[] = Array.isArray(json?.plays)
        ? json.plays
        : Array.isArray(json?.keyEvents)
          ? json.keyEvents
          : []
      const mapped = rawPlays.map((p, idx) => mapPlay(p, idx))
      const byPeriod = new Map<number, EspnPlayItem[]>()
      for (const pl of mapped) {
        if (pl.scoringPlay) scoringPlays.push(pl)
        const arr = byPeriod.get(pl.period)
        if (arr) arr.push(pl)
        else byPeriod.set(pl.period, [pl])
      }
      const periods = Array.from(byPeriod.keys()).sort((a, b) => b - a)
      periods.forEach((per, idx) => {
        const list = [...(byPeriod.get(per) ?? [])].reverse()
        drives.push({
          id: `per-${per}`,
          title: formatPeriodLabel(league, per),
          subtitle: list[0]?.headline ?? `${list.length} plays`,
          teamLogo: list[0]?.teamLogo,
          isLive: idx === 0,
          plays: list,
        })
      })
    }

    const data: EspnPlayByPlay = { isFootball, drives, scoringPlays }
    pbpCache.set(key, { fetchedAt: Date.now(), data })
    return data
  } catch {
    return cached?.data ?? null
  }
}
