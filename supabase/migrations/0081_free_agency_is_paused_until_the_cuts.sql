-- Free agency is paused until the cuts.
--
-- It stayed open once the bracket was drawn. The deadline shut trades in week
-- 14, but a pickup has no deadline, so the best man left on the wire could
-- still be signed the night before a semi-final. The league's rule is that
-- the playoffs are played with the roster you brought, and that nobody signs
-- or drops anyone again until the cut period after them.
--
-- So two things, with two different ends:
--
--   * Free agency — a pickup, a drop, a signing to the reserve, a waiver claim
--     — is paused when the bracket is drawn and stays paused, past the
--     champion and past the season rolling over, until the commissioner opens
--     the cut period. A stored fact rather than one worked out from the
--     bracket, because roll_season clears the bracket.
--   * Trades are closed from the bracket being drawn until there is a
--     champion, deadline or no deadline.
--
-- Moving your own man on or off injured reserve is neither, and is untouched;
-- so are the commissioner's own corrections. Everything done before this runs
-- stands.

alter table leagues add column if not exists free_agency_paused boolean not null default false;

create or replace function free_agency_paused(p_league_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select l.free_agency_paused from leagues l where l.id = p_league_id), false);
$$;

create or replace function playoffs_running(p_league_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
           select 1 from leagues l
             join playoff_seeds s on s.league_id = l.id and s.season = l.season
            where l.id = p_league_id)
     and not exists (
           select 1 from leagues l
             join league_champions c on c.league_id = l.id and c.season = l.season
            where l.id = p_league_id);
$$;

-- --------------------------------------------------------- on, and off again ---

/** The bracket being drawn is what pauses it, however it came to be drawn. */
create or replace function pause_free_agency()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update leagues set free_agency_paused = true
   where id = new.league_id and season = new.season and not free_agency_paused;
  return null;
end;
$$;

drop trigger if exists playoff_seeds_pause on playoff_seeds;
create trigger playoff_seeds_pause after insert on playoff_seeds
  for each row execute function pause_free_agency();

/**
 * A league put back to before its draft has no playoffs behind it, so nothing
 * to wait for. Rolling into a new season also goes back to before a draft, and
 * is told apart by the season changing with it: that one stays paused.
 */
create or replace function unpause_on_reset()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.draft_state = 'pending' and old.draft_state is distinct from 'pending'
     and new.season = old.season then
    new.free_agency_paused := false;
  end if;
  return new;
end;
$$;

drop trigger if exists leagues_unpause_on_reset on leagues;
create trigger leagues_unpause_on_reset before update of draft_state on leagues
  for each row execute function unpause_on_reset();

