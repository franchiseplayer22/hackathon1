// Mad Lib markets — composer (built during the hackathon).
// Pick a template, tap the blanks, watch live odds, post (and place the first bet) in one flow.
// Renders any template from the registry; no per-template UI.

import { useEffect, useMemo, useRef, useState } from 'react'
import { usePrivy } from '@privy-io/react-auth'
import { useNavigate } from 'react-router-dom'
import { Minus, Plus, MapPin, Loader2 } from 'lucide-react'
import { C } from '@/constants/tokens'
import { useActiveSolanaWallet } from '@/lib/useActiveSolanaWallet'
import { TEMPLATES, sentenceParts, fmtDateLabel, type BlankDef, type BlankValues, type PlaceValue, type Template } from './core/templates'
import { createMarket, fetchQuote, requestFaucet, type MadlibQuote } from './api'
import { useMadlibStore } from './useMadlibStore'
import { cents, countdown, payoutFor, usd } from './format'

const GEIST = "'Geist', system-ui, sans-serif"
const STAKES = [1, 5, 10, 25]
const GREEN = '#00C805'
const RED = '#EB2E2B'

function defaults(t: Template): BlankValues {
  const v: BlankValues = {}
  for (const b of t.blanks) if (b.type === 'number' && b.default != null) v[b.key] = b.default
  return v
}

function display(b: BlankDef, v: BlankValues[string]): string | null {
  if (v == null || v === '') return null
  if (b.type === 'place') return (v as PlaceValue).name
  if (b.type === 'date') return fmtDateLabel(String(v))
  const n = Number(v)
  return b.decimals ? n.toFixed(b.decimals) : String(n)
}

const isoDaysAhead = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10)

