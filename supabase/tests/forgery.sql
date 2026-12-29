-- Can a manager force a trade through on their own?
--
-- Run as the `authenticated` role, because the guard keys on exactly that:
-- a SECURITY DEFINER function runs as its owner, so the check has to be able
-- to tell a browser session apart from execute_trade() calling in.
--
-- Run by scripts/test-db.sh. Each check prints PASS or FAIL.

\set ON_ERROR_STOP off
\pset pager off
\pset tuples_only on
\pset format unaligned

\set L 'ffff2222-0000-0000-0000-000000000001'
\set U1 'ffff2222-0000-0000-0000-0000000000a1'
\set U2 'ffff2222-0000-0000-0000-0000000000a2'
\set T  'ffff2222-0000-0000-0000-0000000000b1'

\o /dev/null
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'L', 'Forgery', 2026, 'AAA', '{"starters":{"QB":1},"bench":4}'::jsonb);

insert into auth.users (id) values (:'U1'), (:'U2');

insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'L', 'AAA', 'A', 'Alpha', true,  :'U1'),
  (:'L', 'BBB', 'B', 'Bravo', false, :'U2');

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'L', id, 'Their Star', 'BENCH' from managers where league_id = :'L' and slot = 'BBB';

-- Alpha proposes to take Bravo's star for nothing.
insert into trades (id, league_id, from_manager, to_manager, offer, status)
values (:'T', :'L',
  (select id from managers where league_id = :'L' and slot = 'AAA'),
  (select id from managers where league_id = :'L' and slot = 'BBB'),
  '{"give": [], "get": ["Their Star"]}'::jsonb, 'open');

-- No blanket grants here. scripts/test-db.sh gives anon and authenticated
-- exactly what a Supabase project gives them before any migration runs, and
-- the migrations take away from that, so what these checks run with is what
-- production runs with. Only the test's own helpers are added.
grant execute on function expect(text, anyelement, anyelement), refuses(text), signin(uuid)
  to authenticated, anon;

select set_config('test.uid', :'U1', false);
set role authenticated;
\o

\echo ''
\echo '--- trade forgery ---'

select expect('a manager may accept their own side',
  refuses(format('update trades set from_accepted = true where id = %L', :'T')) is null, true);

select expect('but cannot accept for the other manager',
  refuses(format('update trades set to_accepted = true where id = %L', :'T'))
    like '%cannot accept on the other%', true);

select expect('nor mark the trade executed to fake it through',
  refuses(format('update trades set status = ''executed'' where id = %L', :'T'))
    like '%executed by accepting%', true);

-- Since 0078 a browser session cannot call execute_trade at all; only
-- accept_trade, which checks both sides, reaches it.
select expect('so execute_trade still refuses',
  refuses(format('select execute_trade(%L)', :'T')) like '%permission denied for function execute_trade%', true);

-- ----------------------------------------------------------------- ready ---
-- A manager says they are ready, and says it only about themselves.

\o /dev/null
select set_config('test.uid', :'U1', false);
set role authenticated;
\o

\echo ''
\echo '--- ready ---'

select expect('a manager marks themselves ready',
  refuses(format('update managers set ready = true where id = %L',
    (select id from managers where league_id = :'L' and slot = 'AAA'))),
  null::text);

select expect('and it took',
  (select ready from managers where league_id = :'L' and slot = 'AAA'), true);

select expect('nor is ready a way to reach anything else on the row',
  has_column_privilege('authenticated', 'managers', 'is_commissioner', 'UPDATE'), false);

-- Bravo is nobody in particular, which is the case that matters.
\o /dev/null
reset role;
select set_config('test.uid', :'U2', false);
set role authenticated;

update managers set ready = true where league_id = :'L' and slot = 'AAA';
\o

select expect('a manager cannot mark somebody else in',
  (select ready from managers where league_id = :'L' and slot = 'AAA'), true);

\o /dev/null
update managers set ready = false where league_id = :'L' and slot = 'AAA';
\o

select expect('nor mark them out again',
  (select ready from managers where league_id = :'L' and slot = 'AAA'), true);

select expect('though they can still speak for themselves',
  (select refuses(format('update managers set ready = true where id = %L',
     (select id from managers where league_id = :'L' and slot = 'BBB')))),
  null::text);

select expect('and that took',
  (select ready from managers where league_id = :'L' and slot = 'BBB'), true);

-- The commissioner reaching another franchise's row is managers_admin doing
-- what it has always done, not this grant widening anything. Marking somebody
-- present is a reasonable thing for the person running the room to do.
\o /dev/null
reset role;
update managers set ready = false where league_id = :'L' and slot = 'BBB';
select set_config('test.uid', :'U1', false);
set role authenticated;
update managers set ready = true where league_id = :'L' and slot = 'BBB';
\o

select expect('the commissioner may mark a franchise in, as they always could',
  (select ready from managers where league_id = :'L' and slot = 'BBB'), true);

\o /dev/null
reset role;
\o

select expect('and the player never moved',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'L' and r.player_name = 'Their Star'), 'BBB');

-- The legitimate path must still work, or the guard is too strict.
\o /dev/null
select set_config('test.uid', :'U2', false);
set role authenticated;
update trades set to_accepted = true where id = :'T';
reset role;
\o

select expect('the real other manager can accept',
  (select to_accepted from trades where id = :'T'), true);

select expect('and then the trade executes',
  (select (execute_trade(:'T') ->> 'ok')::boolean), true);

select expect('moving the player',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'L' and r.player_name = 'Their Star'), 'AAA');

-- ---------------------------------------------------------------- crests ---
-- A manager sets their own team photo and nobody else's. Run as authenticated,
-- because that is the only role the policies on team_logos apply to.

\o /dev/null
\set OTHER 'ffff2222-0000-0000-0000-000000000002'

insert into leagues (id, name, season, commissioner_slot)
values (:'OTHER', 'Elsewhere', 2026, 'ZZZ');
insert into managers (league_id, slot, name, franchise)
values (:'OTHER', 'ZZZ', 'Z', 'Zenith');

insert into team_logos (manager_id, league_id, image)
select id, :'OTHER', 'data:image/webp;base64,ZZZZ' from managers where league_id = :'OTHER';

