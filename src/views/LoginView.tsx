import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { ArrowLeft, Mail, KeyRound } from 'lucide-react'
import { useAuthStore } from '@/stores/useAuthStore'

function GoogleIcon() {
  return (
    <svg width={21} height={21} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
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

function SolanaIcon({ color = '#000000' }: { color?: string }) {
  return (
    <svg width={19} height={19} viewBox="0 0 397.7 311.7" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        fill={color}
        d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1l62.7-62.7zM64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1L64.6 3.8zM333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1l-62.7-62.7z"
      />
    </svg>
  )
}

function isMobileWithoutSolanaProvider(): boolean {
  if (typeof window === 'undefined') return false
  const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '')
  const w = window as unknown as Record<string, unknown>
  const hasInjectedSolana = Boolean(
    w.solana ||
      (w.phantom as { solana?: unknown } | undefined)?.solana ||
      w.solflare ||
      w.backpack,
  )
  return isMobile && !hasInjectedSolana
}

export default function LoginView() {
  const navigate = useNavigate()
  const { login, authenticated, ready, user } = usePrivy()
  const username = useAuthStore((s) => s.username)
  const fetchingUsername = useAuthStore((s) => s.fetchingUsername)
  const fetchedForId = useAuthStore((s) => s.fetchedForId)
  const preferEmailPrimary = isMobileWithoutSolanaProvider()

  useEffect(() => {
    if (!ready || !authenticated || !user?.id) return
    if (fetchingUsername || fetchedForId !== user.id) return
    navigate(username ? '/feed' : '/onboarding', { replace: true })
  }, [ready, authenticated, user?.id, fetchingUsername, fetchedForId, username, navigate])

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
        minHeight: 'var(--app-h)',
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
          {/* 4 circular auth providers: Google, Apple, Email, Passkey */}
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
            {preferEmailPrimary ? (
              <button
                type="button"
                aria-label="Continue with Solana wallet"
                title="Continue with Solana wallet"
                className="pressable"
                onClick={() => login({ loginMethods: ['wallet'] })}
                style={circleBtnStyle}
              >
                <SolanaIcon color="#FFFFFF" />
              </button>
            ) : (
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
            )}
            <button
              type="button"
              aria-label="Continue with Passkey"
              title="Continue with Passkey"
              className="pressable"
              onClick={() => login({ loginMethods: ['passkey'] })}
              style={circleBtnStyle}
            >
              <KeyRound size={20} color="#FFFFFF" strokeWidth={1.8} />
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

          {/* Primary white pill: Solana wallet on desktop/in-app browser, Email on mobile Safari/Chrome */}
          <button
            type="button"
            className="pressable"
            onClick={() => login({ loginMethods: [preferEmailPrimary ? 'email' : 'wallet'] })}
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
            {preferEmailPrimary ? (
              <>
                <Mail size={19} color="#000000" strokeWidth={2.2} />
                <span>Continue with Email</span>
              </>
            ) : (
              <>
                <SolanaIcon color="#000000" />
                <span>Continue with Solana wallet</span>
              </>
            )}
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
