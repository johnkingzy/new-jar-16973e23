ALTER TABLE public.pots
  ADD COLUMN owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX pots_owner_user_id_idx
  ON public.pots (owner_user_id)
  WHERE owner_user_id IS NOT NULL;

-- Raw owner tokens for jars a user has claimed. Service role only.
-- Needed so we can reopen /p/$token after they come back via email.
CREATE TABLE public.saved_jars (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    pot_id uuid NOT NULL REFERENCES public.pots(id) ON DELETE CASCADE,
    owner_token text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, pot_id)
);

ALTER TABLE public.saved_jars ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.saved_jars TO service_role;
REVOKE ALL ON public.saved_jars FROM PUBLIC, anon, authenticated;
