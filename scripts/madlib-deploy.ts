// Mad Lib markets — deploy the program to devnet without Playground or the Solana CLI.
//
//   npx tsx scripts/madlib-deploy.ts path/to/madlib.so
//
// Uses the upgradeable BPF loader directly: create buffer → write chunks (paced for public RPC
// rate limits, with resend) → create program + DeployWithMaxDataLen. The house key pays and is the
// upgrade authority; the program keypair lives in .secrets/madlib-program.json.

import fs from 'node:fs'
import path from 'node:path'
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from '@solana/web3.js'

const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111')
const RPC = process.env.MADLIB_RPC_URL || 'https://api.devnet.solana.com'
const CHUNK = 950
const BUFFER_META = 37
const PROGRAMDATA_META = 45
const PROGRAM_SIZE = 36

const readKp = (f: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(f, 'utf8'))))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function u32(n: number) { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
function u64(n: number | bigint) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }

async function main() {
  const soPath = process.argv[2]
  if (!soPath) throw new Error('usage: madlib-deploy.ts <program.so>')
  const so = fs.readFileSync(soPath)
  const house = readKp(path.join('.secrets', 'madlib-house.json'))
  const program = readKp(path.join('.secrets', 'madlib-program.json'))
  const bufferFile = path.join('.secrets', 'madlib-buffer.json')
  const buffer = fs.existsSync(bufferFile) ? readKp(bufferFile) : Keypair.generate()
  fs.writeFileSync(bufferFile, JSON.stringify(Array.from(buffer.secretKey)))

  const conn = new Connection(RPC, 'confirmed')
  // SIMD-0433: ProgramData is sized to the ELF length.
  const maxLen = so.length
  const [programData] = PublicKey.findProgramAddressSync([program.publicKey.toBytes()], LOADER)

  const existing = await conn.getAccountInfo(program.publicKey)
  if (existing?.executable) { console.log('Program already deployed:', program.publicKey.toBase58()); return }

  const bufRent = await conn.getMinimumBalanceForRentExemption(BUFFER_META + so.length)
  const pdRent = await conn.getMinimumBalanceForRentExemption(PROGRAMDATA_META + maxLen)
  const progRent = await conn.getMinimumBalanceForRentExemption(PROGRAM_SIZE)
  const bal = await conn.getBalance(house.publicKey)
  console.log(`Program ${program.publicKey.toBase58()} · ${so.length} bytes`)
  // The buffer's lamports are drained back to the payer inside the deploy instruction, so the peak is
  // max(buffer, programdata) rent, not their sum.
  const peak = Math.max(bufRent, pdRent) + progRent + 0.05 * LAMPORTS_PER_SOL
  const bufferPaid = (await conn.getAccountInfo(buffer.publicKey))?.lamports ?? 0
  console.log(`Needs ~${(peak / LAMPORTS_PER_SOL).toFixed(3)} SOL peak · house has ${(bal / LAMPORTS_PER_SOL).toFixed(3)} (+${(bufferPaid / LAMPORTS_PER_SOL).toFixed(3)} in buffer)`)
  if (bal + bufferPaid < peak) throw new Error('House needs more devnet SOL')

  // 1. Buffer (close and recreate if it was sized for a different .so)
  let bufInfo = await conn.getAccountInfo(buffer.publicKey)
  if (bufInfo && bufInfo.data.length !== BUFFER_META + so.length) {
    const close = new Transaction().add(new TransactionInstruction({
      programId: LOADER,
      keys: [
        { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
        { pubkey: house.publicKey, isSigner: false, isWritable: true },
        { pubkey: house.publicKey, isSigner: true, isWritable: false },
      ],
      data: u32(5),
    }))
    console.log('Closed old buffer:', await sendAndConfirmTransaction(conn, close, [house]))
    bufInfo = null
  }
  if (!bufInfo) {
    const tx = new Transaction().add(
      SystemProgram.createAccount({ fromPubkey: house.publicKey, newAccountPubkey: buffer.publicKey, lamports: bufRent, space: BUFFER_META + so.length, programId: LOADER }),
      new TransactionInstruction({ programId: LOADER, keys: [{ pubkey: buffer.publicKey, isSigner: false, isWritable: true }, { pubkey: house.publicKey, isSigner: false, isWritable: false }], data: u32(0) }),
    )
    console.log('Buffer created:', await sendAndConfirmTransaction(conn, tx, [house, buffer]))
  } else {
    console.log('Reusing buffer', buffer.publicKey.toBase58())
  }

  // 2. Write chunks (skip chunks already written when resuming)
  const current = (await conn.getAccountInfo(buffer.publicKey))!.data.subarray(BUFFER_META)
  const pending = new Set<number>()
  for (let off = 0; off < so.length; off += CHUNK) {
    const want = so.subarray(off, off + CHUNK)
    if (!Buffer.from(current.subarray(off, off + want.length)).equals(want)) pending.add(off)
  }
  console.log(`Writing ${pending.size} of ${Math.ceil(so.length / CHUNK)} chunks…`)

  const writeTx = (off: number, blockhash: string) => {
    const bytes = so.subarray(off, off + CHUNK)
    const data = Buffer.concat([u32(1), u32(off), u64(bytes.length), bytes])
    const tx = new Transaction({ feePayer: house.publicKey, recentBlockhash: blockhash }).add(
      new TransactionInstruction({ programId: LOADER, keys: [{ pubkey: buffer.publicKey, isSigner: false, isWritable: true }, { pubkey: house.publicKey, isSigner: true, isWritable: false }], data }),
    )
    tx.sign(house)
    return tx
  }

  let round = 0
  while (pending.size > 0) {
    round++
    const { blockhash } = await conn.getLatestBlockhash('confirmed')
    const sent = new Map<string, number>()
    for (const off of pending) {
      try {
        const sig = await conn.sendRawTransaction(writeTx(off, blockhash).serialize(), { skipPreflight: true, maxRetries: 0 })
        sent.set(sig, off)
      } catch (e: any) {
        if (/429|rate/i.test(String(e?.message))) await sleep(2500)
      }
      await sleep(300)
    }
    // Wait for confirmations
    await sleep(6000)
    const sigs = [...sent.keys()]
    for (let i = 0; i < sigs.length; i += 200) {
      const st = await conn.getSignatureStatuses(sigs.slice(i, i + 200))
      st.value.forEach((s, j) => {
        if (s && !s.err && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) pending.delete(sent.get(sigs[i + j])!)
      })
    }
    console.log(`  round ${round}: ${pending.size} chunks left`)
    if (round > 25) throw new Error('Too many rounds; rerun to resume')
  }

  // 3. Verify buffer contents
  const written = (await conn.getAccountInfo(buffer.publicKey))!.data.subarray(BUFFER_META)
  if (!Buffer.from(written.subarray(0, so.length)).equals(so)) throw new Error('Buffer verification failed; rerun to resume')
  console.log('Buffer verified')

  // 4. Deploy
  const deployTx = new Transaction().add(
    SystemProgram.createAccount({ fromPubkey: house.publicKey, newAccountPubkey: program.publicKey, lamports: progRent, space: PROGRAM_SIZE, programId: LOADER }),
    new TransactionInstruction({
      programId: LOADER,
      keys: [
        { pubkey: house.publicKey, isSigner: true, isWritable: true },
        { pubkey: programData, isSigner: false, isWritable: true },
        { pubkey: program.publicKey, isSigner: false, isWritable: true },
        { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
        { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: house.publicKey, isSigner: true, isWritable: false },
      ],
      data: Buffer.concat([u32(2), u64(maxLen)]),
    }),
  )
  try {
    const sig = await sendAndConfirmTransaction(conn, deployTx, [house, program])
    console.log('DEPLOYED', program.publicKey.toBase58(), sig)
    fs.unlinkSync(bufferFile)
  } catch (e: any) {
    console.error('Deploy failed:', e?.message)
    if (e?.logs) console.error(e.logs.join('\n'))
    else if (typeof e?.getLogs === 'function') console.error((await e.getLogs(conn)).join('\n'))
    process.exit(1)
  }
}

main().catch((e) => { console.error(e?.message ?? e); process.exit(1) })
