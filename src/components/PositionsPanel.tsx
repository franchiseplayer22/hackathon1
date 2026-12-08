import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, ArrowDownWideNarrow, ChevronDown, Check } from 'lucide-react'
import { C } from '@/constants/tokens'
import { COIN_LOGO } from '@/components/PostCard'
import { isLivePred } from '@/stores/usePositionStore'
import type { PredPosition } from '@/lib/jupPredict'
import type { JupClosedTrade, JupPerpPosition } from '@/lib/jupPerps'

const GEIST = "'Geist', system-ui, sans-serif"
const GREEN = '#00C805'
const RED = '#EB2E2B'

type Status = 'active' | 'closed'
type SortKey = 'value' | 'pnl' | 'newest'
const SORT_LABEL: Record<SortKey, string> = { value: 'Value', pnl: 'PnL', newest: 'Newest' }

interface Row {
  key: string
  title: string
  icon: string | null
  iconRound: boolean
  value: number
  sub: string
  pnl: number
  pnlPct: number | null
  time: number
  onOpen: () => void
  action?: { label: string; busyLabel: string; tone: 'red' | 'green'; run: () => void; busy: boolean }
}

function fmtUsd(v: number): string {
  if (!Number.isFinite(v)) return '$0.00'
  return `$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtPnl(v: number): string {
  return `${v >= 0 ? '+' : '-'}${fmtUsd(v)}`
}

function fmtContracts(n: number): string {
  return n >= 100 ? Math.round(n).toLocaleString('en-US') : String(Number(n.toFixed(2)))
}

function fmtDate(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms < 1e12 ? ms * 1000 : ms)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export default function PositionsPanel({
  positions,
  predPositions,
  closedTrades,
  loading,
  busyPubkey = null,
  onClosePerp,
  onSellOrClaimPred,
  emptyActive = 'No open positions yet. Trade from Reels or the Feed.',
}: {
  positions: JupPerpPosition[]
  predPositions: PredPosition[]
  closedTrades: JupClosedTrade[]
  loading: boolean
  busyPubkey?: string | null
  /** Omit both handlers for a read-only list (another user's public profile). */
  onClosePerp?: (p: JupPerpPosition) => void
  onSellOrClaimPred?: (p: PredPosition) => void
  emptyActive?: string
}) {
  const navigate = useNavigate()
  const [status, setStatus] = useState<Status>('active')
  const [sort, setSort] = useState<SortKey>('value')
  const [sortOpen, setSortOpen] = useState(false)
  const sortRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!sortOpen) return
    const close = (e: PointerEvent) => { if (!sortRef.current?.contains(e.target as Node)) setSortOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [sortOpen])
  const [query, setQuery] = useState('')

  const rows = useMemo<Row[]>(() => {
    const anyBusy = Boolean(busyPubkey)
    const predRow = (p: PredPosition, live: boolean): Row => ({
      key: p.pubkey,
      title: p.eventTitle || p.title || 'Prediction market',
      icon: p.imageUrl,
      iconRound: false,
      value: live ? (p.valueUsd || p.costUsd) : (p.claimable ? p.payoutUsd : p.valueUsd),
      sub: `${fmtContracts(p.contracts)} ${p.isYes ? 'Yes' : 'No'}${p.title && p.eventTitle && p.title !== p.eventTitle ? ` · ${p.title}` : ''}`,
      pnl: p.pnlUsd,
      pnlPct: Number.isFinite(p.pnlPct) ? p.pnlPct : null,
      time: p.openedAt,
      onOpen: () => navigate(`/market/${p.eventId || p.marketId}`),
      action: onSellOrClaimPred && (live || p.claimable)
        ? {
            label: p.claimable ? 'Claim' : 'Sell',
            busyLabel: p.claimable ? 'Claiming…' : 'Selling…',
            tone: p.claimable ? 'green' : 'red',
            run: () => { if (!anyBusy) onSellOrClaimPred(p) },
            busy: busyPubkey === p.pubkey,
          }
        : undefined,
    })

    if (status === 'active') {
      const perps: Row[] = positions.map((p) => ({
        key: p.pubkey,
        title: `${p.coin}-PERP ${p.side === 'long' ? 'Long' : 'Short'} ${p.leverage.toFixed(1)}×`,
        icon: COIN_LOGO[p.coin] ?? null,
        iconRound: true,
        value: p.collateralUsd + p.pnlUsd,
        sub: `Size ${fmtUsd(p.sizeUsd)} · Entry $${p.entryPx.toFixed(2)}`,
        pnl: p.pnlUsd,
        pnlPct: Number.isFinite(p.pnlPct) ? p.pnlPct : null,
        time: p.openedAt,
        onOpen: () => navigate(`/perp/${p.coin}`),
        action: onClosePerp
          ? {
              label: 'Close',
              busyLabel: 'Closing…',
              tone: 'red',
              run: () => { if (!anyBusy) onClosePerp(p) },
              busy: busyPubkey === p.pubkey,
            }
          : undefined,
      }))
      const preds = predPositions.filter(isLivePred).map((p) => predRow(p, true))
      return [...perps, ...preds]
    }

    const closedPerps: Row[] = closedTrades.map((t, i) => ({
      key: t.txHash || `${t.positionPubkey}-${i}`,
      title: `${t.coin}-PERP ${t.side === 'long' ? 'Long' : 'Short'}`,
      icon: COIN_LOGO[t.coin] ?? null,
      iconRound: true,
      value: t.sizeUsd,
      sub: [t.exitPx > 0 ? `Exit $${t.exitPx.toFixed(2)}` : t.action, fmtDate(t.timestamp)].filter(Boolean).join(' · '),
      pnl: t.pnlUsd,
      pnlPct: null,
      time: t.timestamp,
      onOpen: () => navigate(`/perp/${t.coin}`),
    }))
    const settled = predPositions.filter((p) => !isLivePred(p)).map((p) => predRow(p, false))
    return [...settled, ...closedPerps]
  }, [status, positions, predPositions, closedTrades, busyPubkey, navigate, onClosePerp, onSellOrClaimPred])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = q ? rows.filter((r) => r.title.toLowerCase().includes(q) || r.sub.toLowerCase().includes(q)) : rows
    const sorted = [...filtered]
    if (sort === 'value') sorted.sort((a, b) => b.value - a.value)
    else if (sort === 'pnl') sorted.sort((a, b) => b.pnl - a.pnl)
    else sorted.sort((a, b) => b.time - a.time)
    return sorted
  }, [rows, query, sort])

  return (
    <div style={{ paddingBottom: 24 }}>
      {/* Active / Closed + sort */}
      <div style={{ display: 'flex', gap: 10, padding: '14px 16px 10px' }}>
        <div style={{ display: 'flex', padding: 3, borderRadius: 12, background: '#111114', border: `1px solid ${C.divider}` }}>
          {(['active', 'closed'] as Status[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              style={{
                border: 'none', cursor: 'pointer', borderRadius: 9,
                padding: '7px 16px', fontSize: 14, fontWeight: 600, fontFamily: GEIST,
                background: status === s ? '#26262B' : 'transparent',
                color: status === s ? '#fff' : C.secondary,
                textTransform: 'capitalize',
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <div ref={sortRef} style={{ flex: 1, position: 'relative' }}>
          <button
            type="button"
            aria-label="Sort positions"
            aria-expanded={sortOpen}
            onClick={() => setSortOpen((o) => !o)}
            style={{
              width: '100%', height: '100%', display: 'flex', alignItems: 'center', gap: 8,
              padding: '0 12px', borderRadius: 12, background: '#111114', border: `1px solid ${C.divider}`,
              color: '#fff', fontSize: 14, fontWeight: 600, fontFamily: GEIST, cursor: 'pointer',
            }}
          >
            <ArrowDownWideNarrow size={16} color="#fff" />
            <span style={{ flex: 1, textAlign: 'left' }}>{SORT_LABEL[sort]}</span>
            <ChevronDown size={15} color={C.secondary} style={{ transform: sortOpen ? 'rotate(180deg)' : undefined, transition: 'transform 0.15s' }} />
          </button>
          {sortOpen && (
            <div
              role="listbox"
              style={{
                position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 30,
                padding: 4, borderRadius: 12, background: '#16161A', border: `1px solid ${C.divider}`,
                boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
              }}
            >
              {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="option"
                  aria-selected={sort === k}
                  onClick={() => { setSort(k); setSortOpen(false) }}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '10px 10px', borderRadius: 9, border: 'none', cursor: 'pointer',
                    background: sort === k ? '#26262B' : 'transparent',
                    color: sort === k ? '#fff' : C.secondary, fontSize: 14, fontWeight: 600, fontFamily: GEIST,
                  }}
                >
                  {SORT_LABEL[k]}
                  {sort === k && <Check size={15} color="#fff" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Search */}
      <div style={{ padding: '0 16px 6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px', height: 40, borderRadius: 12, background: '#111114', border: `1px solid ${C.divider}` }}>
          <Search size={16} color={C.secondary} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search positions"
            style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: 14.5, fontFamily: GEIST }}
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <div style={{ padding: '36px 24px', textAlign: 'center', color: C.secondary, fontSize: 14 }}>
          {loading && rows.length === 0
            ? 'Loading positions…'
            : query
              ? 'No positions match your search.'
              : status === 'active'
                ? emptyActive
                : 'No closed positions yet.'}
        </div>
      ) : (
        visible.map((r) => <PositionRow key={r.key} row={r} />)
      )}
    </div>
  )
}

function PositionRow({ row }: { row: Row }) {
  const up = row.pnl >= 0
  const color = up ? GREEN : RED
  return (
    <div
      onClick={row.onOpen}
      className="pressable"
      style={{ padding: '16px 16px 14px', borderBottom: `1px solid ${C.divider}`, cursor: 'pointer' }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div
          style={{
            width: 44, height: 44, flexShrink: 0, overflow: 'hidden',
            borderRadius: row.iconRound ? '50%' : 10, background: '#1C1C1F',
          }}
        >
          {row.icon && <img src={row.icon} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
        </div>
        <div
          className="line-clamp-2"
          style={{ flex: 1, minWidth: 0, fontSize: 15.5, fontWeight: 600, lineHeight: '20px', color: '#fff', paddingTop: 2 }}
        >
          {row.title}
        </div>
        {row.action && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); row.action!.run() }}
            style={{
              flexShrink: 0, borderRadius: 999, padding: '4px 12px', marginTop: 1,
              fontSize: 12.5, fontWeight: 600, fontFamily: GEIST, cursor: 'pointer',
              background: row.action.tone === 'green' ? 'rgba(0,200,5,0.14)' : 'rgba(235,46,43,0.12)',
              border: `1px solid ${row.action.tone === 'green' ? 'rgba(0,200,5,0.45)' : 'rgba(235,46,43,0.4)'}`,
              color: row.action.tone === 'green' ? GREEN : RED,
            }}
          >
            {row.action.busy ? row.action.busyLabel : row.action.label}
          </button>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginTop: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#fff', fontFamily: GEIST, letterSpacing: -0.4 }}>{fmtUsd(row.value)}</div>
          <div className="line-clamp-1" style={{ fontSize: 13, color: C.secondary, marginTop: 2 }}>{row.sub}</div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ fontSize: 20, fontWeight: 700, color, fontFamily: GEIST, letterSpacing: -0.3 }}>{fmtPnl(row.pnl)}</div>
          {row.pnlPct != null && (
            <div style={{ fontSize: 13, fontWeight: 600, color, marginTop: 2 }}>
              {up ? '▲' : '▼'} {Math.abs(row.pnlPct).toFixed(2)}%
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
