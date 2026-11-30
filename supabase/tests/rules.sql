-- Behaviour tests for the rules that live in the database.
--
-- These cover the things that would quietly corrupt a league: a player drafted
-- twice, a trade that half-applies, a commissioner deleting a franchise
-- somebody already claimed. Run them with scripts/test-db.sh.
--
-- Each check prints PASS or FAIL. Any FAIL is a bug.

\set ON_ERROR_STOP off
\pset pager off
\pset tuples_only on
\pset format unaligned

\o /dev/null

create or replace function expect(p_label text, p_got anyelement, p_want anyelement)
returns text language plpgsql as $$
begin
  if p_got is not distinct from p_want then return format('PASS  %s', p_label); end if;
  return format('FAIL  %s — got [%s], want [%s]', p_label, p_got, p_want);
end;
$$;

-- Runs a statement and returns the error it raised, or null if it succeeded.
-- Lets a test assert that something is refused, and why.
create or replace function refuses(p_sql text)
returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;

create or replace function signin(p_uid uuid) returns void language sql as $$
  select set_config('test.uid', p_uid::text, false);
  select null::void;
$$;

\set L  '99999999-0000-0000-0000-000000000001'
\set U1 'aaaa0000-0000-0000-0000-000000000001'
\set U2 'aaaa0000-0000-0000-0000-000000000002'
\set T1 'cccc0000-0000-0000-0000-000000000001'
\set T2 'cccc0000-0000-0000-0000-000000000002'

insert into leagues (id, name, season, commissioner_slot, settings, draft_state)
values (:'L', 'Rules', 2026, 'AAA', '{"rounds": 2, "pickSeconds": 90}'::jsonb, 'pending');

insert into auth.users (id) values (:'U1'), (:'U2');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'L', 'AAA', 'One', 'Alpha', true,  :'U1'),
  (:'L', 'BBB', 'Two', 'Bravo', false, :'U2');

select signin(:'U1');
select rebuild_draft_board(:'L');
\o

\echo ''
\echo '--- draft board ---'

select expect('board is teams x rounds',
  (select count(*)::int from draft_picks where league_id = :'L'), 4);

select expect('round 1 runs forward',
  (select string_agg(m.slot, ',' order by p.overall) from draft_picks p
     join managers m on m.id = p.manager_id
    where p.league_id = :'L' and p.round = 1), 'AAA,BBB');

select expect('round 2 snakes back',
  (select string_agg(m.slot, ',' order by p.overall) from draft_picks p
     join managers m on m.id = p.manager_id
    where p.league_id = :'L' and p.round = 2), 'BBB,AAA');

\echo ''
\echo '--- drafting ---'

\o /dev/null
update leagues set draft_state = 'running', pick_started_at = now() where id = :'L';
select make_pick(:'L', 'Player One');
\o

select expect('a pick lands on the roster',
  (select lineup_slot from roster_slots where league_id = :'L' and player_name = 'Player One'),
  'BENCH');

select expect('picking out of turn is refused',
  refuses(format('select make_pick(%L, %L)', :'L', 'Player Two')), 'It is not your pick');

\o /dev/null
select signin(:'U2');
\o

select expect('a rostered player cannot be drafted again',
  refuses(format('select make_pick(%L, %L)', :'L', 'Player One')),
  'That player is already rostered');

select expect('a manager cannot pick for someone else',
  refuses(format(
    'select make_pick(%L, %L, (select id from managers where league_id = %L and slot = ''AAA''))',
    :'L', 'Player Nine', :'L')),
  'Only the commissioner can pick for another manager');

\echo ''
\echo '--- trades ---'

\o /dev/null
select make_pick(:'L', 'Player Two');

insert into trades (id, league_id, from_manager, to_manager, offer, status, from_accepted, to_accepted)
values (:'T1', :'L',
  (select id from managers where league_id = :'L' and slot = 'AAA'),
  (select id from managers where league_id = :'L' and slot = 'BBB'),
  '{"give": ["Player One"], "get": ["Player Two"]}'::jsonb, 'agreed', true, true);

select execute_trade(:'T1');
\o

select expect('the traded player changed hands',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'L' and r.player_name = 'Player One'), 'BBB');

select expect('the return leg changed hands too',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'L' and r.player_name = 'Player Two'), 'AAA');

select expect('a traded player is marked as acquired by trade',
  (select acquired from roster_slots where league_id = :'L' and player_name = 'Player One'),
  'trade');

select expect('a trade cannot be executed twice',
  refuses(format('select execute_trade(%L)', :'T1')),
  'This trade has already been executed');

-- A trade written against rosters that have since changed must move nothing
-- at all, rather than applying the half that still lines up.
\o /dev/null
insert into trades (id, league_id, from_manager, to_manager, offer, status, from_accepted, to_accepted)
values (:'T2', :'L',
  (select id from managers where league_id = :'L' and slot = 'AAA'),
  (select id from managers where league_id = :'L' and slot = 'BBB'),
  '{"give": ["Player One", "Player Two"], "get": []}'::jsonb, 'agreed', true, true);
\o

select expect('a stale trade is refused',
  refuses(format('select execute_trade(%L)', :'T2')),
  'A player in this offer is no longer on the proposing roster');

select expect('the stale trade moved nothing',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'L' and r.player_name = 'Player Two'), 'AAA');

\o /dev/null
update trades set offer = '{"give": ["Player Two"], "get": []}'::jsonb where id = :'T2';
\o

select expect('changing the terms voids both acceptances',
  (select from_accepted or to_accepted from trades where id = :'T2'), false);

select expect('an unaccepted trade cannot execute',
  refuses(format('select execute_trade(%L)', :'T2')),
  'Both managers must accept first');

\echo ''
\echo '--- league size ---'

\o /dev/null
select signin(:'U1');
-- Clear the board so resizing is allowed again.
update draft_picks set player_name = null where league_id = :'L';
delete from roster_slots where league_id = :'L';
select set_team_count(:'L', 5);
\o

select expect('growing adds franchises',
  (select count(*)::int from managers where league_id = :'L'), 5);

select expect('new franchises are open and unclaimed',
  (select bool_and(pin_hash is null and name = 'Open') from managers
    where league_id = :'L' and slot like 'T%'), true);

select expect('the board is rebuilt to the new size',
  (select count(*)::int from draft_picks where league_id = :'L'), 10);

\o /dev/null
update managers set pin_hash = 'x' where league_id = :'L' and slot = 'T05';
\o

-- Named by slot, because every open seat is called the same thing and the
-- point of the message is to say which ones are in the way.
select expect('a claimed franchise cannot be removed',
  refuses(format('select set_team_count(%L, 4)', :'L')),
  'These franchises are claimed or hold players: T05 · Open Team');

select expect('the claimed franchise survived',
  (select count(*)::int from managers where league_id = :'L'), 5);

\o /dev/null
update managers set pin_hash = null where league_id = :'L' and slot = 'T05';
select set_team_count(:'L', 3);
\o

select expect('unclaimed franchises can be removed',
  (select count(*)::int from managers where league_id = :'L'), 3);

select expect('a non-commissioner cannot resize',
  (select refuses(format('select set_team_count(%L, 6)', :'L'))
     from (select signin(:'U2')) _),
  'Only the commissioner can change the league size');

\o /dev/null
select signin(:'U1');
\o

select expect('a league smaller than two is refused',
  refuses(format('select set_team_count(%L, 1)', :'L')),
  'A league runs from 2 to 16 franchises');

select expect('a league larger than sixteen is refused',
  refuses(format('select set_team_count(%L, 17)', :'L')),
  'A league runs from 2 to 16 franchises');

\o /dev/null
update leagues set draft_state = 'running' where id = :'L';
update draft_picks set player_name = 'Taken' where league_id = :'L' and overall = 1;
\o

select expect('the size is fixed once the draft starts',
  refuses(format('select set_team_count(%L, 6)', :'L')),
  'The draft has already started — the league size is fixed now');

select expect('the board cannot be rebuilt mid-draft',
  refuses(format('select rebuild_draft_board(%L)', :'L')) like 'The draft has already started%',
  true);

\echo ''
\echo '--- PIN reset ---'

\o /dev/null
update draft_picks set player_name = null where league_id = :'L';
update managers set pin_hash = 'hashed' where league_id = :'L' and slot = 'BBB';
\o

select expect('a manager cannot clear another PIN',
  (select refuses(format(
     'select clear_pin((select id from managers where league_id = %L and slot = ''AAA''))', :'L'))
     from (select signin(:'U2')) _),
  'Only the commissioner can reset a PIN');

\o /dev/null
select signin(:'U1');
select clear_pin((select id from managers where league_id = :'L' and slot = 'BBB'));
\o

select expect('the commissioner clears a PIN',
  (select pin_hash from managers where league_id = :'L' and slot = 'BBB'), null::text);

\echo ''

\echo ''
\echo '--- waivers ---'

\o /dev/null
\set W '99999999-0000-0000-0000-000000000002'
\set W1 'bbbb0000-0000-0000-0000-000000000001'
\set W2 'bbbb0000-0000-0000-0000-000000000002'
\set W3 'bbbb0000-0000-0000-0000-000000000003'

-- A small league: capacity is 2 starters + 1 bench = 3.
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'W', 'Waivers', 2026, 'AAA',
        '{"starters": {"QB": 1, "RB": 1}, "bench": 1, "rounds": 1}'::jsonb);

insert into auth.users (id) values (:'W1'), (:'W2'), (:'W3');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id, waiver_priority) values
  (:'W', 'AAA', 'A', 'Alpha',   true,  :'W1', 1),
  (:'W', 'BBB', 'B', 'Bravo',   false, :'W2', 2),
  (:'W', 'CCC', 'C', 'Charlie', false, :'W3', 3);
\o

select expect('capacity is starters plus bench',
  roster_capacity('{"starters": {"QB": 1, "RB": 1}, "bench": 1}'::jsonb), 3);

-- All three want the same player; Alpha has the best priority.
\o /dev/null
insert into waiver_claims (league_id, manager_id, add_player) values
  (:'W', (select id from managers where league_id = :'W' and slot = 'AAA'), 'Star Player'),
  (:'W', (select id from managers where league_id = :'W' and slot = 'BBB'), 'Star Player'),
  (:'W', (select id from managers where league_id = :'W' and slot = 'CCC'), 'Star Player');
select process_waivers(:'W');
\o

select expect('exactly one manager gets the contested player',
  (select count(*)::int from roster_slots where league_id = :'W' and player_name = 'Star Player'), 1);

select expect('the best priority wins it',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'W' and r.player_name = 'Star Player'), 'AAA');

select expect('the losers are told why',
  (select count(*)::int from waiver_claims
    where league_id = :'W' and status = 'lost' and reason like '%already rostered%'), 2);

select expect('winning sends you to the back of the queue',
  (select waiver_priority from managers where league_id = :'W' and slot = 'AAA'), 3);

select expect('everyone below moves up',
  (select string_agg(slot, ',' order by waiver_priority) from managers where league_id = :'W'),
  'BBB,CCC,AAA');

-- A second round: Bravo now has priority, and rolling order must hold.
\o /dev/null
insert into waiver_claims (league_id, manager_id, add_player) values
  (:'W', (select id from managers where league_id = :'W' and slot = 'BBB'), 'Second Player'),
  (:'W', (select id from managers where league_id = :'W' and slot = 'CCC'), 'Second Player');
select process_waivers(:'W');
\o

select expect('the new best priority wins the next one',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'W' and r.player_name = 'Second Player'), 'BBB');

select expect('priority rolls again',
  (select string_agg(slot, ',' order by waiver_priority) from managers where league_id = :'W'),
  'CCC,AAA,BBB');

-- Roster capacity.
\o /dev/null
select signin(:'W3');
select add_player(:'W', 'Filler One');
select add_player(:'W', 'Filler Two');
select add_player(:'W', 'Filler Three');
\o

select expect('a roster fills to capacity',
  roster_count((select id from managers where league_id = :'W' and slot = 'CCC')), 3);

select expect('a full roster refuses another add',
  refuses(format('select add_player(%L, %L)', :'W', 'One Too Many')) like '%roster is full%',
  true);

select expect('the refused add did not land',
  (select count(*)::int from roster_slots where league_id = :'W' and player_name = 'One Too Many'), 0);

select expect('adding with a drop makes room',
  (select (add_player(:'W', 'Swapped In', 'Filler One') ->> 'ok')::boolean), true);

select expect('the dropped player is gone',
  (select count(*)::int from roster_slots where league_id = :'W' and player_name = 'Filler One'), 0);

select expect('dropping someone you do not hold is refused',
  refuses(format('select drop_player(%L, %L)', :'W', 'Not Yours')) like '%do not hold%', true);

select expect('a rostered player cannot be added by someone else',
  refuses(format('select add_player(%L, %L)', :'W', 'Star Player')) like '%already rostered%', true);

-- IR does not count against capacity — for a player who belongs in it. Since
-- 0046 that is a fact about the injury report rather than about the slot, so
-- the report has to say so.
\o /dev/null
insert into nfl_players (name, team, position, injury_status)
values ('Filler Two', 'CHI', 'RB', 'ir')
    on conflict (name) do update set injury_status = 'ir';

update roster_slots set lineup_slot = 'IR'
 where league_id = :'W' and player_name = 'Filler Two';
\o

select expect('IR sits outside the roster count',
  roster_count((select id from managers where league_id = :'W' and slot = 'CCC')), 2);

select expect('so an add is allowed again',
  (select (add_player(:'W', 'Back In', null) ->> 'ok')::boolean), true);

select expect('every move is logged',
  (select count(*)::int > 0 from transactions where league_id = :'W' and kind = 'waiver'), true);

\echo ''
\echo '--- the claim day, and the order it settles in ---'

-- The claim window opens when a week is locked and stays open 24 hours (0068;
-- it was a calendar Tuesday in 0061), the order is taken from the week that
-- just ended, and a claim waits for the window to close. The window is opened
-- and closed here by moving when week 1 was locked.

\o /dev/null
\set D '99999999-0000-0000-0000-000000000031'
\set D1 'dddd1000-0000-0000-0000-000000000001'
\set D2 'dddd1000-0000-0000-0000-000000000002'
\set D3 'dddd1000-0000-0000-0000-000000000003'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'D', 'Claim Day', 2026, 'AAA',
        '{"starters": {"QB": 1, "RB": 1}, "bench": 3, "rounds": 1}'::jsonb);

insert into auth.users (id) values (:'D1'), (:'D2'), (:'D3');

-- Seeded deliberately backwards: 1 is the best priority, and Alpha holds it
-- while being the team that scored most. A correct reseed inverts this.
insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id, waiver_priority) values
  (:'D', 'AAA', 'A', 'Alpha',   true,  :'D1', 1),
  (:'D', 'BBB', 'B', 'Bravo',   false, :'D2', 2),
  (:'D', 'CCC', 'C', 'Charlie', false, :'D3', 3);

-- Week 1 is graded and week 2 is being played, so current_week is 2 and the
-- week that just ended is 1. Charlie was worst, Alpha best.
insert into matchups (league_id, week, home_manager, away_manager, home_points, away_points, final) values
  (:'D', 1,
   (select id from managers where league_id = :'D' and slot = 'AAA'),
   (select id from managers where league_id = :'D' and slot = 'BBB'),
   120.5, 95.25, true),
  (:'D', 2,
   (select id from managers where league_id = :'D' and slot = 'AAA'),
   (select id from managers where league_id = :'D' and slot = 'CCC'),
   0, 0, false);
-- Charlie played nobody in week 1, so his week is a bye at 40.
insert into matchups (league_id, week, home_manager, away_manager, home_points, away_points, final) values
  (:'D', 1,
   (select id from managers where league_id = :'D' and slot = 'CCC'),
   null, 40.0, null, true);
\o

select expect('the week just ended is the one before the one being played',
  current_week(:'D') - 1, 1);

select expect('and the scores are read off it',
  (select round(points, 1) from week_points(:'D', 1) wp
    join managers m on m.id = wp.manager_id where m.slot = 'AAA'), 120.5);

\o /dev/null
select seed_waiver_priority(:'D', 1);
\o

select expect('the order is last week upside down',
  (select string_agg(slot, ',' order by waiver_priority) from managers where league_id = :'D'),
  'CCC,BBB,AAA');

select expect('and the league remembers which week it came from',
  (select waiver_priority_week from leagues where id = :'D'), 1);

-- Week one of a season has nothing to order anybody by, and must not shuffle
-- a league into an order that means nothing.
\o /dev/null
update managers set waiver_priority = case slot when 'AAA' then 1 when 'BBB' then 2 else 3 end
 where league_id = :'D';
\o
select expect('a week nobody scored in does not reorder anything',
  seed_waiver_priority(:'D', 99), 0);
select expect('so the order it had is the order it keeps',
  (select string_agg(slot, ',' order by waiver_priority) from managers where league_id = :'D'),
  'AAA,BBB,CCC');

-- ---- the claim window itself ----

-- Week 1 was locked an hour ago, so the window is open. (The harness gives
-- every test league no window unless it asks for one; this one asks.)
\o /dev/null
update leagues set settings = settings || '{"waiverDay": 2}'::jsonb where id = :'D';
update matchups set graded_at = now() - interval '1 hour' where league_id = :'D' and final;
select signin(:'D1');
\o

select expect('the window opens when the week is locked', waiver_day(:'D'), true);
select expect('and closes 24 hours after it',
  waiver_window_close(:'D') = week_closed_at(:'D') + interval '24 hours', true);

select expect('so an add is refused',
  refuses(format('select add_player(%L, %L)', :'D', 'Wire Target')) like '%claim%', true);

select expect('and nobody landed on a roster',
  (select count(*)::int from roster_slots where league_id = :'D' and player_name = 'Wire Target'), 0);

select expect('the reserve is not a way round it',
  refuses(format('select add_player_to_ir(%L, %L)', :'D', 'Wire Target')) is not null, true);

-- A claim placed today is stamped with the end of today and must not settle
-- before then, however often the run happens in the meantime.
\o /dev/null
insert into waiver_claims (league_id, manager_id, add_player) values
  (:'D', (select id from managers where league_id = :'D' and slot = 'CCC'), 'Wire Target');
\o

select expect('a claim placed in the window settles when it closes',
  (select settles_at > now() and settles_at < now() + interval '1 day'
     from waiver_claims where league_id = :'D' and add_player = 'Wire Target'), true);

\o /dev/null
select process_waivers(:'D');
\o

select expect('so a run during the day judges nothing',
  (select status from waiver_claims where league_id = :'D' and add_player = 'Wire Target'),
  'pending');

-- The day ends. The run after it settles the claim.
\o /dev/null
update waiver_claims set settles_at = now() - interval '1 minute'
 where league_id = :'D' and add_player = 'Wire Target';
select process_waivers(:'D');
\o

select expect('and the run after it does',
  (select status from waiver_claims where league_id = :'D' and add_player = 'Wire Target'),
  'won');

select expect('the player is on the claiming roster',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'D' and r.player_name = 'Wire Target'), 'CCC');

-- Outside the window, the league behaves exactly as it did before any of this.
\o /dev/null
update matchups set graded_at = now() - interval '25 hours' where league_id = :'D' and final;
\o

select expect('a day after the lock, the window has closed', waiver_day(:'D'), false);

select expect('so an add lands on the spot again',
  (select (add_player(:'D', 'Ordinary Signing', null) ->> 'ok')::boolean), true);

-- Placed now, off the claim day, so there is no window for it to wait for and
-- it is judged the moment its player is free — which is what every claim did
-- before this migration existed.
\o /dev/null
insert into waiver_claims (league_id, manager_id, add_player) values
  (:'D', (select id from managers where league_id = :'D' and slot = 'BBB'), 'Later Target');
\o

select expect('a claim placed outside the window has none to wait for',
  (select settles_at is null from waiver_claims
    where league_id = :'D' and add_player = 'Later Target'), true);

\o /dev/null
select process_waivers(:'D');
\o

select expect('so the very next run judges it',
  (select status from waiver_claims
    where league_id = :'D' and add_player = 'Later Target'), 'won');

-- A league can switch the claim day off entirely.
\o /dev/null
update leagues set settings = settings || '{"waiverDay": -1}'::jsonb where id = :'D';
\o
select expect('a league with no claim day never has one', waiver_day(:'D'), false);

-- ---- the gap between the window closing and the run ----

-- The claim day is not over when the clock says so: it is over when the run
-- has settled what the day collected, and the run comes round on its own
-- schedule. In between, waiver_day is already false — so without this the day
-- leaks at the far end and the player half the league queued for goes to
-- whoever is awake at one in the morning.
\o /dev/null
update leagues set settings = settings || '{"waiverDay": 2}'::jsonb where id = :'D';
update matchups set graded_at = now() - interval '1 hour' where league_id = :'D' and final;
insert into waiver_claims (league_id, manager_id, add_player) values
  (:'D', (select id from managers where league_id = :'D' and slot = 'BBB'), 'Spoken For');
-- The day ends, but nothing has run yet.
update leagues set settings = settings || '{"waiverDay": -1}'::jsonb where id = :'D';
update waiver_claims set settles_at = now() - interval '1 minute'
 where league_id = :'D' and add_player = 'Spoken For';
select signin(:'D1');
\o

select expect('the day is over', waiver_day(:'D'), false);

select expect('but a player with claims waiting cannot be added out from under them',
  refuses(format('select add_player(%L, %L)', :'D', 'Spoken For')) like '%waiting to be settled%',
  true);

select expect('nor signed into the reserve',
  refuses(format('select add_player_to_ir(%L, %L)', :'D', 'Spoken For')) is not null, true);

\o /dev/null
select process_waivers(:'D');
\o

select expect('the run gives him to the manager who claimed him',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'D' and r.player_name = 'Spoken For'), 'BBB');

-- ---- a manager's own order across their claims ----

-- claim_order has been honoured by the run since the beginning and set by
-- nothing, so every claim sat at 1 and the tie-break decided which of a
-- manager's own claims was tried first.
\o /dev/null
update leagues set settings = settings || '{"waiverDay": -1}'::jsonb where id = :'D';
insert into waiver_claims (league_id, manager_id, add_player) values
  (:'D', (select id from managers where league_id = :'D' and slot = 'AAA'), 'First Choice'),
  (:'D', (select id from managers where league_id = :'D' and slot = 'AAA'), 'Second Choice');
select signin(:'D1');
select reorder_claims(:'D', array[
  (select id from waiver_claims where league_id = :'D' and add_player = 'Second Choice'),
  (select id from waiver_claims where league_id = :'D' and add_player = 'First Choice')
]);
\o

select expect('the claim a manager ranked first is tried first',
  (select add_player from waiver_claims
    where league_id = :'D' and status = 'pending'
      and manager_id = (select id from managers where league_id = :'D' and slot = 'AAA')
    order by claim_order limit 1), 'Second Choice');

-- And it is theirs alone to set.
\o /dev/null
select signin(:'D2');
\o
select expect('a manager cannot reorder somebody else''s claims',
  reorder_claims(:'D', array[
    (select id from waiver_claims where league_id = :'D' and add_player = 'First Choice')
  ]), 0);

select expect('so the order the owner set still stands',
  (select add_player from waiver_claims
    where league_id = :'D' and status = 'pending'
      and manager_id = (select id from managers where league_id = :'D' and slot = 'AAA')
    order by claim_order limit 1), 'Second Choice');

\echo ''
\echo '--- the waiver wire ---'

\o /dev/null
\set X '99999999-0000-0000-0000-000000000018'
\set X1 'eeee9000-0000-0000-0000-000000000001'
\set X2 'eeee9000-0000-0000-0000-000000000002'
\set X3 'eeee9000-0000-0000-0000-000000000003'

-- Capacity 3 again: 2 starters and a bench spot.
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'X', 'Wire', 2026, 'AAA',
        '{"starters": {"QB": 1, "RB": 1}, "bench": 1, "rounds": 1}'::jsonb);

insert into auth.users (id) values (:'X1'), (:'X2'), (:'X3');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id, waiver_priority) values
  (:'X', 'AAA', 'A', 'Alpha',   true,  :'X1', 1),
  (:'X', 'BBB', 'B', 'Bravo',   false, :'X2', 2),
  (:'X', 'CCC', 'C', 'Charlie', false, :'X3', 3);

select signin(:'X2');
\o

select expect('a player nobody dropped is a free agent, added on the spot',
  (select (add_player(:'X', 'Wire Guy') ->> 'ok')::boolean), true);

select expect('dropping him reports when he clears',
  (select (drop_player(:'X', 'Wire Guy') ->> 'clearsAt') is not null), true);

select expect('and he is on the wire, not back on the shelf',
  on_waivers(:'X', 'Wire Guy'), true);

select expect('with a clearing time in the future',
  (select clears_at > now() from waiver_wire where league_id = :'X' and player_name = 'Wire Guy'),
  true);

select expect('he has left the roster all the same',
  (select count(*)::int from roster_slots where league_id = :'X' and player_name = 'Wire Guy'), 0);

\o /dev/null
select signin(:'X3');
\o

select expect('nobody can simply take a player off the wire',
  refuses(format('select add_player(%L, %L)', :'X', 'Wire Guy')) like '%on waivers%', true);

select expect('so he is still nobody''s',
  (select count(*)::int from roster_slots where league_id = :'X' and player_name = 'Wire Guy'), 0);

-- Alpha and Charlie both want him. Alpha has the better priority.
\o /dev/null
insert into waiver_claims (league_id, manager_id, add_player) values
  (:'X', (select id from managers where league_id = :'X' and slot = 'AAA'), 'Wire Guy'),
  (:'X', (select id from managers where league_id = :'X' and slot = 'CCC'), 'Wire Guy');
select process_waivers(:'X');
\o

select expect('a run before his time is up settles nothing',
  (select count(*)::int from waiver_claims
    where league_id = :'X' and add_player = 'Wire Guy' and status = 'pending'), 2);

select expect('and does not release him either',
  on_waivers(:'X', 'Wire Guy'), true);

-- His waiver period elapses.
\o /dev/null
update waiver_wire set clears_at = now() - interval '1 minute'
 where league_id = :'X' and player_name = 'Wire Guy';
select process_waivers(:'X');
\o

select expect('the next run gives him to the best priority',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'X' and r.player_name = 'Wire Guy'), 'AAA');

select expect('the other claim is told why it lost',
  (select count(*)::int from waiver_claims
    where league_id = :'X' and add_player = 'Wire Guy'
      and status = 'lost' and reason like '%already rostered%'), 1);

select expect('a player who has been won is off the wire',
  on_waivers(:'X', 'Wire Guy'), false);

select expect('and winning still sends you to the back',
  (select string_agg(slot, ',' order by waiver_priority) from managers where league_id = :'X'),
  'BBB,CCC,AAA');

-- Nobody wants him the second time.
\o /dev/null
select signin(:'X1');
select drop_player(:'X', 'Wire Guy');
select process_waivers(:'X');
\o

select expect('an unclaimed player is not released early',
  on_waivers(:'X', 'Wire Guy'), true);

\o /dev/null
update waiver_wire set clears_at = now() - interval '1 minute'
 where league_id = :'X' and player_name = 'Wire Guy';
select process_waivers(:'X');
\o

select expect('but the run past his time lets him go',
  on_waivers(:'X', 'Wire Guy'), false);

\o /dev/null
select signin(:'X3');
\o

select expect('and then anybody may have him',
  (select (add_player(:'X', 'Wire Guy') ->> 'ok')::boolean), true);

-- Charlie fills up, then claims somebody while dropping to make room. The
-- player he drops must not be handed to the league in the same run.
\o /dev/null
select add_player(:'X', 'Spare One');
select add_player(:'X', 'Spare Two');
insert into waiver_claims (league_id, manager_id, add_player, drop_player) values
  (:'X', (select id from managers where league_id = :'X' and slot = 'CCC'), 'Fresh Face', 'Spare One');
select process_waivers(:'X');
\o

select expect('a claim on a free agent is settled by the same run',
  (select count(*)::int from roster_slots
    where league_id = :'X' and player_name = 'Fresh Face'), 1);

select expect('the player dropped to make room goes on the wire',
  on_waivers(:'X', 'Spare One'), true);

select expect('and the run that put him there does not also release him',
  (select clears_at > now() from waiver_wire where league_id = :'X' and player_name = 'Spare One'),
  true);

-- Re-dropping restarts the clock rather than failing.
\o /dev/null
select signin(:'X2');
select add_player(:'X', 'Boomerang');
select drop_player(:'X', 'Boomerang');
update waiver_wire set clears_at = now() - interval '1 minute'
 where league_id = :'X' and player_name = 'Boomerang';
select process_waivers(:'X');
select add_player(:'X', 'Boomerang');
select drop_player(:'X', 'Boomerang');
\o

select expect('a player dropped twice starts his period over',
  (select clears_at > now() from waiver_wire where league_id = :'X' and player_name = 'Boomerang'),
  true);

-- An open league has no wire at all.
\o /dev/null
update leagues set settings = settings || '{"waiverMode": "open"}'::jsonb where id = :'X';
select add_player(:'X', 'Open Season');
select drop_player(:'X', 'Open Season');
\o

select expect('an open league drops straight back to free agency',
  on_waivers(:'X', 'Open Season'), false);

select expect('so the next manager may take him at once',
  (select (add_player(:'X', 'Open Season') ->> 'ok')::boolean), true);

-- A league that runs everything through waivers has no open market.
\o /dev/null
update leagues set settings = settings || '{"waiverMode": "all"}'::jsonb where id = :'X';
\o

select expect('a claims-only league refuses an open-market add',
  refuses(format('select add_player(%L, %L)', :'X', 'Anybody At All'))
    like '%goes through waivers%', true);

\o /dev/null
update leagues set settings = settings || '{"waiverMode": "waivers"}'::jsonb where id = :'X';
select signin(:'X1');
select reset_draft(:'X');
\o

select expect('resetting the draft clears the wire with the rosters',
  (select count(*)::int from waiver_wire where league_id = :'X'), 0);

select expect('the waiver period is floored at a day',
  waiver_days(:'X'), 1);

\o /dev/null
update leagues set settings = settings || '{"waiverDays": 3}'::jsonb where id = :'X';
\o

select expect('but a league may make it longer', waiver_days(:'X'), 3);

\echo ''
\echo '--- the trade deadline, and the record a trade leaves ---'

\o /dev/null
\set D  '99999999-0000-0000-0000-000000000019'
\set D1 'ddd90000-0000-0000-0000-000000000001'
\set D2 'ddd90000-0000-0000-0000-000000000002'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'D', 'Deadline', 2026, 'AAA',
        '{"starters": {"QB": 1}, "bench": 4, "regularWeeks": 13, "rounds": 1}'::jsonb);

insert into auth.users (id) values (:'D1'), (:'D2');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'D', 'AAA', 'A', 'Alpha', true,  :'D1'),
  (:'D', 'BBB', 'B', 'Bravo', false, :'D2');

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'D', id, 'Alpha Star', 'BENCH' from managers where league_id = :'D' and slot = 'AAA';
insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'D', id, 'Bravo Star', 'BENCH' from managers where league_id = :'D' and slot = 'BBB';

-- A season played up to week four.
insert into matchups (league_id, week, home_manager, away_manager, final)
select :'D', w,
       (select id from managers where league_id = :'D' and slot = 'AAA'),
       (select id from managers where league_id = :'D' and slot = 'BBB'),
       w < 4
  from generate_series(1, 13) w;
\o

select expect('the week is the first one still to be played', current_week(:'D'), 4);

select expect('the deadline defaults to two weeks short of the end',
  trade_deadline_week(:'D'), 11);

-- A straight swap, both sides agreed, comfortably inside the deadline.
\o /dev/null
insert into trades (id, league_id, from_manager, to_manager, offer,
                    status, from_accepted, to_accepted)
select 'ddd90000-0000-0000-0000-0000000000a1', :'D',
       (select id from managers where league_id = :'D' and slot = 'AAA'),
       (select id from managers where league_id = :'D' and slot = 'BBB'),
       '{"give": ["Alpha Star"], "get": ["Bravo Star"]}'::jsonb, 'agreed', true, true;
select signin(:'D1');
select execute_trade('ddd90000-0000-0000-0000-0000000000a1');
\o

select expect('a trade inside the deadline goes through',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'D' and r.player_name = 'Alpha Star'), 'BBB');

select expect('and both players are written into the record',
  (select count(*)::int from transactions
    where league_id = :'D' and kind = 'trade'), 2);

select expect('filed under whoever received each one',
  (select m.slot from transactions t join managers m on m.id = t.manager_id
    where t.league_id = :'D' and t.player_name = 'Alpha Star'), 'BBB');

select expect('naming the franchise he came from, in words',
  (select detail ->> 'fromFranchise' from transactions
    where league_id = :'D' and player_name = 'Alpha Star'), 'Alpha');

-- The season runs on past the deadline.
\o /dev/null
update matchups set final = true where league_id = :'D' and week <= 12;
\o

select expect('the week moves on with the season', current_week(:'D'), 13);

select expect('an offer past the deadline is refused when it is made',
  refuses(format($f$insert into trades (league_id, from_manager, to_manager, offer, status)
                    select %L,
                      (select id from managers where league_id = %L and slot = 'AAA'),
                      (select id from managers where league_id = %L and slot = 'BBB'),
                      '{"give": [], "get": ["Alpha Star"]}'::jsonb, 'open'$f$,
                 :'D', :'D', :'D')),
  null);

\o /dev/null
-- Written with the service key, which is past the trigger on purpose: this is
-- an offer made in week three that nobody answered until week thirteen.
insert into trades (id, league_id, from_manager, to_manager, offer,
                    status, from_accepted, to_accepted)
select 'ddd90000-0000-0000-0000-0000000000a2', :'D',
       (select id from managers where league_id = :'D' and slot = 'BBB'),
       (select id from managers where league_id = :'D' and slot = 'AAA'),
       '{"give": ["Alpha Star"], "get": []}'::jsonb, 'agreed', true, true;
\o

select expect('a stale offer accepted past the deadline is refused too',
  refuses($x$select execute_trade('ddd90000-0000-0000-0000-0000000000a2')$x$)
    like '%deadline passed in week 11%', true);