select set_config('test.uid', :'U1', false);
set role authenticated;
\o

\echo ''
\echo '--- team photos ---'

select expect('a manager sets their own crest',
  refuses(format(
    'insert into team_logos (manager_id, league_id, image) values (%L, %L, %L)',
    (select id from managers where league_id = :'L' and slot = 'AAA'), :'L',
    'data:image/webp;base64,AAAA')),
  null::text);

select expect('but cannot put one on somebody else''s franchise',
  refuses(format(
    'insert into team_logos (manager_id, league_id, image) values (%L, %L, %L)',
    (select id from managers where league_id = :'L' and slot = 'BBB'), :'L',
    'data:image/webp;base64,BBBB')) like '%row-level security%', true);

-- Bravo's crest, put there by nobody in particular, so the checks below are
-- about whether Alpha can touch it rather than whether it exists.
\o /dev/null
reset role;
insert into team_logos (manager_id, league_id, image)
select id, :'L', 'data:image/webp;base64,BBBB'
  from managers where league_id = :'L' and slot = 'BBB'
 on conflict (manager_id) do update set image = excluded.image;
set role authenticated;

update team_logos set image = 'data:image/webp;base64,STOLEN'
 where manager_id = (select id from managers where league_id = :'L' and slot = 'BBB');
\o

select expect('nor overwrite the one somebody else chose',
  (select image from team_logos
    where manager_id = (select id from managers where league_id = :'L' and slot = 'BBB')),
  'data:image/webp;base64,BBBB');

\o /dev/null
delete from team_logos
 where manager_id = (select id from managers where league_id = :'L' and slot = 'BBB');
\o

select expect('nor take it away',
  (select count(*)::int from team_logos
    where manager_id = (select id from managers where league_id = :'L' and slot = 'BBB')), 1);

select expect('every crest in the league is visible, which is the point of one',
  (select count(*)::int from team_logos), 2);

select expect('but not one from another league',
  (select count(*)::int from team_logos where league_id = :'OTHER'), 0);

select expect('a picture too big for a crest is refused',
  refuses(format(
    'update team_logos set image = %L where manager_id = %L',
    'data:image/webp;base64,' || repeat('A', 300000),
    (select id from managers where league_id = :'L' and slot = 'AAA')))
    like '%team_logos_image_size%', true);

select expect('and so is something that is not an image at all',
  refuses(format(
    'update team_logos set image = %L where manager_id = %L',
    'javascript:alert(1)',
    (select id from managers where league_id = :'L' and slot = 'AAA')))
    like '%team_logos_image_kind%', true);

\o /dev/null
reset role;
\o

\o /dev/null
reset role;

-- A second league's picks, so "you see your own" can be told apart from
-- "you see everything".
-- Its own id. This read 'ffff2222-…-02' — the same league the crest checks
-- above create — so both inserts below failed on a duplicate key, and the
-- "another league's picks" check underneath was counting a league that had
-- never been given any. It passed by having nothing to hide.
\set PL 'ffff2222-0000-0000-0000-000000000009'
insert into leagues (id, name, season, inaugural_season, commissioner_slot, settings)
values (:'PL', 'Elsewhere', 2026, 2026, 'AAA', '{"rounds": 1, "rookieRounds": 1}'::jsonb);
insert into managers (league_id, slot, name, franchise) values (:'PL', 'ZZZ', 'Z', 'Zulu');
select award_draft_picks(:'PL', 2026);

select award_draft_picks(:'L', 2026);
select award_draft_picks(:'L', 2027);

-- The blanket grant above is the harness being generous so that RLS, not a
-- missing privilege, is what these checks actually exercise. Production grants
-- only select on this table; both are tested below.
select set_config('test.uid', :'U1', false);
set role authenticated;
\o

\echo ''
\echo '--- draft picks are not self-serve ---'

select expect('a manager cannot award themselves picks',
  refuses(format('select award_draft_picks(%L, 2030)', :'L'))
    like '%permission denied for function award_draft_picks%', true);

select expect('nor set the order of the board',
  refuses(format('select set_draft_pick_order(%L, 2027)', :'L'))
    like '%permission denied for function set_draft_pick_order%', true);

select expect('nor invent a pick',
  refuses(format(
    'insert into draft_pick_assets (league_id, season, round, origin_manager, manager_id) values (%L, 2027, 9, %L, %L)',
    :'L',
    (select id from managers where league_id = :'L' and slot = 'AAA'),
    (select id from managers where league_id = :'L' and slot = 'AAA')))
    similar to '%(row-level security|permission denied)%', true);

-- Update is never granted at all, so this is refused before RLS is consulted.
select expect('nor take somebody else''s pick by hand',
  refuses(format(
    'update draft_pick_assets set manager_id = %L where league_id = %L',
    (select id from managers where league_id = :'L' and slot = 'AAA'), :'L'))
    like '%permission denied for table draft_pick_assets%', true);

select expect('and every pick is still held by the franchise it came from',
  (select bool_and(a.manager_id = a.origin_manager)
     from draft_pick_assets a where a.league_id = :'L'), true);

-- Since 0078 delete is not granted either: no policy allows it.
\o /dev/null
select refuses(format('delete from draft_pick_assets where league_id = %L', :'L'));
\o

-- Two franchises, 24 rounds in the inaugural draft and 5 in the rookie draft.
select expect('nor delete one to clear a rival''s board',
  (select count(*)::int from draft_pick_assets where league_id = :'L'), 58);

select expect('every pick in the league is visible, which is what a market needs',
  (select count(*)::int from draft_pick_assets where league_id = :'L'), 58);

select expect('but not another league''s',
  (select count(*)::int from draft_pick_assets where league_id = :'PL'), 0);

select expect('and picks are read-only to the browser in production',
  has_table_privilege('authenticated', 'draft_pick_assets', 'SELECT')
    and not has_table_privilege('authenticated', 'draft_pick_assets', 'UPDATE'), true);

\o /dev/null
reset role;
\o

\o /dev/null
reset role;

