import { useState } from 'react'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Home, Search, Bell, User, Wallet, Plus, ChevronUp, ChevronDown, Hash, ShieldCheck, MessageCircle,
} from 'lucide-react'
import { CURATED_BOARDS } from '@/constants/boards'
import { useAuthStore } from '@/stores/useAuthStore'
import { useComposerStore } from '@/stores/useComposerStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { MIN_POSITION_USD } from '@/lib/postGate'
import { COIN_LOGO } from '@/components/PostCard'
import RightRail from './RightRail'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import type { JupCoin } from '@/lib/jupPerps'

const NAV = [
  { path: '/feed',          icon: Home,   label: 'Feed' },
  { path: '/search',        icon: Search, label: 'Search' },
  { path: '/notifications', icon: Bell,   label: 'Notifications' },
  { path: '/profile',       icon: User,   label: 'Profile' },
  { path: '/wallet',        icon: Wallet, label: 'Wallet' },
]

const PERP_MARKETS: JupCoin[] = ['SOL', 'BTC', 'ETH']

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <div>
      <button className="desk-section-label" onClick={() => setOpen((o) => !o)}>
        <span>{label}</span>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {open && <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>{children}</div>}
    </div>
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
  const openTrade = useTradeSheetStore((s) => s.open)
  const activeBoard = pathname === '/feed' ? params.get('board') : null
  const isHomeFeed = pathname === '/feed' && !activeBoard
  const showRail = pathname === '/feed'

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
          <button className="desk-create" onClick={() => showComposer(activeBoard ?? 'crypto')}>
            <Plus size={20} /> Create
          </button>
          <button className="desk-icon-btn" title="Notifications" onClick={() => navigate('/notifications')}>
            <Bell size={21} />
          </button>
          <button
            onClick={() => navigate('/wallet')}
            title="Open Jupiter perps exposure"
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
        <aside className="desk-sidebar">
          {NAV.map(({ path, icon: Icon, label }) => {
            const active = path === '/feed' ? isHomeFeed : pathname === path || pathname.startsWith(path + '/')
            return (
              <button key={path} className={`desk-nav-item${active ? ' active' : ''}`} onClick={() => navigate(path)}>
                <Icon size={20} strokeWidth={active ? 2.4 : 1.8} />
                {label}
              </button>
            )
          })}

          <div className="desk-sep" />

          <Section label="Boards">
            {CURATED_BOARDS.map((b) => (
              <button
                key={b.slug}
                className={`desk-nav-item${activeBoard === b.slug ? ' active' : ''}`}
                onClick={() => navigate(`/feed?board=${b.slug}`)}
              >
                <div style={{ width: 28, height: 28, borderRadius: 14, background: '#1C1C22', border: '1px solid #2A2A32', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Hash size={14} color="#B0B0C0" />
                </div>
                {b.slug}
              </button>
            ))}
          </Section>

          <div className="desk-sep" />

          <Section label="Jupiter Perps">
            {PERP_MARKETS.map((coin) => (
              <button key={coin} className="desk-nav-item" onClick={() => openTrade({ coin, side: 'long', leverage: 5 })}>
                <div style={{ width: 28, height: 28, borderRadius: 8, background: '#16161B', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                  <img src={COIN_LOGO[coin]} alt="" style={{ width: 20, height: 20, objectFit: 'contain' }} />
                </div>
                {coin}-PERP
              </button>
            ))}
          </Section>

          <div className="desk-sep" />

          <div style={{
            margin: '8px 0 0', padding: '12px 14px', borderRadius: 12,
            background: 'linear-gradient(135deg, rgba(111,214,255,0.08), rgba(255,155,214,0.08))',
            border: '1px solid rgba(169,180,255,0.18)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#EDEDF0', fontSize: 13, fontWeight: 700 }}>
              <ShieldCheck size={16} /> No position, no post
            </div>
            <div style={{ fontSize: 12, color: '#8E8E93', marginTop: 6, lineHeight: '17px' }}>
              Every post is backed by a live Jupiter perp of at least ${MIN_POSITION_USD}. Jeets stay out.
            </div>
          </div>
        </aside>

        {/* ── Main + right rail ── */}
        <main className="desk-main">
          <div className="desk-columns">
            <div className="desk-feed">
              <Outlet />
            </div>
            {showRail && <RightRail />}
          </div>
        </main>
      </div>
    </div>
  )
}
