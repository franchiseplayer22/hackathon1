import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Menu, Copy, Check, ExternalLink, Mail, Wallet, RefreshCw } from 'lucide-react'
import { C } from '@/constants/tokens'
import { COIN_LOGO } from '@/components/PostCard'
import { fetchExtraTokens, fetchWalletBalances, type ExtraToken } from '@/lib/portfolio'
import { USDC_MINT, type JupClosedTrade } from '@/lib/jupPerps'
import type { PredPosition } from '@/lib/jupPredict'
import WithdrawSheet from '@/components/WithdrawSheet'

const GEIST = "'Geist', system-ui, sans-serif"
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace"
const SOL_MINT = 'So11111111111111111111111111111111111111112'
const USDC_ICON = 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/logo.png'

interface TokenMeta { symbol: string; name: string; icon: string | null }
interface AssetRow { key: string; name: string; sub: string; value: string; icon: string | null; usd: number }

/** Symbol / name / icon for mints via Jupiter's token API (cached for the session). */
const metaCache = new Map<string, TokenMeta>()
async function fetchTokenMeta(mints: string[]): Promise<Map<string, TokenMeta>> {
  const missing = mints.filter((m) => !metaCache.has(m))
  if (missing.length) {
    try {
      const res = await fetch(`https://lite-api.jup.ag/tokens/v2/search?query=${missing.join(',')}`)
      if (res.ok) {
        const list = (await res.json()) as Array<{ id: string; symbol?: string; name?: string; icon?: string }>
        for (const t of list) metaCache.set(t.id, { symbol: t.symbol ?? '', name: t.name ?? t.symbol ?? '', icon: t.icon ?? null })
      }
    } catch { /* fall back to short mint */ }
  }
  return metaCache
}

