// Mad Lib markets — deployment constants (devnet). Written by `scripts/madlib-setup.ts` after
// `scripts/madlib-deploy.ts` deploys the CI-built SBPF v3 program.

export const MADLIB_CLUSTER = 'devnet' as const
export const MADLIB_PROGRAM_ID = 'J4VuaqE5PFKa8dHx6CCsnjd3FS3fywWUDVD1sUTD4HDv'
export const MADLIB_MINT = 'HnS4zRnwEfqWqCX1892SZZvfBc3NbJ6Ma7brYe7ruxFK'

/** Default devnet RPC for the serverless API (override with MADLIB_RPC_URL). */
export const MADLIB_DEFAULT_RPC = 'https://api.devnet.solana.com'