select expect('and the player did not move',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'D' and r.player_name = 'Alpha Star'), 'BBB');

-- A league that wants no deadline says so.
\o /dev/null
update leagues set settings = settings || '{"tradeDeadlineWeek": 0}'::jsonb where id = :'D';
\o

select expect('a league may turn the deadline off', trade_deadline_week(:'D'), 0);

select expect('and then a trade in the last week goes through',
  (select (execute_trade('ddd90000-0000-0000-0000-0000000000a2') ->> 'ok')::boolean), true);

select expect('the record shows the player coming back',
  (select count(*)::int from transactions
    where league_id = :'D' and kind = 'trade' and player_name = 'Alpha Star'), 2);

\echo ''
\echo '--- the playoffs ---'

\o /dev/null
\set Y  '99999999-0000-0000-0000-000000000020'
\set Y1 'aa209000-0000-0000-0000-000000000001'

-- Eight franchises, two divisions, a six-team field: two miss out, two get a
-- first-round bye, and the bracket reseeds twice.
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'Y', 'Postseason', 2026, 'AAA',
        '{"starters": {"QB": 1}, "bench": 4, "rounds": 1, "playoffTeams": 6,
          "tradeDeadlineWeek": 0}'::jsonb);

insert into auth.users (id) values (:'Y1');

insert into managers (league_id, slot, name, franchise, division, is_commissioner, auth_user_id)
values
  (:'Y', 'AAA', 'A', 'Alpha',   'North', true,  :'Y1'),
  (:'Y', 'BBB', 'B', 'Bravo',   'North', false, null),
  (:'Y', 'CCC', 'C', 'Charlie', 'North', false, null),
  (:'Y', 'DDD', 'D', 'Delta',   'North', false, null),
  (:'Y', 'EEE', 'E', 'Echo',    'South', false, null),
  (:'Y', 'FFF', 'F', 'Foxtrot', 'South', false, null),
  (:'Y', 'GGG', 'G', 'Golf',    'South', false, null),
  (:'Y', 'HHH', 'H', 'Hotel',   'South', false, null);

-- A regular season written straight down: four graded weeks whose only job is
-- to produce a table with no ties in it anywhere.
--   Alpha 4-0/500  Echo 4-0/460  Bravo 3-1/440  Foxtrot 3-1/420
--   Charlie 2-2/400  Golf 2-2/380  Delta 1-3/300  Hotel 0-4/200
-- One row per franchise per week, which is all standings() reads. A loss has
-- to name somebody else as the winner or it is not counted as a loss, and the
-- franchise named picks up nothing from a row it is not a side in — so p_beat
-- is a bookkeeping device, not a fixture.
create or replace function seed_record(p_slot text, p_wins int, p_pf numeric, p_beat text)
returns void language plpgsql as $fn$
declare v_id uuid; v_other uuid; v_w int;
begin
  select id into v_id from managers
   where league_id = '99999999-0000-0000-0000-000000000020' and slot = p_slot;
  select id into v_other from managers
   where league_id = '99999999-0000-0000-0000-000000000020' and slot = p_beat;
  for v_w in 1..4 loop
    insert into matchups (league_id, week, home_manager, home_points, away_points,
                          winner, is_tie, final)
    values ('99999999-0000-0000-0000-000000000020', v_w, v_id, p_pf / 4, 0,
            case when v_w <= p_wins then v_id else v_other end,
            false, true);
  end loop;
end;
$fn$;

select seed_record('AAA', 4, 500, 'HHH');
select seed_record('EEE', 4, 460, 'HHH');
select seed_record('BBB', 3, 440, 'HHH');
select seed_record('FFF', 3, 420, 'HHH');
select seed_record('CCC', 2, 400, 'HHH');
select seed_record('GGG', 2, 380, 'HHH');
select seed_record('DDD', 1, 300, 'HHH');
select seed_record('HHH', 0, 200, 'AAA');
\o

select expect('a six-team field takes three weekends', playoff_rounds(6), 3);
select expect('a four-team field takes two', playoff_rounds(4), 2);
select expect('and eight still takes three', playoff_rounds(8), 3);

select expect('the regular season is as long as its fixtures',
  regular_season_weeks(:'Y'), 4);

select expect('the division winners take the top seeds, best record first',
  (select string_agg(m.slot, ' ' order by s.seed)
     from seeding(:'Y') s join managers m on m.id = s.manager_id
    where s.seed <= 2), 'AAA EEE');

select expect('then the best of the rest, whatever division they came from',
  (select string_agg(m.slot, ' ' order by s.seed)
     from seeding(:'Y') s join managers m on m.id = s.manager_id), 
  'AAA EEE BBB FFF CCC GGG DDD HHH');

-- Nothing has started yet.
select expect('the bracket refuses to be drawn twice by accident',
  (select (start_playoffs(:'Y') ->> 'games')::int), 2);

select expect('a second call changes nothing',
  (select (start_playoffs(:'Y') ->> 'already')::boolean), true);

select expect('only the field is seeded',
  (select count(*)::int from playoff_seeds where league_id = :'Y'), 6);

select expect('and the postseason length follows the field',
  (select (settings ->> 'playoffWeeks')::int from leagues where id = :'Y'), 3);

select expect('the top two seeds sit the first round out',
  (select count(*)::int from matchups m
     join managers h on h.id = m.home_manager
    where m.league_id = :'Y' and m.playoff_round = 1 and m.bracket = 'title'
      and h.slot in ('AAA', 'EEE')), 0);

select expect('the rest pair off from the outside in',
  (select string_agg(h.slot || 'v' || a.slot, ' ' order by h.slot)
     from matchups m
     join managers h on h.id = m.home_manager
     join managers a on a.id = m.away_manager
    where m.league_id = :'Y' and m.playoff_round = 1 and m.bracket = 'title'), 'BBBvGGG FFFvCCC');

select expect('in the week after the regular season',
  (select distinct week from matchups where league_id = :'Y' and playoff_round = 1), 5);

-- Round one: Bravo wins, and Charlie knocks out the better-seeded Foxtrot.
\o /dev/null
update matchups set final = true, home_points = 100, away_points = 90,
       winner = home_manager
 where league_id = :'Y' and playoff_round = 1
   and home_manager = (select id from managers where league_id = :'Y' and slot = 'BBB');
update matchups set final = true, home_points = 80, away_points = 95,
       winner = away_manager
 where league_id = :'Y' and playoff_round = 1
   and home_manager = (select id from managers where league_id = :'Y' and slot = 'FFF');
-- The two outside the field play once, for seventh.
update matchups set final = true, home_points = 60, away_points = 50, winner = home_manager
 where league_id = :'Y' and bracket = 'consolation';
select advance_playoffs(:'Y');
\o

select expect('the two who missed the field play for seventh',
  (select h.slot || 'v' || a.slot || ':' || m.for_place
     from matchups m
     join managers h on h.id = m.home_manager
     join managers a on a.id = m.away_manager
    where m.league_id = :'Y' and m.bracket = 'consolation'), 'DDDvHHH:7');

select expect('the wild-card losers play for fifth the week after',
  (select h.slot || 'v' || a.slot || ':' || m.for_place || '@' || m.week
     from matchups m
     join managers h on h.id = m.home_manager
     join managers a on a.id = m.away_manager
    where m.league_id = :'Y' and m.bracket = 'place'), 'FFFvGGG:5@6');

select expect('a bye is not a defeat — both top seeds are still in',
  (select string_agg(m.slot, ' ' order by s.seed)
     from playoff_survivors(:'Y', 2026) s join managers m on m.id = s.manager_id),
  'AAA EEE BBB CCC');

select expect('the second round reseeds: best left against worst left',
  (select string_agg(h.slot || 'v' || a.slot, ' ' order by h.slot)
     from matchups m
     join managers h on h.id = m.home_manager
     join managers a on a.id = m.away_manager
    where m.league_id = :'Y' and m.playoff_round = 2 and m.bracket = 'title'), 'AAAvCCC EEEvBBB');

-- Round two: Charlie keeps going, Echo sees off Bravo.
\o /dev/null
update matchups set final = true, home_points = 70, away_points = 99,
       winner = away_manager
 where league_id = :'Y' and playoff_round = 2
   and home_manager = (select id from managers where league_id = :'Y' and slot = 'AAA');
update matchups set final = true, home_points = 105, away_points = 88,
       winner = home_manager
 where league_id = :'Y' and playoff_round = 2
   and home_manager = (select id from managers where league_id = :'Y' and slot = 'EEE');
update matchups set final = true, home_points = 90, away_points = 80, winner = home_manager
 where league_id = :'Y' and bracket = 'place' and for_place = 5;
select advance_playoffs(:'Y');
\o

select expect('the final is the two left standing',
  (select h.slot || 'v' || a.slot
     from matchups m
     join managers h on h.id = m.home_manager
     join managers a on a.id = m.away_manager
    where m.league_id = :'Y' and m.playoff_round = 3 and m.bracket = 'title'), 'EEEvCCC');

select expect('for first place',
  (select for_place from matchups where league_id = :'Y' and playoff_round = 3 and bracket = 'title'), 1);

-- There is no game for third: the semi-final losers take 3rd and 4th by seed.
select expect('and the semi-final losers do not play again',
  (select count(*)::int from matchups
    where league_id = :'Y' and bracket = 'place' and playoff_round = 3), 0);

select expect('and it is the last week the bracket needs',
  (select distinct week from matchups where league_id = :'Y' and playoff_round = 3), 7);

select expect('a round still being played is left alone',
  (select advance_playoffs(:'Y') ->> 'state'), 'playing');

select expect('and nobody is crowned in the meantime',
  (select count(*)::int from league_champions where league_id = :'Y'), 0);

-- The final, decided on a draw: the better seed goes through.
\o /dev/null
update matchups set final = true, home_points = 100, away_points = 100,
       winner = null, is_tie = true
 where league_id = :'Y' and playoff_round = 3;
select advance_playoffs(:'Y');
\o

select expect('a drawn final is won by the better seed',
  (select m.slot from league_champions c join managers m on m.id = c.manager_id
    where c.league_id = :'Y'), 'EEE');

select expect('and the title is filed against the season',
  (select season from league_champions where league_id = :'Y'), 2026);

select expect('the franchise name is kept with it',
  (select franchise from league_champions where league_id = :'Y'), 'Echo');

-- The final and the third-place game were both level: the better seeds take
-- them. Everybody has a place, one to eight.
select expect('the whole league finishes in order',
  (select string_agg(m.slot, ' ' order by f.place)
     from season_finish f join managers m on m.id = f.manager_id
    where f.league_id = :'Y'), 'EEE CCC AAA BBB FFF GGG DDD HHH');

select expect('a decided season stays decided',
  (select advance_playoffs(:'Y') ->> 'state'), 'decided');

-- Next year's board.
\o /dev/null
select award_draft_picks(:'Y', 2027);
\o

select expect('the consolation loser picks first',
  (select string_agg(m.slot, ' ' order by a.slot)
     from draft_pick_assets a join managers m on m.id = a.origin_manager
    where a.league_id = :'Y' and a.season = 2027 and a.round = 1 and a.slot <= 2),
  'HHH DDD');

select expect('and every pick is the finish reversed, champion last',
  (select string_agg(m.slot, ' ' order by a.slot)
     from draft_pick_assets a join managers m on m.id = a.origin_manager
    where a.league_id = :'Y' and a.season = 2027 and a.round = 1),
  'HHH DDD GGG FFF BBB AAA CCC EEE');

\o /dev/null
drop function seed_record(text, int, numeric, text);
\o

\echo ''
\echo '--- seeded by power rank ---'

-- Ten franchises, two divisions, and a power order the test deliberately
-- hands down out of record order: Charlie and Golf, worse records than
-- Bravo and Foxtrot, sit ahead of them anyway — so whichever of the two gets
-- the field's last seats, and whatever order the rest come in, proves this is
-- reading the power order rather than falling back to the table underneath
-- it. The field defaults to four now, not six, so this is also that default.
\o /dev/null
\set Z  '99999999-0000-0000-0000-00000000b020'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'Z', 'Power Seeds', 2026, 'AAA',
        '{"starters": {"QB": 1}, "bench": 4, "rounds": 1, "tradeDeadlineWeek": 0}'::jsonb);

insert into managers (league_id, slot, name, franchise, division)
values
  (:'Z', 'AAA', 'A', 'Alpha',   'North'),
  (:'Z', 'BBB', 'B', 'Bravo',   'North'),
  (:'Z', 'CCC', 'C', 'Charlie', 'North'),
  (:'Z', 'DDD', 'D', 'Delta',   'North'),
  (:'Z', 'III', 'I', 'India',   'North'),
  (:'Z', 'EEE', 'E', 'Echo',    'South'),
  (:'Z', 'FFF', 'F', 'Foxtrot', 'South'),
  (:'Z', 'GGG', 'G', 'Golf',    'South'),
  (:'Z', 'HHH', 'H', 'Hotel',   'South'),
  (:'Z', 'JJJ', 'J', 'Juliet',  'South');

create or replace function seed_record(p_slot text, p_wins int, p_pf numeric, p_beat text)
returns void language plpgsql as $fn$
declare v_id uuid; v_other uuid; v_w int;
begin
  select id into v_id from managers
   where league_id = '99999999-0000-0000-0000-00000000b020' and slot = p_slot;
  select id into v_other from managers
   where league_id = '99999999-0000-0000-0000-00000000b020' and slot = p_beat;
  for v_w in 1..4 loop
    insert into matchups (league_id, week, home_manager, home_points, away_points,
                          winner, is_tie, final)
    values ('99999999-0000-0000-0000-00000000b020', v_w, v_id, p_pf / 4, 0,
            case when v_w <= p_wins then v_id else v_other end,
            false, true);
  end loop;
end;
$fn$;

-- Alpha 4-0/500  Echo 4-0/460  Bravo 3-1/440  Foxtrot 3-1/420
-- Charlie 2-2/400  Golf 2-2/380  Delta 1-3/300  India 0-4/250
-- Hotel 0-4/200  Juliet 0-4/180
select seed_record('AAA', 4, 500, 'JJJ');
select seed_record('EEE', 4, 460, 'JJJ');
select seed_record('BBB', 3, 440, 'JJJ');
select seed_record('FFF', 3, 420, 'JJJ');
select seed_record('CCC', 2, 400, 'JJJ');
select seed_record('GGG', 2, 380, 'JJJ');
select seed_record('DDD', 1, 300, 'JJJ');
select seed_record('III', 0, 250, 'AAA');
select seed_record('HHH', 0, 200, 'AAA');
select seed_record('JJJ', 0, 180, 'AAA');
drop function seed_record(text, int, numeric, text);
\o

select expect('the field is six seats unless the league says otherwise',
  playoff_field(:'Z'), 6);

select expect('called with no power order, seeding falls back to the table underneath it',
  (select string_agg(m.slot, ' ' order by s.seed)
     from seeding(:'Z') s join managers m on m.id = s.manager_id),
  'AAA EEE BBB FFF CCC GGG DDD III HHH JJJ');

select expect('the division winners still take the top two seats',
  (select string_agg(m.slot, ' ' order by s.seed)
     from seeding(:'Z', array(
            select id from managers where league_id = :'Z'
             order by array_position(array['CCC','GGG','BBB','FFF','DDD','HHH','III','JJJ','AAA','EEE'], slot))) s
     join managers m on m.id = s.manager_id
    where s.seed <= 2), 'AAA EEE');

select expect('but the other two seats in the field go by power rank, not by record',
  (select string_agg(m.slot, ' ' order by s.seed)
     from seeding(:'Z', array(
            select id from managers where league_id = :'Z'
             order by array_position(array['CCC','GGG','BBB','FFF','DDD','HHH','III','JJJ','AAA','EEE'], slot))) s
     join managers m on m.id = s.manager_id
    where s.seed <= 4), 'AAA EEE CCC GGG');

select expect('and everyone outside the field is power rank too, with no division rule',
  (select string_agg(m.slot, ' ' order by s.seed)
     from seeding(:'Z', array(
            select id from managers where league_id = :'Z'
             order by array_position(array['CCC','GGG','BBB','FFF','DDD','HHH','III','JJJ','AAA','EEE'], slot))) s
     join managers m on m.id = s.manager_id
    where s.seed > 4), 'BBB FFF DDD HHH III JJJ');

select expect('so a field of six is the division winners and the four best by power',
  (select string_agg(m.slot, ' ' order by s.seed)
     from seeding(:'Z', array(
            select id from managers where league_id = :'Z'
             order by array_position(array['CCC','GGG','BBB','FFF','DDD','HHH','III','JJJ','AAA','EEE'], slot))) s
     join managers m on m.id = s.manager_id
    where s.seed <= 6), 'AAA EEE CCC GGG BBB FFF');

-- The 1 seed between the two division winners is the better record, not the
-- better power rank: Echo is handed down ahead of Alpha here, and Alpha, with
-- the same 4-0 and more points, is still first.
select expect('the division winners are ordered by record, not by power',
  (select string_agg(m.slot, ' ' order by s.seed)
     from seeding(:'Z', array(
            select id from managers where league_id = :'Z'
             order by array_position(array['EEE','AAA','CCC','GGG','BBB','FFF','DDD','HHH','III','JJJ'], slot))) s
     join managers m on m.id = s.manager_id
    where s.seed <= 2), 'AAA EEE');

\o /dev/null
select start_playoffs(:'Z', array(
         select id from managers where league_id = :'Z'
          order by array_position(array['CCC','GGG','BBB','FFF','DDD','HHH','III','JJJ','AAA','EEE'], slot)));
\o

select expect('the field itself is written down at six',
  (select count(*)::int from playoff_seeds where league_id = :'Z'), 6);

select expect('and the other four go into the consolation',
  (select count(*)::int from consolation_seeds where league_id = :'Z'), 4);

select expect('in the power order the field could not hold',
  (select string_agg(m.slot, ' ' order by s.seed)
     from consolation_seeds s join managers m on m.id = s.manager_id where s.league_id = :'Z'),
  'DDD HHH III JJJ');

\echo ''
\echo '--- a tie on record breaks on head-to-head ---'

-- Four franchises, two divisions. Alpha and Bravo both go 1-1 in the North;
-- Bravo scored more, but Alpha beat Bravo, so Alpha wins the division.
\o /dev/null
\set H '99999999-0000-0000-0000-00000000b021'
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'H', 'Head to Head', 2026, 'AAA', '{"starters": {"QB": 1}, "bench": 4, "rounds": 1}'::jsonb);
insert into managers (league_id, slot, name, franchise, division)
values (:'H', 'AAA', 'A', 'Alpha', 'North'), (:'H', 'BBB', 'B', 'Bravo', 'North'),
       (:'H', 'CCC', 'C', 'Charlie', 'South'), (:'H', 'DDD', 'D', 'Delta', 'South');
insert into matchups (league_id, week, home_manager, away_manager, home_points, away_points, winner, is_tie, final)
select :'H', w, h.id, a.id, hp, ap, case when hp > ap then h.id else a.id end, false, true
  from (values (1, 'AAA', 'BBB', 90, 80),
               (2, 'AAA', 'CCC', 70, 100),
               (2, 'BBB', 'DDD', 150, 60),
               (1, 'CCC', 'DDD', 110, 100)) g(w, hs, aws, hp, ap)
  join managers h on h.league_id = :'H' and h.slot = g.hs
  join managers a on a.league_id = :'H' and a.slot = g.aws;
\o

select expect('two teams level on record: the one that won the meeting wins the division',
  (select string_agg(m.slot, ' ' order by s.seed)
     from seeding(:'H') s join managers m on m.id = s.manager_id where s.is_division_winner), 'CCC AAA');

select expect('though the other scored more',
  (select (select points_for from standings(:'H') where slot = 'BBB')
        > (select points_for from standings(:'H') where slot = 'AAA')), true);

\echo ''
\echo '--- rolling into next season ---'

-- Reuses the postseason league, which has a played season and a champion.
\o /dev/null
select signin(:'Y1');

-- Give it the things a rollover has to keep and the things it has to clear.
insert into roster_slots (league_id, manager_id, player_name, acquired, lineup_slot, overall_pick)
select :'Y', id, 'Kept ' || slot, 'draft', 'QB', 3 from managers where league_id = :'Y';
insert into roster_slots (league_id, manager_id, player_name, acquired, lineup_slot)
select :'Y', id, 'Hurt ' || slot, 'add', 'IR' from managers where league_id = :'Y';
insert into trade_block (league_id, manager_id, player_name)
select :'Y', id, 'Kept AAA' from managers where league_id = :'Y' and slot = 'AAA';
-- A move made last season, on a player who is still on the roster. In a
-- dynasty the answer to "where did he come from" may be years old.
insert into transactions (league_id, manager_id, kind, player_name)
select :'Y', id, 'add', 'Kept AAA' from managers where league_id = :'Y' and slot = 'AAA';
insert into waiver_claims (league_id, manager_id, add_player)
select :'Y', id, 'Somebody' from managers where league_id = :'Y' and slot = 'BBB';
insert into trades (id, league_id, from_manager, to_manager, offer, status)
select 'aa209000-0000-0000-0000-0000000000f1', :'Y',
       (select id from managers where league_id = :'Y' and slot = 'AAA'),
       (select id from managers where league_id = :'Y' and slot = 'BBB'),
       '{"give": ["Kept AAA"], "get": []}'::jsonb, 'open';
\o

select expect('a manager cannot start the next season',
  (select signin(:'Y1')) is null and
  (select count(*)::int from managers where league_id = :'Y' and slot = 'BBB') = 1, true);

\o /dev/null
-- Bravo is not the commissioner; sign in as them via their own auth row.
insert into auth.users (id) values ('aa209000-0000-0000-0000-0000000000b2');
update managers set auth_user_id = 'aa209000-0000-0000-0000-0000000000b2'
 where league_id = :'Y' and slot = 'BBB';
select signin('aa209000-0000-0000-0000-0000000000b2');
\o

select expect('only the commissioner may roll the season',
  refuses(format('select roll_season(%L)', :'Y')) like '%Only the commissioner%', true);

\o /dev/null
select signin(:'Y1');
\o

select expect('and it cannot go backwards',
  refuses(format('select roll_season(%L, 2025)', :'Y')) like '%must come after 2026%', true);

-- The season's scores, and how much of it there is to keep.
\o /dev/null
insert into player_scores (league_id, week, player_name, points, stat_line) values
  (:'Y', 1, 'Kept AAA', 21.4, '6 rec · 98 yds · 1 TD'),
  (:'Y', 2, 'Kept AAA', 9.0, '4 rec · 50 yds');
select count(*)::int as y_matchups from matchups where league_id = :'Y' \gset
\o

-- Now do it.
select expect('the rollover names the champion it is closing the book on',
  (select roll_season(:'Y') ->> 'champion'), 'Echo');

select expect('the league is in the new season',
  (select season from leagues where id = :'Y'), 2027);

select expect('every roster is kept, to the player',
  (select count(*)::int from roster_slots where league_id = :'Y'), 16);

select expect('but nobody starts where they finished',
  (select count(*)::int from roster_slots
    where league_id = :'Y' and lineup_slot <> 'BENCH'), 0);

select expect('and last year''s draft position is not carried into this one',
  (select count(*)::int from roster_slots
    where league_id = :'Y' and overall_pick is not null), 0);

select expect('the schedule is gone',
  (select count(*)::int from matchups where league_id = :'Y'), 0);

-- ...from the live tables. It is filed against the season it belongs to, so
-- the record book and the head-to-head history outlive the rollover.
select expect('but every fixture of it is kept, filed against its season',
  (select count(*)::int from matchup_history where league_id = :'Y' and season = 2026),
  :y_matchups);

select expect('with the franchise names as they were',
  (select count(*)::int from matchup_history
    where league_id = :'Y' and season = 2026 and home_franchise is null), 0);

select expect('the title game is among them, won by the champion',
  (select count(*)::int > 0
     from matchup_history h
     join league_champions c on c.league_id = h.league_id and c.season = h.season
    where h.league_id = :'Y' and h.season = 2026 and h.playoff and h.winner = c.manager_id), true);

select expect('the scores are gone from the live table',
  (select count(*)::int from player_scores where league_id = :'Y'), 0);

select expect('and kept in the history, week by week',
  (select string_agg(week || ':' || points, ',' order by week) from player_score_history
    where league_id = :'Y' and season = 2026 and player_name = 'Kept AAA'), '1:21.4,2:9.0');

select expect('the admin log says how much was kept',
  (select (detail -> 'archived' ->> 'matchups')::int from admin_log
    where league_id = :'Y' and action = 'season_rolled'
    order by created_at desc limit 1), :y_matchups);

-- A season is kept once. A second copy must neither duplicate it nor
-- overwrite what was kept with whatever the live tables hold now.
\o /dev/null
insert into player_scores (league_id, week, player_name, points) values (:'Y', 1, 'Kept AAA', 99);
\o

select expect('archiving a season again keeps nothing twice',
  (select (archive_season(:'Y', 2026) ->> 'scores')::int), 0);

select expect('and does not rewrite what it already kept',
  (select points from player_score_history
    where league_id = :'Y' and season = 2026 and week = 1 and player_name = 'Kept AAA'), 21.4);

\o /dev/null
delete from player_scores where league_id = :'Y';
\o

select expect('so is the bracket that decided it',
  (select count(*)::int from playoff_seeds where league_id = :'Y' and season = 2026), 0);

select expect('but the title is not — that is what a dynasty is for',
  (select franchise from league_champions where league_id = :'Y' and season = 2026), 'Echo');

select expect('live claims and the wire are cleared',
  (select count(*)::int from waiver_claims where league_id = :'Y')
  + (select count(*)::int from waiver_wire where league_id = :'Y'), 0);

select expect('the trade block is cleared',
  (select count(*)::int from trade_block where league_id = :'Y'), 0);

select expect('an open offer is declined rather than deleted',
  (select status from trades where id = 'aa209000-0000-0000-0000-0000000000f1'), 'declined');

select expect('waiver order goes back to the league''s own order',
  (select string_agg(slot, ' ' order by waiver_priority) from managers where league_id = :'Y'),
  'AAA BBB CCC DDD EEE FFF GGG HHH');

select expect('and nobody is still ready from last year',
  (select bool_or(ready) from managers where league_id = :'Y'), false);

select expect('the transaction log survives — a dynasty roster has a history',
  (select count(*)::int from transactions
    where league_id = :'Y' and player_name = 'Kept AAA'), 1);

-- The draft that was already being traded for.
select expect('the picks awarded a year ago are the picks for this draft',
  (select count(*)::int from draft_pick_assets where league_id = :'Y' and season = 2027), 40);

select expect('and the board is rebuilt for them',
  (select count(*)::int > 0 from draft_picks where league_id = :'Y'), true);

select expect('with the room closed until the commissioner opens it',
  (select draft_state from leagues where id = :'Y'), 'pending');

select expect('the new season''s picks are tradeable, the inaugural ones never were',
  (select picks_are_tradeable(:'Y', 2027) and not picks_are_tradeable(:'Y', 2026)), true);

select expect('a season with no champion yet cannot be rolled',
  refuses(format('select roll_season(%L)', :'Y')) like '%no champion yet%', true);

\echo ''
\echo '--- where a sign-in attempt came from ---'

-- One source spending five tries on every franchise in turn is refused by the
-- per-address count, whichever franchise it names.
\o /dev/null
\set IPL '99999999-0000-0000-0000-000000000064'
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'IPL', 'Addresses', 2026, 'AAA', '{}'::jsonb);
insert into pin_attempts (league_id, slot, succeeded, ip, attempted_at) values
  (:'IPL', 'AAA', false, '203.0.113.7',  now()),
  (:'IPL', 'BBB', false, '203.0.113.7',  now()),
  (:'IPL', 'CCC', false, '203.0.113.7',  now() - interval '1 hour'),
  (:'IPL', 'AAA', true,  '203.0.113.7',  now()),
  (:'IPL', 'AAA', false, '198.51.100.1', now()),
  (:'IPL', 'AAA', false, null,           now());
\o

select expect('failures from one address are counted across franchises',
  recent_ip_failures('203.0.113.7'), 2);

select expect('another address keeps its own count',
  recent_ip_failures('198.51.100.1'), 1);

select expect('a longer window reaches further back',
  recent_ip_failures('203.0.113.7', interval '2 hours'), 3);

select expect('an address nobody has seen has failed nothing',
  recent_ip_failures('192.0.2.200'), 0);

select expect('the claim codes are kept where row-level security admits nobody',
  (select relrowsecurity from pg_class where relname = 'franchise_claims')
  and not exists (select 1 from pg_policies where tablename = 'franchise_claims'), true);

\echo ''
\echo '--- the commissioner fixing a roster ---'

\o /dev/null
\set M  '99999999-0000-0000-0000-000000000021'
\set M1 'aa219000-0000-0000-0000-000000000001'
\set M2 'aa219000-0000-0000-0000-000000000002'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'M', 'Fixes', 2026, 'AAA',
        '{"starters": {"QB": 1}, "bench": 1, "rounds": 1}'::jsonb);

insert into auth.users (id) values (:'M1'), (:'M2');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'M', 'AAA', 'A', 'Alpha', true,  :'M1'),
  (:'M', 'BBB', 'B', 'Bravo', false, :'M2');

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'M', id, 'Wrong Roster', 'QB' from managers where league_id = :'M' and slot = 'BBB';
\o

select expect('a plain manager cannot move anybody',
  (select signin(:'M2')) is null and
  refuses(format('select commissioner_move_player(%L, %L, (select id from managers where league_id = %L and slot = ''BBB''))',
                 :'M', 'Wrong Roster', :'M')) like '%Only the commissioner%', true);

select expect('so the player has not moved',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'M' and r.player_name = 'Wrong Roster'), 'BBB');

\o /dev/null
select signin(:'M1');
\o

select expect('the commissioner moves him to the right franchise',
  (select commissioner_move_player(:'M', 'Wrong Roster',
     (select id from managers where league_id = :'M' and slot = 'AAA'),
     'autodrafted to the wrong team') ->> 'to'), 'Alpha');

select expect('and he is there',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'M' and r.player_name = 'Wrong Roster'), 'AAA');

select expect('landing on the bench rather than in a slot that meant something else',
  (select lineup_slot from roster_slots
    where league_id = :'M' and player_name = 'Wrong Roster'), 'BENCH');

select expect('the league can see it happened',
  (select detail ->> 'fromFranchise' from transactions
    where league_id = :'M' and player_name = 'Wrong Roster' and kind = 'trade'), 'Bravo');

select expect('and it is marked as the commissioner''s doing, with the reason',
  (select (detail ->> 'commissioner') || ' ' || (detail ->> 'reason') from transactions
    where league_id = :'M' and player_name = 'Wrong Roster' and kind = 'trade'),
  'true autodrafted to the wrong team');

select expect('the office keeps its own record',
  (select count(*)::int from admin_log
    where league_id = :'M' and action = 'commissioner_move'), 1);

select expect('moving him where he already is is refused',
  refuses(format('select commissioner_move_player(%L, %L, (select id from managers where league_id = %L and slot = ''AAA''))',
                 :'M', 'Wrong Roster', :'M')) like '%already there%', true);

-- Capacity is 1 starter + 1 bench = 2. Alpha holds one; fill the other.
\o /dev/null
insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'M', id, 'Alpha Filler', 'BENCH' from managers where league_id = :'M' and slot = 'AAA';
insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'M', id, 'Bravo Spare', 'BENCH' from managers where league_id = :'M' and slot = 'BBB';
\o

select expect('a correction cannot push a roster past its capacity',
  refuses(format('select commissioner_move_player(%L, %L, (select id from managers where league_id = %L and slot = ''AAA''))',
                 :'M', 'Bravo Spare', :'M')) like '%is full at 2%', true);

select expect('and the player stays where he was',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'M' and r.player_name = 'Bravo Spare'), 'BBB');

-- Releasing.
select expect('releasing him sends him to waivers, not to whoever is watching',
  (select (commissioner_move_player(:'M', 'Alpha Filler', null, 'roster correction')
             ->> 'clearsAt') is not null), true);

select expect('he is off the roster',
  (select count(*)::int from roster_slots
    where league_id = :'M' and player_name = 'Alpha Filler'), 0);

select expect('and on the wire', on_waivers(:'M', 'Alpha Filler'), true);

select expect('releasing somebody nobody holds is refused',
  refuses(format('select commissioner_move_player(%L, %L, null)', :'M', 'Ghost'))
    like '%not on anybody%', true);

-- A free agent can be placed, which is the other half of an undo.
select expect('a free agent can be placed on a roster with room',
  (select commissioner_move_player(:'M', 'Alpha Filler',
     (select id from managers where league_id = :'M' and slot = 'AAA')) ->> 'from'),
  'free agency');

select expect('and placing him takes him off the wire',
  on_waivers(:'M', 'Alpha Filler'), false);

\echo ''
\echo '--- telling people things happened ---'

\o /dev/null
\set N  '99999999-0000-0000-0000-000000000022'
\set N1 'bb229000-0000-0000-0000-000000000001'
\set N2 'bb229000-0000-0000-0000-000000000002'
\set N3 'bb229000-0000-0000-0000-000000000003'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'N', 'Notices', 2026, 'AAA',
        '{"starters": {"QB": 1}, "bench": 4, "rounds": 1, "tradeDeadlineWeek": 0}'::jsonb);

insert into auth.users (id) values (:'N1'), (:'N2'), (:'N3');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id, waiver_priority)
values
  (:'N', 'AAA', 'A', 'Alpha', true,  :'N1', 1),
  (:'N', 'BBB', 'B', 'Bravo', false, :'N2', 2),
  (:'N', 'CCC', 'C', 'Charlie', false, :'N3', 3);

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'N', id, 'Alpha Star', 'BENCH' from managers where league_id = :'N' and slot = 'AAA';
\o

-- A trade offer.
\o /dev/null
insert into trades (id, league_id, from_manager, to_manager, offer, status)
select 'bb290000-0000-0000-0000-0000000000a1', :'N',
       (select id from managers where league_id = :'N' and slot = 'AAA'),
       (select id from managers where league_id = :'N' and slot = 'BBB'),
       '{"give": ["Alpha Star"], "get": []}'::jsonb, 'open';
