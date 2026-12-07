// Mad Lib markets — display helpers (built during the hackathon).

export const cents = (bps: number) => `${Math.round(bps / 100)}¢`

export const usd = (v: number) =>
  `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** "Pay $5, get $13.88" for a stake at a given price. */
export const payoutFor = (stake: number, priceBps: number) => (priceBps > 0 ? (stake * 10_000) / priceBps : 0)

export function countdown(toSec: number, nowSec = Date.now() / 1000): string {
  let s = Math.max(0, Math.floor(toSec - nowSec))
  const d = Math.floor(s / 86_400); s -= d * 86_400
  const h = Math.floor(s / 3600); s -= h * 3600
  const m = Math.floor(s / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

export const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`
