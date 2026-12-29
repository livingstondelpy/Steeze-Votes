-- RLS policies on public-facing tables intentionally call is_admin()
-- even for anon requests; the function returns false when auth.uid() is null.
-- Preserve this execution grant to avoid breaking public reads.
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon;
