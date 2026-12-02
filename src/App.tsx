import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { useEffect } from 'react'
import { useAuthStore } from '@/stores/useAuthStore'
import Shell from '@/components/Shell'
import HomeView from '@/views/HomeView'
import SearchView from '@/views/SearchView'
import NotificationsView from '@/views/NotificationsView'
import ProfileView from '@/views/ProfileView'
import WalletView from '@/views/WalletView'
import ThreadDetailView from '@/views/ThreadDetailView'
import MarketView from '@/views/MarketView'
import PostDetailView from '@/views/PostDetailView'
import PublicProfileView from '@/views/PublicProfileView'
import LoginView from '@/views/LoginView'

function AuthSync() {
  const { user, authenticated } = usePrivy()
  const fetchUsername = useAuthStore((s) => s.fetchUsername)
  const clear = useAuthStore((s) => s.clear)

  useEffect(() => {
    if (authenticated && user?.id) {
      fetchUsername(user.id)
    } else if (!authenticated) {
      clear()
    }
  }, [authenticated, user?.id])

  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthSync />
      <Routes>
        <Route path="/login" element={<LoginView />} />
        <Route path="/" element={<Shell />}>
          <Route index element={<Navigate to="/feed" replace />} />
          <Route path="feed" element={<HomeView />} />
          <Route path="search" element={<SearchView />} />
          <Route path="notifications" element={<NotificationsView />} />
          <Route path="profile" element={<ProfileView />} />
          <Route path="wallet" element={<WalletView />} />
          <Route path="thread/:slug" element={<ThreadDetailView />} />
          <Route path="market/:slug" element={<MarketView />} />
          <Route path="post/:no" element={<PostDetailView />} />
          <Route path="profile/:username" element={<PublicProfileView />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
