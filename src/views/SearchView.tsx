import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { C } from '@/constants/tokens'
import { searchPolymarket, type MarketSearchResult } from '@/lib/polymarket'
import { searchUsers } from '@/lib/auth'

type Tab = 'markets' | 'users'

export default function SearchView() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>('markets')
  const [query, setQuery] = useState('')
  const [markets, setMarkets] = useState<MarketSearchResult[]>([])
  const [users, setUsers] = useState<{ username: string; address: string }[]>([])
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    clearTimeout(timer.current)
    if (!query.trim()) { setMarkets([]); setUsers([]); return }
    timer.current = setTimeout(async () => {
      setLoading(true)
      try {
        if (tab === 'markets') {
          const res = await searchPolymarket(query).catch(() => [])
          setMarkets(res)
        } else {
          const res = await searchUsers(query).catch(() => [])
          setUsers(res)
        }
      } finally {
        setLoading(false)
      }
    }, 350)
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
          {markets.map((m) => (
            <button
              key={m.id}
              onClick={() => navigate(`/market/${m.slug}`)}
              className="pressable"
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: `1px solid ${C.divider}`, width: '100%', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}
            >
              {m.imageUrl && <img src={m.imageUrl} alt="" style={{ width: 42, height: 42, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, color: '#fff', marginBottom: 3 }} className="line-clamp-2">{m.title}</div>
                <div style={{ fontSize: 12.5, color: C.secondary }}>
                  {m.probability != null ? `${Math.round(m.probability * 100)}%` : ''}
                  {m.probability != null && m.volume > 0 ? ' · ' : ''}
                  {m.volume > 0 ? `$${(m.volume / 1000).toFixed(0)}k Vol` : ''}
                </div>
              </div>
            </button>
          ))}
          {!loading && query && markets.length === 0 && (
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

      {!query && (
        <div style={{ padding: 24, textAlign: 'center', color: C.secondary, fontSize: 14 }}>Search markets or users</div>
      )}
    </div>
  )
}
