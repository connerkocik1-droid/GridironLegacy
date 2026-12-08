-- The public key opens nothing it should not.
--
-- The anon key ships in every page, so anyone can call any function the anon
-- or authenticated role may execute. Every SECURITY DEFINER function here was
-- written with `revoke all ... from public` and believed closed — but Supabase
-- grants EXECUTE to anon and authenticated by name, through default
-- privileges, so revoking from PUBLIC took nothing away. On Dec 8 2026 the live
-- database let the anon role run apply_trade, process_waivers,
-- purge_league_season, grade_week, roll_season and about a hundred more, each
-- of which runs as the database owner and past every row-level policy.
--
-- This migration closes that and three smaller holes found next to it:
--
--   1. Functions. EXECUTE on every SECURITY DEFINER function in public is
--      taken from PUBLIC, anon and authenticated, then given back, to
--      authenticated only, for the calls the app makes with a manager's own
--      session. Each of those checks who is calling. The service key, the cron
--      routes and pg_cron are unaffected: they run as service_role or postgres.
--      New functions start closed (default privileges), so a migration that
--      adds an RPC the browser session needs must grant it by name, as most
--      already do.
--   2. PIN hashes. Any signed-in manager could read every manager's pin_hash,
--      and a four-digit bcrypt PIN falls to an offline guess in seconds. The
--      column is taken out of what anon and authenticated may select, and a
--      `claimed` column says what the app was reading it for.
--   3. Waiver claims. claims_own let an owner rewrite their own claim — its
--      status, its result, when it settles — or delete its history. A browser
--      session may now place a claim and withdraw a pending one, nothing more.
--   4. The frequent jobs. call_cron_route logged a warning and returned when
--      its Vault secret was missing, so pg_cron recorded hundreds of runs as
--      succeeded that never reached the app. It now fails, so a missing secret
--      shows as failed runs in cron.job_run_details.
--
-- Safe to run twice: every step either replaces or re-derives what it sets.

-- ------------------------------------------------------------- functions ---

do $lock$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.prosecdef
      -- Functions an extension owns are the extension's business.
      and not exists (
        select 1 from pg_depend d
        where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
      )
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end
$lock$;

-- New functions start closed. The global PUBLIC default has to be revoked on
-- its own: a per-schema default can only add to the global one, never take
-- away from it. service_role keeps Supabase's own per-schema grant.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

/**
 * What a manager's own session may call.
 *
 * Every one of these is either a read that changes nothing, or checks
 * auth.uid() — and, where it is a commissioner's power, is_commissioner() —
 * before it does anything. supabase/tests/forgery.sql holds the same list and
 * fails if a function is added to or missing from it, and
 * src/lib/__tests__/rpc-grants.test.mts fails if the app starts calling a
 * function with a manager's session that is not on it.
 */
create or replace function private.browser_rpcs()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    -- Row-level policies call these, so a query that touches a table at all
    -- needs them. They say who is asking and nothing else.
    'current_league', 'current_manager', 'is_commissioner',
    -- The trade-deadline trigger runs as the manager making the trade.
    'current_week', 'trade_deadline_week',
    -- A manager's own moves.
    'accept_trade', 'add_player', 'add_player_to_ir', 'drop_player',
    'reorder_claims', 'set_injured_reserve', 'make_pick', 'set_draft_queue',
    'subscribe_push', 'forget_push', 'read_notices', 'see_recap',
    'touch_presence', 'claim_intro_video_cleanup',
    -- Reads.
    'waiver_day', 'waiver_window_close', 'playoff_field', 'seeding',
    'season_points_for', 'ir_eligible',
    -- The commissioner's desk. Each refuses anyone else.
    'advance_week', 'set_injury_override', 'set_team_count',
    'commissioner_rebuild_board', 'commissioner_generate_schedule',
    'commissioner_move_player', 'roll_season', 'clear_pin', 'set_division',
    'set_dues_paid', 'set_draft_order', 'reset_draft', 'release_franchise',
    'reset_league', 'start_lottery', 'nudge_clock', 'set_draft_state',
    'publish_pylon_report', 'unpublish_pylon_report',
    'publish_pylon_draft_board', 'unpublish_pylon_draft_board'
  ]::text[];
$$;

revoke all on function private.browser_rpcs() from public, anon, authenticated;

do $grant$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = any (private.browser_rpcs())
  loop
    execute format('grant execute on function %s to authenticated', f.sig);
    -- A query from a signed-out page still evaluates the row policies, and
    -- should come back empty rather than fail on a permission.
    if f.proname in ('current_league', 'current_manager', 'is_commissioner') then
      execute format('grant execute on function %s to anon', f.sig);
    end if;
  end loop;
