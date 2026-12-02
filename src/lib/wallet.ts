import { HDNodeWallet } from 'ethers'

const PATH = "m/44'/60'/0'/0/0"

const KEY_MNEMONIC = 'yuso_mnemonic_v1'
const KEY_ADDRESS  = 'yuso_address_v1'
const KEY_USERNAME = 'yuso_username_v1'

export interface WalletInfo {
  address:  string
  mnemonic: string
}

export function generateWallet(): WalletInfo {
  const w = HDNodeWallet.createRandom(undefined, PATH)
  return { address: w.address, mnemonic: w.mnemonic!.phrase }
}

export function walletFromMnemonic(phrase: string): { address: string } | null {
  try {
    const w = HDNodeWallet.fromPhrase(phrase.trim(), undefined, PATH)
    return { address: w.address }
  } catch {
    return null
  }
}

export async function saveMnemonic(mnemonic: string): Promise<void> {
  localStorage.setItem(KEY_MNEMONIC, mnemonic)
}

export async function saveSession(address: string, username: string): Promise<void> {
  localStorage.setItem(KEY_ADDRESS, address)
  localStorage.setItem(KEY_USERNAME, username)
}

export async function getSessionAddress(): Promise<string | null> {
  return localStorage.getItem(KEY_ADDRESS)
}

export async function getSessionUsername(): Promise<string | null> {
  return localStorage.getItem(KEY_USERNAME)
}

export async function signMessage(message: string): Promise<string> {
  const mnemonic = localStorage.getItem(KEY_MNEMONIC)
  if (!mnemonic) throw new Error('No wallet on this device')
  const w = HDNodeWallet.fromPhrase(mnemonic, undefined, PATH)
  return w.signMessage(message)
}

export async function clearSession(): Promise<void> {
  localStorage.removeItem(KEY_MNEMONIC)
  localStorage.removeItem(KEY_ADDRESS)
  localStorage.removeItem(KEY_USERNAME)
}
