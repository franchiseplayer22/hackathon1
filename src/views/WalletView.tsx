import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { Wallet, Copy, Check, ExternalLink, RefreshCw } from 'lucide-react'
import { C } from '@/constants/tokens'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { usePositionStore, isLivePred } from '@/stores/usePositionStore'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import { COIN_LOGO } from '@/components/PostCard'
import { MIN_POSITION_USD, canPost } from '@/lib/postGate'
import { fmtCents } from '@/lib/jupPredict'
import { type JupCoin } from '@/lib/jupPerps'

const GEIST = "'Geist', system-ui, sans-serif"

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
  const solWallet = useActiveSolanaWallet()
  const openTrade = useTradeSheetStore((s) => s.open)

  const storeAddr = usePositionStore((s) => s.walletAddress)
  const positions = usePositionStore((s) => s.positions)
  const predPositions = usePositionStore((s) => s.predPositions)
  const walletUsd = usePositionStore((s) => s.walletUsd)
  const openNotionalUsd = usePositionStore((s) => s.openNotionalUsd)
  const loading = usePositionStore((s) => s.loading)
  const refresh = usePositionStore((s) => s.refresh)

  const [copied, setCopied] = useState(false)
  const addr = solWallet?.address ?? storeAddr ?? ''

  useEffect(() => {
    if (addr) refresh(addr)
  }, [addr])

  if (!authenticated) {
    return (
      <div style={{ minHeight: '100%', backgroundColor: C.screen, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
        <Wallet size={48} color={C.secondary} />
        <div style={{ color: '#fff', fontSize: 18, fontWeight: 600 }}>Connect Solana wallet</div>
        <div style={{ color: C.secondary, fontSize: 14, textAlign: 'center', maxWidth: 280 }}>
          Sign in to access your Solana wallet, Jupiter Perps, and prediction market positions.
        </div>
        <button
          onClick={() => navigate('/login')}
          style={{ background: '#fff', color: '#000', border: 'none', borderRadius: 24, padding: '12px 32px', fontSize: 15, fontWeight: 600, cursor: 'pointer', marginTop: 8 }}
        >
          Sign in
        </button>
      </div>
    )
  }

  const shortAddr = addr ? `${addr.slice(0, 5)}…${addr.slice(-4)}` : 'Connecting…'
  const livePreds = predPositions.filter(isLivePred)
  const settledPreds = predPositions.filter((p) => !isLivePred(p))
  const totalPnl =
    positions.reduce((s, p) => s + (p.pnlUsd || 0), 0) +
    predPositions.reduce((s, p) => s + (p.pnlUsd || 0), 0)
  const unlocked = canPost(openNotionalUsd)

  function handleCopy() {
    if (!addr) return
    navigator.clipboard.writeText(addr).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      {/* Header */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: C.header, paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: '#fff' }}>Wallet</span>
          <button
            onClick={() => addr && refresh(addr)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center' }}
            title="Refresh Solana positions"
          >
            <RefreshCw size={16} color={C.secondary} className={loading ? 'spin' : undefined} />
          </button>
        </div>
      </div>

      {/* Balance card */}
      <div style={{ margin: 16, backgroundColor: '#141416', borderRadius: 16, border: `1px solid ${C.divider}`, padding: '18px 18px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <span style={{ fontSize: 12.5, color: C.secondary }}>Solana Wallet (SOL + USDC)</span>
          <span style={{ fontSize: 12, color: C.secondary, fontFamily: GEIST }}>
            {fmtUsd(openNotionalUsd)} open
          </span>
        </div>
        <div style={{ fontSize: 32, fontWeight: 700, color: '#fff', marginBottom: 10, fontFamily: GEIST }}>
          {walletUsd != null ? fmtUsd(walletUsd) : '—'}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {addr && (
            <button
              onClick={handleCopy}
              style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: 20, padding: '5px 12px', cursor: 'pointer' }}
            >
              <span style={{ fontSize: 12, color: '#EDEDF0', fontFamily: 'monospace' }}>{shortAddr}</span>
              {copied ? <Check size={12} color="#00C805" /> : <Copy size={12} color={C.secondary} />}
            </button>
          )}
          {addr && (
            <a
              href={`https://solscan.io/account/${addr}`}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'rgba(255,255,255,0.06)', borderRadius: 20, padding: '5px 10px', fontSize: 12, color: C.secondary, textDecoration: 'none' }}
            >
              Solscan <ExternalLink size={11} />
            </a>
          )}
        </div>

        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.06)', fontSize: 12, color: unlocked ? '#00C805' : '#8E8E93', fontWeight: 500 }}>
          {unlocked
            ? 'Active position · posting & voting unlocked'
            : `Open a $${MIN_POSITION_USD}+ Jupiter position to post & vote`}
        </div>
      </div>

      {/* Quick trade pills */}
      <div style={{ display: 'flex', gap: 8, margin: '0 16px 16px' }}>
        {(['SOL', 'ETH', 'BTC'] as JupCoin[]).map((c) => (
          <button
            key={c}
            onClick={() => openTrade({ coin: c, side: 'long', leverage: 5 })}
            className="pressable"
            style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              backgroundColor: '#141416', border: `1px solid ${C.divider}`, borderRadius: 12,
              padding: '10px 8px', cursor: 'pointer',
            }}
          >
            <img src={COIN_LOGO[c]} alt={c} style={{ width: 18, height: 18, borderRadius: '50%' }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: '#fff', fontFamily: GEIST }}>{c}</span>
          </button>
        ))}
      </div>

      {/* PnL summary */}
      <div style={{ margin: '0 16px 16px', display: 'flex', gap: 10 }}>
        <div style={{ flex: 1, backgroundColor: '#141416', borderRadius: 12, border: `1px solid ${C.divider}`, padding: '12px 14px' }}>
          <div style={{ fontSize: 11.5, color: C.secondary, marginBottom: 3 }}>On-Chain PnL</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: totalPnl >= 0 ? '#00C805' : '#EB2E2B', fontFamily: GEIST }}>
            {fmtPnl(totalPnl)}
          </div>
        </div>
        <div style={{ flex: 1, backgroundColor: '#141416', borderRadius: 12, border: `1px solid ${C.divider}`, padding: '12px 14px' }}>
          <div style={{ fontSize: 11.5, color: C.secondary, marginBottom: 3 }}>Open Positions</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: '#fff', fontFamily: GEIST }}>
            {positions.length + livePreds.length}
          </div>
        </div>
      </div>

      {/* Jupiter Perps positions */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ padding: '10px 16px', borderTop: `1px solid ${C.divider}`, borderBottom: `1px solid ${C.divider}` }}>
          <span style={{ fontSize: 13.5, fontWeight: 600, color: '#fff' }}>Jupiter Perps</span>
        </div>
        {positions.length === 0 ? (
          <div style={{ padding: '20px 16px', textAlign: 'center', color: C.secondary, fontSize: 13.5 }}>
            No open Jupiter Perps positions.
          </div>
        ) : (
          positions.map((pos) => (
            <div
              key={pos.pubkey}
              onClick={() => openTrade({ coin: (['SOL', 'ETH', 'BTC'].includes(pos.coin) ? pos.coin : 'SOL') as JupCoin, side: pos.side, leverage: Math.max(2, Math.round(pos.leverage)) })}
              style={{ padding: '12px 16px', borderBottom: `1px solid ${C.divider}`, cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {COIN_LOGO[pos.coin] && <img src={COIN_LOGO[pos.coin]} alt={pos.coin} style={{ width: 20, height: 20, borderRadius: '50%' }} />}
                  <span style={{ fontSize: 14, fontWeight: 600, color: '#fff', fontFamily: GEIST }}>{pos.coin}-PERP</span>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: pos.side === 'long' ? '#00C805' : '#EB2E2B' }}>
                    {pos.side === 'long' ? 'Long' : 'Short'} {pos.leverage.toFixed(1)}×
                  </span>
                </div>
                <span style={{ fontSize: 14, fontWeight: 600, color: pos.pnlUsd >= 0 ? '#00C805' : '#EB2E2B', fontFamily: GEIST }}>
                  {fmtPnl(pos.pnlUsd)}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 12, color: C.secondary, fontFamily: GEIST }}>
                  Size {fmtUsd(pos.sizeUsd)} · Entry ${pos.entryPx.toFixed(2)}
                </span>
                <a
                  href={`https://solscan.io/account/${pos.pubkey}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  style={{ fontSize: 11.5, color: C.secondary, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 2 }}
                >
                  Solscan <ExternalLink size={10} />
                </a>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Jupiter Prediction Market positions */}
      {(livePreds.length > 0 || settledPreds.length > 0) && (
        <div>
          <div style={{ padding: '10px 16px', borderTop: `1px solid ${C.divider}`, borderBottom: `1px solid ${C.divider}` }}>
            <span style={{ fontSize: 13.5, fontWeight: 600, color: '#fff' }}>Prediction Markets</span>
          </div>
          {[...livePreds, ...settledPreds].map((pos) => (
            <div
              key={pos.pubkey}
              onClick={() => navigate(`/market/${pos.eventId || pos.marketId}`)}
              style={{ padding: '12px 16px', borderBottom: `1px solid ${C.divider}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', gap: 10 }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, color: '#fff', marginBottom: 2 }} className="line-clamp-1">
                  {pos.eventTitle || pos.title || pos.marketId}
                </div>
                <div style={{ fontSize: 12, color: C.secondary, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>{pos.isYes ? 'Yes' : 'No'} @ {fmtCents(pos.avgPx)} · {Math.round(pos.contracts)} shares</span>
                  <a
                    href={`https://solscan.io/account/${pos.pubkey}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    style={{ color: C.secondary, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 2 }}
                  >
                    Solscan <ExternalLink size={10} />
                  </a>
                </div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: pos.pnlUsd >= 0 ? '#00C805' : '#EB2E2B', fontFamily: GEIST }}>
                  {fmtPnl(pos.pnlUsd)}
                </div>
                <div style={{ fontSize: 12, color: C.secondary, fontFamily: GEIST }}>
                  {fmtUsd(pos.valueUsd || pos.costUsd)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
