import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Home, Search, Bell, User, Wallet } from 'lucide-react'

const TABS = [
  { path: '/feed',          icon: Home,   label: 'Feed' },
  { path: '/search',        icon: Search, label: 'Search' },
  { path: '/notifications', icon: Bell,   label: '' },
  { path: '/profile',       icon: User,   label: 'Profile' },
  { path: '/wallet',        icon: Wallet, label: 'Wallet' },
]

export default function Shell() {
  const location = useNavigate()
  const { pathname } = useLocation()

  return (
    <div className="app-shell">
      <div className="scroll-view">
        <Outlet />
      </div>
      <nav className="tab-bar flex flex-row" style={{ height: `calc(49px + var(--safe-bottom))` }}>
        {TABS.map(({ path, icon: Icon, label }) => {
          const active = pathname === path || pathname.startsWith(path + '/')
          return (
            <button
              key={path}
              onClick={() => location(path)}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 pressable"
              style={{ paddingTop: 8 }}
            >
              <Icon
                size={24}
                strokeWidth={active ? 2.5 : 1.75}
                color={active ? '#FFFFFF' : '#8E8E93'}
              />
              {label ? (
                <span
                  className="text-[10px]"
                  style={{ color: active ? '#FFFFFF' : '#8E8E93', letterSpacing: 0.1 }}
                >
                  {label}
                </span>
              ) : null}
            </button>
          )
        })}
      </nav>
    </div>
  )
}
