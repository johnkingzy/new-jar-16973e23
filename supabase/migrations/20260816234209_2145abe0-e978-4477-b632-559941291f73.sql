REVOKE ALL ON FUNCTION public.can_access_pot(text, uuid, public.share_role) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_access_pot(text, uuid, public.share_role) FROM authenticated;
REVOKE ALL ON FUNCTION public.can_access_pot(text, uuid, public.share_role) FROM anon;