\o

select expect('an offer is news to the manager who received it',
  (select body from notices n join managers m on m.id = n.manager_id
    where n.league_id = :'N' and m.slot = 'BBB'), 'Alpha has offered you a trade.');

select expect('and not to the one who sent it',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where n.league_id = :'N' and m.slot = 'AAA'), 0);

select expect('it points at the page that answers it',
  (select href from notices where league_id = :'N'), '/trade-builder');

\o /dev/null
update trades set status = 'declined'
 where id = 'bb290000-0000-0000-0000-0000000000a1';
\o

select expect('a decline goes back to whoever offered',
  (select body from notices n join managers m on m.id = n.manager_id
    where n.league_id = :'N' and m.slot = 'AAA'), 'Bravo declined your offer.');

-- Losing a waiver claim is the thing nobody would otherwise find out about.
\o /dev/null
insert into waiver_claims (league_id, manager_id, add_player) values
  (:'N', (select id from managers where league_id = :'N' and slot = 'BBB'), 'Wanted Man'),
  (:'N', (select id from managers where league_id = :'N' and slot = 'CCC'), 'Wanted Man');
select process_waivers(:'N');
\o

select expect('winning a claim is announced',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where n.league_id = :'N' and m.slot = 'BBB' and n.body = 'You won Wanted Man on waivers.'), 1);

select expect('and so is losing one, with the reason the database recorded',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where n.league_id = :'N' and m.slot = 'CCC'
      and n.body like 'Your claim for Wanted Man did not go through:%already rostered%'), 1);

-- Being on the clock.
\o /dev/null
select signin(:'N1');
select rebuild_draft_board(:'N');
update leagues set draft_state = 'running', current_pick = 2 where id = :'N';
\o

select expect('the manager on the clock is told',
  (select count(*)::int from notices n
     join managers m on m.id = n.manager_id
    where n.league_id = :'N' and n.kind = 'draft' and n.body = 'You are on the clock.'
      and m.id = (select manager_id from draft_picks where league_id = :'N' and overall = 2)), 1);

\o /dev/null
update leagues set current_pick = 2 where id = :'N';
\o

select expect('and not told again for the same pick',
  (select count(*)::int from notices where league_id = :'N' and kind = 'draft'), 1);

\o /dev/null
update leagues set draft_state = 'paused', current_pick = 3 where id = :'N';
\o

select expect('a paused draft puts nobody on the clock',
  (select count(*)::int from notices where league_id = :'N' and kind = 'draft'), 1);

-- Reading them.
-- Three for Bravo: the offer, the claim he won, and the clock — with no
-- lottery drawn the board runs in slot order, so Bravo holds the second pick.
select expect('everything starts unread',
  (select count(*)::int from notices
    where league_id = :'N' and read_at is null and manager_id =
      (select id from managers where league_id = :'N' and slot = 'BBB')), 3);

\o /dev/null
select signin(:'N2');
\o

select expect('marking them read reports how many there were', read_notices(:'N'), 3);

select expect('and they stay read',
  (select count(*)::int from notices
    where league_id = :'N' and read_at is null and manager_id =
      (select id from managers where league_id = :'N' and slot = 'BBB')), 0);

select expect('reading yours does not read anybody else''s',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where n.league_id = :'N' and m.slot = 'CCC' and n.read_at is null), 1);

select expect('a manager cannot read notices for a league they are not in',
  refuses(format('select read_notices(%L)', '99999999-0000-0000-0000-000000000001'))
    like '%Not your league%', true);

\echo ''
\echo '--- schedule ---'

\o /dev/null
\set S '99999999-0000-0000-0000-000000000003'
\set S1 'dddd0000-0000-0000-0000-000000000001'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'S', 'Sched', 2026, 'AAA', '{"regularWeeks": 3, "starters": {"QB": 1}, "bench": 1}'::jsonb);

insert into auth.users (id) values (:'S1');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'S', 'AAA', 'A', 'Alpha',   true,  :'S1'),
  (:'S', 'BBB', 'B', 'Bravo',   false, null),
  (:'S', 'CCC', 'C', 'Charlie', false, null),
  (:'S', 'DDD', 'D', 'Delta',   false, null);

select signin(:'S1');
select generate_schedule(:'S');
\o

select expect('four franchises split into two divisions',
  (select string_agg(division || ':' || n, ' ' order by division) from (
     select division, count(*) n from managers where league_id = :'S' group by division
   ) d), 'North:2 South:2');

-- Everyone once (3 weeks) plus the divisional rematch (1 week) = 4 weeks, 8 games.
select expect('the season is a full round robin plus the divisional rematches',
  (select count(*)::int from matchups where league_id = :'S'), 8);

select expect('over the weeks that implies',
  (select max(week)::int from matchups where league_id = :'S'), 4);

select expect('the season length is written back to the league',
  (select (settings ->> 'regularWeeks')::int from leagues where id = :'S'), 4);

select expect('nobody appears twice in a week',
  (select count(*)::int from (
     select week, m from matchups, lateral (values (home_manager), (away_manager)) v(m)
      where league_id = :'S'
      group by week, m having count(*) > 1
   ) dupes), 0);

select expect('nobody plays themselves',
  (select count(*)::int from matchups
    where league_id = :'S' and home_manager = away_manager), 0);

-- The point of the exercise: division rivals twice, everyone else once.
select expect('divisional rivals meet twice',
  (select bool_and(n = 2) from (
     select count(*) n from matchups x
       join managers h on h.id = x.home_manager
       join managers a on a.id = x.away_manager
      where x.league_id = :'S' and h.division = a.division
      group by least(x.home_manager::text, x.away_manager::text),
               greatest(x.home_manager::text, x.away_manager::text)
   ) pairs), true);

select expect('everyone outside the division is met once',
  (select bool_and(n = 1) from (
     select count(*) n from matchups x
       join managers h on h.id = x.home_manager
       join managers a on a.id = x.away_manager
      where x.league_id = :'S' and h.division <> a.division
      group by least(x.home_manager::text, x.away_manager::text),
               greatest(x.home_manager::text, x.away_manager::text)
   ) pairs), true);

select expect('divisional games are flagged as such',
  (select count(*)::int from matchups x
     join managers h on h.id = x.home_manager
     join managers a on a.id = x.away_manager
    where x.league_id = :'S' and x.divisional <> (h.division = a.division)), 0);

select expect('and there are four of them',
  (select count(*)::int from matchups where league_id = :'S' and divisional), 4);

-- An odd league gives someone a bye each week rather than a broken pairing.
\o /dev/null
insert into managers (league_id, slot, name, franchise) values (:'S', 'EEE', 'E', 'Echo');
select generate_schedule(:'S');
\o

select expect('an odd league still pairs cleanly',
  (select count(*)::int from matchups where league_id = :'S' and home_manager = away_manager), 0);

select expect('and never puts more games in a week than there are pairs',
  (select bool_and(n <= 2) from (
     select week, count(*) n from matchups where league_id = :'S' group by week
   ) per_week), true);

select expect('an odd league still never plays anyone twice in a week',
  (select count(*)::int from (
     select week, m from matchups, lateral (values (home_manager), (away_manager)) v(m)
      where league_id = :'S'
      group by week, m having count(*) > 1
   ) dupes), 0);

-- The real shape: twelve franchises, six a side.
\o /dev/null
\set D '99999999-0000-0000-0000-000000000006'
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'D', 'Twelve', 2026, 'F01', '{"regularWeeks": 13}'::jsonb);
insert into managers (league_id, slot, name, franchise)
select :'D', 'F' || lpad(i::text, 2, '0'), 'Open', 'Franchise ' || i
  from generate_series(1, 12) i;
select generate_schedule(:'D');
\o

select expect('twelve franchises split six and six',
  (select string_agg(division || ':' || n, ' ' order by division) from (
     select division, count(*) n from managers where league_id = :'D' group by division
   ) d), 'North:6 South:6');

select expect('a twelve-team season runs sixteen weeks',
  (select max(week)::int from matchups where league_id = :'D'), 16);

select expect('which is 96 games',
  (select count(*)::int from matchups where league_id = :'D'), 96);

select expect('six games every week, nobody idle',
  (select bool_and(n = 6) from (
     select week, count(*) n from matchups where league_id = :'D' group by week
   ) per_week), true);

select expect('every divisional rival is met twice',
  (select bool_and(n = 2) from (
     select count(*) n from matchups x
       join managers h on h.id = x.home_manager
       join managers a on a.id = x.away_manager
      where x.league_id = :'D' and h.division = a.division
      group by least(x.home_manager::text, x.away_manager::text),
               greatest(x.home_manager::text, x.away_manager::text)
   ) pairs), true);

select expect('every cross-division rival exactly once',
  (select bool_and(n = 1) from (
     select count(*) n from matchups x
       join managers h on h.id = x.home_manager
       join managers a on a.id = x.away_manager
      where x.league_id = :'D' and h.division <> a.division
      group by least(x.home_manager::text, x.away_manager::text),
               greatest(x.home_manager::text, x.away_manager::text)
   ) pairs), true);

select expect('so everyone plays sixteen games',
  (select bool_and(n = 16) from (
     select m, count(*) n from matchups, lateral (values (home_manager), (away_manager)) v(m)
      where league_id = :'D' group by m
   ) per_team), true);

-- Ten franchises, five a side: an odd division can't pair off in its
-- rematch round robin, so one from each is left over every week. They play
-- each other rather than both sitting out.
\o /dev/null
\set T '99999999-0000-0000-0000-00000000a010'
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'T', 'Ten', 2026, 'F01', '{"regularWeeks": 14}'::jsonb);
insert into managers (league_id, slot, name, franchise)
select :'T', 'F' || lpad(i::text, 2, '0'), 'Open', 'Franchise ' || i
  from generate_series(1, 10) i;
select generate_schedule(:'T');
\o

select expect('ten franchises split five and five',
  (select string_agg(division || ':' || n, ' ' order by division) from (
     select division, count(*) n from managers where league_id = :'T' group by division
   ) d), 'North:5 South:5');

select expect('a ten-team season runs fourteen weeks',
  (select max(week)::int from matchups where league_id = :'T'), 14);

select expect('five games every week, nobody on a bye',
  (select bool_and(n = 5) and count(*) = 14 from (
     select week, count(*) n from matchups where league_id = :'T' group by week
   ) per_week), true);

select expect('and nobody plays twice in a week',
  (select count(*)::int from (
     select week, m from matchups, lateral (values (home_manager), (away_manager)) v(m)
      where league_id = :'T'
      group by week, m having count(*) > 1
   ) dupes), 0);

select expect('so everyone plays fourteen games',
  (select bool_and(n = 14) and count(*) = 10 from (
     select m, count(*) n from matchups, lateral (values (home_manager), (away_manager)) v(m)
      where league_id = :'T' group by m
   ) per_team), true);

select expect('divisional rivals still meet twice',
  (select bool_and(n = 2) from (
     select count(*) n from matchups x
       join managers h on h.id = x.home_manager
       join managers a on a.id = x.away_manager
      where x.league_id = :'T' and h.division = a.division
      group by least(x.home_manager::text, x.away_manager::text),
               greatest(x.home_manager::text, x.away_manager::text)
   ) pairs), true);

-- A season already under way: the rematch weeks drawn the old way, with a
-- week played, are mended without touching what was played.
\o /dev/null
delete from matchups x
 using managers h, managers a
 where x.league_id = :'T' and x.week > 9 and not x.divisional
   and h.id = x.home_manager and a.id = x.away_manager;
update matchups set final = true where league_id = :'T' and week <= 9;
\o
select expect('the old draw left two idle in each rematch week',
  (select count(*)::int from matchups where league_id = :'T' and week > 9), 20);
select expect('mending it adds the five missing games',
  pair_idle_franchises(:'T', 1, 14), 5);
select expect('and leaves the played weeks as they were',
  (select bool_and(n = 5) from (
     select week, count(*) n from matchups where league_id = :'T' group by week
   ) per_week), true);
select expect('a second pass finds nothing to add',
  pair_idle_franchises(:'T', 1, 14), 0);

-- The whole postseason for ten, as this league plays it: a six-team field,
-- a losers-advance consolation for the four outside it, placement games, and
-- every franchise finishing in a place.
\o /dev/null
\set P '99999999-0000-0000-0000-00000000a011'
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'P', 'Ten Finish', 2026, 'F01', '{"regularWeeks": 14, "playoffTeams": 6}'::jsonb);
insert into managers (league_id, slot, name, franchise)
select :'P', 'F' || lpad(i::text, 2, '0'), 'Open', 'Franchise ' || i
  from generate_series(1, 10) i;
select generate_schedule(:'P');
-- The lower slot wins every regular-season game, by its own margin, so the
-- table has no ties anywhere.
update matchups x
   set final = true,
       home_points = 200 - substr(h.slot, 2)::int,
       away_points = 200 - substr(a.slot, 2)::int,
       winner = case when h.slot < a.slot then x.home_manager else x.away_manager end
  from managers h, managers a
 where x.league_id = :'P' and h.id = x.home_manager and a.id = x.away_manager;

-- Settles a postseason week: the better seed wins every game, except the
-- games named in p_upsets (by the winner's slot).
create or replace function settle_postseason(p_week int, p_upsets text[] default '{}')
returns void language plpgsql as $fn$
declare g matchups; hs int; aws int; hslot text; aslot text; w uuid;
begin
  for g in select * from matchups where league_id = '99999999-0000-0000-0000-00000000a011'
             and week = p_week and not final loop
    hs := postseason_seed(g.league_id, 2026, g.home_manager);
    aws := postseason_seed(g.league_id, 2026, g.away_manager);
    select slot into hslot from managers where id = g.home_manager;
    select slot into aslot from managers where id = g.away_manager;
    w := case when hslot = any(p_upsets) then g.home_manager
              when aslot = any(p_upsets) then g.away_manager
              when hs < aws then g.home_manager else g.away_manager end;
    update matchups set final = true, winner = w,
           home_points = case when w = g.home_manager then 100 else 90 end,
           away_points = case when w = g.away_manager then 100 else 90 end
     where id = g.id;
  end loop;
end;
$fn$;

create temp table p_seed as
select s.seed, m.slot from seeding(:'P') s join managers m on m.id = s.manager_id;
select advance_playoffs(:'P');
\o

select expect('week 15: two wild-card games and two consolation games, the top two resting',
  (select string_agg(bracket || ':' || n, ' ' order by bracket) from (
     select bracket, count(*) n from matchups where league_id = :'P' and week = 15 group by bracket) b),
  'consolation:2 title:2');

select expect('the consolation is best against worst outside the field',
  (select string_agg(hs.seed || 'v' || aws.seed, ' ' order by hs.seed)
     from matchups m
     join managers h on h.id = m.home_manager join p_seed hs on hs.slot = h.slot
     join managers a on a.id = m.away_manager join p_seed aws on aws.slot = a.slot
    where m.league_id = :'P' and m.bracket = 'consolation'), '7v10 8v9');

-- The ten seed knocks out the seven: so the seven drops into the losers' game.
\o /dev/null
select settle_postseason(15, array[(select slot from p_seed where seed = 10)]);
select advance_playoffs(:'P');
\o

select expect('week 16: everybody plays',
  (select count(*)::int from matchups where league_id = :'P' and week = 16), 5);

select expect('two semi-finals, two consolation semi-finals and the toilet bowl',
  (select string_agg(bracket, ' ' order by bracket)
     from matchups where league_id = :'P' and week = 16), 'consolation consolation title title toilet');

-- The wild-card losers (5 and 6) drop in against week one's winners (8, and
-- the 10 who knocked out the 7), best seed left against the lowest.
select expect('the wild-card losers drop into the consolation, reseeded',
  (select string_agg(pair, ' ' order by pair) from (
     select string_agg(s.seed::text, 'v' order by s.seed) as pair
       from matchups m
       join lateral (values (m.home_manager), (m.away_manager)) v(id) on true
       join managers mg on mg.id = v.id join p_seed s on s.slot = mg.slot
      where m.league_id = :'P' and m.bracket = 'consolation' and m.playoff_round = 2
      group by m.id) g), '5v10 6v8');

select expect('and the toilet bowl is week one''s two losers',
  (select string_agg(s.seed::text, 'v' order by s.seed)
     from matchups m
     join lateral (values (m.home_manager), (m.away_manager)) v(id) on true
     join managers mg on mg.id = v.id join p_seed s on s.slot = mg.slot
    where m.league_id = :'P' and m.bracket = 'toilet'), '7v9');

select expect('which decides nothing yet: it is a two-week total',
  (select for_place is null from matchups where league_id = :'P' and bracket = 'toilet'), true);

\o /dev/null
select settle_postseason(16);
select advance_playoffs(:'P');
\o

select expect('week 17: the championship, the game for fifth and the toilet bowl''s second week',
  (select string_agg(for_place::text, ' ' order by for_place)
     from matchups where league_id = :'P' and week = 17), '1 5 9');

select expect('the toilet bowl is the same two teams again',
  (select count(distinct least(home_manager::text, away_manager::text) || greatest(home_manager::text, away_manager::text))::int
     from matchups where league_id = :'P' and bracket = 'toilet'), 1);

select expect('nobody else plays in it',
  (select count(*)::int from matchups where league_id = :'P' and week > 17), 0);

\o /dev/null
select settle_postseason(17);
-- The nine wins the toilet bowl's second week, by five — but the seven won
-- the first by ten, so the seven wins it on the total and the nine is last.
update matchups m
   set home_points = case when hs.seed = 9 then 105 else 100 end,
       away_points = case when hs.seed = 9 then 100 else 105 end,
       winner = case when hs.seed = 9 then m.home_manager else m.away_manager end
  from managers h, p_seed hs
 where m.league_id = :'P' and m.bracket = 'toilet' and m.playoff_round = 3
   and h.id = m.home_manager and hs.slot = h.slot;
create temp table p_end as select advance_playoffs(:'P') as r;
\o

select expect('the last game names the champion', (select r ->> 'state' from p_end), 'champion');

-- Better seeds won everything but the seven-ten game. The semi-final losers
-- are 3rd and 4th by seed, the wild-card losers won their way to the game for
-- fifth, the consolation semi-final losers (8 and the 10) are 7th and 8th by
-- seed, and the toilet bowl went to the seven on its two-week total.
select expect('every franchise finishes in a place',
  (select string_agg(s.seed::text, ' ' order by f.place)
     from season_finish f join managers m on m.id = f.manager_id join p_seed s on s.slot = m.slot
    where f.league_id = :'P'), '1 2 3 4 5 6 8 10 7 9');

\o /dev/null
select award_draft_picks(:'P', 2027);
\o

select expect('the ultimate loser picks first, and the champion last',
  (select string_agg(s.seed::text, ' ' order by a.slot)
     from draft_pick_assets a join managers m on m.id = a.origin_manager join p_seed s on s.slot = m.slot
    where a.league_id = :'P' and a.season = 2027 and a.round = 1), '9 7 10 8 6 5 4 3 2 1');

\o /dev/null
drop function settle_postseason(int, text[]);
\o

-- Grading, on its own two-franchise league so the pairing is not in doubt.
\o /dev/null
\set G '99999999-0000-0000-0000-000000000004'
\set G1 'eeee0000-0000-0000-0000-000000000001'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'G', 'Grade', 2026, 'AAA', '{"regularWeeks": 1, "starters": {"QB": 1}, "bench": 1}'::jsonb);

insert into auth.users (id) values (:'G1');
insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'G', 'AAA', 'A', 'Alpha', true,  :'G1'),
  (:'G', 'BBB', 'B', 'Bravo', false, null);

select signin(:'G1');
select generate_schedule(:'G');

-- Both of Alpha's are quarterbacks and the league starts one. Under best ball
-- the higher score plays, so the one saved on the bench is the one who counts.
insert into roster_slots (league_id, manager_id, player_name, position, lineup_slot) values
  (:'G', (select id from managers where league_id = :'G' and slot = 'AAA'), 'Starter A', 'QB', 'QB'),
  (:'G', (select id from managers where league_id = :'G' and slot = 'AAA'), 'Bench A', 'QB', 'BENCH'),
  (:'G', (select id from managers where league_id = :'G' and slot = 'BBB'), 'Starter B', 'QB', 'QB');

insert into player_scores (league_id, week, player_name, points) values
  (:'G', 1, 'Starter A', 20), (:'G', 1, 'Bench A', 99), (:'G', 1, 'Starter B', 15);

-- Week 1 games are still being played.
insert into nfl_games (id, season, week, season_type, starts_at, home_team, away_team, state, completed)
values ('g1', 2026, 1, 2, now(), 'SEA', 'SF', 'in', false);

select grade_week(:'G', 1);
\o

-- The rule best ball replaces. It used to be 20, because somebody had saved
-- the 20-point player into the only quarterback slot and the 99 sat on a
-- bench. Nobody saves anything now.
select expect('the highest scorer plays, whatever anybody saved',
  lineup_points(:'G', (select id from managers where league_id = :'G' and slot = 'AAA'), 1),
  99::numeric);

select expect('an unfinished week is not final',
  (select bool_or(final) from matchups where league_id = :'G' and week = 1), false);

select expect('an unfinished week has no winner',
  (select count(*)::int from matchups where league_id = :'G' and week = 1 and winner is not null), 0);

select expect('but it still carries live points',
  (select max(greatest(home_points, away_points)) from matchups where league_id = :'G' and week = 1),
  99::numeric);

select expect('an unfinished week counts for nothing in the table',
  (select sum(wins + losses + ties)::int from standings(:'G')), 0);

-- The games finish.
\o /dev/null
update nfl_games set completed = true, state = 'post' where id = 'g1';
select grade_week(:'G', 1);
\o

select expect('a finished week is final',
  (select bool_and(final) from matchups where league_id = :'G' and week = 1), true);

select expect('the higher score wins',
  (select m.slot from matchups x join managers m on m.id = x.winner
    where x.league_id = :'G' and x.week = 1), 'AAA');

select expect('the winner has a win',
  (select wins from standings(:'G') where slot = 'AAA'), 1);

select expect('the loser has a loss',
  (select losses from standings(:'G') where slot = 'BBB'), 1);

select expect('points for and against are recorded',
  (select points_for::int || '/' || points_against::int from standings(:'G') where slot = 'AAA'),
  '99/15');

select expect('the starters are snapshotted',
  (select jsonb_array_length(home_starters) > 0 from matchups
    where league_id = :'G' and week = 1), true);

-- A later roster change must not rewrite a finished week. Moving somebody to
-- a bench proves nothing now — a bench does not mean anything — so this drops
-- the player the result was built on, which under best ball would take the
-- score from 99 back to 20 if a final week could be regraded.
\o /dev/null
delete from roster_slots where league_id = :'G' and player_name = 'Bench A';
select grade_week(:'G', 1);
\o

select expect('a final week is not regraded',
  (select max(greatest(home_points, away_points)) from matchups where league_id = :'G' and week = 1),
  99::numeric);

select expect('and the record still stands',
  (select wins from standings(:'G') where slot = 'AAA'), 1);

select expect('the schedule cannot be rebuilt once a week is final',
  refuses(format('select generate_schedule(%L)', :'G')) like '%schedule is fixed%', true);

select expect('a non-commissioner cannot build the schedule',
  (select refuses(format('select commissioner_generate_schedule(%L)', :'G'))
     from (select signin(:'U2')) _),
  'Only the commissioner can build the schedule');

-- A tie is a tie, not a win for whoever is listed first.
\o /dev/null
\set T3 '99999999-0000-0000-0000-000000000005'
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'T3', 'Tie', 2026, 'AAA', '{"regularWeeks": 1, "starters": {"QB": 1}, "bench": 1}'::jsonb);
insert into managers (league_id, slot, name, franchise) values
  (:'T3', 'AAA', 'A', 'Alpha'), (:'T3', 'BBB', 'B', 'Bravo');
select generate_schedule(:'T3');
insert into roster_slots (league_id, manager_id, player_name, lineup_slot) values
  (:'T3', (select id from managers where league_id = :'T3' and slot = 'AAA'), 'Tie A', 'QB'),
  (:'T3', (select id from managers where league_id = :'T3' and slot = 'BBB'), 'Tie B', 'QB');
insert into player_scores (league_id, week, player_name, points) values
  (:'T3', 1, 'Tie A', 12), (:'T3', 1, 'Tie B', 12);
select grade_week(:'T3', 1);
\o

select expect('an equal score is a tie',
  (select is_tie from matchups where league_id = :'T3' and week = 1), true);

select expect('a tie has no winner',
  (select winner is null from matchups where league_id = :'T3' and week = 1), true);

select expect('a tie is recorded for both',
  (select sum(ties)::int from standings(:'T3')), 2);

\echo ''
\echo '--- column privileges ---'
-- Row-level security says which rows you may touch, not which columns. These
-- check the half that policies do not cover.

\o /dev/null
\set P '99999999-0000-0000-0000-000000000007'
\set P1 'ffff0000-0000-0000-0000-000000000001'
\set P2 'ffff0000-0000-0000-0000-000000000002'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'P', 'Privs', 2026, 'AAA', '{"starters":{"QB":1},"bench":4}'::jsonb);
insert into auth.users (id) values (:'P1'), (:'P2');
insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'P', 'AAA', 'A', 'Alpha', true,  :'P1'),
  (:'P', 'BBB', 'B', 'Bravo', false, :'P2');
insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'P', id, 'Mine', 'BENCH' from managers where league_id = :'P' and slot = 'BBB';
\o

-- The grants are what enforce this, so they are read directly: a test running
-- as the owner would bypass them.
select expect('a manager cannot update is_commissioner',
  has_column_privilege('authenticated', 'managers', 'is_commissioner', 'UPDATE'), false);

select expect('nor waiver_priority',
  has_column_privilege('authenticated', 'managers', 'waiver_priority', 'UPDATE'), false);

-- A manager marks their own notices read and writes nothing else about them.
-- Anybody who could set the body could tell somebody anything at all, in the
-- league's own voice.
select expect('a manager may mark a notice read',
  has_column_privilege('authenticated', 'notices', 'read_at', 'UPDATE'), true);

select expect('but cannot rewrite what it says',
  has_column_privilege('authenticated', 'notices', 'body', 'UPDATE'), false);

select expect('nor who it was for',
  has_column_privilege('authenticated', 'notices', 'manager_id', 'UPDATE'), false);

select expect('nor their own PIN hash',
  has_column_privilege('authenticated', 'managers', 'pin_hash', 'UPDATE'), false);

select expect('nor which auth user they are',
  has_column_privilege('authenticated', 'managers', 'auth_user_id', 'UPDATE'), false);

select expect('but may rename their franchise',
  has_column_privilege('authenticated', 'managers', 'franchise', 'UPDATE'), true);

select expect('a manager cannot rewrite who is on their roster',
  has_column_privilege('authenticated', 'roster_slots', 'player_name', 'UPDATE'), false);

select expect('nor move a player to another manager',
  has_column_privilege('authenticated', 'roster_slots', 'manager_id', 'UPDATE'), false);

select expect('nor relabel how they acquired him',
  has_column_privilege('authenticated', 'roster_slots', 'acquired', 'UPDATE'), false);

select expect('but may set who starts',
  has_column_privilege('authenticated', 'roster_slots', 'lineup_slot', 'UPDATE'), true);

-- The trade-forgery guard keys on the current role, which cannot be switched
-- from inside a function, so those checks live in tests/forgery.sql and are
-- run separately by scripts/test-db.sh.

\echo ''
\echo '--- the commissioner is one franchise ---'

\o /dev/null
\set C '99999999-0000-0000-0000-000000000008'
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'C', 'Office', 2026, 'STL', '{"starters":{"QB":1},"bench":2}'::jsonb);

insert into managers (league_id, slot, name, franchise) values
  (:'C', 'STL', 'Open', 'Steel Cartel'),
  (:'C', 'BLZ', 'Open', 'Blaze Syndicate'),
  (:'C', 'RVN', 'Open', 'Ravenous');
\o

select expect('the named franchise holds the office',
  (select slot from managers where league_id = :'C' and is_commissioner), 'STL');

select expect('and it is the only one',
  (select count(*)::int from managers where league_id = :'C' and is_commissioner), 1);

-- Inserting a franchise that claims the office does not get it.
\o /dev/null
insert into managers (league_id, slot, name, franchise, is_commissioner)
values (:'C', 'HELX', 'Open', 'Helix Nine', true);
\o

select expect('a new franchise cannot arrive as commissioner',
  (select is_commissioner from managers where league_id = :'C' and slot = 'HELX'), false);

select expect('the office is still only Steel Cartel',
  (select string_agg(slot, ',') from managers where league_id = :'C' and is_commissioner), 'STL');

-- Nor can an existing one take it, even writing directly as the owner.
\o /dev/null
update managers set is_commissioner = true where league_id = :'C' and slot = 'BLZ';
\o

select expect('an existing franchise cannot take the office',
  (select is_commissioner from managers where league_id = :'C' and slot = 'BLZ'), false);

select expect('nor can Steel Cartel be stripped of it',
  (select is_commissioner from managers where league_id = :'C' and slot = 'STL'), true);

\o /dev/null
update managers set is_commissioner = false where league_id = :'C' and slot = 'STL';
\o

select expect('even setting it false directly does not stick',
  (select is_commissioner from managers where league_id = :'C' and slot = 'STL'), true);

select expect('a browser session cannot move the office',
  has_column_privilege('authenticated', 'leagues', 'commissioner_slot', 'UPDATE'), false);

select expect('but may still save league settings',
  has_column_privilege('authenticated', 'leagues', 'settings', 'UPDATE'), true);

select expect('and the draft date',
  has_column_privilege('authenticated', 'leagues', 'draft_at', 'UPDATE'), true);

-- Handing the office over is deliberate, with the service key.
\o /dev/null
update leagues set commissioner_slot = 'BLZ' where id = :'C';
update managers m set is_commissioner = (m.slot = l.commissioner_slot)
  from leagues l where l.id = m.league_id and m.league_id = :'C';
\o

select expect('the owner can hand the office over',
  (select slot from managers where league_id = :'C' and is_commissioner), 'BLZ');

select expect('and it is still held by exactly one',
  (select count(*)::int from managers where league_id = :'C' and is_commissioner), 1);

\echo ''
\echo '--- resizing rebuilds the season ---'

\o /dev/null
\set R  '99999999-0000-0000-0000-000000000009'
\set R1 'a9990000-0000-0000-0000-000000000001'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'R', 'Resize', 2026, 'STL', '{"rounds": 2}'::jsonb);

insert into auth.users (id) values (:'R1');

-- The office holder sorts near the end of the alphabet on purpose. Removal
-- runs from the back, so this is exactly the arrangement that used to delete
-- the commissioner's own franchise and fail on the admin log's foreign key.
insert into managers (league_id, slot, name, franchise)
select :'R', 'F' || lpad(i::text, 2, '0'), 'Open', 'Franchise ' || i
  from generate_series(1, 11) i;

insert into managers (league_id, slot, name, franchise, auth_user_id)
values (:'R', 'STL', 'Boss', 'Steel Cartel', :'R1');

select signin(:'R1');
select generate_schedule(:'R');
\o

select expect('the twelve-team season starts out right',
  (select max(week)::int || '/' || count(*)::int from matchups where league_id = :'R'),
  '16/96');

-- The bug: this used to rebuild the board and leave the season alone, so the
-- departed franchises' fixtures cascaded out and left a twelve-team shape with
-- holes in it — sixteen weeks, sixty-six games, two franchises idle a week.
\o /dev/null
select set_team_count(:'R', 10);
\o

select expect('shrinking leaves the right number of franchises',
  (select count(*)::int from managers where league_id = :'R'), 10);

select expect('and never removes the commissioner',
  (select slot from managers where league_id = :'R' and is_commissioner), 'STL');

select expect('the divisions are evened up, not left lopsided',
  (select string_agg(division || ':' || n, ' ' order by division) from (
     select division, count(*) n from managers where league_id = :'R' group by division
   ) d), 'North:5 South:5');

select expect('the season is regenerated at the new size',
  (select max(week)::int || '/' || count(*)::int from matchups where league_id = :'R'),
  '14/70');

select expect('and the new length is written back to the league',
  (select (settings ->> 'regularWeeks')::int from leagues where id = :'R'), 14);

select expect('everybody plays fourteen games',
  (select bool_and(n = 14) from (
     select m, count(*) n from matchups, lateral (values (home_manager), (away_manager)) v(m)
      where league_id = :'R' group by m
   ) per_team), true);

select expect('nobody appears twice in a week',
  (select count(*)::int from (
     select week, m from matchups, lateral (values (home_manager), (away_manager)) v(m)
      where league_id = :'R'
      group by week, m having count(*) > 1
   ) dupes), 0);

select expect('the full round robin seats every franchise every week',
  (select bool_and(n = 5) from (
     select week, count(*) n from matchups where league_id = :'R' and week <= 9 group by week
   ) per_week), true);

select expect('divisional rivals still meet twice',
  (select bool_and(n = 2) from (
     select count(*) n from matchups x
       join managers h on h.id = x.home_manager
       join managers a on a.id = x.away_manager
      where x.league_id = :'R' and h.division = a.division
      group by least(x.home_manager::text, x.away_manager::text),
               greatest(x.home_manager::text, x.away_manager::text)
   ) pairs), true);

select expect('the board is rebuilt at the new size too',
  (select count(*)::int from draft_picks where league_id = :'R'), 20);

-- Rebalancing on its own: it moves as few franchises as it can, and it leaves
-- a league that is already close enough entirely alone.
\o /dev/null
update managers set division = 'North'
 where id = (select id from managers where league_id = :'R' and division = 'South'
              order by slot limit 1);
\o

select expect('a six-four split takes one move to fix', rebalance_divisions(:'R'), 1);

select expect('and comes out even',
  (select string_agg(division || ':' || n, ' ' order by division) from (
     select division, count(*) n from managers where league_id = :'R' group by division
   ) d), 'North:5 South:5');

select expect('an even league is left alone', rebalance_divisions(:'R'), 0);