function fmtUsd(v: number): string {
  return `$${(Number.isFinite(v) ? v : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtAmt(v: number): string {
  if (v >= 1000) return v.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (v >= 1) return String(Number(v.toFixed(4)))
  return String(Number(v.toPrecision(3)))
}

function fmtDate(ms: number): string {
  if (!ms) return ''
  return new Date(ms < 1e12 ? ms * 1000 : ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export default function WalletHome({
  address,
  signer,
  walletUsd,
  unrealizedPnl,
  closedTrades,
  predPositions,
  loading,
  onRefresh,
  onDeposit,
  linked,
  onLinkEmail,
  onLinkGoogle,
  onLinkWallet,
  positionsSlot,
}: {
  address: string
  signer: { address: string; signTransaction: (tx: any) => Promise<any> } | null
  walletUsd: number | null
  unrealizedPnl: number
  closedTrades: JupClosedTrade[]
  predPositions: PredPosition[]
  loading: boolean
  onRefresh: () => void
  onDeposit: () => void
  linked: { email: string | null; google: string | null; solanaWallet: boolean }
  onLinkEmail: () => void
  onLinkGoogle: () => void
  onLinkWallet: () => void
  /** Open/closed positions, shown under the token rows on the Assets tab. */
  positionsSlot?: ReactNode
}) {
  const [tab, setTab] = useState<'assets' | 'activity'>('assets')
  const [assets, setAssets] = useState<AssetRow[] | null>(null)
  const [balances, setBalances] = useState({ sol: 0, usdc: 0 })
  const [menuOpen, setMenuOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  const loadAssets = useCallback(async () => {
    if (!address) return
    const [b, extras] = await Promise.all([
      fetchWalletBalances(address).catch(() => ({ sol: 0, usdc: 0, solPrice: 0, totalUsd: 0 })),
      fetchExtraTokens(address).catch(() => [] as ExtraToken[]),
    ])
    setBalances({ sol: b.sol, usdc: b.usdc })
    const meta = await fetchTokenMeta([SOL_MINT, USDC_MINT, ...extras.map((t) => t.mint)])
    const rows: AssetRow[] = []
    if (b.usdc > 0 || b.sol <= 0) {
      rows.push({ key: 'usdc', name: 'USDC', sub: `${fmtAmt(b.usdc)} USDC · Solana`, value: fmtUsd(b.usdc), usd: b.usdc, icon: meta.get(USDC_MINT)?.icon ?? USDC_ICON })
    }
    if (b.sol > 0 || b.usdc <= 0) {
      rows.push({ key: 'sol', name: 'Solana', sub: `${fmtAmt(b.sol)} SOL · Solana`, value: fmtUsd(b.sol * b.solPrice), usd: b.sol * b.solPrice, icon: meta.get(SOL_MINT)?.icon ?? COIN_LOGO.SOL ?? null })
    }
    for (const t of extras) {
      const m = meta.get(t.mint)
      const sym = m?.symbol || `${t.mint.slice(0, 4)}…`
      rows.push({
        key: t.mint,
        name: m?.name || sym,
        sub: `${fmtAmt(t.uiAmount)} ${sym} · Solana`,
        value: t.usd > 0 ? fmtUsd(t.usd) : `${fmtAmt(t.uiAmount)} ${sym}`,
        usd: t.usd,
        icon: m?.icon ?? null,
      })
    }
    rows.sort((a, b2) => b2.usd - a.usd)
    setAssets(rows)
  }, [address])

  useEffect(() => { loadAssets() }, [loadAssets, walletUsd])

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [menuOpen])

  function copyAddress() {
    navigator.clipboard.writeText(address).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const total = walletUsd ?? 0
  const [dollars, cents] = fmtUsd(total).split('.')
  const shortAddr = address ? `${address.slice(0, 5)}…${address.slice(-4)}` : ''

  const activity = [
    ...closedTrades.map((t, i) => ({
      key: t.txHash || `${t.positionPubkey}-${i}`,
      title: `${t.coin}-PERP ${t.side === 'long' ? 'Long' : 'Short'}`,
      sub: [t.action, fmtDate(t.timestamp)].filter(Boolean).join(' · '),
      pnl: t.pnlUsd,
      time: t.timestamp < 1e12 ? t.timestamp * 1000 : t.timestamp,
      href: t.txHash ? `https://solscan.io/tx/${t.txHash}` : null,
      icon: COIN_LOGO[t.coin] ?? null,
    })),
    ...predPositions.filter((p) => p.claimed || p.claimable || p.contracts <= 0).map((p) => ({
      key: p.pubkey,
      title: p.eventTitle || p.title || 'Prediction market',
      sub: [`${p.isYes ? 'Yes' : 'No'} · ${p.claimable ? 'Claimable' : 'Settled'}`, fmtDate(p.openedAt)].filter(Boolean).join(' · '),
      pnl: p.pnlUsd,
      time: p.openedAt < 1e12 ? p.openedAt * 1000 : p.openedAt,
      href: `https://solscan.io/account/${p.pubkey}`,
      icon: p.imageUrl,
    })),
  ].sort((a, b) => b.time - a.time)

  const menuItem: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '11px 14px',
    background: 'none', border: 'none', color: '#fff', fontSize: 14.5, fontFamily: GEIST,
    textAlign: 'left', cursor: 'pointer', textDecoration: 'none', fontWeight: 400,
  }

  return (
    <div style={{ fontFamily: GEIST, paddingBottom: 110 }}>
      {/* Wallet  ·  address  ·  ☰ */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '18px 18px 0' }}>
        <span style={{ fontSize: 22, fontWeight: 600, color: '#fff', letterSpacing: -0.3 }}>Wallet</span>
        <button
          type="button"
          onClick={copyAddress}
          aria-label="Copy address"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: C.secondary, fontFamily: MONO, fontSize: 13 }}
        >
          {shortAddr}
          {copied ? <Check size={12} color="#00C805" /> : <Copy size={11} />}
        </button>
        <div style={{ flex: 1 }} />
        <div ref={menuRef} style={{ position: 'relative' }}>
          <button
            type="button"
            aria-label="Wallet menu"
            onClick={() => setMenuOpen((o) => !o)}
            style={{ background: 'none', border: 'none', padding: 4, cursor: 'pointer', display: 'flex' }}
          >
            <Menu size={24} color="#fff" strokeWidth={2} />
          </button>
          {menuOpen && (
            <div
              style={{
                position: 'absolute', right: 0, top: 36, zIndex: 30, width: 240, padding: '6px 0',
                background: '#111113', border: `1px solid ${C.divider}`, borderRadius: 14,
                boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
              }}
            >
              <button type="button" style={menuItem} onClick={() => { copyAddress(); setMenuOpen(false) }}>
                <Copy size={15} color={C.secondary} /> Copy address
              </button>
              <a href={`https://solscan.io/account/${address}`} target="_blank" rel="noreferrer" style={menuItem} onClick={() => setMenuOpen(false)}>
                <ExternalLink size={15} color={C.secondary} /> View on Solscan
              </a>
              <button type="button" style={menuItem} onClick={() => { onRefresh(); loadAssets(); setMenuOpen(false) }}>
                <RefreshCw size={15} color={C.secondary} className={loading ? 'spin' : undefined} /> Refresh
              </button>
              <div style={{ height: 1, background: C.divider, margin: '6px 0' }} />
              <div style={{ padding: '6px 14px 4px', fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase', color: C.secondary }}>Sign-in methods</div>
              <button type="button" style={menuItem} disabled={!!linked.email} onClick={() => { onLinkEmail(); setMenuOpen(false) }}>
                <Mail size={15} color={C.secondary} />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{linked.email ?? 'Link email'}</span>
                {linked.email && <Check size={14} color="#00C805" />}
              </button>
              <button type="button" style={menuItem} disabled={!!linked.google} onClick={() => { onLinkGoogle(); setMenuOpen(false) }}>
                <span style={{ width: 15, textAlign: 'center', color: C.secondary, fontWeight: 600 }}>G</span>
                <span style={{ flex: 1 }}>{linked.google ? 'Google' : 'Link Google'}</span>
                {linked.google && <Check size={14} color="#00C805" />}
              </button>
              <button type="button" style={menuItem} disabled={linked.solanaWallet} onClick={() => { onLinkWallet(); setMenuOpen(false) }}>
                <Wallet size={15} color={C.secondary} />
                <span style={{ flex: 1 }}>{linked.solanaWallet ? 'Solana wallet' : 'Link Solana wallet'}</span>
                {linked.solanaWallet && <Check size={14} color="#00C805" />}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Balance */}
      <div style={{ padding: '26px 18px 0' }}>
        <div style={{ fontSize: 56, lineHeight: 1, fontWeight: 400, color: '#fff', letterSpacing: -2 }}>
          {dollars}
          <span style={{ color: '#5E5E64', fontWeight: 300 }}>.{cents}</span>
        </div>
        <div style={{ marginTop: 12, fontSize: 15, fontWeight: 300, color: C.secondary }}>
          <span style={{ fontWeight: 500, color: unrealizedPnl > 0 ? '#00C805' : unrealizedPnl < 0 ? '#EB2E2B' : C.secondary }}>
            {unrealizedPnl >= 0 ? '+' : '-'}{fmtUsd(Math.abs(unrealizedPnl))}
          </span>{' '}
          unrealized
        </div>
      </div>

      {/* Deposit / Withdraw */}
      <div style={{ display: 'flex', gap: 12, padding: '26px 18px 24px' }}>
        <button
          type="button"
          onClick={onDeposit}
          className="pressable"
          style={{ flex: 1, height: 54, borderRadius: 999, border: 'none', background: '#fff', color: '#000', fontSize: 17, fontWeight: 600, fontFamily: GEIST, cursor: 'pointer' }}
        >
          Deposit
        </button>
        <button
          type="button"
          onClick={() => setWithdrawOpen(true)}
          disabled={!signer}
          className="pressable"
          style={{ flex: 1, height: 54, borderRadius: 999, border: '1px solid #3A3A40', background: 'transparent', color: '#fff', fontSize: 17, fontWeight: 600, fontFamily: GEIST, cursor: signer ? 'pointer' : 'not-allowed', opacity: signer ? 1 : 0.5 }}
        >
          Withdraw
        </button>
      </div>

      {/* Assets / Activity */}
      <div style={{ display: 'flex', gap: 28, padding: '0 18px', borderTop: `1px solid ${C.divider}`, borderBottom: `1px solid ${C.divider}` }}>
        {([['assets', `Assets${assets ? ` (${assets.length})` : ''}`], ['activity', 'Activity']] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            style={{
              background: 'none', border: 'none', cursor: 'pointer', padding: '16px 0 14px', fontFamily: GEIST,
              fontSize: 16.5, fontWeight: 500, color: tab === key ? '#fff' : '#6E6E74',
              borderBottom: tab === key ? '2px solid #fff' : '2px solid transparent', marginBottom: -1,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'assets' ? (
        assets == null ? (
          <div style={{ padding: 28, textAlign: 'center', color: C.secondary, fontSize: 14, fontWeight: 300 }}>Loading balances…</div>
        ) : (
          assets.map((a) => (
            <div key={a.key} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', borderBottom: `1px solid ${C.divider}` }}>
              <div style={{ width: 46, height: 46, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: '#1A1A1D', border: '1px solid rgba(255,255,255,0.06)' }}>
                {a.icon && <img src={a.icon} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 17, fontWeight: 500, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.name}</div>
                <div style={{ fontSize: 14.5, fontWeight: 300, color: C.secondary, marginTop: 2 }}>{a.sub}</div>
              </div>
              <div style={{ fontSize: 17, fontWeight: 500, color: '#fff', flexShrink: 0 }}>{a.value}</div>
            </div>
          ))
        )
      ) : null}

      {tab === 'assets' && positionsSlot && (
        <>
          <div style={{ padding: '22px 18px 2px', fontSize: 16.5, fontWeight: 500, color: '#fff', fontFamily: GEIST }}>Positions</div>
          {positionsSlot}
        </>
      )}

      {tab === 'assets' ? null : activity.length === 0 ? (
        <div style={{ padding: 28, textAlign: 'center', color: C.secondary, fontSize: 14, fontWeight: 300 }}>No activity yet.</div>
      ) : (
        activity.slice(0, 40).map((a) => (
          <a
            key={a.key}
            href={a.href ?? undefined}
            target="_blank"
            rel="noreferrer"
            style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', borderBottom: `1px solid ${C.divider}`, textDecoration: 'none' }}
          >
            <div style={{ width: 46, height: 46, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: '#1A1A1D', border: '1px solid rgba(255,255,255,0.06)' }}>
              {a.icon && <img src={a.icon} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 500, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.title}</div>
              <div style={{ fontSize: 14, fontWeight: 300, color: C.secondary, marginTop: 2 }}>{a.sub}</div>
            </div>
            <div style={{ fontSize: 16, fontWeight: 500, color: a.pnl >= 0 ? '#00C805' : '#EB2E2B', flexShrink: 0 }}>
              {a.pnl >= 0 ? '+' : '-'}{fmtUsd(Math.abs(a.pnl))}
            </div>
          </a>
        ))
      )}

      {withdrawOpen && signer && (
        <WithdrawSheet
          wallet={signer}
          balances={balances}
          onClose={() => setWithdrawOpen(false)}
          onSent={() => { onRefresh(); loadAssets() }}
        />
      )}
    </div>
  )
}