\set W  'ffff2222-0000-0000-0000-000000000003'
\set W1 'ffff2222-0000-0000-0000-0000000000c1'
\set W2 'ffff2222-0000-0000-0000-0000000000c2'

insert into leagues (id, name, season, commissioner_slot, settings)
values (:'W', 'Withdrawals', 2026, 'AAA', '{"starters":{"QB":1},"bench":4}'::jsonb);
insert into auth.users (id) values (:'W1'), (:'W2');
insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'W', 'AAA', 'A', 'Alpha', true,  :'W1'),
  (:'W', 'BBB', 'B', 'Bravo', false, :'W2');

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'W', id, 'Alpha Star', 'BENCH' from managers where league_id = :'W' and slot = 'AAA';

-- Alpha offers, which means Alpha has accepted their own terms and Bravo has
-- not seen them yet.
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
select 'eeee0000-0000-0000-0000-000000000001', :'W',
       (select id from managers where league_id = :'W' and slot = 'AAA'),
       (select id from managers where league_id = :'W' and slot = 'BBB'),
       '{"give": ["Alpha Star"], "get": []}'::jsonb, 'open', true, false;

-- Bravo, the manager who received it.
select set_config('test.uid', :'W2', false);
set role authenticated;
\o

\echo ''
\echo '--- withdrawing an offer ---'

select expect('the manager who received an offer cannot mark it withdrawn',
  refuses('update trades set status = ''rescinded'' where id = ''eeee0000-0000-0000-0000-000000000001'''),
  'Only the manager waiting on a reply may withdraw the offer');

select expect('so the offer still stands',
  (select status from trades where id = 'eeee0000-0000-0000-0000-000000000001'), 'open');

\o /dev/null
reset role;
select set_config('test.uid', :'W1', false);
set role authenticated;
\o

select expect('the manager who sent it may take it back',
  refuses('update trades set status = ''rescinded'', from_accepted = false where id = ''eeee0000-0000-0000-0000-000000000001'''),
  null);

select expect('and it is withdrawn, not declined',
  (select status from trades where id = 'eeee0000-0000-0000-0000-000000000001'), 'rescinded');

select expect('a withdrawn offer cannot be executed',
  refuses('select execute_trade(''eeee0000-0000-0000-0000-000000000001'')'),
  'permission denied for function execute_trade');

select expect('and the player never moved',
  (select m.slot from roster_slots r join managers m on m.id = r.manager_id
    where r.league_id = :'W' and r.player_name = 'Alpha Star'), 'AAA');

-- Once the other side has accepted there is nothing left to withdraw: the
-- deal either ran or is blocked on something real.
\o /dev/null
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
select 'eeee0000-0000-0000-0000-000000000002', :'W',
       (select id from managers where league_id = :'W' and slot = 'AAA'),
       (select id from managers where league_id = :'W' and slot = 'BBB'),
       '{"give": ["Alpha Star"], "get": []}'::jsonb, 'agreed', true, true;
\o

select expect('an offer both sides have accepted cannot be withdrawn',
  refuses('update trades set status = ''rescinded'' where id = ''eeee0000-0000-0000-0000-000000000002'''),
  'Only the manager waiting on a reply may withdraw the offer');

-- A counter is the other manager's terms, so it is theirs to take back.
\o /dev/null
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
select 'eeee0000-0000-0000-0000-000000000003', :'W',
       (select id from managers where league_id = :'W' and slot = 'AAA'),
       (select id from managers where league_id = :'W' and slot = 'BBB'),
       '{"give": ["Alpha Star"], "get": []}'::jsonb, 'countered', false, true;
\o

select expect('the manager who sent an offer cannot withdraw the reply to it',
  refuses('update trades set status = ''rescinded'' where id = ''eeee0000-0000-0000-0000-000000000003'''),
  'Only the manager waiting on a reply may withdraw the offer');

\o /dev/null
reset role;
select set_config('test.uid', :'W2', false);
set role authenticated;
\o

select expect('but the manager who countered may take their counter back',
  refuses('update trades set status = ''rescinded'', to_accepted = false where id = ''eeee0000-0000-0000-0000-000000000003'''),
  null);

select expect('nor can withdrawing be used to fake a completed deal',
  refuses('update trades set status = ''executed'' where id = ''eeee0000-0000-0000-0000-000000000001'''),
  'A trade is executed by accepting it, not by setting its status');

\o /dev/null
reset role;
\o

-- ----------------------------------------------------------- waiver wire ---
-- The wire is the only thing standing between a dropped player and whoever
-- has the page open. A manager may read it and nothing else — writing to it
-- would let somebody release a player early, or park a free agent on it and
-- keep the league off him until they were ready to claim.
--
-- Every privilege is granted to authenticated by now, on purpose: what refuses
-- these is the absence of a write policy, not a missing grant.

\o /dev/null
reset role;

insert into waiver_wire (league_id, player_name, dropped_by, clears_at)
values (:'L', 'Wire Star',
        (select id from managers where league_id = :'L' and slot = 'BBB'),
        now() + interval '1 day');

insert into waiver_wire (league_id, player_name, clears_at)
values (:'OTHER', 'Their Wire Star', now() + interval '1 day');

select set_config('test.uid', :'U1', false);
set role authenticated;
\o

\echo ''
\echo '--- the waiver wire is read-only ---'

select expect('a manager sees who is on his own league''s wire',
  (select count(*)::int from waiver_wire where player_name = 'Wire Star'), 1);

select expect('but not another league''s',
  (select count(*)::int from waiver_wire where player_name = 'Their Wire Star'), 0);

-- Each of these runs and is thrown away; what matters is the state afterwards.
\o /dev/null
select refuses('delete from waiver_wire where player_name = ''Wire Star''');
select refuses(format(
  'update waiver_wire set clears_at = now() - interval ''2 days'' where league_id = %L', :'L'));
\o

select expect('nobody releases a player early by deleting him off the wire',
  (select count(*)::int from waiver_wire where league_id = :'L' and player_name = 'Wire Star'), 1);

select expect('nor by bringing his clearing time forward',
  (select clears_at > now() from waiver_wire where player_name = 'Wire Star'), true);

