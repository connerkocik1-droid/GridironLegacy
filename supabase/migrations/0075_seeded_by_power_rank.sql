-- The field is four, and power rank breaks every tie record does not settle.
--
-- seeding() (0026) put the division winners on top and then ranked everyone
-- else by win percentage. That is a fair way to fill a field when the field
-- is all there is, but this league also keeps a power rank — win percentage
-- blended with how many points a team is actually scoring — and wants that,
-- not the bare record, deciding who the other two seats in the field go to,
-- and the order of everyone left outside it. The division winners are still
-- "the #1 in each side": nothing here changes how those two seats are won.
--
-- playoff_field defaulted to six. The league plays it at four now.
--
-- p_power_order is optional and additive: a call that does not pass one gets
-- exactly 0026's old order back, because every manager's position coalesces
-- to the same placeholder and the result falls through to win percentage —
-- which is what a caller that has not been taught about power rank yet is
-- still asking for.

create or replace function playoff_field(p_league_id uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select greatest(2, least(
    coalesce((l.settings ->> 'playoffTeams')::int, 4),
    (select count(*)::int from managers where league_id = p_league_id)
  ))
  from leagues l where l.id = p_league_id;
$$;

revoke all on function playoff_field(uuid) from public;
grant execute on function playoff_field(uuid) to authenticated;

drop function if exists seeding(uuid);

create or replace function seeding(p_league_id uuid, p_power_order uuid[] default null)
returns table (seed int, manager_id uuid, division text, is_division_winner boolean)
language sql
stable
security definer
set search_path = public
as $$
  with rated as (
    select s.manager_id, s.slot, s.division,
           case when s.wins + s.losses + s.ties = 0 then 0
                else (s.wins + s.ties * 0.5)::numeric / (s.wins + s.losses + s.ties)
           end as pct,
           s.points_for,
           coalesce(array_position(p_power_order, s.manager_id), 999999) as power_ord
      from standings(p_league_id) s
  ),
  ranked as (
    select r.*,
           row_number() over (
             partition by r.division order by r.pct desc, r.points_for desc, r.slot asc
           ) = 1 as winner
      from rated r
  )
  select row_number() over (
           -- Division winners first, same as always. Everyone else by power
           -- rank; win percentage and points only break a power-rank tie (or
           -- stand in for it, when nobody handed one down).
           order by ranked.winner desc, ranked.power_ord asc,
                    ranked.pct desc, ranked.points_for desc, ranked.slot asc
         )::int,
         ranked.manager_id,
         ranked.division,
         ranked.winner
    from ranked;
$$;

revoke all on function seeding(uuid, uuid[]) from public;
grant execute on function seeding(uuid, uuid[]) to authenticated;

drop function if exists start_playoffs(uuid);

create or replace function start_playoffs(p_league_id uuid, p_power_order uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_league leagues;
  v_weeks  int;
  v_field  int;
  v_drawn  int;
  v_cons   int;
begin
  select * into v_league from leagues where id = p_league_id for update;
  if v_league.id is null then
    raise exception 'No such league' using errcode = 'P0002';
  end if;

  if exists (select 1 from playoff_seeds
              where league_id = p_league_id and season = v_league.season) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  v_weeks := regular_season_weeks(p_league_id);
  if v_weeks = 0 then
    raise exception 'There is no schedule to finish' using errcode = '55000';
  end if;

  if exists (select 1 from matchups
              where league_id = p_league_id and not playoff and not final) then
    raise exception 'The regular season is not over yet' using errcode = '55000';
  end if;

  v_field := playoff_field(p_league_id);

  insert into playoff_seeds (league_id, season, seed, manager_id)
  select p_league_id, v_league.season, s.seed, s.manager_id
    from seeding(p_league_id, p_power_order) s
   where s.seed <= v_field;

  -- A reset season can leave last attempt's consolation behind.
  delete from consolation_seeds where league_id = p_league_id and season = v_league.season;
  insert into consolation_seeds (league_id, season, seed, manager_id)
  select p_league_id, v_league.season, s.seed, s.manager_id
    from seeding(p_league_id, p_power_order) s
   where s.seed > v_field;

  v_drawn := draw_playoff_round(p_league_id, v_league.season, 1);
  v_cons  := draw_consolation(p_league_id, v_league.season);

  update leagues
     set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{playoffWeeks}',
                              to_jsonb(playoff_rounds(v_field)))
   where id = p_league_id;

  insert into admin_log (league_id, actor, action, detail)
  values (p_league_id, null, 'playoffs_started',
          jsonb_build_object('season', v_league.season, 'field', v_field,
                             'rounds', playoff_rounds(v_field), 'games', v_drawn,
                             'consolation', v_cons));

  return jsonb_build_object('ok', true, 'field', v_field,
                            'rounds', playoff_rounds(v_field), 'games', v_drawn,
                            'consolation', v_cons);
end;
$$;

revoke all on function start_playoffs(uuid, uuid[]) from public;

drop function if exists advance_playoffs(uuid);

create or replace function advance_playoffs(p_league_id uuid, p_power_order uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_league   leagues;
  v_k        int;
  v_alive    int;
  v_champion uuid;
  v_name     text;
  v_drawn    int := 0;
begin
  select * into v_league from leagues where id = p_league_id for update;
  if v_league.id is null then
    raise exception 'No such league' using errcode = 'P0002';
  end if;

  if not exists (select 1 from playoff_seeds
                  where league_id = p_league_id and season = v_league.season) then
    if regular_season_weeks(p_league_id) = 0
       or exists (select 1 from matchups
                   where league_id = p_league_id and not playoff and not final) then
      return jsonb_build_object('ok', true, 'state', 'regular season');
    end if;
    return start_playoffs(p_league_id, p_power_order) || jsonb_build_object('state', 'started');
  end if;

  if exists (select 1 from league_champions
              where league_id = p_league_id and season = v_league.season) then
    return jsonb_build_object('ok', true, 'state', 'decided');
  end if;

  if exists (select 1 from matchups
              where league_id = p_league_id and playoff and not final) then
    return jsonb_build_object('ok', true, 'state', 'playing',
      'round', (select max(playoff_round) from matchups where league_id = p_league_id and playoff));
  end if;

  v_k := coalesce((select max(week) from matchups where league_id = p_league_id and playoff), 0)
         - regular_season_weeks(p_league_id);

  select count(*) into v_alive from playoff_survivors(p_league_id, v_league.season);
  if v_alive >= 2 then
    v_drawn := draw_playoff_round(p_league_id, v_league.season, v_k + 1);
  end if;
  v_drawn := v_drawn + draw_postseason_week(p_league_id, v_league.season, v_k + 1);

  if v_drawn > 0 then
    return jsonb_build_object('ok', true, 'state', 'drawn', 'round', v_k + 1, 'games', v_drawn);
  end if;

  -- Nothing left to draw: the season is over.
  select ps.manager_id into v_champion
    from playoff_survivors(p_league_id, v_league.season) ps limit 1;
  select franchise into v_name from managers where id = v_champion;

  insert into league_champions (league_id, season, manager_id, franchise)
  values (p_league_id, v_league.season, v_champion, coalesce(v_name, 'Unknown'))
  on conflict (league_id, season) do nothing;

  perform record_season_finish(p_league_id, v_league.season);

  insert into admin_log (league_id, actor, action, detail)
  values (p_league_id, null, 'champion',
          jsonb_build_object('season', v_league.season, 'franchise', v_name));

  return jsonb_build_object('ok', true, 'state', 'champion', 'franchise', v_name);
end;
$$;

revoke all on function advance_playoffs(uuid, uuid[]) from public;

drop function if exists advance_week(uuid);

/** advance_week, as 0071 wrote it, now able to carry a power order through to the postseason. */
create or replace function advance_week(p_league_id uuid, p_power_order uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me        managers;
  v_week      int;
  v_scored    int;
  v_m         matchups;
  v_home      numeric;
  v_away      numeric;
  v_locked    int := 0;
  v_post      jsonb;
  v_champion  text;
begin
  select * into v_me from managers where auth_user_id = auth.uid();
  if v_me.id is null or not v_me.is_commissioner or v_me.league_id <> p_league_id then
    raise exception 'Only the commissioner can advance the week' using errcode = '42501';
  end if;

  select min(week) into v_week
    from matchups
   where league_id = p_league_id and not final;

  if v_week is null then
    -- Nothing open. A regular season that ended without the bracket being
    -- drawn (the last week closed itself overnight, say) is owed one now.
    v_post := advance_playoffs(p_league_id, p_power_order);
    select min(week) into v_week
      from matchups where league_id = p_league_id and not final;

    if v_week is not null then
      return jsonb_build_object('ok', true, 'locked', null, 'week', v_week, 'postseason', v_post);
    end if;

    select c.franchise into v_champion
      from league_champions c join leagues l on l.id = c.league_id and l.season = c.season
     where c.league_id = p_league_id;

    return jsonb_build_object(
      'ok', false,
      'error', case when v_champion is not null
                    then format('The season is over — %s are the champions.', v_champion)
                    else 'Every week has been settled.' end);
  end if;

  select count(*) into v_scored
    from player_scores
   where league_id = p_league_id and week = v_week;

  if v_scored = 0 then
    return jsonb_build_object(
      'ok', false,
      'week', v_week,
      'error', format('Nobody has been scored in week %s yet.', v_week));
  end if;

  for v_m in
    select * from matchups
     where league_id = p_league_id and week = v_week and not final
  loop
    v_home := lineup_points(p_league_id, v_m.home_manager, v_week);
    v_away := lineup_points(p_league_id, v_m.away_manager, v_week);

    update matchups
       set home_points    = v_home,
           away_points    = v_away,
           home_starters  = best_ball_starters(p_league_id, v_m.home_manager, v_week),
           away_starters  = best_ball_starters(p_league_id, v_m.away_manager, v_week),
           winner = case
             when v_home > v_away then v_m.home_manager
             when v_away > v_home then v_m.away_manager
             when v_m.playoff then (
               select case
                 when postseason_seed(p_league_id, l.season, v_m.home_manager)
                      <= postseason_seed(p_league_id, l.season, v_m.away_manager)
                   then v_m.home_manager else v_m.away_manager end
                 from leagues l where l.id = p_league_id)
             else null
           end,
           is_tie   = v_home = v_away,
           final    = true,
           graded_at = now()
     where id = v_m.id;

    v_locked := v_locked + 1;
  end loop;

  perform seed_waiver_priority(p_league_id, v_week);

  v_post := advance_playoffs(p_league_id, p_power_order);

  return jsonb_build_object(
    'ok', true,
    'locked', v_week,
    'week', (select min(week) from matchups
              where league_id = p_league_id and not final),
    'games', v_locked,
    'postseason', v_post);
end;
$$;

revoke all on function advance_week(uuid, uuid[]) from public;
grant execute on function advance_week(uuid, uuid[]) to authenticated;
