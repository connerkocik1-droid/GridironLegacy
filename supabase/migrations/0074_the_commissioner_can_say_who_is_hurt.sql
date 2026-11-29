-- The commissioner can say who is hurt.
--
-- A player's designation comes from ESPN: the injury report and, since this
-- change, the team rosters, written into nfl_players.injury_status every night
-- and checked live when a manager presses "Send to IR". Both sources lag. A
-- receiver who leaves on Sunday with an ankle can be missing from both until
-- his club files on Wednesday, and every day in between he cannot go to the
-- reserve — which is the one thing his manager needs.
--
-- So the commissioner can set a designation by hand. It lives in its own
-- table rather than in nfl_players, because sync_player_health clears every
-- designation the report does not mention, and a hand-set one has to survive
-- that. It stays until the commissioner clears it.
--
-- It can also say a player is fit, for the rarer case of ESPN being wrong the
-- other way.
--
-- ir_eligible() — the one gate every reserve rule goes through — reads the
-- override first and ESPN after it, so a stashed player covered by an override
-- is neither refused nor counted back against the roster.

create table if not exists injury_overrides (
  league_id   uuid not null references leagues(id) on delete cascade,
  player_name text not null,
  status      text not null check (status in ('active', 'questionable', 'out', 'ir', 'suspended')),
  note        text not null default '',
  set_by      uuid references managers(id) on delete set null,
  set_at      timestamptz not null default now(),
  primary key (league_id, player_name)
);

alter table injury_overrides enable row level security;
drop policy if exists injury_overrides_read on injury_overrides;
create policy injury_overrides_read on injury_overrides
  for select using (league_id = (select league_id from current_manager()));
grant select on injury_overrides to authenticated;

/**
 * A player's designation as the league should treat it: the commissioner's,
 * if one is set, and ESPN's otherwise. A hand-set "active" reads as fit — null,
 * the same as ESPN's own fit — whatever ESPN says.
 *
 * nfl_players has no league, and this app runs one; so the newest override for
 * the player, in any league, is the one that counts.
 */
create or replace function effective_injury_status(p_player text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when o.status is null then (select p.injury_status from nfl_players p where p.name = p_player)
    when o.status = 'active' then null
    else o.status
  end
  from (select (select status from injury_overrides
                 where player_name = p_player order by set_at desc limit 1) as status) o;
$$;

revoke all on function effective_injury_status(text) from public;
grant execute on function effective_injury_status(text) to authenticated;

/** ir_eligible, as 0060 wrote it, reading the override before ESPN. */
create or replace function ir_eligible(p_player text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(effective_injury_status(p_player) in ('out', 'ir', 'suspended'), false);
$$;

revoke all on function ir_eligible(text) from public;
grant execute on function ir_eligible(text) to authenticated;

/**
 * Sets, or clears, the commissioner's designation for a player.
 *
 * A null or empty status clears it, and the player goes back to whatever ESPN
 * says. The name must be a player the league knows, matched exactly or, failing
 * that, regardless of case, so a typo is refused rather than stored against
 * nobody.
 */
create or replace function set_injury_override(
  p_league_id uuid,
  p_player text,
  p_status text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me   managers;
  v_name text;
begin
  select * into v_me from managers where auth_user_id = auth.uid();
  if v_me.id is null or not v_me.is_commissioner or v_me.league_id <> p_league_id then
    raise exception 'Only the commissioner can set a player''s injury status' using errcode = '42501';
  end if;

  select name into v_name from nfl_players where name = trim(p_player);
  if v_name is null then
    select name into v_name from nfl_players where lower(name) = lower(trim(p_player)) limit 1;
  end if;
  if v_name is null then
    return jsonb_build_object('ok', false, 'error', format('No player called %s.', trim(p_player)));
  end if;

  if coalesce(p_status, '') = '' then
    delete from injury_overrides where league_id = p_league_id and player_name = v_name;
    insert into admin_log (league_id, actor, action, detail)
    values (p_league_id, v_me.id, 'injury_override_cleared', jsonb_build_object('player', v_name));
    return jsonb_build_object('ok', true, 'player', v_name, 'status', null);
  end if;

  if p_status not in ('active', 'questionable', 'out', 'ir', 'suspended') then
    return jsonb_build_object('ok', false, 'error', 'Unknown injury status.');
  end if;

  insert into injury_overrides (league_id, player_name, status, note, set_by, set_at)
  values (p_league_id, v_name, p_status, coalesce(trim(p_note), ''), v_me.id, now())
  on conflict (league_id, player_name) do update
     set status = excluded.status, note = excluded.note, set_by = excluded.set_by, set_at = now();

  insert into admin_log (league_id, actor, action, detail)
  values (p_league_id, v_me.id, 'injury_override_set',
          jsonb_build_object('player', v_name, 'status', p_status, 'note', coalesce(trim(p_note), '')));

  return jsonb_build_object('ok', true, 'player', v_name, 'status', p_status);
end;
$$;

revoke all on function set_injury_override(uuid, text, text, text) from public;
grant execute on function set_injury_override(uuid, text, text, text) to authenticated;
