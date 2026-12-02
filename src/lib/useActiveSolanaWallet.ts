import { useSolanaWallets } from '@privy-io/react-auth/solana'

/** The wallet we read positions from and trade with. Prefers an external wallet (Phantom, etc.) over the Privy embedded one. */
export function useActiveSolanaWallet() {
  const { wallets } = useSolanaWallets()
  return wallets.find((w) => w.walletClientType !== 'privy') ?? wallets[0] ?? null
}
