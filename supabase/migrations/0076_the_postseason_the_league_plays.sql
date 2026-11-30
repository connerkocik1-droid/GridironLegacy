-- The postseason the league plays: six in, everybody placed, a toilet bowl.
--
-- From the "Vice" design handoff's permanent half, with the league's own call
-- on the at-large seats:
--
--   * Six teams make the playoffs (playoff_field's default). The division
--     winners take seeds 1 and 2 and the byes, ordered between themselves by
--     record; the other four seats go by power rank (0075), as does the order
--     of everybody outside the field.
--   * A record tie breaks on head-to-head among the tied teams, then points
--     for. That decides who wins a division and which winner is the 1 seed.
--   * Each title round reseeds (unchanged since 0026). There is no longer a
--     game for third: the two semi-final losers take 3rd and 4th by seed.
--   * The consolation: week one is 7 v 10 and 8 v 9. In week two the two
--     wild-card losers drop in against those winners, reseeded the same way —
--     the best seed left plays the lowest — and in week three the two winners
--     play for 5th. The semi-final losers there take 7th and 8th by seed.
--   * The toilet bowl: the two losers of consolation week one play over weeks
--     two and three, on the total of both. The loser finishes last.
--
-- The draft order is the finish reversed, as 0072 made it, so none of that
-- needs touching. A league of another shape (no four-team consolation, say)
-- keeps 0072's placement games, less the game for third.

-- --------------------------------------------------------------- the field ---

create or replace function playoff_field(p_league_id uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select greatest(2, least(
    coalesce((l.settings ->> 'playoffTeams')::int, 6),
    (select count(*)::int from managers where league_id = p_league_id)
  ))
  from leagues l where l.id = p_league_id;
$$;

revoke all on function playoff_field(uuid) from public;
grant execute on function playoff_field(uuid) to authenticated;

/**
 * seeding, as 0075 wrote it, with head-to-head in the record tiebreaks.
 *
 * Head-to-head is the record in settled regular-season games against the
 * other teams level on win percentage — within a division to decide its
 * winner, and between the division winners to decide which is the 1 seed.
 * Points for breaks what that leaves, and the slot what that leaves, so the
 * answer is never random. Past the division winners it is power rank, with
 * the record only standing in for one nobody handed down.
 */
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
  -- A manager's settled regular-season results, one row per game, with who
  -- the other side was.
  results as (
    select x.home_manager as manager_id, x.away_manager as opponent,
           case when x.winner = x.home_manager then 1.0 when x.is_tie then 0.5 else 0 end as score
      from matchups x
     where x.league_id = p_league_id and not x.playoff and x.final and x.away_manager is not null
    union all
    select x.away_manager, x.home_manager,
           case when x.winner = x.away_manager then 1.0 when x.is_tie then 0.5 else 0 end
      from matchups x
     where x.league_id = p_league_id and not x.playoff and x.final and x.home_manager is not null
  ),
  with_div_h2h as (
    select r.*,
           coalesce((
             select avg(g.score)
               from results g
               join rated o on o.manager_id = g.opponent
              where g.manager_id = r.manager_id
                and o.manager_id <> r.manager_id
                and o.division is not distinct from r.division
                and o.pct = r.pct
           ), 0) as h2h_div
      from rated r
  ),
  ranked as (
    select d.*,
           row_number() over (
             partition by d.division
             order by d.pct desc, d.h2h_div desc, d.points_for desc, d.slot asc
           ) = 1 as winner
      from with_div_h2h d
  ),
  with_win_h2h as (
    select k.*,
           case when k.winner then coalesce((
             select avg(g.score)
               from results g
               join ranked o on o.manager_id = g.opponent
              where g.manager_id = k.manager_id
                and o.winner
                and o.manager_id <> k.manager_id
                and o.pct = k.pct
           ), 0) end as h2h_win
      from ranked k
  )
  select row_number() over (
           order by w.winner desc,
                    -- The division winners between themselves: by record.
                    case when w.winner then w.pct end desc nulls last,
                    case when w.winner then w.h2h_win end desc nulls last,
                    case when w.winner then w.points_for end desc nulls last,
                    -- Everybody else: by power rank.
                    w.power_ord asc,
                    w.pct desc, w.points_for desc, w.slot asc
         )::int,
         w.manager_id,
         w.division,
         w.winner
    from with_win_h2h w;
$$;

revoke all on function seeding(uuid, uuid[]) from public;
grant execute on function seeding(uuid, uuid[]) to authenticated;

-- ------------------------------------------------------- the toilet bowl ---

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'matchups_bracket_check') then
    alter table matchups drop constraint matchups_bracket_check;
  end if;
  alter table matchups add constraint matchups_bracket_check
    check (bracket in ('title', 'place', 'consolation', 'toilet'));
end
$$;

/**
 * The games for one postseason week besides the title bracket's own, once the
 * week before it is done.
 *
 * Week two, with a four-team consolation: the consolation semi-finals — the
 * two wild-card losers and the two winners of week one, best seed left
 * against the lowest — and the first week of the toilet bowl between week
 * one's losers.
 *
 * Week three: the two consolation semi-final winners play for the place after
 * the title semi-finalists (5th, with a six-team field), and the toilet bowl
 * plays its second week, for the last two places.
 *
 * Any other shape keeps 0072's games: the wild-card losers play each other
 * for 5th, and a four-team consolation's second round is winners against
 * winners and losers against losers. There is no game for third any more.
 */
create or replace function draw_postseason_week(p_league_id uuid, p_season int, p_k int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_week    int := regular_season_weeks(p_league_id) + p_k;
  v_field   int;
  v_total   int;
  v_wc      uuid[];
  v_c1      int;
  v_c1w     uuid[];
  v_c1l     uuid[];
  v_semi    uuid[];
  v_won     uuid[];
  v_top     int;
  v_alive   int;
  v_tb      matchups;
  v_made    int := 0;
begin
  select count(*) into v_field from playoff_seeds where league_id = p_league_id and season = p_season;
  select v_field + count(*) into v_total from consolation_seeds where league_id = p_league_id and season = p_season;

  if p_k = 2 then
    -- The wild-card losers: the title bracket's first-round losers.
    select array_agg(l.loser order by postseason_seed(p_league_id, p_season, l.loser)) into v_wc
      from (
        select case when postseason_winner(m, p_season) = m.home_manager
                    then m.away_manager else m.home_manager end as loser
          from matchups m
         where m.league_id = p_league_id and m.bracket = 'title'
           and m.playoff_round = 1 and m.final
      ) l;

    -- The consolation's first round, when it is two games that decide nothing yet.
    select count(*),
           array_agg(postseason_winner(m, p_season)
                     order by postseason_seed(p_league_id, p_season, postseason_winner(m, p_season))),
           array_agg(case when postseason_winner(m, p_season) = m.home_manager
                          then m.away_manager else m.home_manager end
                     order by postseason_seed(p_league_id, p_season,
                       case when postseason_winner(m, p_season) = m.home_manager
                            then m.away_manager else m.home_manager end))
      into v_c1, v_c1w, v_c1l
      from matchups m
     where m.league_id = p_league_id and m.bracket = 'consolation'
       and m.playoff_round = 1 and m.for_place is null and m.final;

    if coalesce(array_length(v_wc, 1), 0) = 2 and v_c1 = 2 then
      select array_agg(id order by postseason_seed(p_league_id, p_season, id)) into v_semi
        from unnest(v_wc || v_c1w) as id;

      insert into matchups (league_id, week, home_manager, away_manager,
                            playoff, playoff_round, divisional, bracket, for_place)
      values
        (p_league_id, v_week, v_semi[1], v_semi[4], true, 2, false, 'consolation', null),
        (p_league_id, v_week, v_semi[2], v_semi[3], true, 2, false, 'consolation', null),
        (p_league_id, v_week, v_c1l[1], v_c1l[2], true, 2, false, 'toilet', null);
      return 3;
    end if;

    -- Another shape: 0072's games for this week.
    if coalesce(array_length(v_wc, 1), 0) = 2 then
      select count(*) into v_alive from playoff_survivors(p_league_id, p_season);
      insert into matchups (league_id, week, home_manager, away_manager,
                            playoff, playoff_round, divisional, bracket, for_place)
      values (p_league_id, v_week, v_wc[1], v_wc[2], true, 2, false, 'place', v_alive + 1);
      v_made := v_made + 1;
    end if;

    if v_c1 = 2 then
      insert into matchups (league_id, week, home_manager, away_manager,
                            playoff, playoff_round, divisional, bracket, for_place)
      values
        (p_league_id, v_week, v_c1w[1], v_c1w[2], true, 2, false, 'consolation', v_field + 1),
        (p_league_id, v_week, v_c1l[1], v_c1l[2], true, 2, false, 'consolation', v_field + 3);
      v_made := v_made + 2;
    end if;

    return v_made;
  end if;

  if p_k = 3 then
    -- The consolation final, between its two semi-final winners.
    select array_agg(postseason_winner(m, p_season)
                     order by postseason_seed(p_league_id, p_season, postseason_winner(m, p_season)))
      into v_won
      from matchups m
     where m.league_id = p_league_id and m.bracket = 'consolation'
       and m.playoff_round = 2 and m.for_place is null and m.final;

    if coalesce(array_length(v_won, 1), 0) = 2 then
      -- For the first place below everybody who reached the title semi-finals.
      select count(distinct p) into v_top
        from matchups m, lateral (values (m.home_manager), (m.away_manager)) as v(p)
       where m.league_id = p_league_id and m.bracket = 'title' and m.playoff_round = 2;

      insert into matchups (league_id, week, home_manager, away_manager,
                            playoff, playoff_round, divisional, bracket, for_place)
      values (p_league_id, v_week, v_won[1], v_won[2], true, 3, false, 'consolation', v_top + 1);
      v_made := v_made + 1;
    end if;

    -- The toilet bowl's second week: the same two, for the last two places.
    select * into v_tb
      from matchups m
     where m.league_id = p_league_id and m.bracket = 'toilet' and m.playoff_round = 2
     limit 1;

    if v_tb.id is not null and not exists (
      select 1 from matchups
       where league_id = p_league_id and bracket = 'toilet' and playoff_round = 3
    ) then
      insert into matchups (league_id, week, home_manager, away_manager,
                            playoff, playoff_round, divisional, bracket, for_place)
      values (p_league_id, v_week, v_tb.home_manager, v_tb.away_manager, true, 3, false, 'toilet', v_total - 1);
      v_made := v_made + 1;
    end if;
  end if;

  return v_made;
end;
$$;

revoke all on function draw_postseason_week(uuid, int, int) from public;

/**
 * Who won the toilet bowl: the higher total over both of its weeks, and on a
 * level total the better seed — the rule every other postseason game uses.
 * Null until both weeks are settled.
 */
create or replace function toilet_bowl_result(p_league_id uuid, p_season int)
returns table (winner uuid, loser uuid, for_place int)
language sql
stable
security definer
set search_path = public
as $$
  with games as (
    select * from matchups
     where league_id = p_league_id and bracket = 'toilet'
  ),
  last as (
    select * from games where playoff_round = 3 and final
  ),
  totals as (
    select l.home_manager as a, l.away_manager as b, l.for_place,
           (select sum(case when g.home_manager = l.home_manager then g.home_points else g.away_points end) from games g) as ta,
           (select sum(case when g.home_manager = l.away_manager then g.home_points else g.away_points end) from games g) as tb
      from last l
     where (select bool_and(final) from games)
  )
  select case when t.ta > t.tb then t.a
              when t.tb > t.ta then t.b
              when postseason_seed(p_league_id, p_season, t.a) <= postseason_seed(p_league_id, p_season, t.b) then t.a
              else t.b end,
         case when t.ta > t.tb then t.b
              when t.tb > t.ta then t.a
              when postseason_seed(p_league_id, p_season, t.a) <= postseason_seed(p_league_id, p_season, t.b) then t.b
              else t.a end,
         t.for_place
    from totals t;
$$;

revoke all on function toilet_bowl_result(uuid, int) from public;
grant execute on function toilet_bowl_result(uuid, int) to authenticated;

/**
 * The final order, written down once every postseason game is done.
 *
 * Places come from the games that decided them — the toilet bowl on its
 * two-week total. Everybody a game did not place takes the lowest free places
 * in this order: those who got furthest in the title bracket (the semi-final
 * losers, 3rd and 4th), then those who reached the consolation semi-finals
 * (7th and 8th), then anybody left; and within each, the better seed first.
 */
create or replace function record_season_finish(p_league_id uuid, p_season int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total int;
  v_place int;
  v_row   record;
begin
  delete from season_finish where league_id = p_league_id and season = p_season;

  select (select count(*) from playoff_seeds where league_id = p_league_id and season = p_season)
       + (select count(*) from consolation_seeds where league_id = p_league_id and season = p_season)
    into v_total;

  insert into season_finish (league_id, season, place, manager_id, franchise)
  select p_league_id, p_season, x.place, x.manager_id, mg.franchise
    from (
      select m.for_place as place, postseason_winner(m, p_season) as manager_id
        from matchups m
       where m.league_id = p_league_id and m.playoff and m.final
         and m.for_place is not null and m.bracket <> 'toilet'
      union all
      select m.for_place + 1,
             case when postseason_winner(m, p_season) = m.home_manager
                  then m.away_manager else m.home_manager end
        from matchups m
       where m.league_id = p_league_id and m.playoff and m.final
         and m.for_place is not null and m.bracket <> 'toilet'
      union all
      select t.for_place, t.winner from toilet_bowl_result(p_league_id, p_season) t
      union all
      select t.for_place + 1, t.loser from toilet_bowl_result(p_league_id, p_season) t
    ) x
    join managers mg on mg.id = x.manager_id
  on conflict do nothing;

  for v_row in
    with everybody as (
      select manager_id from playoff_seeds where league_id = p_league_id and season = p_season
      union
      select manager_id from consolation_seeds where league_id = p_league_id and season = p_season
    ),
    how_far as (
      select e.manager_id,
             (select coalesce(max(m.playoff_round), 0) from matchups m
               where m.league_id = p_league_id and m.bracket = 'title'
                 and e.manager_id in (m.home_manager, m.away_manager)) as title_round,
             exists (select 1 from matchups m
                      where m.league_id = p_league_id and m.bracket = 'consolation'
                        and m.playoff_round >= 2
                        and e.manager_id in (m.home_manager, m.away_manager)) as cons_semi,
             (select count(*) from matchups m
               where m.league_id = p_league_id and m.bracket = 'consolation' and m.final
                 and postseason_winner(m, p_season) = e.manager_id) as cons_wins
        from everybody e
       where e.manager_id not in (
         select manager_id from season_finish
          where league_id = p_league_id and season = p_season and manager_id is not null)
    )
    select h.manager_id, mg.franchise
      from how_far h join managers mg on mg.id = h.manager_id
     order by case when h.title_round >= 2 then 1 when h.cons_semi then 2 else 3 end,
              h.title_round desc,
              h.cons_wins desc,
              postseason_seed(p_league_id, p_season, h.manager_id)
  loop
    select min(p) into v_place from generate_series(1, v_total) p
     where p not in (select place from season_finish where league_id = p_league_id and season = p_season);
    insert into season_finish (league_id, season, place, manager_id, franchise)
    values (p_league_id, p_season, v_place, v_row.manager_id, v_row.franchise);
  end loop;

  return v_total;
end;
$$;

revoke all on function record_season_finish(uuid, int) from public;
