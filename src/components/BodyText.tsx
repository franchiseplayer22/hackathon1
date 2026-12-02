import { C } from '@/constants/tokens'

interface Props {
  raw: string
  onMentionTap?: (id: string) => void
}

const MENTION_RE = /@([A-Za-z0-9_]+)/g

export default function BodyText({ raw, onMentionTap }: Props) {
  const normalized = String(raw ?? '').replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n')
  const lines = normalized.split('\n')

  return (
    <div style={{ fontSize: 14.3, color: C.text, lineHeight: '20px' }}>
      {lines.map((line, i) => {
        if (!line.trim()) return <br key={i} />

        const isGreentext = line.trimStart().startsWith('>')
        const lineColor = isGreentext ? C.greentext : C.text

        return (
          <div key={i} style={{ color: lineColor }}>
            {parseMentions(line, onMentionTap)}
          </div>
        )
      })}
    </div>
  )
}

function parseMentions(line: string, onMentionTap?: (id: string) => void) {
  const parts: React.ReactNode[] = []
  let last = 0
  MENTION_RE.lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = MENTION_RE.exec(line)) !== null) {
    if (match.index > last) parts.push(<span key={`t${match.index}`}>{line.slice(last, match.index)}</span>)
    const id = match[1]
    parts.push(
      <span
        key={`m${match.index}`}
        style={{ color: C.mention, cursor: 'pointer' }}
        onClick={(e) => { e.stopPropagation(); onMentionTap?.(id) }}
      >
        @{id}
      </span>
    )
    last = match.index + match[0].length
  }
  if (last < line.length) parts.push(<span key="end">{line.slice(last)}</span>)
  return parts
}
