-- Secure free-vote OTP and My Votes lookup
-- Prepared on an isolated branch; not applied to the live database by this file write.

create table if not exists public.phone_otp_challenges (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('free_vote', 'my_votes')),
  phone_hash text not null,
  contest_id uuid null references public.contests(id) on delete cascade,
  otp_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  verified_at timestamptz null,
  consumed_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists phone_otp_challenges_phone_created_idx
  on public.phone_otp_challenges (phone_hash, created_at desc);
create index if not exists phone_otp_challenges_expiry_idx
  on public.phone_otp_challenges (expires_at);

create table if not exists public.phone_otp_send_events (
  id bigint generated always as identity primary key,
  purpose text not null check (purpose in ('free_vote', 'my_votes')),
  phone_hash text not null,
  ip_hash text not null,
  contest_id uuid null references public.contests(id) on delete cascade,
  provider_accepted boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists phone_otp_send_events_phone_time_idx
  on public.phone_otp_send_events (phone_hash, created_at desc);
create index if not exists phone_otp_send_events_ip_time_idx
  on public.phone_otp_send_events (ip_hash, created_at desc);
create index if not exists phone_otp_send_events_contest_time_idx
  on public.phone_otp_send_events (contest_id, created_at desc);

create table if not exists public.my_votes_lookup_events (
  id bigint generated always as identity primary key,
  identifier_hash text not null,
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists my_votes_lookup_events_identifier_time_idx
  on public.my_votes_lookup_events (identifier_hash, created_at desc);
create index if not exists my_votes_lookup_events_ip_time_idx
  on public.my_votes_lookup_events (ip_hash, created_at desc);

create table if not exists public.my_votes_lookup_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  phone_hash text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz null,
  created_at timestamptz not null default now()
);
alter table public.my_votes_lookup_sessions
  add column if not exists phone_hash_variants text[] not null default '{}';

create index if not exists my_votes_lookup_sessions_expiry_idx
  on public.my_votes_lookup_sessions (expires_at);

alter table public.free_vote_records
  add column if not exists receipt_code text;

update public.free_vote_records
set receipt_code = 'STZ-F-' || upper(replace(id::text, '-', ''))
where receipt_code is null;

alter table public.free_vote_records
  alter column receipt_code set not null;

create unique index if not exists free_vote_records_receipt_code_uidx
  on public.free_vote_records (receipt_code);

alter table public.phone_otp_challenges enable row level security;
alter table public.phone_otp_send_events enable row level security;
alter table public.my_votes_lookup_sessions enable row level security;
alter table public.my_votes_lookup_events enable row level security;

revoke all on public.phone_otp_challenges from public, anon, authenticated;
revoke all on public.phone_otp_send_events from public, anon, authenticated;
revoke all on public.my_votes_lookup_sessions from public, anon, authenticated;
revoke all on public.my_votes_lookup_events from public, anon, authenticated;
grant all on public.phone_otp_challenges to service_role;
grant all on public.phone_otp_send_events to service_role;
grant all on public.my_votes_lookup_sessions to service_role;
grant all on public.my_votes_lookup_events to service_role;

-- Atomic SMS quota reservation. The caller must provide server-computed keyed hashes;
-- browser-supplied IP headers must never be trusted for ip_hash.
create or replace function public.reserve_phone_otp_send(
  p_purpose text,
  p_phone_hash text,
  p_ip_hash text,
  p_contest_id uuid default null
)
returns table (allowed boolean, reason text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_key text;
  v_phone_day integer;
  v_phone_contest_day integer;
  v_ip_day integer;
  v_last_sent timestamptz;
begin
  if p_purpose not in ('free_vote', 'my_votes')
     or p_phone_hash is null or p_phone_hash = ''
     or p_ip_hash is null or p_ip_hash = '' then
    return query select false, 'invalid_request';
    return;
  end if;

  -- Lock each quota dimension in deterministic order to avoid concurrent oversubscription.
  for v_key in
    select key_value
    from unnest(array[
      'otp-phone:' || p_phone_hash,
      'otp-ip:' || p_ip_hash,
      'otp-contest:' || coalesce(p_contest_id::text, 'lookup') || ':' || p_phone_hash
    ]) as t(key_value)
    order by key_value
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_key, 0));
  end loop;

  select max(created_at) into v_last_sent
  from public.phone_otp_send_events
  where phone_hash = p_phone_hash
    and created_at > now() - interval '60 seconds';

  if v_last_sent is not null then
    return query select false, 'resend_cooldown';
    return;
  end if;

  select count(*) into v_phone_day
  from public.phone_otp_send_events
  where phone_hash = p_phone_hash
    and created_at >= date_trunc('day', now());

  if v_phone_day >= 3 then
    return query select false, 'phone_daily_limit';
    return;
  end if;

  if p_contest_id is not null then
    select count(*) into v_phone_contest_day
    from public.phone_otp_send_events
    where phone_hash = p_phone_hash
      and contest_id = p_contest_id
      and created_at >= date_trunc('day', now());

    if v_phone_contest_day >= 3 then
      return query select false, 'phone_contest_daily_limit';
      return;
    end if;
  end if;

  select count(*) into v_ip_day
  from public.phone_otp_send_events
  where ip_hash = p_ip_hash
    and created_at >= date_trunc('day', now());

  if v_ip_day >= 20 then
    return query select false, 'ip_daily_limit';
    return;
  end if;

  insert into public.phone_otp_send_events
    (purpose, phone_hash, ip_hash, contest_id, provider_accepted)
  values
    (p_purpose, p_phone_hash, p_ip_hash, p_contest_id, false);

  return query select true, 'reserved';
