-- M6 base: who plays (profiles) and what they played (runs) (#251, #252, #260).
-- Editable until the owner's first `db push` (H1); after it, only new additive files.

-- 호출부호 규칙: the DB is the authority; src/adapters/callsign.ts checks the same rows first (CALLSIGN_CASES).
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  callsign text not null
    constraint profiles_callsign_format check (callsign ~ '^[가-힣A-Za-z0-9]{2,8}$')
    constraint profiles_callsign_reserved
      check (lower(callsign) not in ('기러기', '송골매', '독수리포대', '관측', '운영자', 'admin', 'test', '갈매기')),
  created_at timestamptz not null default now()
);
-- Unique without regard to case; the spelling given is kept.
create unique index profiles_callsign_lower_uidx on public.profiles (lower(callsign));

-- One ended game as submitted, plus what the server decided. Board keys are generated from the JSON, never written.
create table public.runs (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  record jsonb not null,
  missions jsonb not null,
  replay jsonb not null,
  verified boolean not null,
  daily_ok boolean not null,
  -- Why a run is 미검증 (#253); a verified run has none.
  unverified_why text check (unverified_why in ('version', 'replay', 'mismatch')),
  mode text generated always as (record->>'mode') stored,
  seed bigint generated always as ((record->>'seed')::bigint) stored,
  scenario text generated always as (replay->'scenario'->>'id') stored,
  score int generated always as ((record->>'score')::int) stored,
  cleared boolean generated always as ((record->>'cleared')::boolean) stored,
  clear_tick int generated always as ((record->>'clearTick')::int) stored,
  rounds_total int generated always as ((record->>'roundsTotal')::int) stored,
  first_error_avg int generated always as ((record->>'firstErrorAvg')::int) stored,
  missions_fired int generated always as ((record->>'missions')::int) stored,
  -- 랭킹 자격: defined here and nowhere else.
  ranked boolean generated always as
    (verified and daily_ok and record->>'mode' in ('standard', 'combat')) stored,
  -- 내 기록 reads the 재생 자료 without its 입력 기록 (#256).
  header jsonb generated always as (replay - 'inputs') stored,
  check (verified = (unverified_why is null))
);
create index runs_board_idx on public.runs (mode, scenario, seed) where ranked;
create index runs_mine_idx on public.runs (user_id, created_at desc);

-- Who may do what (#251 §2, #252 §4). The browser writes only its own profile; runs are written by the submit function
-- (secret key, service_role) alone and read by their owner alone, so no one can copy another player's 입력 기록.
alter table public.profiles enable row level security;
create policy profiles_read on public.profiles for select to anon, authenticated using (true);
create policy profiles_insert_own on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);
create policy profiles_update_own on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
-- RLS does not govern TRUNCATE.
revoke delete, truncate on public.profiles from anon, authenticated;

alter table public.runs enable row level security;
create policy runs_read_own on public.runs for select to authenticated using ((select auth.uid()) = user_id);
revoke insert, update, delete, truncate on public.runs from anon, authenticated;

-- 보드 (#252 §3): one person's best eligible run per board, best first, top 20; with p_day (a seed date, YYYYMMDD) the
-- 일일 보드. Only the nine board columns leave: runs stay owner-read. Same rule as the mock's BOARDS (BOARD_CASES).
create function public.board_rows(p_mode text, p_scenario text, p_board text, p_day bigint default null)
returns table (callsign text, created_at timestamptz, score int, cleared boolean, clear_tick int,
               rounds_total int, first_error_avg int, report_accuracy_pct int, missions int)
language sql stable security definer set search_path = '' as $$
  with eligible as (
    select r.*, case p_board when 'total' then -r.score when 'time' then r.clear_tick
                             when 'rounds' then r.rounds_total when 'accuracy' then r.first_error_avg end as k
    from public.runs r
    where r.ranked and r.mode = p_mode and r.scenario = p_scenario and (p_day is null or r.seed = p_day)
      and case p_board when 'total' then true when 'time' then r.cleared when 'rounds' then r.cleared
                       when 'accuracy' then r.first_error_avg is not null and r.missions_fired > 0 else false end
  ), best as (
    select distinct on (e.user_id) e.* from eligible e order by e.user_id, e.k, e.created_at, e.id
  )
  select p.callsign, b.created_at, b.score, b.cleared, b.clear_tick, b.rounds_total, b.first_error_avg,
         (b.record->>'reportAccuracyPct')::int, b.missions_fired
  from best b join public.profiles p on p.id = b.user_id
  order by b.k, b.created_at, b.id limit 20
$$;
revoke execute on function public.board_rows from public;
grant execute on function public.board_rows to anon, authenticated;

-- Clears anonymous users who never got a callsign (#251 §1); pg_cron runs it (20261209000100_m6_cron.sql). Only those
-- older than 24 hours (OQ-10), so a user in the middle of their first claim is not removed. They have no runs.
create function public.purge_unnamed_users() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users u
  where u.is_anonymous and u.created_at < now() - interval '24 hours'
    and not exists (select 1 from public.profiles p where p.id = u.id)
$$;
revoke execute on function public.purge_unnamed_users from public, anon, authenticated;
