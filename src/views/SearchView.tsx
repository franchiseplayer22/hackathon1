import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { C } from '@/constants/tokens'
import { fetchEvents, searchEvents, yesProbability, type PredEvent } from '@/lib/jupPredict'
import { ALL_PERP_COINS, PERP_META, type PerpCoin } from '@/lib/jupPerps'
import { COIN_LOGO } from '@/components/PostCard'
import { searchUsers } from '@/lib/auth'

interface MarketSearchResult {
  id: string
  slug: string
  title: string
  subtitle?: string | null
  imageUrl: string | null
  probability: number | null
  volume: number
  submarketCount: number
}

/** One row per event; tapping opens its leading open market (or event). */
function toResults(events: PredEvent[]): MarketSearchResult[] {
  return events.flatMap((e) => {
    const open = e.markets.filter((m) => m.status === 'open').sort((a, b) => yesProbability(b) - yesProbability(a))
    const lead = open[0] ?? e.markets[0]
    if (!lead && !e.title) return []
    const slug = lead?.marketId || e.eventId
    return [{
      id: e.eventId,
      slug,
      title: e.title || lead?.title || e.eventId,
      subtitle: open.length > 1 && lead?.title && lead.title !== e.title ? lead.title : null,
      imageUrl: e.imageUrl || lead?.imageUrl || null,
      probability: lead ? yesProbability(lead) : null,
      volume: e.volumeUsd,
      submarketCount: open.length,
    }]
  })
}

type Tab = 'markets' | 'users'