select expect('nor parks a free agent on it to keep him from the league',
  refuses(format(
    'insert into waiver_wire (league_id, player_name, clears_at) values (%L, %L, now() + interval ''9 days'')',
    :'L', 'Nobody Touched Him')) similar to '%(row-level security|permission denied)%', true);

select expect('so the player they tried to park is still free',
  (select count(*)::int from waiver_wire where league_id = :'L' and player_name = 'Nobody Touched Him'), 0);

\o /dev/null
reset role;
\o

-- --------------------------------------------------------------- notices ---
-- A notice is the league telling you something. A manager who could write one
-- could tell somebody anything, in the league's own voice, and a manager who
-- could read somebody else's would know their trade offers before they did.

\o /dev/null
reset role;

insert into notices (league_id, manager_id, kind, body, href)
select :'L', id, 'trade', 'Bravo has offered you a trade.', '/trade-builder'
  from managers where league_id = :'L' and slot = 'BBB';

insert into notices (league_id, manager_id, kind, body)
select :'L', id, 'draft', 'You are on the clock.'
  from managers where league_id = :'L' and slot = 'AAA';

select set_config('test.uid', :'U1', false);
set role authenticated;
\o

\echo ''
\echo '--- notices are yours alone ---'

select expect('a manager reads their own',
  (select count(*)::int from notices where body = 'You are on the clock.'), 1);

select expect('and nobody else''s, however curious',
  (select count(*)::int from notices where body like '%offered you a trade%'), 0);

\o /dev/null
select refuses('update notices set read_at = now()');
\o

select expect('marking your own read is allowed',
  (select count(*)::int from notices where read_at is null), 0);

-- The column grant that stops a body being rewritten cannot be exercised here:
-- the harness hands authenticated a table-wide UPDATE above, which covers every
-- column and masks it. It is checked directly against the grants in rules.sql,
-- where nothing has been widened.

select expect('a notice cannot be invented for somebody else',
  refuses(format(
    'insert into notices (league_id, manager_id, kind, body) select %L, id, ''draft'', ''Skip your pick'' from managers where league_id = %L and slot = ''BBB''',
    :'L', :'L')) similar to '%(row-level security|permission denied)%', true);

-- Named rather than counted: the trade sections above trip the same trigger,
-- so this manager's inbox is not a number this check can know.
\o /dev/null
select refuses('delete from notices');
\o

select expect('and nobody deletes the record of what they were told',
  (select count(*)::int from notices where body = 'You are on the clock.'), 1);

\o /dev/null
reset role;
\o

-- ------------------------------------------------------------- watchlist ---
-- Who a manager is watching is the one thing on this site that is nobody
-- else's business at all: knowing it before a waiver run is knowing what
-- somebody is about to claim.

\o /dev/null
reset role;

insert into watchlist (manager_id, player_name, league_id)
select id, 'My Secret Target', :'L' from managers where league_id = :'L' and slot = 'AAA';

insert into watchlist (manager_id, player_name, league_id)
select id, 'Their Secret Target', :'L' from managers where league_id = :'L' and slot = 'BBB';

select set_config('test.uid', :'U1', false);
set role authenticated;
\o

\echo ''
\echo '--- a watchlist is private ---'

select expect('a manager reads their own watchlist',
  (select count(*)::int from watchlist where player_name = 'My Secret Target'), 1);

select expect('and cannot see who else is watching whom',
  (select count(*)::int from watchlist where player_name = 'Their Secret Target'), 0);

select expect('a manager may watch somebody new',
  refuses(format(
    'insert into watchlist (manager_id, player_name, league_id) select id, ''Another Target'', %L from managers where league_id = %L and slot = ''AAA''',
    :'L', :'L')), null);

select expect('but not on somebody else''s behalf',
  refuses(format(
    'insert into watchlist (manager_id, player_name, league_id) select id, ''Planted'', %L from managers where league_id = %L and slot = ''BBB''',
    :'L', :'L')) like '%row-level security%', true);

\o /dev/null
select refuses('delete from watchlist');
\o

select expect('stopping watching somebody removes only your own',
  (select count(*)::int from watchlist where player_name = 'My Secret Target'), 0);

\o /dev/null
reset role;
\o

select expect('and theirs is untouched',
  (select count(*)::int from watchlist where player_name = 'Their Secret Target'), 1);

\o /dev/null
set role authenticated;
\o

\echo ''
\echo '--- the league chat is the league''s ---'

\o /dev/null
reset role;

-- A second league, so "everyone sees everything" can be shown to stop at the
-- league boundary rather than being taken on trust.
\set XL 'ffff3333-0000-0000-0000-000000000001'
\set XU 'ffff3333-0000-0000-0000-0000000000a1'

insert into auth.users (id) values (:'XU');
insert into leagues (id, name, season, commissioner_slot, settings, draft_state)
values (:'XL', 'Elsewhere', 2036, 'ZZZ', '{}'::jsonb, 'pending');
insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id)
values (:'XL', 'ZZZ', 'Outsider', 'Outsiders', true, :'XU');

-- Alpha (commissioner) and Bravo both say something, and so does the outsider.
insert into messages (league_id, manager_id, body)
select :'L', id, 'Alpha said this' from managers where league_id = :'L' and slot = 'AAA';
insert into messages (league_id, manager_id, body)
select :'L', id, 'Bravo said this' from managers where league_id = :'L' and slot = 'BBB';
insert into messages (league_id, manager_id, body)
select :'XL', id, 'Another league entirely' from managers where league_id = :'XL';

select set_config('test.uid', :'U2', false);
set role authenticated;
\o

-- Bravo is not the commissioner here; Alpha is.
select expect('a manager reads their own league''s conversation',
  (select count(*)::int from messages), 2);

select expect('and cannot see another league''s at all',
  (select count(*)::int from messages where body = 'Another league entirely'), 0);

select expect('a manager may say something as themselves',
  refuses(format(
    'insert into messages (league_id, manager_id, body) select %L, id, ''Bravo again'' from managers where league_id = %L and slot = ''BBB''',
    :'L', :'L')), null);

select expect('but not in somebody else''s name',
  refuses(format(
    'insert into messages (league_id, manager_id, body) select %L, id, ''Alpha never said this'' from managers where league_id = %L and slot = ''AAA''',
    :'L', :'L')) like '%row-level security%', true);

