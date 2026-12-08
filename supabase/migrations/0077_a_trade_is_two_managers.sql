-- A trade is two managers again.
--
-- 0047 sent every agreed deal to a vote of the other ten: four vetoes killed
-- it, four approvals sent it early, and forty-eight hours of silence sent it
-- anyway. The league has decided it does not want that. When both sides say
-- yes, the deal is done — the moment the second one says it.
--
-- The one thing that still waits is the thing that always had to: a player
-- who is playing, or has played, this week cannot change hands before the
-- week is graded, or the same afternoon lands on two rosters. apply_trade
-- already knows that rule and turns such a deal into one that goes through
-- when the week turns over; nothing about it changes here.
--
-- So: accepting is one step that settles the deal (accept_trade), the vote and
-- everything built for it is retired, the commissioner's "force it through"
-- goes with it — there is nothing left to force past — and the deals that wait
-- for the week to turn are now said out loud and written down when they land.

-- ------------------------------------------------------------ accepting ---

/**
 * One manager saying yes, and the trade going through if that was the second.
 *
 * One transaction, so it is all or nothing. If the deal cannot be applied — a
 * player has left the roster that promised him, the deadline has passed — the
 * acceptance is not recorded either, and the manager is told why rather than
 * left with a deal both sides agreed to that will never happen.
 *
 * The row is locked first, so two managers pressing accept in the same second
 * queue behind each other: the second sees the first's yes and applies it, and
 * the deal is applied exactly once.
 *
 * Returns what apply_trade says (scheduled, and for which week, when somebody
 * in it has already played) plus a plain status for the app to report.
 */
create or replace function accept_trade(p_trade_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me     managers;
  v_trade  trades;
  v_result jsonb;
begin
  select * into v_me from managers where auth_user_id = auth.uid();
  if v_me.id is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;

  select * into v_trade from trades where id = p_trade_id for update;
  if v_trade.id is null then
    raise exception 'No such trade' using errcode = 'P0002';
  end if;

  if v_me.id <> v_trade.from_manager and v_me.id <> v_trade.to_manager then
    raise exception 'Not your trade' using errcode = '42501';
  end if;

  if v_trade.status not in ('open', 'countered', 'agreed') then
    raise exception '%', case v_trade.status
        when 'executed'  then 'This trade is already done'
        when 'scheduled' then format('This trade is already agreed and goes through in week %s',
                                     v_trade.effective_week)
        when 'declined'  then 'This trade was declined'
        when 'rescinded' then 'This offer was withdrawn'
        else 'This trade is not open'
      end
      using errcode = '55000';
  end if;

  update trades
     set from_accepted = from_accepted or v_me.id = from_manager,
         to_accepted   = to_accepted   or v_me.id = to_manager,
         status        = 'agreed',
         thread        = coalesce(thread, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
                           'who',  v_me.slot,
                           'at',   to_jsonb(now()),
                           'text', coalesce(nullif(btrim(left(p_note, 500)), ''), 'Accepted.')))
   where id = p_trade_id
   returning * into v_trade;

  if not (v_trade.from_accepted and v_trade.to_accepted) then
    return jsonb_build_object('ok', true, 'status', 'agreed', 'executed', false);
  end if;

  v_result := apply_trade(p_trade_id, v_me.id);

  if coalesce((v_result ->> 'scheduled')::boolean, false) then
    return v_result || jsonb_build_object('status', 'scheduled', 'executed', false);
  end if;
  return v_result || jsonb_build_object('status', 'executed', 'executed', true);
end;
$$;

revoke all on function accept_trade(uuid, text) from public;
grant execute on function accept_trade(uuid, text) to authenticated;

/**
 * Changing the terms voids the other side's acceptance.
 *
 * As 0048 left it. 0053 added throwing away the ballots cast on the old terms;
 * with no ballots, that half is gone.
 */
create or replace function void_acceptance_on_change()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_me uuid;
begin
  if new.offer is not distinct from old.offer then
    return new;
  end if;

  new.status := 'countered';

  if current_user in ('authenticated', 'anon') then
    select id into v_me from managers where auth_user_id = auth.uid();
  end if;

  if v_me is null then
    new.from_accepted := false;
    new.to_accepted := false;
    return new;
  end if;

  if v_me = new.from_manager then
    new.to_accepted := false;
  elsif v_me = new.to_manager then
    new.from_accepted := false;
  else
    new.from_accepted := false;
    new.to_accepted := false;
  end if;

  return new;
end;
$$;

-- ----------------------------------------------------------- the telling ---

/**
 * The trade notices, without the league in them.
 *
 * Two additions. A deal that waits for the week to turn used to say nothing at
 * all — the manager who proposed it found out on Wednesday, from his roster —
 * so both sides are now told it is agreed and when it lands. And a waiting
 * deal that falls apart before then (somebody in it was dropped or moved) told
 * the proposer the other side had declined it, which nobody did.
 */
create or replace function notice_on_trade()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from text;
  v_to   text;