\o /dev/null
insert into managers (league_id, slot, name, franchise) values (:'R', 'ODD', 'O', 'Odd One');
select assign_missing_divisions(:'R');
\o

select expect('an odd league is close enough at one apart', rebalance_divisions(:'R'), 0);

select expect('so it stays six and five',
  (select string_agg(n::text, '/' order by n desc) from (
     select count(*) n from managers where league_id = :'R' group by division
   ) d), '6/5');

-- A season under way fixes the shape as firmly as a made pick does.
\o /dev/null
select set_team_count(:'R', 10);
update matchups set final = true where league_id = :'R' and week = 1;
\o

select expect('a played week freezes the league size',
  refuses(format('select set_team_count(%L, 8)', :'R')),
  'Weeks have already been played — the league size is fixed now');

select expect('and the season survives the refusal',
  (select max(week)::int || '/' || count(*)::int from matchups where league_id = :'R'),
  '14/70');

\echo ''
\echo '--- repairing a schedule left over from a bigger league ---'

\o /dev/null
\set Q '99999999-0000-0000-0000-000000000010'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'Q', 'Repair', 2026, 'F01', '{"rounds": 2}'::jsonb);

insert into managers (league_id, slot, name, franchise)
select :'Q', 'F' || lpad(i::text, 2, '0'), 'Open', 'Franchise ' || i
  from generate_series(1, 12) i;

select generate_schedule(:'Q');

create temp table before_repair as
select md5(string_agg(week || ':' || home_manager || ':' || away_manager, ','
             order by week, home_manager, away_manager)) h
  from matchups where league_id = :'Q';
\o

select expect('a healthy league is left alone', repair_schedule(:'Q'), false);

select expect('right down to the fixtures',
  (select md5(string_agg(week || ':' || home_manager || ':' || away_manager, ','
                order by week, home_manager, away_manager))
     from matchups where league_id = :'Q'),
  (select h from before_repair));

-- Break it the way the old set_team_count did: drop two franchises from one
-- division and leave the season exactly as it was.
\o /dev/null
delete from managers
 where id in (select id from managers
               where league_id = :'Q' and division = 'North'
               order by slot desc limit 2);
\o

select expect('which leaves a twelve-team season for ten franchises',
  (select max(week)::int || '/' || count(*)::int from matchups where league_id = :'Q'),
  '16/66');

select expect('and lopsided divisions',
  (select string_agg(division || ':' || n, ' ' order by division) from (
     select division, count(*) n from managers where league_id = :'Q' group by division
   ) d), 'North:4 South:6');

select expect('the repair spots it', repair_schedule(:'Q'), true);

select expect('and rebuilds the season the league actually implies',
  (select max(week)::int || '/' || count(*)::int from matchups where league_id = :'Q'),
  '14/70');

select expect('evening the divisions on the way past',
  (select string_agg(division || ':' || n, ' ' order by division) from (
     select division, count(*) n from managers where league_id = :'Q' group by division
   ) d), 'North:5 South:5');

select expect('everybody plays fourteen again',
  (select bool_and(n = 14) from (
     select m, count(*) n from matchups, lateral (values (home_manager), (away_manager)) v(m)
      where league_id = :'Q' group by m
   ) per_team), true);

select expect('running it a second time changes nothing', repair_schedule(:'Q'), false);

-- Five to a division leaves one from each over in every rematch week, and
-- they play each other: five games a week, and the repair is content with it.
select expect('the two left over in a rematch week play each other',
  (select bool_and(n = 5) from (
     select week, count(*) n from matchups where league_id = :'Q' and week > 9 group by week
   ) per_week), true);

-- Once a week has been played the season is history, however wrong it looks.
\o /dev/null
update matchups set final = true where league_id = :'Q' and week = 1;
delete from managers
 where id = (select id from managers where league_id = :'Q' and division = 'South'
              order by slot desc limit 1);

create temp table mid_season as
select md5(string_agg(week || ':' || home_manager || ':' || away_manager, ','
             order by week, home_manager, away_manager)) h
  from matchups where league_id = :'Q';
\o

select expect('a season under way is never rebuilt', repair_schedule(:'Q'), false);

select expect('however badly it now matches the league',
  (select md5(string_agg(week || ':' || home_manager || ':' || away_manager, ','
                order by week, home_manager, away_manager))
     from matchups where league_id = :'Q'),
  (select h from mid_season));

-- A league that has never had a schedule generated has nothing to compare
-- against, so the repair leaves it be rather than inventing one.
\o /dev/null
\set Q2 '99999999-0000-0000-0000-000000000011'
insert into leagues (id, name, season, commissioner_slot)
values (:'Q2', 'Unscheduled', 2026, 'F01');
insert into managers (league_id, slot, name, franchise)
select :'Q2', 'F' || lpad(i::text, 2, '0'), 'Open', 'Franchise ' || i
  from generate_series(1, 8) i;
\o

select expect('a league with no schedule yet has nothing to repair',
  repair_schedule(:'Q2'), false);

select expect('and is not given one behind the commissioner''s back',
  (select count(*)::int from matchups where league_id = :'Q2'), 0);

\echo ''
\echo '--- resetting the draft ---'

\o /dev/null
\set X  '99999999-0000-0000-0000-000000000012'
\set X1 'a9990000-0000-0000-0000-000000000011'
\set X2 'a9990000-0000-0000-0000-000000000012'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'X', 'Reset', 2026, 'AAA', '{"rounds": 3, "starters": {"QB": 1}, "bench": 5}'::jsonb);

insert into auth.users (id) values (:'X1'), (:'X2');

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'X', 'AAA', 'One', 'Alpha', :'X1'),
  (:'X', 'BBB', 'Two', 'Bravo', :'X2');

select signin(:'X1');
select rebuild_draft_board(:'X');
update leagues set draft_state = 'running', pick_started_at = now() where id = :'X';

-- A draft in progress, plus everything that hangs off one: a trade agreed but
-- not executed, a pending claim, a listing, and a manager's own queue.
select make_pick(:'X', 'Alpha One');
select signin(:'X2');
select make_pick(:'X', 'Bravo One');
select signin(:'X2');
select make_pick(:'X', 'Bravo Two');
select signin(:'X1');
select make_pick(:'X', 'Alpha Two');

insert into trades (league_id, from_manager, to_manager, offer, status, from_accepted, to_accepted)
values (:'X',
  (select id from managers where league_id = :'X' and slot = 'AAA'),
  (select id from managers where league_id = :'X' and slot = 'BBB'),
  '{"give": ["Alpha One"], "get": ["Bravo One"]}'::jsonb, 'agreed', true, true);

insert into waiver_claims (league_id, manager_id, add_player, drop_player)
values (:'X', (select id from managers where league_id = :'X' and slot = 'BBB'),
        'Somebody Else', 'Bravo One');

insert into trade_block (league_id, player_name, manager_id)
values (:'X', 'Alpha One', (select id from managers where league_id = :'X' and slot = 'AAA'));

insert into draft_queue (league_id, manager_id, player_name, rank)
values (:'X', (select id from managers where league_id = :'X' and slot = 'AAA'), 'Wanted Later', 1);
\o

select expect('four picks are in the book',
  (select count(*)::int from draft_picks where league_id = :'X' and player_name is not null), 4);

select expect('a manager cannot reset the draft',
  (select refuses(format('select reset_draft(%L)', :'X'))
     from (select signin(:'X2')) _),
  'Only the commissioner can reset the draft');

select expect('and nothing was undone by the attempt',
  (select count(*)::int from roster_slots where league_id = :'X'), 4);

\o /dev/null
select signin(:'X1');
select reset_draft(:'X');
\o

select expect('the rosters are empty',
  (select count(*)::int from roster_slots where league_id = :'X'), 0);

select expect('no pick has a player on it',
  (select count(*)::int from draft_picks where league_id = :'X' and player_name is not null), 0);

select expect('but the board is still there, at the league size',
  (select count(*)::int from draft_picks where league_id = :'X'), 6);

select expect('and it snakes the way a fresh board does',
  (select string_agg(m.slot, ',' order by p.overall) from draft_picks p
     join managers m on m.id = p.manager_id
    where p.league_id = :'X'), 'AAA,BBB,BBB,AAA,AAA,BBB');

select expect('the room is closed again',
  (select draft_state from leagues where id = :'X'), 'pending');

select expect('back on the first pick',
  (select current_pick from leagues where id = :'X'), 1);

select expect('with nobody on the clock',
  (select pick_started_at from leagues where id = :'X'), null::timestamptz);

select expect('the standing offer is declined, not left unrunnable',
  (select status from trades where league_id = :'X'), 'declined');

select expect('the pending claim is cancelled',
  (select status from waiver_claims where league_id = :'X'), 'cancelled');

select expect('and says why',
  (select reason from waiver_claims where league_id = :'X'), 'The draft was reset');

select expect('nobody is shopping anybody',
  (select count(*)::int from trade_block where league_id = :'X'), 0);

select expect('a manager keeps their own queue',
  (select player_name from draft_queue where league_id = :'X'), 'Wanted Later');

select expect('the reset is on the record',
  (select detail ->> 'picks_undone' from admin_log
    where league_id = :'X' and action = 'draft_reset'), '4');

select expect('and the rosters were photographed before they went',
  (select jsonb_array_length(payload) from roster_backups
    where league_id = :'X' and kind = 'draft_reset'), 4);

-- The whole point of resetting: draft it again from the top.
\o /dev/null
update leagues set draft_state = 'running', pick_started_at = now() where id = :'X';
\o

select expect('a player taken in the old draft can be taken again',
  (select refuses(format('select make_pick(%L, %L)', :'X', 'Alpha One'))
     from (select signin(:'X1')) _),
  null::text);

-- Once a week is graded the rosters are part of the record.
\o /dev/null
select signin(:'X1');
select reset_draft(:'X');
select generate_schedule(:'X');
update matchups set final = true where league_id = :'X' and week = 1;
\o

select expect('a played week closes the door on resetting',
  refuses(format('select reset_draft(%L)', :'X')),
  'Weeks have already been played — the draft cannot be reset now');

\echo ''
\echo '--- resetting the league ---'

\o /dev/null
\set Y  '99999999-0000-0000-0000-000000000013'
\set Y1 'a9990000-0000-0000-0000-000000000021'
\set Y2 'a9990000-0000-0000-0000-000000000022'

insert into leagues (id, name, season, commissioner_slot, settings, lottery_order)
values (:'Y', 'Wipe', 2026, 'AAA', '{"rounds": 2, "starters": {"QB": 1}, "bench": 5}'::jsonb,
        array['BBB', 'AAA']);

insert into auth.users (id) values (:'Y1'), (:'Y2');

insert into managers (league_id, slot, name, franchise, auth_user_id, ready) values
  (:'Y', 'AAA', 'Boss', 'Alpha', :'Y1', true),
  (:'Y', 'BBB', 'Two',  'Bravo', :'Y2', true);

update managers set pin_hash = 'hashed' where league_id = :'Y';

select signin(:'Y1');
select rebuild_draft_board(:'Y');
update leagues set draft_state = 'running', pick_started_at = now() where id = :'Y';

-- A league with a season's worth of everything in it. The lottery order above
-- puts Bravo on the clock first, which is the point of setting one.
select signin(:'Y2');
select make_pick(:'Y', 'Bravo One');
select signin(:'Y1');
select make_pick(:'Y', 'Alpha One');

select generate_schedule(:'Y');
update matchups set final = true, home_points = 101, winner = home_manager
 where league_id = :'Y' and week = 1;

insert into player_scores (league_id, week, player_name, points) values (:'Y', 1, 'Alpha One', 22);
insert into trade_block (league_id, player_name, manager_id)
values (:'Y', 'Alpha One', (select id from managers where league_id = :'Y' and slot = 'AAA'));
insert into waiver_claims (league_id, manager_id, add_player)
values (:'Y', (select id from managers where league_id = :'Y' and slot = 'BBB'), 'Somebody');
insert into draft_queue (league_id, manager_id, player_name, rank)
values (:'Y', (select id from managers where league_id = :'Y' and slot = 'AAA'), 'Wanted', 1);
insert into nfl_games (id, season, week, starts_at, home_team, away_team)
values ('evt-reset', 2026, 1, now(), 'BUF', 'MIA');
insert into pickem_picks (league_id, manager_id, game_id, pick)
values (:'Y', (select id from managers where league_id = :'Y' and slot = 'AAA'), 'evt-reset', 'BUF');
\o

select expect('a played week does not stop a league reset the way it stops a draft reset',
  refuses(format('select reset_draft(%L)', :'Y')),
  'Weeks have already been played — the draft cannot be reset now');

select expect('a manager cannot reset the league',
  (select refuses(format('select reset_league(%L)', :'Y'))
     from (select signin(:'Y2')) _),
  'Only the commissioner can reset the league');

select expect('and nothing was wiped by the attempt',
  (select count(*)::int from roster_slots where league_id = :'Y'), 2);

\o /dev/null
select signin(:'Y1');
select reset_league(:'Y');
\o

select expect('the rosters are gone',
  (select count(*)::int from roster_slots where league_id = :'Y'), 0);

select expect('the season is gone, played weeks and all',
  (select count(*)::int from matchups where league_id = :'Y'), 0);

select expect('so are the scores',
  (select count(*)::int from player_scores where league_id = :'Y'), 0);

select expect('the transaction log is cleared',
  (select count(*)::int from transactions where league_id = :'Y'), 0);

select expect('claims, trade block, queues and pick-em go too',
  (select (select count(*) from waiver_claims where league_id = :'Y')
        + (select count(*) from trade_block  where league_id = :'Y')
        + (select count(*) from draft_queue  where league_id = :'Y')
        + (select count(*) from pickem_picks where league_id = :'Y'))::int, 0);

select expect('the board is redrawn empty',
  (select count(*)::int from draft_picks where league_id = :'Y' and player_name is not null), 0);

select expect('and is still the right size',
  (select count(*)::int from draft_picks where league_id = :'Y'), 4);

select expect('the room is closed',
  (select draft_state || ':' || current_pick from leagues where id = :'Y'), 'pending:1');

select expect('the lottery is not carried into a season that is not happening',
  (select lottery_order from leagues where id = :'Y'), null::text[]);

-- What survives is the point: the league, not what happened in it.
select expect('the franchises are still here',
  (select count(*)::int from managers where league_id = :'Y'), 2);

select expect('nobody has to sign up again',
  (select count(*)::int from managers where league_id = :'Y' and pin_hash is not null), 2);

select expect('the commissioner is still the commissioner',
  (select slot from managers where league_id = :'Y' and is_commissioner), 'AAA');

select expect('waiver order goes back to the order the league was written in',
  (select string_agg(slot || ':' || waiver_priority, ' ' order by slot)
     from managers where league_id = :'Y'), 'AAA:1 BBB:2');

select expect('and nobody is marked ready for a draft that has not happened',
  (select bool_and(not ready) from managers where league_id = :'Y'), true);

select expect('the rosters were photographed on the way past',
  (select jsonb_array_length(payload) from roster_backups
    where league_id = :'Y' and kind = 'league_reset'), 2);

select expect('the photograph names the franchise, not just an id',
  (select payload -> 0 ->> 'slot' from roster_backups
    where league_id = :'Y' and kind = 'league_reset'), 'AAA');

select expect('and the reset is on the record',
  (select detail ->> 'weeks_played' from admin_log
    where league_id = :'Y' and action = 'league_reset'), '1');

-- Releasing the franchises as well, which is the other thing a reset can mean.
\o /dev/null
update managers set pin_hash = 'hashed', name = 'Two'
 where league_id = :'Y' and slot = 'BBB';
select reset_league(:'Y', true);
\o

select expect('a released franchise is open again',
  (select name || '/' || coalesce(pin_hash, 'none') from managers
    where league_id = :'Y' and slot = 'BBB'), 'Open/none');

select expect('but the commissioner keeps their own way in',
  (select coalesce(pin_hash, 'none') from managers
    where league_id = :'Y' and slot = 'AAA'), 'hashed');

select expect('so the office is still reachable afterwards',
  (select refuses(format('select reset_league(%L)', :'Y'))), null::text);

\echo ''
\echo '--- draft settings ---'

\o /dev/null
\set Z  '99999999-0000-0000-0000-000000000014'
\set Z1 'a9990000-0000-0000-0000-000000000031'
\set Z2 'a9990000-0000-0000-0000-000000000032'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'Z', 'Settings', 2026, 'AAA', '{"rounds": 2, "pickSeconds": 90}'::jsonb);

insert into auth.users (id) values (:'Z1'), (:'Z2');

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'Z', 'AAA', 'One',   'Alpha',   :'Z1'),
  (:'Z', 'BBB', 'Two',   'Bravo',   :'Z2'),
  (:'Z', 'CCC', 'Three', 'Charlie', null);

select signin(:'Z1');
select rebuild_draft_board(:'Z');
\o

select expect('the board starts in slot order',
  (select string_agg(m.slot, ',' order by p.overall) from draft_picks p
     join managers m on m.id = p.manager_id
    where p.league_id = :'Z' and p.round = 1), 'AAA,BBB,CCC');

select expect('a manager cannot set the order',
  (select refuses(format('select set_draft_order(%L, ''{CCC,AAA,BBB}''::text[])', :'Z'))
     from (select signin(:'Z2')) _),
  'Only the commissioner can set the draft order');

\o /dev/null
select signin(:'Z1');
select set_draft_order(:'Z', '{CCC,AAA,BBB}'::text[]);
\o

select expect('the commissioner sets it',
  (select array_to_string(lottery_order, ',') from leagues where id = :'Z'), 'CCC,AAA,BBB');

select expect('and the board is redrawn to match',
  (select string_agg(m.slot, ',' order by p.overall) from draft_picks p
     join managers m on m.id = p.manager_id
    where p.league_id = :'Z' and p.round = 1), 'CCC,AAA,BBB');

select expect('which still snakes',
  (select string_agg(m.slot, ',' order by p.overall) from draft_picks p
     join managers m on m.id = p.manager_id
    where p.league_id = :'Z' and p.round = 2), 'BBB,AAA,CCC');

select expect('an order that drops a franchise is refused',
  refuses(format('select set_draft_order(%L, ''{AAA,BBB}''::text[])', :'Z')),
  'The order must list all 3 franchises, not 2');

select expect('and one that names a franchise twice',
  refuses(format('select set_draft_order(%L, ''{AAA,AAA,BBB}''::text[])', :'Z'))
    like '%does not name this league%', true);

select expect('nor one naming a franchise from somewhere else',
  refuses(format('select set_draft_order(%L, ''{AAA,BBB,ZZZ}''::text[])', :'Z'))
    like '%does not name this league%', true);

\o /dev/null
update leagues set draft_state = 'running', pick_started_at = now() where id = :'Z';
select make_pick(:'Z', 'Somebody Good',
  (select id from managers where league_id = :'Z' and slot = 'CCC'));
\o

select expect('the order is fixed once a pick is made',
  refuses(format('select set_draft_order(%L, ''{AAA,BBB,CCC}''::text[])', :'Z')),
  'The draft has already started — the order is fixed now');

\echo ''
\echo '--- the clock ---'

\o /dev/null
update leagues set pick_started_at = now() where id = :'Z';
\o

select expect('a manager cannot move the clock',
  (select refuses(format('select nudge_clock(%L, 30)', :'Z'))
     from (select signin(:'Z2')) _),
  'Only the commissioner can change the clock');

\o /dev/null
select signin(:'Z1');
\o

-- Asserted as a range rather than a number: now() moves between statements,
-- so the exact remaining depends on how fast the test ran. The claim is that
-- thirty seconds were added, not that the clock reads any particular value.
select expect('the commissioner adds thirty seconds',
  (select (nudge_clock(:'Z', 30) ->> 'remaining')::int > 90
      and (nudge_clock(:'Z', -30) ->> 'remaining')::int <= 90), true);

select expect('and can take them away again',
  (select (nudge_clock(:'Z', -30) ->> 'remaining')::int <= 60), true);

select expect('taking away more than is there leaves a few seconds, not none',
  (select (nudge_clock(:'Z', -600) ->> 'remaining')::int between 1 and 6), true);

select expect('the clock does not move by more than ten minutes',
  refuses(format('select nudge_clock(%L, 900)', :'Z')),
  'Ten minutes either way is the most the clock moves');

\o /dev/null
select set_draft_state(:'Z', 'paused');
\o

select expect('and there is nothing to move when the draft is paused',
  refuses(format('select nudge_clock(%L, 30)', :'Z')),
  'Nobody is on the clock');

\echo ''
\echo '--- letting somebody go ---'

\o /dev/null
\set R2  '99999999-0000-0000-0000-000000000015'
\set RA  'a9990000-0000-0000-0000-000000000041'
\set RB  'a9990000-0000-0000-0000-000000000042'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'R2', 'Leavers', 2026, 'AAA', '{"rounds": 2}'::jsonb);

insert into auth.users (id) values (:'RA'), (:'RB');

insert into managers (league_id, slot, name, franchise, auth_user_id, ready) values
  (:'R2', 'AAA', 'Boss',   'Alpha',  :'RA', true),
  (:'R2', 'BBB', 'Quitter','Bravo',  :'RB', true),
  (:'R2', 'CCC', 'Open',   'Charlie', null, false);

update managers set pin_hash = 'hashed' where league_id = :'R2' and auth_user_id is not null;

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
select :'R2', id, 'Their Best Player', 'BENCH'
  from managers where league_id = :'R2' and slot = 'BBB';

select signin(:'RA');
\o

select expect('a manager cannot let anybody go',
  (select refuses(format('select release_franchise(%L)',
     (select id from managers where league_id = :'R2' and slot = 'AAA')))
     from (select signin(:'RB')) _),
  'Only the commissioner can release a franchise');

\o /dev/null
select signin(:'RA');
\o

select expect('nor can the commissioner let themselves go',
  refuses(format('select release_franchise(%L)',
    (select id from managers where league_id = :'R2' and slot = 'AAA'))),
  'The commissioner cannot release their own franchise');

select expect('and an open franchise has nobody to let go',
  refuses(format('select release_franchise(%L)',
    (select id from managers where league_id = :'R2' and slot = 'CCC'))),
  'Nobody holds that franchise');

\o /dev/null
select release_franchise((select id from managers where league_id = :'R2' and slot = 'BBB'));
\o

select expect('the person is gone',
  (select coalesce(pin_hash, 'none') || '/' || coalesce(auth_user_id::text, 'none') || '/' || name
     from managers where league_id = :'R2' and slot = 'BBB'), 'none/none/Open');

select expect('and is not left marked ready',
  (select ready from managers where league_id = :'R2' and slot = 'BBB'), false);

select expect('but the franchise stays',
  (select franchise from managers where league_id = :'R2' and slot = 'BBB'), 'Bravo');

select expect('with its roster intact for whoever comes next',
  (select count(*)::int from roster_slots r
     join managers m on m.id = r.manager_id
    where m.league_id = :'R2' and m.slot = 'BBB'), 1);

select expect('the league is still the same size',
  (select count(*)::int from managers where league_id = :'R2'), 3);

select expect('and the seat is open to be claimed',
  (select pin_hash is null from managers where league_id = :'R2' and slot = 'BBB'), true);

select expect('it is on the record, with who it was',
  (select detail ->> 'was' from admin_log
    where league_id = :'R2' and action = 'franchise_released'), 'Quitter');

select expect('and letting go of nobody twice is refused',
  refuses(format('select release_franchise(%L)',
    (select id from managers where league_id = :'R2' and slot = 'BBB'))),
  'Nobody holds that franchise');

\echo ''
\echo '--- what counts as a name somebody chose ---'

-- ---------------------------------------------------------------------------
-- What counts as a name somebody chose
-- ---------------------------------------------------------------------------
-- Two of these names this app made up, and one a manager did. The difference
-- decides whether a franchise keeps its name when its manager leaves.

select expect('the open name is a default',
  (select is_default_franchise_name(open_team_name())), true);

select expect('so is a name derived from a first name',
  (select is_default_franchise_name('Dana''s Team')), true);

select expect('so is a seeded slot number',
  (select is_default_franchise_name('Franchise 7')), true);

select expect('and so is no name at all',
  (select is_default_franchise_name(null)), true);

select expect('but a name somebody chose is not',
  (select is_default_franchise_name('Steel Cartel')), false);

select expect('nor is one that merely mentions a team',
  (select is_default_franchise_name('Team Steel')), false);

-- Bravo above kept its name through a release. A franchise still carrying the
-- name this app gave it does not: it goes back to being an open seat by name
-- as well as in fact, so the sign-up cards do not offer "Quitter's Team".
\o /dev/null
update managers set franchise = 'Quitter''s Team', name = 'Quitter',
       pin_hash = 'hashed', auth_user_id = :'RB'
  where league_id = :'R2' and slot = 'BBB';
select release_franchise((select id from managers where league_id = :'R2' and slot = 'BBB'));
\o

select expect('a franchise named after its manager reopens under the open name',
  (select franchise from managers where league_id = :'R2' and slot = 'BBB'), 'Open Team');

\echo ''
\echo '--- draft picks as property ---'

\set P  '99999999-0000-0000-0000-000000000016'
\set PA 'aaaa0000-0000-0000-0000-000000000030'
\set PB 'aaaa0000-0000-0000-0000-000000000031'
\set PC 'aaaa0000-0000-0000-0000-000000000032'

\o /dev/null
insert into leagues (id, name, season, inaugural_season, commissioner_slot, settings)
values (:'P', 'Dynasty', 2026, 2026, 'AAA',
        '{"rounds": 2, "rookieRounds": 3, "regularWeeks": 3, "starters": {"QB": 1}, "bench": 1}'::jsonb);

insert into auth.users (id) values (:'PA'), (:'PB'), (:'PC');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'P', 'AAA', 'Ada',  'Alpha',   true,  :'PA'),
  (:'P', 'BBB', 'Bo',   'Bravo',   false, :'PB'),
  (:'P', 'CCC', 'Cass', 'Charlie', false, :'PC');

select award_draft_picks(:'P', 2026);
select award_draft_picks(:'P');
select signin(:'PA');
\o

select expect('the inaugural draft uses the league''s own round count',
  (select count(*)::int from draft_pick_assets where league_id = :'P' and season = 2026), 6);

select expect('and next season is a rookie draft, which is shorter',
  (select count(*)::int from draft_pick_assets where league_id = :'P' and season = 2027), 9);

select expect('every franchise starts out holding its own',
  (select bool_and(manager_id = origin_manager) from draft_pick_assets
    where league_id = :'P'), true);

select expect('the inaugural draft is not currency',
  (select picks_are_tradeable(:'P', 2026)), false);

select expect('but next season is',
  (select picks_are_tradeable(:'P', 2027)), true);

-- ---------------------------------------------------------------------------
-- Order is the inverse of the record
-- ---------------------------------------------------------------------------
\o /dev/null
-- Charlie loses twice, Bravo splits, Alpha wins twice.
insert into matchups (league_id, week, home_manager, away_manager,
                      home_points, away_points, winner, is_tie, final)
select :'P', 1,
       (select id from managers where league_id = :'P' and slot = 'AAA'),
       (select id from managers where league_id = :'P' and slot = 'CCC'),
       120, 80,
       (select id from managers where league_id = :'P' and slot = 'AAA'), false, true;

insert into matchups (league_id, week, home_manager, away_manager,
                      home_points, away_points, winner, is_tie, final)
select :'P', 2,
       (select id from managers where league_id = :'P' and slot = 'AAA'),
       (select id from managers where league_id = :'P' and slot = 'BBB'),
       110, 90,
       (select id from managers where league_id = :'P' and slot = 'AAA'), false, true;

insert into matchups (league_id, week, home_manager, away_manager,
                      home_points, away_points, winner, is_tie, final)
select :'P', 3,
       (select id from managers where league_id = :'P' and slot = 'BBB'),
       (select id from managers where league_id = :'P' and slot = 'CCC'),
       100, 70,
       (select id from managers where league_id = :'P' and slot = 'BBB'), false, true;

select set_draft_pick_order(:'P', 2027);
\o

-- Charlie 0-2, Bravo 1-1, Alpha 2-0. The worst record picks first.
select expect('the worst record picks first, the best last',
  (select string_agg(m.slot, ' ' order by a.slot)
     from draft_pick_assets a join managers m on m.id = a.origin_manager
    where a.league_id = :'P' and a.season = 2027 and a.round = 1), 'CCC BBB AAA');

select expect('and every round is in that same order',
  (select bool_and(same) from (
     select count(distinct ord) = 1 as same from (
       select a.round, string_agg(m.slot, ' ' order by a.slot) as ord
         from draft_pick_assets a join managers m on m.id = a.origin_manager
        where a.league_id = :'P' and a.season = 2027
        group by a.round
     ) rounds
   ) x), true);

-- Points break a tie between identical records: 100 points scored is a worse
-- season than 120, and gets the earlier pick.
\o /dev/null
update matchups set final = false where league_id = :'P';
select set_draft_pick_order(:'P', 2027);
\o

select expect('with nothing graded the order is stable rather than random',
  (select string_agg(m.slot, ' ' order by a.slot)
     from draft_pick_assets a join managers m on m.id = a.origin_manager
    where a.league_id = :'P' and a.season = 2027 and a.round = 1), 'AAA BBB CCC');

\o /dev/null
update matchups set final = true where league_id = :'P';
select set_draft_pick_order(:'P', 2027);
\o

-- ---------------------------------------------------------------------------
-- Trading them
-- ---------------------------------------------------------------------------
\set PICK '(select id from draft_pick_assets a join managers m on m.id = a.origin_manager where a.league_id = :''P'' and a.season = 2027 and a.round = 1 and m.slot = ''CCC'')'

\o /dev/null
-- This league plays a three-week season, so the default deadline lands in
-- week one and every trade below would be refused on the calendar rather than
-- on what these checks are about. Turned off explicitly; the deadline has its
-- own section further down.
update leagues set settings = settings || '{"tradeDeadlineWeek": 0}'::jsonb where id = :'P';
-- Charlie sends their first-rounder to Alpha for nothing, which is Charlie's
-- business. Both accept, Alpha executes.
insert into trades (id, league_id, from_manager, to_manager, offer,
                    status, from_accepted, to_accepted)
select 'dddd0000-0000-0000-0000-000000000001', :'P',
       (select id from managers where league_id = :'P' and slot = 'CCC'),
       (select id from managers where league_id = :'P' and slot = 'AAA'),
       jsonb_build_object('give', '[]'::jsonb, 'get', '[]'::jsonb,
         'givePicks', jsonb_build_array(
           (select a.id from draft_pick_assets a join managers m on m.id = a.origin_manager
             where a.league_id = :'P' and a.season = 2027 and a.round = 1 and m.slot = 'CCC')),
         'getPicks', '[]'::jsonb),
       'agreed', true, true;

select execute_trade('dddd0000-0000-0000-0000-000000000001');
\o

select expect('a traded pick changes hands',
  (select m.slot from draft_pick_assets a join managers m on m.id = a.manager_id
     where a.league_id = :'P' and a.season = 2027 and a.round = 1
       and a.origin_manager = (select id from managers where league_id = :'P' and slot = 'CCC')),
  'AAA');

select expect('but it is still Charlie''s pick, so it still falls first',
  (select a.slot from draft_pick_assets a
     where a.league_id = :'P' and a.season = 2027 and a.round = 1
       and a.origin_manager = (select id from managers where league_id = :'P' and slot = 'CCC')),
  1);

select expect('Alpha now holds two first-rounders',
  (select count(*)::int from draft_pick_assets a
     where a.league_id = :'P' and a.season = 2027 and a.round = 1
       and a.manager_id = (select id from managers where league_id = :'P' and slot = 'AAA')), 2);

-- Trading the same pick twice is refused: Charlie no longer holds it.
\o /dev/null
insert into trades (id, league_id, from_manager, to_manager, offer,
                    status, from_accepted, to_accepted)
select 'dddd0000-0000-0000-0000-000000000002', :'P',
       (select id from managers where league_id = :'P' and slot = 'CCC'),
       (select id from managers where league_id = :'P' and slot = 'BBB'),
       jsonb_build_object('give', '[]'::jsonb, 'get', '[]'::jsonb,
         'givePicks', jsonb_build_array(
           (select a.id from draft_pick_assets a join managers m on m.id = a.origin_manager
             where a.league_id = :'P' and a.season = 2027 and a.round = 1 and m.slot = 'CCC')),
         'getPicks', '[]'::jsonb),
       'agreed', true, true;
select signin(:'PC');
\o

select expect('a pick already traded away cannot be traded again',
  refuses('select execute_trade(''dddd0000-0000-0000-0000-000000000002'')'),
  'A pick in this offer is no longer held by the proposing franchise');

-- The inaugural draft is not for sale.
\o /dev/null
insert into trades (id, league_id, from_manager, to_manager, offer,
                    status, from_accepted, to_accepted)
select 'dddd0000-0000-0000-0000-000000000003', :'P',
       (select id from managers where league_id = :'P' and slot = 'CCC'),
       (select id from managers where league_id = :'P' and slot = 'BBB'),
       jsonb_build_object('give', '[]'::jsonb, 'get', '[]'::jsonb,
         'givePicks', jsonb_build_array(
           (select a.id from draft_pick_assets a join managers m on m.id = a.origin_manager
             where a.league_id = :'P' and a.season = 2026 and a.round = 1 and m.slot = 'CCC')),
         'getPicks', '[]'::jsonb),
       'agreed', true, true;
\o

select expect('an inaugural pick cannot be traded even once both sides agree',
  refuses('select execute_trade(''dddd0000-0000-0000-0000-000000000003'')'),
  'Picks for the 2026 draft cannot be traded');

select expect('and it stays where it was',
  (select m.slot from draft_pick_assets a join managers m on m.id = a.manager_id
     where a.league_id = :'P' and a.season = 2026 and a.round = 1
       and a.origin_manager = (select id from managers where league_id = :'P' and slot = 'CCC')),
  'CCC');

-- ---------------------------------------------------------------------------
-- The nightly run must not undo a trade
-- ---------------------------------------------------------------------------
\o /dev/null
select signin(:'PA');
select award_draft_picks(:'P');
\o