select expect('nor into a league they are not in',
  refuses(format(
    'insert into messages (league_id, manager_id, body) select %L, id, ''Barging in'' from managers where league_id = %L and slot = ''BBB''',
    :'XL', :'L')) like '%row-level security%', true);

-- Deleting: your own, and nobody else's — unless you are the commissioner.
\o /dev/null
select refuses('delete from messages where body = ''Alpha said this''');
\o

select expect('a manager cannot delete somebody else''s message',
  (select count(*)::int from messages where body = 'Alpha said this'), 1);

\o /dev/null
select refuses('delete from messages where body = ''Bravo said this''');
\o

select expect('but can take back their own',
  (select count(*)::int from messages where body = 'Bravo said this'), 0);

-- The commissioner moderates. Alpha is the commissioner of this league.
\o /dev/null
reset role;
select set_config('test.uid', :'U1', false);
set role authenticated;
select refuses('delete from messages where body = ''Bravo again''');
\o

select expect('the commissioner can remove anybody''s',
  (select count(*)::int from messages where body = 'Bravo again'), 0);

-- Nobody edits history. An edited message is one somebody can be misquoted
-- from, and the honest version of changing your mind is deleting it.
-- The harness grants select/insert/delete on every table so that RLS is what
-- these checks exercise; update is granted only where a test needs it, so this
-- one asserts the outcome rather than the wording of the refusal.
select expect('and nobody rewrites what was said',
  (select count(*)::int from messages where body = 'Something else entirely'), 0);

\o /dev/null
reset role;
\o

select expect('the other league still has its own conversation',
  (select count(*)::int from messages where league_id = :'XL'), 1);

\o /dev/null
set role authenticated;
\o

-- ------------------------------------------------------------- countering ---
-- A counter is an offer, so the manager making it has made it.
--
-- Rewriting the terms has always voided both acceptances, which is right for
-- the side that did not rewrite them and wrong for the side that did: it left
-- a counter waiting on its own author. These run as `authenticated` because
-- the rule keys on there being a manager behind the write at all.

\o /dev/null
reset role;

\set CT 'ffff2222-0000-0000-0000-0000000000c1'

insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'L', id, 'My Star', 'BENCH' from managers where league_id = :'L' and slot = 'AAA';

-- Alpha offers and stands behind it; Bravo has not answered. This is the state
-- a counter actually arrives in.
insert into trades (id, league_id, from_manager, to_manager, offer, status,
                    from_accepted, to_accepted)
values (:'CT', :'L',
  (select id from managers where league_id = :'L' and slot = 'AAA'),
  (select id from managers where league_id = :'L' and slot = 'BBB'),
  '{"give": ["My Star"], "get": ["Their Star"]}'::jsonb, 'open', true, false);

-- Bravo counters: different terms, and his own acceptance in the same breath,
-- which is exactly what the route sends.
select set_config('test.uid', :'U2', false);
set role authenticated;

update trades
   set offer = '{"give": ["My Star"], "get": []}'::jsonb, to_accepted = true
 where id = :'CT';
\o

\echo ''
\echo '--- countering ---'

select expect('a counter stands as its author''s offer',
  (select to_accepted from trades where id = :'CT'), true);

select expect('and the manager it goes back to is no longer committed',
  (select from_accepted from trades where id = :'CT'), false);

select expect('the trade says it has been countered',
  (select status from trades where id = :'CT'), 'countered');

-- The half that must not change, whatever else does: the other manager is
-- never carried onto terms they have not seen. Here Alpha re-accepts and then
-- Bravo moves the goalposts again.
\o /dev/null
reset role;
select set_config('test.uid', :'U1', false);
set role authenticated;
update trades set from_accepted = true where id = :'CT';

reset role;
select set_config('test.uid', :'U2', false);
set role authenticated;
update trades set offer = '{"give": [], "get": ["Their Star"]}'::jsonb where id = :'CT';
\o

select expect('rewriting the terms drops the other manager every time',
  (select from_accepted from trades where id = :'CT'), false);

-- And the author's own flag is left exactly as their statement left it. They
-- wrote these terms; nobody needs protecting from a manager agreeing with
-- himself, and the guard in 0023 already refuses either of them touching the
-- other's.
select expect('while the author stays behind what they wrote',
  (select to_accepted from trades where id = :'CT'), true);

\o /dev/null
reset role;
\o

\echo ''
\echo '--- the Pylon Report is one league''s column ---'

-- Who may write it is a check inside the function, asserted in rules.sql.
-- Who may read it is a policy, and a policy is only in force under the
-- authenticated role — which is what this file takes on.

\o /dev/null
reset role;

insert into pylon_reports (league_id, week, college, nfl)
values
  (:'L',  9, '{"ranked":[{"rank":1,"team":"Our own column"}],"honorable":[]}'::jsonb,
             '{"ranked":[],"honorable":[]}'::jsonb),
  (:'XL', 9, '{"ranked":[{"rank":1,"team":"Another league entirely"}],"honorable":[]}'::jsonb,
             '{"ranked":[],"honorable":[]}'::jsonb);

select set_config('test.uid', :'U2', false);
set role authenticated;
\o

select expect('a manager reads their own league''s report',
  (select count(*)::int from pylon_reports), 1);

select expect('and it is theirs',
  (select college -> 'ranked' -> 0 ->> 'team' from pylon_reports), 'Our own column');

select expect('another league''s is not visible at all',
  (select count(*)::int from pylon_reports
    where college -> 'ranked' -> 0 ->> 'team' = 'Another league entirely'), 0);

-- Written only through the function, so a manager cannot put a column up
-- under their own name by writing the table.
select expect('nobody writes the table directly',
  refuses(format(
    'insert into pylon_reports (league_id, week) values (%L, 10)', :'L')) is not null, true);

select expect('nor edits one that is up',
  refuses('update pylon_reports set college = ''{}''::jsonb') is not null or
    (select college -> 'ranked' -> 0 ->> 'team' from pylon_reports) = 'Our own column', true);

\o /dev/null
reset role;
\o

