// Mad Lib markets — template registry (built during the hackathon).
//
// A template is pure data plus functions: the sentence with blanks, blank types and constraints,
// how filled blanks encode on-chain, how the house prices it, how it resolves, the cutoff and the
// data source shown on the card. Adding a template = adding one entry here; the composer and the
// feed card render any template generically.
//
// Rules every template must follow: the outcome is outside the user's control, and it settles
// from a public data feed, never from a person saying it happened.

export type BlankType = 'place' | 'date' | 'number'

export interface PlaceValue { name: string; lat: number; lon: number; timezone: string }

export interface BlankDef {
  key: string
  type: BlankType
  placeholder: string
  /** number blanks */
  min?: number
  max?: number
  step?: number
  default?: number
  decimals?: number
  unit?: string
  /** date blanks: allowed window, in days from today */
  minDaysAhead?: number
  maxDaysAhead?: number
}

export type BlankValues = Record<string, PlaceValue | string | number | undefined>

export interface MarketSpec {
  templateId: number
  params: [bigint, bigint, bigint, bigint]
  /** Stored on-chain (≤ 96 bytes): the place name. The sentence is rebuilt from template + params. */
  label: string
  eventStart: number
  eventEnd: number
  cutoffTs: number
  regionKey: number
  day: number
}

export interface Pricing { fairYesBps: number; basis: string }
export type Resolution = { outcome: 'yes' | 'no' | 'void'; detail: string } | { outcome: 'pending'; detail: string }

export interface Template {
  id: number
  slug: string
  chip: string
  /** Sentence with {blank} slots. */
  sentence: string
  blanks: BlankDef[]
  sourceLabel: string
  cutoffNote: string
  /** Validate filled blanks and build the normalized on-chain spec. Throws a user-facing message. */
  encode: (values: BlankValues, nowSec: number) => MarketSpec
  /** Rebuild the filled blanks from on-chain params + label (for cards). */
  decode: (params: readonly bigint[], label: string) => Record<string, string>
  price: (spec: MarketSpec, nowSec: number) => Promise<Pricing>
  resolve: (spec: MarketSpec, nowSec: number) => Promise<Resolution>
}

// ───────────────────────────── helpers ─────────────────────────────

const DAY = 86_400
const clampBps = (p: number) => Math.round(Math.min(9_700, Math.max(300, p * 10_000)))
const e4 = (deg: number) => BigInt(Math.round(deg * 10) * 1000) // round to 0.1° (~11 km) for dedupe
const fromE4 = (v: bigint) => Number(v) / 10_000

/** 'YYYY-MM-DD' ↔ yyyymmdd integer */
const ymdToInt = (s: string) => Number(s.replace(/-/g, ''))
const intToYmd = (n: number) => {
  const s = String(n).padStart(8, '0')
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
}

/** Seconds east of UTC for `timeZone` around a given UTC instant. */
function tzOffsetSec(timeZone: string, utcMs: number): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(utcMs))
    const g = (t: string) => Number(parts.find((p) => p.type === t)?.value)
    const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'))
    return Math.round((asUtc - utcMs) / 1000)
  } catch {
    return 0
  }
}

/** Unix seconds for local midnight of `ymd` in `timeZone`. */
function localMidnight(ymd: string, timeZone: string): number {
  const [y, m, d] = ymd.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d)
  return Math.round(guess / 1000) - tzOffsetSec(timeZone, guess)
}

function regionKey(lat: number, lon: number) {
  return (Math.floor(lat) + 90) * 1000 + (Math.floor(lon) + 180)
}

export function fmtDateLabel(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

function todayPlus(days: number, nowSec: number) {
  return new Date((nowSec + days * DAY) * 1000).toISOString().slice(0, 10)
}

function requirePlace(v: BlankValues[string]): PlaceValue {
  const p = v as PlaceValue | undefined
  if (!p || typeof p !== 'object' || !Number.isFinite(p.lat)) throw new Error('Pick a place')
  return p
}

function requireDate(v: BlankValues[string], def: BlankDef, nowSec: number): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Pick a date')
  const min = todayPlus(def.minDaysAhead ?? 0, nowSec)
  const max = todayPlus(def.maxDaysAhead ?? 365, nowSec)
  if (v < min) throw new Error(`Date must be on or after ${fmtDateLabel(min)}`)
  if (v > max) throw new Error(`Date must be on or before ${fmtDateLabel(max)}`)
  return v
}

