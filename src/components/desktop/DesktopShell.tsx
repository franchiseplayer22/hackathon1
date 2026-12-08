import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import {
  Home, Search, Bell, User, Clapperboard, Plus, ChevronUp, ChevronDown,
  QrCode, Copy, Check, Wallet, LogOut, ArrowRight, Smartphone,
} from 'lucide-react'
import { setFullDesktop } from '@/lib/useIsDesktop'
import { CURATED_BOARDS } from '@/constants/boards'
import { useAuthStore } from '@/stores/useAuthStore'
import { useComposerStore } from '@/stores/useComposerStore'
import { usePositionStore } from '@/stores/usePositionStore'
import { useDepositModalStore } from '@/stores/useDepositModalStore'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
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
    <button className="side-row" onClick={onClick} aria-label={`${coin}-PERP${stats ? ` · ${fmtRowPx(stats.price)}` : ''}`}>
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
  const [openMenu, setOpenMenu] = useState<'wallet' | 'profile' | null>(null)
  const [copiedAddr, setCopiedAddr] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const { authenticated, logout } = usePrivy()
  const solWallet = useActiveSolanaWallet()
  const avatarUrl = useAuthStore((s) => s.profile.avatarUrl)
  const username = useAuthStore((s) => s.username)
  const clearAuth = useAuthStore((s) => s.clear)
  const showComposer = useComposerStore((s) => s.show)
  const openNotionalUsd = usePositionStore((s) => s.openNotionalUsd)
  const walletUsd = usePositionStore((s) => s.walletUsd)
  const storeAddr = usePositionStore((s) => s.walletAddress)
  const openDeposit = useDepositModalStore((s) => s.open)

  const addr = solWallet?.address ?? storeAddr ?? ''
  const shortAddr = addr ? `${addr.slice(0, 5)}…${addr.slice(-4)}` : null

  useEffect(() => {
    if (!openMenu) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpenMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [openMenu])

  function copyAddr() {
    if (!addr) return
    navigator.clipboard.writeText(addr).catch(() => {})
    setCopiedAddr(true)
    setTimeout(() => setCopiedAddr(false), 1600)
  }

  async function handleLogout() {
    setOpenMenu(null)
    await logout()
    clearAuth()
    navigate('/login')
  }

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

        <div ref={menuRef} style={{ justifySelf: 'end', display: 'flex', alignItems: 'center', gap: 6, position: 'relative' }}>
          <button className="desk-icon-btn" aria-label="Phone view" onClick={() => setFullDesktop(false)}>
            <Smartphone size={20} />
          </button>
          <button className="desk-create" onClick={() => showComposer(activeBoard ?? 'crypto')} aria-label="Create post">
            <Plus size={20} /> <span className="desk-create-label">Create</span>
          </button>
          <button className="desk-icon-btn" aria-label="Notifications" onClick={() => navigate('/notifications')}>
            <Bell size={21} />
          </button>
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null)
              openDeposit('SOL')
            }}
            aria-label="Deposit Solana (QR)"
            className="pressable"
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 999,
              cursor: 'pointer',
              background: '#FFFFFF',
              border: 'none',
              color: '#000000',
              fontSize: 13,
              fontWeight: 700,
              fontFamily: 'inherit',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <QrCode size={14} strokeWidth={2.3} />
            <span>Deposit</span>
          </button>
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'wallet' ? null : 'wallet'))}
            aria-label="Wallet balance, open exposure & deposit"
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 999,
              cursor: 'pointer',
              background: openMenu === 'wallet' ? '#202028' : '#15151A',
              border: `1px solid ${openMenu === 'wallet' ? '#3A3A46' : '#26262E'}`,
              color: '#EDEDF0',
              fontSize: 13,
              fontWeight: 600,
              fontFamily: 'inherit',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <span>${openNotionalUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} open</span>
            <ChevronDown size={13} color="#8E8E93" />
          </button>
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'profile' ? null : 'profile'))}
            aria-label="Account & deposit"
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              overflow: 'hidden',
              border: `1px solid ${openMenu === 'profile' ? '#FFFFFF' : '#2A2A36'}`,
              background: '#1A1A22',
              cursor: 'pointer',
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {avatarUrl
              ? <img src={avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <User size={16} color="rgba(255,255,255,0.6)" />}
          </button>

          {/* Popover menu for "$0 open" or top-right Profile icon */}
          {openMenu && (
            <div
              style={{
                position: 'absolute',
                top: 44,
                right: 0,
                width: 264,
                backgroundColor: '#111115',
                border: '1px solid rgba(255,255,255,0.12)',
                borderRadius: 16,
                boxShadow: '0 18px 48px rgba(0,0,0,0.68)',
                padding: 12,
                zIndex: 80,
              }}
            >
              {openMenu === 'wallet' ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
                    <span style={{ fontSize: 11.5, color: '#8E8E93' }}>Solana Wallet</span>
                    <span style={{ fontSize: 11.5, color: '#8E8E93' }}>
                      ${openNotionalUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} open
                    </span>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: '#FFFFFF', marginBottom: 10, fontVariantNumeric: 'tabular-nums' }}>
                    {walletUsd != null
                      ? `$${walletUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : authenticated ? '—' : '$0.00'}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null)
                      openDeposit('SOL')
                    }}
                    className="pressable"
                    style={{
                      width: '100%',
                      height: 38,
                      borderRadius: 999,
                      border: 'none',
                      backgroundColor: '#FFFFFF',
                      color: '#000000',
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                      fontFamily: 'inherit',
                      marginBottom: 8,
                    }}
                  >
                    <QrCode size={15} strokeWidth={2.2} />
                    <span>Deposit Solana (QR)</span>
                  </button>

                  {shortAddr && (
                    <button
                      type="button"
                      onClick={copyAddr}
                      style={{
                        width: '100%',
                        height: 34,
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.08)',
                        backgroundColor: 'rgba(255,255,255,0.04)',
                        color: '#EDEDF0',
                        fontSize: 12.5,
                        fontWeight: 500,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0 10px',
                        fontFamily: 'inherit',
                        marginBottom: 6,
                      }}
                    >
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{shortAddr}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: copiedAddr ? '#00C805' : '#8E8E93', fontSize: 11.5 }}>
                        {copiedAddr ? <Check size={12} /> : <Copy size={12} />}
                        {copiedAddr ? 'Copied' : 'Copy'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null)
                      navigate('/profile?tab=wallet')
                    }}
                    style={{
                      width: '100%',
                      height: 34,
                      borderRadius: 10,
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: '#D4D4D8',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0 8px',
                      fontFamily: 'inherit',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <Wallet size={14} color="#8E8E93" /> Wallet & Positions
                    </span>
                    <ArrowRight size={13} color="#71717A" />
                  </button>
                </>
              ) : (
                <>
                  {authenticated ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 4px 10px', borderBottom: '1px solid rgba(255,255,255,0.07)', marginBottom: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 14, fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            @{username ?? 'trader'}
                          </div>
                          {shortAddr && (
                            <div style={{ fontSize: 11.5, color: '#8E8E93', fontVariantNumeric: 'tabular-nums' }}>{shortAddr}</div>
                          )}
                        </div>
                        {walletUsd != null && (
                          <span style={{ fontSize: 13, fontWeight: 700, color: '#EDEDF0', fontVariantNumeric: 'tabular-nums' }}>
                            ${walletUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null)
                          openDeposit('SOL')
                        }}
                        className="pressable"
                        style={{
                          width: '100%',
                          height: 38,
                          borderRadius: 999,
                          border: 'none',
                          backgroundColor: '#FFFFFF',
                          color: '#000000',
                          fontSize: 13.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 7,
                          fontFamily: 'inherit',
                          marginBottom: 8,
                        }}
                      >
                        <QrCode size={15} strokeWidth={2.2} />
                        <span>Deposit Solana (QR)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null)
                          navigate('/profile')
                        }}
                        style={{
                          width: '100%',
                          height: 34,
                          borderRadius: 10,
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: '#EDEDF0',
                          fontSize: 13,
                          fontWeight: 500,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '0 8px',
                          fontFamily: 'inherit',
                        }}
                      >
                        <User size={14} color="#8E8E93" /> View Profile
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null)
                          navigate('/profile?tab=wallet')
                        }}
                        style={{
                          width: '100%',
                          height: 34,
                          borderRadius: 10,
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: '#EDEDF0',
                          fontSize: 13,
                          fontWeight: 500,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '0 8px',
                          fontFamily: 'inherit',
                        }}
                      >
                        <Wallet size={14} color="#8E8E93" /> Wallet & Positions
                      </button>

                      <button
                        type="button"
                        onClick={handleLogout}
                        style={{
                          width: '100%',
                          height: 34,
                          borderRadius: 10,
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: '#F4212E',
                          fontSize: 13,
                          fontWeight: 500,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '0 8px',
                          marginTop: 4,
                          borderTop: '1px solid rgba(255,255,255,0.07)',
                          borderTopLeftRadius: 0,
                          borderTopRightRadius: 0,
                          fontFamily: 'inherit',
                        }}
                      >
                        <LogOut size={14} /> Sign out
                      </button>
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: '#FFFFFF', marginBottom: 4 }}>Sign in to yuso</div>
                      <div style={{ fontSize: 12, color: '#8E8E93', lineHeight: '17px', marginBottom: 10 }}>
                        Connect a Solana wallet or use Email/Google to get your deposit QR & start trading.
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null)
                          navigate('/login')
                        }}
                        style={{
                          width: '100%',
                          height: 38,
                          borderRadius: 999,
                          border: 'none',
                          backgroundColor: '#FFFFFF',
                          color: '#000000',
                          fontSize: 13.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                        }}
                      >
                        Sign in
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="desk-body">
        {/* ── Left sidebar ── */}
        <aside className={`desk-sidebar${isPerpPage ? ' desk-sidebar-compact' : ''}`}>
          {NAV.map(({ path, icon: Icon, label }) => {
            const active = path === '/feed' ? isHomeFeed : pathname === path || pathname.startsWith(path + '/')
            return (
              <button key={path} className={`desk-nav-item${active ? ' active' : ''}`} onClick={() => navigate(path)} aria-label={label}>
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
