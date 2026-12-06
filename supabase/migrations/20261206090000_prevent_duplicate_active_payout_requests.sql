-- Prevent concurrent or repeated organizer payout requests for the same contest.
-- A held request must be reviewed/reopened on the existing row rather than bypassed
-- by creating another request for the same contest.
create unique index if not exists payout_requests_one_active_per_contest
  on public.payout_requests (contest_id)
  where status in ('pending', 'processing', 'paid', 'held');

comment on index public.payout_requests_one_active_per_contest is
  'Prevents duplicate active, processing, paid, or held payout requests for one contest.';