function requireNumber(v: BlankValues[string], def: BlankDef): number {
  const n = Number(v ?? def.default)
  if (!Number.isFinite(n)) throw new Error(`Set ${def.placeholder}`)
  if (def.min != null && n < def.min) throw new Error(`${def.placeholder} must be at least ${def.min}`)
  if (def.max != null && n > def.max) throw new Error(`${def.placeholder} must be at most ${def.max}`)
  return n
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Data source error ${res.status}`)
  return res.json()
}

// ───────────────────────────── 1. Rain ─────────────────────────────

const rainBlanks: BlankDef[] = [
  { key: 'amount', type: 'number', placeholder: 'amount', min: 0.1, max: 4, step: 0.1, default: 0.5, decimals: 1, unit: 'inches' },
  { key: 'place', type: 'place', placeholder: 'place' },
  { key: 'date', type: 'date', placeholder: 'date', minDaysAhead: 3, maxDaysAhead: 60 },
]

const RAIN: Template = {
  id: 1,
  slug: 'rain',
  chip: '🌧 Rain',
  sentence: 'It rains more than {amount} inches in {place} on {date}.',
  blanks: rainBlanks,
  sourceLabel: 'Settles on Open-Meteo daily precipitation',
  cutoffNote: 'Trading closes 48h before the date',
  encode(values, nowSec) {
    const amount = requireNumber(values.amount, rainBlanks[0])
    const place = requirePlace(values.place)
    const date = requireDate(values.date, rainBlanks[2], nowSec)
    const start = localMidnight(date, place.timezone || 'UTC')
    const cutoff = start - 2 * DAY
    if (cutoff <= nowSec + 600) throw new Error('Too close to the date: trading closes 48h before')
    return {
      templateId: 1,
      params: [e4(place.lat), e4(place.lon), BigInt(ymdToInt(date)), BigInt(Math.round(amount * 100))],
      label: place.name.slice(0, 90),
      eventStart: start,
      eventEnd: start + DAY,
      cutoffTs: cutoff,
      regionKey: regionKey(place.lat, place.lon),
      day: Math.floor(start / DAY),
    }
  },
  decode(params, label) {
    return { amount: (Number(params[3]) / 100).toFixed(1), place: label, date: fmtDateLabel(intToYmd(Number(params[2]))) }
  },
  async price(spec, nowSec) {
    const lat = fromE4(spec.params[0])
    const lon = fromE4(spec.params[1])
    const date = intToYmd(Number(spec.params[2]))
    const threshold = Number(spec.params[3]) / 100
    const daysAhead = (spec.eventStart - nowSec) / DAY

    if (daysAhead <= 14) {
      const j = await getJson(
        `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}&daily=precipitation_sum&models=gfs_seamless&precipitation_unit=inch&timezone=auto&start_date=${date}&end_date=${date}`,
      )
      const vals = Object.entries(j.daily ?? {})
        .filter(([k]) => k.startsWith('precipitation_sum'))
        .map(([, v]) => (v as Array<number | null>)[0])
        .filter((v): v is number => typeof v === 'number')
      if (vals.length >= 5) {
        const k = vals.filter((v) => v > threshold).length
        return { fairYesBps: clampBps((k + 0.5) / (vals.length + 1)), basis: `${k} of ${vals.length} GFS ensemble forecasts` }
      }
    }

    // Historical base rate: same place, ±3 days around the date, the 15 years ending a week ago
    // (the archive lags real time by a few days and rejects future end dates).
    const histEnd = new Date((nowSec - 7 * DAY) * 1000)
    const histEndIso = histEnd.toISOString().slice(0, 10)
    const histStartIso = `${histEnd.getUTCFullYear() - 15}${histEndIso.slice(4)}`
    const j = await getJson(
      `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${histStartIso}&end_date=${histEndIso}&daily=precipitation_sum&precipitation_unit=inch&timezone=auto`,
    )
    const times: string[] = j.daily?.time ?? []
    const sums: Array<number | null> = j.daily?.precipitation_sum ?? []
    const target = date.slice(5) // MM-DD
    const doy = (md: string) => {
      const [m, d] = md.split('-').map(Number)
      return Math.floor((Date.UTC(2001, m - 1, d) - Date.UTC(2001, 0, 1)) / 86_400_000)
    }
    const t = doy(target)
    let n = 0
    let k = 0
    times.forEach((ts, i) => {
      const s = sums[i]
      if (typeof s !== 'number') return
      const dd = Math.abs(doy(ts.slice(5)) - t)
      if (Math.min(dd, 365 - dd) <= 3) {
        n++
        if (s > threshold) k++
      }
    })
    if (n < 20) throw new Error('Not enough history for this place')
    return { fairYesBps: clampBps((k + 1) / (n + 2)), basis: `${k} of ${n} days over 15 years` }
  },
  async resolve(spec, nowSec) {
    if (nowSec < spec.eventEnd + 2 * 3600) return { outcome: 'pending', detail: 'Waiting for the day to end' }
    const lat = fromE4(spec.params[0])
    const lon = fromE4(spec.params[1])
    const date = intToYmd(Number(spec.params[2]))
    const threshold = Number(spec.params[3]) / 100
    const j = await getJson(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=precipitation_sum&precipitation_unit=inch&timezone=auto&start_date=${date}&end_date=${date}`,
    )
    const v = j.daily?.precipitation_sum?.[0]
    if (typeof v !== 'number') {
      return nowSec > spec.eventEnd + 10 * DAY ? { outcome: 'void', detail: 'No data published' } : { outcome: 'pending', detail: 'Data not published yet' }
    }
    return { outcome: v > threshold ? 'yes' : 'no', detail: `${v.toFixed(2)} in recorded` }
  },
}

