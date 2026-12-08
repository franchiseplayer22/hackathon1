import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePrivy } from '@privy-io/react-auth'
import QRCode from 'qrcode'
import { X, Copy, Check, RefreshCw, ExternalLink, Wallet, ArrowRight, ArrowUpDown } from 'lucide-react'
import { useDepositModalStore, type DepositAsset } from '@/stores/useDepositModalStore'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { usePositionStore } from '@/stores/usePositionStore'
import { fetchWalletBalances, type WalletBalances } from '@/lib/portfolio'
import { SOL_MINT, USDC_MINT } from '@/lib/jupPerps'
import { executeSwapQuote, fetchSwapQuote, GAS_RESERVE_SOL, type JupQuoteResponse } from '@/lib/jupSwap'
import { COIN_LOGO } from '@/components/PostCard'

const GEIST = "'Geist', system-ui, sans-serif"
const USDC_LOGO = 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/logo.png'

function fmtUsd(val: number): string {
  if (!Number.isFinite(val)) return '$0.00'
  return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export default function DepositModal() {
  const navigate = useNavigate()
  const { authenticated } = usePrivy()
  const solWallet = useActiveSolanaWallet()
  const isOpen = useDepositModalStore((s) => s.isOpen)
  const initialAsset = useDepositModalStore((s) => s.asset)
  const close = useDepositModalStore((s) => s.close)

  const storeAddr = usePositionStore((s) => s.walletAddress)
  const refreshPositions = usePositionStore((s) => s.refresh)

  const addr = solWallet?.address ?? storeAddr ?? ''

  const [mode, setMode] = useState<'deposit' | 'swap'>('deposit')
  const [asset, setAsset] = useState<DepositAsset>(initialAsset)
  const [qrUrl, setQrUrl] = useState<string>('')
  const [copied, setCopied] = useState(false)
  const [balances, setBalances] = useState<WalletBalances | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [depositFlash, setDepositFlash] = useState<string | null>(null)
  const prevTotalRef = useRef<number | null>(null)

  // Swap tab state
  const [swapFrom, setSwapFrom] = useState<DepositAsset>('SOL')
  const [swapAmtStr, setSwapAmtStr] = useState('')
  const [swapQuote, setSwapQuote] = useState<JupQuoteResponse | null>(null)
  const [swapQuoting, setSwapQuoting] = useState(false)
  const [swapPhase, setSwapPhase] = useState<'idle' | 'swapping' | 'done' | 'error'>('idle')
  const [swapMsg, setSwapMsg] = useState<string | null>(null)
  const [swapSig, setSwapSig] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      setMode('deposit')
      setAsset(initialAsset)
      setDepositFlash(null)
      setSwapPhase('idle')
      setSwapMsg(null)
      setSwapSig(null)
      prevTotalRef.current = null
    }
  }, [isOpen, initialAsset])

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, close])

  // Generate crisp high-EC QR code for raw Solana base58 address (works across Phantom, Coinbase, Robinhood, Solflare, Backpack)
  useEffect(() => {
    if (!isOpen || !addr) {
      setQrUrl('')
      return
    }
    let cancelled = false
    QRCode.toDataURL(addr, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'H',
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrUrl(url)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isOpen, addr])

  async function loadBalances(silent = false) {
    if (!addr) return
    if (!silent) setRefreshing(true)
    try {
      const next = await fetchWalletBalances(addr)
      if (prevTotalRef.current != null && next.totalUsd - prevTotalRef.current > 0.05) {
        const delta = next.totalUsd - prevTotalRef.current
        setDepositFlash(`+${fmtUsd(delta)} received!`)
        refreshPositions(addr)
      }
      prevTotalRef.current = next.totalUsd
      setBalances(next)
    } catch {
      // keep previous balance
    } finally {
      if (!silent) setRefreshing(false)
    }
  }

  // Auto-poll every 6 seconds while modal is open so deposits appear live
  useEffect(() => {
    if (!isOpen || !addr) return
    loadBalances(false)
    const id = setInterval(() => loadBalances(true), 6000)
    return () => clearInterval(id)
  }, [isOpen, addr])

  const swapTo: DepositAsset = swapFrom === 'SOL' ? 'USDC' : 'SOL'
  const swapAmount = Math.max(0, parseFloat(swapAmtStr) || 0)
  const maxSwapIn =
    swapFrom === 'SOL'
      ? Math.max(0, (balances?.sol ?? 0) - GAS_RESERVE_SOL)
      : balances?.usdc ?? 0

  // Live Jupiter Swap v1 quote when Swap tab is active
  useEffect(() => {
    setSwapQuote(null)
    if (!isOpen || mode !== 'swap' || swapAmount <= 0) {
      setSwapQuoting(false)
      return
    }
    const decimals = swapFrom === 'SOL' ? 9 : 6
    const atomic = Math.floor(swapAmount * 10 ** decimals)
    if (atomic <= 0) return
    const ctrl = new AbortController()
    setSwapQuoting(true)
    const t = setTimeout(() => {
      fetchSwapQuote(
        {
          inputMint: swapFrom === 'SOL' ? SOL_MINT : USDC_MINT,
          outputMint: swapTo === 'SOL' ? SOL_MINT : USDC_MINT,
          amountAtomic: String(atomic),
          slippageBps: 100,
        },
        ctrl.signal,
      )
        .then((q) => {
          if (!ctrl.signal.aborted) {
            setSwapQuote(q)
            setSwapQuoting(false)
          }
        })
        .catch(() => {
          if (!ctrl.signal.aborted) {
            setSwapQuote(null)
            setSwapQuoting(false)
          }
        })
    }, 350)
    return () => {
      ctrl.abort()
      clearTimeout(t)
    }
  }, [isOpen, mode, swapFrom, swapTo, swapAmount])

  const quotedOutUi = swapQuote
    ? Number(swapQuote.outAmount) / (swapTo === 'SOL' ? 1e9 : 1e6)
    : null

  async function handleSwap() {
    if (!solWallet || swapAmount <= 0 || swapPhase === 'swapping') return
    if (swapAmount > maxSwapIn + 1e-6) {
      setSwapPhase('error')
      setSwapMsg(
        swapFrom === 'SOL'
          ? `Keep ~${GAS_RESERVE_SOL} SOL for network gas.`
          : 'Insufficient USDC balance.',
      )
      return
    }
    setSwapPhase('swapping')
    setSwapMsg(null)
    setSwapSig(null)
    try {
      const decimals = swapFrom === 'SOL' ? 9 : 6
      const atomic = Math.floor(swapAmount * 10 ** decimals)
      const freshQuote = await fetchSwapQuote({
        inputMint: swapFrom === 'SOL' ? SOL_MINT : USDC_MINT,
        outputMint: swapTo === 'SOL' ? SOL_MINT : USDC_MINT,
        amountAtomic: String(atomic),
        slippageBps: 100,
      })
      const sig = await executeSwapQuote(solWallet, freshQuote)
      setSwapPhase('done')
      setSwapSig(sig)
      setSwapMsg(`Swapped ${swapAmount} ${swapFrom} → ${swapTo}`)
      setSwapAmtStr('')
      setSwapQuote(null)
      loadBalances(false)
      if (addr) refreshPositions(addr)
    } catch (e) {
      setSwapPhase('error')
      setSwapMsg(e instanceof Error ? e.message : 'Swap failed')
    }
  }

  if (!isOpen) return null

  const walletSource =
    solWallet?.walletClientType === 'privy'
      ? 'Privy Embedded'
      : solWallet?.walletClientType
        ? solWallet.walletClientType.charAt(0).toUpperCase() + solWallet.walletClientType.slice(1)
        : 'Solana'

  function handleCopy() {
    if (!addr) return
    navigator.clipboard.writeText(addr).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Deposit Solana"
      onClick={close}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 396,
          backgroundColor: '#0E0E12',
          borderRadius: 24,
          border: '1px solid rgba(255, 255, 255, 0.11)',
          boxShadow: '0 24px 70px rgba(0, 0, 0, 0.75)',
          padding: '20px 20px 18px',
          fontFamily: GEIST,
          color: '#FFFFFF',
          maxHeight: '92dvh',
          overflowY: 'auto',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.3 }}>Deposit Solana</span>
            {authenticated && (
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: '#A1A1AA',
                  backgroundColor: 'rgba(255,255,255,0.07)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: 999,
                  padding: '2px 8px',
                }}
              >
                {walletSource}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Close deposit modal"
            onClick={close}
            style={{
              width: 30,
              height: 30,
              borderRadius: 15,
              border: 'none',
              backgroundColor: 'rgba(255,255,255,0.08)',
              color: '#A1A1AA',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {!authenticated ? (
          <div style={{ textAlign: 'center', padding: '18px 8px 8px' }}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                backgroundColor: 'rgba(255,255,255,0.07)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 14px',
              }}
            >
              <Wallet size={24} color="#EDEDF0" />
            </div>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>Sign in to get your Solana QR</div>
            <div style={{ fontSize: 13, color: '#8E8E93', lineHeight: '19px', marginBottom: 18 }}>
              Connect Phantom/Solflare or sign in with Google/Email for an instant Solana wallet.
            </div>
            <button
              type="button"
              onClick={() => {
                close()
                navigate('/login')
              }}
              style={{
                width: '100%',
                height: 46,
                borderRadius: 999,
                border: 'none',
                backgroundColor: '#FFFFFF',
                color: '#000000',
                fontSize: 14.5,
                fontWeight: 700,
                cursor: 'pointer',
                fontFamily: GEIST,
              }}
            >
              Sign in
            </button>
          </div>
        ) : (
          <>
            {/* Mode segmented switch: Deposit QR | Swap SOL <-> USDC */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 4,
                padding: 3,
                borderRadius: 12,
                backgroundColor: '#16161C',
                border: '1px solid rgba(255,255,255,0.07)',
                marginBottom: 14,
              }}
            >
              {(
                [
                  { id: 'deposit' as const, label: 'Deposit (QR)' },
                  { id: 'swap' as const, label: 'Swap SOL ↔ USDC' },
                ] as const
              ).map((t) => {
                const active = mode === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setMode(t.id)
                      setSwapMsg(null)
                      setSwapSig(null)
                    }}
                    style={{
                      height: 32,
                      borderRadius: 9,
                      border: 'none',
                      backgroundColor: active ? '#FFFFFF' : 'transparent',
                      color: active ? '#000000' : '#A1A1AA',
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      fontFamily: GEIST,
                      transition: 'background-color 0.14s ease, color 0.14s ease',
                    }}
                  >
                    {t.label}
                  </button>
                )
              })}
            </div>

            {mode === 'deposit' ? (
              <>
            {/* Asset selector + live balance */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
              {(
                [
                  { id: 'SOL' as const, logo: COIN_LOGO.SOL, label: 'SOL', sub: balances ? `${balances.sol.toFixed(3)} SOL` : '—' },
                  { id: 'USDC' as const, logo: USDC_LOGO, label: 'USDC', sub: balances ? fmtUsd(balances.usdc) : '—' },
                ] as const
              ).map((item) => {
                const active = asset === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAsset(item.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 9,
                      padding: '9px 11px',
                      borderRadius: 14,
                      backgroundColor: active ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.03)',
                      border: active ? '1px solid rgba(255,255,255,0.28)' : '1px solid rgba(255,255,255,0.07)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontFamily: GEIST,
                    }}
                  >
                    <img
                      src={item.logo}
                      alt={item.label}
                      style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#FFFFFF', lineHeight: '16px' }}>{item.label}</div>
                      <div style={{ fontSize: 11.5, color: '#8E8E93', fontVariantNumeric: 'tabular-nums', lineHeight: '15px' }}>
                        {item.sub}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>

            {/* Live deposit received toast */}
            {depositFlash && (
              <div
                style={{
                  marginBottom: 12,
                  padding: '8px 12px',
                  borderRadius: 12,
                  backgroundColor: 'rgba(0, 200, 5, 0.14)',
                  border: '1px solid rgba(0, 200, 5, 0.35)',
                  color: '#00C805',
                  fontSize: 13,
                  fontWeight: 600,
                  textAlign: 'center',
                }}
              >
                {depositFlash}
              </div>
            )}

            {/* Centered QR Code Card */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 14 }}>
              <div
                style={{
                  position: 'relative',
                  width: 214,
                  height: 214,
                  borderRadius: 20,
                  backgroundColor: '#FFFFFF',
                  padding: 11,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 8px 30px rgba(0,0,0,0.45)',
                }}
              >
                {qrUrl ? (
                  <img
                    src={qrUrl}
                    alt="Solana wallet deposit QR code"
                    style={{ width: '100%', height: '100%', display: 'block', borderRadius: 10 }}
                  />
                ) : (
                  <div style={{ color: '#555', fontSize: 12.5 }}>Generating QR…</div>
                )}
                {/* Center token badge (safe with H error correction) */}
                {qrUrl && (
                  <div
                    style={{
                      position: 'absolute',
                      width: 38,
                      height: 38,
                      borderRadius: '50%',
                      backgroundColor: '#FFFFFF',
                      padding: 3,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.22)',
                    }}
                  >
                    <img
                      src={asset === 'USDC' ? USDC_LOGO : COIN_LOGO.SOL}
                      alt={asset}
                      style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
                    />
                  </div>
                )}
              </div>

              <div style={{ marginTop: 10, fontSize: 11.5, color: '#8E8E93', textAlign: 'center' }}>
                Scan with Phantom, Coinbase, Robinhood, or any Solana wallet
              </div>
            </div>

            {/* Address copy box */}
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Click to copy Solana address"
              style={{
                width: '100%',
                backgroundColor: '#16161C',
                border: '1px solid rgba(255,255,255,0.09)',
                borderRadius: 14,
                padding: '10px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
                marginBottom: 10,
                textAlign: 'left',
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 10.5, fontWeight: 600, color: '#71717A', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 2 }}>
                  Your Solana address ({asset})
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: '#EDEDF0',
                    fontFamily: GEIST,
                    fontVariantNumeric: 'tabular-nums',
                    wordBreak: 'break-all',
                    lineHeight: '16px',
                  }}
                >
                  {addr || 'Connecting wallet…'}
                </div>
              </div>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  backgroundColor: copied ? 'rgba(0,200,5,0.14)' : 'rgba(255,255,255,0.07)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {copied ? <Check size={15} color="#00C805" /> : <Copy size={15} color="#D4D4D8" />}
              </div>
            </button>

            {/* Primary white Copy CTA */}
            <button
              type="button"
              onClick={handleCopy}
              className="pressable"
              style={{
                width: '100%',
                height: 46,
                borderRadius: 999,
                border: 'none',
                backgroundColor: copied ? '#00C805' : '#FFFFFF',
                color: '#000000',
                fontSize: 14.5,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                fontFamily: GEIST,
                transition: 'background-color 0.15s ease',
              }}
            >
              {copied ? <Check size={16} strokeWidth={2.5} /> : <Copy size={15} strokeWidth={2.2} />}
              <span>{copied ? 'Address copied!' : 'Copy Solana address'}</span>
            </button>
              </>
            ) : (
              <div>
                {/* From card */}
                <div
                  style={{
                    backgroundColor: '#15151B',
                    border: '1px solid rgba(255,255,255,0.09)',
                    borderRadius: 16,
                    padding: '12px 14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 11.5, color: '#8E8E93', fontWeight: 500 }}>You pay</span>
                    <span style={{ fontSize: 11.5, color: '#8E8E93', fontVariantNumeric: 'tabular-nums' }}>
                      Bal:{' '}
                      {swapFrom === 'SOL'
                        ? balances ? `${balances.sol.toFixed(4)} SOL` : '—'
                        : balances ? `${balances.usdc.toFixed(2)} USDC` : '—'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 7,
                        backgroundColor: 'rgba(255,255,255,0.07)',
                        borderRadius: 999,
                        padding: '5px 10px 5px 6px',
                        flexShrink: 0,
                      }}
                    >
                      <img
                        src={swapFrom === 'SOL' ? COIN_LOGO.SOL : USDC_LOGO}
                        alt={swapFrom}
                        style={{ width: 20, height: 20, borderRadius: '50%', objectFit: 'cover' }}
                      />
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: '#FFFFFF' }}>{swapFrom}</span>
                    </div>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={swapAmtStr}
                      onChange={(e) => {
                        setSwapAmtStr(e.target.value.replace(/[^0-9.]/g, ''))
                        setSwapPhase('idle')
                        setSwapMsg(null)
                      }}
                      disabled={swapPhase === 'swapping'}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        background: 'transparent',
                        border: 'none',
                        outline: 'none',
                        color: '#FFFFFF',
                        fontSize: 22,
                        fontWeight: 700,
                        textAlign: 'right',
                        fontFamily: GEIST,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                    {[0.25, 0.5, 0.75, 1].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          if (maxSwapIn <= 0) return
                          const v = maxSwapIn * pct
                          setSwapAmtStr(swapFrom === 'SOL' ? v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') : v.toFixed(2))
                          setSwapPhase('idle')
                          setSwapMsg(null)
                        }}
                        style={{
                          flex: 1,
                          height: 26,
                          borderRadius: 8,
                          border: '1px solid rgba(255,255,255,0.08)',
                          backgroundColor: 'rgba(255,255,255,0.05)',
                          color: '#D4D4D8',
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                          fontFamily: GEIST,
                        }}
                      >
                        {pct === 1 ? 'Max' : `${pct * 100}%`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Flip direction button */}
                <div style={{ display: 'flex', justifyContent: 'center', margin: '-10px 0', position: 'relative', zIndex: 2 }}>
                  <button
                    type="button"
                    aria-label="Flip swap direction"
                    onClick={() => {
                      setSwapFrom((prev) => (prev === 'SOL' ? 'USDC' : 'SOL'))
                      setSwapAmtStr('')
                      setSwapQuote(null)
                      setSwapPhase('idle')
                      setSwapMsg(null)
                    }}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      border: '1px solid rgba(255,255,255,0.14)',
                      backgroundColor: '#1B1B22',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <ArrowUpDown size={15} />
                  </button>
                </div>

                {/* To card */}
                <div
                  style={{
                    backgroundColor: '#15151B',
                    border: '1px solid rgba(255,255,255,0.09)',
                    borderRadius: 16,
                    padding: '12px 14px',
                    marginBottom: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 11.5, color: '#8E8E93', fontWeight: 500 }}>You receive (est.)</span>
                    <span style={{ fontSize: 11.5, color: '#8E8E93' }}>Jupiter Swap</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 7,
                        backgroundColor: 'rgba(255,255,255,0.07)',
                        borderRadius: 999,
                        padding: '5px 10px 5px 6px',
                        flexShrink: 0,
                      }}
                    >
                      <img
                        src={swapTo === 'SOL' ? COIN_LOGO.SOL : USDC_LOGO}
                        alt={swapTo}
                        style={{ width: 20, height: 20, borderRadius: '50%', objectFit: 'cover' }}
                      />
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: '#FFFFFF' }}>{swapTo}</span>
                    </div>
                    <div
                      style={{
                        fontSize: 22,
                        fontWeight: 700,
                        color: quotedOutUi != null ? '#FFFFFF' : '#52525B',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {swapQuoting
                        ? '…'
                        : quotedOutUi != null
                          ? swapTo === 'USDC'
                            ? quotedOutUi.toFixed(2)
                            : quotedOutUi.toFixed(4)
                          : '0.00'}
                    </div>
                  </div>
                </div>

                {/* Swap status notice */}
                {swapMsg && (
                  <div
                    style={{
                      marginBottom: 10,
                      padding: '8px 11px',
                      borderRadius: 11,
                      backgroundColor: swapPhase === 'error' ? 'rgba(235,46,43,0.12)' : 'rgba(0,200,5,0.12)',
                      border: `1px solid ${swapPhase === 'error' ? 'rgba(235,46,43,0.35)' : 'rgba(0,200,5,0.32)'}`,
                      color: swapPhase === 'error' ? '#F87171' : '#00C805',
                      fontSize: 12.5,
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span>{swapMsg}</span>
                    {swapSig && (
                      <a
                        href={`https://solscan.io/tx/${swapSig}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: '#FFFFFF', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0 }}
                      >
                        Solscan <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSwap}
                  disabled={swapPhase === 'swapping' || swapAmount <= 0 || !solWallet}
                  className="pressable"
                  style={{
                    width: '100%',
                    height: 46,
                    borderRadius: 999,
                    border: 'none',
                    backgroundColor: swapAmount > 0 && swapPhase !== 'swapping' ? '#FFFFFF' : 'rgba(255,255,255,0.14)',
                    color: swapAmount > 0 && swapPhase !== 'swapping' ? '#000000' : '#71717A',
                    fontSize: 14.5,
                    fontWeight: 700,
                    cursor: swapAmount > 0 && swapPhase !== 'swapping' ? 'pointer' : 'not-allowed',
                    fontFamily: GEIST,
                  }}
                >
                  {swapPhase === 'swapping' ? 'Swapping via Jupiter…' : `Swap ${swapFrom} → ${swapTo}`}
                </button>

                <div style={{ marginTop: 8, textAlign: 'center', fontSize: 11.5, color: '#71717A' }}>
                  Predictions also auto-swap SOL → USDC on order submit.
                </div>
              </div>
            )}

            {/* Bottom utility row */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginTop: 12,
                paddingTop: 10,
                borderTop: '1px solid rgba(255,255,255,0.07)',
                fontSize: 12,
              }}
            >
              <button
                type="button"
                onClick={() => {
                  loadBalances(false)
                  if (addr) refreshPositions(addr)
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#A1A1AA',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: 'pointer',
                  padding: 0,
                  fontSize: 12,
                  fontFamily: GEIST,
                }}
              >
                <RefreshCw size={12} className={refreshing ? 'spin' : undefined} />
                {balances ? `${fmtUsd(balances.totalUsd)} bal` : 'Refresh'}
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                {addr && (
                  <a
                    href={`https://solscan.io/account/${addr}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      color: '#A1A1AA',
                      textDecoration: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    Solscan <ExternalLink size={11} />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    close()
                    navigate('/profile?tab=wallet')
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#EDEDF0',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    cursor: 'pointer',
                    padding: 0,
                    fontSize: 12,
                    fontFamily: GEIST,
                  }}
                >
                  Wallet <ArrowRight size={12} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
