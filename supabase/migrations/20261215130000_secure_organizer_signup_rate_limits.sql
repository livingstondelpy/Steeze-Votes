-- Privacy-preserving throttling for the public secure-organizer-signup Edge Function.
-- Apply only after code review. The browser roles cannot read or write the limiter.

create table if not exists public.secure_signup_rate_limits (
  bucket_key text primary key,
  window_started_at timestamptz not null default now(),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  updated_at timestamptz not null default now()
);

create index if not exists secure_signup_rate_limits_updated_at_idx
  on public.secure_signup_rate_limits (updated_at);

alter table public.secure_signup_rate_limits enable row level security;
revoke all on table public.secure_signup_rate_limits from public, anon, authenticated;
grant all on table public.secure_signup_rate_limits to service_role;

create or replace function public.consume_secure_signup_rate_limit(
  p_ip_key text,
  p_email_key text,
  p_now timestamptz default now()
)
returns boolean
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_key text;
  v_started_at timestamptz;
  v_attempt_count integer;
  v_max_attempts integer;
  v_window interval;
  v_now timestamptz := coalesce(p_now, clock_timestamp());
begin
  -- Only HMAC-shaped, namespaced keys are accepted. Raw IP/email values are never stored.
  if coalesce(p_ip_key, '') !~ '^ip:[0-9a-f]{64}$'
     or coalesce(p_email_key, '') !~ '^email:[0-9a-f]{64}$' then
    return false;
  end if;

  -- Opportunistic cleanup prevents old identifiers from accumulating indefinitely.
  delete from public.secure_signup_rate_limits
  where updated_at < v_now - interval '48 hours';

  -- Stable ordering avoids deadlocks when two requests contend for both buckets.
  for v_key in
    select bucket_key
    from unnest(array[p_ip_key, p_email_key]) as supplied(bucket_key)
    order by bucket_key
  loop
    insert into public.secure_signup_rate_limits (bucket_key, window_started_at, attempt_count, updated_at)
    values (v_key, v_now, 0, v_now)
    on conflict (bucket_key) do nothing;

    select window_started_at, attempt_count
      into v_started_at, v_attempt_count
      from public.secure_signup_rate_limits
      where bucket_key = v_key
      for update;

    if v_key like 'ip:%' then
      v_max_attempts := 10;
      v_window := interval '15 minutes';
    else
      v_max_attempts := 4;
      v_window := interval '1 hour';
    end if;

    if v_started_at is null then
      return false;
    elsif v_started_at <= v_now - v_window then
      update public.secure_signup_rate_limits
        set window_started_at = v_now, attempt_count = 1, updated_at = v_now
        where bucket_key = v_key;
    elsif v_attempt_count >= v_max_attempts then
      return false;
    else
      update public.secure_signup_rate_limits
        set attempt_count = v_attempt_count + 1, updated_at = v_now
        where bucket_key = v_key;
    end if;
  end loop;

  return true;
end;
$$;

revoke all on function public.consume_secure_signup_rate_limit(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.consume_secure_signup_rate_limit(text, text, timestamptz) to service_role;
