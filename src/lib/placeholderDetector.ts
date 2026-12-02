// Placeholder Detection — ported from nexus/src/services/placeholderDetector.ts + marketParser.ts
// + hardened against Polymarket NegRisk placeholder slots ("Candidate C", "Person V", "Party D", "Team X", etc.)

const PLACEHOLDER_NOUN =
  '(?:person|candidate|party|nominee|placeholder|player|team|club|coach|manager|driver|athlete|fighter|company|option|choice|entry|slot|outcome|individual|country|state|city|artist|movie|song|album|film|actor|actress|show|brand|model|stock|coin|token)'

export const PLACEHOLDER_PATTERNS: RegExp[] = [
  // Anywhere in a label or question: "Candidate C", "Democratic Candidate H", "Person AC", "Party D", "Team X", "Placeholder 2"
  new RegExp(`\\b${PLACEHOLDER_NOUN}\\s+(?:[a-z]{1,3}|\\d{1,3})\\b`, 'i'),
  // Bare placeholder words
  /^(person|candidate|party|nominee|placeholder|player|team|club|company|coach|other|another\s+person|other\s*\(field\)|field|none|n\/a|tbd)$/i,
  // Single letter options like "A", "B", "C"
  /^[a-z]$/i,
]

export function isPlaceholderName(name: string, price?: number): boolean {
  const trimmed = name.trim()
  if (!trimmed) return true
  if (PLACEHOLDER_PATTERNS.some(pattern => pattern.test(trimmed))) return true

  const lower = trimmed.toLowerCase()
  if (price != null) {
    // "Other" / "Cancelled" sitting near 50% are Polymarket placeholder defaults
    if ((lower === 'other' || lower === 'cancelled') && price >= 0.45 && price <= 0.55) {
      return true
    }
    // Short 1-3 uppercase letter code sitting at exact 50%
    if (price === 0.5 && /^[A-Z]{1,3}$/.test(trimmed)) {
      return true
    }
  }

  return false
}

/**
 * Detect dynamic placeholder groups sharing a base word + short letter/number suffix
 * (e.g. "Coach A", "Coach B", "Nominee 1", "Nominee 2") whose prices cluster within 10%.
 */
export function detectPlaceholderGroups(
  items: Array<{ name: string; price?: number }>
): Set<string> {
  const placeholders = new Set<string>()
  const groups = new Map<string, Array<{ name: string; price: number }>>()

  for (const item of items) {
    const trimmed = item.name.trim()
    const match = trimmed.match(/^(.+?)\s+([a-z]{1,3}|\d{1,3})$/i)
    if (!match) continue

    const base = match[1].toLowerCase()
    const price = item.price ?? 0.5

    const arr = groups.get(base)
    if (arr) arr.push({ name: item.name, price })
    else groups.set(base, [{ name: item.name, price }])
  }

  for (const [, members] of groups) {
    if (members.length < 2) continue
    const prices = members.map(m => m.price)
    const minPrice = Math.min(...prices)
    const maxPrice = Math.max(...prices)
    if (maxPrice - minPrice > 0.10) continue

    for (const member of members) {
      placeholders.add(member.name)
    }
  }

  return placeholders
}

export function filterPlaceholderItems<T>(
  items: T[],
  getName: (item: T) => string,
  getPrice?: (item: T) => number | undefined,
  getQuestion?: (item: T) => string | undefined
): T[] {
  const groupBad = detectPlaceholderGroups(
    items.map(item => ({ name: getName(item), price: getPrice?.(item) }))
  )
  return items.filter(item => {
    const name = getName(item)
    const price = getPrice?.(item)
    const question = getQuestion?.(item)
    if (isPlaceholderName(name, price)) return false
    if (question && isPlaceholderName(question, price)) return false
    if (groupBad.has(name)) return false
    return true
  })
}
