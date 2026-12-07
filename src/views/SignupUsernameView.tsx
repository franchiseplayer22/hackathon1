import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { ArrowLeft } from 'lucide-react'
import { isUsernameAvailable, updateUsername } from '@/lib/auth'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { useAuthStore } from '@/stores/useAuthStore'

const USERNAME_RE = /^[a-z0-9_]{3,20}$/

function randomAnonHandle(): string {
  return `anon${Math.floor(10000 + Math.random() * 90000)}`
}

export default function SignupUsernameView() {
  const navigate = useNavigate()
  const { user, authenticated, ready, logout } = usePrivy()
  const wallet = useActiveSolanaWallet()
  const existingUsername = useAuthStore((s) => s.username)
  const setUsername = useAuthStore((s) => s.setUsername)

  const [handle, setHandle] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [doneHandle, setDoneHandle] = useState<string | null>(null)

  useEffect(() => {
    if (!ready) return
    if (!authenticated) {
      navigate('/login', { replace: true })
    } else if (existingUsername && !doneHandle) {
      navigate('/feed', { replace: true })
    }
  }, [ready, authenticated, existingUsername, doneHandle, navigate])

  const submitHandle = async (raw: string) => {
    if (!user?.id) return
    const clean = raw.trim().toLowerCase()
    if (!USERNAME_RE.test(clean)) {
      setErr('3–20 chars, lowercase letters, numbers, or underscores only')
      return
    }
    setBusy(true)
    setErr('')
    try {
      const available = await isUsernameAvailable(clean).catch(() => true)
      if (!available) {
        setErr('username taken')
        return
      }
      const saved = await updateUsername({
        privyId: user.id,
        username: clean,
        address: wallet?.address ?? '',
      })
      setUsername(saved)
      setDoneHandle(saved)
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    await submitHandle(handle)
  }

  const handleSkip = async () => {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      let candidate = randomAnonHandle()
      const ok = await isUsernameAvailable(candidate).catch(() => true)
      if (!ok) candidate = randomAnonHandle()
      await submitHandle(candidate)
    } finally {
      setBusy(false)
    }
  }

  // Done confirmation (matches im-up-billions/app/signup.tsx)
  if (doneHandle) {
    const addr = wallet?.address ?? ''
    return (
      <div
        style={{
          minHeight: 'var(--app-h)',
          width: '100%',
          backgroundColor: '#000000',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          padding: 'calc(24px + var(--safe-top)) 24px calc(36px + var(--safe-bottom))',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 400,
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 8 }}>
            <div style={{ fontSize: 40, fontWeight: 700, color: '#FFFFFF', letterSpacing: -1.2, lineHeight: 1.05 }}>
              you're in.
            </div>
            <div style={{ fontSize: 20, fontWeight: 500, color: '#8E8E93' }}>
              @{doneHandle}
            </div>
            {addr && (
              <div style={{ fontSize: 12.5, color: '#71717A', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                {addr.slice(0, 6)}…{addr.slice(-4)}
              </div>
            )}
            <div style={{ fontSize: 11.5, color: '#52525B', marginTop: 8 }}>
              Wallet secured by Privy
            </div>
          </div>

          <button
            type="button"
            className="pressable"
            onClick={() => navigate('/feed', { replace: true })}
            style={{
              width: '100%',
              height: 54,
              borderRadius: 999,
              backgroundColor: '#FFFFFF',
              color: '#000000',
              border: 'none',
              cursor: 'pointer',
              fontSize: 16,
              fontWeight: 700,
              fontFamily: 'inherit',
            }}
          >
            Enter yuso
          </button>
        </div>
      </div>
    )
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
      <div
        style={{
          width: '100%',
          maxWidth: 400,
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Top bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 40 }}>
          <button
            type="button"
            aria-label="Sign out"
            onClick={async () => {
              await logout().catch(() => {})
              navigate('/login', { replace: true })
            }}
            className="pressable"
            style={{
              background: 'none',
              border: 'none',
              padding: 4,
              marginLeft: -4,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              color: '#8E8E93',
              fontSize: 14,
              fontFamily: 'inherit',
            }}
          >
            <ArrowLeft size={20} color="#FFFFFF" strokeWidth={2} />
            <span>back</span>
          </button>
        </div>

        {/* Main form */}
        <form
          onSubmit={handleSubmit}
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 16,
            paddingBottom: 40,
          }}
        >
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: 28,
                fontWeight: 700,
                color: '#FFFFFF',
                letterSpacing: -0.6,
              }}
            >
              pick a handle
            </h1>
            <p style={{ margin: '6px 0 0', fontSize: 13.5, color: '#8E8E93', lineHeight: '19px' }}>
              lowercase letters, numbers, underscores — 3 to 20 chars
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: '#141414',
              borderRadius: 12,
              border: `1px solid ${err ? '#FF6B5E' : '#232325'}`,
              padding: '0 14px',
              height: 50,
            }}
          >
            <span style={{ fontSize: 16, color: '#8E8E93', marginRight: 4, fontWeight: 500 }}>@</span>
            <input
              type="text"
              value={handle}
              onChange={(e) => {
                setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20))
                setErr('')
              }}
              placeholder="username"
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              style={{
                flex: 1,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: '#FFFFFF',
                fontSize: 15.5,
                fontFamily: 'inherit',
              }}
            />
          </div>

          {err && (
            <div style={{ fontSize: 12.5, color: '#FF6B5E', marginTop: -8 }}>
              {err}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="pressable"
            style={{
              width: '100%',
              height: 52,
              borderRadius: 12,
              backgroundColor: '#FFFFFF',
              color: '#000000',
              border: 'none',
              cursor: busy ? 'not-allowed' : 'pointer',
              opacity: busy ? 0.55 : 1,
              fontSize: 16,
              fontWeight: 600,
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            {busy ? (
              <div className="spin" style={{ width: 18, height: 18, border: '2px solid rgba(0,0,0,0.2)', borderTopColor: '#000', borderRadius: '50%' }} />
            ) : (
              'Continue'
            )}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleSkip}
            style={{
              background: 'none',
              border: 'none',
              cursor: busy ? 'not-allowed' : 'pointer',
              opacity: busy ? 0.5 : 1,
              padding: '8px 0',
              color: '#8E8E93',
              fontSize: 14,
              fontWeight: 500,
              fontFamily: 'inherit',
            }}
          >
            Skip — use a random handle
          </button>

          <div style={{ fontSize: 11.5, color: '#52525B', textAlign: 'center', marginTop: 4 }}>
            Wallet secured by Privy
          </div>
        </form>
      </div>
    </div>
  )
}