select expect('running the award again creates nothing',
  (select count(*)::int from draft_pick_assets where league_id = :'P' and season = 2027), 9);

select expect('and does not hand a traded pick back',
  (select m.slot from draft_pick_assets a join managers m on m.id = a.manager_id
     where a.league_id = :'P' and a.season = 2027 and a.round = 1
       and a.origin_manager = (select id from managers where league_id = :'P' and slot = 'CCC')),
  'AAA');

select expect('every pick in the league is accounted for',
  (select string_agg(season || ':' || n, ' ' order by season) from (
     select season, count(*) n from draft_pick_assets where league_id = :'P' group by season
   ) d), '2026:6 2027:9');

\echo ''
\echo '--- the intro film after the draft ---'

\set V  '99999999-0000-0000-0000-000000000017'
\set VA 'aaaa0000-0000-0000-0000-000000000040'
\set VB 'aaaa0000-0000-0000-0000-000000000041'

\o /dev/null
insert into leagues (id, name, season, commissioner_slot, draft_state, settings)
values (:'V', 'Film', 2026, 'AAA', 'running',
        jsonb_build_object('rounds', 1,
          'introVideo', 'https://example.test/storage/' || :'V' || '/intro-1.mp4',
          'introVideoPath', :'V' || '/intro-1.mp4'));

insert into auth.users (id) values (:'VA'), (:'VB');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'V', 'AAA', 'Ada', 'Alpha', true,  :'VA'),
  (:'V', 'BBB', 'Bo',  'Bravo', false, :'VB');

select signin(:'VA');
\o

select expect('a draft still running keeps its film',
  (select claim_intro_video_cleanup(:'V')), null);

select expect('and the league still points at it',
  (select settings ->> 'introVideoPath' from leagues where id = :'V'),
  :'V' || '/intro-1.mp4');

\o /dev/null
update leagues set draft_state = 'paused' where id = :'V';
\o

select expect('a paused draft keeps it too — somebody may come back',
  (select claim_intro_video_cleanup(:'V')), null);

\o /dev/null
update leagues set draft_state = 'complete' where id = :'V';
\o

select expect('once the draft is over the film is handed over to be deleted',
  (select claim_intro_video_cleanup(:'V')), :'V' || '/intro-1.mp4');

select expect('and the league no longer points at it',
  (select (settings ? 'introVideo') or (settings ? 'introVideoPath')
     from leagues where id = :'V'), false);

select expect('while everything else in the settings survives',
  (select (settings ->> 'rounds')::int from leagues where id = :'V'), 1);

-- Twelve browsers poll the draft board at once. Exactly one of them may claim
-- the film; the rest must find nothing to do rather than deleting twice.
select expect('a second claim finds nothing left',
  (select claim_intro_video_cleanup(:'V')), null);

select expect('it is on the record',
  (select detail ->> 'reason' from admin_log
    where league_id = :'V' and action = 'intro_video_cleared'), 'draft complete');

-- A film the commissioner linked to rather than uploaded costs this project
-- no storage and is not ours to delete.
\o /dev/null
update leagues
   set settings = settings || jsonb_build_object('introVideo', 'https://somebody-else.test/film.mp4')
 where id = :'V';
\o

select expect('a linked film is left alone',
  (select claim_intro_video_cleanup(:'V')), null);

select expect('and stays linked',
  (select settings ->> 'introVideo' from leagues where id = :'V'),
  'https://somebody-else.test/film.mp4');

\o /dev/null
select signin(:'U1');
\o

select expect('somebody from another league cannot reach in and clear it',
  refuses(format('select claim_intro_video_cleanup(%L)', :'V')),
  'Not your league');

-- ---------------------------------------------------------------------------
-- Live scoring: the refresh throttle, and what "this week is over" means
-- ---------------------------------------------------------------------------

\o /dev/null
\set L '99999999-0000-0000-0000-000000000023'
\set M1 '99999999-0000-0000-0000-000000000024'
\set M2 '99999999-0000-0000-0000-000000000025'

insert into leagues (id, name, season, commissioner_slot, settings, draft_state, current_pick)
values (:'L', 'Live Scoring', 2031, 'AA',
        jsonb_build_object('rounds', 1, 'regularWeeks', 3, 'tradeDeadlineWeek', 0,
                           'starters', jsonb_build_object('QB', 1)),
        'complete', 1);

insert into managers (id, league_id, slot, name, franchise)
values (:'M1', :'L', 'AA', 'Ann', 'Anvils'),
       (:'M2', :'L', 'BB', 'Ben', 'Bears');

-- Positions, because best ball places a player by what he is rather than by
-- what a manager saved him as.
insert into roster_slots (league_id, manager_id, player_name, position, lineup_slot)
values (:'L', :'M1', 'Ann QB', 'QB', 'QB'),
       (:'L', :'M2', 'Ben QB', 'QB', 'QB');

insert into player_scores (league_id, week, player_name, points)
values (:'L', 1, 'Ann QB', 20), (:'L', 1, 'Ben QB', 10);

insert into matchups (league_id, week, home_manager, away_manager)
values (:'L', 1, :'M1', :'M2');
\o

-- The throttle. One yes per window, however many instances ask.

select expect('the first look claims the refresh',
  (select claim_score_refresh(:'L', 1, 60)), true);

select expect('the second, a moment later, is turned away',
  (select claim_score_refresh(:'L', 1, 60)), false);

select expect('and so is the third',
  (select claim_score_refresh(:'L', 1, 60)), false);

\o /dev/null
-- Wind the clock back to just past the window rather than waiting for it.
update score_refresh set refreshed_at = now() - interval '61 seconds'
 where league_id = :'L' and week = 1;
\o

select expect('once the window has passed, the next caller claims it',
  (select claim_score_refresh(:'L', 1, 60)), true);

select expect('a different week is throttled separately',
  (select claim_score_refresh(:'L', 2, 60)), true);

\o /dev/null
update score_refresh set refreshed_at = now() - interval '5 seconds'
 where league_id = :'L' and week = 1;
\o

-- A caller asking for a one-second window would be a way to use us to hammer
-- ESPN. The floor is enforced in the database, not in the code that calls it.
select expect('a window below the floor is raised to it',
  (select claim_score_refresh(:'L', 1, 1)), false);

-- Grading: a week is over when *this* league's season says so.

\o /dev/null
-- An earlier season's week 1, complete for ever. Other blocks in this file
-- have left week-1 rows of their own in other seasons, some finished and some
-- not, which is exactly the noise the season filter has to see through.
insert into nfl_games (id, season, week, season_type, starts_at, home_team, away_team,
                       home_score, away_score, state, completed)
values ('old-1', 2030, 1, 2, now() - interval '1 year', 'KC', 'BUF', 24, 15, 'post', true);
\o

select expect('a week with no games of its own cannot be closed',
  (select grade_week(:'L', 1) ->> 'final'), 'false');

\o /dev/null
-- This season's week 1, still being played.
insert into nfl_games (id, season, week, season_type, starts_at, home_team, away_team,
                       home_score, away_score, state, completed)
values ('new-1', 2031, 1, 2, now(), 'KC', 'BUF', 7, 3, 'in', false);
\o

select expect('another season''s completed games do not close this one',
  (select grade_week(:'L', 1) ->> 'final'), 'false');

select expect('but the points are live while it is open',
  (select home_points from matchups where league_id = :'L' and week = 1), 20::numeric);

select expect('and no winner is declared yet',
  (select winner from matchups where league_id = :'L' and week = 1), null);

\o /dev/null
-- A preseason fixture is not a fantasy week and must not hold one open.
insert into nfl_games (id, season, week, season_type, starts_at, home_team, away_team,
                       home_score, away_score, state, completed)
values ('pre-1', 2031, 1, 1, now(), 'KC', 'BUF', 0, 0, 'pre', false);
update nfl_games set state = 'post', completed = true where id = 'new-1';
\o

select expect('a preseason game does not hold the week open',
  (select grade_week(:'L', 1) ->> 'final'), 'true');

select expect('the winner is the one who scored more',
  (select winner from matchups where league_id = :'L' and week = 1), :'M1');

select expect('and the week is final',
  (select final from matchups where league_id = :'L' and week = 1), true);

-- A reset takes the throttle's memory with it, or next season's week one
-- would sit behind a timestamp set by last season's.
\o /dev/null
select purge_league_season(:'L');
\o

select expect('a reset clears the refresh record',
  (select count(*)::int from score_refresh where league_id = :'L'), 0);

select expect('so the first look at the new season claims immediately',
  (select claim_score_refresh(:'L', 1, 3600)), true);

\echo ''
\echo '--- the pick clock, the queue and the autodraft ---'

-- A league deep enough to reach the third rung of the clock: twelve rounds of
-- two franchises, which is round eleven at pick twenty-one.
--
-- The clock is set here rather than left to the migration's backfill, because
-- this harness runs the migrations against an empty database — there is no
-- league in existence at the moment the backfill runs, so what it does to an
-- existing one cannot be observed from in here. The fallback path a league
-- without a pickClock takes is checked below instead.
\set CK  '99999999-0000-0000-0000-0000000000c1'
\set CK1 'c10c0000-0000-0000-0000-000000000001'
\set CK2 'c10c0000-0000-0000-0000-000000000002'

\o /dev/null
insert into auth.users (id) values (:'CK1'), (:'CK2');
insert into leagues (id, name, season, commissioner_slot, settings, draft_state)
values (:'CK', 'Clock', 2033, 'AAA',
  '{"rounds": 12, "pickClock": [{"throughRound": 4, "seconds": 90},
                                {"throughRound": 10, "seconds": 75},
                                {"throughRound": null, "seconds": 60}]}'::jsonb,
  'pending');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'CK', 'AAA', 'One', 'Alpha', true,  :'CK1'),
  (:'CK', 'BBB', 'Two', 'Bravo', false, :'CK2');

select signin(:'CK1');
select rebuild_draft_board(:'CK');
\o

-- --------------------------------------------------------------- the clock --

select expect('the board is twelve rounds deep',
  (select count(*)::int from draft_picks where league_id = :'CK'), 24);

select expect('round 1 gets ninety seconds',
  pick_seconds_for((select settings from leagues where id = :'CK'), 1), 90);

select expect('and so does round 4',
  pick_seconds_for((select settings from leagues where id = :'CK'), 4), 90);

select expect('round 5 drops to seventy-five',
  pick_seconds_for((select settings from leagues where id = :'CK'), 5), 75);

select expect('and holds through round 10',
  pick_seconds_for((select settings from leagues where id = :'CK'), 10), 75);

select expect('round 11 drops to sixty',
  pick_seconds_for((select settings from leagues where id = :'CK'), 11), 60);

select expect('and stays there however deep the draft runs',
  pick_seconds_for((select settings from leagues where id = :'CK'), 40), 60);

-- The database and the app read the same array, so a settings blob nobody
-- validated must not be able to stop a draft from either side.
select expect('a league still on the old single number keeps it',
  pick_seconds_for('{"pickSeconds": 45}'::jsonb, 9), 45);

select expect('a pickClock that is not a list falls back to that number',
  pick_seconds_for('{"pickClock": "90", "pickSeconds": 45}'::jsonb, 3), 45);

select expect('a tier with nonsense in it is skipped, not raised on',
  pick_seconds_for(
    '{"pickClock": [{"throughRound": "soon", "seconds": 20}, {"seconds": 55}]}'::jsonb, 2), 55);

select expect('and a settings blob with nothing usable still has a clock',
  pick_seconds_for('{}'::jsonb, 7), 90);

select expect('nothing at all is still a clock',
  pick_seconds_for(null, 1), 90);

-- A nought is a typo, not a clock. draft-clock.ts skips such a tier too, and
-- the two implementations have to agree: one draws the countdown, the other
-- decides when the pick is taken.
select expect('a nought-second tier is skipped, not honoured',
  pick_seconds_for('{"pickClock": [{"seconds": 0}]}'::jsonb, 1), 90);

select expect('and the tier under it is used instead',
  pick_seconds_for('{"pickClock": [{"seconds": 0}, {"seconds": 40}]}'::jsonb, 1), 40);

select expect('a one-second tier is clamped up to five',
  pick_seconds_for('{"pickClock": [{"seconds": 1}]}'::jsonb, 1), 5);

select expect('and an absurdly long one down to ten minutes',
  pick_seconds_for('{"pickClock": [{"seconds": 99999}]}'::jsonb, 1), 600);

-- --------------------------------------------------------------- the queue --

\o /dev/null
select signin(:'CK2');
select set_draft_queue(:'CK', array['Bravo Two', 'Bravo Three', 'Bravo One']);
\o

select expect('a queue is kept in the order it was given',
  (select string_agg(player_name, ',' order by rank) from draft_queue
    where league_id = :'CK'), 'Bravo Two,Bravo Three,Bravo One');

\o /dev/null
select set_draft_queue(:'CK', array['Bravo One', 'Bravo Two']);
\o

select expect('setting it again replaces it rather than adding to it',
  (select string_agg(player_name, ',' order by rank) from draft_queue
    where league_id = :'CK'), 'Bravo One,Bravo Two');

\o /dev/null
select set_draft_queue(:'CK', array['Bravo One', 'Bravo One', '', 'Bravo Three']);
\o

select expect('a name twice is one place, and a blank is nobody',
  (select string_agg(player_name, ',' order by rank) from draft_queue
    where league_id = :'CK'), 'Bravo One,Bravo Three');

select expect('an empty list empties the queue',
  (select set_draft_queue(:'CK', array[]::text[]) ->> 'count'), '0');

select expect('a queue has a limit',
  refuses(format('select set_draft_queue(%L, (select array_agg(''P'' || g) from generate_series(1, 151) g))', :'CK')),
  'A queue holds at most 150 players, not 151');

select expect('and it is nobody else''s league to queue in',
  refuses(format('select set_draft_queue(%L, array[''Alpha One''])', :'L')),
  'Not your league');

select expect('the refused attempts left nothing behind',
  (select count(*)::int from draft_queue where league_id = :'CK'), 0);

-- ----------------------------------------------------------- the autodraft --

\o /dev/null
select set_draft_queue(:'CK', array['Bravo One', 'Bravo Two']);
select signin(:'CK1');
update leagues set draft_state = 'running', pick_started_at = now() where id = :'CK';
\o

select expect('nothing happens while somebody is on the clock',
  (select autodraft_expired(:'CK') ->> 'reason'), 'on the clock');

-- Alpha is on pick one. Seventy seconds is past the sixty a late round gets
-- and short of the ninety round one gets, which is the whole point of the
-- ladder: the round decides, not the league.
\o /dev/null
update leagues set pick_started_at = now() - interval '70 seconds' where id = :'CK';
\o

select expect('seventy seconds is not yet late in round one',
  (select autodraft_expired(:'CK') ->> 'reason'), 'on the clock');

\o /dev/null
update leagues set pick_started_at = now() - interval '95 seconds' where id = :'CK';
\o

select expect('but ninety-five is, and the fallback is taken',
  (select autodraft_expired(:'CK', 'Alpha One') ->> 'player_name'), 'Alpha One');

select expect('and it is recorded as the clock running out',
  (select detail ->> 'reason' from admin_log
    where league_id = :'CK' and action = 'autodraft'), 'clock');

select expect('the board moved on',
  (select current_pick from leagues where id = :'CK'), 2);

-- Bravo is on the clock now, and has a queue. The queue wins over any
-- fallback, which is the whole reason the queue exists.
\o /dev/null
update leagues set pick_started_at = now() - interval '95 seconds' where id = :'CK';
\o

select expect('a manager''s own queue is taken before the fallback',
  (select autodraft_expired(:'CK', 'Somebody Else') ->> 'player_name'), 'Bravo One');

select expect('and the record says the queue is where it came from',
  (select detail ->> 'reason' from admin_log
    where league_id = :'CK' and action = 'autodraft'
    order by created_at desc limit 1), 'clock_queue');

select expect('a drafted player leaves every queue, not just the picker''s',
  (select count(*)::int from draft_queue
    where league_id = :'CK' and player_name = 'Bravo One'), 0);

-- A manager who says they will not be here does not wait for a clock at all.
-- The flag goes on whoever actually holds the pick rather than on a franchise
-- named here, so the check does not quietly depend on reading the snake right.
\o /dev/null
update leagues set pick_started_at = now() where id = :'CK';
update managers set autodraft = true
 where id = (select manager_id from draft_picks
              where league_id = :'CK'
                and overall = (select current_pick from leagues where id = :'CK'));
\o

select expect('autodraft picks the moment the turn comes round, clock or no clock',
  (select autodraft_expired(:'CK', 'Wanted Nobody') ->> 'reason'), 'autodraft_queue');

select expect('and it is still the queue it picks from, not the fallback',
  (select player_name from draft_picks where league_id = :'CK' and overall = 3),
  'Bravo Two');

-- With nothing queued, the same switch falls through to the fallback the
-- caller worked out — which is the ADP-and-need pick, not best available.
\o /dev/null
delete from draft_queue where league_id = :'CK';
update leagues set pick_started_at = now() where id = :'CK';
update managers set autodraft = false where league_id = :'CK';
update managers set autodraft = true
 where id = (select manager_id from draft_picks
              where league_id = :'CK'
                and overall = (select current_pick from leagues where id = :'CK'));
\o

select expect('an empty queue falls through to the fallback',
  (select autodraft_expired(:'CK', 'Wanted Nobody') ->> 'reason'), 'autodraft');

select expect('and that is who was drafted',
  (select player_name from draft_picks where league_id = :'CK' and overall = 4),
  'Wanted Nobody');

\o /dev/null
update leagues set pick_started_at = now() where id = :'CK';
update managers set autodraft = false where league_id = :'CK';
\o

select expect('a manager who has not said so still gets their clock',
  (select autodraft_expired(:'CK', 'Bravo Three') ->> 'reason'), 'on the clock');

-- The fallback is worked out before the league row is locked, so it can name
-- somebody who has since been taken. That is a "call me again", not a crash.
\o /dev/null
update leagues set pick_started_at = now() - interval '200 seconds' where id = :'CK';
\o

select expect('a fallback who is already rostered is refused cleanly',
  (select autodraft_expired(:'CK', 'Alpha One') ->> 'reason'), 'already rostered');

select expect('and nothing was drafted twice',
  (select count(*)::int from roster_slots
    where league_id = :'CK' and player_name = 'Alpha One'), 1);

-- The commissioner's clock nudge works against the round's limit too, not a
-- league-wide one.
\o /dev/null
update leagues set pick_started_at = now(), current_pick = 21 where id = :'CK';
select signin(:'CK1');
\o

select expect('pick twenty-one is in round eleven',
  (select round from draft_picks where league_id = :'CK' and overall = 21), 11);

select expect('so the clock it is nudged against is sixty seconds, not ninety',
  (select (nudge_clock(:'CK', 0) ->> 'remaining')::int between 55 and 61), true);

\echo ''
\echo '--- email: a delivery channel for notices that already exist ---'

\set ML  '99999999-0000-0000-0000-0000000000f1'
\set ML1 'e1a00000-0000-0000-0000-000000000001'
\set ML2 'e1a00000-0000-0000-0000-000000000002'

\o /dev/null
insert into auth.users (id) values (:'ML1'), (:'ML2');
insert into leagues (id, name, season, commissioner_slot, settings, draft_state)
values (:'ML', 'Mail', 2034, 'AAA', '{"rounds": 2}'::jsonb, 'pending');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'ML', 'AAA', 'One', 'Alpha', true,  :'ML1'),
  (:'ML', 'BBB', 'Two', 'Bravo', false, :'ML2');

select signin(:'ML1');
\o

-- A manager owns their own address, the same way they own their team name.
select expect('an address starts empty',
  (select email from managers where league_id = :'ML' and slot = 'AAA'), null::text);

\o /dev/null
update managers set email = 'alpha@example.com'
 where league_id = :'ML' and slot = 'AAA';
\o

select expect('and can be set',
  (select email from managers where league_id = :'ML' and slot = 'AAA'), 'alpha@example.com');

select expect('wanting the emails is the default',
  (select email_notices from managers where league_id = :'ML' and slot = 'AAA'), true);

-- ------------------------------------------------------------- the queue ---

\o /dev/null
select notify_manager(:'ML', (select id from managers where league_id = :'ML' and slot = 'AAA'),
  'draft_turn', 'You are on the clock.', '/draft');
select notify_manager(:'ML', (select id from managers where league_id = :'ML' and slot = 'BBB'),
  'trade_offer', 'Alpha offered you a trade.', '/trade-builder');
\o

select expect('two notices were raised',
  (select count(*)::int from notices where league_id = :'ML'), 2);

-- Only the manager with an address is eligible, and the row carries everything
-- an email needs. Bravo gets the in-app notice and nothing else, which is the
-- whole point of the address being optional.
select expect('only the manager with an address is claimed, and it carries the email',
  (select email || '|' || kind || '|' || href || '|' || franchise
     from claim_notice_mail(25)),
  'alpha@example.com|draft_turn|/draft|Alpha');

-- Claim-then-send: a second run finds nothing, which is what stops two
-- overlapping crons posting the same notice twice.
select expect('claiming again finds nothing to send',
  (select count(*)::int from claim_notice_mail(25)), 0);

select expect('the claimed notice is marked, the other is not',
  (select count(*)::int from notices where league_id = :'ML' and emailed_at is not null), 1);

-- A send that fails hands the notice back, and the next run picks it up.
\o /dev/null
select release_notice_mail(array(
  select id from notices where league_id = :'ML' and emailed_at is not null));
\o

select expect('a released notice is unmarked',
  (select count(*)::int from notices where league_id = :'ML' and emailed_at is not null), 0);

select expect('and is claimed again on the next run',
  (select count(*)::int from claim_notice_mail(25)), 1);

-- Switching the emails off stops them without losing the address.
\o /dev/null
update managers set email_notices = false
 where league_id = :'ML' and slot = 'AAA';
select release_notice_mail(array(select id from notices where league_id = :'ML'));
\o

select expect('a manager who turned them off is not claimed',
  (select count(*)::int from claim_notice_mail(25)), 0);

select expect('but their address is still theirs',
  (select email from managers where league_id = :'ML' and slot = 'AAA'), 'alpha@example.com');

-- An old notice is not delivered late. A cron down for a week should resume,
-- not post the week.
\o /dev/null
update managers set email_notices = true where league_id = :'ML' and slot = 'AAA';
update notices set created_at = now() - interval '3 days', emailed_at = null
 where league_id = :'ML';
\o

select expect('a notice older than a day is left alone',
  (select count(*)::int from claim_notice_mail(25)), 0);

-- Nobody but the service key may touch the queue. A session that could claim
-- mail could mark somebody else's notices delivered and silently stop them.
select expect('a manager cannot claim the mail queue',
  (select has_function_privilege('authenticated', 'claim_notice_mail(int)', 'execute')), false);

select expect('nor hand notices back',
  (select has_function_privilege('authenticated', 'release_notice_mail(uuid[])', 'execute')), false);

select expect('but they can still read their own notices',
  (select has_table_privilege('authenticated', 'notices', 'select')), true);

\echo ''
\echo '--- best ball: the lineup picks itself ---'

\set BB  '99999999-0000-0000-0000-0000000000b1'
\set BB1 'bb100000-0000-0000-0000-000000000001'
\set BB2 'bb100000-0000-0000-0000-000000000002'

\o /dev/null
insert into auth.users (id) values (:'BB1'), (:'BB2');
insert into leagues (id, name, season, commissioner_slot, settings, draft_state)
values (:'BB', 'Best Ball', 2035, 'AAA',
  '{"rounds": 2, "starters": {"QB": 1, "RB": 2, "WR": 2, "TE": 1, "FLEX": 1, "K": 1, "D/ST": 1}}'::jsonb,
  'complete');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'BB', 'AAA', 'One', 'Alpha', true,  :'BB1'),
  (:'BB', 'BBB', 'Two', 'Bravo', false, :'BB2');

-- A roster with a real decision in it: three backs, three receivers, and a
-- bench player who outscores a starter at his own position.
insert into roster_slots (league_id, manager_id, player_name, position, lineup_slot)
select :'BB', m.id, x.name, x.pos, 'BENCH'
  from managers m,
       (values
         ('Passer',      'QB'),
         ('Backup QB',   'QB'),
         ('Back One',    'RB'),
         ('Back Two',    'RB'),
         ('Back Three',  'RB'),
         ('Wide One',    'WR'),
         ('Wide Two',    'WR'),
         ('Wide Three',  'WR'),
         ('Tight One',   'TE'),
         ('Kicker',      'K'),
         ('The Defense', 'D/ST')
       ) as x(name, pos)
 where m.league_id = :'BB' and m.slot = 'AAA';

-- Points that make the right answer non-obvious: the third back outscores the
-- first two, and a receiver outscores every back for the flex.
insert into player_scores (league_id, week, player_name, points) values
  (:'BB', 1, 'Passer',      20),
  (:'BB', 1, 'Backup QB',   30),
  (:'BB', 1, 'Back One',     5),
  (:'BB', 1, 'Back Two',    12),
  (:'BB', 1, 'Back Three',  18),
  (:'BB', 1, 'Wide One',     9),
  (:'BB', 1, 'Wide Two',    14),
  (:'BB', 1, 'Wide Three',  16),
  (:'BB', 1, 'Tight One',    7),
  (:'BB', 1, 'Kicker',       8),
  (:'BB', 1, 'The Defense', 10);
\o

-- The optimum: Backup QB 30, Back Three 18 + Back Two 12, Wide Three 16 +
-- Wide Two 14, Tight One 7, flex takes Wide One 9 (the best left over, ahead
-- of Back One's 5), Kicker 8, Defense 10. Total 124.
select expect('the best quarterback starts, whatever he is called',
  (select slot from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where player_name = 'Backup QB'), 'QB');

select expect('and the lower-scoring one does not',
  (select count(*)::int from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where player_name = 'Passer'), 0);

select expect('the two best backs fill the two back slots',
  (select string_agg(player_name, ',' order by player_name)
     from best_ball_lineup(:'BB',
       (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where slot = 'RB'), 'Back Three,Back Two');

select expect('the flex takes the best left over, whatever position he is',
  (select player_name from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where slot = 'FLEX'), 'Wide One');

select expect('every slot is filled and none twice',
  (select count(*)::int from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)), 9);

select expect('nobody is in the lineup twice',
  (select count(distinct player_name)::int from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)), 9);

select expect('and the week is worth the best arrangement, not the saved one',
  lineup_points(:'BB', (select id from managers where league_id = :'BB' and slot = 'AAA'), 1),
  124::numeric);

-- The point of best ball: what lineup_slot says is now irrelevant. Every one
-- of those players is on the bench, and the score is the same.
select expect('every player is on the bench, and it changes nothing',
  (select count(*)::int from roster_slots
    where league_id = :'BB' and lineup_slot <> 'BENCH'), 0);

-- A player who did not play is worth nought rather than being skipped over.
\o /dev/null
delete from player_scores where league_id = :'BB' and player_name = 'Backup QB';
\o

select expect('a player with no score at all counts as nought',
  lineup_points(:'BB', (select id from managers where league_id = :'BB' and slot = 'AAA'), 1),
  114::numeric);

select expect('and the quarterback slot falls to the one who did play',
  (select player_name from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where slot = 'QB'), 'Passer');

-- The swap is live: raise a bench player above a starter and the lineup moves.
\o /dev/null
update player_scores set points = 40
 where league_id = :'BB' and week = 1 and player_name = 'Back One';
\o

select expect('a player who overtakes a starter takes his place',
  (select string_agg(player_name, ',' order by player_name)
     from best_ball_lineup(:'BB',
       (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where slot = 'RB'), 'Back One,Back Three');

-- Without a position nobody can be placed, which is why the app keeps them in
-- step. A missing one costs that player his slot rather than breaking a week.
\o /dev/null
update roster_slots set position = null
 where league_id = :'BB' and player_name = 'The Defense';
\o

select expect('a player with no position is left out rather than guessed at',
  (select count(*)::int from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where player_name = 'The Defense'), 0);

select expect('and the rest of the lineup still stands',
  (select count(*)::int from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)), 8);

\o /dev/null
select sync_roster_positions(:'BB', array['The Defense'], array['D/ST']);
\o

select expect('and the app putting it back puts him back',
  (select slot from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where player_name = 'The Defense'), 'D/ST');

select expect('positions are the service key''s to write, not a manager''s',
  (select has_function_privilege('authenticated',
     'sync_roster_positions(uuid, text[], text[])', 'execute')), false);

select expect('but a manager may read what their lineup would be',
  (select has_function_privilege('authenticated',
     'best_ball_lineup(uuid, uuid, int)', 'execute')), true);

-- The settings flag the migration backfills is not asserted here: this harness
-- runs the migrations against an empty database, so no league exists at the
-- moment of the backfill. It is read by the app, not by any of this — nothing
-- in SQL consults it, because the scoring is best ball unconditionally. That
-- is the safer arrangement: a result cannot depend on a settings key somebody
-- could clear.
select expect('scoring does not depend on a settings flag being present',
  lineup_points(:'BB', (select id from managers where league_id = :'BB' and slot = 'BBB'), 1),
  0::numeric);

-- --- injured reserve: the one decision best ball leaves you ---
--
-- Everything else about a lineup is gone, but a dynasty roster still has to be
-- able to carry a man who tore something in October without paying a roster
-- spot for him until March. That is a different problem from choosing who
-- starts, and it is the only reason lineup_slot still says anything.

\o /dev/null
update leagues
   set settings = settings || '{"bench": 2, "ir": 1}'::jsonb
 where id = :'BB';

-- Since 0046 the reserve is for players the injury report says cannot play,
-- so the two this block stashes have to be on it. Clubs nothing else in this
-- file has a fixture for, so the kickoff lock has no opinion about them.
insert into nfl_players (name, team, position, injury_status) values
  ('Back One', 'CHI', 'RB', 'ir'),
  ('Passer',   'GB',  'QB', 'ir')
    on conflict (name) do update
       set team = excluded.team, injury_status = excluded.injury_status;

select signin(:'BB1');
\o

-- Where we start: Back One is the best back on the roster and is in a slot.
select expect('the man about to be stashed is starting',
  (select slot from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where player_name = 'Back One'), 'RB');

select expect('and the week is worth what he is worth',
  lineup_points(:'BB', (select id from managers where league_id = :'BB' and slot = 'AAA'), 1),
  145::numeric);

select expect('a manager may stash one of their own',
  (select set_injured_reserve('Back One', true) ->> 'ok'), 'true');

select expect('a stashed player cannot fill a slot',
  (select count(*)::int from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where player_name = 'Back One'), 0);

-- 145 less his 40, less the 12 the flex loses shuffling up, plus the 9 the
-- flex now takes: the whole roster reorganises itself around the gap.
select expect('so the week is worth less, and the slots close over him',
  lineup_points(:'BB', (select id from managers where league_id = :'BB' and slot = 'AAA'), 1),
  114::numeric);

select expect('and he stops counting against the roster',
  roster_count((select id from managers where league_id = :'BB' and slot = 'AAA')), 10);

select expect('the reserve holds only what the settings say it holds',
  (select refuses($$select set_injured_reserve('Passer', true)$$)),
  'Injured reserve holds 1');

select expect('and a player nobody holds cannot be stashed',
  (select refuses($$select set_injured_reserve('Somebody Else', true)$$)),
  'You do not hold Somebody Else');

-- A man coming back needs a roster spot to come back to. Filling the one he
-- vacated is exactly how a manager would get himself two extra players.
\o /dev/null
insert into roster_slots (league_id, manager_id, player_name, position, lineup_slot)
select :'BB', m.id, 'The Replacement', 'RB', 'BENCH'
  from managers m where m.league_id = :'BB' and m.slot = 'AAA';
\o

select expect('a full roster will not take him back',
  (select refuses($$select set_injured_reserve('Back One', false)$$)),
  'Your roster is full at 11 — drop someone first');

select expect('and he is still on the reserve',
  (select lineup_slot from roster_slots
    where league_id = :'BB' and player_name = 'Back One'), 'IR');

\o /dev/null
delete from roster_slots where league_id = :'BB' and player_name = 'The Replacement';
\o

select expect('with room made, he comes back',
  (select set_injured_reserve('Back One', false) ->> 'ok'), 'true');

select expect('and takes his slot again',
  (select slot from best_ball_lineup(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'), 1)
    where player_name = 'Back One'), 'RB');

select expect('with the week worth what it was',
  lineup_points(:'BB', (select id from managers where league_id = :'BB' and slot = 'AAA'), 1),
  145::numeric);

-- Asking for a player who is already active to be active is not an error
-- somebody has to understand, and must not check for room he already has.
select expect('activating somebody already active does nothing',
  (select set_injured_reserve('Back One', false) ->> 'ok'), 'true');

select expect('a manager may do this themselves',
  (select has_function_privilege('authenticated',
     'set_injured_reserve(text, boolean)', 'execute')), true);

-- --- the roster cap ---
--
-- The cap is not stored: it is the starting slots plus the bench, so changing
-- the bench is the whole of changing it. What has to hold is that the number
-- the settings imply is the number place_player enforces, and that the draft
-- fills a roster exactly rather than overrunning it.

select expect('ten on the field and eight behind them is eighteen',
  roster_capacity('{"starters": {"QB": 1, "RB": 2, "WR": 2, "TE": 1, "FLEX": 2, "D/ST": 1, "K": 1}, "bench": 8}'::jsonb),
  18);

-- That the draft rounds match it is asserted where the settings are written
-- rather than here: this harness has no league of its own to read defaults
-- from. See settings.test.mts.

-- The one that would bite: a full roster refuses another player rather than
-- quietly carrying nineteen.
\o /dev/null
update leagues
   set settings = settings || '{"bench": 0, "ir": 1}'::jsonb
 where id = :'BB';
\o

-- Alpha holds eleven against a capacity of nine starters plus no bench.
select expect('a roster over its cap takes nobody else',
  (select refuses(format($$select place_player(%L, %L, 'Somebody New')$$,
     :'BB', (select id from managers where league_id = :'BB' and slot = 'AAA')))),
  'Your roster is full at 9 — drop someone first');

\o /dev/null
update leagues
   set settings = settings || '{"bench": 8, "ir": 1}'::jsonb
 where id = :'BB';
\o

-- Nine starters plus eight is seventeen, and Alpha holds eleven, so there is
-- room again. The rule is arithmetic on the settings, not a stored number
-- somebody has to remember to change.
select expect('and raising the bench makes room without touching anybody',
  (select place_player(:'BB',
     (select id from managers where league_id = :'BB' and slot = 'AAA'),
     'Somebody New') ->> 'ok'), 'true');

select expect('the new man is on the roster',
  (select count(*)::int from roster_slots
    where league_id = :'BB' and player_name = 'Somebody New'), 1);

\echo ''
\echo '--- draft night runs in order, and only round one has a clock ---'
--
-- The bug: opening the room set the state to 'running', which both told the
-- browsers to play the intro film and started the pick clock. By the time the
-- film ended the first manager's ninety seconds were gone. What follows is the
-- rule that makes that impossible — a clock exists in exactly one state.

\set DN  '99999999-0000-0000-0000-0000000000d1'
\set DN1 'dd100000-0000-0000-0000-000000000001'
\set DN2 'dd100000-0000-0000-0000-000000000002'

\o /dev/null
insert into auth.users (id) values (:'DN1'), (:'DN2');
insert into leagues (id, name, season, commissioner_slot, settings, draft_state)
values (:'DN', 'Draft Night', 2035, 'AAA', '{"rounds": 2}'::jsonb, 'pending');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'DN', 'AAA', 'One', 'Alpha', true,  :'DN1'),
  (:'DN', 'BBB', 'Two', 'Bravo', false, :'DN2');

select signin(:'DN1');
select rebuild_draft_board(:'DN');
\o

select expect('opening the room does not start a clock',
  (select set_draft_state(:'DN', 'lobby') ->> 'state'), 'lobby');

select expect('— there is none to expire',
  (select pick_started_at is null from leagues where id = :'DN'), true);

-- The whole point. autodraft_expired is what took the first pick, and it
-- refuses outright without a clock to have expired.
select expect('so nothing can be autodrafted out from under anybody',
  (select autodraft_expired(:'DN') ->> 'ok'), 'false');

select expect('nor can a pick be made from the lobby',
  (select refuses(format($$select make_pick(%L, 'Anybody')$$, :'DN')) is not null), true);

\echo ''
\echo '  the lottery'

select expect('the commissioner draws it',
  (select start_lottery(:'DN') ->> 'ok'), 'true');

select expect('which puts the league in the lottery',
  (select draft_state from leagues where id = :'DN'), 'lottery');

select expect('every franchise is in the order, exactly once',
  (select count(distinct s)::int from unnest(
     (select lottery_order from leagues where id = :'DN')) as s), 2);

select expect('and the order is as long as the league',
  (select array_length(lottery_order, 1) from leagues where id = :'DN'), 2);

-- The starting gun every browser animates from. Without it the twelve screens
-- would each begin their spin when their own page happened to load.
select expect('the moment it began is written down',
  (select lottery_at is not null from leagues where id = :'DN'), true);

select expect('still no clock during the reveal',
  (select pick_started_at is null from leagues where id = :'DN'), true);

select expect('and still nothing to autodraft',
  (select autodraft_expired(:'DN') ->> 'ok'), 'false');

select expect('drawing it again before the draft is allowed, and redraws it',
  (select start_lottery(:'DN') ->> 'ok'), 'true');

select expect('a manager cannot draw it',
  (select has_function_privilege('authenticated', 'start_lottery(uuid)', 'execute')), true);

\o /dev/null
select signin(:'DN2');
\o

select expect('— only the commissioner, whatever the grant says',
  (select refuses(format($$select start_lottery(%L)$$, :'DN'))),
  'Only the commissioner can draw the lottery');

select expect('and only the commissioner opens the room',
  (select refuses(format($$select set_draft_state(%L, 'lobby')$$, :'DN'))),
  'Only the commissioner can control the draft');

\echo ''
\echo '  and then, and only then, round one'

\o /dev/null
select signin(:'DN1');
\o

select expect('the commissioner starts the draft',
  (select set_draft_state(:'DN', 'running') ->> 'state'), 'running');

select expect('and now there is a clock',
  (select pick_started_at is not null from leagues where id = :'DN'), true);

select expect('which starts at the first pick',
  (select current_pick from leagues where id = :'DN'), 1);

-- Once it is running, redrawing the order is off the table even before a pick
-- is made: the room is live and the board is on screen.
select expect('the lottery cannot be redrawn once the draft is running',
  (select refuses(format($$select start_lottery(%L)$$, :'DN'))),
  'The lottery is drawn before the draft, not during it');

-- Pausing has always cleared the clock. The new states clear it too, which is
-- the same rule stated once instead of case by case.
select expect('pausing clears the clock',
  (select set_draft_state(:'DN', 'paused') ->> 'state'), 'paused');
select expect('— as it always did',
  (select pick_started_at is null from leagues where id = :'DN'), true);

select expect('and a state nobody has heard of is refused',
  (select refuses(format($$select set_draft_state(%L, 'halftime')$$, :'DN'))),
  'Unknown draft state halftime');

-- The column itself now says what it may hold, rather than trusting every
-- caller to have gone through the function.
select expect('the states are written down on the table, not only in the code',
  (select count(*)::int from pg_constraint
    where conname = 'leagues_draft_state_check'), 1);

\echo ''
\echo '--- the rename reaches the league row, and stops there ---'
--
-- seed_league named the league after the app, so a league nobody has renamed
-- is still called by the old name and says so on three screens. The rename
-- has to reach it — and has to leave alone a name somebody actually chose.

\o /dev/null
insert into leagues (id, name, season, commissioner_slot)
values ('7e5710a0-0000-0000-0000-000000000001', 'Gridiron Legacy', 2035, 'AAA'),
       ('7e5710a0-0000-0000-0000-000000000002', 'The Sunday Club', 2035, 'AAA');

update leagues set name = 'Pylon Fantasy'
 where name = 'Gridiron Legacy'
   and id = '7e5710a0-0000-0000-0000-000000000001';
\o

select expect('a league still carrying the old app name is renamed',
  (select name from leagues where id = '7e5710a0-0000-0000-0000-000000000001'),
  'Pylon Fantasy');

select expect('and a name the commissioner chose is left alone',
  (select name from leagues where id = '7e5710a0-0000-0000-0000-000000000002'),
  'The Sunday Club');

-- The other string the rebrand must not touch is the synthetic sign-in
-- address, which is not asserted here: this harness stands auth.users up as a
-- bare table of ids, so there is no email column to check. It is pinned in
-- src/lib/__tests__/auth.test.mts instead, where the function that builds it
-- actually lives.

\echo ''
\echo '--- league dues ---'

-- Money is the one thing in a league that software usually leaves alone, and
-- so it happens in a group text where it is ignored or resented. The rules
-- that matter here are that the commissioner alone can settle it, that "they
-- are all paid up" is one press rather than twelve, and that a league's dues
-- are its own.

\o /dev/null
\set D  '99999999-0000-0000-0000-00000000000d'
\set D2 '99999999-0000-0000-0000-00000000000e'
\set DU1 'd0e50000-1111-4000-8000-000000000001'
\set DU2 'd0e50000-1111-4000-8000-000000000002'
\set DU3 'd0e50000-1111-4000-8000-000000000003'

insert into auth.users (id) values (:'DU1'), (:'DU2'), (:'DU3');

insert into leagues (id, name, season, commissioner_slot)
values (:'D', 'Dues', 2026, 'AAA'), (:'D2', 'Somebody else', 2026, 'AAA');

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'D', 'AAA', 'A', 'Alpha',   :'DU1'),
  (:'D', 'BBB', 'B', 'Bravo',   :'DU2'),
  (:'D', 'CCC', 'C', 'Charlie', null);

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'D2', 'AAA', 'Z', 'Zulu', :'DU3');
\o

