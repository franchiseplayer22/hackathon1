// Mad Lib markets — feed card (built during the hackathon). Matches PostCard's layout.

import { useEffect, useRef, useState } from 'react'
import { usePrivy } from '@privy-io/react-auth'
import { useNavigate } from 'react-router-dom'
import { CloudRain, Activity, Sparkles, ExternalLink } from 'lucide-react'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { sentenceParts } from './core/templates'
import { claimWinnings, placeBet, requestFaucet, type MadlibMarket } from './api'
import { useMadlibStore } from './useMadlibStore'
import { cents, countdown, payoutFor, shortAddr, usd } from './format'

const GEIST = "'Geist', system-ui, sans-serif"
const GREEN = '#00C805'
const RED = '#EB2E2B'
const STAKES = [1, 5, 10]

const ICONS: Record<string, typeof CloudRain> = { rain: CloudRain, quake: Activity }

function ago(sec: number) {
  const s = Date.now() / 1000 - sec
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86_400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86_400)}d`
}

export default function MadLibCard({ market: m }: { market: MadlibMarket }) {
  const navigate = useNavigate()
  const { authenticated } = usePrivy()
  const wallet = useActiveSolanaWallet()
  const position = useMadlibStore((s) => s.positions[m.address])
  const balance = useMadlibStore((s) => s.balance)
  const refresh = useMadlibStore((s) => s.refresh)
  const focus = useMadlibStore((s) => s.focus)
  const setFocus = useMadlibStore((s) => s.setFocus)

  const [side, setSide] = useState<'yes' | 'no' | null>(null)
  const [stake, setStake] = useState(5)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; sig?: string; error?: boolean } | null>(null)
  const [, tick] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const focused = focus === m.address

  useEffect(() => {
    if (!focused) return
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const t = setTimeout(() => setFocus(null), 2400)
    return () => clearTimeout(t)
  }, [focused])

  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(id)
  }, [])

  const now = Date.now() / 1000
  const open = m.status === 'open' && now < m.cutoffTs
  const yesSoldOut = m.maxYes < 0.1
  const noSoldOut = m.maxNo < 0.1
  const priceBps = side === 'yes' ? m.yesPriceBps : side === 'no' ? m.noPriceBps : 0
  const maxForSide = side === 'yes' ? m.maxYes : side === 'no' ? m.maxNo : 0
  const Icon = ICONS[m.slug] ?? Sparkles

  const winning = position && m.status === 'resolved'
    ? m.outcome === 'yes' ? position.yes : m.outcome === 'no' ? position.no : m.outcome === 'void' ? position.cost : 0
    : 0

  async function run(fn: () => Promise<string>, done: string) {
    if (!authenticated || !wallet) { navigate('/login'); return }
    setBusy(true); setMsg(null)
    try {
      const sig = await fn()
      setMsg({ text: done, sig })
      setSide(null)
      await refresh(wallet.address)
    } catch (e: any) {
      setMsg({ text: e.message ?? 'Failed', error: true })
    } finally { setBusy(false) }
  }

  async function bet() {
    if (!side || !wallet) { navigate('/login'); return }
    if (balance != null && balance < stake) {
      setBusy(true); setMsg(null)
      try { await requestFaucet(wallet.address); await refresh(wallet.address) } catch (e: any) { setMsg({ text: e.message, error: true }); setBusy(false); return }
      setBusy(false)
    }
    await run(() => placeBet(m.address, side, stake, wallet), `Bought ${side.toUpperCase()} · ${usd(stake)} for ${usd(payoutFor(stake, priceBps))}`)
  }

  return (
    <div
      ref={ref}
      className="post-card"
      style={{
        backgroundColor: '#09090B', padding: 14, fontFamily: GEIST,
        boxShadow: focused ? 'inset 0 0 0 1px rgba(255,255,255,0.35)' : undefined, transition: 'box-shadow 0.4s',
      }}
    >
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <div style={{
          width: 36, height: 36, borderRadius: '50%', flexShrink: 0, background: '#1A1A22', border: '1px solid #2A2A36',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon size={16} color="rgba(255,255,255,0.75)" />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Meta */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: '#fff' }}>{shortAddr(m.creator)}</span>
            <span style={{ padding: '2px 7px', borderRadius: 20, backgroundColor: '#1E1E28', fontSize: 11.5, fontWeight: 600, color: '#B0B0C0' }}>Mad Lib</span>
            <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.45)' }}>{ago(m.createdAt)}</span>
            <span style={{ marginLeft: 'auto', fontSize: 11.5, color: 'rgba(255,255,255,0.5)' }}>
              {m.status === 'resolved' ? 'Settled' : open ? `Closes in ${countdown(m.cutoffTs)}` : 'Awaiting data'}
            </span>
          </div>

          {/* Sentence with filled blanks highlighted */}
          <div style={{ marginTop: 8, fontSize: 17, lineHeight: '25px', color: '#B9B9BF', fontWeight: 300 }}>
            {sentenceParts(m.sentence).map((p, i) =>
              'text' in p
                ? <span key={i}>{p.text}</span>
                : <span key={i} style={{ color: '#fff', fontWeight: 500, borderBottom: '1px solid rgba(255,255,255,0.35)' }}>{m.blanks[p.blank] ?? '—'}</span>,
            )}
          </div>

          {/* Resolved state */}
          {m.status === 'resolved' ? (
            <div style={{ marginTop: 12, padding: '12px 14px', borderRadius: 14, background: '#0E0E11', border: '1px solid #222228' }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: m.outcome === 'yes' ? GREEN : m.outcome === 'no' ? RED : '#fff' }}>
                {m.outcome === 'void' ? 'Voided: stakes refunded' : `Settled ${m.outcome.toUpperCase()}`}
              </div>
              {position && (
                position.claimed ? (
                  <div style={{ fontSize: 13, color: '#8E8E93', marginTop: 4 }}>Claimed {usd(winning)}</div>
                ) : winning > 0 ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => wallet && run(() => claimWinnings(m.address, wallet), `Claimed ${usd(winning)}`)}
                    style={{ marginTop: 10, width: '100%', height: 44, borderRadius: 999, border: 'none', background: '#fff', color: '#000', fontSize: 15, fontWeight: 600, cursor: 'pointer', fontFamily: GEIST }}
                  >
                    {busy ? 'Confirm in wallet…' : `Claim ${usd(winning)}`}
                  </button>
                ) : (
                  <div style={{ fontSize: 13, color: '#8E8E93', marginTop: 4 }}>Your {usd(position.cost)} didn't hit this time.</div>
                )
              )}
            </div>
          ) : (
            <>
              {/* Odds + Yes / No */}
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 10 }}>
                <span style={{ fontSize: 22, fontWeight: 400, color: '#fff' }}>{Math.round(m.fairYesBps / 100)}%</span>
                <span style={{ fontSize: 12.5, color: '#8E8E93', fontWeight: 300 }}>chance · {usd(m.volume)} traded</span>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                {(['yes', 'no'] as const).map((s) => {
                  const soldOut = s === 'yes' ? yesSoldOut : noSoldOut
                  const col = s === 'yes' ? GREEN : RED
                  const on = side === s
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={!open || soldOut || busy}
                      onClick={() => setSide(on ? null : s)}
                      style={{
                        flex: 1, height: 44, borderRadius: 999, fontFamily: GEIST, fontSize: 15, fontWeight: 600,
                        cursor: open && !soldOut ? 'pointer' : 'not-allowed', opacity: open && !soldOut ? 1 : 0.45,
                        color: col, background: on ? (s === 'yes' ? 'rgba(0,200,5,0.14)' : 'rgba(235,46,43,0.14)') : (s === 'yes' ? 'rgba(0,200,5,0.06)' : 'rgba(235,46,43,0.06)'),
                        border: `1px solid ${on ? col : s === 'yes' ? 'rgba(0,200,5,0.35)' : 'rgba(235,46,43,0.35)'}`,
                      }}
                    >
                      {soldOut ? `${s === 'yes' ? 'Yes' : 'No'} sold out` : `${s === 'yes' ? 'Yes' : 'No'} ${cents(s === 'yes' ? m.yesPriceBps : m.noPriceBps)}`}
                    </button>
                  )
                })}
              </div>

              {side && (
                <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                  {STAKES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setStake(s)}
                      disabled={s > maxForSide}
                      style={{
                        height: 32, padding: '0 11px', borderRadius: 999, fontFamily: GEIST, fontSize: 13.5, cursor: 'pointer',
                        color: stake === s ? '#000' : '#fff', background: stake === s ? '#fff' : 'transparent',
                        border: `1px solid ${stake === s ? '#fff' : '#2A2A30'}`, opacity: s > maxForSide ? 0.35 : 1,
                      }}
                    >
                      ${s}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={bet}
                    disabled={busy || stake > maxForSide}
                    style={{
                      marginLeft: 'auto', height: 36, padding: '0 14px', borderRadius: 999, border: 'none', cursor: 'pointer',
                      background: '#fff', color: '#000', fontSize: 13.5, fontWeight: 600, fontFamily: GEIST,
                    }}
                  >
                    {busy ? 'Confirm…' : `Pay ${usd(stake)}, get ${usd(payoutFor(stake, priceBps))}`}
                  </button>
                </div>
              )}

              {position && (position.yes > 0 || position.no > 0) && (
                <div style={{ marginTop: 8, fontSize: 12.5, color: '#C9C9CF' }}>
                  You hold {position.yes > 0 ? `${position.yes.toFixed(2)} YES` : ''}{position.yes > 0 && position.no > 0 ? ' · ' : ''}{position.no > 0 ? `${position.no.toFixed(2)} NO` : ''}
                  <span style={{ color: '#8E8E93' }}> · cost {usd(position.cost)}</span>
                </div>
              )}
            </>
          )}

          {msg && (
            <div style={{ marginTop: 8, fontSize: 12.5, color: msg.error ? RED : GREEN, display: 'flex', alignItems: 'center', gap: 6 }}>
              {msg.text}
              {msg.sig && (
                <a href={`https://solscan.io/tx/${msg.sig}?cluster=devnet`} target="_blank" rel="noreferrer" style={{ color: '#fff', display: 'inline-flex', alignItems: 'center', gap: 3, textDecoration: 'none' }}>
                  tx <ExternalLink size={11} />
                </a>
              )}
            </div>
          )}

          <div style={{ marginTop: 10, fontSize: 11.5, color: 'rgba(255,255,255,0.4)', fontWeight: 300 }}>
            {m.sourceLabel} · house-backed on Solana devnet ·{' '}
            <a href={`https://solscan.io/account/${m.address}?cluster=devnet`} target="_blank" rel="noreferrer" style={{ color: 'rgba(255,255,255,0.55)', textDecoration: 'none' }}>
              market
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
