import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { ArrowLeft, Mail, KeyRound } from 'lucide-react'

function GoogleIcon() {
  return (
    <svg width={21} height={21} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z" />
      <path fill="#34A853" d="M3.6 7.3l3.2 2.3C7.7 7.6 9.7 6.2 12 6.2c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.5 12 2.5c-3.7 0-6.9 2.1-8.4 4.8z" opacity="0" />
      <path fill="#4285F4" d="M21.1 14.2c.1-.5.1-.9.1-1.4 0-.5-.1-.9-.1-1.3H12v3.9h5.4c-.3 1.3-1.1 2.4-2.3 3.1l3.5 2.7c2.1-1.9 2.5-4.7 2.5-7z" />
      <path fill="#34A853" d="M12 21.5c2.6 0 4.8-.9 6.6-2.3l-3.5-2.7c-.9.6-2.1 1-3.1 1-2.5 0-4.6-1.7-5.4-4l-3.3 2.5C4.8 19.3 8.1 21.5 12 21.5z" />
      <path fill="#FBBC05" d="M6.6 13.5c-.2-.6-.3-1.2-.3-1.8s.1-1.2.3-1.8L3.3 7.4C2.8 8.7 2.5 10.3 2.5 12s.3 3.3.8 4.6l3.3-3.1z" />
      <path fill="#EA4335" d="M12 6c1.5 0 2.9.5 3.9 1.5l2.9-2.9C17 3 14.7 2 12 2 8.1 2 4.8 4.2 3.3 7.4l3.3 2.5C7.4 7.7 9.5 6 12 6z" />
    </svg>
  )
}

function AppleIcon() {
  return (
    <svg width={21} height={21} viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
    </svg>
  )
}

function PolymarketIcon() {
  return (
    <svg width={21} height={21} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5.5 4.25L18.5 8.15V15.85L5.5 19.75V4.25Z"
        stroke="#2E5CFF"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <path
        d="M5.5 8.6L14.2 12L5.5 15.4"
        stroke="#FFFFFF"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default function LoginView() {
  const navigate = useNavigate()
  const { login, authenticated, ready } = usePrivy()

  useEffect(() => {
    if (ready && authenticated) navigate('/feed', { replace: true })
  }, [ready, authenticated, navigate])

  const circleBtnStyle: React.CSSProperties = {
    width: 54,
    height: 54,
    borderRadius: 999,
    background: 'transparent',
    border: '1px solid rgba(255, 255, 255, 0.22)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transition: 'background-color 0.14s ease, border-color 0.14s ease',
  }

  return (
    <div
      style={{
        minHeight: '100dvh',
        width: '100%',
        backgroundColor: '#000000',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: 'calc(14px + var(--safe-top)) 24px calc(28px + var(--safe-bottom))',
      }}
    >
      {/* Inner mobile-width column */}
      <div
        style={{
          width: '100%',
          maxWidth: 400,
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Top-left back arrow */}
        <div style={{ display: 'flex', alignItems: 'center', height: 40 }}>
          <button
            type="button"
            aria-label="Back"
            onClick={() => navigate(-1)}
            className="pressable"
            style={{
              background: 'none',
              border: 'none',
              padding: 4,
              marginLeft: -4,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ArrowLeft size={23} color="#FFFFFF" strokeWidth={2} />
          </button>
        </div>

        {/* Center brand + headline */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            paddingBottom: 24,
          }}
        >
          <div
            style={{
              fontSize: 44,
              fontWeight: 800,
              letterSpacing: -2,
              color: '#FFFFFF',
              lineHeight: 1,
              marginBottom: 18,
            }}
          >
            yuso
          </div>
          <h1
            style={{
              margin: 0,
              fontSize: 28,
              fontWeight: 700,
              color: '#FFFFFF',
              letterSpacing: -0.6,
              textAlign: 'center',
            }}
          >
            Create an account
          </h1>
        </div>

        {/* Bottom auth controls */}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          {/* 4 circular auth providers: Google, Apple, Email, Polymarket */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
            <button
              type="button"
              aria-label="Continue with Google"
              title="Continue with Google"
              className="pressable"
              onClick={() => login({ loginMethods: ['google'] })}
              style={circleBtnStyle}
            >
              <GoogleIcon />
            </button>
            <button
              type="button"
              aria-label="Continue with Apple"
              title="Continue with Apple"
              className="pressable"
              onClick={() => login({ loginMethods: ['apple'] })}
              style={circleBtnStyle}
            >
              <AppleIcon />
            </button>
            <button
              type="button"
              aria-label="Continue with Email"
              title="Continue with Email"
              className="pressable"
              onClick={() => login({ loginMethods: ['email'] })}
              style={circleBtnStyle}
            >
              <Mail size={20} color="#FFFFFF" strokeWidth={1.8} />
            </button>
            <button
              type="button"
              aria-label="Continue with Polymarket"
              title="Continue with Polymarket"
              className="pressable"
              onClick={() => login({ loginMethods: ['wallet'] })}
              style={circleBtnStyle}
            >
              <PolymarketIcon />
            </button>
          </div>

          {/* "or" divider */}
          <div
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              marginTop: 26,
              marginBottom: 22,
            }}
          >
            <div style={{ flex: 1, height: 1, backgroundColor: 'rgba(255, 255, 255, 0.14)' }} />
            <span style={{ fontSize: 13.5, color: '#8E8E93', fontWeight: 500 }}>or</span>
            <div style={{ flex: 1, height: 1, backgroundColor: 'rgba(255, 255, 255, 0.14)' }} />
          </div>

          {/* Primary white pill: Create an account with passkey */}
          <button
            type="button"
            className="pressable"
            onClick={() => login({ loginMethods: ['passkey'] })}
            style={{
              width: '100%',
              height: 58,
              borderRadius: 999,
              backgroundColor: '#FFFFFF',
              color: '#000000',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 11,
              padding: '0 22px',
              fontSize: 16.5,
              fontWeight: 700,
              fontFamily: 'inherit',
              letterSpacing: -0.2,
            }}
          >
            <KeyRound size={20} color="#000000" strokeWidth={2.2} style={{ flexShrink: 0 }} />
            <span>Create an account with passkey</span>
          </button>

          {/* Terms footer */}
          <div
            style={{
              marginTop: 22,
              textAlign: 'center',
              fontSize: 12.5,
              lineHeight: '18px',
              color: '#71717A',
              maxWidth: 320,
            }}
          >
            By continuing, you agree to our{' '}
            <span style={{ color: '#A1A1AA' }}>Terms</span>,{' '}
            <span style={{ color: '#A1A1AA' }}>Privacy Policy</span> and{' '}
            <span style={{ color: '#A1A1AA' }}>Cookie Use</span>.
          </div>
        </div>
      </div>
    </div>
  )
}
