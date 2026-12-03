-- Store voter position snapshot on public upvotes (dislikes stay anonymous with null metadata)
ALTER TABLE public.post_votes
  ADD COLUMN IF NOT EXISTS position_label TEXT,
  ADD COLUMN IF NOT EXISTS coin TEXT,
  ADD COLUMN IF NOT EXISTS market_id TEXT;

-- Track routed copy-trade attribution & routing fees
CREATE TABLE IF NOT EXISTS public.copy_trades (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  copier_id TEXT,
  leader_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('perp', 'pred')),
  asset TEXT NOT NULL,
  side TEXT NOT NULL,
  notional_usd NUMERIC NOT NULL,
  fee_usd NUMERIC NOT NULL DEFAULT 0,
  tx_signature TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS copy_trades_leader_idx ON public.copy_trades (leader_id);
CREATE INDEX IF NOT EXISTS copy_trades_created_idx ON public.copy_trades (created_at DESC);
