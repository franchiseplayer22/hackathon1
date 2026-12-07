import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import { VersionedTransaction } from '@solana/web3.js'
import { Wallet, Copy, Check, ExternalLink, RefreshCw, Mail, QrCode } from 'lucide-react'
import PositionsPanel from '@/components/PositionsPanel'
import { C } from '@/constants/tokens'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { useAuthStore } from '@/stores/useAuthStore'
import { useFeedStore } from '@/stores/useFeedStore'
import { usePositionStore, isLivePred } from '@/stores/usePositionStore'
import { useTradeSheetStore } from '@/stores/useTradeSheetStore'
import { useDepositModalStore } from '@/stores/useDepositModalStore'
import { COIN_LOGO } from '@/components/PostCard'
import { MIN_POSITION_USD, canPost } from '@/lib/postGate'
import {
  buildClosePosition as buildClosePredPosition,
  buildClaim,
  executePredTx,
  sendSignedToRpc,
  fmtCents,
  type PredPosition,
} from '@/lib/jupPredict'
import {
  buildClosePerpPosition,
  executeSignedTx,
  type JupCoin,
  type JupPerpPosition,
} from '@/lib/jupPerps'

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

export default function WalletView({ embedded = false, section = 'wallet' }: { embedded?: boolean; section?: 'wallet' | 'positions' }) {
  const navigate = useNavigate()
  const { authenticated, user, linkEmail, linkGoogle, linkWallet } = usePrivy()
  const solWallet = useActiveSolanaWallet()
  const openTrade = useTradeSheetStore((s) => s.open)
  const openDeposit = useDepositModalStore((s) => s.open)

  const username = useAuthStore((s) => s.username)
  const settlePositionPosts = useFeedStore((s) => s.settlePositionPosts)

  const storeAddr = usePositionStore((s) => s.walletAddress)
  const positions = usePositionStore((s) => s.positions)
  const closedTrades = usePositionStore((s) => s.closedTrades)
  const predPositions = usePositionStore((s) => s.predPositions)
  const walletUsd = usePositionStore((s) => s.walletUsd)
  const openNotionalUsd = usePositionStore((s) => s.openNotionalUsd)
  const totalPnlUsd = usePositionStore((s) => s.totalPnlUsd)
  const loading = usePositionStore((s) => s.loading)
  const refresh = usePositionStore((s) => s.refresh)

  const [copied, setCopied] = useState(false)
  const [busyPubkey, setBusyPubkey] = useState<string | null>(null)
  const [txNotice, setTxNotice] = useState<{ sig?: string; label?: string; error?: string } | null>(null)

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
  const unlocked = canPost(openNotionalUsd)

  const linkedEmail = user?.email?.address ?? null
  const linkedGoogle = user?.google?.email ?? null
  const hasExternalSolWallet = Boolean(
    user?.linkedAccounts?.some(
      (a: any) => a.type === 'wallet' && a.chainType === 'solana' && a.walletClientType !== 'privy',
    ),
  )
  const walletSourceLabel =
    solWallet?.walletClientType === 'privy'
      ? 'Privy Embedded'
      : solWallet?.walletClientType
        ? solWallet.walletClientType.charAt(0).toUpperCase() + solWallet.walletClientType.slice(1)
        : null

  function handleCopy() {
    if (!addr) return
    navigator.clipboard.writeText(addr).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  async function handleClosePerp(pos: JupPerpPosition) {
    if (!solWallet || !addr || busyPubkey) return
    setBusyPubkey(pos.pubkey)
    setTxNotice(null)
    try {
      const built = await buildClosePerpPosition({
        walletAddress: addr,
        positionPubkey: pos.pubkey,
      })
      const tx = VersionedTransaction.deserialize(Buffer.from(built.serializedTxBase64, 'base64'))
      const signed = await solWallet.signTransaction(tx)
      const sig = await executeSignedTx(Buffer.from(signed.serialize()).toString('base64'), 'decrease-position')

      const finalPnl = built.pnlUsd || pos.pnlUsd
      const finalExit = built.exitPx || pos.markPx
      if (username) {
        await settlePositionPosts({
          posterId: username,
          positionPubkey: pos.pubkey,
          coin: pos.coin,
          side: pos.side,
          exitPx: finalExit,
          pnlUsd: finalPnl,
        })
      }

      setTxNotice({ sig, label: `Closed ${pos.side === 'long' ? 'Long' : 'Short'} ${pos.coin} (${fmtPnl(finalPnl)})` })
      refresh(addr)
      setTimeout(() => refresh(addr), 4500)
    } catch (e: any) {
      setTxNotice({ error: e?.message ?? 'Failed to close perp position' })
    } finally {
      setBusyPubkey(null)
    }
  }

  async function handleSellOrClaimPred(pos: PredPosition) {
    if (!solWallet || !addr || busyPubkey) return
    setBusyPubkey(pos.pubkey)
    setTxNotice(null)
    try {
      let sig: string
      let label: string
      if (pos.claimable) {
        const built = await buildClaim(pos.pubkey, addr)
        const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64'))
        const signed = await solWallet.signTransaction(tx)
        sig = await sendSignedToRpc(signed.serialize())
        label = `Claimed ${fmtUsd(built.payoutUsd || pos.payoutUsd)}`
      } else {
        const built = await buildClosePredPosition(pos.pubkey, addr)
        const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64'))
        const signed = await solWallet.signTransaction(tx)
        sig = await executePredTx(Buffer.from(signed.serialize()).toString('base64'), built.context)
        label = `Sold ${pos.isYes ? 'Yes' : 'No'} position`
      }

      if (username) {
        await settlePositionPosts({
          posterId: username,
          positionPubkey: pos.pubkey,
          marketId: pos.marketId,
          exitPx: pos.claimable ? 1 : (pos.markPx ?? pos.avgPx),
          pnlUsd: pos.pnlUsd,
        })
      }

      setTxNotice({ sig, label })
      refresh(addr)
      setTimeout(() => refresh(addr), 4500)
    } catch (e: any) {
      setTxNotice({ error: e?.message ?? 'Transaction failed' })
    } finally {
      setBusyPubkey(null)
    }
  }

  return (
    <div style={{ minHeight: embedded ? undefined : '100%', backgroundColor: C.screen }}>
      {/* Header (omitted when embedded inside ProfileView) */}
      {!embedded && (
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
      )}

      {section === 'wallet' && (
      <>
      {/* Balance card */}
      <div style={{ margin: 16, backgroundColor: '#141416', borderRadius: 16, border: `1px solid ${C.divider}`, padding: '18px 18px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <span style={{ fontSize: 12.5, color: C.secondary }}>
            {walletSourceLabel ? `Solana Wallet · ${walletSourceLabel}` : 'Solana Wallet (SOL + USDC)'}
          </span>
          <span style={{ fontSize: 12, color: C.secondary, fontFamily: GEIST }}>
            {fmtUsd(openNotionalUsd)} open
          </span>
        </div>
        <div style={{ fontSize: 32, fontWeight: 700, color: '#fff', marginBottom: 10, fontFamily: GEIST }}>
          {walletUsd != null ? fmtUsd(walletUsd) : '—'}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => openDeposit('SOL')}
            className="pressable"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: '#FFFFFF',
              color: '#000000',
              border: 'none',
              borderRadius: 20,
              padding: '6px 13px',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
              fontFamily: GEIST,
            }}
          >
            <QrCode size={13} strokeWidth={2.3} /> Deposit
          </button>
          {addr && (
            <button
              onClick={handleCopy}
              style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: 20, padding: '6px 12px', cursor: 'pointer' }}
            >
              <span style={{ fontSize: 12, color: '#EDEDF0', fontFamily: GEIST, fontVariantNumeric: 'tabular-nums' }}>{shortAddr}</span>
              {copied ? <Check size={12} color="#00C805" /> : <Copy size={12} color={C.secondary} />}
            </button>
          )}
          {addr && (
            <a
              href={`https://solscan.io/account/${addr}`}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'rgba(255,255,255,0.06)', borderRadius: 20, padding: '6px 10px', fontSize: 12, color: C.secondary, textDecoration: 'none' }}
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

      {/* Cross-device sign-in & linked accounts */}
      <div style={{ margin: '0 16px 14px', backgroundColor: '#141416', borderRadius: 14, border: `1px solid ${C.divider}`, padding: '12px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#EDEDF0' }}>Cross-device sign-in</span>
          <span style={{ fontSize: 11, color: C.secondary }}>Desktop & mobile Safari</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {linkedEmail ? (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(0,200,5,0.09)',
                border: '1px solid rgba(0,200,5,0.22)',
                borderRadius: 20,
                padding: '5px 10px',
                fontSize: 12,
                color: '#D8F5DA',
                fontWeight: 500,
              }}
            >
              <Check size={11} color="#00C805" />
              <span style={{ maxWidth: 170, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{linkedEmail}</span>
            </span>
          ) : (
            <button
              onClick={() => linkEmail()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(255,255,255,0.07)',
                border: `1px solid ${C.divider}`,
                borderRadius: 20,
                padding: '5px 11px',
                fontSize: 12,
                color: '#EDEDF0',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <Mail size={11} color={C.secondary} /> Link Email
            </button>
          )}

          {linkedGoogle ? (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(0,200,5,0.09)',
                border: '1px solid rgba(0,200,5,0.22)',
                borderRadius: 20,
                padding: '5px 10px',
                fontSize: 12,
                color: '#D8F5DA',
                fontWeight: 500,
              }}
            >
              <Check size={11} color="#00C805" /> Google
            </span>
          ) : (
            <button
              onClick={() => linkGoogle()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(255,255,255,0.07)',
                border: `1px solid ${C.divider}`,
                borderRadius: 20,
                padding: '5px 11px',
                fontSize: 12,
                color: '#EDEDF0',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              + Link Google
            </button>
          )}

          {hasExternalSolWallet ? (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(0,200,5,0.09)',
                border: '1px solid rgba(0,200,5,0.22)',
                borderRadius: 20,
                padding: '5px 10px',
                fontSize: 12,
                color: '#D8F5DA',
                fontWeight: 500,
              }}
            >
              <Check size={11} color="#00C805" /> Solana Wallet
            </span>
          ) : (
            <button
              onClick={() => linkWallet()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(255,255,255,0.07)',
                border: `1px solid ${C.divider}`,
                borderRadius: 20,
                padding: '5px 11px',
                fontSize: 12,
                color: '#EDEDF0',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <Wallet size={11} color={C.secondary} /> Link Solana Wallet
            </button>
          )}
        </div>
      </div>

      </>
      )}

      {/* Tx feedback banner */}
      {txNotice && (
        <div
          style={{
            margin: '0 16px 14px',
            padding: '10px 12px',
            borderRadius: 10,
            backgroundColor: txNotice.error ? 'rgba(235,46,43,0.12)' : 'rgba(0,200,5,0.1)',
            border: `1px solid ${txNotice.error ? 'rgba(235,46,43,0.35)' : 'rgba(0,200,5,0.3)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            fontSize: 12.5,
            color: txNotice.error ? '#EB2E2B' : '#00C805',
          }}
        >
          <span>{txNotice.error ?? txNotice.label}</span>
          {txNotice.sig && (
            <a
              href={`https://solscan.io/tx/${txNotice.sig}`}
              target="_blank"
              rel="noreferrer"
              style={{ color: '#fff', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 600, flexShrink: 0 }}
            >
              Solscan <ExternalLink size={11} />
            </a>
          )}
        </div>
      )}


      {section === 'wallet' && (
      <>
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
          <div style={{ fontSize: 18, fontWeight: 700, color: totalPnlUsd >= 0 ? '#00C805' : '#EB2E2B', fontFamily: GEIST }}>
            {fmtPnl(totalPnlUsd)}
          </div>
        </div>
        <div style={{ flex: 1, backgroundColor: '#141416', borderRadius: 12, border: `1px solid ${C.divider}`, padding: '12px 14px' }}>
          <div style={{ fontSize: 11.5, color: C.secondary, marginBottom: 3 }}>Open Positions</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: '#fff', fontFamily: GEIST }}>
            {positions.length + livePreds.length}
          </div>
        </div>
      </div>

      </>
      )}

      {section === 'positions' && (
        <PositionsPanel
          positions={positions}
          predPositions={predPositions}
          closedTrades={closedTrades}
          loading={loading}
          busyPubkey={busyPubkey}
          onClosePerp={handleClosePerp}
          onSellOrClaimPred={handleSellOrClaimPred}
        />
      )}
    </div>
  )
}
