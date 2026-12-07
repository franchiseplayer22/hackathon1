import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Home, Search, Bell, User, Clapperboard } from 'lucide-react'
import { useIsDesktop } from '@/lib/useIsDesktop'
import { useComposerStore } from '@/stores/useComposerStore'
import PostComposer from './PostComposer'
import DesktopShell from './desktop/DesktopShell'
import TradeSheet from './TradeSheet'
import PredictSheet from './PredictSheet'
import DepositModal from './DepositModal'

const TABS = [
  { path: '/feed',          icon: Home,         label: 'Feed' },
  { path: '/reels',         icon: Clapperboard, label: 'Reels' },
  { path: '/notifications', icon: Bell,         label: 'Notifications' },
  { path: '/search',        icon: Search,       label: 'Search' },
  { path: '/profile',       icon: User,         label: 'Profile' },
]

export default function Shell() {
  const isDesktop = useIsDesktop()
  const composerOpen = useComposerStore((s) => s.open)
  const composerBoard = useComposerStore((s) => s.board)
  const closeComposer = useComposerStore((s) => s.close)
  return (
    <>
      {isDesktop ? <DesktopShell /> : <MobileShell />}
      {composerOpen && <PostComposer boardSlug={composerBoard} onClose={closeComposer} />}
      <TradeSheet />
      <PredictSheet />
      <DepositModal />
    </>
  )
}

function MobileShell() {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const isReels = pathname === '/reels' || pathname.startsWith('/reels/')
  const isMarket = pathname.startsWith('/market/') || pathname.startsWith('/perp/')

  return (
    <div className="app-shell" style={{ position: 'relative', background: isReels ? '#000' : undefined }}>
      <div
        className="scroll-view"
        style={
          isReels
            ? { paddingBottom: 0, overflow: 'hidden', flex: 1, minHeight: 0, background: '#000' }
            : isMarket
              ? { paddingBottom: 0 }
              : { paddingBottom: 90 }
        }
      >
        <Outlet />
      </div>
      {!isMarket && <nav style={isReels ? {
        position: 'relative',
        flexShrink: 0,
        width: '100%',
        display: 'flex',
        backgroundColor: '#050505',
        borderTop: '0.5px solid rgba(255,255,255,0.08)',
        padding: '6px 0 calc(8px + var(--safe-bottom))',
        zIndex: 20,
      } : {
        position: 'absolute',
        bottom: 'calc(14px + var(--safe-bottom))',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'calc(100% - 32px)',
        maxWidth: 430,
        display: 'flex',
        backgroundColor: 'rgba(22, 22, 26, 0.94)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        borderRadius: 28,
        padding: '8px 0',
        zIndex: 20,
      }}>
        {TABS.map(({ path, icon: Icon, label }) => {
          const active = pathname === path || pathname.startsWith(path + '/')
          return (
            <button
              key={path}
              onClick={() => navigate(path)}
              className="pressable"
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 3,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                padding: '6px 0',
              }}
            >
              <Icon size={22} strokeWidth={active ? 2.5 : 1.75} color={active ? '#FFFFFF' : '#8E8E93'} />
              <span style={{ fontSize: 10, color: active ? '#fff' : '#8E8E93', letterSpacing: 0.1 }}>{label}</span>
            </button>
          )
        })}
      </nav>}
    </div>
  )
}
