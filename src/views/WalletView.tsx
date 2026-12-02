import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy, useWallets } from '@privy-io/react-auth'
import { Wallet, TrendingUp, TrendingDown, Copy } from 'lucide-react'
import { C } from '@/constants/tokens'
import { useAuthStore } from '@/stores/useAuthStore'
import { useTradingStore } from '@/stores/useTradingStore'

function fmtUsd(val: number): string {
  if (!Number.isFinite(val)) return '$0.00'
  return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtPnl(val: number): string {
  const sign = val >= 0 ? '+' : '-'
  const abs = Math.abs(val)
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1)}k`
  return `${sign}$${abs.toFixed(2)}`
}

export default function WalletView() {
  const navigate = useNavigate()
  const { authenticated } = usePrivy()
  const { wallets } = useWallets()
  const username = useAuthStore((s) => s.username)
  const eoaAddress = useTradingStore((s) => s.eoaAddress)
  const usdcBalance = useTradingStore((s) => s.usdcBalance)
  const livePositions = useTradingStore((s) => s.livePositions)
  const closedPositions = useTradingStore((s) => s.closedPositions)
  const recentActivity = useTradingStore((s) => s.recentActivity)
  const refreshWallet = useTradingStore((s) => s.refreshWallet)
  const loading = useTradingStore((s) => s.loading)

  const embeddedWallet = wallets.find((w) => w.walletClientType === 'privy')

  useEffect(() => {
    if (embeddedWallet?.address) {
      refreshWallet(embeddedWallet.address)
    }
  }, [embeddedWallet?.address])

  const totalPnl = livePositions.reduce((s, p) => s + (p.cashPnl || 0), 0)
    + closedPositions.reduce((s, p) => s + (p.realizedPnl ?? p.cashPnl ?? 0), 0)

  if (!authenticated) {
    return (
      <div style={{ minHeight: '100%', backgroundColor: C.screen, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
        <Wallet size={48} color={C.secondary} />
        <div style={{ color: '#fff', fontSize: 18, fontWeight: 600 }}>Connect to trade</div>
        <div style={{ color: C.secondary, fontSize: 14, textAlign: 'center' }}>Sign in to access your Polymarket wallet and positions.</div>
        <button onClick={() => navigate('/login')} style={{ background: '#fff', border: 'none', borderRadius: 24, padding: '12px 32px', fontSize: 15, fontWeight: 600, cursor: 'pointer', marginTop: 8 }}>
          Sign in
        </button>
      </div>
    )
  }

  const addr = eoaAddress ?? embeddedWallet?.address ?? ''
  const shortAddr = addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : ''

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Header */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: C.header, paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ padding: '12px 16px' }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: '#fff' }}>Wallet</span>
        </div>
      </div>

      {/* Balance card */}
      <div style={{ margin: 16, backgroundColor: '#141416', borderRadius: 16, border: `1px solid ${C.divider}`, padding: '20px 20px 16px' }}>
        <div style={{ fontSize: 12.5, color: C.secondary, marginBottom: 4 }}>USDC Balance</div>
        <div style={{ fontSize: 32, fontWeight: 700, color: '#fff', marginBottom: 8 }}>{fmtUsd(usdcBalance)}</div>

        {addr && (
          <button
            onClick={() => { navigator.clipboard.writeText(addr).catch(() => {}) }}
            style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: 20, padding: '5px 12px', cursor: 'pointer' }}
          >
            <span style={{ fontSize: 12, color: C.secondary, fontFamily: 'monospace' }}>{shortAddr}</span>
            <Copy size={12} color={C.secondary} />
          </button>
        )}
      </div>

      {/* PnL summary */}
      {(livePositions.length > 0 || closedPositions.length > 0) && (
        <div style={{ margin: '0 16px 16px', display: 'flex', gap: 10 }}>
          <div style={{ flex: 1, backgroundColor: '#141416', borderRadius: 12, border: `1px solid ${C.divider}`, padding: '12px 14px' }}>
            <div style={{ fontSize: 11.5, color: C.secondary, marginBottom: 3 }}>Net PnL</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: totalPnl >= 0 ? '#00C805' : '#EB2E2B' }}>{fmtPnl(totalPnl)}</div>
          </div>
          <div style={{ flex: 1, backgroundColor: '#141416', borderRadius: 12, border: `1px solid ${C.divider}`, padding: '12px 14px' }}>
            <div style={{ fontSize: 11.5, color: C.secondary, marginBottom: 3 }}>Positions</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#fff' }}>{livePositions.length}</div>
          </div>
        </div>
      )}

      {/* Live positions */}
      {livePositions.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ padding: '10px 16px', borderTop: `1px solid ${C.divider}`, borderBottom: `1px solid ${C.divider}` }}>
            <span style={{ fontSize: 13.5, fontWeight: 600, color: '#fff' }}>Open Positions</span>
          </div>
          {livePositions.map((pos, i) => (
            <div key={i} style={{ padding: '12px 16px', borderBottom: `1px solid ${C.divider}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, color: '#fff', marginBottom: 2 }} className="line-clamp-1">{pos.title ?? pos.slug}</div>
                <div style={{ fontSize: 12, color: C.secondary }}>{pos.outcome} · {pos.size?.toFixed(0)} shares</div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: (pos.cashPnl ?? 0) >= 0 ? '#00C805' : '#EB2E2B' }}>
                  {fmtPnl(pos.cashPnl ?? 0)}
                </div>
                <div style={{ fontSize: 12, color: C.secondary }}>{fmtUsd(pos.currentValue ?? 0)}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Activity */}
      {recentActivity.length > 0 && (
        <div>
          <div style={{ padding: '10px 16px', borderTop: `1px solid ${C.divider}`, borderBottom: `1px solid ${C.divider}` }}>
            <span style={{ fontSize: 13.5, fontWeight: 600, color: '#fff' }}>Recent Activity</span>
          </div>
          {recentActivity.slice(0, 20).map((act, i) => (
            <div key={i} style={{ padding: '10px 16px', borderBottom: `1px solid ${C.divider}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: '#fff' }} className="line-clamp-1">{act.title ?? act.slug}</div>
                <div style={{ fontSize: 12, color: C.secondary, marginTop: 1 }}>{(act as any).type ?? 'trade'}</div>
              </div>
              {(act as any).amount != null && (
                <div style={{ fontSize: 13, fontWeight: 600, color: ((act as any).amount ?? 0) >= 0 ? '#00C805' : '#EB2E2B', flexShrink: 0, marginLeft: 12 }}>
                  {fmtPnl((act as any).amount)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {loading && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}>
          <div className="spin" style={{ width: 20, height: 20, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      )}
    </div>
  )
}
