// Mad Lib markets — deployment constants (devnet). Filled in after the program is deployed
// from Solana Playground and `scripts/madlib-setup.mjs` creates the test-USDC mint + config.

export const MADLIB_CLUSTER = 'devnet' as const
export const MADLIB_PROGRAM_ID = '11111111111111111111111111111111'
export const MADLIB_MINT = '11111111111111111111111111111111'

/** Default devnet RPC for the serverless API (override with MADLIB_RPC_URL). */
export const MADLIB_DEFAULT_RPC = 'https://api.devnet.solana.com'
