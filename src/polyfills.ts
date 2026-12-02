// Solana libs (web3.js, Privy's Solana connectors) expect Node's Buffer in the browser.
import { Buffer } from 'buffer'

if (!(globalThis as { Buffer?: unknown }).Buffer) {
  (globalThis as { Buffer?: unknown }).Buffer = Buffer
}
