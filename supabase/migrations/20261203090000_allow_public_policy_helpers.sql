-- Public SELECT policies reference these SECURITY DEFINER helpers through
-- additional OR policies. Anonymous visitors need EXECUTE permission for
-- Postgres to evaluate those policies on public contest and nominee reads.
-- Both functions return only authorization booleans and do not expose records.
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon;
GRANT EXECUTE ON FUNCTION public.owns_contest(uuid) TO anon;
