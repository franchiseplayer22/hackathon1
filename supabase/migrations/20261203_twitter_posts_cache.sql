-- Cache ported Twitter/X posts and their matched Jupiter Prediction / Perps markets
CREATE TABLE IF NOT EXISTS public.twitter_posts (
  tweet_id TEXT PRIMARY KEY,
  author_handle TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_avatar TEXT,
  author_verified BOOLEAN NOT NULL DEFAULT TRUE,
  body TEXT NOT NULL,
  media_url TEXT,
  tweet_url TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'crypto',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cached_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  matched_market_id TEXT,
  matched_perp_coin TEXT,
  match_score NUMERIC,
  source TEXT NOT NULL DEFAULT 'wire'
);

CREATE INDEX IF NOT EXISTS twitter_posts_created_idx ON public.twitter_posts (created_at DESC);
CREATE INDEX IF NOT EXISTS twitter_posts_category_idx ON public.twitter_posts (category, created_at DESC);

-- Allow public reads and inserts/updates from the web app cache layer
ALTER TABLE public.twitter_posts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'twitter_posts' AND policyname = 'twitter_posts_select_all'
  ) THEN
    CREATE POLICY twitter_posts_select_all ON public.twitter_posts FOR SELECT USING (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'twitter_posts' AND policyname = 'twitter_posts_upsert_all'
  ) THEN
    CREATE POLICY twitter_posts_upsert_all ON public.twitter_posts FOR INSERT WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'twitter_posts' AND policyname = 'twitter_posts_update_all'
  ) THEN
    CREATE POLICY twitter_posts_update_all ON public.twitter_posts FOR UPDATE USING (true) WITH CHECK (true);
  END IF;
END $$;
