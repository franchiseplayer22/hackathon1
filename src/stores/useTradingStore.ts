import { create } from 'zustand'
import {
  approveAllTradingGasless,
  approveDepositWalletGasless,
  checkTradingApprovals,
  deployDepositWalletGasless,
  deploySafeGasless,
  deriveDepositWalletAddress,
  deriveSafeAddress,
  getPolygonUsdcBalance,
  isProxyConfigured,
  isSafeDeployed,
  migrateLegacySafeToDepositWallet,
  type EIP1193Provider,
} from '@/lib/polymarketSafe'
import {
  ensureClobApiCreds,
  fetchClobCollateralBalance,
  fetchClosedUserPositions,
  fetchLiveUserPositions,
  fetchUserActivity,
  getCachedClobCreds,
  syncClobCollateralAllowance,
  type LivePolymarketActivity,
  type LivePolymarketPosition,
} from '@/lib/polymarketTrading'

interface TradingState {
  eoaAddress: string | null
  safeAddress: string | null
  signatureType: 0 | 1 | 2 | 3

  safeDeployed: boolean
  approvalsReady: boolean
  hasApiCreds: boolean
  usdcBalance: number

  livePositions: LivePolymarketPosition[]
  closedPositions: LivePolymarketPosition[]
  recentActivity: LivePolymarketActivity[]

  loading: boolean
  enabling: boolean
  enablingStep: string | null
  error: string | null
  lastRefreshedAt: number

  refreshWallet: (
    eoaAddress: string,
    opts?: { funderAddress?: string | null; signatureType?: 0 | 1 | 2 | 3 },
  ) => Promise<void>
  refreshPositions: (safeAddress?: string) => Promise<void>
  enableTrading: (
    eoaAddress: string,
    provider: EIP1193Provider,
    opts?: { funderAddress?: string | null; signatureType?: 0 | 1 | 2 | 3 },
  ) => Promise<boolean>
  clear: () => void
}