/** The commissioner opens the cut period, once the season has its champion. */
create or replace function open_cut_period(p_league_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me managers;
begin
  select * into v_me from managers where auth_user_id = auth.uid();
  if v_me.id is null or not v_me.is_commissioner or v_me.league_id <> p_league_id then
    raise exception 'Only the commissioner can open the cut period' using errcode = '42501';
  end if;
  if playoffs_running(p_league_id) then
    raise exception 'The cut period opens after the playoffs' using errcode = '55000';
  end if;

  update leagues set free_agency_paused = false where id = p_league_id and free_agency_paused;
  if not found then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  insert into admin_log (league_id, actor, action, detail)
  values (p_league_id, v_me.id, 'cut_period_opened', '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function free_agency_paused(uuid), playoffs_running(uuid), open_cut_period(uuid) from public, anon;
grant execute on function free_agency_paused(uuid), playoffs_running(uuid), open_cut_period(uuid)
  to authenticated, service_role;
revoke all on function pause_free_agency(), unpause_on_reset() from public, anon, authenticated;

-- 0078's list of what a browser session may call, with those three added. The
-- guards below run as the signed-in manager, so he has to be able to ask.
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
    -- And so do the guards that close trades and free agency.
    'playoffs_running', 'free_agency_paused',
    -- A manager's own moves.
    'accept_trade', 'add_player', 'add_player_to_ir', 'drop_player',
    'reorder_claims', 'set_injured_reserve', 'make_pick', 'set_draft_queue',
    'subscribe_push', 'forget_push', 'read_notices', 'see_recap',
    'touch_presence', 'claim_intro_video_cleanup',
    -- Reads.
    'waiver_day', 'waiver_window_close', 'playoff_field', 'seeding',
    'season_points_for', 'ir_eligible',
    -- The commissioner's desk. Each refuses anyone else.
    'open_cut_period', 'advance_week', 'set_injury_override', 'set_team_count',
    'commissioner_rebuild_board', 'commissioner_generate_schedule',
    'commissioner_move_player', 'roll_season', 'clear_pin', 'set_division',
    'set_dues_paid', 'set_draft_order', 'reset_draft', 'release_franchise',
    'reset_league', 'start_lottery', 'nudge_clock', 'set_draft_state',
    'publish_pylon_report', 'unpublish_pylon_report',
    'publish_pylon_draft_board', 'unpublish_pylon_draft_board'
  ]::text[];
$$;

revoke all on function private.browser_rpcs() from public, anon, authenticated;

-- ------------------------------------------------- adds, drops, the reserve ---

/** add_player, drop_player and add_player_to_ir all ask this first. */
create or replace function move_block(p_league_id uuid, p_player text, p_verb text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_player is null then null
    when free_agency_paused(p_league_id) then 'Free agency is paused until the cut period'
    when not player_has_played(p_league_id, p_player) then null
    else p_player || ' has already played this week — he cannot be ' || p_verb
         || ' until the week turns over.'
  end;
$$;

-- ---------------------------------------------------------------- waivers ---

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
    if free_agency_paused(new.league_id) then
      raise exception 'Free agency is paused until the cut period' using errcode = '55000';
    end if;
    return new;
  end if;

  if old.status <> 'pending' or new.status <> 'cancelled' then
    raise exception 'A claim can only be withdrawn while it is pending' using errcode = '42501';
  end if;

  return new;
end;
$$;

/**
 * A claim that wins puts its man on a roster by this insert, inside
 * process_waivers, which writes whatever this raises down as the reason the
 * claim was lost. Only a waiver win is stopped here: the commissioner putting
 * a roster right, and the draft, write other kinds.
 */
create or replace function guard_paused_waiver_win()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.acquired = 'waiver' and free_agency_paused(new.league_id) then
    raise exception 'Free agency is paused until the cut period' using errcode = '55000';
  end if;
  return new;
end;
$$;

drop trigger if exists roster_slots_paused on roster_slots;
create trigger roster_slots_paused before insert on roster_slots
  for each row execute function guard_paused_waiver_win();

-- ----------------------------------------------------------------- trades ---

create or replace function guard_trade_deadline()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_deadline int;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;

  if playoffs_running(new.league_id) then
    raise exception 'Trades are closed for the playoffs' using errcode = '55000';
  end if;

  v_deadline := trade_deadline_week(new.league_id);
  if v_deadline > 0 and current_week(new.league_id) > v_deadline then
    raise exception 'The trade deadline passed in week %', v_deadline
      using errcode = '55000';
  end if;

  return new;
end;
$$;

/**
 * An offer made in time and accepted in the playoffs. A trade already agreed
 * and waiting for the week to turn over is a different thing: it was done
 * before they started, so it still goes through.
 */
create or replace function guard_playoff_trade()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('executed', 'scheduled')
     and old.status not in ('executed', 'scheduled')
     and playoffs_running(new.league_id) then
    raise exception 'Trades are closed for the playoffs' using errcode = '55000';
  end if;
  return new;
end;
$$;

drop trigger if exists trades_playoffs on trades;
create trigger trades_playoffs before update on trades
  for each row execute function guard_playoff_trade();

revoke all on function guard_paused_waiver_win(), guard_playoff_trade() from public, anon, authenticated;

-- ------------------------------------------------------- the league as it is ---

-- A league already in its playoffs is paused from now. What was signed before
-- this stands.
update leagues l set free_agency_paused = true
 where exists (select 1 from playoff_seeds s where s.league_id = l.id and s.season = l.season);