end
$grant$;

-- ------------------------------------------------------------ PIN hashes ---

-- What every reader of pin_hash outside the sign-in routes actually wanted.
alter table managers
  add column if not exists claimed boolean generated always as (pin_hash is not null) stored;

revoke select on managers from anon, authenticated;

do $cols$
declare
  v_cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols
  from pg_attribute
  where attrelid = 'public.managers'::regclass
    and attnum > 0
    and not attisdropped
    and attname <> 'pin_hash';

  -- Taken back first, so a second run does not leave pin_hash granted from a
  -- column grant some earlier hand made.
  revoke select (pin_hash) on managers from anon, authenticated;
  -- anon keeps the columns too: a signed-out request still sees no rows (the
  -- policy needs a league), but gets an empty answer rather than an error.
  execute format('grant select (%s) on managers to anon, authenticated', v_cols);
end
$cols$;

-- ------------------------------------------------------------ table writes ---
-- The same default grants hand anon and authenticated every privilege on every
-- table. Row-level security is what actually stops a write, and it does — but
-- a column grant such as 0028's `update (read_at) on notices` means nothing
-- while the table-wide UPDATE is still there. So, without changing what any
-- policy allows:
--
--   * anon writes nothing: a signed-out caller has no row it could own;
--   * nobody browser-side truncates, which row-level security does not cover;
--   * authenticated loses each write that no policy on the table permits, so
--     those are refused by name rather than by finding no rows;
--   * notices go back to the read_at-only update 0028 meant.

do $tables$
declare
  t record;
begin
  for t in
    select c.oid::regclass as tbl,
      exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd in ('a', '*')) as can_insert,
      exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd in ('w', '*')) as can_update,
      exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd in ('d', '*')) as can_delete
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
  loop
    execute format('revoke insert, update, delete, truncate on %s from anon', t.tbl);
    execute format('revoke truncate on %s from authenticated', t.tbl);
    if not t.can_insert then execute format('revoke insert on %s from authenticated', t.tbl); end if;
    if not t.can_update then execute format('revoke update on %s from authenticated', t.tbl); end if;
    if not t.can_delete then execute format('revoke delete on %s from authenticated', t.tbl); end if;
  end loop;
end
$tables$;

revoke update on notices from authenticated;
grant update (read_at) on notices to authenticated;

-- --------------------------------------------------------- waiver claims ---

-- A claim is placed with what it asks for. Its status, result and settle time
-- are the database's to set (the defaults, stamp_claim_window, and
-- process_waivers).
revoke insert, update, delete on waiver_claims from anon, authenticated;
grant insert (league_id, manager_id, add_player, drop_player, claim_order)
  on waiver_claims to authenticated;
-- Withdrawing is the one change a manager makes by hand; reordering goes
-- through reorder_claims().
grant update (status, settled_at) on waiver_claims to authenticated;

/**
 * A browser session may withdraw a pending claim and nothing else, and may only
 * place one in its own league.
 *
 * Deliberately not security definer, for the reason guard_trade_acceptance
 * gives in 0010: it has to see the caller's role, so that process_waivers and
 * the service key, which settle claims, are past it.
 */
create or replace function guard_waiver_claim()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;

  if tg_op = 'INSERT' then
    if new.league_id is distinct from (select league_id from managers where id = new.manager_id) then
      raise exception 'A claim is placed in your own league' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.status <> 'pending' or new.status <> 'cancelled' then
    raise exception 'A claim can only be withdrawn while it is pending' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists waiver_claims_guard on waiver_claims;
create trigger waiver_claims_guard
  before insert or update on waiver_claims
  for each row execute function guard_waiver_claim();

-- -------------------------------------------------------- frequent jobs ---

create or replace function private.call_cron_route(route text, schedule text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret text;
begin
  select decrypted_secret into secret
  from vault.decrypted_secrets
  where name = 'pylon_cron_secret'
  limit 1;

  -- A failure, not a warning: pg_cron records a run that returns as
  -- succeeded, and a job that silently does nothing every five minutes is
  -- worse than one that is visibly broken.
  if secret is null then
    raise exception 'pylon_cron_secret is not in Vault; % was not called', route;
  end if;

  perform net.http_get(
    url := 'https://www.pylonn.app' || route,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || secret,
      'x-vercel-cron-schedule', schedule
    ),
    timeout_milliseconds := 60000
  );
end;
$$;

revoke all on function private.call_cron_route(text, text) from public, anon, authenticated;
