ALTER TABLE public.brain_threads
  ADD COLUMN IF NOT EXISTS title_stub boolean NOT NULL DEFAULT false;

CREATE TABLE public.brain_message_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.brain_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vote text NOT NULL CHECK (vote IN ('helpful', 'not_helpful')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);

CREATE INDEX brain_message_feedback_message_idx
  ON public.brain_message_feedback (message_id);

CREATE TABLE public.brain_proposal_resolutions (
  proposal_id uuid PRIMARY KEY,
  brain_id uuid NOT NULL REFERENCES public.jar_brains(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN (
    'entries',
    'allocate',
    'edit_entry',
    'delete_entry',
    'edit_repeat',
    'create_repeat',
    'cancel_repeat'
  )),
  outcome text NOT NULL CHECK (outcome IN ('confirmed', 'skipped')),
  summary text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX brain_proposal_resolutions_brain_idx
  ON public.brain_proposal_resolutions (brain_id, created_at DESC);

ALTER TABLE public.brain_message_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_proposal_resolutions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.brain_message_feedback, public.brain_proposal_resolutions
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.brain_message_feedback, public.brain_proposal_resolutions TO service_role;

NOTIFY pgrst, 'reload schema';
