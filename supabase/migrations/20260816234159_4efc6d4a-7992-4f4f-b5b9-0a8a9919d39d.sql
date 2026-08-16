CREATE TYPE public.share_role AS ENUM ('viewer', 'editor', 'scoped_editor', 'owner');
CREATE TYPE public.entry_direction AS ENUM ('in', 'out');

CREATE TABLE public.pots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    currency text NOT NULL,
    currency_symbol text NOT NULL,
    repeat_amount integer,
    repeat_interval_days integer,
    repeat_start_date date,
    repeat_person_id uuid,
    created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pots TO authenticated;
GRANT ALL ON public.pots TO service_role;

CREATE TABLE public.people (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pot_id uuid NOT NULL REFERENCES public.pots(id) ON DELETE CASCADE,
    name text NOT NULL,
    note text,
    archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (pot_id, name)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.people TO authenticated;
GRANT ALL ON public.people TO service_role;

CREATE TABLE public.entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pot_id uuid NOT NULL REFERENCES public.pots(id) ON DELETE CASCADE,
    direction public.entry_direction NOT NULL,
    amount integer NOT NULL,
    person_id uuid REFERENCES public.people(id) ON DELETE SET NULL,
    entry_date date NOT NULL DEFAULT CURRENT_DATE,
    note text,
    created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.entries TO authenticated;
GRANT ALL ON public.entries TO service_role;

CREATE TABLE public.share_links (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pot_id uuid NOT NULL REFERENCES public.pots(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    label text,
    role public.share_role NOT NULL,
    allowed_person_ids uuid[] DEFAULT '{}',
    revoked boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.share_links TO authenticated;
GRANT ALL ON public.share_links TO service_role;

ALTER TABLE public.pots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.share_links ENABLE ROW LEVEL SECURITY;

-- Access is gated by share token, resolved through a security definer function
CREATE OR REPLACE FUNCTION public.can_access_pot(_token_hash text, _pot_id uuid, _required_role public.share_role DEFAULT 'viewer')
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.share_links sl
        WHERE sl.token_hash = _token_hash
          AND sl.pot_id = _pot_id
          AND sl.revoked = false
          AND (
              _required_role = 'viewer'
              OR sl.role = 'owner'
              OR (sl.role = 'editor' AND _required_role IN ('editor', 'scoped_editor'))
              OR (sl.role = 'scoped_editor' AND _required_role = 'scoped_editor')
          )
    )
$$;

CREATE POLICY "Allow token access" ON public.pots
FOR ALL
TO authenticated
USING (public.can_access_pot(current_setting('app.share_token_hash', true), id));

CREATE POLICY "Allow token access" ON public.people
FOR ALL
TO authenticated
USING (public.can_access_pot(current_setting('app.share_token_hash', true), pot_id));

CREATE POLICY "Allow token access" ON public.entries
FOR ALL
TO authenticated
USING (public.can_access_pot(current_setting('app.share_token_hash', true), pot_id));

CREATE POLICY "Allow token access" ON public.share_links
FOR ALL
TO authenticated
USING (public.can_access_pot(current_setting('app.share_token_hash', true), pot_id));