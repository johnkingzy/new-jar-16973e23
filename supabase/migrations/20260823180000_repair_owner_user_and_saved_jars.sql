-- Repair migration: brings the schema to the state the app already expects.
--
-- Why this exists: the two earlier migrations (20260821153000_owner_user_and_saved_jars
-- and 20260823120000_saved_jars_roles) reached the repo but were never applied to the
-- live database. Confirmed against the live PostgREST API, which reported
-- `42703 column pots.owner_user_id does not exist` and `PGRST205` for public.saved_jars
-- while every other table returned a normal permission error. Without these objects
-- `listMyJars` and `claimJar` throw on every call.
--
-- Everything below is idempotent and order-independent, so this is safe to run whether
-- the database is untouched, partially migrated, or already fully correct. That matters
-- because the earlier files are NOT re-runnable (a bare ADD COLUMN / RENAME COLUMN both
-- error on a second pass) and we can't be certain how far they got.

-- 1. pots.owner_user_id ------------------------------------------------------------
-- Marks the account that owns a jar. Nullable on purpose: jars created by anonymous
-- visitors have no owner until somebody claims them with an owner link.
ALTER TABLE public.pots
  ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS pots_owner_user_id_idx
  ON public.pots (owner_user_id)
  WHERE owner_user_id IS NOT NULL;

-- 2. saved_jars -------------------------------------------------------------------
-- Raw share tokens for jars a user has filed under their email, so we can reopen
-- /p/$token after they come back via an emailed code. Created directly in its final
-- shape (`token` + `role`) rather than the original `owner_token`-only shape, so a
-- fresh database skips the rename entirely.
--
-- `role` records the exact access the claimed link granted. A viewer stays a viewer
-- and an editor stays an editor when they return by email; only an owner link confers
-- ownership. Storing it is what stops the re-mint path in listMyJars from quietly
-- upgrading a revoked viewer to owner.
CREATE TABLE IF NOT EXISTS public.saved_jars (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    pot_id uuid NOT NULL REFERENCES public.pots(id) ON DELETE CASCADE,
    token text NOT NULL,
    role public.share_role NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, pot_id)
);

-- Reconcile a database where the ORIGINAL migration did apply: it created the table
-- with `owner_token` and no `role`, so bring that shape forward. Both branches no-op
-- on a table created by the CREATE above.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'saved_jars' AND column_name = 'owner_token'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'saved_jars' AND column_name = 'token'
  ) THEN
    ALTER TABLE public.saved_jars RENAME COLUMN owner_token TO token;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'saved_jars' AND column_name = 'role'
  ) THEN
    -- Every row that could already exist came from the old owner-only claim path,
    -- so 'owner' backfills them correctly. The default is then dropped: new rows must
    -- state the role explicitly, otherwise a bug that omits it would silently mint
    -- owner access.
    ALTER TABLE public.saved_jars
      ADD COLUMN role public.share_role NOT NULL DEFAULT 'owner';
    ALTER TABLE public.saved_jars
      ALTER COLUMN role DROP DEFAULT;
  END IF;
END $$;

-- Supports the bulk delete of revoked rows in listMyJars.
CREATE INDEX IF NOT EXISTS saved_jars_pot_id_idx ON public.saved_jars (pot_id);

-- 3. Lockdown ---------------------------------------------------------------------
-- This table holds raw, unhashed share tokens, so it must never be readable through
-- the public API. All access goes through server functions using the service role.
-- RLS is belt-and-braces on top of the revoked grants: with no policies defined,
-- every non-service-role query returns zero rows even if a grant leaks back in.
ALTER TABLE public.saved_jars ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.saved_jars FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.saved_jars TO service_role;

-- Ask PostgREST to pick the new objects up immediately rather than waiting for its
-- next scheduled reload, so the API stops returning PGRST205 as soon as this commits.
NOTIFY pgrst, 'reload schema';