// ───────────────────────────── 2. Earthquake ─────────────────────────────

const quakeBlanks: BlankDef[] = [
  { key: 'mag', type: 'number', placeholder: 'magnitude', min: 3, max: 8, step: 0.5, default: 4.5, decimals: 1 },
  { key: 'miles', type: 'number', placeholder: 'miles', min: 25, max: 500, step: 25, default: 100 },
  { key: 'place', type: 'place', placeholder: 'place' },
  { key: 'date', type: 'date', placeholder: 'date', minDaysAhead: 1, maxDaysAhead: 90 },
]

const usgsCount = async (lat: number, lon: number, km: number, mag: number, startIso: string, endIso: string) => {
  const j = await getJson(
    `https://earthquake.usgs.gov/fdsnws/event/1/count?format=geojson&starttime=${startIso}&endtime=${endIso}&minmagnitude=${mag}&latitude=${lat}&longitude=${lon}&maxradiuskm=${km}`,
  )
  return Number(j.count ?? 0)
}

const QUAKE: Template = {
  id: 2,
  slug: 'quake',
  chip: '🌋 Earthquake',
  sentence: 'An earthquake of magnitude {mag}+ hits within {miles} miles of {place} before {date}.',
  blanks: quakeBlanks,
  sourceLabel: 'Settles on the USGS earthquake catalog',
  cutoffNote: 'Window market: settles YES the moment USGS logs a match',
  encode(values, nowSec) {
    const mag = requireNumber(values.mag, quakeBlanks[0])
    const miles = requireNumber(values.miles, quakeBlanks[1])
    const place = requirePlace(values.place)
    const date = requireDate(values.date, quakeBlanks[3], nowSec)
    const end = localMidnight(date, place.timezone || 'UTC')
    // Window opens at the top of the current hour so identical markets dedupe within the hour.
    const start = Math.floor(nowSec / 3600) * 3600
    return {
      templateId: 2,
      params: [e4(place.lat), e4(place.lon), BigInt(ymdToInt(date)), BigInt(Math.round(mag * 10) * 10_000 + Math.round(miles))],
      label: place.name.slice(0, 90),
      eventStart: start,
      eventEnd: end,
      cutoffTs: end,
      regionKey: regionKey(place.lat, place.lon),
      day: Math.floor(end / DAY),
    }
  },
  decode(params, label) {
    const packed = Number(params[3])
    return {
      mag: (Math.floor(packed / 10_000) / 10).toFixed(1),
      miles: String(packed % 10_000),
      place: label,
      date: fmtDateLabel(intToYmd(Number(params[2]))),
    }
  },
  async price(spec, nowSec) {
    const lat = fromE4(spec.params[0])
    const lon = fromE4(spec.params[1])
    const packed = Number(spec.params[3])
    const mag = Math.floor(packed / 10_000) / 10
    const km = (packed % 10_000) * 1.609
    const years = 20
    const end = new Date(nowSec * 1000).toISOString().slice(0, 10)
    const start = new Date((nowSec - years * 365.25 * DAY) * 1000).toISOString().slice(0, 10)
    const count = await usgsCount(lat, lon, km, mag, start, end)
    const perDay = count / (years * 365.25)
    const days = Math.max(0.5, (spec.eventEnd - nowSec) / DAY)
    const p = 1 - Math.exp(-perDay * days)
    return { fairYesBps: clampBps(p), basis: `${count} matching quakes in the last ${years} years` }
  },
  async resolve(spec, nowSec) {
    const lat = fromE4(spec.params[0])
    const lon = fromE4(spec.params[1])
    const packed = Number(spec.params[3])
    const mag = Math.floor(packed / 10_000) / 10
    const km = (packed % 10_000) * 1.609
    const startIso = new Date(spec.eventStart * 1000).toISOString()
    const endIso = new Date(Math.min(nowSec, spec.eventEnd) * 1000).toISOString()
    const count = await usgsCount(lat, lon, km, mag, startIso, endIso)
    if (count > 0) return { outcome: 'yes', detail: `${count} matching quake${count > 1 ? 's' : ''} logged by USGS` }
    if (nowSec < spec.eventEnd + 2 * 3600) return { outcome: 'pending', detail: 'Window still open' }
    return { outcome: 'no', detail: 'No matching quake logged' }
  },
}