begin
  select franchise into v_from from managers where id = new.from_manager;
  select franchise into v_to   from managers where id = new.to_manager;

  if tg_op = 'INSERT' then
    perform notify_manager(new.league_id, new.to_manager, 'trade',
      v_from || ' has offered you a trade.', '/trade-builder');
    return new;
  end if;

  -- A counter is the other side sending it back with different terms, so the
  -- news goes to whoever did not just change it.
  if new.status = 'countered' and old.status is distinct from 'countered' then
    perform notify_manager(new.league_id,
      case when new.to_accepted then new.from_manager else new.to_manager end,
      'trade', 'Your trade has been countered.', '/trade-builder');

  elsif new.status = 'scheduled' and old.status is distinct from 'scheduled' then
    perform notify_manager(new.league_id, new.from_manager, 'trade',
      'Your trade with ' || v_to || ' is agreed. It goes through in week '
        || new.effective_week || '.', '/trade-builder');
    perform notify_manager(new.league_id, new.to_manager, 'trade',
      'Your trade with ' || v_from || ' is agreed. It goes through in week '
        || new.effective_week || '.', '/trade-builder');

  elsif new.status = 'executed' and old.status is distinct from 'executed' then
    perform notify_manager(new.league_id, new.from_manager, 'trade',
      'Your trade with ' || v_to || ' has gone through.', '/lineup');
    perform notify_manager(new.league_id, new.to_manager, 'trade',
      'Your trade with ' || v_from || ' has gone through.', '/lineup');

  elsif new.status = 'declined' and old.status is distinct from 'declined' then
    -- 'voting' only for the deals this migration settles below: one that was
    -- with the league and can no longer be applied fell apart the same way.
    if old.status in ('scheduled', 'voting') then
      perform notify_manager(new.league_id, new.from_manager, 'trade',
        'Your trade with ' || v_to || ' fell through: a player in it moved before it could go through.',
        '/trade-builder');
      perform notify_manager(new.league_id, new.to_manager, 'trade',
        'Your trade with ' || v_from || ' fell through: a player in it moved before it could go through.',
        '/trade-builder');
    else
      perform notify_manager(new.league_id, new.from_manager, 'trade',
        v_to || ' declined your offer.', '/trade-builder');
    end if;

  elsif new.status = 'rescinded' and old.status is distinct from 'rescinded' then
    perform notify_manager(new.league_id,
      case when new.from_accepted then new.to_manager else new.from_manager end,
      'trade', 'A trade offer was withdrawn.', '/trade-builder');
  end if;

  return new;
end;
$$;

-- ------------------------------------------ the deals that wait for Tuesday ---

/**
 * Puts through every agreed trade whose week has come.
 *
 * As 0045 left it, with the two things apply_trade does that this did not.
 * The picks in the deal are checked as well as the players, so a pick that
 * has changed hands since is a void deal rather than a pick taken from
 * whoever holds it now. And the trade is written to the league's transactions
 * like any other, where 0045 moved the players and left no record: the
 * activity feed never showed a deal that had waited for the week to turn.
 */