-- ------------------------------------------------------- the history ---
-- A league reads its own past and nobody else's, and nobody rewrites it.

\o /dev/null
reset role;
insert into matchup_history (league_id, season, week, home_franchise, away_franchise,
                             home_points, away_points, final)
values (:'L',  2025, 1, 'Alpha',     'Bravo',     101.5, 99, true),
       (:'XL', 2025, 1, 'Elsewhere', 'Somewhere', 80,    70, true);
insert into player_score_history (league_id, season, week, player_name, points)
values (:'L', 2025, 1, 'Their Star', 17.2),
       (:'XL', 2025, 1, 'Not Ours', 30);

select set_config('test.uid', :'U2', false);
set role authenticated;
\o

\echo ''
\echo '--- the season history ---'

select expect('a manager reads their own league''s past',
  (select count(*)::int from matchup_history), 1);

select expect('and its scores',
  (select count(*)::int from player_score_history), 1);

select expect('another league''s past is not visible at all',
  (select count(*)::int from matchup_history where home_franchise = 'Elsewhere')
  + (select count(*)::int from player_score_history where player_name = 'Not Ours'), 0);

select expect('nobody writes history from a browser',
  refuses(format(
    'insert into matchup_history (league_id, season, week) values (%L, 2025, 2)', :'L')) is not null, true);

select expect('nor rewrites a result',
  refuses('update matchup_history set home_points = 200') is not null
    or (select home_points from matchup_history) = 101.5, true);

\o /dev/null
select refuses('delete from matchup_history');
\o

select expect('nor erases one',
  (select count(*)::int from matchup_history), 1);

select expect('nor copies a season on its own schedule',
  refuses(format('select archive_season(%L, 2026)', :'L')) is not null, true);

\o /dev/null
reset role;
\o

-- ---------------------------------------------------------- claim codes ---
-- A browser can neither read a claim code, plant one, nor ask how often an
-- address has failed. Only the service key reaches any of it.

\o /dev/null
reset role;
insert into franchise_claims (manager_id, league_id, code_hash, expires_at)
select id, :'L', 'not-a-real-hash', now() + interval '7 days'
  from managers where league_id = :'L' and slot = 'BBB';

select set_config('test.uid', :'U2', false);
set role authenticated;
\o

\echo ''
\echo '--- claim codes ---'

select expect('a browser cannot read a claim code, not even for its own franchise',
  refuses('select count(*) from franchise_claims') like '%permission denied%', true);

select expect('nor plant one of its own',
  refuses(format(
    'insert into franchise_claims (manager_id, league_id, code_hash, expires_at) '
    'values ((select id from managers where league_id = %L and slot = %L), %L, %L, now() + interval ''1 day'')',
    :'L', 'AAA', :'L', 'chosen')) is not null, true);

select expect('nor ask how often an address has failed',
  refuses('select recent_ip_failures(''203.0.113.7'')') is not null, true);

\o /dev/null
reset role;
\o

-- ------------------------------------------------------------ the public key ---
-- The anon key is in every page. Until 0078 it could call almost every
-- SECURITY DEFINER function: Supabase grants EXECUTE to anon and
-- authenticated by name, so the `revoke ... from public` each migration made
-- took nothing away. scripts/test-db.sh now gives the roles what Supabase
-- gives them, so these checks see what production sees.

\set K  'ffff7878-0000-0000-0000-000000000001'
\set K1 'ffff7878-0000-0000-0000-0000000000a1'
\set K2 'ffff7878-0000-0000-0000-0000000000a2'
\set KX 'ffff7878-0000-0000-0000-000000000002'

\o /dev/null
reset role;
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'K', 'Keys', 2026, 'AAA', '{"starters":{"QB":1},"bench":4}'::jsonb),
       (:'KX', 'Elsewhere', 2026, 'AAA', '{"starters":{"QB":1},"bench":4}'::jsonb);
insert into auth.users (id) values (:'K1'), (:'K2');
insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id, pin_hash) values
  (:'K', 'AAA', 'A', 'Alpha', true,  :'K1', '$2a$10$notarealhashnotarealhashnotarealhashnotarealhashnot'),
  (:'K', 'BBB', 'B', 'Bravo', false, :'K2', '$2a$10$notarealhashnotarealhashnotarealhashnotarealhashnot'),
  (:'K', 'CCC', 'C', 'Charlie', false, null, null);
\o

\echo ''
\echo '--- the public key ---'

select expect('a manager''s session may call exactly the functions the app calls with it',
  array(
    select distinct p.proname::text from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')
    order by 1),
  array(select unnest(private.browser_rpcs()) order by 1));

select expect('and every function on that list exists',
  (select count(*)::int from unnest(private.browser_rpcs()) n
    where not exists (select 1 from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = n)), 0);

select expect('a signed-out caller may call only the three the row policies need',
  array(
    select distinct p.proname::text from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef
      and has_function_privilege('anon', p.oid, 'EXECUTE')
    order by 1),
  array['current_league', 'current_manager', 'is_commissioner']);

select expect('none of the league''s machinery is open to either key',
  (select count(*)::int from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('place_player', 'apply_trade', 'execute_trade', 'purge_league_season',
        'grade_week', 'start_playoffs', 'advance_playoffs', 'award_draft_picks',
        'set_draft_pick_order', 'notify_manager', 'enqueue_push', 'claim_notice_mail',
        'claim_push', 'push_keys', 'is_cron_secret', 'process_waivers', 'sync_player_health',
        'sync_nfl_players', 'settle_scheduled_trades', 'snapshot_rosters', 'archive_season')
      and (has_function_privilege('anon', p.oid, 'EXECUTE')
        or has_function_privilege('authenticated', p.oid, 'EXECUTE'))), 0);

\o /dev/null
create function test_made_after_the_lockdown() returns int language sql security definer as $$ select 1 $$;
\o

select expect('a function added later starts closed to the anon key',
  has_function_privilege('anon', 'test_made_after_the_lockdown()', 'EXECUTE'), false);

select expect('and to a manager''s session',
  has_function_privilege('authenticated', 'test_made_after_the_lockdown()', 'EXECUTE'), false);

