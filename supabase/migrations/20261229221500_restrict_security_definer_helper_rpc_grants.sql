-- Restrict SECURITY DEFINER helper RPC access while preserving RLS use.
-- is_admin() and owns_contest() are used by authenticated RLS policies;
-- they are not intended to be callable by unauthenticated visitors.
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.owns_contest(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.owns_contest(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.owns_contest(uuid) TO authenticated, service_role;

-- This helper returns only an aggregate for publicly visible contests and
-- powers the public recent-votes indicator. Keep its intended public access.
REVOKE ALL ON FUNCTION public.recent_paid_votes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.recent_paid_votes(uuid) TO anon, authenticated, service_role;
