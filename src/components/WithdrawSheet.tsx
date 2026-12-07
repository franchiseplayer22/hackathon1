import { useEffect, useState } from 'react'
import { X, ExternalLink } from 'lucide-react'
import { C } from '@/constants/tokens'
import { getConnection } from '@/lib/portfolio'
import { USDC_MINT } from '@/lib/jupPerps'

const GEIST = "'Geist', system-ui, sans-serif"
/** SOL kept back for fees / rent when sending "Max" SOL. */
const SOL_RESERVE = 0.003

type Asset = 'SOL' | 'USDC'

interface SignerWallet {
  address: string
  signTransaction: (tx: any) => Promise<any>
}

export default function WithdrawSheet({
  wallet,
  balances,
  onClose,
  onSent,
}: {
  wallet: SignerWallet
  balances: { sol: number; usdc: number }
  onClose: () => void
  onSent: () => void
}) {
  const [asset, setAsset] = useState<Asset>(balances.usdc > 0 || balances.sol <= SOL_RESERVE ? 'USDC' : 'SOL')
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sig, setSig] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const available = asset === 'SOL' ? Math.max(0, balances.sol - SOL_RESERVE) : balances.usdc
  const amt = Number(amount)
  const amountValid = Number.isFinite(amt) && amt > 0 && amt <= available + 1e-9

  async function send() {
    setError(null)
    let recipient: any
    const web3 = await import('@solana/web3.js')
    try {
      recipient = new web3.PublicKey(to.trim())
    } catch {
      setError('That is not a valid Solana address.')
      return
    }
    if (recipient.toBase58() === wallet.address) { setError('That is your own address.'); return }
    if (!amountValid) { setError(amt > available ? 'Amount is more than your available balance.' : 'Enter an amount.'); return }

    setBusy(true)
    try {
      const conn = await getConnection()
      const from = new web3.PublicKey(wallet.address)
      const ixs: any[] = []
      if (asset === 'SOL') {
        ixs.push(web3.SystemProgram.transfer({ fromPubkey: from, toPubkey: recipient, lamports: Math.floor(amt * 1e9) }))
      } else {
        const spl = await import('@solana/spl-token')
        const mint = new web3.PublicKey(USDC_MINT)
        const fromAta = spl.getAssociatedTokenAddressSync(mint, from)
        const toAta = spl.getAssociatedTokenAddressSync(mint, recipient, true)
        ixs.push(spl.createAssociatedTokenAccountIdempotentInstruction(from, toAta, recipient, mint))
        ixs.push(spl.createTransferCheckedInstruction(fromAta, mint, toAta, from, BigInt(Math.floor(amt * 1e6)), 6))
      }
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed')
      const msg = new web3.TransactionMessage({ payerKey: from, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message()
      const tx = new web3.VersionedTransaction(msg)
      const signed = await wallet.signTransaction(tx)
      const signature = await conn.sendRawTransaction(signed.serialize(), { maxRetries: 3 })
      setSig(signature)
      await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed').catch(() => {})
      onSent()
    } catch (e: any) {
      const msg = String(e?.message ?? e ?? '')
      setError(/reject|denied|cancel/i.test(msg) ? 'Transaction cancelled.' : msg || 'Withdrawal failed.')
    } finally {
      setBusy(false)
    }
  }

  const field: React.CSSProperties = {
    width: '100%', height: 50, padding: '0 14px', borderRadius: 14,
    background: '#0E0E10', border: `1px solid ${C.divider}`, color: '#fff',
    fontSize: 15.5, fontFamily: GEIST, outline: 'none',
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Withdraw"
      onClick={() => !busy && onClose()}
      style={{ position: 'fixed', inset: 0, zIndex: 120, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 480, background: '#0A0A0B', borderTop: `1px solid ${C.divider}`,
          borderRadius: '22px 22px 0 0', padding: '18px 18px calc(22px + var(--safe-bottom))', fontFamily: GEIST,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <span style={{ fontSize: 19, fontWeight: 600, color: '#fff' }}>Withdraw</span>
          <button type="button" aria-label="Close" onClick={() => !busy && onClose()} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, display: 'flex' }}>
            <X size={20} color={C.secondary} />
          </button>
        </div>

        {sig && !error ? (
          <div style={{ textAlign: 'center', padding: '18px 0 6px' }}>
            <div style={{ fontSize: 17, fontWeight: 500, color: '#fff' }}>{busy ? 'Sending…' : 'Sent'}</div>
            <div style={{ fontSize: 14, color: C.secondary, marginTop: 6, fontWeight: 300 }}>
              {amount} {asset} to {to.slice(0, 4)}…{to.slice(-4)}
            </div>
            <a
              href={`https://solscan.io/tx/${sig}`}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 14, color: '#fff', fontSize: 14, textDecoration: 'none' }}
            >
              View on Solscan <ExternalLink size={13} />
            </a>
            <button
              type="button"
              onClick={onClose}
              style={{ display: 'block', width: '100%', height: 52, marginTop: 20, borderRadius: 999, border: 'none', background: '#fff', color: '#000', fontSize: 16, fontWeight: 600, cursor: 'pointer', fontFamily: GEIST }}
            >
              Done
            </button>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', padding: 3, borderRadius: 12, background: '#0E0E10', border: `1px solid ${C.divider}`, marginBottom: 14 }}>
              {(['USDC', 'SOL'] as Asset[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => { setAsset(a); setAmount(''); setError(null) }}
                  style={{
                    flex: 1, height: 36, border: 'none', borderRadius: 9, cursor: 'pointer', fontFamily: GEIST,
                    fontSize: 14.5, fontWeight: 500, background: asset === a ? '#222226' : 'transparent', color: asset === a ? '#fff' : C.secondary,
                  }}
                >
                  {a}
                </button>
              ))}
            </div>

            <label style={{ display: 'block', fontSize: 13, color: C.secondary, marginBottom: 6, fontWeight: 300 }}>To</label>
            <input
              value={to}
              onChange={(e) => { setTo(e.target.value); setError(null) }}
              placeholder="Solana address"
              autoComplete="off"
              spellCheck={false}
              style={{ ...field, marginBottom: 14, fontSize: 14 }}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <label style={{ fontSize: 13, color: C.secondary, fontWeight: 300 }}>Amount</label>
              <span style={{ fontSize: 13, color: C.secondary, fontWeight: 300 }}>
                Available {asset === 'SOL' ? available.toFixed(4) : available.toFixed(2)} {asset}
              </span>
            </div>
            <div style={{ position: 'relative', marginBottom: 14 }}>
              <input
                value={amount}
                onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, '')); setError(null) }}
                placeholder="0.00"
                inputMode="decimal"
                style={{ ...field, paddingRight: 70 }}
              />
              <button
                type="button"
                onClick={() => setAmount(asset === 'SOL' ? String(Math.floor(available * 1e6) / 1e6) : String(Math.floor(available * 100) / 100))}
                style={{ position: 'absolute', right: 8, top: 9, height: 32, padding: '0 12px', borderRadius: 999, border: `1px solid ${C.divider}`, background: 'transparent', color: '#fff', fontSize: 13, cursor: 'pointer', fontFamily: GEIST }}
              >
                Max
              </button>
            </div>

            {error && <div style={{ fontSize: 13.5, color: '#EB2E2B', marginBottom: 12 }}>{error}</div>}

            <button
              type="button"
              onClick={send}
              disabled={busy || !to.trim() || !amountValid}
              style={{
                width: '100%', height: 52, borderRadius: 999, border: 'none', fontFamily: GEIST,
                fontSize: 16, fontWeight: 600, cursor: busy ? 'wait' : 'pointer',
                background: busy || !to.trim() || !amountValid ? '#2A2A2E' : '#fff',
                color: busy || !to.trim() || !amountValid ? '#77777D' : '#000',
              }}
            >
              {busy ? 'Confirm in wallet…' : `Withdraw ${asset}`}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
