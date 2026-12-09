begin;
-- Durable, cross-instance throttle for POST /api/contact (Artex findings 1, 8, 9).
-- Only one-way hashes are stored and rows older than one day are pruned on every call.
create table public.contact_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  sender_hash text not null check (sender_hash ~ '^[0-9a-f]{64}$'),
  body_hash text not null check (body_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index contact_attempts_created_at on public.contact_attempts (created_at);
create index contact_attempts_ip on public.contact_attempts (ip_hash, created_at);
create index contact_attempts_sender on public.contact_attempts (sender_hash, created_at);
alter table public.contact_attempts enable row level security;
revoke all on public.contact_attempts from anon, authenticated;

-- Returns 'ok' (record and send), 'duplicate' (drop silently) or 'limited' (HTTP 429).
create function public.contact_admit(p_ip_hash text, p_sender_hash text, p_body_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  ip_recent integer;
  ip_daily integer;
  sender_daily integer;
  global_hourly integer;
begin
  if p_ip_hash !~ '^[0-9a-f]{64}$' or p_sender_hash !~ '^[0-9a-f]{64}$' or p_body_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid contact key' using errcode = '22023';
  end if;
  -- Serialize admissions so concurrent bursts cannot race past the counters.
  perform pg_advisory_xact_lock(hashtext('public.contact_admit'));
  delete from public.contact_attempts where created_at < now() - interval '1 day';
  if exists (select 1 from public.contact_attempts where body_hash = p_body_hash) then
    return 'duplicate';
  end if;
  select count(*) filter (where created_at > now() - interval '10 minutes'), count(*)
    into ip_recent, ip_daily
    from public.contact_attempts where ip_hash = p_ip_hash;
  select count(*) into sender_daily from public.contact_attempts where sender_hash = p_sender_hash;
  select count(*) into global_hourly from public.contact_attempts where created_at > now() - interval '1 hour';
  if ip_recent >= 3 or ip_daily >= 10 or sender_daily >= 5 or global_hourly >= 20 then
    return 'limited';
  end if;
  insert into public.contact_attempts (ip_hash, sender_hash, body_hash)
    values (p_ip_hash, p_sender_hash, p_body_hash);
  return 'ok';
end;
$$;
revoke all on function public.contact_admit(text, text, text) from public;
grant execute on function public.contact_admit(text, text, text) to anon, authenticated;
commit;
