-- Keep non-secret platform controls readable by public and authenticated clients.
-- Admin writes remain protected by the existing "Admin manages platform settings" policy.
begin;

drop policy if exists "Public reads safe platform controls" on public.platform_settings;

create policy "Public reads safe platform controls"
  on public.platform_settings
  for select
  to anon, authenticated
  using (
    key in (
      'default_active_contest_cap',
      'default_commission_rate',
      'dispute_window_hours',
      'maintenance_mode',
      'max_active_contests_per_organizer',
      'payout_approval_policy',
      'paystack_payouts_enabled',
      'platform_live'
    )
  );

commit;