select expect('but not to the service key',
  has_function_privilege('service_role', 'test_made_after_the_lockdown()', 'EXECUTE'), true);

\o /dev/null
drop function test_made_after_the_lockdown();
select set_config('test.uid', '', false);
set role anon;
\o

select expect('signed out, nobody wipes a season',
  refuses(format('select purge_league_season(%L)', :'K')) like '%permission denied for function%', true);

select expect('nor forces a trade',
  refuses('select apply_trade(gen_random_uuid(), gen_random_uuid())') like '%permission denied for function%', true);

select expect('nor runs the waivers',
  refuses(format('select process_waivers(%L)', :'K')) like '%permission denied for function%', true);

select expect('nor grades a week',
  refuses(format('select grade_week(%L, 1)', :'K')) like '%permission denied for function%', true);

select expect('a signed-out read of a table comes back empty, not broken',
  (select count(*)::int from managers) + (select count(*)::int from leagues), 0);

select expect('and writes nothing at all',
  refuses(format('insert into messages (league_id, manager_id, body) values (%L, gen_random_uuid(), %L)', :'K', 'hi'))
    like '%permission denied%', true);

\o /dev/null
reset role;
select set_config('test.uid', :'K2', false);
set role authenticated;
\o

select expect('a manager cannot run the waivers either',
  refuses(format('select process_waivers(%L)', :'K')) like '%permission denied for function%', true);

select expect('nor wipe the injury report',
  refuses('select sync_player_health(array[]::text[], array[]::text[], array[]::text[])')
    like '%permission denied for function%', true);

select expect('but still calls what the app calls for them',
  refuses(format('select read_notices(%L)', :'K')), null::text);

select expect('and is still recognised by the row policies',
  (select count(*)::int from managers where league_id = :'K'), 3);

select expect('a commissioner''s function still refuses a manager on its own terms',
  refuses(format('select set_dues_paid(id, true) from managers where league_id = %L and slot = %L', :'K', 'CCC'))
    like '%permission denied for function%', false);

-- ------------------------------------------------------------- PIN hashes ---

select expect('no manager reads a PIN hash, not even their own',
  refuses('select pin_hash from managers') like '%permission denied%', true);

select expect('they read whether a franchise is claimed instead',
  (select array_agg(claimed order by slot) from managers where league_id = :'K'),
  array[true, true, false]);

select expect('every other column of managers stays readable, new ones included',
  (select count(*)::int from pg_attribute
    where attrelid = 'public.managers'::regclass and attnum > 0 and not attisdropped
      and attname <> 'pin_hash'
      and not has_column_privilege('authenticated', 'public.managers', attname, 'SELECT')), 0);

select expect('and the signed-out key cannot read a PIN hash either',
  has_column_privilege('anon', 'public.managers', 'pin_hash', 'SELECT'), false);

-- ---------------------------------------------------------- waiver claims ---

select expect('a manager places a claim',
  refuses(format(
    'insert into waiver_claims (league_id, manager_id, add_player) select %L, id, %L from managers where league_id = %L and slot = %L',
    :'K', 'Claimed Man', :'K', 'BBB')), null::text);

select expect('and it waits, whatever the insert said',
  (select status from waiver_claims where add_player = 'Claimed Man'), 'pending');

select expect('a claim cannot be placed already won',
  refuses(format(
    'insert into waiver_claims (league_id, manager_id, add_player, status) select %L, id, %L, %L from managers where league_id = %L and slot = %L',
    :'K', 'Won Man', 'won', :'K', 'BBB')) like '%permission denied%', true);

select expect('nor in another league',
  refuses(format(
    'insert into waiver_claims (league_id, manager_id, add_player) select %L, id, %L from managers where league_id = %L and slot = %L',
    :'KX', 'Far Man', :'K', 'BBB')) like '%your own league%', true);

select expect('nor marked won by hand',
  refuses('update waiver_claims set status = ''won'' where add_player = ''Claimed Man''')
    like '%only be withdrawn%', true);

select expect('nor settled early by moving its clock',
  refuses('update waiver_claims set settles_at = now() - interval ''1 day'' where add_player = ''Claimed Man''')
    like '%permission denied%', true);

select expect('nor erased',
  refuses('delete from waiver_claims where add_player = ''Claimed Man''') like '%permission denied%', true);

select expect('but a pending claim can be withdrawn',
  refuses('update waiver_claims set status = ''cancelled'', settled_at = now() where add_player = ''Claimed Man'''),
  null::text);

select expect('and stays withdrawn',
  refuses('update waiver_claims set status = ''pending'' where add_player = ''Claimed Man''')
    like '%only be withdrawn%', true);

\o /dev/null
reset role;
\o

select expect('the waiver run still settles claims',
  refuses(format('update waiver_claims set status = %L where add_player = %L', 'lost', 'Claimed Man')), null::text);

-- --------------------------------------------------------- frequent jobs ---

select expect('a frequent job fails, and says so, when its secret is missing',
  refuses('select private.call_cron_route(''/api/cron/scores'', ''*/5 * * * *'')') like '%pylon_cron_secret%', true);

\o /dev/null
insert into vault.decrypted_secrets (name, decrypted_secret) values ('pylon_cron_secret', 'shh');
\o

select expect('and calls the app with it once it is there',
  refuses('select private.call_cron_route(''/api/cron/scores'', ''*/5 * * * *'')'), null::text);

select expect('carrying the secret as a bearer token',
  (select headers ->> 'Authorization' from net.calls where url = 'https://www.pylonn.app/api/cron/scores'),
  'Bearer shh');

\o /dev/null
delete from vault.decrypted_secrets;
delete from net.calls;
\o

-- ---------------------------------------------------- the pause ---
-- From the bracket being drawn nobody signs or drops anyone until the
-- commissioner opens the cut period, and nobody trades until there is a
-- champion. Run as the manager wherever the browser is what does it.

\echo ''
\echo '--- free agency is paused until the cuts ---'

\set PL  'ffff8181-0000-0000-0000-000000000001'
\set PL1 'ffff8181-0000-0000-0000-0000000000a1'
\set PL2 'ffff8181-0000-0000-0000-0000000000a2'

