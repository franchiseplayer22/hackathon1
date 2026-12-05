import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Home, Search, Bell, User, Clapperboard, Plus, ChevronUp, ChevronDown, MessageCircle,
} from 'lucide-react'
import { CURATED_BOARDS } from '@/constants/boards'
import { useAuthStore } from '@/stores/useAuthStore'
import { useComposerStore } from '@/stores/useComposerStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { MIN_POSITION_USD } from '@/lib/postGate'
import { COIN_LOGO } from '@/components/PostCard'
import RightRail from './RightRail'
import { ALL_PERP_COINS, fetchMarketStats, type PerpCoin, type JupMarketStats } from '@/lib/jupPerps'

const NAV = [
  { path: '/feed',          icon: Home,         label: 'Feed' },
  { path: '/reels',         icon: Clapperboard, label: 'Reels' },
  { path: '/notifications', icon: Bell,         label: 'Notifications' },
  { path: '/search',        icon: Search,       label: 'Search' },
  { path: '/profile',       icon: User,         label: 'Profile' },
]

const PERP_MARKETS: PerpCoin[] = ALL_PERP_COINS

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <div>
      <button className="desk-section-label" onClick={() => setOpen((o) => !o)}>
        <span>{label}</span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {open && <div style={{ display: 'flex', flexDirection: 'column', paddingBottom: 6 }}>{children}</div>}
    </div>
  )
}

