import type { ForumThread, MarketRef } from '@/constants/models'

export const CURATED_BOARDS: ForumThread[] = [
  { id: 'politics', slug: 'politics', title: '#politics', status: 'live' },
  { id: 'crypto',   slug: 'crypto',   title: '#crypto',   status: 'live' },
  { id: 'sports',   slug: 'sports',   title: '#sports',   status: 'live' },
  { id: 'macro',    slug: 'macro',    title: '#macro',    status: 'live' },
  { id: 'culture',  slug: 'culture',  title: '#culture',  status: 'live' },
  { id: 'misc',     slug: 'misc',     title: '#misc',     status: 'live' },
]

export const CURATED_BOARD_SLUGS = new Set(CURATED_BOARDS.map((b) => b.slug))

// Canonical mapping from old slugs → new 6-board taxonomy
export const BOARD_SLUG_REMAP: Record<string, string> = {
  finance:        'macro',
  tech:           'macro',
  world:          'politics',
  gaming:         'culture',
  gta6:           'culture',
  random:         'misc',
  nfl:            'sports',
  nba:            'sports',
  mlb:            'sports',
  nhl:            'sports',
  ufc:            'sports',
  soccer:         'sports',
  college:        'sports',
  thanksgiving:   'misc',
  'nfl-week-12':  'sports',
  europe:         'politics',
  'holiday-travel': 'misc',
  markets:        'misc',
  everyone:       'misc',
}

/** @deprecated Use inferBoard() — returns the single correct slug */
export function getBoardGroup(_slug: string): 'topics' | 'sports' {
  return 'topics'
}

/**
 * Maps any Polymarket market + free text to a single board slug.
 * Order matters: most specific match wins.
 */
export function inferBoard(market: MarketRef | undefined, text: string): string {
  const s = `${text} ${market?.category ?? ''} ${market?.question ?? ''}`.toLowerCase()

  if (/\b(bitcoin|btc|ethereum|eth|solana|sol|doge|xrp|bnb|crypto|defi|nft|token|altcoin|binance|coinbase|polymarket|hype|hyperliquid|web3|blockchain|airdrop|memecoin)\b/.test(s))
    return 'crypto'

  if (/\b(nfl|nba|mlb|nhl|ufc|mma|boxing|soccer|football|basketball|baseball|hockey|tennis|golf|f1|formula.?1|olympics|sport|esport|esports|gaming|chess|poker|super bowl|world series|stanley cup|champions league|premier league|world cup|fifa|ncaa|march madness|heisman)\b/.test(s))
    return 'sports'

  if (/\b(trump|biden|harris|election|senate|congress|house|governor|president|prime.?minister|parliament|democrat|republican|netanyahu|putin|xi jinping|iran|israel|ukraine|russia|nato|war|ceasefire|geopolit|vote|ballot|politics|political|government|scotus|supreme court|gop|cabinet|treaty|sanction|un |united nations)\b/.test(s))
    return 'politics'

  if (/\b(fed|fomc|interest.?rate|inflation|cpi|gdp|recession|stock|nasdaq|s&p|sp500|earnings|ipo|tariff|treasury|economy|finance|macro|openai|nvidia|ai\b|artificial intelligence|apple|google|microsoft|meta|tesla|spacex|amazon|anthropic|gpt|claude|gemini|tech|startup|valuation|venture)\b/.test(s))
    return 'macro'

  if (/\b(oscar|grammy|emmy|movie|film|music|album|taylor swift|netflix|youtube|tiktok|celebrity|pop.?culture|culture|art|fashion|award|entertainment|tv|show|season|actor|actress|singer|rapper|brand|viral)\b/.test(s))
    return 'culture'

  return 'misc'
}

/**
 * Returns the inferred board slug — returns array for backward compat with existing callers.
 */
export function inferBoardsForMarket(
  market: MarketRef | undefined,
  slug: string,
): string[] {
  return [inferBoard(market, slug)]
}
