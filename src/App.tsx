import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { usePositionStore } from '@/stores/usePositionStore'
import { usePortfolioStore } from '@/stores/usePortfolioStore'
import { useEffect } from 'react'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { syncUserWalletAddress } from '@/lib/auth'
import Shell from '@/components/Shell'
import PhoneFrame from '@/components/PhoneFrame'
import HomeView from '@/views/HomeView'
import SearchView from '@/views/SearchView'
import NotificationsView from '@/views/NotificationsView'
import ProfileView from '@/views/ProfileView'
import ReelsView from '@/views/ReelsView'
import ThreadDetailView from '@/views/ThreadDetailView'
import MarketView from '@/views/MarketView'
import PerpView from '@/views/PerpView'
import PostDetailView from '@/views/PostDetailView'
import PublicProfileView from '@/views/PublicProfileView'
import LoginView from '@/views/LoginView'
import SignupUsernameView from '@/views/SignupUsernameView'

function AuthSync() {
  const { user, authenticated, ready } = usePrivy()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const fetchUsername = useAuthStore((s) => s.fetchUsername)
  const username = useAuthStore((s) => s.username)
  const fetchingUsername = useAuthStore((s) => s.fetchingUsername)
  const fetchedForId = useAuthStore((s) => s.fetchedForId)
  const clear = useAuthStore((s) => s.clear)

  useEffect(() => {
    if (authenticated && user?.id) {
      fetchUsername(user.id)
    } else if (ready && !authenticated) {
      clear()
    }
  }, [ready, authenticated, user?.id])

  // Redirect brand-new signed-in users without a handle to the "pick a handle" onboarding screen
  useEffect(() => {
    if (!ready || !authenticated || !user?.id) return
    if (fetchingUsername || fetchedForId !== user.id) return
    if (!username && pathname !== '/onboarding') {
      navigate('/onboarding', { replace: true })
    }
  }, [ready, authenticated, user?.id, fetchingUsername, fetchedForId, username, pathname, navigate])

  return null
}

const POSITION_POLL_MS = 30_000

/** Keeps the viewer's Jupiter Perps & Prediction positions fresh for the $20 gate, tiers, and auto-settling closed posts. */
function PositionSync() {
  const { authenticated, user } = usePrivy()
  const address = useActiveSolanaWallet()?.address ?? null
  const refresh = usePositionStore((s) => s.refresh)
  const clear = usePositionStore((s) => s.clear)
  const openPositions = usePositionStore((s) => s.positions)
  const closedTrades = usePositionStore((s) => s.closedTrades)
  const predPositions = usePositionStore((s) => s.predPositions)
  const username = useAuthStore((s) => s.username)
  const registerOwnAddress = usePortfolioStore((s) => s.registerOwnAddress)
  const settlePositionPosts = useFeedStore((s) => s.settlePositionPosts)

  useEffect(() => {
    if (username && address) {
      registerOwnAddress(username, address)
      if (user?.id) syncUserWalletAddress(user.id, address)
    }
  }, [username, address, user?.id])

  useEffect(() => {
    if (!authenticated || !address) { clear(); return }
    refresh(address)
    const id = setInterval(() => refresh(address), POSITION_POLL_MS)
    const onFocus = () => refresh(address)
    window.addEventListener('focus', onFocus)
    return () => { clearInterval(id); window.removeEventListener('focus', onFocus) }
  }, [authenticated, address])

  // Auto-flip any open feed posts whose position has now closed on Jupiter
  useEffect(() => {
    if (!username) return
    const openPubkeys = new Set(openPositions.map((p) => p.pubkey))
    for (const t of closedTrades) {
      if (t.positionPubkey && openPubkeys.has(t.positionPubkey)) continue
      settlePositionPosts({
        posterId: username,
        positionPubkey: t.positionPubkey || undefined,
        coin: t.coin,
        side: t.side,
        exitPx: t.exitPx,
        pnlUsd: t.pnlUsd,
      })
    }
    for (const p of predPositions) {
      if (p.claimed || p.claimable || p.contracts <= 0) {
        settlePositionPosts({
          posterId: username,
          positionPubkey: p.pubkey,
          marketId: p.marketId,
          exitPx: p.markPx ?? (p.claimable ? 1 : 0),
          pnlUsd: p.pnlUsd,
        })
      }
    }
  }, [username, openPositions, closedTrades, predPositions])

  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthSync />
      <PositionSync />
      <PhoneFrame>
      <Routes>
        <Route path="/login" element={<LoginView />} />
        <Route path="/onboarding" element={<SignupUsernameView />} />
        <Route path="/" element={<Shell />}>
          <Route index element={<Navigate to="/feed" replace />} />
          <Route path="feed" element={<HomeView />} />
          <Route path="search" element={<SearchView />} />
          <Route path="reels" element={<ReelsView />} />
          <Route path="notifications" element={<NotificationsView />} />
          <Route path="profile" element={<ProfileView />} />
          <Route path="wallet" element={<Navigate to="/profile?tab=wallet" replace />} />
          <Route path="thread/:slug" element={<ThreadDetailView />} />
          <Route path="market/:slug" element={<MarketView />} />
          <Route path="perp/:coin" element={<PerpView />} />
          <Route path="post/:no" element={<PostDetailView />} />
          <Route path="profile/:username" element={<PublicProfileView />} />
        </Route>
      </Routes>
      </PhoneFrame>
    </BrowserRouter>
  )
}
