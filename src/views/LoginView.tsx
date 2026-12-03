import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { C } from '@/constants/tokens'

export default function LoginView() {
  const navigate = useNavigate()
  const { login, authenticated, ready } = usePrivy()

  useEffect(() => {
    if (ready && authenticated) navigate('/feed', { replace: true })
  }, [ready, authenticated])

  return (
    <div
      style={{
        minHeight: '100dvh',
        backgroundColor: C.screen,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 24px',
        gap: 0,
      }}
    >
      {/* Logo area */}
      <div style={{ marginBottom: 48, textAlign: 'center' }}>
        <div
          style={{
            fontSize: 48,
            fontWeight: 800,
            letterSpacing: -2,
            background: 'linear-gradient(90deg, #DAF8FF, #A5E9FF, #C89EF9, #FFA5D1)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            backgroundClip: 'text',
            lineHeight: 1,
            marginBottom: 8,
          }}
        >
          yuso
        </div>
        <div style={{ fontSize: 15, color: C.secondary, letterSpacing: 0.1 }}>
          no followers, no clout. every take starts equal.
        </div>
      </div>

      {/* Taglines */}
      <div style={{ marginBottom: 48, display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: 300 }}>
        {[
          ['🔥', 'Every take backed by a live position'],
          ['📈', 'Perps & prediction markets via Jupiter'],
          ['⚡', 'Zero-follower accounts can top the feed'],
        ].map(([icon, text]) => (
          <div key={text} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 18 }}>{icon}</span>
            <span style={{ fontSize: 14.5, color: '#ccc' }}>{text}</span>
          </div>
        ))}
      </div>

      {/* Sign in button */}
      <div style={{ width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <button
          onClick={() => login()}
          style={{
            width: '100%',
            background: '#fff',
            color: '#000',
            border: 'none',
            borderRadius: 14,
            padding: '15px 0',
            fontSize: 16,
            fontWeight: 700,
            cursor: 'pointer',
            letterSpacing: 0.1,
          }}
        >
          Sign in
        </button>
        <div style={{ textAlign: 'center', fontSize: 12.5, color: C.secondary, marginTop: 4 }}>
          Supports Google, Apple, Email & Passkeys
        </div>
      </div>

      <div style={{ position: 'absolute', bottom: 'calc(24px + var(--safe-bottom))', textAlign: 'center' }}>
        <div style={{ fontSize: 12, color: '#3A3A3C' }}>
          By signing in you agree to our Terms of Service
        </div>
      </div>
    </div>
  )
}