/** Ticker row in the style of a scoreboard line: small logo, bold name, live price, 24h change on the right. */
function PerpRow({ coin, onClick }: { coin: PerpCoin; onClick: () => void }) {
  const [stats, setStats] = useState<JupMarketStats | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    const load = () => fetchMarketStats(coin, ctrl.signal).then(setStats).catch(() => {})
    load()
    const id = setInterval(load, 30_000)
    return () => { ctrl.abort(); clearInterval(id) }
  }, [coin])
  const ch = stats?.change24hPct ?? 0
  const fmtRowPx = (p: number) =>
    p >= 1000
      ? `$${p.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
      : p >= 1
        ? `$${p.toFixed(2)}`
        : `$${p.toFixed(3)}`
  return (
    <button className="side-row" onClick={onClick} title={`${coin}-PERP${stats ? ` · ${fmtRowPx(stats.price)}` : ''}`}>
      <img src={COIN_LOGO[coin]} alt={coin} style={{ width: 22, height: 22, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
      <span className="side-row-name" style={{ fontWeight: 700 }}>{coin}</span>
      <span className="side-num" style={{ color: '#71767B' }}>
        {stats ? fmtRowPx(stats.price) : ''}
      </span>
      <span className="side-num" style={{ marginLeft: 'auto', fontWeight: 600, color: ch >= 0 ? '#00C805' : '#F4212E' }}>
        {stats ? `${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%` : ''}
      </span>
    </button>
  )
}

export default function DesktopShell() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const [query, setQuery] = useState('')
  const avatarUrl = useAuthStore((s) => s.profile.avatarUrl)
  const showComposer = useComposerStore((s) => s.show)
  const openNotionalUsd = usePositionStore((s) => s.openNotionalUsd)
  const activeBoard = pathname === '/feed' ? params.get('board') : null
  const isHomeFeed = pathname === '/feed' && !activeBoard
  const isPerpPage = pathname.startsWith('/perp/')
  const showRail = pathname === '/feed' || isPerpPage || pathname.startsWith('/market/')

  return (
    <div className="desktop-shell">
      {/* ── Header ── */}
      <header className="desk-header">
        <button
          onClick={() => navigate('/feed')}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, justifySelf: 'start', display: 'flex', alignItems: 'center', gap: 10 }}
        >
          <img src="/favicon.png" alt="" style={{ width: 30, height: 30, borderRadius: 8 }} />
          <span style={{ fontSize: 26, fontWeight: 800, color: '#fff', letterSpacing: -1 }}>yuso</span>
        </button>

        <form
          className="desk-search"
          onSubmit={(e) => { e.preventDefault(); navigate(`/search${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`) }}
        >
          <div style={{ width: 28, height: 28, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#2A2A31' }}>
            <Search size={15} color="#EDEDF0" />
          </div>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tickers, traders, boards"
          />
        </form>

        <div style={{ justifySelf: 'end', display: 'flex', alignItems: 'center', gap: 4 }}>
          <button className="desk-icon-btn" title="Chat"><MessageCircle size={21} /></button>
          <button className="desk-create" onClick={() => showComposer(activeBoard ?? 'crypto')} title="Create post">
            <Plus size={20} /> <span className="desk-create-label">Create</span>
          </button>
          <button className="desk-icon-btn" title="Notifications" onClick={() => navigate('/notifications')}>
            <Bell size={21} />
          </button>
          <button
            onClick={() => navigate('/profile?tab=wallet')}
            title="Open Jupiter exposure & wallet"
            style={{
              height: 32, padding: '0 12px', marginLeft: 4, borderRadius: 999, cursor: 'pointer',
              background: '#15151A', border: '1px solid #26262E', color: '#EDEDF0',
              fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
            }}
          >
            ${openNotionalUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} open
          </button>
          <button
            onClick={() => navigate('/profile')}
            style={{ marginLeft: 6, width: 34, height: 34, borderRadius: 17, overflow: 'hidden', border: '1px solid #2A2A36', background: '#1A1A22', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {avatarUrl
              ? <img src={avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <User size={16} color="rgba(255,255,255,0.6)" />}
          </button>
        </div>
      </header>

      <div className="desk-body">
        {/* ── Left sidebar ── */}
        <aside className={`desk-sidebar${isPerpPage ? ' desk-sidebar-compact' : ''}`}>
          {NAV.map(({ path, icon: Icon, label }) => {
            const active = path === '/feed' ? isHomeFeed : pathname === path || pathname.startsWith(path + '/')
            return (
              <button key={path} className={`desk-nav-item${active ? ' active' : ''}`} onClick={() => navigate(path)} title={label}>
                <Icon size={20} strokeWidth={active ? 2.4 : 1.8} />
                <span className="desk-nav-label">{label}</span>
              </button>
            )
          })}

          <div className="side-card desk-hide-compact">
            <Section label="Boards">
              {CURATED_BOARDS.map((b) => (
                <button
                  key={b.slug}
                  className={`side-row${activeBoard === b.slug ? ' active' : ''}`}
                  onClick={() => navigate(`/feed?board=${b.slug}`)}
                >
                  <span className="side-hash">#</span>
                  <span className="side-row-name">{b.slug}</span>
                </button>
              ))}
            </Section>
          </div>

          <div className="side-card desk-perps-card">
            <Section label="Jupiter Perps">
              {PERP_MARKETS.map((coin) => (
                <PerpRow key={coin} coin={coin} onClick={() => navigate(`/perp/${coin}`)} />
              ))}
            </Section>
          </div>

          <div className="side-card desk-hide-compact" style={{ padding: '14px 16px' }}>
            <div style={{ color: '#E7E9EA', fontSize: 15, fontWeight: 700 }}>No position, no clout</div>
            <div style={{ fontSize: 13, color: '#71767B', marginTop: 4, lineHeight: '18px' }}>
              Every post and vote requires ${MIN_POSITION_USD}+ in live Jupiter perps or prediction bets.
            </div>
          </div>
        </aside>

        {/* ── Main + right rail ── */}
        <main className="desk-main" style={pathname === '/reels' || isPerpPage ? { overflow: 'hidden' } : undefined}>
          <div
            className={`desk-columns${isPerpPage ? ' desk-columns-terminal' : ''}`}
            style={pathname === '/reels' ? { padding: 0, height: '100%' } : undefined}
          >
            <div
              className={`desk-feed${isPerpPage ? ' desk-feed-terminal' : ''}`}
              style={pathname === '/reels' ? { maxWidth: '100%', height: '100%' } : undefined}
            >
              <Outlet />
            </div>
            {showRail && <RightRail />}
          </div>
        </main>
      </div>
    </div>
  )
}
