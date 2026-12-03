-- Add embedded X video URL + Grok semantic match reason to cached twitter_posts
ALTER TABLE public.twitter_posts
  ADD COLUMN IF NOT EXISTS video_url TEXT,
  ADD COLUMN IF NOT EXISTS match_reason TEXT;