export default function MadLibComposer({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { authenticated } = usePrivy()
  const wallet = useActiveSolanaWallet()
  const balance = useMadlibStore((s) => s.balance)
  const refresh = useMadlibStore((s) => s.refresh)
  const setFocus = useMadlibStore((s) => s.setFocus)

  const [template, setTemplate] = useState<Template>(TEMPLATES[0])
  const [values, setValues] = useState<BlankValues>(() => defaults(TEMPLATES[0]))
  const [active, setActive] = useState<string | null>(TEMPLATES[0].blanks.find((b) => b.type !== 'number')?.key ?? null)
  const [quote, setQuote] = useState<MadlibQuote | null>(null)
  const [quoteErr, setQuoteErr] = useState<string | null>(null)
  const [quoting, setQuoting] = useState(false)
  const [side, setSide] = useState<'yes' | 'no'>('yes')
  const [stake, setStake] = useState(5)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => { if (wallet?.address) refresh(wallet.address) }, [wallet?.address])

  const filled = template.blanks.every((b) => values[b.key] != null && values[b.key] !== '')

  // Live odds (debounced).
  useEffect(() => {
    setQuote(null)
    setQuoteErr(null)
    if (!filled) return
    setQuoting(true)
    const id = setTimeout(() => {
      fetchQuote(template.id, values)
        .then((q) => setQuote(q))
        .catch((e) => setQuoteErr(e.message))
        .finally(() => setQuoting(false))
    }, 450)
    return () => { clearTimeout(id); setQuoting(false) }
  }, [template.id, JSON.stringify(values), filled])

  function pickTemplate(t: Template) {
    setTemplate(t)
    setValues(defaults(t))
    setActive(t.blanks.find((b) => b.type !== 'number')?.key ?? t.blanks[0]?.key ?? null)
    setErr(null)
  }

  function setValue(key: string, v: BlankValues[string]) {
    setValues((prev) => ({ ...prev, [key]: v }))
  }

  function advance(fromKey: string) {
    const idx = template.blanks.findIndex((b) => b.key === fromKey)
    const next = template.blanks.slice(idx + 1).find((b) => values[b.key] == null || values[b.key] === '')
    setActive(next?.key ?? null)
  }

  const priceBps = quote && !quote.exists ? (side === 'yes' ? quote.yesPriceBps! : quote.noPriceBps!) : 0
  const payout = payoutFor(stake, priceBps)
  const needsFunds = authenticated && !!wallet && balance != null && balance < stake

  async function faucet() {
    if (!wallet) return
    setBusy('faucet'); setErr(null)
    try {
      await requestFaucet(wallet.address)
      await refresh(wallet.address)
    } catch (e: any) { setErr(e.message) } finally { setBusy(null) }
  }

  async function post(withBet: boolean) {
    if (!authenticated || !wallet) { onClose(); navigate('/login'); return }
    setBusy(withBet ? 'bet' : 'post'); setErr(null)
    try {
      const r = await createMarket(template.id, values, wallet, withBet ? { side, usdc: stake } : undefined)
      await refresh(wallet.address)
      setFocus(r.address)
      onClose()
      navigate('/feed')
    } catch (e: any) { setErr(e.message) } finally { setBusy(null) }
  }

  function openExisting() {
    if (!quote?.market) return
    setFocus(quote.market.address)
    onClose()
    navigate('/feed')
  }

  return (
    <div style={{ fontFamily: GEIST }}>
      {/* Template chips */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {TEMPLATES.map((t) => {
          const on = t.id === template.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => pickTemplate(t)}
              style={{
                background: on ? 'rgba(255,255,255,0.14)' : 'transparent',
                border: `1px solid ${on ? 'rgba(255,255,255,0.35)' : C.divider}`,
                borderRadius: 20, padding: '6px 12px', fontSize: 13, color: on ? '#fff' : C.secondary,
                cursor: 'pointer', fontFamily: GEIST,
              }}
            >
              {t.chip}
            </button>
          )
        })}
      </div>

      {/* The sentence */}
      <div style={{ fontSize: 22, lineHeight: '36px', fontWeight: 300, color: '#D6D6DA', letterSpacing: -0.2 }}>
        {sentenceParts(template.sentence).map((part, i) => {
          if ('text' in part) return <span key={i}>{part.text}</span>
          const def = template.blanks.find((b) => b.key === part.blank)!
          const shown = display(def, values[def.key])
          const on = active === def.key
          return (
            <button
              key={i}
              type="button"
              onClick={() => setActive(on ? null : def.key)}
              style={{
                display: 'inline', font: 'inherit', fontWeight: 500, cursor: 'pointer',
                padding: '1px 8px', margin: '0 1px', borderRadius: 8,
                color: shown ? '#fff' : '#77777D',
                background: on ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.07)',
                border: `1px ${shown ? 'solid' : 'dashed'} ${on ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.22)'}`,
              }}
            >
              {shown ?? def.placeholder}
              {def.unit && shown && def.unit !== 'inches' ? ` ${def.unit}` : ''}
            </button>
          )
        })}
      </div>

      {/* Blank editor */}
      {active && (() => {
        const def = template.blanks.find((b) => b.key === active)!
        return (
          <div style={{ marginTop: 14 }}>
            {def.type === 'place' && (
              <PlaceInput
                onPick={(p) => { setValue(def.key, p); advance(def.key) }}
              />
            )}
            {def.type === 'date' && (
              <input
                type="date"
                autoFocus
                value={typeof values[def.key] === 'string' ? (values[def.key] as string) : ''}
                min={isoDaysAhead(def.minDaysAhead ?? 0)}
                max={isoDaysAhead(def.maxDaysAhead ?? 365)}
                onChange={(e) => { setValue(def.key, e.target.value); if (e.target.value) advance(def.key) }}
                style={{
                  width: '100%', height: 46, padding: '0 12px', borderRadius: 12, colorScheme: 'dark',
                  background: '#0E0E10', border: `1px solid ${C.divider}`, color: '#fff', fontSize: 15, fontFamily: GEIST,
                }}
              />
            )}
            {def.type === 'number' && (
              <Stepper def={def} value={Number(values[def.key] ?? def.default ?? def.min ?? 0)} onChange={(n) => setValue(def.key, n)} />
            )}
          </div>
        )
      })()}

      {/* Odds */}
      <div style={{ marginTop: 18, minHeight: 64 }}>
        {!filled ? (
          <div style={{ fontSize: 13.5, color: C.secondary, fontWeight: 300 }}>Fill in the blanks to see live odds.</div>
        ) : quoting && !quote ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: C.secondary }}>
            <Loader2 size={15} className="spin" /> Pricing from {template.sourceLabel.replace('Settles on ', '')}…
          </div>
        ) : quoteErr ? (
          <div style={{ fontSize: 13.5, color: RED }}>{quoteErr}</div>
        ) : quote?.exists && quote.market ? (
          <div style={{ padding: 14, borderRadius: 14, background: '#0E0E10', border: `1px solid ${C.divider}` }}>
            <div style={{ fontSize: 14.5, color: '#fff', fontWeight: 500 }}>This market already exists</div>
            <div style={{ fontSize: 13, color: C.secondary, marginTop: 4, fontWeight: 300 }}>
              YES {cents(quote.market.yesPriceBps)} · NO {cents(quote.market.noPriceBps)} · {usd(quote.market.volume)} traded
            </div>
            <button type="button" onClick={openExisting} style={primaryBtn(false)}>Open it</button>
          </div>
        ) : quote ? (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <span style={{ fontSize: 34, fontWeight: 300, color: '#fff', letterSpacing: -1 }}>{Math.round(quote.fairYesBps! / 100)}%</span>
              <span style={{ fontSize: 13, color: C.secondary, fontWeight: 300 }}>chance · {quote.basis}</span>
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              {(['yes', 'no'] as const).map((s) => {
                const on = side === s
                const col = s === 'yes' ? GREEN : RED
                const px = s === 'yes' ? quote.yesPriceBps! : quote.noPriceBps!
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSide(s)}
                    style={{
                      flex: 1, height: 46, borderRadius: 999, cursor: 'pointer', fontFamily: GEIST, fontSize: 15.5, fontWeight: 600,
                      color: col, background: on ? (s === 'yes' ? 'rgba(0,200,5,0.14)' : 'rgba(235,46,43,0.14)') : 'transparent',
                      border: `1px solid ${on ? col : 'rgba(255,255,255,0.14)'}`,
                    }}
                  >
                    {s === 'yes' ? 'Yes' : 'No'} {cents(px)}
                  </button>
                )
              })}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10 }}>
              {STAKES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStake(s)}
                  style={{
                    height: 32, padding: '0 12px', borderRadius: 999, cursor: 'pointer', fontFamily: GEIST, fontSize: 13.5,
                    color: stake === s ? '#000' : '#fff', background: stake === s ? '#fff' : 'transparent',
                    border: `1px solid ${stake === s ? '#fff' : C.divider}`,
                  }}
                >
                  ${s}
                </button>
              ))}
              <span style={{ marginLeft: 'auto', fontSize: 14, color: '#fff' }}>
                Pay {usd(stake)}, get <b style={{ fontWeight: 600, color: side === 'yes' ? GREEN : RED }}>{usd(payout)}</b>
              </span>
            </div>

            <div style={{ fontSize: 12, color: C.secondary, marginTop: 10, fontWeight: 300, lineHeight: '17px' }}>
              {quote.cutoffTs ? `Trading closes in ${countdown(quote.cutoffTs)}` : ''} · {quote.sourceLabel} · devnet test USDC
            </div>
          </>
        ) : null}
      </div>

      {err && <div style={{ fontSize: 13.5, color: RED, marginTop: 10 }}>{err}</div>}

      {/* Actions */}
      {quote && !quote.exists && (
        <div style={{ marginTop: 14 }}>
          {!authenticated || !wallet ? (
            <button type="button" onClick={() => { onClose(); navigate('/login') }} style={primaryBtn(false)}>Sign in to post</button>
          ) : needsFunds ? (
            <button type="button" onClick={faucet} disabled={busy === 'faucet'} style={primaryBtn(busy === 'faucet')}>
              {busy === 'faucet' ? 'Minting…' : 'Get 25 test USDC (devnet)'}
            </button>
          ) : (
            <button type="button" onClick={() => post(true)} disabled={!!busy} style={primaryBtn(!!busy)}>
              {busy === 'bet' ? 'Confirm in wallet…' : `Post & bet ${usd(stake)} on ${side.toUpperCase()}`}
            </button>
          )}
          {authenticated && wallet && (
            <button
              type="button"
              onClick={() => post(false)}
              disabled={!!busy}
              style={{ display: 'block', margin: '10px auto 0', background: 'none', border: 'none', color: C.secondary, fontSize: 13.5, cursor: 'pointer', fontFamily: GEIST }}
            >
              {busy === 'post' ? 'Posting…' : 'Post without a bet'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function primaryBtn(disabled: boolean): React.CSSProperties {
  return {
    display: 'block', width: '100%', height: 50, marginTop: 12, borderRadius: 999, border: 'none',
    background: disabled ? '#2A2A2E' : '#fff', color: disabled ? '#8A8A90' : '#000',
    fontSize: 15.5, fontWeight: 600, fontFamily: GEIST, cursor: disabled ? 'wait' : 'pointer',
  }
}

function Stepper({ def, value, onChange }: { def: BlankDef; value: number; onChange: (n: number) => void }) {
  const step = def.step ?? 1
  const fix = (n: number) => Number(n.toFixed(def.decimals ?? 0))
  const dec = () => onChange(fix(Math.max(def.min ?? -Infinity, value - step)))
  const inc = () => onChange(fix(Math.min(def.max ?? Infinity, value + step)))
  const btn: React.CSSProperties = {
    width: 46, height: 46, borderRadius: 12, background: '#0E0E10', border: `1px solid ${C.divider}`,
    display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <button type="button" aria-label="Decrease" onClick={dec} style={btn}><Minus size={18} color="#fff" /></button>
      <div style={{ flex: 1, textAlign: 'center', fontSize: 20, color: '#fff', fontWeight: 400 }}>
        {def.decimals ? value.toFixed(def.decimals) : value}{def.unit ? ` ${def.unit}` : ''}
      </div>
      <button type="button" aria-label="Increase" onClick={inc} style={btn}><Plus size={18} color="#fff" /></button>
    </div>
  )
}

interface GeoResult { id: number; name: string; latitude: number; longitude: number; timezone?: string; admin1?: string; country_code?: string; country?: string }

function PlaceInput({ onPick }: { onPick: (p: PlaceValue) => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<GeoResult[]>([])
  const reqId = useRef(0)

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) { setResults([]); return }
    const id = ++reqId.current
    const t = setTimeout(() => {
      fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(term)}&count=6&language=en&format=json`)
        .then((r) => r.json())
        .then((j) => { if (id === reqId.current) setResults(j.results ?? []) })
        .catch(() => {})
    }, 220)
    return () => clearTimeout(t)
  }, [q])

  const label = (r: GeoResult) => [r.name, r.admin1 && r.admin1 !== r.name ? r.admin1 : null, r.country_code].filter(Boolean).join(', ')

  return (
    <div>
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search a city or place"
        style={{
          width: '100%', height: 46, padding: '0 12px', borderRadius: 12, background: '#0E0E10',
          border: `1px solid ${C.divider}`, color: '#fff', fontSize: 15, fontFamily: GEIST, outline: 'none',
        }}
      />
      {results.length > 0 && (
        <div style={{ marginTop: 6, borderRadius: 12, border: `1px solid ${C.divider}`, overflow: 'hidden' }}>
          {results.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onPick({
                name: [r.name, r.admin1 && r.admin1 !== r.name ? r.admin1 : r.country].filter(Boolean).join(', '),
                lat: r.latitude, lon: r.longitude, timezone: r.timezone ?? 'UTC',
              })}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '11px 12px', textAlign: 'left',
                background: '#0B0B0D', border: 'none', borderBottom: `1px solid ${C.divider}`, color: '#fff',
                fontSize: 14.5, cursor: 'pointer', fontFamily: GEIST,
              }}
            >
              <MapPin size={15} color={C.secondary} /> {label(r)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function useTemplateList() {
  return useMemo(() => TEMPLATES, [])
}
