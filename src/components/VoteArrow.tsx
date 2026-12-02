interface Props {
  direction: 'up' | 'down'
  active: boolean
  color: string
  inactiveColor?: string
  size?: number
  onPress?: () => void
}

export default function VoteArrow({
  direction,
  active,
  color,
  inactiveColor = '#9A9AA4',
  size = 20,
  onPress,
}: Props) {
  const path = direction === 'up'
    ? 'M10 2.6 L17.2 10.1 H13.2 V16.1 C13.2 16.95 12.6 17.5 11.75 17.5 H8.25 C7.4 17.5 6.8 16.95 6.8 16.1 V10.1 H2.8 Z'
    : 'M10 17.4 L17.2 9.9 H13.2 V3.9 C13.2 3.05 12.6 2.5 11.75 2.5 H8.25 C7.4 2.5 6.8 3.05 6.8 3.9 V9.9 H2.8 Z'

  return (
    <button
      onClick={(e) => { e.stopPropagation(); onPress?.() }}
      style={{ background: 'none', border: 'none', padding: 6, cursor: onPress ? 'pointer' : 'default', display: 'flex', alignItems: 'center' }}
    >
      <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
        <path
          d={path}
          fill={active ? color : 'none'}
          stroke={active ? color : inactiveColor}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}

export function CommentIcon({ size = 20, color = '#9A9AA4' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <path
        d="M10 2.5C5.75 2.5 2.4 5.65 2.4 9.55C2.4 11.2 3.02 12.72 4.05 13.92L2.75 17.2L6.35 16.02C7.46 16.46 8.7 16.6 10 16.6C14.25 16.6 17.6 13.45 17.6 9.55C17.6 5.65 14.25 2.5 10 2.5Z"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
