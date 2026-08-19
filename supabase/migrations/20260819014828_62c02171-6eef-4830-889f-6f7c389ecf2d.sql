DROP POLICY IF EXISTS "Allow token access" ON public.share_links;
DROP POLICY IF EXISTS "Allow token access" ON public.entries;
DROP POLICY IF EXISTS "Allow token access" ON public.people;
DROP POLICY IF EXISTS "Allow token access" ON public.pots;

DROP FUNCTION IF EXISTS public.can_access_pot(text, uuid, share_role);

REVOKE ALL ON public.share_links FROM anon, authenticated;
REVOKE ALL ON public.entries FROM anon, authenticated;
REVOKE ALL ON public.people FROM anon, authenticated;
REVOKE ALL ON public.pots FROM anon, authenticated;

GRANT ALL ON public.share_links TO service_role;
GRANT ALL ON public.entries TO service_role;
GRANT ALL ON public.people TO service_role;
GRANT ALL ON public.pots TO service_role;

ALTER TABLE public.share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pots ENABLE ROW LEVEL SECURITY;