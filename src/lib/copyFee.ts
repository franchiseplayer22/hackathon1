import { supabase } from '@/lib/supabase'

/** 10 bps (0.10%) routing fee on copy trades initiated from another trader's call. */
export const COPY_FEE_BPS = 10

export function computeCopyFeeUsd(notionalUsd: number, isCopy: boolean): number {
  if (!isCopy || !Number.isFinite(notionalUsd) || notionalUsd <= 0) return 0
  return notionalUsd * (COPY_FEE_BPS / 10_000)
}

export interface CopyTradeRecord {
  copier: string | null
  leader: string
  kind: 'perp' | 'pred'
  asset: string
  side: string
  notionalUsd: number
  feeUsd: number
  txSignature: string
}

/** Records routed copy-trade attribution & fee to Supabase (best-effort). */
export async function recordCopyTrade(rec: CopyTradeRecord): Promise<void> {
  try {
    await supabase.from('copy_trades').insert({
      copier_id: rec.copier?.trim().toLowerCase() || null,
      leader_id: rec.leader.trim().toLowerCase(),
      kind: rec.kind,
      asset: rec.asset,
      side: rec.side,
      notional_usd: rec.notionalUsd,
      fee_usd: rec.feeUsd,
      tx_signature: rec.txSignature,
    })
  } catch {
    // Table may not be migrated yet; never block execution UX
  }
}
