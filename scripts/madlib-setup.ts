// Mad Lib markets — one-time devnet setup (built during the hackathon).
//
//   npx tsx scripts/madlib-setup.ts [PROGRAM_ID]
//
// 1. Creates (or loads) the house keypair in .secrets/madlib-house.json and checks it has devnet SOL.
// 2. Creates the test-USDC mint (house = mint authority) and funds the house with test USDC.
// 3. Writes PROGRAM_ID + mint into src/madlib/core/constants.ts.
// 4. Initializes the on-chain config (risk caps, margin, authorities).
// 5. Prints the env vars to add in Vercel.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, Transaction, sendAndConfirmTransaction } from '@solana/web3.js'
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from '@solana/spl-token'

const ROOT = process.cwd()
const SECRETS = path.join(ROOT, '.secrets')
const HOUSE_FILE = path.join(SECRETS, 'madlib-house.json')
const STATE_FILE = path.join(SECRETS, 'madlib-state.json')
const CONSTANTS = path.join(ROOT, 'src/madlib/core/constants.ts')
const RPC = process.env.MADLIB_RPC_URL || 'https://api.devnet.solana.com'

const usdc = (n: number) => BigInt(Math.round(n * 1e6))

async function main() {
  fs.mkdirSync(SECRETS, { recursive: true })
  const state: Record<string, string> = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {}

  let house: Keypair
  if (fs.existsSync(HOUSE_FILE)) {
    house = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(HOUSE_FILE, 'utf8'))))
  } else {
    house = Keypair.generate()
    fs.writeFileSync(HOUSE_FILE, JSON.stringify(Array.from(house.secretKey)))
  }
  console.log('House:', house.publicKey.toBase58())

  const conn = new Connection(RPC, 'confirmed')
  let lamports = await conn.getBalance(house.publicKey)
  if (lamports < 0.5 * LAMPORTS_PER_SOL) {
    try {
      const sig = await conn.requestAirdrop(house.publicKey, 1 * LAMPORTS_PER_SOL)
      await conn.confirmTransaction(sig, 'confirmed')
      lamports = await conn.getBalance(house.publicKey)
    } catch (e: any) {
      console.log(`Airdrop failed (${e?.message?.slice(0, 80)}).`)
    }
  }
  console.log('House SOL:', lamports / LAMPORTS_PER_SOL)
  if (lamports < 0.2 * LAMPORTS_PER_SOL) {
    console.log(`\nFund the house with devnet SOL, then rerun:\n  https://faucet.solana.com  →  ${house.publicKey.toBase58()}`)
    process.exit(2)
  }

  const programId = process.argv[2] || state.programId
  if (!programId) {
    console.log('\nHouse is funded. Rerun with the deployed PROGRAM_ID to finish setup.')
    return
  }
  new PublicKey(programId) // validate
  state.programId = programId

  if (!state.mint) {
    const mint = await createMint(conn, house, house.publicKey, null, 6)
    state.mint = mint.toBase58()
    console.log('Created test-USDC mint:', state.mint)
  }
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))
  const mint = new PublicKey(state.mint)

  const houseAta = await getOrCreateAssociatedTokenAccount(conn, house, mint, house.publicKey)
  if (Number(houseAta.amount) < 100_000 * 1e6) {
    await mintTo(conn, house, mint, houseAta.address, house, usdc(1_000_000))
    console.log('Minted 1,000,000 test USDC to the house')
  }

  // Write constants before importing the program client (it reads them at call time).
  const src = fs.readFileSync(CONSTANTS, 'utf8')
    .replace(/export const MADLIB_PROGRAM_ID = '[^']*'/, `export const MADLIB_PROGRAM_ID = '${programId}'`)
    .replace(/export const MADLIB_MINT = '[^']*'/, `export const MADLIB_MINT = '${state.mint}'`)
  fs.writeFileSync(CONSTANTS, src)

  const program = await import('../src/madlib/core/program')
  const cfgInfo = await conn.getAccountInfo(program.configPda())
  const args = {
    resolver: house.publicKey,
    keeper: house.publicKey,
    marginBps: 600, // 6% total house margin (3% each side)
    skewBps: 1500, // net exposure equal to the market cap moves price 15¢
    marketCap: usdc(250), // house collateral per market = max house loss per market
    walletPayoutCap: usdc(100), // max payout per wallet per side per market
    regionDayCap: usdc(1000), // max house loss per ~1° region per day
    allowEarlyResolve: true, // devnet demo: lets the test settle flag resolve before the event
  }
  const ix = cfgInfo ? program.updateConfigIx(house.publicKey, args) : program.initConfigIx(house.publicKey, args)
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(ix), [house])
  console.log(cfgInfo ? 'Updated config:' : 'Initialized config:', sig)

  if (!state.testKey) state.testKey = crypto.randomBytes(12).toString('hex')
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))

  console.log('\n── Add these in Vercel → Project → Settings → Environment Variables ──')
  console.log(`MADLIB_HOUSE_SECRET=${JSON.stringify(Array.from(house.secretKey))}`)
  console.log(`MADLIB_TEST_KEY=${state.testKey}`)
  console.log(`\nProgram: ${programId}\nMint:    ${state.mint}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