create or replace function settle_scheduled_trades(p_league_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trade      trades;
  v_give       text[];
  v_get        text[];
  v_give_picks uuid[];
  v_get_picks  uuid[];
  v_from_name  text;
  v_to_name    text;
  v_ok         int := 0;
  v_voided     int := 0;
  v_week       int;
begin
  v_week := current_week(p_league_id);

  for v_trade in
    select * from trades
     where league_id = p_league_id
       and status = 'scheduled'
       and coalesce(effective_week, 0) <= v_week
     order by created_at
     for update
  loop
    v_give := coalesce(array(select jsonb_array_elements_text(v_trade.offer -> 'give')), '{}');
    v_get  := coalesce(array(select jsonb_array_elements_text(v_trade.offer -> 'get')),  '{}');
    v_give_picks := coalesce(
      array(select (jsonb_array_elements_text(v_trade.offer -> 'givePicks'))::uuid), '{}');
    v_get_picks := coalesce(
      array(select (jsonb_array_elements_text(v_trade.offer -> 'getPicks'))::uuid), '{}');

    -- Everything still where it was promised from?
    if (select count(*) from roster_slots
         where league_id = v_trade.league_id
           and manager_id = v_trade.from_manager
           and player_name = any (v_give)) <> coalesce(array_length(v_give, 1), 0)
       or (select count(*) from roster_slots
            where league_id = v_trade.league_id
              and manager_id = v_trade.to_manager
              and player_name = any (v_get)) <> coalesce(array_length(v_get, 1), 0)
       or (select count(*) from draft_pick_assets
            where league_id = v_trade.league_id
              and manager_id = v_trade.from_manager
              and id = any (v_give_picks)) <> coalesce(array_length(v_give_picks, 1), 0)
       or (select count(*) from draft_pick_assets
            where league_id = v_trade.league_id
              and manager_id = v_trade.to_manager
              and id = any (v_get_picks)) <> coalesce(array_length(v_get_picks, 1), 0)
    then
      update trades set status = 'declined' where id = v_trade.id;
      insert into admin_log (league_id, actor, action, detail)
      values (v_trade.league_id, null, 'trade_void_stale',
              jsonb_build_object('trade_id', v_trade.id, 'offer', v_trade.offer));
      v_voided := v_voided + 1;
      continue;
    end if;

    update roster_slots
       set manager_id = v_trade.to_manager, acquired = 'trade', lineup_slot = 'BENCH'
     where league_id = v_trade.league_id
       and manager_id = v_trade.from_manager
       and player_name = any (v_give);

    update roster_slots
       set manager_id = v_trade.from_manager, acquired = 'trade', lineup_slot = 'BENCH'
     where league_id = v_trade.league_id
       and manager_id = v_trade.to_manager
       and player_name = any (v_get);

    update draft_pick_assets
       set manager_id = v_trade.to_manager
     where league_id = v_trade.league_id
       and id = any (v_give_picks);

    update draft_pick_assets
       set manager_id = v_trade.from_manager
     where league_id = v_trade.league_id
       and id = any (v_get_picks);

    -- On the record, the same rows apply_trade writes.
    select franchise into v_from_name from managers where id = v_trade.from_manager;
    select franchise into v_to_name   from managers where id = v_trade.to_manager;

    insert into transactions (league_id, manager_id, kind, player_name, detail)
    select v_trade.league_id, v_trade.to_manager, 'trade', p,
           jsonb_build_object('tradeId', v_trade.id, 'fromManager', v_trade.from_manager,
                              'fromFranchise', v_from_name)
      from unnest(v_give) p;

    insert into transactions (league_id, manager_id, kind, player_name, detail)
    select v_trade.league_id, v_trade.from_manager, 'trade', p,
           jsonb_build_object('tradeId', v_trade.id, 'fromManager', v_trade.to_manager,
                              'fromFranchise', v_to_name)
      from unnest(v_get) p;

    insert into transactions (league_id, manager_id, kind, player_name, detail)
    select v_trade.league_id, v_trade.to_manager, 'trade',
           a.season || ' round ' || a.round || ' pick',
           jsonb_build_object('tradeId', v_trade.id, 'pick', true,
                              'fromManager', v_trade.from_manager,
                              'fromFranchise', v_from_name)
      from draft_pick_assets a where a.id = any (v_give_picks);

    insert into transactions (league_id, manager_id, kind, player_name, detail)
    select v_trade.league_id, v_trade.from_manager, 'trade',
           a.season || ' round ' || a.round || ' pick',
           jsonb_build_object('tradeId', v_trade.id, 'pick', true,
                              'fromManager', v_trade.to_manager,
                              'fromFranchise', v_to_name)
      from draft_pick_assets a where a.id = any (v_get_picks);

    update trades set status = 'executed', executed_at = now() where id = v_trade.id;

    delete from trade_block
     where league_id = v_trade.league_id and player_name = any (v_give || v_get);

    insert into admin_log (league_id, actor, action, detail)
    values (v_trade.league_id, null, 'trade_executed',
            jsonb_build_object('trade_id', v_trade.id, 'offer', v_trade.offer,
                               'scheduled', true));

    v_ok := v_ok + 1;
  end loop;

  return jsonb_build_object('ok', true, 'executed', v_ok, 'voided', v_voided, 'week', v_week);
end;
$$;

revoke all on function settle_scheduled_trades(uuid) from public;

-- ----------------------------------------- the deals already out to vote ---

-- Whatever is with the league right now was agreed by both sides, which under
-- the new rule is all a deal needs. It goes through now — or waits for the
-- week to turn, if somebody in it has played — and one that can no longer be
-- applied is declined with the reason logged, the same as the vote did with
-- a deal that fell apart under it.
do $settle$
declare
  v_id uuid;
begin
  for v_id in
    select id from trades where status = 'voting' order by voting_opened_at nulls last, created_at
  loop
    begin
      perform apply_trade(v_id, null);
    exception when others then
      update trades set status = 'declined' where id = v_id;
      insert into admin_log (league_id, actor, action, detail)
      select league_id, null, 'trade_void',
             jsonb_build_object('trade_id', v_id, 'why', sqlerrm)
        from trades where id = v_id;
    end;
  end loop;
end
$settle$;

-- ---------------------------------------------------- retiring the vote ---

drop function if exists cast_trade_vote(uuid, text);
drop function if exists settle_trade_votes(uuid);
drop function if exists settle_trade_vote(uuid);
drop function if exists open_trade_vote(uuid);
drop function if exists veto_threshold(uuid);
drop function if exists trade_vote_hours(uuid);
-- Forcing a deal through was a power over the vote. With no vote, an agreed
-- deal is already through and there is nothing for it to do.
drop function if exists force_trade(uuid);

update leagues
   set settings = settings - 'vetoVotes' - 'tradeVoteHours'
 where settings ? 'vetoVotes' or settings ? 'tradeVoteHours';

-- Nothing is out to vote any more, and nothing can be.
alter table trades drop constraint if exists trades_status_check;
alter table trades add constraint trades_status_check
  check (status in ('open','countered','agreed','executed','declined','rescinded','scheduled'));

-- trade_votes and trades.voting_opened_at stay, as the record of the votes
-- that were cast while there were votes. Nothing reads or writes them now.