// Flights template ships only when a flight-data API key is configured (none for the hackathon).

export const TEMPLATES: Template[] = [RAIN, QUAKE]

export const templateById = (id: number) => TEMPLATES.find((t) => t.id === id)

/** Deterministic 32-byte hash of normalized params: identical markets map to the same PDA. */
export async function paramsHash(spec: Pick<MarketSpec, 'templateId' | 'params'>): Promise<Uint8Array> {
  const text = `${spec.templateId}|${spec.params.map(String).join('|')}`
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return new Uint8Array(digest)
}

/** Split a sentence into literal text and blank slots for rendering. */
export function sentenceParts(sentence: string): Array<{ text: string } | { blank: string }> {
  const out: Array<{ text: string } | { blank: string }> = []
  const re = /\{(\w+)\}/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(sentence))) {
    if (m.index > last) out.push({ text: sentence.slice(last, m.index) })
    out.push({ blank: m[1] })
    last = m.index + m[0].length
  }
  if (last < sentence.length) out.push({ text: sentence.slice(last) })
  return out
}

/** Rebuild a spec from a decoded on-chain market (for the keeper / resolver). */
export function specFromMarket(m: {
  templateId: number; params: readonly bigint[]; label: string; eventStart: number; eventEnd: number; cutoffTs: number; regionKey: number; day: number
}): MarketSpec {
  return {
    templateId: m.templateId,
    params: [m.params[0], m.params[1], m.params[2], m.params[3]],
    label: m.label,
    eventStart: m.eventStart,
    eventEnd: m.eventEnd,
    cutoffTs: m.cutoffTs,
    regionKey: m.regionKey,
    day: m.day,
  }
}
