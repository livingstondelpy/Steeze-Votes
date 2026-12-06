-- Prevent concurrent or repeated organizer payout requests for the same contest.
-- A held request remains an existing request and must be explicitly reviewed/reopened.
-- Recreate the index so deployments with an older predicate also include held requests.
drop index if exists public.payout_requests_one_active_per_contest;

create unique index payout_requests_one_active_per_contest
  on public.payout_requests (contest_id)
  where status in ('pending', 'processing', 'paid', 'held');

comment on index public.payout_requests_one_active_per_contest is
  'Prevents duplicate pending, processing, paid, or held payout requests for one contest.';