select expect('nobody has paid until somebody says so',
  (select count(*)::int from managers where league_id = :'D' and dues_paid), 0);

select expect('a manager cannot mark themselves paid',
  (select refuses(format('select set_dues_paid(%L, true)',
     (select id from managers where league_id = :'D' and slot = 'BBB')))
     from (select signin(:'DU2')) _),
  'Only the commissioner can settle dues');

select expect('and did not',
  (select count(*)::int from managers where league_id = :'D' and dues_paid), 0);

\o /dev/null
select signin(:'DU1');
select set_dues_paid((select id from managers where league_id = :'D' and slot = 'BBB'), true);
\o

select expect('the commissioner marks one franchise paid',
  (select string_agg(slot, ',' order by slot) from managers
    where league_id = :'D' and dues_paid), 'BBB');

select expect('and the others are untouched',
  (select count(*)::int from managers where league_id = :'D' and not dues_paid), 2);

-- The button the office actually needs.
\o /dev/null
select set_dues_paid(null, true);
\o

select expect('a null manager clears the whole league at once',
  (select count(*)::int from managers where league_id = :'D' and not dues_paid), 0);

select expect('and says how many that was',
  (select (set_dues_paid(null, true) ->> 'changed')::int), 3);

select expect('another league is not settled by it',
  (select dues_paid from managers where league_id = :'D2' and slot = 'AAA'), false);

select expect('a commissioner cannot settle a franchise outside their league',
  (select refuses(format('select set_dues_paid(%L, true)',
     (select id from managers where league_id = :'D2')))),
  'No such manager in your league');

-- It goes both ways: next season starts unpaid.
\o /dev/null
select set_dues_paid(null, false);
\o

select expect('and it can be taken back for a new season',
  (select count(*)::int from managers where league_id = :'D' and dues_paid), 0);

-- Four: the one franchise, the two clear-everybody calls (the assertion above
-- makes a real one), and taking it back. The refused attempt left no row,
-- which is the point of counting.
select expect('every settling is on the record',
  (select count(*)::int from admin_log where league_id = :'D' and action = 'dues'), 4);

\echo ''
\echo '--- what a drafted player plays ---'

-- 0043 started recording a man's position on his roster row at the moment he
-- is drafted, rather than leaving it null until the next score refresh filled
-- it in. 0044 took away the caps that were the other half of that migration,
-- so what is left to check is the recording itself — and that nothing refuses
-- a pick any more.

\o /dev/null
\set P  '99999999-0000-0000-0000-00000000000f'
\set PU 'ca900000-1111-4000-8000-000000000001'
\set PU2 'ca900000-1111-4000-8000-000000000002'

insert into auth.users (id) values (:'PU'), (:'PU2');

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'P', 'Positions', 2026, 'AAA',
        '{"starters":{"QB":1},"bench":20,"rounds":24}'::jsonb);

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'P', 'AAA', 'A', 'Alpha', :'PU'),
  (:'P', 'BBB', 'B', 'Bravo', :'PU2');

select rebuild_draft_board(:'P');
update leagues set draft_state = 'running', pick_started_at = now() where id = :'P';
select signin(:'PU');
\o

-- Six quarterbacks to one roster, which every cap this league used to carry
-- would have refused at the fifth. Driven off whoever is actually on the clock
-- rather than assuming they alternate: the board snakes, so rounds one and two
-- both end on the same manager.
\o /dev/null
do $$
declare
  v_l uuid := '99999999-0000-0000-0000-00000000000f';
  v_a uuid;
  v_qb int := 0;
  v_on uuid;
  i int;
begin
  select id into v_a from managers where league_id = v_l and slot = 'AAA';

  for i in 1..16 loop
    exit when v_qb >= 6;

    select p.manager_id into v_on
      from draft_picks p
      join leagues l on l.id = p.league_id and l.current_pick = p.overall
     where p.league_id = v_l;

    perform set_config('test.uid',
      (select auth_user_id::text from managers where id = v_on), false);

    if v_on = v_a then
      v_qb := v_qb + 1;
      perform make_pick(v_l, format('QB %s', v_qb), null, 'QB');
    else
      perform make_pick(v_l, format('Their %s', i), null, 'RB');
    end if;
  end loop;
end $$;
select signin(:'PU');
\o

select expect('a roster may hold as many of a position as it likes',
  (select count(*)::int from roster_slots
    where league_id = :'P' and position = 'QB'
      and manager_id = (select id from managers where league_id = :'P' and slot = 'AAA')), 6);

select expect('and the position is on the row from the moment he is drafted',
  (select position from roster_slots where league_id = :'P' and player_name = 'QB 1'), 'QB');

-- A pick with no position given is not a failure: a league drafting from a
-- client that never sent one still works. Signed in as whoever is actually on
-- the clock, or the pick is refused for the wrong reason and the assertion
-- below passes on a row that was never written.
\o /dev/null
do $$
declare
  v_l uuid := '99999999-0000-0000-0000-00000000000f';
  v_on uuid;
begin
  select p.manager_id into v_on
    from draft_picks p
    join leagues l on l.id = p.league_id and l.current_pick = p.overall
   where p.league_id = v_l;
  perform set_config('test.uid',
    (select auth_user_id::text from managers where id = v_on), false);
  perform make_pick(v_l, 'Nameless Position', null, null);
end $$;
select signin(:'PU');
\o

select expect('a pick with no position is allowed through',
  (select count(*)::int from roster_slots
    where league_id = :'P' and player_name = 'Nameless Position'), 1);

select expect('and records no position rather than a guess',
  (select position from roster_slots where league_id = :'P' and player_name = 'Nameless Position'),
  null);

-- The autodraft reads the queue in order and takes the first player still
-- available. It used to skip past anyone the roster had no room for; with no
-- caps there is nothing to skip, so the first name is the one it takes.
\o /dev/null
do $$
declare
  v_l uuid := '99999999-0000-0000-0000-00000000000f';
  v_a uuid;
  v_on uuid;
begin
  select id into v_a from managers where league_id = v_l and slot = 'AAA';

  loop
    select p.manager_id into v_on
      from draft_picks p
      join leagues l on l.id = p.league_id and l.current_pick = p.overall
     where p.league_id = v_l;
    exit when v_on = v_a or v_on is null;

    perform set_config('test.uid',
      (select auth_user_id::text from managers where id = v_on), false);
    perform make_pick(v_l, format('Filler %s', gen_random_uuid()), null, 'WR');
  end loop;

  perform set_config('test.uid', (select auth_user_id::text from managers where id = v_a), false);
  perform set_draft_queue(v_l, array['QB 9', 'A Receiver'], array['QB', 'WR']);

  update leagues set pick_started_at = now() - interval '10 minutes' where id = v_l;
  perform autodraft_expired(v_l, 'Somebody Else', 'RB');
end $$;
select signin(:'PU');
\o

select expect('the autodraft took the top of the queue, seventh quarterback and all',
  (select count(*)::int from roster_slots where league_id = :'P' and player_name = 'QB 9'), 1);

select expect('and recorded what he plays',
  (select position from roster_slots where league_id = :'P' and player_name = 'QB 9'), 'QB');

select expect('a queue carries what each player plays',
  (select position from draft_queue
    where league_id = :'P' and player_name = 'A Receiver'), 'WR');

select expect('a queue with the wrong number of positions is refused',
  refuses(format('select set_draft_queue(%L, array[%L, %L], array[%L])', :'P', 'X', 'Y', 'QB')),
  'A position for each player, or none at all');

\echo ''
\echo '--- a roster stops moving when the football starts ---'

-- Until now a manager could watch his back tear a hamstring at 1:12 and drop
-- him at 1:13, or watch somebody else's receiver score twice and claim him
-- before the second half.

\o /dev/null
\set K  '99999999-0000-0000-0000-0000000000ab'
\set KU 'cb900000-1111-4000-8000-000000000001'
\set KU2 'cb900000-1111-4000-8000-000000000002'

insert into auth.users (id) values (:'KU'), (:'KU2');

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'K', 'Kickoff', 2026, 'AAA',
        '{"starters":{"QB":1},"bench":20,"rounds":24,"waiverMode":"none"}'::jsonb);

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'K', 'AAA', 'A', 'Alpha', :'KU'),
  (:'K', 'BBB', 'B', 'Bravo', :'KU2');

-- Week one is the week in play: unfinished, so current_week() answers 1.
insert into matchups (league_id, week, home_manager, away_manager, final)
  select :'K', 1,
         (select id from managers where league_id = :'K' and slot = 'AAA'),
         (select id from managers where league_id = :'K' and slot = 'BBB'),
         false;

-- Four clubs: one kicked off, one finished, one still to come, one on a bye.
insert into nfl_games (id, season, week, season_type, starts_at, home_team, away_team, state, completed)
values ('k-live', 2026, 1, 2, now(), 'SEA', 'SF',  'in',   false),
       ('k-done', 2026, 1, 2, now(), 'DAL', 'NYG', 'post', true),
       ('k-soon', 2026, 1, 2, now(), 'BUF', 'MIA', 'pre',  false);

insert into nfl_players (name, team, position) values
  ('Kick Playing',  'SEA', 'WR'),
  ('Kick Finished', 'DAL', 'RB'),
  ('Kick ToCome',   'BUF', 'TE'),
  ('Kick OnBye',    'DEN', 'QB')
on conflict (name) do update set team = excluded.team;

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'K', id, n, 'BENCH'
    from managers, unnest(array['Kick Playing','Kick Finished','Kick ToCome','Kick OnBye']) as n
   where managers.league_id = :'K' and managers.slot = 'AAA';

select signin(:'KU');
\o

select expect('a man whose club is on the field has played',
  player_has_played(:'K', 'Kick Playing'), true);
select expect('and so has one whose game is over',
  player_has_played(:'K', 'Kick Finished'), true);
select expect('one who kicks off later has not',
  player_has_played(:'K', 'Kick ToCome'), false);
select expect('nor has one whose club is on a bye',
  player_has_played(:'K', 'Kick OnBye'), false);
select expect('nor has somebody nobody has heard of',
  player_has_played(:'K', 'Kick Nobody'), false);

\echo ''
\echo '--- so he cannot be dropped ---'

select expect('a player in play cannot be dropped',
  refuses(format('select drop_player(%L, %L)', :'K', 'Kick Playing')),
  'Kick Playing has already played this week — he cannot be dropped until the week turns over.');

select expect('and neither can one who has finished',
  refuses(format('select drop_player(%L, %L)', :'K', 'Kick Finished')),
  'Kick Finished has already played this week — he cannot be dropped until the week turns over.');

select expect('a refused drop leaves him where he was',
  (select count(*)::int from roster_slots
    where league_id = :'K' and player_name = 'Kick Playing'), 1);

\o /dev/null
select drop_player(:'K', 'Kick ToCome');
\o

select expect('but one who has not kicked off still can be',
  (select count(*)::int from roster_slots
    where league_id = :'K' and player_name = 'Kick ToCome'), 0);

\echo ''
\echo '--- nor picked up ---'

\o /dev/null
insert into nfl_players (name, team, position)
values ('Kick Wire', 'SEA', 'WR'), ('Kick Fresh', 'BUF', 'WR')
  on conflict (name) do update set team = excluded.team;
\o

select expect('a free agent whose club is playing cannot be signed',
  refuses(format('select add_player(%L, %L)', :'K', 'Kick Wire')),
  'Kick Wire has already played this week — he cannot be picked up until the week turns over.');

-- The other half of the same move. An add that also drops somebody is two
-- moves, and only one of them was named in the request.
select expect('nor can a legal add be used to smuggle out an illegal drop',
  refuses(format('select add_player(%L, %L, %L)', :'K', 'Kick Fresh', 'Kick Playing')),
  'Kick Playing has already played this week — he cannot be dropped until the week turns over.');

\o /dev/null
select add_player(:'K', 'Kick Fresh');
\o

select expect('a free agent still to play can be signed',
  (select count(*)::int from roster_slots
    where league_id = :'K' and player_name = 'Kick Fresh'), 1);

\echo ''
\echo '--- a trade may be agreed mid-week, but nobody moves ---'

-- The gentlest of the three rules on purpose: a trade is two managers
-- agreeing, not one reacting, so there is no reason to stop them talking on a
-- Sunday — only a reason not to let the players move mid-week.

\o /dev/null
insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'K', id, 'Kick Bravo', 'BENCH'
    from managers where league_id = :'K' and slot = 'BBB';
insert into nfl_players (name, team, position) values ('Kick Bravo', 'BUF', 'WR')
  on conflict (name) do update set team = excluded.team;

insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
values ('cc900000-1111-4000-8000-000000000001', :'K',
        (select id from managers where league_id = :'K' and slot = 'AAA'),
        (select id from managers where league_id = :'K' and slot = 'BBB'),
        '{"give":["Kick Playing"],"get":["Kick Bravo"]}'::jsonb,
        'agreed', true, true);
select signin(:'KU');
\o

select expect('a trade with a man who has played is agreed, not executed',
  (select (execute_trade('cc900000-1111-4000-8000-000000000001') ->> 'scheduled')::boolean), true);

select expect('and it says which week it goes through',
  (select effective_week from trades where id = 'cc900000-1111-4000-8000-000000000001'), 2);

select expect('nobody has moved yet',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'K' and r.player_name = 'Kick Playing'), 'AAA');

select expect('nor the other way',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'K' and r.player_name = 'Kick Bravo'), 'BBB');

select expect('and it cannot be pushed through by asking twice',
  refuses(format('select execute_trade(%L)', 'cc900000-1111-4000-8000-000000000001')),
  'This trade is already agreed and goes through in week 2');

\echo ''
\echo '--- until the week turns ---'

\o /dev/null
-- Week one is graded, so current_week() answers two and the trade is ripe.
update matchups set final = true where league_id = :'K' and week = 1;
insert into matchups (league_id, week, home_manager, away_manager, final)
  select :'K', 2,
         (select id from managers where league_id = :'K' and slot = 'AAA'),
         (select id from managers where league_id = :'K' and slot = 'BBB'),
         false;
select settle_scheduled_trades(:'K');
\o

select expect('the man who had played changes hands once the week is over',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'K' and r.player_name = 'Kick Playing'), 'BBB');

select expect('and so does the man he was traded for',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'K' and r.player_name = 'Kick Bravo'), 'AAA');

select expect('the trade is executed rather than merely agreed',
  (select status from trades where id = 'cc900000-1111-4000-8000-000000000001'), 'executed');

\echo ''
\echo '--- and a trade where nobody has played goes through at once ---'

\o /dev/null
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
values ('cc900000-1111-4000-8000-000000000002', :'K',
        (select id from managers where league_id = :'K' and slot = 'AAA'),
        (select id from managers where league_id = :'K' and slot = 'BBB'),
        '{"give":["Kick Bravo"],"get":["Kick Playing"]}'::jsonb,
        'agreed', true, true);
-- Week two: nothing has kicked off.
select signin(:'KU');
\o

select expect('nothing is scheduled when nothing has been played',
  (select (execute_trade('cc900000-1111-4000-8000-000000000002') -> 'scheduled')),
  null);

select expect('and the players move immediately',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'K' and r.player_name = 'Kick Bravo'), 'BBB');

\echo ''
\echo '--- a scheduled trade that goes stale is voided, not half-applied ---'

\o /dev/null
insert into nfl_games (id, season, week, season_type, starts_at, home_team, away_team, state, completed)
values ('k-live2', 2026, 2, 2, now(), 'SEA', 'SF', 'in', false);

insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted, effective_week)
values ('cc900000-1111-4000-8000-000000000003', :'K',
        (select id from managers where league_id = :'K' and slot = 'BBB'),
        (select id from managers where league_id = :'K' and slot = 'AAA'),
        '{"give":["Kick Playing"],"get":["Kick Gone"]}'::jsonb,
        'scheduled', true, true, 2);
select settle_scheduled_trades(:'K');
\o

-- "Kick Gone" was never on Alpha's roster, so the promise cannot be kept.
select expect('a trade whose players are no longer where they were is voided',
  (select status from trades where id = 'cc900000-1111-4000-8000-000000000003'), 'declined');

-- He is on Alpha, from the trade before this one, and a void must leave him
-- exactly there. Half a trade applying is the failure this guards against.
select expect('and the half of it that was still good did not move either',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'K' and r.player_name = 'Kick Playing'), 'AAA');

\echo ''
\echo '════════ injured reserve holds the injured ════════'
--
-- The reserve sits outside the eighteen, which makes it the one place on a
-- best-ball roster where a player costs nothing. That is only safe while
-- everybody in it genuinely cannot play, so these are the tests that the
-- concession cannot be turned into a nineteenth roster spot.

\o /dev/null
\set R  '99999999-0000-0000-0000-0000000000ac'
\set RU 'cd900000-1111-4000-8000-000000000001'

insert into auth.users (id) values (:'RU');

-- Season 2027, which nothing else in this file has a fixture for, so the
-- kickoff lock has no opinion about anybody here. Two starters and a bench of
-- one: a capacity of three, so "full" is reachable without typing eighteen
-- names. A reserve of two, so its size can be tested too.
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'R', 'Reserve', 2027, 'AAA',
        '{"starters":{"QB":1,"RB":1},"bench":1,"ir":2,"rounds":24,"waiverMode":"none"}'::jsonb);

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'R', 'AAA', 'A', 'Alpha', :'RU');

insert into nfl_players (name, team, position, injury_status) values
  ('Res Torn',      'CHI', 'RB', 'ir'),
  ('Res Banned',    'MIN', 'WR', 'suspended'),
  ('Res Broken',    'TB',  'TE', 'ir'),
  ('Res Wrecked',   'CAR', 'WR', 'ir'),
  ('Res Doubt',     'ATL', 'TE', 'questionable'),
  ('Res Sidelined', 'NO',  'WR', 'out'),
  ('Res Benched',   'SEA', 'RB', 'out'),
  ('Res Fit',       'CLE', 'QB', null),
  ('Res Spare',     'JAX', 'RB', null)
on conflict (name) do update
   set team = excluded.team, injury_status = excluded.injury_status;

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'R', id, n, 'BENCH'
    from managers, unnest(array['Res Fit','Res Doubt','Res Torn']) as n
   where managers.league_id = :'R' and managers.slot = 'AAA';

select signin(:'RU');
\o

select expect('a torn knee may be stashed', ir_eligible('Res Torn'), true);
select expect('so may a suspension', ir_eligible('Res Banned'), true);
-- Out joined the other two in 0060. It is the loosest of the three and the
-- commonest by a distance, and leaving it out was what made the reserve feel
-- broken: the designation most men carry was the one it would not take.
select expect('and so may out for the week', ir_eligible('Res Sidelined'), true);
-- The line has to hold somewhere, and it holds here. A doubt is not an
-- absence: a questionable player usually plays, and a reserve that took him
-- would be a roster spot anybody could conjure on a Friday.
select expect('a doubt may not', ir_eligible('Res Doubt'), false);
select expect('nor a fit player', ir_eligible('Res Fit'), false);
select expect('nor one nobody has heard of', ir_eligible('Res Nobody'), false);

\echo ''
\echo '--- so only the injured may be stashed ---'

\o /dev/null
select set_injured_reserve('Res Torn', true);
\o

select expect('the torn knee goes to the reserve',
  (select lineup_slot from roster_slots
    where league_id = :'R' and player_name = 'Res Torn'), 'IR');

-- The one the whole of 0060 is for. A man ruled out for Sunday is the
-- commonest designation there is, and until 0060 the reserve would not take
-- him — so this asserts the move itself, not only that the predicate says yes.
--
-- He is put on the roster and taken off again inside this block rather than
-- added to the fixture above: the roster counts asserted further down are
-- written against those three men, and a fourth quietly makes every one of
-- them wrong for a reason that has nothing to do with what is being tested.
\o /dev/null
insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'R', id, 'Res Benched', 'BENCH'
    from managers where managers.league_id = :'R' and managers.slot = 'AAA';
select set_injured_reserve('Res Benched', true);
\o

select expect('and so does a man ruled out for the week',
  (select lineup_slot from roster_slots
    where league_id = :'R' and player_name = 'Res Benched'), 'IR');

\o /dev/null
delete from roster_slots where league_id = :'R' and player_name = 'Res Benched';
\o

select expect('a doubtful player is refused',
  refuses($$select set_injured_reserve('Res Doubt', true)$$),
  'The reserve is for players out, on IR or suspended — Res Doubt is not');

select expect('and a fit one is refused',
  refuses($$select set_injured_reserve('Res Fit', true)$$),
  'The reserve is for players out, on IR or suspended — Res Fit is not');

select expect('the refused player stayed on the bench',
  (select lineup_slot from roster_slots
    where league_id = :'R' and player_name = 'Res Doubt'), 'BENCH');

select expect('a stashed player does not count against the roster',
  roster_count((select id from managers where league_id = :'R' and slot = 'AAA')), 2);

\echo ''
\echo '--- a free agent on IR is signed without spending a spot ---'

\o /dev/null
select add_player_to_ir(:'R', 'Res Banned');
\o

select expect('he arrives in the reserve, not on the bench',
  (select lineup_slot from roster_slots
    where league_id = :'R' and player_name = 'Res Banned'), 'IR');

select expect('and the roster is no fuller for it',
  roster_count((select id from managers where league_id = :'R' and slot = 'AAA')), 2);

select expect('a fit free agent cannot be signed to the reserve',
  refuses(format('select add_player_to_ir(%L, %L)', :'R', 'Res Spare')),
  'Only a player out, on IR or suspended can be signed to the reserve');

select expect('and the reserve has a size',
  refuses(format('select add_player_to_ir(%L, %L)', :'R', 'Res Broken')),
  'Injured reserve holds 2');

select expect('the man it would not take is still a free agent',
  (select count(*)::int from roster_slots
    where league_id = :'R' and player_name = 'Res Broken'), 0);

\echo ''
\echo '--- until the report says he is fit again ---'

\o /dev/null
-- ESPN clears the torn knee by leaving him off the report. Everybody else
-- stays exactly where they were.
select sync_player_health(
  array['Res Banned', 'Res Doubt', 'Res Sidelined', 'Res Broken', 'Res Wrecked'],
  array['suspended', 'questionable', 'out', 'ir', 'ir'],
  array['Suspended', 'Questionable', 'Out', 'Injured Reserve', 'Injured Reserve']);
\o

select expect('the cleared player is no longer eligible', ir_eligible('Res Torn'), false);

select expect('so he counts against the roster where he sits',
  roster_count((select id from managers where league_id = :'R' and slot = 'AAA')), 3);

select expect('and the app is told who to drop',
  (select string_agg(x, ', ')
     from ir_returns((select id from managers where league_id = :'R' and slot = 'AAA')) as x),
  'Res Torn');

select expect('the suspension the report repeated is untouched',
  ir_eligible('Res Banned'), true);

\echo ''
\echo '--- which puts the roster at its limit ---'

select expect('so nothing else can be added',
  refuses(format('select add_player(%L, %L)', :'R', 'Res Spare')),
  'Your roster is full at 3 — drop someone first');

\o /dev/null
select set_injured_reserve('Res Torn', false);
\o

select expect('but the cleared player may be moved to the bench',
  (select lineup_slot from roster_slots
    where league_id = :'R' and player_name = 'Res Torn'), 'BENCH');

select expect('which does not change the count, because he was already in it',
  roster_count((select id from managers where league_id = :'R' and slot = 'AAA')), 3);

\o /dev/null
select drop_player(:'R', 'Res Torn');
\o

select expect('and once somebody is dropped the roster takes players again',
  (select (add_player(:'R', 'Res Spare') ->> 'ok')::boolean), true);

\echo ''
\echo '--- the commissioner can say who is hurt ---'

select expect('nobody can set one for a league they do not run',
  refuses(format('select set_injury_override(%L, %L, %L)', :'Y', 'Res Fit', 'out')),
  'Only the commissioner can set a player''s injury status');

\o /dev/null
select set_injury_override(:'R', 'res fit', 'out', 'Left Sunday with an ankle');
\o

select expect('the commissioner can, by any spelling of the name',
  (select player_name || ':' || status from injury_overrides where league_id = :'R'), 'Res Fit:out');
select expect('and the player may go to the reserve straight away', ir_eligible('Res Fit'), true);
select expect('so the move is allowed',
  (select set_injured_reserve('Res Fit', true) ->> 'ok'), 'true');

\o /dev/null
-- The nightly report still does not mention him.
select sync_player_health(array['Res Banned'], array['suspended'], array['Suspended']);
\o

select expect('the nightly sync does not undo it', ir_eligible('Res Fit'), true);
select expect('nor count him back against the roster',
  (select count(*)::int from ir_returns((select id from managers where league_id = :'R' and slot = 'AAA'))), 0);

\o /dev/null
select set_injury_override(:'R', 'Res Banned', 'active');
\o
select expect('it can say a player is fit, whatever ESPN says', ir_eligible('Res Banned'), false);

\o /dev/null
select set_injury_override(:'R', 'Res Banned', null);
\o
select expect('and clearing it hands him back to ESPN', ir_eligible('Res Banned'), true);

select expect('a name nobody knows is refused, not stored',
  (select set_injury_override(:'R', 'Res Nobody At All', 'out') ->> 'error'), 'No player called Res Nobody At All.');

\o /dev/null
select set_injury_override(:'R', 'Res Fit', null);
select set_injured_reserve('Res Fit', false);
\o

\echo ''
\echo '--- an empty report is a failed fetch, not a clean bill of health ---'

\o /dev/null
select sync_player_health(array[]::text[], array[]::text[], array[]::text[]);
\o

select expect('nobody is cleared by silence', ir_eligible('Res Banned'), true);

\echo ''
\echo '--- and a migration re-run does not undo the report ---'
--
-- all-migrations.sql is pasted into the Supabase editor and is meant to be
-- re-runnable, so the one clause in 0046 that writes to existing rows has to
-- be safe to run twice. It grandfathers everybody already sitting on a reserve
-- as genuinely on IR, because the column starts empty and empty means fit —
-- without it the migration would decide, in the instant it ran, that every
-- stashed player in the league was cleared, and put each of their managers one
-- over the eighteen on the strength of a report not yet fetched.

\o /dev/null
-- Somebody stashed before any of this existed, whom the report has since
-- cleared: null status, but a stamped sync saying so.
insert into nfl_players (name, team, position, injury_status, injury_synced_at)
values ('Res Grandfathered', 'SEA', 'WR', null, now())
    on conflict (name) do update
       set injury_status = null, injury_synced_at = now();

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'R', id, 'Res Grandfathered', 'IR'
    from managers where league_id = :'R' and slot = 'AAA';

