CREATE TABLE IF NOT EXISTS public.client_reply_links (
  token text PRIMARY KEY,
  brief_id text,
  title text NOT NULL DEFAULT 'Untitled Project Brief',
  problem_statement text NOT NULL DEFAULT '',
  original_request text NOT NULL DEFAULT '',
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  question_options jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'merged', 'expired')),
  client_name text NOT NULL DEFAULT '',
  answers jsonb NOT NULL DEFAULT '[]'::jsonb,
  merged_request text NOT NULL DEFAULT '',
  submitted_at timestamptz,
  merged_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_client_reply_links_expires_at
  ON public.client_reply_links (expires_at);

ALTER TABLE public.client_reply_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "client_reply_links_insert" ON public.client_reply_links;
CREATE POLICY "client_reply_links_insert"
  ON public.client_reply_links FOR INSERT
  TO anon, authenticated
  WITH CHECK (expires_at > now());

DROP POLICY IF EXISTS "client_reply_links_select" ON public.client_reply_links;
CREATE POLICY "client_reply_links_select"
  ON public.client_reply_links FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "client_reply_links_update" ON public.client_reply_links;
CREATE POLICY "client_reply_links_update"
  ON public.client_reply_links FOR UPDATE
  TO anon, authenticated
  USING (expires_at > now())
  WITH CHECK (expires_at > now());