end;
$$;

revoke all on function public.reserve_phone_otp_send(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.reserve_phone_otp_send(text, text, text, uuid) to service_role, postgres;

create or replace function public.reserve_my_votes_lookup(
  p_identifier_hash text,
  p_ip_hash text
)
returns table (allowed boolean, reason text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_identifier_count integer;
  v_ip_count integer;
begin
  if coalesce(p_identifier_hash, '') = '' or coalesce(p_ip_hash, '') = '' then
    return query select false, 'invalid_request';
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('my-votes-id:' || p_identifier_hash, 0));
  perform pg_advisory_xact_lock(hashtextextended('my-votes-ip:' || p_ip_hash, 0));

  select count(*) into v_identifier_count
  from public.my_votes_lookup_events
  where identifier_hash = p_identifier_hash
    and created_at >= now() - interval '1 hour';
  if v_identifier_count >= 5 then
    return query select false, 'identifier_hourly_limit';
    return;
  end if;

  select count(*) into v_ip_count
  from public.my_votes_lookup_events
  where ip_hash = p_ip_hash
    and created_at >= now() - interval '1 hour';
  if v_ip_count >= 20 then
    return query select false, 'ip_hourly_limit';
    return;
  end if;

  insert into public.my_votes_lookup_events(identifier_hash, ip_hash)
  values (p_identifier_hash, p_ip_hash);
  return query select true, 'reserved';
end;
$$;
revoke all on function public.reserve_my_votes_lookup(text, text) from public, anon, authenticated;
grant execute on function public.reserve_my_votes_lookup(text, text) to service_role, postgres;

create or replace function public.verify_phone_otp_challenge(
  p_challenge_id uuid,
  p_purpose text,
  p_phone_hash text,
  p_contest_id uuid,
  p_code_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_challenge public.phone_otp_challenges%rowtype;
begin
  select * into v_challenge
  from public.phone_otp_challenges
  where id = p_challenge_id
  for update;

  if not found or v_challenge.purpose <> p_purpose
     or v_challenge.phone_hash <> p_phone_hash
     or v_challenge.contest_id is distinct from p_contest_id
     or v_challenge.consumed_at is not null
     or v_challenge.verified_at is not null
     or v_challenge.expires_at <= now() then
    return jsonb_build_object('success', false, 'error', 'invalid_or_expired');
  end if;

  if v_challenge.attempts >= 5 then
    return jsonb_build_object('success', false, 'error', 'attempt_limit');
  end if;

  if v_challenge.otp_hash <> p_code_hash then
    update public.phone_otp_challenges
    set attempts = attempts + 1
    where id = v_challenge.id;
    return jsonb_build_object('success', false, 'error', 'incorrect_code');
  end if;

  update public.phone_otp_challenges
  set verified_at = now()
  where id = v_challenge.id;

  return jsonb_build_object('success', true);
end;
$$;
revoke all on function public.verify_phone_otp_challenge(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.verify_phone_otp_challenge(uuid, text, text, uuid, text) to service_role, postgres;

-- Replace the old RPC so only a verified server-side challenge can authorize a free vote.
drop function if exists public.cast_free_vote(uuid, uuid, text);

create or replace function public.cast_free_vote(
  p_contest_id uuid,
  p_nominee_id uuid,
  p_phone text,
  p_otp_challenge_id uuid,
  p_receipt_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_phone_digits text;
  v_phone_hash text;
  v_challenge public.phone_otp_challenges%rowtype;
  v_nominee public.nominees%rowtype;
  v_contest public.contests%rowtype;
  v_inserted_id uuid;
begin
  if p_receipt_code is null or p_receipt_code !~ '^STZ-F-[A-Z0-9]{20,40}$' then
    return jsonb_build_object('success', false, 'error', 'invalid_receipt');
  end if;

  v_phone_digits := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  if length(v_phone_digits) < 9 or length(v_phone_digits) > 15 then
    return jsonb_build_object('success', false, 'error', 'invalid_phone');
  end if;

  v_phone_hash := public.hash_phone(v_phone_digits);

  select * into v_challenge
  from public.phone_otp_challenges
  where id = p_otp_challenge_id
    and purpose = 'free_vote'
    and phone_hash = v_phone_hash
    and contest_id = p_contest_id
    and verified_at is not null
    and consumed_at is null
    and expires_at > now()
  for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'otp_not_verified');
  end if;

  select * into v_contest
  from public.contests
  where id = p_contest_id
  for update;

  if not found or v_contest.contest_type <> 'free' or v_contest.status <> 'active'
     or coalesce(v_contest.is_locked_for_audit, false)
     or coalesce(v_contest.admin_frozen, false)
     or (v_contest.start_date is not null and now() < v_contest.start_date)
     or (v_contest.end_date is not null and now() > v_contest.end_date) then
    return jsonb_build_object('success', false, 'error', 'contest_not_eligible');
  end if;

  select * into v_nominee
  from public.nominees
  where id = p_nominee_id and contest_id = p_contest_id and status = 'active'
  for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'nominee_not_eligible');
  end if;

  update public.phone_otp_challenges
  set consumed_at = now()
  where id = v_challenge.id and consumed_at is null;

  if not found then
    return jsonb_build_object('success', false, 'error', 'otp_already_used');
  end if;

  insert into public.free_vote_records (contest_id, nominee_id, phone_hash, receipt_code)
  values (p_contest_id, p_nominee_id, v_phone_hash, p_receipt_code)
  on conflict (contest_id, phone_hash) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is null then
    return jsonb_build_object('success', false, 'error', 'already_voted');
  end if;

  update public.nominees
  set vote_count = coalesce(vote_count, 0) + 1,
      free_vote_count = coalesce(free_vote_count, 0) + 1
  where id = p_nominee_id;

  return jsonb_build_object(
    'success', true,
    'receipt_code', p_receipt_code,
    'contest_id', p_contest_id,
    'nominee_id', p_nominee_id,
    'vote_count', 1,
    'status', 'recorded'
  );
end;
$$;

revoke all on function public.cast_free_vote(uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.cast_free_vote(uuid, uuid, text, uuid, text) to service_role, postgres;