-- And somebody the report has never mentioned at all.
insert into nfl_players (name, team, position, injury_status, injury_synced_at)
values ('Res Untouched', 'GB', 'TE', null, null)
    on conflict (name) do update
       set injury_status = null, injury_synced_at = null;

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'R', id, 'Res Untouched', 'IR'
    from managers where league_id = :'R' and slot = 'AAA';

select grandfather_reserves();
\o

select expect('a stashed player the report has never mentioned is taken as injured',
  ir_eligible('Res Untouched'), true);

select expect('but one the report has cleared is left cleared',
  ir_eligible('Res Grandfathered'), false);

\echo ''
\echo '════════ a man you signed scores for you ════════'
--
-- Best ball fills the slots from roster_slots.position, and a player with no
-- position is in no slot — not his own, and not the flex. The draft wrote it;
-- nothing else did, so anybody signed off the wire scored nought for his
-- manager while looking perfectly normal on the roster.

\o /dev/null
\set W  '99999999-0000-0000-0000-0000000000ba'
\set WU 'db900000-1111-4000-8000-000000000001'

insert into auth.users (id) values (:'WU');
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'W', 'Signing', 2032, 'AAA',
        '{"starters":{"QB":1,"RB":1},"bench":20,"ir":2,"waiverMode":"none"}'::jsonb);
insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id)
values (:'W', 'AAA', 'A', 'Alpha', true, :'WU');

insert into nfl_players (name, team, position) values
  ('Sign QB', 'SEA', 'QB'), ('Sign Wire RB', 'DAL', 'RB'),
  ('Sign Hurt WR', 'GB', 'WR'), ('Sign Given TE', 'TB', 'TE')
on conflict (name) do update set position = excluded.position;

update nfl_players set injury_status = 'ir' where name = 'Sign Hurt WR';

insert into roster_slots (league_id, manager_id, player_name, lineup_slot, position)
  select :'W', id, 'Sign QB', 'BENCH', 'QB'
    from managers where league_id = :'W' and slot = 'AAA';

select signin(:'WU');
select add_player(:'W', 'Sign Wire RB');

insert into player_scores (league_id, week, player_name, points) values
  (:'W', 1, 'Sign QB', 10), (:'W', 1, 'Sign Wire RB', 25);
\o

select expect('signing a free agent records what he plays',
  (select position from roster_slots where league_id = :'W' and player_name = 'Sign Wire RB'), 'RB');

-- The whole of it: without the position he is worth nothing at all, and the
-- matchup is simply lower than it should be with nothing anywhere saying so.
select expect('so he is in the lineup the week he is signed',
  lineup_points(:'W', (select id from managers where league_id = :'W' and slot = 'AAA'), 1),
  35::numeric);

\echo ''
\echo '--- and so does every other way onto a roster ---'

\o /dev/null
select add_player_to_ir(:'W', 'Sign Hurt WR');
select commissioner_move_player(:'W', 'Sign Given TE',
  (select id from managers where league_id = :'W' and slot = 'AAA'));
\o

select expect('a free agent stashed straight onto the reserve',
  (select position from roster_slots where league_id = :'W' and player_name = 'Sign Hurt WR'), 'WR');

select expect('and a player the commissioner puts on a roster',
  (select position from roster_slots where league_id = :'W' and player_name = 'Sign Given TE'), 'TE');

-- The draft says what it knows, and the trigger must not talk over it: a man
-- ESPN has since moved to another position is still what he was drafted as
-- until the report says otherwise.
\o /dev/null
insert into roster_slots (league_id, manager_id, player_name, lineup_slot, position)
  select :'W', id, 'Sign Stated', 'BENCH', 'QB'
    from managers where league_id = :'W' and slot = 'AAA';
insert into nfl_players (name, team, position) values ('Sign Stated', 'NYJ', 'WR')
  on conflict (name) do update set position = 'WR';
\o

select expect('a position the caller stated is left alone',
  (select position from roster_slots where league_id = :'W' and player_name = 'Sign Stated'), 'QB');

\echo ''
\echo '════════ points for is the lineup, not the roster ════════'
--
-- An eighteen-man roster in a league that fields eleven has seven men who
-- score nothing for anybody. Counting them was not merely a third too much: it
-- rewarded hoarding, because a manager who never started a player all season
-- still banked his points, and the table before any week was graded ranked
-- whoever had the deepest bench.

\o /dev/null
\set F  '99999999-0000-0000-0000-0000000000af'
\set FU 'da900000-1111-4000-8000-000000000001'
\set FU2 'da900000-1111-4000-8000-000000000002'

insert into auth.users (id) values (:'FU'), (:'FU2');

-- One starter at each of two positions, so a bench is reachable with four men.
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'F', 'Lineup', 2031, 'AAA',
        '{"starters":{"QB":1,"RB":1},"bench":20}'::jsonb);

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'F', 'AAA', 'A', 'Alpha', :'FU'),
  (:'F', 'BBB', 'B', 'Bravo', :'FU2');

insert into nfl_players (name, team, position) values
  ('Line Starter QB', 'SEA', 'QB'), ('Line Starter RB', 'DAL', 'RB'),
  ('Line Bench QB',   'BUF', 'QB'), ('Line Bench RB',   'GB',  'RB'),
  ('Line Bravo QB',   'DEN', 'QB'), ('Line Bravo RB',   'CHI', 'RB')
on conflict (name) do update set team = excluded.team;

insert into roster_slots (league_id, manager_id, player_name, lineup_slot, position)
  select :'F', m.id, t.n, 'BENCH', t.p from managers m,
         unnest(array['Line Starter QB','Line Starter RB','Line Bench QB','Line Bench RB'],
                array['QB','RB','QB','RB']) as t(n, p)
   where m.league_id = :'F' and m.slot = 'AAA';

insert into roster_slots (league_id, manager_id, player_name, lineup_slot, position)
  select :'F', m.id, t.n, 'BENCH', t.p from managers m,
         unnest(array['Line Bravo QB','Line Bravo RB'], array['QB','RB']) as t(n, p)
   where m.league_id = :'F' and m.slot = 'BBB';

-- Week one, ungraded. Alpha's two best score 30 and 20; the two behind them
-- score 9 and 8, which is what a roster total would wrongly add on.
insert into player_scores (league_id, week, player_name, points) values
  (:'F', 1, 'Line Starter QB', 30), (:'F', 1, 'Line Starter RB', 20),
  (:'F', 1, 'Line Bench QB',    9), (:'F', 1, 'Line Bench RB',    8),
  (:'F', 1, 'Line Bravo QB',   14), (:'F', 1, 'Line Bravo RB',   11);

insert into matchups (league_id, week, home_manager, away_manager, final)
  select :'F', 1,
         (select id from managers where league_id = :'F' and slot = 'AAA'),
         (select id from managers where league_id = :'F' and slot = 'BBB'),
         false;

select signin(:'FU');
\o

select expect('a week in progress counts the best eleven and no more',
  (select points_for from season_points_for(:'F')
    where manager_id = (select id from managers where league_id = :'F' and slot = 'AAA')), 50.0);

-- The number the old arithmetic gave, named so a regression is recognisable.
select expect('and not the whole roster, which would have been 67',
  (select points_for from season_points_for(:'F')
    where manager_id = (select id from managers where league_id = :'F' and slot = 'AAA')) = 67.0,
  false);

select expect('the other manager is counted the same way',
  (select points_for from season_points_for(:'F')
    where manager_id = (select id from managers where league_id = :'F' and slot = 'BBB')), 25.0);

\echo ''
\echo '--- a graded week is what the matchup said, not what today says ---'

\o /dev/null
select grade_week(:'F', 1);
\o

select expect('grading it does not change the number',
  (select points_for from season_points_for(:'F')
    where manager_id = (select id from managers where league_id = :'F' and slot = 'AAA')), 50.0);

select expect('and the standings agree with it',
  (select points_for from standings(:'F')
    where manager_id = (select id from managers where league_id = :'F' and slot = 'AAA')), 50.0);

-- A settled week is settled. Recomputing it against whatever the roster looks
-- like today would quietly rewrite a result every time somebody made a trade.
\o /dev/null
delete from roster_slots
 where league_id = :'F' and player_name in ('Line Starter QB', 'Line Starter RB');
\o

select expect('and trading the men who scored it away does not take it back',
  (select points_for from season_points_for(:'F')
    where manager_id = (select id from managers where league_id = :'F' and slot = 'AAA')), 50.0);

\echo ''
\echo '--- and a manager who has scored nothing is still a row ---'

\o /dev/null
insert into managers (league_id, slot, name, franchise) values (:'F', 'CCC', 'C', 'Charlie');
\o

select expect('at nought rather than missing from the table',
  (select points_for from season_points_for(:'F')
    where manager_id = (select id from managers where league_id = :'F' and slot = 'CCC')), 0.0);

select expect('so every franchise in the league has a number',
  (select count(*)::int from season_points_for(:'F')), 3);

\echo ''
\echo '════════ the postseason is not the season ════════'
--
-- Playoff games are written into the same table as the regular season, with a
-- flag saying which they are. regular_season_weeks() reads the flag. standings()
-- never did, so a champion finished the year with three extra wins on the
-- League page — and reverse-standings draft order, which reads the same
-- numbers, handed the best team a better pick for winning the title.

\o /dev/null
\set PS  '99999999-0000-0000-0000-0000000000bb'
\set PSU 'dc900000-1111-4000-8000-000000000001'

insert into auth.users (id) values (:'PSU');
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'PS', 'Postseason', 2033, 'AAA', '{"starters":{"QB":1},"bench":20}'::jsonb);

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'PS', 'AAA', 'A', 'Alpha', :'PSU'),
  (:'PS', 'BBB', 'B', 'Bravo', null);

-- One regular week: Alpha wins it.
insert into matchups (league_id, week, home_manager, away_manager,
                      home_points, away_points, winner, final, playoff)
  select :'PS', 1,
         (select id from managers where league_id = :'PS' and slot = 'AAA'),
         (select id from managers where league_id = :'PS' and slot = 'BBB'),
         100, 90,
         (select id from managers where league_id = :'PS' and slot = 'AAA'),
         true, false;

-- And one playoff week, which is not the season.
insert into matchups (league_id, week, home_manager, away_manager,
                      home_points, away_points, winner, final, playoff, playoff_round)
  select :'PS', 15,
         (select id from managers where league_id = :'PS' and slot = 'AAA'),
         (select id from managers where league_id = :'PS' and slot = 'BBB'),
         120, 80,
         (select id from managers where league_id = :'PS' and slot = 'AAA'),
         true, true, 1;
\o

select expect('a title does not add a win to the regular season',
  (select wins from standings(:'PS')
    where manager_id = (select id from managers where league_id = :'PS' and slot = 'AAA')), 1);

select expect('nor a loss to the beaten side',
  (select losses from standings(:'PS')
    where manager_id = (select id from managers where league_id = :'PS' and slot = 'BBB')), 1);

select expect('and postseason points are not season points',
  (select points_for from standings(:'PS')
    where manager_id = (select id from managers where league_id = :'PS' and slot = 'AAA')), 100::numeric);

-- The same table drives the League tab's points column, so it had the same
-- hole from the day it was written.
select expect('the season total agrees',
  (select points_for from season_points_for(:'PS')
    where manager_id = (select id from managers where league_id = :'PS' and slot = 'AAA')), 100.0);

\echo ''
\echo '════════ rolling into next season ════════'
--
-- The one moment in a dynasty league that cannot be done twice. What comes out
-- of it is the rookie draft, and a rookie draft in the wrong order — or missing
-- the picks people traded for — is a year of dealing thrown away.

\o /dev/null
\set RS  '99999999-0000-0000-0000-0000000000bc'
\set RSU 'dd900000-1111-4000-8000-000000000001'

insert into auth.users (id) values (:'RSU');
insert into leagues (id, name, season, inaugural_season, commissioner_slot, settings, draft_state)
values (:'RS', 'Rollover', 2033, 2033, 'AAA',
        '{"starters":{"QB":1},"bench":20,"rounds":24,"rookieRounds":3}'::jsonb, 'complete');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'RS', 'AAA', 'A', 'Alpha',   true,  :'RSU'),
  (:'RS', 'BBB', 'B', 'Bravo',   false, null),
  (:'RS', 'CCC', 'C', 'Charlie', false, null),
  (:'RS', 'DDD', 'D', 'Delta',   false, null);

-- A finished season, and deliberately not in alphabetical order: Bravo was
-- worst and Alpha won it. Without that the two orderings coincide and a board
-- built by franchise slot passes a test meant for reverse standings.
insert into matchups (league_id, week, home_manager, away_manager,
                      home_points, away_points, winner, final, playoff)
  select :'RS', w.week, h.id, a.id, w.hp, w.ap,
         case when w.hp > w.ap then h.id else a.id end, true, false
    from (values
      (1, 'AAA', 'BBB', 120, 60),
      (1, 'CCC', 'DDD', 110, 100),
      (2, 'AAA', 'DDD', 118, 90),
      (2, 'CCC', 'BBB', 105, 70)
    ) as w(week, home, away, hp, ap)
    join managers h on h.league_id = :'RS' and h.slot = w.home
    join managers a on a.league_id = :'RS' and a.slot = w.away;

insert into league_champions (league_id, season, manager_id, franchise, decided_at)
  select :'RS', 2033, id, 'Alpha', now()
    from managers where league_id = :'RS' and slot = 'AAA';

-- And a pick traded a year in advance, which is the whole point of holding
-- them early: Delta's first rounder belongs to Alpha.
select award_draft_picks(:'RS', 2034);
update draft_pick_assets
   set manager_id = (select id from managers where league_id = :'RS' and slot = 'BBB')
 where league_id = :'RS' and season = 2034 and round = 1
   and origin_manager = (select id from managers where league_id = :'RS' and slot = 'AAA');

select signin(:'RSU');
select roll_season(:'RS');
\o

select expect('the league is playing the next season',
  (select season from leagues where id = :'RS'), 2034);

-- A rookie draft, not a startup one.
select expect('the board is as many rounds as a rookie draft has',
  (select max(round)::int from draft_picks where league_id = :'RS'), 3);

-- Reverse standings, read from the season that has just finished. Computed
-- after the matchups and the seeds were deleted, there is nothing left to read
-- and the order collapses to franchise slot.
select expect('the worst team picks first',
  (select m.slot from draft_picks p join managers m on m.id = p.manager_id
    where p.league_id = :'RS' and p.overall = 1), 'BBB');

-- In round three, where nobody has traded anything. Round one cannot answer
-- this: the champion's own first belongs to Bravo now, so the last pick of
-- that round is Bravo's, which is the point of having traded for it.
select expect('and the champion picks last',
  (select m.slot from draft_picks p join managers m on m.id = p.manager_id
    where p.league_id = :'RS' and p.round = 3
    order by p.overall desc limit 1), 'AAA');

-- Snaking, as the startup draft does: the worst team goes first in round one
-- and last in round two.
select expect('the board snakes',
  (select m.slot from draft_picks p join managers m on m.id = p.manager_id
    where p.league_id = :'RS' and p.round = 2
    order by p.overall desc limit 1), 'BBB');

-- The pick Alpha traded for a year ago has to be on the board as Alpha's.
select expect('a pick traded a year early belongs to whoever holds it',
  (select count(*)::int from draft_picks p
    join managers m on m.id = p.manager_id
   where p.league_id = :'RS' and p.round = 1 and m.slot = 'BBB'), 2);

select expect('and the manager who traded it away has none',
  (select count(*)::int from draft_picks p
    join managers m on m.id = p.manager_id
   where p.league_id = :'RS' and p.round = 1 and m.slot = 'AAA'), 0);

\echo ''
\echo '════════ the phone in a pocket ════════'
--
-- Four kinds of notification and a manager who has asked for none of them by
-- default, because turning notifications on is a thing somebody does and not
-- a thing that happens to them. Everything here is about the queue refusing
-- to hold what nobody asked for: an outbox that fills with messages no device
-- wants is an outbox that never drains.

\o /dev/null
\set P  '99999999-0000-0000-0000-0000000000ae'
\set PU 'cf900000-1111-4000-8000-000000000001'
\set PU2 'cf900000-1111-4000-8000-000000000002'

insert into auth.users (id) values (:'PU'), (:'PU2');

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'P', 'Pocket', 2030, 'AAA',
        '{"starters":{"QB":1,"RB":1,"WR":1,"TE":1},"bench":20}'::jsonb);

insert into managers (league_id, slot, name, franchise, auth_user_id) values
  (:'P', 'AAA', 'A', 'Alpha', :'PU'),
  (:'P', 'BBB', 'B', 'Bravo', :'PU2');

select signin(:'PU');
\o

select expect('nobody is signed up for anything to begin with',
  (select push_scores or push_recap or push_injuries or push_projections
     from managers where league_id = :'P' and slot = 'AAA'), false);

\o /dev/null
select subscribe_push('https://push.example/aaa', 'BKEY-AAA', 'AUTH-AAA');
\o

select expect('a browser can say it will accept them',
  (select count(*)::int from push_subscriptions
    where manager_id = (select id from managers where league_id = :'P' and slot = 'AAA')), 1);

-- A browser hands back the same endpoint when it re-subscribes, and a second
-- row would mean two copies of every notification on one phone.
\o /dev/null
select subscribe_push('https://push.example/aaa', 'BKEY-AAA2', 'AUTH-AAA2');
\o

select expect('subscribing twice is still one device',
  (select count(*)::int from push_subscriptions where endpoint = 'https://push.example/aaa'), 1);

select expect('with the keys it gave the second time',
  (select p256dh from push_subscriptions where endpoint = 'https://push.example/aaa'), 'BKEY-AAA2');

\echo ''
\echo '--- and nothing is queued for a kind nobody asked for ---'

select expect('a score nobody wants is not queued',
  enqueue_push((select id from managers where league_id = :'P' and slot = 'AAA'),
    'scores', 'Steel Cartel 104.6', 'You are up by 11.', '/lineup', 'w1-score'), false);

select expect('and the outbox is empty',
  (select count(*)::int from push_outbox where league_id = :'P'), 0);

\o /dev/null
update managers set push_scores = true
 where league_id = :'P' and slot = 'AAA';
\o

select expect('once asked for, it is',
  enqueue_push((select id from managers where league_id = :'P' and slot = 'AAA'),
    'scores', 'Steel Cartel 104.6', 'You are up by 11.', '/lineup', 'w1-score'), true);

-- The scoring cron runs every few minutes all afternoon. Without this it would
-- say the same thing every few minutes.
select expect('saying the same thing twice says it once',
  enqueue_push((select id from managers where league_id = :'P' and slot = 'AAA'),
    'scores', 'Steel Cartel 104.6', 'You are up by 11.', '/lineup', 'w1-score'), false);

select expect('so there is one message waiting',
  (select count(*)::int from push_outbox where league_id = :'P'), 1);

select expect('a different thing is a different message',
  enqueue_push((select id from managers where league_id = :'P' and slot = 'AAA'),
    'scores', 'Steel Cartel 118.2', 'You are up by 4.', '/lineup', 'w1-score-2'), true);

-- Asking for scores is not asking for everything.
select expect('a kind they did not ask for is still refused',
  enqueue_push((select id from managers where league_id = :'P' and slot = 'AAA'),
    'injuries', 'Jahmyr Gibbs', 'Doubtful.', '/my-team', 'w1-gibbs'), false);

\echo ''
\echo '--- nor for somebody with nothing to be told on ---'

\o /dev/null
update managers set push_scores = true where league_id = :'P' and slot = 'BBB';
\o

select expect('a manager with no device queues nothing, however keen',
  enqueue_push((select id from managers where league_id = :'P' and slot = 'BBB'),
    'scores', 'Bravo 98.2', 'You are down by 6.', '/lineup', 'w1-score'), false);

\echo ''
\echo '--- claiming is what stops it being sent twice ---'

select expect('both waiting messages are claimed',
  (select count(*)::int from claim_push(40)), 2);

select expect('and a second run claims nothing',
  (select count(*)::int from claim_push(40)), 0);

\o /dev/null
-- One delivered, one the network would not take.
select push_sent(
  array(select id from push_outbox where league_id = :'P' and dedupe = 'w1-score'),
  array['https://push.example/aaa']);
select push_failed(
  array(select id from push_outbox where league_id = :'P' and dedupe = 'w1-score-2'),
  array[]::text[], array['https://push.example/aaa']);
\o

select expect('what went is marked gone',
  (select sent_at is not null from push_outbox
    where league_id = :'P' and dedupe = 'w1-score'), true);

select expect('what did not is waiting again',
  (select claimed_at is null from push_outbox
    where league_id = :'P' and dedupe = 'w1-score-2'), true);

select expect('so the next run picks it up rather than losing it',
  (select count(*)::int from claim_push(40)), 1);

-- A refusal is counted against the device, not against the message. This used
-- to add one to exactly the rows it deleted on the next line, so the count
-- never survived and a device behind a push service having a bad week was
-- retried forever.
select expect('and the device that refused has a mark against it',
  (select failures from push_subscriptions where endpoint = 'https://push.example/aaa'), 1);

\o /dev/null
-- Five in a row and it is a device that is gone in every way but the row.
select push_failed(array[]::uuid[], array[]::text[],
  array['https://push.example/aaa','https://push.example/aaa',
        'https://push.example/aaa','https://push.example/aaa']);
\o

select expect('five refusals and it stops being tried',
  (select count(*)::int from claim_push(40)), 0);

select expect('though the row is still there, waiting for it to come back',
  (select count(*)::int from push_subscriptions where endpoint = 'https://push.example/aaa'), 1);

\o /dev/null
-- Coming back is coming back: subscribing again forgives whatever it owed.
select signin(:'PU');
select subscribe_push('https://push.example/aaa', 'BKEY-AAA2', 'AUTH-AAA2');
\o

select expect('and a device that comes back is tried again',
  (select failures from push_subscriptions where endpoint = 'https://push.example/aaa'), 0);

\echo ''
\echo '--- a device the push service says is gone, goes ---'

\o /dev/null
select push_failed(array[]::uuid[], array['https://push.example/aaa'], array[]::text[]);
\o

select expect('a revoked endpoint is deleted rather than retried forever',
  (select count(*)::int from push_subscriptions where endpoint = 'https://push.example/aaa'), 0);

-- And with nothing to send to, the queue stops offering the message.
select expect('and nothing is claimed for a manager with no devices left',
  (select count(*)::int from claim_push(40)), 0);

\echo ''
\echo '--- and a subscription is nobody elses business ---'

select expect('nobody has that device yet',
  (select count(*)::int from push_subscriptions where endpoint = 'https://push.example/bbb'), 0);

\o /dev/null
select signin(:'PU2');
select subscribe_push('https://push.example/bbb', 'BKEY-BBB', 'AUTH-BBB');
select signin(:'PU');
select forget_push('https://push.example/bbb');
\o

-- An endpoint is a capability: anybody holding one can send that browser a
-- notification, so deleting somebody else's has to be impossible even knowing
-- the string.
select expect('another manager''s device survives being forgotten by you',
  (select count(*)::int from push_subscriptions where endpoint = 'https://push.example/bbb'), 1);

\o /dev/null
select signin(:'PU2');
select forget_push('https://push.example/bbb');
\o

select expect('but your own goes when you say so',
  (select count(*)::int from push_subscriptions where endpoint = 'https://push.example/bbb'), 0);

\echo ''
\echo '--- and the four things it is worth being told ---'

\o /dev/null
-- Alpha wants all four; Bravo wants none, and is here to prove the queue is
-- per manager rather than per league.
update managers set push_scores = true, push_recap = true,
                    push_injuries = true, push_projections = true
 where league_id = :'P' and slot = 'AAA';
update managers set push_scores = false where league_id = :'P' and slot = 'BBB';

-- Alpha's, explicitly: the block above left Bravo signed in, and a device
-- attached to the wrong manager makes every check below quietly pass by
-- queueing nothing.
select signin(:'PU');
select subscribe_push('https://push.example/aaa2', 'BKEY', 'AUTH');

insert into nfl_players (name, team, position) values
  ('Pocket QB', 'SEA', 'QB'), ('Pocket RB', 'DAL', 'RB'),
  ('Pocket Hurt', 'BUF', 'WR'), ('Pocket Fine', 'GB', 'TE')
on conflict (name) do update set team = excluded.team, injury_status = null;

-- With positions: best_ball_lineup reads the one on roster_slots, not the one
-- on nfl_players, and a roster with none scores nought however much its
-- players did.
insert into roster_slots (league_id, manager_id, player_name, lineup_slot, position)
  select :'P', m.id, t.n, 'BENCH', t.p from managers m,
         unnest(array['Pocket QB','Pocket Hurt','Pocket Fine'],
                array['QB','WR','TE']) as t(n, p)
   where m.league_id = :'P' and m.slot = 'AAA';
insert into roster_slots (league_id, manager_id, player_name, lineup_slot, position)
  select :'P', m.id, 'Pocket RB', 'BENCH', 'RB'
    from managers m where m.league_id = :'P' and m.slot = 'BBB';

insert into matchups (league_id, week, home_manager, away_manager, final)
  select :'P', 1,
         (select id from managers where league_id = :'P' and slot = 'AAA'),
         (select id from managers where league_id = :'P' and slot = 'BBB'),
         false;

-- Bravo is ahead.
insert into player_scores (league_id, week, player_name, points)
values (:'P', 1, 'Pocket QB', 8), (:'P', 1, 'Pocket RB', 28);
\o


select expect('a matchup in progress is worth one message to whoever asked',
  push_score_news(:'P', 1), 1);

select expect('and it says who is ahead, from the reader''s side',
  (select body from push_outbox
    where league_id = :'P' and dedupe = 'score:w1:a:0'),
  'Behind Bravo by 20.0.');

-- The cron runs again five minutes later and nothing has changed.
select expect('running again while nothing has changed says nothing again',
  push_score_news(:'P', 1), 0);

\o /dev/null
update player_scores set points = 48 where league_id = :'P' and player_name = 'Pocket QB';
\o

select expect('but the lead changing hands is worth saying',
  push_score_news(:'P', 1), 1);

select expect('and now it reads the other way',
  (select body from push_outbox
    where league_id = :'P' and kind = 'scores' and dedupe = 'score:w1:h:1'),
  'Ahead of Bravo by 20.0.');

select expect('a manager who did not ask is told nothing either way',
  (select count(*)::int from push_outbox o join managers m on m.id = o.manager_id
    where m.slot = 'BBB' and m.league_id = :'P'), 0);

-- Every lead change, which is what the switch promises. The key used to be
-- just who was ahead — three values for a whole week — so the first time each
-- side took the lead was news and every flip after it was silently dropped.
\o /dev/null
update player_scores set points = 4 where league_id = :'P' and player_name = 'Pocket QB';
select push_score_news(:'P', 1);
update player_scores set points = 60 where league_id = :'P' and player_name = 'Pocket QB';
select push_score_news(:'P', 1);
\o

select expect('a lead that changes back is said again',
  (select count(*)::int from push_outbox
    where league_id = :'P' and dedupe like 'score:w1:%'), 4);

-- But a lead that merely stands is not repeated, or a Sunday is thirty
-- notifications.
\o /dev/null
update player_scores set points = 70 where league_id = :'P' and player_name = 'Pocket QB';
select push_score_news(:'P', 1);
\o

select expect('while a lead that only widens is not',
  (select count(*)::int from push_outbox
    where league_id = :'P' and dedupe like 'score:w1:%'), 4);

\echo ''
\echo '--- nought to nought is not news ---'

\o /dev/null
insert into matchups (league_id, week, home_manager, away_manager, final)
  select :'P', 2,
         (select id from managers where league_id = :'P' and slot = 'AAA'),
         (select id from managers where league_id = :'P' and slot = 'BBB'),
         false;
\o

select expect('a week nobody has played yet says nothing', push_score_news(:'P', 2), 0);

\echo ''
\echo '--- the week, once it is over ---'

select expect('an ungraded week has no recap in it', push_recap_news(:'P', 1), 0);

\o /dev/null
update matchups
   set final = true, home_points = 52, away_points = 20,
       winner = (select id from managers where league_id = :'P' and slot = 'AAA')
 where league_id = :'P' and week = 1;
\o

select expect('a graded week is recapped', push_recap_news(:'P', 1), 1);

select expect('saying who won and by how much',
  (select title || ' / ' || body from push_outbox
    where league_id = :'P' and kind = 'recap'),
  'Week 1: won / Alpha 52.0, Bravo 20.0.');

-- A commissioner regrading a week must not send it round again.
select expect('and grading it twice recaps it once', push_recap_news(:'P', 1), 0);

\echo ''
\echo '--- and somebody on your roster going down ---'

\o /dev/null
update nfl_players set injury_status = 'questionable' where name = 'Pocket Hurt';
\o

-- Questionable is a designation almost everybody carries by December. It
-- changes nothing a best-ball manager would do, so it is not worth a buzz.
select expect('a doubt is not worth waking somebody for', push_injury_news(:'P'), 0);

\o /dev/null
update nfl_players set injury_status = 'out', injury_detail = 'Hamstring'
 where name = 'Pocket Hurt';
\o

select expect('being ruled out is', push_injury_news(:'P'), 1);

select expect('and it says what is wrong with him',
  (select title || ' / ' || body from push_outbox where league_id = :'P' and kind = 'injuries'),
  'Pocket Hurt / Out — Hamstring.');

select expect('the same news the next night is not news again', push_injury_news(:'P'), 0);

\o /dev/null
update nfl_players set injury_status = 'ir', injury_detail = 'Torn ACL'
 where name = 'Pocket Hurt';
\o

-- A downgrade is a different fact, and the one that actually changes what a
-- manager does with the roster spot.
select expect('but being downgraded is', push_injury_news(:'P'), 1);

\o /dev/null
-- Once he is stashed the manager plainly knows, and saying so again is the
-- app telling somebody what they just did.
update roster_slots set lineup_slot = 'IR'
 where league_id = :'P' and player_name = 'Pocket Hurt';
update nfl_players set injury_status = 'out' where name = 'Pocket Hurt';
\o

select expect('a man already on the reserve is not reported again', push_injury_news(:'P'), 0);

select expect('and a fit player is never mentioned at all',
  (select count(*)::int from push_outbox
    where league_id = :'P' and body like '%Pocket Fine%'), 0);

\echo ''
\echo '════════ a trade answers to the league ════════'
--
-- Two managers agreeing is no longer the end of it. The deal goes to the
-- other ten, and settles one of three ways: enough vetoes kills it, enough
-- approvals sends it through early, and — the important one — silence sends
-- it through once the window closes. A league where nobody votes must not be
-- a league where nothing trades.

\o /dev/null
\set V  '99999999-0000-0000-0000-0000000000ad'
\set VA 'ce900000-1111-4000-8000-00000000000a'
\set VB 'ce900000-1111-4000-8000-00000000000b'
\set VC 'ce900000-1111-4000-8000-00000000000c'
\set VD 'ce900000-1111-4000-8000-00000000000d'
\set VE 'ce900000-1111-4000-8000-00000000000e'
\set VF 'ce900000-1111-4000-8000-00000000000f'
\set VT1 'ce111111-1111-4000-8000-000000000001'
\set VT2 'ce111111-1111-4000-8000-000000000002'
\set VT3 'ce111111-1111-4000-8000-000000000003'
\set VT4 'ce111111-1111-4000-8000-000000000004'

insert into auth.users (id)
values (:'VA'), (:'VB'), (:'VC'), (:'VD'), (:'VE'), (:'VF');

-- Season 2029, so no game fixture anywhere else in this file gives the
-- kickoff lock an opinion and every trade here moves at once.
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'V', 'Ballot', 2029, 'AAA',
        '{"starters":{"QB":1},"bench":20,"rounds":24,"waiverMode":"none"}'::jsonb);

-- Alpha and Bravo do the dealing; the other four are the electorate, which is
-- exactly the bar, so "one short" and "just enough" are both reachable.
insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'V', 'AAA', 'A', 'Alpha',   true,  :'VA'),
  (:'V', 'BBB', 'B', 'Bravo',   false, :'VB'),
  (:'V', 'CCC', 'C', 'Charlie', false, :'VC'),
  (:'V', 'DDD', 'D', 'Delta',   false, :'VD'),
  (:'V', 'EEE', 'E', 'Echo',    false, :'VE'),
  (:'V', 'FFF', 'F', 'Foxtrot', false, :'VF');

insert into nfl_players (name, team, position) values
  ('Vote Alpha1', 'SEA', 'QB'), ('Vote Bravo1', 'BUF', 'QB'),
  ('Vote Alpha2', 'DAL', 'QB'), ('Vote Bravo2', 'MIA', 'QB'),
  ('Vote Alpha3', 'DEN', 'QB'), ('Vote Bravo3', 'GB',  'QB'),
  ('Vote Alpha4', 'CHI', 'QB'), ('Vote Bravo4', 'NYJ', 'QB')
on conflict (name) do update set team = excluded.team;

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'V', m.id, t.n, t.s from managers m,
         unnest(array['Vote Alpha1','Vote Alpha2','Vote Alpha3','Vote Alpha4'],
                array['QB','BENCH','BENCH','BENCH']) as t(n, s)
   where m.league_id = :'V' and m.slot = 'AAA';

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'V', m.id, t.n, t.s from managers m,
         unnest(array['Vote Bravo1','Vote Bravo2','Vote Bravo3','Vote Bravo4'],
                array['QB','BENCH','BENCH','BENCH']) as t(n, s)
   where m.league_id = :'V' and m.slot = 'BBB';

-- Four agreed trades, one for each way a vote can end.
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
  select t.id, :'V',
         (select id from managers where league_id = :'V' and slot = 'AAA'),
         (select id from managers where league_id = :'V' and slot = 'BBB'),
         t.offer, 'agreed', true, true
    from (values
      (:'VT1'::uuid, '{"give":["Vote Alpha1"],"get":["Vote Bravo1"]}'::jsonb),
      (:'VT2'::uuid, '{"give":["Vote Alpha2"],"get":["Vote Bravo2"]}'::jsonb),
      (:'VT3'::uuid, '{"give":["Vote Alpha3"],"get":["Vote Bravo3"]}'::jsonb)
    ) as t(id, offer);

