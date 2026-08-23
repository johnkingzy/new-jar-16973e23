-- Claiming a jar used to assume the link was an owner link. Now any link can be
-- claimed and the saved row remembers the exact role that link granted, so a
-- viewer stays a viewer and an editor stays an editor when they come back by email.

ALTER TABLE public.saved_jars
  RENAME COLUMN owner_token TO token;

-- Every pre-existing row was created by the old owner-only claim path, so the
-- 'owner' default backfills them correctly.
ALTER TABLE public.saved_jars
  ADD COLUMN role public.share_role NOT NULL DEFAULT 'owner';

-- New rows must state the role explicitly.
ALTER TABLE public.saved_jars
  ALTER COLUMN role DROP DEFAULT;

CREATE INDEX saved_jars_pot_id_idx ON public.saved_jars (pot_id);

-- Service role only, same as before the change.
REVOKE ALL ON public.saved_jars FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.saved_jars TO service_role;
