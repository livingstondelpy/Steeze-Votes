-- Tighten EXECUTE grants on privileged helpers identified by the Supabase security scan.
-- Review draft for integration only. Do not apply to production before code review.
--
-- These functions are used differently:
-- * enforce_dispute_window_on_end() is a BEFORE UPDATE trigger on public.contests,
--   not an API helper. Trigger execution uses the trigger created by postgres;
--   callers do not need direct EXECUTE access to the trigger function.
-- * owns_contest(uuid) is referenced only by policies scoped to authenticated users.
-- * is_admin() remains callable by anon/authenticated because several existing RLS
--   policies declare roles={public} and invoke it to deny non-admin callers safely.
-- * recent_paid_votes(uuid) remains callable by anon/authenticated because the
--   public UI intentionally requests a recent paid-vote count for show_public contests.
--
-- This migration does not change function bodies or public voting/contest behavior.

revoke all on function public.enforce_dispute_window_on_end()
  from public, anon, authenticated;

revoke all on function public.owns_contest(uuid)
  from public, anon;

grant execute on function public.owns_contest(uuid)
  to authenticated, service_role;

-- Intentionally retained because the current public-facing RLS policies call it.
grant execute on function public.is_admin()
  to anon, authenticated, service_role;

-- Intentionally retained for the public paid-vote counter (its function body only
-- returns aggregate vote_count for show_public contests in the last hour).
grant execute on function public.recent_paid_votes(uuid)
  to anon, authenticated, service_role;