select signin(:'VA');
\o

select expect('four of the others decide it', veto_threshold(:'V'), 4);
select expect('and they get forty-eight hours', trade_vote_hours(:'V'), 48);

\o /dev/null
select open_trade_vote(:'VT1');
\o

select expect('an agreed trade goes to the league rather than through',
  (select status from trades where id = :'VT1'), 'voting');

select expect('and nobody has moved while it is out',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'V' and r.player_name = 'Vote Alpha1'), 'AAA');

select expect('the clock is running',
  (select voting_opened_at is not null from trades where id = :'VT1'), true);

select expect('opening it twice is not an error',
  (select (open_trade_vote(:'VT1') ->> 'ok')::boolean), true);

\echo ''
\echo '--- the two in the deal do not get a say ---'

select expect('the manager who offered cannot vote on his own trade',
  refuses(format('select cast_trade_vote(%L, %L)', :'VT1', 'approve')),
  'You are in this trade — you have already had your say');

\o /dev/null
select signin(:'VB');
\o

select expect('nor can the manager who accepted',
  refuses(format('select cast_trade_vote(%L, %L)', :'VT1', 'veto')),
  'You are in this trade — you have already had your say');

select expect('and neither of them left a ballot behind',
  (select count(*)::int from trade_votes where trade_id = :'VT1'), 0);

\o /dev/null
select signin(:'U1');   -- a manager of an entirely different league
\o

select expect('somebody from another league has no vote here',
  refuses(format('select cast_trade_vote(%L, %L)', :'VT1', 'veto')),
  'Not your league');

\o /dev/null
select signin(:'VC');
\o

select expect('a vote is veto or approve, not anything else',
  refuses(format('select cast_trade_vote(%L, %L)', :'VT1', 'maybe')),
  'A vote is veto or approve');

\echo ''
\echo '--- enough vetoes kills it ---'

\o /dev/null
select signin(:'VC'); select cast_trade_vote(:'VT1', 'veto');
select signin(:'VD'); select cast_trade_vote(:'VT1', 'veto');
select signin(:'VE'); select cast_trade_vote(:'VT1', 'veto');
\o

select expect('three of the four is not enough',
  (select status from trades where id = :'VT1'), 'voting');

select expect('and the players are still where they were',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'V' and r.player_name = 'Vote Alpha1'), 'AAA');

\o /dev/null
select signin(:'VF'); select cast_trade_vote(:'VT1', 'veto');
\o

select expect('the fourth veto kills it',
  (select status from trades where id = :'VT1'), 'declined');

select expect('a vetoed trade moves nobody',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'V' and r.player_name = 'Vote Alpha1'), 'AAA');

select expect('and the league can see it was the league that did it',
  (select count(*)::int from admin_log
    where league_id = :'V' and action = 'trade_vetoed'), 1);

select expect('a settled trade takes no more votes',
  refuses(format('select cast_trade_vote(%L, %L)', :'VT1', 'approve')),
  'This trade is not open for voting');

\echo ''
\echo '--- enough approvals sends it through early ---'

\o /dev/null
select signin(:'VA'); select open_trade_vote(:'VT2');
select signin(:'VC'); select cast_trade_vote(:'VT2', 'approve');
select signin(:'VD'); select cast_trade_vote(:'VT2', 'approve');
select signin(:'VE'); select cast_trade_vote(:'VT2', 'approve');
\o

select expect('three approvals do not shorten the wait',
  (select status from trades where id = :'VT2'), 'voting');

\o /dev/null
select signin(:'VF'); select cast_trade_vote(:'VT2', 'approve');
\o

select expect('the fourth sends it through without waiting out the clock',
  (select status from trades where id = :'VT2'), 'executed');

select expect('and the players actually change hands',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'V' and r.player_name = 'Vote Alpha2'), 'BBB');

select expect('both ways',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'V' and r.player_name = 'Vote Bravo2'), 'AAA');

\echo ''
\echo '--- and silence sends it through once the window closes ---'

\o /dev/null
select signin(:'VA'); select open_trade_vote(:'VT3');
\o

select expect('nothing happens while the window is open',
  settle_trade_vote(:'VT3'), null);

select expect('a split short of the bar is still open',
  (select status from trades where id = :'VT3'), 'voting');

\o /dev/null
-- Wind the clock back past the forty-eight hours rather than waiting them out.
update trades set voting_opened_at = now() - interval '49 hours' where id = :'VT3';
select settle_trade_votes(:'V');
\o

select expect('an unvoted trade goes through when the window closes',
  (select status from trades where id = :'VT3'), 'executed');

select expect('and its players move',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'V' and r.player_name = 'Vote Alpha3'), 'BBB');

\echo ''
\echo '--- the commissioner can put one through regardless ---'

\o /dev/null
-- A deal between two managers the commissioner is not one of, because forcing
-- your own is the exact thing the vote exists to stop and is checked below.
-- Bravo gives Charlie a man for nothing, which is the shape a league vetoes.
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
values (:'VT4', :'V',
        (select id from managers where league_id = :'V' and slot = 'BBB'),
        (select id from managers where league_id = :'V' and slot = 'CCC'),
        '{"give":["Vote Bravo4"],"get":[]}'::jsonb, 'agreed', true, true);

select signin(:'VB'); select open_trade_vote(:'VT4');
select signin(:'VD'); select cast_trade_vote(:'VT4', 'veto');
select signin(:'VE'); select cast_trade_vote(:'VT4', 'veto');
\o

select expect('a manager who is not the commissioner cannot force a trade',
  refuses(format('select force_trade(%L)', :'VT4')),
  'Only the commissioner can force a trade');

\o /dev/null
select signin(:'VC');
\o

select expect('nor can a voter who does not like how it is going',
  refuses(format('select force_trade(%L)', :'VT4')),
  'Only the commissioner can force a trade');

\o /dev/null
select signin(:'VA');
\o

-- The one deal a commissioner may not put through is their own. Overriding a
-- league vote on somebody else's trade is the job; overriding it on yours is
-- the thing the vote exists to prevent.
select expect('not even the commissioner forces a trade they are in',
  refuses(format('select force_trade(%L)', :'VT1')),
  'You are in this trade — the league decides it, not you');

\o /dev/null
select force_trade(:'VT4');
\o

select expect('the commissioner can, mid-vote',
  (select status from trades where id = :'VT4'), 'executed');

select expect('and the player moves to the manager it was forced for',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'V' and r.player_name = 'Vote Bravo4'), 'CCC');

-- Overriding a league vote is the kind of thing a commissioner should have to
-- answer for, so it is written down with who did it.
select expect('overriding the league leaves a mark',
  (select count(*)::int from admin_log
    where league_id = :'V' and action = 'trade_forced'), 1);

select expect('naming the commissioner who did it',
  (select l.actor = (select id from managers where league_id = :'V' and slot = 'AAA')
     from admin_log l where l.league_id = :'V' and l.action = 'trade_forced'), true);

\echo ''
\echo '--- a vote on a deal that has fallen apart settles rather than sticking ---'
--
-- Forty-eight hours is long enough for a player in the offer to be somewhere
-- else. apply_trade raises at that, and the raise used to take the deciding
-- voter's ballot with it: a 403, the vote rolled back, and the trade stuck in
-- 'voting' forever one short of the bar — and on the nightly pass, one such
-- trade aborted the loop for every other trade in the league.

\o /dev/null
\set VT6 'ce111111-1111-4000-8000-000000000006'
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
values (:'VT6', :'V',
        (select id from managers where league_id = :'V' and slot = 'BBB'),
        (select id from managers where league_id = :'V' and slot = 'CCC'),
        '{"give":["Vote Bravo3"],"get":[]}'::jsonb, 'agreed', true, true);

select signin(:'VB'); select open_trade_vote(:'VT6');

-- And now the man is not where the offer says he is.
delete from roster_slots where league_id = :'V' and player_name = 'Vote Bravo3';

update trades set voting_opened_at = now() - interval '49 hours' where id = :'VT6';
\o

select expect('a trade whose players have moved is settled, not stuck',
  settle_trade_vote(:'VT6'), 'declined');

select expect('and it says so in the log rather than vanishing',
  (select count(*)::int from admin_log
    where league_id = :'V' and action = 'trade_void'), 1);

-- The half that actually hurt: one broken trade took the whole run with it.
\o /dev/null
\set VT7 'ce111111-1111-4000-8000-000000000007'
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted, voting_opened_at)
values (:'VT7', :'V',
        (select id from managers where league_id = :'V' and slot = 'BBB'),
        (select id from managers where league_id = :'V' and slot = 'CCC'),
        '{"give":["Vote Gone"],"get":[]}'::jsonb, 'voting', true, true,
        now() - interval '49 hours');

\set VT8 'ce111111-1111-4000-8000-000000000008'
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted, voting_opened_at)
values (:'VT8', :'V',
        (select id from managers where league_id = :'V' and slot = 'BBB'),
        (select id from managers where league_id = :'V' and slot = 'CCC'),
        '{"give":["Vote Spare"],"get":[]}'::jsonb, 'voting', true, true,
        now() - interval '49 hours');

insert into nfl_players (name, team, position) values ('Vote Spare', 'LAC', 'QB')
  on conflict (name) do update set team = excluded.team;
insert into roster_slots (league_id, manager_id, player_name, lineup_slot, position)
  select :'V', id, 'Vote Spare', 'BENCH', 'QB'
    from managers where league_id = :'V' and slot = 'BBB';

select settle_trade_votes(:'V');
\o

select expect('a broken trade does not take the good one down with it',
  (select status from trades where id = :'VT8'), 'executed');

select expect('and the broken one is declined',
  (select status from trades where id = :'VT7'), 'declined');

\echo ''
\echo '--- and rewriting the terms throws away the votes cast on the old ones ---'
--
-- Three managers vetoing a lopsided deal must not have their vetoes counted
-- against whatever it is rewritten into. They were also filtered off the home
-- page as having already voted, so they could not correct it.

\o /dev/null
\set VT9 'ce111111-1111-4000-8000-000000000009'
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
values (:'VT9', :'V',
        (select id from managers where league_id = :'V' and slot = 'BBB'),
        (select id from managers where league_id = :'V' and slot = 'CCC'),
        '{"give":["Vote Bravo1"],"get":[]}'::jsonb, 'agreed', true, true);

select signin(:'VB'); select open_trade_vote(:'VT9');
select signin(:'VD'); select cast_trade_vote(:'VT9', 'veto');
select signin(:'VE'); select cast_trade_vote(:'VT9', 'veto');
select signin(:'VF'); select cast_trade_vote(:'VT9', 'veto');
\o

select expect('three vetoes stand while the terms do',
  (select count(*)::int from trade_votes where trade_id = :'VT9'), 3);

\o /dev/null
select signin(:'VB');
update trades set offer = '{"give":["Vote Bravo1"],"get":["Vote Alpha1"]}'::jsonb
 where id = :'VT9';
\o

select expect('changing them throws the ballots away',
  (select count(*)::int from trade_votes where trade_id = :'VT9'), 0);

select expect('and stops the clock, so the new terms get a full window',
  (select voting_opened_at is null from trades where id = :'VT9'), true);

\echo ''
\echo '--- and only the two in a deal may put it to the league ---'

\o /dev/null
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
values ('ce111111-1111-4000-8000-000000000005', :'V',
        (select id from managers where league_id = :'V' and slot = 'AAA'),
        (select id from managers where league_id = :'V' and slot = 'BBB'),
        '{"give":["Vote Bravo1"],"get":["Vote Alpha1"]}'::jsonb,
        'open', false, false);
select signin(:'VC');
\o

select expect('a bystander cannot open the vote',
  refuses(format('select open_trade_vote(%L)', 'ce111111-1111-4000-8000-000000000005')),
  'Not your trade');

\o /dev/null
select signin(:'VA');
\o

select expect('nor can a party, before the other side has accepted',
  refuses(format('select open_trade_vote(%L)', 'ce111111-1111-4000-8000-000000000005')),
  'Both managers must accept first');

\echo ''
\echo '--- a ballot is the leagues to read and nobodys to stuff ---'

select expect('the league can see who voted which way',
  (select count(*)::int from trade_votes where trade_id = :'VT1'), 4);

select expect('changing your mind replaces your vote rather than adding one',
  (select count(*)::int from trade_votes
    where trade_id = :'VT4' and manager_id =
      (select id from managers where league_id = :'V' and slot = 'DDD')), 1);

\echo ''
\echo '--- and both managers are told what the league did ---'

-- The old notice said "they declined your offer", which after a veto names
-- the wrong person and the wrong reason, and told the manager who accepted
-- nothing at all even though it was equally their deal.

select expect('a veto is reported as the league, to the manager who proposed it',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where m.league_id = :'V' and m.slot = 'AAA'
      and n.body = 'The league vetoed your trade with Bravo.'), 1);

select expect('and to the manager who accepted it',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where m.league_id = :'V' and m.slot = 'BBB'
      and n.body = 'The league vetoed your trade with Alpha.'), 1);

select expect('nobody is told the other manager declined, because they did not',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where m.league_id = :'V' and n.body like '%declined your offer%'), 0);

-- Both of them, not just the one who proposed it. Counted per manager rather
-- than in total, because the total moves every time a test above opens another
-- vote and an assertion that has to be retuned is an assertion nobody trusts.
select expect('going to the league is news to the manager who offered',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where m.league_id = :'V' and m.slot = 'AAA'
      and n.body = 'Your trade with Bravo is with the league.') > 0, true);

select expect('and to the manager who accepted',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where m.league_id = :'V' and m.slot = 'BBB'
      and n.body = 'Your trade with Alpha is with the league.') > 0, true);

-- Eleven notices a trade is how a notice list becomes something nobody reads.
select expect('but the voters are told nothing — the vote is on their home page',
  (select count(*)::int from notices n join managers m on m.id = n.manager_id
    where m.league_id = :'V' and m.slot not in ('AAA','BBB','CCC')), 0);

\echo ''
\echo '--- and being present is something only you can claim ---'

\o /dev/null
select signin(:'VC');
select touch_presence();
\o

select expect('using the app marks you present',
  (select last_seen_at is not null from managers
    where league_id = :'V' and slot = 'CCC'), true);

select expect('and marks nobody else',
  (select count(*)::int from managers
    where league_id = :'V' and slot <> 'CCC' and last_seen_at is not null), 0);

\echo ''
\echo '--- and a week is recapped once ---'

-- The recap takes the whole screen. Nothing about it matters more than the
-- marker that stops it taking the screen again on the next launch.

select expect('nobody has seen a recap to begin with',
  (select count(*)::int from managers
    where league_id = :'V' and recap_seen_week is not null), 0);

\o /dev/null
select signin(:'VC');
select see_recap(3);
\o

select expect('seeing one marks the week',
  (select recap_seen_week from managers where league_id = :'V' and slot = 'CCC'), 3);

select expect('and marks nobody else',
  (select count(*)::int from managers
    where league_id = :'V' and slot <> 'CCC' and recap_seen_week is not null), 0);

-- Two tabs open on a Tuesday morning both dismiss the same recap. The second
-- one must not be able to wind the marker back and play it again.
\o /dev/null
select see_recap(2);
\o

select expect('an older week cannot un-see a newer one',
  (select recap_seen_week from managers where league_id = :'V' and slot = 'CCC'), 3);

\o /dev/null
select see_recap(4);
\o

select expect('but the next week moves it on',
  (select recap_seen_week from managers where league_id = :'V' and slot = 'CCC'), 4);

select expect('and the function says where it landed',
  (select see_recap(4)), 4);

select expect('a recap with no week is refused',
  refuses($$select see_recap(null)$$), 'see_recap needs a week');

\echo ''
\echo '════════ a league that says nothing still fields a team ════════'
--
-- best_ball_lineup reads settings -> 'starters' and every lookup against an
-- empty object is nought, so a league whose settings never named a starting
-- lineup fielded nobody: every week nought, every matchup 0–0, points for
-- nought for the whole league. The app never saw it because readSettings lays
-- the saved blob over defaults, so every screen always had a lineup to draw.
-- Only the database took the silence literally, and the database is where the
-- scoring happens.

\set SL '99999999-0000-0000-0000-0000000000a1'
\set SS '99999999-0000-0000-0000-0000000000a2'

\o /dev/null
-- Two leagues, identical but for whether settings names a lineup at all.
insert into leagues (id, name, season, settings) values
  (:'SL', 'Silent', 2026, '{"bench": 4, "rounds": 1}'::jsonb),
  (:'SS', 'Spoken', 2026,
   '{"starters": {"QB": 1}, "bench": 4, "rounds": 1}'::jsonb);

insert into nfl_players (name, team, position) values
  ('Quiet QB', 'SEA', 'QB'), ('Quiet RB', 'DAL', 'RB'), ('Quiet WR', 'GB', 'WR')
on conflict (name) do update set team = excluded.team;

insert into managers (league_id, slot, name, franchise) values
  (:'SL', 'AAA', 'A', 'Alpha'), (:'SS', 'AAA', 'A', 'Alpha');

insert into roster_slots (league_id, manager_id, player_name, lineup_slot, position)
  select m.league_id, m.id, t.n, 'BENCH', t.p
    from managers m,
         unnest(array['Quiet QB','Quiet RB','Quiet WR'], array['QB','RB','WR']) as t(n, p)
   where m.league_id in (:'SL', :'SS');

insert into player_scores (league_id, week, player_name, points)
  select l, 1, t.n, t.p
    from unnest(array[:'SL'::uuid, :'SS'::uuid]) as l,
         unnest(array['Quiet QB','Quiet RB','Quiet WR'], array[30, 20, 10]) as t(n, p);
\o

-- QB 30 + RB 20 + WR 10 = 60, which is the default lineup's whole answer here:
-- one quarterback, two backs, two receivers and two flexes take all three men.
select expect('a league that names no starters fields the app''s default lineup',
  lineup_points(:'SL', (select id from managers where league_id = :'SL'), 1), 60.0);

-- The guard against over-fixing. A league that named one quarterback and
-- nothing else has said what it fields; quietly adding six more slots to it
-- would be a different bug with the same shape.
select expect('but a league that named one starter still fields exactly that',
  lineup_points(:'SS', (select id from managers where league_id = :'SS'), 1), 30.0);

select expect('so points for is a real number rather than a table of noughts',
  (select points_for from season_points_for(:'SL')
    where manager_id = (select id from managers where league_id = :'SL')), 60.0);

-- The same silence, read by the other function that reads it. A capacity of
-- the bench alone puts every roster over its limit and refuses every signing.
select expect('capacity counts the default lineup when none is named',
  roster_capacity('{"bench": 4}'::jsonb), 14);

select expect('and the default bench when none is named either',
  roster_capacity('{"starters": {"QB": 1}}'::jsonb), 9);

select expect('a league that names both is still exactly what it names',
  roster_capacity('{"starters": {"QB": 1, "RB": 1}, "bench": 1}'::jsonb), 3);

-- Ten slots: QB 1, RB 2, WR 2, TE 1, FLEX 2, D/ST 1, K 1.
select expect('the default lineup is the one the app draws',
  (select sum(value::int)::int from jsonb_each_text(league_starters('{}'::jsonb))), 10);

\echo ''
\echo '--- and the weeks that graded while it was silent ---'

-- A week graded with an empty lineup kept the nought it was graded with, and a
-- graded week is never recomputed — that rule is right, and it is what stops a
-- trade in November rewriting September. But 0–0 for both sides did not record
-- a result, it recorded the absence of one. Migration 0057 re-grades exactly
-- those, which is this condition.
\o /dev/null
insert into matchups (league_id, week, home_manager, away_manager,
                      home_points, away_points, final)
  select :'SL', 1,
         (select id from managers where league_id = :'SL'),
         null, 0, 0, true;

-- A week nobody scored in. Correctly nought, and re-grading it would only say
-- the same thing more slowly.
insert into player_scores (league_id, week, player_name, points) values
  (:'SL', 2, 'Quiet QB', 0);
insert into matchups (league_id, week, home_manager, away_manager,
                      home_points, away_points, final)
  select :'SL', 2,
         (select id from managers where league_id = :'SL'),
         null, 0, 0, true;
\o

select expect('a 0-0 week with real scoring behind it is one to re-grade',
  (select count(*)::int from matchups m
    where m.league_id = :'SL' and m.final
      and coalesce(m.home_points, 0) = 0 and coalesce(m.away_points, 0) = 0
      and exists (select 1 from player_scores s
                   where s.league_id = m.league_id and s.week = m.week and s.points <> 0)),
  1);

select expect('and a week nobody scored in is left exactly as it stands',
  (select count(*)::int from matchups m
    where m.league_id = :'SL' and m.week = 2 and m.final
      and exists (select 1 from player_scores s
                   where s.league_id = m.league_id and s.week = m.week and s.points <> 0)),
  0);

\o /dev/null
update matchups set final = false, winner = null, is_tie = false
 where league_id = :'SL' and week = 1;
select grade_week(:'SL', 1);
\o

select expect('re-grading it writes down what the lineup actually scored',
  (select home_points from matchups where league_id = :'SL' and week = 1), 60.0);

\echo ''
\echo '════════ the commissioner says when the week is over ════════'
--
-- grade_week refuses to settle anything until the fixture mirror reports every
-- NFL game complete. Right when the mirror is current; a league whose games
-- never arrived sat on week one forever with the scores in front of it.

\set AW '99999999-0000-0000-0000-0000000000e1'
\set AWU 'bbbb0000-0000-0000-0000-0000000000e1'
\set AWV 'bbbb0000-0000-0000-0000-0000000000e2'

\o /dev/null
insert into auth.users (id) values (:'AWU'), (:'AWV');
insert into leagues (id, name, season, settings) values
  (:'AW', 'Advancing', 2026, '{"starters": {"QB": 1}, "bench": 4, "rounds": 1}'::jsonb);

insert into managers (league_id, slot, name, franchise, auth_user_id, is_commissioner) values
  (:'AW', 'AAA', 'A', 'Alpha', :'AWU', true),
  (:'AW', 'BBB', 'B', 'Bravo', :'AWV', false);

insert into nfl_players (name, team, position) values
  ('Advance QB A', 'SEA', 'QB'), ('Advance QB B', 'DAL', 'QB')
on conflict (name) do update set team = excluded.team;

insert into roster_slots (league_id, manager_id, player_name, lineup_slot, position)
  select :'AW', m.id, case m.slot when 'AAA' then 'Advance QB A' else 'Advance QB B' end,
         'BENCH', 'QB'
    from managers m where m.league_id = :'AW';

insert into player_scores (league_id, week, player_name, points) values
  (:'AW', 1, 'Advance QB A', 30), (:'AW', 1, 'Advance QB B', 20);

insert into matchups (league_id, week, home_manager, away_manager, final)
  select :'AW', w,
         (select id from managers where league_id = :'AW' and slot = 'AAA'),
         (select id from managers where league_id = :'AW' and slot = 'BBB'),
         false
    from generate_series(1, 3) as w;

-- Nothing has been mirrored, so the week cannot close itself. This is the
-- state a stranded league is actually in.
select grade_week(:'AW', 1);
\o

select expect('a week with no fixtures mirrored will not settle itself',
  (select final from matchups where league_id = :'AW' and week = 1), false);

\echo ''
\echo '--- and only the commissioner may say so ---'

\o /dev/null
select signin(:'AWV');
\o

select expect('a manager cannot advance the week',
  refuses(format('select advance_week(%L)', :'AW')),
  'Only the commissioner can advance the week');

select expect('and the week is still open',
  (select final from matchups where league_id = :'AW' and week = 1), false);

\echo ''
\echo '--- what advancing does ---'

\o /dev/null
select signin(:'AWU');
-- Kept, because every field of the one answer is worth checking and calling
-- the function again would advance another week to read it.
create temp table advanced as select advance_week(:'AW') as r;
\o

select expect('the commissioner can', (select r ->> 'ok' from advanced), 'true');
select expect('it says which week it closed', (select r ->> 'locked' from advanced), '1');
select expect('and which the league is on now', (select r ->> 'week' from advanced), '2');

select expect('week one is settled',
  (select final from matchups where league_id = :'AW' and week = 1), true);

select expect('with the score the lineup actually had',
  (select home_points from matchups where league_id = :'AW' and week = 1), 30.0);

select expect('and a winner rather than a tie',
  (select slot from managers m
     join matchups x on x.winner = m.id
    where x.league_id = :'AW' and x.week = 1), 'AAA');

-- The photograph. Once the week is closed the arrangement is never recomputed,
-- so a trade in November cannot change who won it in September.
select expect('the lineup that won it is written down',
  (select home_starters -> 0 ->> 'name' from matchups
    where league_id = :'AW' and week = 1), 'Advance QB A');

select expect('and when it was closed',
  (select graded_at is not null from matchups where league_id = :'AW' and week = 1), true);

-- Which is what the recap reads to decide it is due: the moment the week was
-- locked, not a calendar Tuesday after it.
select expect('the week after it is untouched',
  (select final from matchups where league_id = :'AW' and week = 2), false);

-- And the waiver wire opens with it: every free agent on waivers for 24 hours,
-- in the order of the week just closed, lowest score first.
\o /dev/null
update leagues set settings = settings || '{"waiverDay": 2}'::jsonb where id = :'AW';
\o
select expect('advancing opens the claim window', waiver_day(:'AW'), true);
select expect('for 24 hours',
  waiver_window_close(:'AW') between now() + interval '23 hours 59 minutes' and now() + interval '24 hours', true);
select expect('the order is the week just closed, worst first',
  (select string_agg(slot, ',' order by waiver_priority) from managers where league_id = :'AW'),
  'BBB,AAA');
select expect('and it is set now, not on the next run',
  (select waiver_priority_week from leagues where id = :'AW'), 1);

\echo ''
\echo '--- and what it refuses ---'

-- Week two has nobody scored in it. Closing that would write a tie into every
-- fixture in the league and call it a result.
select expect('a week nobody has been scored in is not closed',
  (select advance_week(:'AW') ->> 'ok'), 'false');

select expect('and it says why',
  (select advance_week(:'AW') ->> 'error'), 'Nobody has been scored in week 2 yet.');

select expect('so the week stays open',
  (select final from matchups where league_id = :'AW' and week = 2), false);

\o /dev/null
insert into player_scores (league_id, week, player_name, points) values
  (:'AW', 2, 'Advance QB A', 10), (:'AW', 2, 'Advance QB B', 10),
  (:'AW', 3, 'Advance QB A', 12), (:'AW', 3, 'Advance QB B', 4);
select advance_week(:'AW');
\o

select expect('once there are scores it closes',
  (select final from matchups where league_id = :'AW' and week = 2), true);

select expect('a level week is recorded as a tie',
  (select is_tie from matchups where league_id = :'AW' and week = 2), true);

select expect('with nobody named the winner',
  (select winner is null from matchups where league_id = :'AW' and week = 2), true);

\o /dev/null
create temp table last_regular as select advance_week(:'AW') as r;
\o

-- Closing the last regular week draws the bracket there and then, rather than
-- leaving the league with nothing to play until the nightly job runs.
select expect('closing the last regular week starts the playoffs',
  (select r -> 'postseason' ->> 'state' from last_regular), 'started');
select expect('so the league is straight on to the final',
  (select r ->> 'week' from last_regular), '4');
select expect('which is a playoff game',
  (select playoff and playoff_round = 1 from matchups where league_id = :'AW' and week = 4), true);

\o /dev/null
insert into player_scores (league_id, week, player_name, points) values
  (:'AW', 4, 'Advance QB A', 15), (:'AW', 4, 'Advance QB B', 15);
create temp table the_final as select advance_week(:'AW') as r;
\o

select expect('closing the final crowns the champion',
  (select r -> 'postseason' ->> 'state' from the_final), 'champion');
-- A level playoff game is not a draw: the better seed goes through, and the
-- game says so rather than leaving the winner blank.
select expect('a level final goes to the better seed',
  (select m.slot from matchups x join managers m on m.id = x.winner
    where x.league_id = :'AW' and x.week = 4), 'AAA');
select expect('who is the champion',
  (select franchise from league_champions where league_id = :'AW'), 'Alpha');

select expect('and a season with nothing left says who won it',
  (select advance_week(:'AW') ->> 'error'), 'The season is over — Alpha are the champions.');

\echo ''
\echo '════════ the Pylon Report ════════'
--
-- The one thing in this app that is somebody's opinion rather than something
-- derived. So the rules are about who may write it and who may read it, and
-- about not losing a week's writing to a paste that did not work.

\set PR '77770000-0000-0000-0000-000000000001'
\set PRU '77770000-0000-0000-0000-0000000000a1'
\set PRV '77770000-0000-0000-0000-0000000000a2'
\set PRX '77770000-0000-0000-0000-000000000009'
\set PRW '77770000-0000-0000-0000-0000000000a9'

\o /dev/null
insert into auth.users (id) values (:'PRU'), (:'PRV'), (:'PRW');
insert into leagues (id, name, season, settings) values
  (:'PR', 'Reporting', 2026, '{"starters": {"QB": 1}, "bench": 4}'::jsonb),
  (:'PRX', 'Some Other League', 2026, '{"starters": {"QB": 1}, "bench": 4}'::jsonb);

insert into managers (league_id, slot, name, franchise, auth_user_id, is_commissioner) values
  (:'PR',  'AAA', 'A', 'Alpha',   :'PRU', true),
  (:'PR',  'BBB', 'B', 'Bravo',   :'PRV', false),
  (:'PRX', 'AAA', 'X', 'Xray',    :'PRW', true);
\o

\echo ''
\echo '--- only the commissioner writes it ---'

\o /dev/null
select signin(:'PRV');
\o

select expect('a manager cannot publish the report',
  refuses(format($q$select publish_pylon_report(1, '{"ranked":[{"rank":1,"team":"Georgia"}]}'::jsonb, '{"ranked":[]}'::jsonb)$q$)),
  'Only the commissioner can publish the report');

select expect('nor take one down',
  refuses('select unpublish_pylon_report(1)'),
  'Only the commissioner can take the report down');

\echo ''
\echo '--- and everybody in the league reads it ---'

\o /dev/null
select signin(:'PRU');
select publish_pylon_report(
  1,
  '{"ranked":[{"rank":1,"team":"Georgia","record":"2-0","note":"They were fine."}],"honorable":[{"rank":16,"team":"Louisville"}]}'::jsonb,
  '{"ranked":[{"rank":1,"team":"San Francisco 49ers","record":"1-0","note":"Shanahan."}],"honorable":[]}'::jsonb);
\o

select expect('the commissioner can publish',
  (select count(*)::int from pylon_reports where league_id = :'PR'), 1);

select expect('and what was written is what is stored',
  (select college -> 'ranked' -> 0 ->> 'note' from pylon_reports
    where league_id = :'PR' and week = 1), 'They were fine.');

select expect('both boards land',
  (select nfl -> 'ranked' -> 0 ->> 'team' from pylon_reports
    where league_id = :'PR' and week = 1), 'San Francisco 49ers');

select expect('and the honourable mentions with them',
  (select jsonb_array_length(college -> 'honorable') from pylon_reports
    where league_id = :'PR' and week = 1), 1);

\o /dev/null
select signin(:'PRV');
\o

select expect('a manager in the league reads it',
  (select count(*)::int from pylon_reports where league_id = :'PR'), 1);

\o /dev/null
select signin(:'PRW');
\o

-- Another league's commissioner. Publishing goes to their own league, not to
-- this one — whose row reading it is allowed to see is a policy, and policies
-- are only in force under the authenticated role, so that half is asserted in
-- forgery.sql where the role is actually taken on.
select expect('another league''s commissioner publishes to their own league',
  (select publish_pylon_report(1, '{"ranked":[{"rank":1,"team":"Nobody"}]}'::jsonb, '{"ranked":[]}'::jsonb) ->> 'ok'),
  'true');

\o /dev/null
select signin(:'PRU');
\o

select expect('their publish went to their own league, not this one',
  (select college -> 'ranked' -> 0 ->> 'team' from pylon_reports
    where league_id = :'PR' and week = 1), 'Georgia');

\echo ''
\echo '--- a week is republished rather than duplicated ---'

-- The commissioner will paste a week, notice a team missing its write-up, and
-- paste it again. A publish that had to be deleted first is one nobody
-- corrects.
\o /dev/null
select publish_pylon_report(
  1,
  '{"ranked":[{"rank":1,"team":"Georgia","record":"2-0","note":"Corrected."}],"honorable":[]}'::jsonb,
  '{"ranked":[],"honorable":[]}'::jsonb);
\o

select expect('pasting week one again replaces it',
  (select count(*)::int from pylon_reports where league_id = :'PR' and week = 1), 1);

select expect('with the corrected writing',
  (select college -> 'ranked' -> 0 ->> 'note' from pylon_reports
    where league_id = :'PR' and week = 1), 'Corrected.');

\echo ''
\echo '--- and an empty paste never replaces a good week ---'

select expect('a report with nothing ranked is refused',
  refuses($q$select publish_pylon_report(1, '{"ranked":[]}'::jsonb, '{"ranked":[]}'::jsonb)$q$),
  'That report has nothing ranked in it');

select expect('so last week''s writing is still there',
  (select college -> 'ranked' -> 0 ->> 'note' from pylon_reports
    where league_id = :'PR' and week = 1), 'Corrected.');

select expect('a report needs a week',
  refuses($q$select publish_pylon_report(null, '{"ranked":[{"rank":1,"team":"Georgia"}]}'::jsonb, '{"ranked":[]}'::jsonb)$q$),
  'The report needs a week');

\echo ''
\echo '--- taking one down ---'

select expect('the commissioner can take a week down',
  (select unpublish_pylon_report(1) ->> 'ok'), 'true');

select expect('and it is gone',
  (select count(*)::int from pylon_reports where league_id = :'PR' and week = 1), 0);

select expect('taking down a week that was never up says so rather than pretending',
  (select unpublish_pylon_report(9) ->> 'ok'), 'false');
