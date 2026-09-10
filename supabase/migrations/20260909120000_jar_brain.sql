-- Jar brain: second book for a claimed pot (facts, sources, threads, jobs).
-- Access is service-role only, same lockdown as 20260819014828. App code
-- resolves the share token, then reads these tables with the admin client.

CREATE TYPE public.brain_source_status AS ENUM (
  'queued', 'extracting', 'ready', 'failed'
);
CREATE TYPE public.brain_index_status AS ENUM (
  'pending', 'ready', 'failed'
);
CREATE TYPE public.brain_fact_status AS ENUM (
  'pending', 'booking', 'booked', 'dismissed'
);
CREATE TYPE public.brain_fact_kind AS ENUM (
  'upload', 'chat'
);
CREATE TYPE public.brain_job_status AS ENUM (
  'queued', 'running', 'done', 'failed'
);
CREATE TYPE public.brain_job_step AS ENUM (
  'extract', 'index'
);

CREATE TABLE public.jar_brains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pot_id uuid NOT NULL UNIQUE REFERENCES public.pots(id) ON DELETE CASCADE,
  xai_collection_id text,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.brain_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brain_id uuid NOT NULL REFERENCES public.jar_brains(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  filename text NOT NULL,
  mime text NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 20971520),
  sha256 text NOT NULL,
  storage_path text NOT NULL,
  xai_file_id text,
  status public.brain_source_status NOT NULL DEFAULT 'queued',
  index_status public.brain_index_status NOT NULL DEFAULT 'pending',
  error text,
  fact_count integer NOT NULL DEFAULT 0,
  truncated boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brain_id, sha256)
);

CREATE INDEX brain_sources_brain_id_idx ON public.brain_sources (brain_id);

CREATE TABLE public.brain_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brain_id uuid NOT NULL REFERENCES public.jar_brains(id) ON DELETE CASCADE,
  source_id uuid REFERENCES public.brain_sources(id) ON DELETE SET NULL,
  kind public.brain_fact_kind NOT NULL DEFAULT 'upload',
  status public.brain_fact_status NOT NULL DEFAULT 'pending',
  direction public.entry_direction NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  entry_date date NOT NULL,
  merchant text,
  note text,
  person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
  target_pot_id uuid NOT NULL REFERENCES public.pots(id) ON DELETE CASCADE,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedup_key text NOT NULL,
  matched_entry_id uuid REFERENCES public.entries(id) ON DELETE SET NULL,
  booked_entry_id uuid UNIQUE REFERENCES public.entries(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brain_id, dedup_key)
);

CREATE INDEX brain_facts_brain_status_idx
  ON public.brain_facts (brain_id, status, entry_date);
CREATE INDEX brain_facts_merchant_idx
  ON public.brain_facts (brain_id, merchant);
CREATE INDEX brain_facts_target_pot_idx
  ON public.brain_facts (target_pot_id);

CREATE TABLE public.brain_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brain_id uuid NOT NULL REFERENCES public.jar_brains(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX brain_threads_brain_id_idx
  ON public.brain_threads (brain_id, updated_at DESC);

CREATE TABLE public.brain_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.brain_threads(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  client_message_id uuid,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  parts jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (thread_id, client_message_id)
);

CREATE INDEX brain_messages_thread_id_idx
  ON public.brain_messages (thread_id, created_at);

CREATE TABLE public.brain_ingest_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES public.brain_sources(id) ON DELETE CASCADE,
  step public.brain_job_step NOT NULL,
  status public.brain_job_status NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, step)
);

CREATE INDEX brain_ingest_jobs_status_idx
  ON public.brain_ingest_jobs (status, updated_at);

CREATE TABLE public.brain_rate_windows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  brain_id uuid NOT NULL REFERENCES public.jar_brains(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('chat', 'upload', 'ingest', 'search')),
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  CONSTRAINT brain_rate_windows_user_kind CHECK (
    (kind = 'upload' AND user_id IS NULL)
    OR (kind <> 'upload' AND user_id IS NOT NULL)
  )
);

-- Chat / search / ingest: 30 per user per brain per UTC hour.
CREATE UNIQUE INDEX brain_rate_user_idx
  ON public.brain_rate_windows (user_id, brain_id, kind, window_start)
  WHERE kind IN ('chat', 'search', 'ingest');
-- Upload: 10 per brain per UTC day, not 10 per user.
CREATE UNIQUE INDEX brain_rate_upload_idx
  ON public.brain_rate_windows (brain_id, kind, window_start)
  WHERE kind = 'upload';

CREATE TABLE public.brain_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brain_id uuid NOT NULL REFERENCES public.jar_brains(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('chat', 'upload', 'ingest', 'search')),
  model text,
  prompt_tokens integer,
  completion_tokens integer,
  reasoning_tokens integer,
  cached_tokens integer,
  tool_steps integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX brain_usage_user_time_idx
  ON public.brain_usage_events (user_id, created_at DESC);
CREATE INDEX brain_usage_brain_time_idx
  ON public.brain_usage_events (brain_id, created_at DESC);

ALTER TABLE public.jar_brains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_ingest_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_rate_windows ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.jar_brains, public.brain_sources, public.brain_facts,
  public.brain_threads, public.brain_messages, public.brain_ingest_jobs,
  public.brain_usage_events, public.brain_rate_windows
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.jar_brains, public.brain_sources, public.brain_facts,
  public.brain_threads, public.brain_messages, public.brain_ingest_jobs,
  public.brain_usage_events, public.brain_rate_windows TO service_role;

INSERT INTO storage.buckets (id, name, public)
VALUES ('brain-sources', 'brain-sources', false)
ON CONFLICT (id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
