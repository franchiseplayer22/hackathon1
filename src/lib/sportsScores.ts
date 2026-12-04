/**
 * Lightweight live sports scoreboard & color helpers — supports all major sports
 * via ESPN's public scoreboard JSON API with 20s per-league caching.
 */

export interface LiveTeamScore {
  abbr: string
  name: string
  score: string | null
  record: string | null
  possession: boolean
}

export interface LiveGameState {
  state: 'pre' | 'in' | 'post'
  /** E.g. "Q3 10:54", "2nd 4:12", "67'", "Final", "Thu 8:15 PM" */
  clockLabel: string
  startTimeMs: number | null
  teamA: LiveTeamScore
  teamB: LiveTeamScore
}

const ESPN_LEAGUE_PATHS: Record<string, string> = {
  nfl: 'football/nfl',
  ncaaf: 'football/college-football',
  cfb: 'football/college-football',
  nba: 'basketball/nba',
  wnba: 'basketball/wnba',
  ncaab: 'basketball/mens-college-basketball',
  cbb: 'basketball/mens-college-basketball',
  nhl: 'hockey/nhl',
  mlb: 'baseball/mlb',
  epl: 'soccer/eng.1',
  'premier-league': 'soccer/eng.1',
  ucl: 'soccer/uefa.champions',
  'champions-league': 'soccer/uefa.champions',
  laliga: 'soccer/esp.1',
  'la-liga': 'soccer/esp.1',
  bundesliga: 'soccer/ger.1',
  seriea: 'soccer/ita.1',
  'serie-a': 'soccer/ita.1',
  ligue1: 'soccer/fra.1',
  mls: 'soccer/usa.1',
  soccer: 'soccer/eng.1',
  ufc: 'mma/ufc',
  mma: 'mma/ufc',
}

interface EspnGame {
  state: 'pre' | 'in' | 'post'
  clockLabel: string
  startTimeMs: number | null
  competitors: Array<{
    abbr: string
    name: string
    displayName: string
    score: string | null
    record: string | null
    possession: boolean
  }>
}

const leagueCache = new Map<string, { at: number; games: EspnGame[] }>()

function resolveEspnPath(subcategory: string, league: string): string | null {
  const keys = [subcategory, league]
    .map((s) => s.trim().toLowerCase().replace(/\s+\d{4}.*$/, '').replace(/\s+/g, '-'))
    .filter(Boolean)
  for (const k of keys) {
    if (ESPN_LEAGUE_PATHS[k]) return ESPN_LEAGUE_PATHS[k]
    for (const [alias, path] of Object.entries(ESPN_LEAGUE_PATHS)) {
      if (k.includes(alias)) return path
    }
  }
  return null
}

function normClock(rawDetail: string, state: 'pre' | 'in' | 'post'): string {
  const s = rawDetail.trim()
  if (state === 'post') return s || 'FINAL'
  if (state === 'pre') return s
  // Convert "10:54 - 3rd" -> "Q3 10:54" for football/basketball when numeric clock + quarter
  const qMatch = s.match(/^(\d{1,2}:\d{2})\s*-\s*(\d)(?:st|nd|rd|th)$/i)
  if (qMatch) return `Q${qMatch[2]} ${qMatch[1]}`
  return s || 'LIVE'
}