export default function SearchView() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>('markets')
  const [params] = useSearchParams()
  const urlQuery = params.get('q') ?? ''
  const [query, setQuery] = useState(urlQuery)
  const [markets, setMarkets] = useState<MarketSearchResult[]>([])
  const [trending, setTrending] = useState<MarketSearchResult[]>([])
  const [users, setUsers] = useState<{ username: string; address: string }[]>([])
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const reqIdRef = useRef(0)

  // Keep local input in sync when searching from the desktop header bar
  useEffect(() => {
    setQuery(urlQuery)
  }, [urlQuery])

  useEffect(() => {
    fetchEvents({ filter: 'trending', end: 20 }).then((e) => setTrending(toResults(e))).catch(() => {})
  }, [])

  const matchedPerps: PerpCoin[] = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return ALL_PERP_COINS.filter((coin) => {
      const name = PERP_META[coin]?.name.toLowerCase() ?? ''
      return coin.toLowerCase().includes(q) || name.includes(q)
    })
  }, [query])

  useEffect(() => {
    clearTimeout(timer.current)
    const trimmed = query.trim()
    if (!trimmed) {
      reqIdRef.current++
      setMarkets([])
      setUsers([])
      setLoading(false)
      return
    }
    const reqId = ++reqIdRef.current
    setLoading(true)
    timer.current = setTimeout(async () => {
      try {
        if (tab === 'markets') {
          const res = await searchEvents(trimmed, 25).catch(() => [])
          if (reqIdRef.current === reqId) setMarkets(toResults(res))
        } else {
          const res = await searchUsers(trimmed).catch(() => [])
          if (reqIdRef.current === reqId) setUsers(res)
        }
      } finally {
        if (reqIdRef.current === reqId) setLoading(false)
      }
    }, 240)
    return () => clearTimeout(timer.current)
  }, [query, tab])

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Header */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: C.header, paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ padding: '10px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', backgroundColor: '#1C1C1E', borderRadius: 12, padding: '8px 12px', gap: 8 }}>
            <Search size={16} color={C.secondary} />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tab === 'markets' ? 'Search markets…' : 'Search users…'}
              style={{ flex: 1, fontSize: 15, background: 'transparent', border: 'none', color: '#fff', outline: 'none' }}
              autoFocus
            />
            {query && (
              <button onClick={() => setQuery('')} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}>
                <X size={15} color={C.secondary} />
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', borderBottom: `1px solid ${C.divider}` }}>
          {(['markets', 'users'] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              style={{
                flex: 1, background: 'none', border: 'none', cursor: 'pointer',
                padding: '10px 0',
                fontSize: 14, fontWeight: tab === t ? 600 : 400,
                color: tab === t ? '#fff' : C.secondary,
                borderBottom: tab === t ? '2px solid #fff' : '2px solid transparent',
                textTransform: 'capitalize',
              }}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
          <div className="spin" style={{ width: 24, height: 24, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : tab === 'markets' ? (
        <div>
          {!query && (
            <div style={{ padding: '14px 16px 8px' }}>
              <div className="trade-label" style={{ marginBottom: 8 }}>Jupiter Perps · Live Charts</div>
              <div className="no-scrollbar" style={{ display: 'flex', gap: 8, overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                {ALL_PERP_COINS.map((coin) => (
                  <button
                    key={coin}
                    type="button"
                    onClick={() => navigate(`/perp/${coin}`)}
                    className="pressable"
                    style={{
                      flexShrink: 0, height: 38, padding: '0 13px', borderRadius: 12,
                      background: '#0D0D10', border: `1px solid ${C.divider}`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                      color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
                    }}
                  >
                    {COIN_LOGO[coin] && <img src={COIN_LOGO[coin]} alt={coin} style={{ width: 17, height: 17, borderRadius: '50%', objectFit: 'cover' }} />}
                    <span>{coin}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {query && matchedPerps.length > 0 && (
            <div style={{ padding: '12px 16px 8px', borderBottom: `1px solid ${C.divider}` }}>
              <div className="trade-label" style={{ marginBottom: 8 }}>Perps & Up/Down</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {matchedPerps.map((coin) => (
                  <button
                    key={coin}
                    type="button"
                    onClick={() => navigate(`/perp/${coin}`)}
                    className="pressable"
                    style={{
                      height: 36, padding: '0 12px', borderRadius: 12,
                      background: '#0D0D10', border: `1px solid ${C.divider}`,
                      display: 'inline-flex', alignItems: 'center', gap: 7,
                      color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                    }}
                  >
                    {COIN_LOGO[coin] && <img src={COIN_LOGO[coin]} alt={coin} style={{ width: 17, height: 17, borderRadius: '50%', objectFit: 'cover' }} />}
                    <span>{coin}-PERP</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {!query && trending.length > 0 && (
            <div className="trade-label" style={{ padding: '12px 16px 4px' }}>Trending on Jupiter</div>
          )}
          {(query ? markets : trending).map((m) => (
            <button
              key={m.id}
              onClick={() => navigate(`/market/${m.slug}`)}
              className="pressable"
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: `1px solid ${C.divider}`, width: '100%', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}
            >
              {m.imageUrl && <img src={m.imageUrl} alt="" style={{ width: 42, height: 42, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, color: '#fff', fontWeight: 500, marginBottom: 3 }} className="line-clamp-2">{m.title}</div>
                <div style={{ fontSize: 12.5, color: C.secondary, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {m.subtitle && <span style={{ color: '#A1A1AA' }}>{m.subtitle}</span>}
                  {m.probability != null && (
                    <span style={{ color: '#EDEDF0', fontWeight: 600 }}>{Math.round(m.probability * 100)}%</span>
                  )}
                  {m.submarketCount > 1 && <span>· {m.submarketCount} outcomes</span>}
                  {m.volume > 0 && (
                    <span>· {m.volume >= 1e6 ? `$${(m.volume / 1e6).toFixed(1)}M` : `$${(m.volume / 1000).toFixed(0)}k`} Vol</span>
                  )}
                </div>
              </div>
            </button>
          ))}
          {!loading && query && markets.length === 0 && matchedPerps.length === 0 && (
            <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No markets found.</div>
          )}
        </div>
      ) : (
        <div>
          {users.map((u) => (
            <button
              key={u.username}
              onClick={() => navigate(`/profile/${encodeURIComponent(u.username)}`)}
              className="pressable"
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: `1px solid ${C.divider}`, width: '100%', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}
            >
              <div style={{ width: 42, height: 42, borderRadius: '50%', backgroundColor: '#1C1C1E', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: 14, color: '#fff', fontWeight: 500 }}>@{u.username}</div>
                <div style={{ fontSize: 12, color: C.secondary }}>{u.address.slice(0, 8)}…{u.address.slice(-4)}</div>
              </div>
            </button>
          ))}
          {!loading && query && users.length === 0 && (
            <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No users found.</div>
          )}
        </div>
      )}

      {!query && (tab === 'users' || trending.length === 0) && (
        <div style={{ padding: 24, textAlign: 'center', color: C.secondary, fontSize: 14 }}>Search markets or users</div>
      )}
    </div>
  )
}
