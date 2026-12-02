export type TraderTierId =
  | 'plat'
  | 'sovereign'
  | 'oracle'
  | 'sharp'
  | 'skin'
  | 'grey'
  | 'cooked'
  | 'generational'

export interface TraderTierSpec {
  id: TraderTierId
  label: string
  sampleHandle: string
  requirement: string
  finish: string
  hexLabel: string
  color: string
  bg: string
  border: string
  iconColor: string
  glowColor?: string
  glowRadius?: number
  animated?: boolean
}

export interface UserTierStats {
  netPnl: number
  resolvedCount: number
}

export const TRADER_TIERS: Record<TraderTierId, TraderTierSpec> = {
  plat: {
    id: 'plat',
    label: 'Legend',
    sampleHandle: 'cole',
    requirement: '+$1M and above',
    finish: 'Iridescent liquid chrome',
    hexLabel: '#DDF7FF',
    color: '#DDF7FF',
    bg: '#142029',
    border: '#BFE8FF',
    iconColor: '#0A1016',
    glowColor: 'rgba(140, 230, 255, 0.92)',
    glowRadius: 11,
    animated: true,
  },
  sovereign: {
    id: 'sovereign',
    label: 'Caller',
    sampleHandle: 'jacob',
    requirement: '+$100k – $999k',
    finish: 'Metallic gold',
    hexLabel: '#FFD76A',
    color: '#FFD76A',
    bg: '#261D06',
    border: '#E8BC4B',
    iconColor: '#140E00',
    glowColor: 'rgba(255, 201, 64, 0.85)',
    glowRadius: 10,
  },
  oracle: {
    id: 'oracle',
    label: 'Mover',
    sampleHandle: 'zack',
    requirement: '+$25k – $99k',
    finish: 'Polished silver',
    hexLabel: '#B9C1CD',
    color: '#B9C1CD',
    bg: '#1B1E24',
    border: '#8D96A5',
    iconColor: '#0C0E12',
  },
  sharp: {
    id: 'sharp',
    label: 'NM',
    sampleHandle: 'trey',
    requirement: '+$2.5k – $24.9k',
    finish: 'Metallic bronze',
    hexLabel: '#C18D59',
    color: '#C18D59',
    bg: '#231910',
    border: '#9C6D3F',
    iconColor: '#140C05',
  },
  skin: {
    id: 'skin',
    label: 'Grunt',
    sampleHandle: 'ethan',
    requirement: '+$1 – $2,499',
    finish: 'Crisp white',
    hexLabel: '#F2F2F3',
    color: '#F2F2F3',
    bg: '#222228',
    border: '#D8D8E0',
    iconColor: '#0A0A0D',
  },
  grey: {
    id: 'grey',
    label: 'Grey',
    sampleHandle: 'alex',
    requirement: 'Unranked / unproven',
    finish: 'Matte gray',
    hexLabel: '#77777E',
    color: '#77777E',
    bg: '#18181D',
    border: '#44444E',
    iconColor: '#9898A2',
  },
  cooked: {
    id: 'cooked',
    label: 'Cooked',
    sampleHandle: 'tyler',
    requirement: '-$1k – -$99k',
    finish: 'Solid red · No glow',
    hexLabel: '#D65353',
    color: '#D65353',
    bg: '#261112',
    border: '#A83A3B',
    iconColor: '#FFDADA',
  },
  generational: {
    id: 'generational',
    label: 'Generational',
    sampleHandle: 'nick',
    requirement: '-$100k and beyond',
    finish: 'Blood red · Crimson aura',
    hexLabel: '#FF3434',
    color: '#FF3434',
    bg: '#2C0708',
    border: '#FF3434',
    iconColor: '#FFE5E5',
    glowColor: 'rgba(255, 26, 26, 0.96)',
    glowRadius: 13,
  },
}

export const TIER_LADDER_ORDER: TraderTierId[] = [
  'plat',
  'sovereign',
  'oracle',
  'sharp',
  'skin',
  'grey',
  'cooked',
  'generational',
]

export function computeUserTier(stats?: UserTierStats | null): TraderTierSpec {
  if (!stats) return TRADER_TIERS.grey
  const { netPnl, resolvedCount } = stats

  if (netPnl >= 1_000_000) return TRADER_TIERS.plat
  if (netPnl >= 100_000) return TRADER_TIERS.sovereign
  if (netPnl >= 25_000) return TRADER_TIERS.oracle
  if (netPnl >= 2_500) return TRADER_TIERS.sharp
  if (netPnl <= -100_000) return TRADER_TIERS.generational
  if (netPnl <= -1_000) return TRADER_TIERS.cooked
  if (resolvedCount >= 3 && netPnl >= 1) return TRADER_TIERS.skin
  return TRADER_TIERS.grey
}

export function formatTierPnl(val: number): string {
  const sign = val >= 0 ? '+' : '-'
  const abs = Math.abs(val)
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`
  return `${sign}$${Math.round(abs)}`
}
