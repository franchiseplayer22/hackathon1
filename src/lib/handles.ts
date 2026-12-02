const KNOWN_TAG_MAP: Record<string, string> = {
  bq3m: 'jakesol',
  wq1a: 'devon',
  dk2m: 'marcus',
  rx7p: 'kyle_m',
  mr4t: 'trey',
  k5rp: 'nolan',
  y8hm: 'zack',
  bk5q: 'cole',
  wd2q: 'mason',
  k9vx: 'ryan',
  s2rk: 'lucas',
}

const FALLBACK_TAGS = [
  'eli',
  'drew',
  'sam_k',
  'noah',
  'omar',
  'alex_t',
  'benny',
  'joey',
  'chris',
  'danny',
  'theo',
  'owen',
  'tyler',
  'miles',
  'liam',
  'ethan',
]

function isGeneratedShortCode(raw: string): boolean {
  if (raw.length !== 4) return false
  return /[0-9]/.test(raw) || (/[A-Z]/.test(raw) && /[a-z]/.test(raw))
}

/**
 * Turns legacy/anon 4-char random IDs (like `bQ3m`, `wQ1a`) into clean, everyday
 * basic tags (`jakesol`, `devon`, `marcus`, etc.) while keeping real user handles intact.
 */
export function resolveHandle(posterId?: string | null): string {
  const clean = (posterId ?? '').trim()
  if (!clean || clean.toLowerCase() === 'anon' || clean.toLowerCase() === 'anonymous') {
    return 'jakesol'
  }
  const lower = clean.toLowerCase()
  if (KNOWN_TAG_MAP[lower]) return KNOWN_TAG_MAP[lower]
  if (isGeneratedShortCode(clean)) {
    let hash = 0
    for (let i = 0; i < clean.length; i++) {
      hash = (hash * 31 + clean.charCodeAt(i)) >>> 0
    }
    return FALLBACK_TAGS[hash % FALLBACK_TAGS.length]
  }
  return clean
}
