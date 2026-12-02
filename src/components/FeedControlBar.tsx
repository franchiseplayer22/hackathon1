import { C } from '@/constants/tokens'

interface Props {
  sort: 'hot' | 'new'
  holdersOnly: boolean
  onSortChange: (sort: 'hot' | 'new') => void
  onHoldersOnlyChange: (v: boolean) => void
}

export default function FeedControlBar({ sort, holdersOnly, onSortChange, onHoldersOnlyChange }: Props) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        paddingLeft: 16,
        paddingRight: 16,
        paddingTop: 8,
        paddingBottom: 8,
        gap: 8,
        borderBottom: `1px solid ${C.divider}`,
        backgroundColor: C.screen,
      }}
    >
      {(['hot', 'new'] as const).map((s) => (
        <button
          key={s}
          onClick={() => onSortChange(s)}
          className="pressable"
          style={{
            background: sort === s ? 'rgba(255,255,255,0.12)' : 'transparent',
            border: 'none',
            borderRadius: 8,
            padding: '4px 10px',
            fontSize: 13.5,
            fontWeight: sort === s ? 600 : 400,
            color: sort === s ? '#fff' : C.secondary,
            cursor: 'pointer',
            textTransform: 'capitalize',
          }}
        >
          {s === 'hot' ? '🔥 Hot' : '🆕 New'}
        </button>
      ))}

      <div style={{ flex: 1 }} />

      <button
        onClick={() => onHoldersOnlyChange(!holdersOnly)}
        className="pressable"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          background: holdersOnly ? 'rgba(162,190,90,0.15)' : 'transparent',
          border: holdersOnly ? `1px solid rgba(162,190,90,0.4)` : `1px solid ${C.divider}`,
          borderRadius: 8,
          padding: '4px 10px',
          cursor: 'pointer',
        }}
      >
        <span style={{ fontSize: 13, color: holdersOnly ? C.greentext : C.secondary, fontWeight: holdersOnly ? 600 : 400 }}>
          Holders
        </span>
      </button>
    </div>
  )
}
