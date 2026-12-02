/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
  readonly VITE_PRIVY_APP_ID: string
  readonly VITE_PRIVY_CLIENT_ID: string
  readonly VITE_PASSKEY_DOMAIN: string
  readonly VITE_POLY_PROXY_URL: string
  readonly VITE_HL_BUILDER_ADDRESS: string
  readonly VITE_POLYGON_RPC_URL: string
  readonly VITE_JUP_API_KEY?: string
  readonly VITE_SOLANA_RPC_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
