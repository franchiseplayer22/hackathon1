import { computeUserTier, type UserTierStats, type TraderTierSpec } from '@/lib/tiers'

interface TierUsernameProps {
  text: string
  tier?: TraderTierSpec
  style?: React.CSSProperties
  stats?: UserTierStats | null
}

export function TierUsername({ text, tier, stats, style }: TierUsernameProps) {
  const resolvedTier = tier ?? computeUserTier(stats)
  const isAnimated = resolvedTier.id === 'plat'
  const isGlowing = resolvedTier.glowColor != null

  const baseStyle: React.CSSProperties = {
    color: resolvedTier.color,
    fontWeight: 600,
    fontSize: 13.5,
    letterSpacing: 0.1,
    ...(isGlowing
      ? { textShadow: `0 0 ${resolvedTier.glowRadius ?? 8}px ${resolvedTier.glowColor}` }
      : {}),
    ...(isAnimated ? { backgroundClip: 'text', WebkitBackgroundClip: 'text' } : {}),
    ...style,
  }

  if (isAnimated) {
    return (
      <span
        style={{
          ...baseStyle,
          background: 'linear-gradient(90deg, #DAF8FF, #A5E9FF, #C89EF9, #FFA5D1, #A5E9FF, #DAF8FF)',
          backgroundSize: '200% auto',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          backgroundClip: 'text',
          animation: 'shimmer 3s linear infinite',
        }}
      >
        {text}
      </span>
    )
  }

  return <span style={baseStyle}>{text}</span>
}

interface TierIconProps {
  tier: TraderTierSpec
  size?: number
}

export function TierIcon({ tier, size = 16 }: TierIconProps) {
  const glow = tier.glowColor
    ? `0 0 ${tier.glowRadius ?? 6}px ${tier.glowColor}`
    : undefined

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        background: tier.color,
        border: `1.5px solid ${tier.border}`,
        boxShadow: glow,
        flexShrink: 0,
      }}
    />
  )
}
