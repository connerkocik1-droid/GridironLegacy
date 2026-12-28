-- The playoffs are played with the roster you brought.
--
-- Free agency stayed open once the bracket was drawn. The trade deadline shut
-- trades in week 14, but a pickup has no deadline, so a manager could still
-- sign the best man left on the wire the night before a semi-final. Six moves
-- went through that way in the first two rounds of 2026.
--
-- From the moment the bracket is drawn until there is a champion:
--
--   * nobody is picked up, dropped, or signed to the reserve,
--   * no waiver claim is placed, and one still pending is lost with a reason,
--   * no trade is offered or goes through, deadline or no deadline.
--
-- Moving your own man on or off injured reserve is not a transaction and is
-- untouched, and so are the commissioner's own corrections.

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

-- The trigger guards below run as the signed-in manager, so he has to be
-- able to ask. It answers yes or no about a bracket he can already see.
revoke all on function playoffs_running(uuid) from public, anon;
grant execute on function playoffs_running(uuid) to authenticated, service_role;

-- 0078's list of what a browser session may call, with that one added.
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
    -- And so do the guards that lock the rosters for the playoffs.
    'playoffs_running',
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
    when playoffs_running(p_league_id) then 'Rosters are locked for the playoffs'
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
    if playoffs_running(new.league_id) then
      raise exception 'Rosters are locked for the playoffs' using errcode = '55000';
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
 * a roster right writes other kinds.
 */
create or replace function guard_playoff_waiver_win()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.acquired = 'waiver' and playoffs_running(new.league_id) then
    raise exception 'Rosters are locked for the playoffs' using errcode = '55000';
  end if;
  return new;
end;
$$;

drop trigger if exists roster_slots_playoffs on roster_slots;
create trigger roster_slots_playoffs before insert on roster_slots
  for each row execute function guard_playoff_waiver_win();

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
 * before the lock, so it still goes through.
 */
create or replace function guard_playoff_trade()
returns trigger
language plpgsql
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

revoke all on function guard_playoff_waiver_win() from public, anon;
revoke all on function guard_playoff_trade() from public, anon;
