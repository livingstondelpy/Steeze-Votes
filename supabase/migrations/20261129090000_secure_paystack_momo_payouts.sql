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

-- Defense in depth: browser-authenticated clients cannot initiate or finalize payouts
-- by directly writing payout_requests. Only service-role Edge Functions may do so.
create or replace function public.guard_paystack_payout_updates()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.role() is distinct from 'service_role' then
    if new.status is distinct from old.status and new.status in ('processing', 'paid') then
      raise exception 'Payout processing and paid status are managed only by the secure Paystack service';
    end if;
    if new.authorized_by is distinct from old.authorized_by
       or new.authorized_at is distinct from old.authorized_at
       or new.paystack_transfer_code is distinct from old.paystack_transfer_code
       or new.paystack_transfer_reference is distinct from old.paystack_transfer_reference
       or new.paystack_transfer_status is distinct from old.paystack_transfer_status
       or new.paystack_transfer_failure is distinct from old.paystack_transfer_failure
       or new.paystack_recipient_code_snapshot is distinct from old.paystack_recipient_code_snapshot
       or new.transfer_amount_pesewas is distinct from old.transfer_amount_pesewas
       or new.transfer_updated_at is distinct from old.transfer_updated_at then
      raise exception 'Paystack transfer metadata is managed only by the secure Paystack service';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_paystack_payout_updates on public.payout_requests;
create trigger guard_paystack_payout_updates
before update on public.payout_requests
for each row execute function public.guard_paystack_payout_updates();

-- A Paystack reference may only ever map to one transaction.
create unique index if not exists transactions_paystack_reference_uidx
  on public.transactions(paystack_reference)
  where paystack_reference is not null;


-- The RPC is a privileged write path. Only the service-role Edge Function may call it.
revoke all on function public.confirm_paystack_vote(text, text, uuid, uuid, integer, numeric, numeric, text, public.momo_network) from public, anon, authenticated;
grant execute on function public.confirm_paystack_vote(text, text, uuid, uuid, integer, numeric, numeric, text, public.momo_network) to service_role;