\o /dev/null
insert into leagues (id, name, season, commissioner_slot, settings)
values (:'PL', 'Locked', 2026, 'AAA',
        '{"starters":{"QB":1},"bench":6,"tradeDeadlineWeek":0,"waiverMode":"waivers"}'::jsonb);
insert into auth.users (id) values (:'PL1'), (:'PL2');
insert into managers (league_id, slot, name, franchise, is_commissioner, auth_user_id) values
  (:'PL', 'AAA', 'A', 'Alpha', true,  :'PL1'),
  (:'PL', 'BBB', 'B', 'Bravo', false, :'PL2');
insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'PL', id, 'Alpha Man', 'BENCH' from managers where league_id = :'PL' and slot = 'AAA';
insert into roster_slots (league_id, manager_id, player_name, lineup_slot)
  select :'PL', id, 'Bravo Man', 'BENCH' from managers where league_id = :'PL' and slot = 'BBB';
insert into trades (id, league_id, from_manager, to_manager, offer, status, from_accepted)
select 'ffff8181-0000-0000-0000-0000000000b1', :'PL', a.id, b.id,
       '{"give": ["Alpha Man"], "get": ["Bravo Man"]}'::jsonb, 'open', true
  from managers a, managers b
 where a.league_id = :'PL' and a.slot = 'AAA' and b.league_id = :'PL' and b.slot = 'BBB';
insert into waiver_claims (league_id, manager_id, add_player, status)
  select :'PL', id, 'Early Claim', 'pending' from managers where league_id = :'PL' and slot = 'AAA';
select set_config('test.uid', :'PL1', false);
set role authenticated;
\o

select expect('before the bracket is drawn a pickup goes through',
  refuses(format('select add_player(%L, %L)', :'PL', 'Free Man')), null::text);

\o /dev/null
reset role;
insert into playoff_seeds (league_id, season, seed, manager_id)
  select :'PL', 2026, 1, id from managers where league_id = :'PL' and slot = 'AAA';
select set_config('test.uid', :'PL1', false);
set role authenticated;
\o

select expect('a manager can ask whether the playoffs are on', playoffs_running(:'PL'), true);
select expect('once it is, a pickup is refused',
  refuses(format('select add_player(%L, %L)', :'PL', 'Another Man')), 'Free agency is paused until the cut period');
select expect('and so is a drop',
  refuses(format('select drop_player(%L, %L)', :'PL', 'Alpha Man')), 'Free agency is paused until the cut period');
select expect('and a waiver claim',
  refuses(format('insert into waiver_claims (league_id, manager_id, add_player) select %L, id, %L from managers where league_id = %L and slot = %L',
                 :'PL', 'Wire Man', :'PL', 'AAA')), 'Free agency is paused until the cut period');
select expect('and a trade offer, though this league has no deadline',
  refuses(format($f$insert into trades (league_id, from_manager, to_manager, offer, status)
                    select %L, a.id, b.id, '{"give":["Alpha Man"],"get":[]}'::jsonb, 'open'
                      from managers a, managers b
                     where a.league_id = %L and a.slot = 'AAA' and b.league_id = %L and b.slot = 'BBB'$f$,
                 :'PL', :'PL', :'PL')), 'Trades are closed for the playoffs');

\o /dev/null
reset role;
select set_config('test.uid', :'PL2', false);
set role authenticated;
\o

select expect('an offer made in time cannot be accepted now',
  refuses('select accept_trade(''ffff8181-0000-0000-0000-0000000000b1'')'), 'Trades are closed for the playoffs');

\o /dev/null
reset role;
select process_waivers(:'PL');
\o

\o /dev/null
select set_config('test.uid', :'PL1', false);
set role authenticated;
\o

select expect('the cut period cannot be opened mid-bracket',
  refuses(format('select open_cut_period(%L)', :'PL')), 'The cut period opens after the playoffs');

\o /dev/null
reset role;
\o

select expect('a claim still pending is lost, and says why',
  (select status || ': ' || reason from waiver_claims where league_id = :'PL' and add_player = 'Early Claim'),
  'lost: Free agency is paused until the cut period');
select expect('nobody has moved',
  (select string_agg(m.slot || ' ' || r.player_name, ', ' order by m.slot, r.player_name)
     from roster_slots r join managers m on m.id = r.manager_id where r.league_id = :'PL'),
  'AAA Alpha Man, AAA Free Man, BBB Bravo Man');

\o /dev/null
insert into league_champions (league_id, season, manager_id, franchise)
  select :'PL', 2026, id, 'Alpha' from managers where league_id = :'PL' and slot = 'AAA';
select set_config('test.uid', :'PL1', false);
set role authenticated;
\o

select expect('a champion does not end it',
  refuses(format('select add_player(%L, %L)', :'PL', 'Another Man')), 'Free agency is paused until the cut period');

\o /dev/null
reset role;
update leagues set season = 2027, draft_state = 'pending' where id = :'PL';
delete from playoff_seeds where league_id = :'PL';
\o

select expect('nor does rolling into the next season', free_agency_paused(:'PL'), true);

\o /dev/null
select set_config('test.uid', :'PL2', false);
set role authenticated;
\o

select expect('a manager cannot open the cut period',
  refuses(format('select open_cut_period(%L)', :'PL')), 'Only the commissioner can open the cut period');

\o /dev/null
reset role;
select set_config('test.uid', :'PL1', false);
set role authenticated;
\o

select expect('the commissioner can', (select open_cut_period(:'PL') ->> 'ok'), 'true');
select expect('and then a drop goes through',
  refuses(format('select drop_player(%L, %L)', :'PL', 'Alpha Man')), null::text);
select expect('and so does a pickup',
  refuses(format('select add_player(%L, %L)', :'PL', 'Another Man')), null::text);

\o /dev/null
reset role;
\o

-- A league put back to before its draft has nothing to wait for.
\o /dev/null
update leagues set draft_state = 'complete' where id = :'PL';
update leagues set free_agency_paused = true where id = :'PL';
update leagues set draft_state = 'pending' where id = :'PL';
\o

select expect('a reset league is not left paused', free_agency_paused(:'PL'), false);
