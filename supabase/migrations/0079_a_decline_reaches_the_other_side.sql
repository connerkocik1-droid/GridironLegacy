-- Declining tells the manager who was declined.
--
-- The trade-declined notice always went to the manager who made the offer,
-- saying the other side had turned it down. When it was the proposer turning
-- down a counter that came back to him, that sent him news of his own decline
-- and told the manager who countered nothing at all. Who declined is now read
-- from the session, and the other side is the one told.
--
-- As 0077 left it otherwise.

create or replace function notice_on_trade()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from text;
  v_to   text;
  v_by   uuid;
begin
  select franchise into v_from from managers where id = new.from_manager;
  select franchise into v_to   from managers where id = new.to_manager;

  -- Who made this change, when it came from a manager's own session.
  select id into v_by from managers where auth_user_id = auth.uid();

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
    if old.status = 'scheduled' then
      perform notify_manager(new.league_id, new.from_manager, 'trade',
        'Your trade with ' || v_to || ' fell through: a player in it moved before it could go through.',
        '/trade-builder');
      perform notify_manager(new.league_id, new.to_manager, 'trade',
        'Your trade with ' || v_from || ' fell through: a player in it moved before it could go through.',
        '/trade-builder');
    elsif v_by = new.from_manager then
      -- The proposer turning down the counter that came back to him: the
      -- news is the other side's, not his own.
      perform notify_manager(new.league_id, new.to_manager, 'trade',
        v_from || ' declined your counter.', '/trade-builder');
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