async function fetchLeagueGames(espnPath: string, signal?: AbortSignal): Promise<EspnGame[]> {
  const cached = leagueCache.get(espnPath)
  if (cached && Date.now() - cached.at < 20_000) return cached.games
  try {
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${espnPath}/scoreboard`, { signal })
    if (!res.ok) return []
    const json = await res.json() as { events?: any[] }
    const games: EspnGame[] = []
    for (const ev of json.events ?? []) {
      const comp = ev.competitions?.[0]
      if (!comp || !Array.isArray(comp.competitors)) continue
      const rawState = String(comp.status?.type?.state ?? 'pre')
      const state: 'pre' | 'in' | 'post' = rawState === 'in' ? 'in' : rawState === 'post' ? 'post' : 'pre'
      const detail = String(comp.status?.type?.shortDetail ?? comp.status?.type?.description ?? '')
      const possId = comp.situation?.possession ? String(comp.situation.possession) : null
      const startTimeMs = ev.date ? Date.parse(ev.date) : null
      const competitors = comp.competitors.map((c: any) => ({
        abbr: String(c.team?.abbreviation ?? '').toUpperCase(),
        name: String(c.team?.shortDisplayName ?? c.team?.name ?? ''),
        displayName: String(c.team?.displayName ?? ''),
        score: state === 'pre' ? null : (c.score != null ? String(c.score) : null),
        record: c.records?.[0]?.summary ? String(c.records[0].summary) : null,
        possession: Boolean(possId && String(c.id ?? c.team?.id ?? '') === possId),
      }))
      games.push({
        state,
        clockLabel: normClock(detail, state),
        startTimeMs: Number.isFinite(startTimeMs) ? startTimeMs : null,
        competitors,
      })
    }
    leagueCache.set(espnPath, { at: Date.now(), games })
    return games
  } catch {
    return []
  }
}

function teamMatches(espnTeam: EspnGame['competitors'][number], targetName: string, targetAbbr: string): boolean {
  const a = targetAbbr.trim().toUpperCase()
  const n = targetName.trim().toLowerCase()
  const ea = espnTeam.abbr.toUpperCase()
  const en = espnTeam.name.toLowerCase()
  const ed = espnTeam.displayName.toLowerCase()

  if (a && ea && (a === ea || (a === 'LA' && (ea === 'LAR' || ea === 'LAC')) || (a === 'CAL' && ea === 'CGY'))) {
    // Disambiguate LA Rams vs LA Chargers by name when possible
    if (a === 'LA' && n && !ed.includes(n) && !en.includes(n)) return false
    return true
  }
  if (n && (en === n || ed.includes(n) || n.includes(en))) return true
  return false
}

/** Matches a Jupiter sports event to live ESPN score/clock/records/possession. */
export async function fetchLiveGameState(opts: {
  subcategory: string
  league: string
  teamAName: string
  teamAAbbr: string
  teamBName: string
  teamBAbbr: string
}, signal?: AbortSignal): Promise<LiveGameState | null> {
  const espnPath = resolveEspnPath(opts.subcategory, opts.league)
  if (!espnPath) return null
  const games = await fetchLeagueGames(espnPath, signal)
  for (const g of games) {
    const matchA = g.competitors.find((c) => teamMatches(c, opts.teamAName, opts.teamAAbbr))
    const matchB = g.competitors.find((c) => c !== matchA && teamMatches(c, opts.teamBName, opts.teamBAbbr))
    if (matchA && matchB) {
      return {
        state: g.state,
        clockLabel: g.clockLabel,
        startTimeMs: g.startTimeMs,
        teamA: { abbr: matchA.abbr, name: matchA.name, score: matchA.score, record: matchA.record, possession: matchA.possession },
        teamB: { abbr: matchB.abbr, name: matchB.name, score: matchB.score, record: matchB.record, possession: matchB.possession },
      }
    }
  }
  return null
}

// ───────────────────────────── Team Color Contrast ─────────────────────────────

function parseHex(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#?([0-9a-f]{6})$/i)
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgbDist(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/** Ensures a team hex color is vivid enough on a dark #060607 background and distinct from an opponent color. */
export function resolveTeamColors(rawA: string | null | undefined, rawB: string | null | undefined): [string, string] {
  const FALLBACK_A = '#E11D48'
  const FALLBACK_B = '#2563EB'

  const boost = (raw: string | null | undefined, fallback: string): string => {
    if (!raw) return fallback
    const rgb = parseHex(raw)
    if (!rgb) return fallback
    const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
    // Too dark or too white/washed -> lift or use fallback
    if (lum < 32 || lum > 225) return fallback
    if (lum < 75) {
      const f = 88 / Math.max(1, lum)
      const r = Math.min(245, Math.round(rgb[0] * f))
      const g = Math.min(245, Math.round(rgb[1] * f))
      const b = Math.min(245, Math.round(rgb[2] * f))
      return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`
    }
    return raw.startsWith('#') ? raw : `#${raw}`
  }

  const colA = boost(rawA, FALLBACK_A)
  let colB = boost(rawB, FALLBACK_B)
  const rgbA = parseHex(colA)
  const rgbB = parseHex(colB)
  if (rgbA && rgbB && rgbDist(rgbA, rgbB) < 95) {
    // Avoid two nearly identical reds/blues on the same chart
    colB = rgbDist(rgbA, [37, 99, 235]) > rgbDist(rgbA, [0, 200, 5]) ? '#2563EB' : '#00C805'
  }
  return [colA, colB]
}
