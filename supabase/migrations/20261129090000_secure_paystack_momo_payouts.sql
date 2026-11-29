-- Secure Paystack MoMo payout lifecycle (additive; existing records remain intact).
alter table public.organizers
  add column if not exists paystack_recipient_code text,
  add column if not exists momo_verified_at timestamptz;

alter table public.payout_requests
  add column if not exists authorized_by uuid references auth.users(id),
  add column if not exists authorized_at timestamptz,
  add column if not exists paystack_transfer_code text,
  add column if not exists paystack_transfer_reference text,
  add column if not exists paystack_transfer_status text,
  add column if not exists paystack_transfer_failure text,
  add column if not exists paystack_recipient_code_snapshot text,
  add column if not exists transfer_amount_pesewas bigint,
  add column if not exists transfer_updated_at timestamptz;

create unique index if not exists payout_requests_paystack_transfer_reference_uidx
  on public.payout_requests(paystack_transfer_reference)
  where paystack_transfer_reference is not null;

create table if not exists public.paystack_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null,
  transfer_code text,
  transfer_reference text,
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text
);

alter table public.paystack_webhook_events enable row level security;
revoke all on public.paystack_webhook_events from anon, authenticated;
grant all on public.paystack_webhook_events to service_role;

-- Single-admin authorization is the current policy; schema permits future policy changes.
insert into public.platform_settings(key, value)
values ('payout_approval_policy', '"single_admin"'::jsonb)
on conflict (key) do nothing;

insert into public.platform_settings(key, value)
values ('paystack_payouts_enabled', 'false'::jsonb)
on conflict (key) do nothing;

comment on column public.organizers.paystack_recipient_code is
  'Paystack recipient code created server-side after organizer MoMo details are validated.';
comment on column public.payout_requests.paystack_transfer_status is
  'Provider-reported transfer state; never infer success from initiation response alone.';
comment on table public.paystack_webhook_events is
  'Idempotency and audit ledger for signed Paystack webhook events; service-role only.';
