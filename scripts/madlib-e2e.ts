// Mad Lib markets — end-to-end devnet test (built during the hackathon).
//
//   npx tsx scripts/madlib-e2e.ts
//
// Drives the real API handler (api/madlib.ts) with two fresh wallets:
// faucet → quote → create + first bet (Alice YES) → dedupe check → Bob bets NO →
// test-settle YES → Alice claims. Users never hold SOL: the house pays every fee.

import fs from 'node:fs'
import path from 'node:path'
import { Keypair, VersionedTransaction } from '@solana/web3.js'

const ROOT = process.cwd()
const house = JSON.parse(fs.readFileSync(path.join(ROOT, '.secrets/madlib-house.json'), 'utf8'))
const state = JSON.parse(fs.readFileSync(path.join(ROOT, '.secrets/madlib-state.json'), 'utf8'))
process.env.MADLIB_HOUSE_SECRET = JSON.stringify(house)
process.env.MADLIB_TEST_KEY = state.testKey

type Json = Record<string, any>
let handler: (req: any, res: any) => Promise<void>

function api(action: string, body?: Json, query: Json = {}): Promise<Json> {
  return new Promise((resolve, reject) => {
    const req = { method: body ? 'POST' : 'GET', query: { action, ...query }, body }
    const res = {
      code: 200,
      setHeader() {},
      status(c: number) { this.code = c; return this },
      json(o: Json) { this.code >= 400 ? reject(new Error(`${action} → ${this.code}: ${o.error}`)) : resolve(o) },
      end() { resolve({}) },
    }
    handler(req, res).catch(reject)
  })
}

async function signSend(txB64: string, kp: Keypair) {
  const tx = VersionedTransaction.deserialize(Buffer.from(txB64, 'base64'))
  tx.sign([kp])
  return (await api('send', { tx: Buffer.from(tx.serialize()).toString('base64') })).signature as string
}

const step = (s: string) => console.log(`\n▶ ${s}`)
const ok = (s: string) => console.log(`  ✓ ${s}`)

async function main() {
  handler = (await import('../api/madlib')).default
  const alice = Keypair.generate()
  const bob = Keypair.generate()

  step('Faucet test USDC to Alice and Bob')
  await api('faucet', { owner: alice.publicKey.toBase58() })
  await api('faucet', { owner: bob.publicKey.toBase58() })
  ok('25 USDC each')

  // Randomize the blanks so reruns don't collide with an existing (deduped) market.
  const days = 6 + Math.floor(Math.random() * 30)
  const date = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
  const amount = Number((0.1 + Math.floor(Math.random() * 20) / 10).toFixed(1))
  const values = { amount, date, place: { name: 'Austin, Texas', lat: 30.2672, lon: -97.7431, timezone: 'America/Chicago' } }

  step(`Quote: "It rains more than ${amount} inches in Austin on ${date}"`)
  const q = await api('quote', { templateId: 1, values })
  ok(`fair ${q.fairYesBps / 100}% (${q.basis}) · YES ${q.yesPriceBps / 100}¢ / NO ${q.noPriceBps / 100}¢ · cutoff ${new Date(q.cutoffTs * 1000).toISOString()}`)

  step('Alice posts the market with a $5 YES first bet')
  const c = await api('create', { templateId: 1, values, creator: alice.publicKey.toBase58(), side: 'yes', usdc: 5 })
  const sig1 = await signSend(c.tx, alice)
  ok(`market ${c.address}\n    tx ${sig1}`)

  step('Dedupe: same blanks again → existing market')
  const q2 = await api('quote', { templateId: 1, values })
  if (!q2.exists) throw new Error('dedupe failed')
  ok(`exists · YES now ${q2.market.yesPriceBps / 100}¢ (was ${q.yesPriceBps / 100}¢: price moved with YES buying)`)

  step('Bob fades: $10 NO')
  const b = await api('buy', { market: c.address, owner: bob.publicKey.toBase58(), side: 'no', usdc: 10 })
  ok(`tx ${await signSend(b.tx, bob)}`)

  const before = await api('markets', undefined, { owner: alice.publicKey.toBase58() })
  const mv = before.markets.find((m: Json) => m.address === c.address)
  const pos = before.positions.find((p: Json) => p.market === c.address)
  ok(`volume $${mv.volume} · Alice holds ${pos.yes} YES · Alice balance ${before.balance}`)

  step('Test settle YES (early-resolve flag)')
  const r = await api('resolve', { market: c.address, force: 'yes', key: state.testKey })
  ok(`resolved ${r.outcome} · tx ${r.signature}`)

  step('Alice claims')
  const cl = await api('claim', { market: c.address, owner: alice.publicKey.toBase58() })
  ok(`tx ${await signSend(cl.tx, alice)}`)

  const after = await api('markets', undefined, { owner: alice.publicKey.toBase58() })
  const pos2 = after.positions.find((p: Json) => p.market === c.address)
  ok(`Alice balance ${before.balance} → ${after.balance} · claimed=${pos2.claimed}`)

  step('Earthquake template quote')
  const eq = await api('quote', {
    templateId: 2,
    values: { mag: 4.5, miles: 100, date: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10), place: { name: 'San Francisco, California', lat: 37.7749, lon: -122.4194, timezone: 'America/Los_Angeles' } },
  })
  ok(`fair ${eq.fairYesBps / 100}% (${eq.basis})`)

  console.log('\nAll good.')
}

main().catch((e) => { console.error('\n✗', e.message ?? e); process.exit(1) })
