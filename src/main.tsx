import './polyfills'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PrivyProvider } from '@privy-io/react-auth'
import { toSolanaWalletConnectors } from '@privy-io/react-auth/solana'
import './index.css'
import App from './App'

const solanaConnectors = toSolanaWalletConnectors({ shouldAutoConnect: true })
const PRIVY_APP_ID = import.meta.env.VITE_PRIVY_APP_ID ?? 'clplaceholder'
const PRIVY_WEB_CLIENT_ID =
  (import.meta.env.VITE_PRIVY_WEB_CLIENT_ID ?? '').trim() ||
  'client-WY6foJycdmqQGD7wZwvNdKNU7WMShoneYbVYYQGGnSg3q'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PrivyProvider
      appId={PRIVY_APP_ID}
      clientId={PRIVY_WEB_CLIENT_ID}
      config={{
        loginMethods: ['wallet', 'email', 'google', 'apple', 'passkey'],
        appearance: {
          theme: 'dark',
          accentColor: '#FFFFFF',
          walletChainType: 'solana-only',
        },
        embeddedWallets: {
          // No approval popup: in-app (email/Google/Apple/passkey) wallets sign trades instantly.
          showWalletUIs: false,
          solana: { createOnLogin: 'users-without-wallets' },
        },
        externalWallets: {
          solana: { connectors: solanaConnectors },
        },
      }}
    >
      <App />
    </PrivyProvider>
  </StrictMode>,
)