export const useTradingStore = create<TradingState>((set, get) => ({
  eoaAddress: null,
  safeAddress: null,
  signatureType: 3,

  safeDeployed: false,
  approvalsReady: false,
  hasApiCreds: false,
  usdcBalance: 0,

  livePositions: [],
  closedPositions: [],
  recentActivity: [],

  loading: false,
  enabling: false,
  enablingStep: null,
  error: null,
  lastRefreshedAt: 0,

  refreshWallet: async (eoaAddress: string, opts) => {
    if (!eoaAddress) return
    const sigType = opts?.signatureType ?? 3
    const safeAddress =
      opts?.funderAddress ||
      (sigType === 3 ? deriveDepositWalletAddress(eoaAddress) : deriveSafeAddress(eoaAddress))
    set({ eoaAddress, safeAddress, signatureType: sigType, loading: true, error: null })

    try {
      const legacySafe = sigType === 3 ? deriveSafeAddress(eoaAddress) : null
      const [deployed, onChainBalance, legacyBalance, clobBalance, creds, activePos, closedPos, activity] =
        await Promise.all([
          sigType === 2 || sigType === 3 ? isSafeDeployed(safeAddress) : Promise.resolve(true),
          getPolygonUsdcBalance(safeAddress),
          legacySafe && legacySafe.toLowerCase() !== safeAddress.toLowerCase()
            ? getPolygonUsdcBalance(legacySafe)
            : Promise.resolve(0),
          fetchClobCollateralBalance(eoaAddress, sigType),
          getCachedClobCreds(eoaAddress),
          fetchLiveUserPositions(safeAddress),
          fetchClosedUserPositions(safeAddress),
          fetchUserActivity(safeAddress, 25),
        ])
      const usdcBalance = Math.max(onChainBalance, clobBalance) + legacyBalance

      const approvals = deployed
        ? await checkTradingApprovals(safeAddress)
        : {
            allApproved: false,
            missingUsdcSpenders: [],
            missingCtfOperators: [],
            missingPositionManagerOperators: [],
          }

      set({
        safeDeployed: deployed,
        approvalsReady: sigType === 2 || sigType === 3 ? approvals.allApproved : true,
        hasApiCreds: Boolean(creds),
        usdcBalance,
        livePositions: activePos,
        closedPositions: closedPos,
        recentActivity: activity,
        loading: false,
        lastRefreshedAt: Date.now(),
      })
    } catch (e: any) {
      set({
        loading: false,
        error: e?.message ?? 'Failed to refresh wallet',
      })
    }
  },

  refreshPositions: async (explicitSafe?: string) => {
    const safe = explicitSafe ?? get().safeAddress
    const eoa = get().eoaAddress
    const sigType = get().signatureType
    if (!safe) return
    const [onChainBalance, clobBalance, activePos, closedPos, activity] = await Promise.all([
      getPolygonUsdcBalance(safe),
      eoa ? fetchClobCollateralBalance(eoa, sigType) : Promise.resolve(0),
      fetchLiveUserPositions(safe),
      fetchClosedUserPositions(safe),
      fetchUserActivity(safe, 25),
    ])
    set({
      usdcBalance: Math.max(onChainBalance, clobBalance),
      livePositions: activePos,
      closedPositions: closedPos,
      recentActivity: activity,
      lastRefreshedAt: Date.now(),
    })
  },

  enableTrading: async (eoaAddress: string, provider: EIP1193Provider, opts) => {
    if (!isProxyConfigured()) {
      set({
        error:
          'Deploy yuso-proxy to Vercel and add EXPO_PUBLIC_POLY_PROXY_URL to .env.local first.',
      })
      return false
    }

    const sigType = opts?.signatureType ?? 3
    let safeAddress =
      opts?.funderAddress ||
      (sigType === 3 ? deriveDepositWalletAddress(eoaAddress) : deriveSafeAddress(eoaAddress))
    set({
      eoaAddress,
      safeAddress,
      signatureType: sigType,
      enabling: true,
      error: null,
      enablingStep: 'Preparing…',
    })

    try {
      if (sigType === 3) {
        // Step 1: Deploy Polymarket Deposit Wallet (WALLET-CREATE)
        const deployed = await isSafeDeployed(safeAddress)
        if (!deployed) {
          const res = await deployDepositWalletGasless(eoaAddress)
          safeAddress = res.depositWallet
          set({ safeAddress, safeDeployed: true })
        } else {
          set({ safeDeployed: true })
        }

        // Step 2: Approve all 8 Polymarket trading contracts gaslessly
        const approvals = await checkTradingApprovals(safeAddress)
        if (!approvals.allApproved) {
          await approveDepositWalletGasless(eoaAddress, safeAddress, provider)
          set({ approvalsReady: true })
        } else {
          set({ approvalsReady: true })
        }

        // Auto-migrate any pUSD/USDC.e sitting on the user's legacy Safe into their Deposit Wallet
        await migrateLegacySafeToDepositWallet(eoaAddress, safeAddress, provider)
      } else if (sigType === 2) {
        // Legacy Safe path (for imported pre-May-2026 Polymarket accounts)
        const deployed = await isSafeDeployed(safeAddress)
        if (!deployed) {
          await deploySafeGasless(eoaAddress, provider)
          set({ safeDeployed: true })
        } else {
          set({ safeDeployed: true })
        }

        const approvals = await checkTradingApprovals(safeAddress)
        if (!approvals.allApproved) {
          await approveAllTradingGasless(eoaAddress, safeAddress, provider)
          set({ approvalsReady: true })
        } else {
          set({ approvalsReady: true })
        }
      } else {
        set({ safeDeployed: true, approvalsReady: true })
      }

      // Step 3: Derive CLOB L2 API keys via EIP-712 ClobAuth signature & sync CLOB allowance cache
      await ensureClobApiCreds(eoaAddress, provider)
      await syncClobCollateralAllowance(eoaAddress, sigType)
      set({
        hasApiCreds: true,
        enabling: false,
        enablingStep: null,
        error: null,
      })

      get().refreshPositions(safeAddress)
      return true
    } catch (e: any) {
      set({
        enabling: false,
        enablingStep: null,
        error: e?.message ?? 'Failed to enable trading',
      })
      return false
    }
  },

  clear: () =>
    set({
      eoaAddress: null,
      safeAddress: null,
      signatureType: 2,
      safeDeployed: false,
      approvalsReady: false,
      hasApiCreds: false,
      usdcBalance: 0,
      livePositions: [],
      closedPositions: [],
      recentActivity: [],
      loading: false,
      enabling: false,
      enablingStep: null,
      error: null,
      lastRefreshedAt: 0,
    }),
}))
