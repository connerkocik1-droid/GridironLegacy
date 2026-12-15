-- A game for 3rd and a game for 7th.
--
-- 0076 dropped the game for third and never had one for seventh: the two
-- title semi-final losers took 3rd and 4th by seed, and the two consolation
-- semi-final losers 7th and 8th. The league wants them played. Both go in the
-- last week of the postseason, beside the final and the game for 5th:
--
--   * 3rd: the title bracket's semi-final losers (bracket 'place').
--   * 7th: the consolation's semi-final losers (bracket 'consolation').
--
-- record_season_finish already places the winner and loser of any game with a
-- for_place, so the finish needs nothing else; the by-seed fallback is left
-- for whoever a game did not place.
--
-- draw_postseason_week as 0076 left it, plus those two games.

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
  v_lost    uuid[];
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

      -- And the game for 7th, between its two semi-final losers.
      select array_agg(l.loser order by postseason_seed(p_league_id, p_season, l.loser)) into v_lost
        from (
          select case when postseason_winner(m, p_season) = m.home_manager
                      then m.away_manager else m.home_manager end as loser
            from matchups m
           where m.league_id = p_league_id and m.bracket = 'consolation'
             and m.playoff_round = 2 and m.for_place is null and m.final
        ) l;

      if coalesce(array_length(v_lost, 1), 0) = 2 then
        insert into matchups (league_id, week, home_manager, away_manager,
                              playoff, playoff_round, divisional, bracket, for_place)
        values (p_league_id, v_week, v_lost[1], v_lost[2], true, 3, false, 'consolation', v_top + 3);
        v_made := v_made + 1;
      end if;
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

  -- The game for 3rd: the title semi-final losers, in the week of the final.
  -- Any field, from week three on — a field small enough to reach its final
  -- in week two has 0072's placement game there already.
  if p_k >= 3 then
    select array_agg(l.loser order by postseason_seed(p_league_id, p_season, l.loser)) into v_lost
      from (
        select case when postseason_winner(m, p_season) = m.home_manager
                    then m.away_manager else m.home_manager end as loser
          from matchups m
         where m.league_id = p_league_id and m.bracket = 'title'
           and m.playoff_round = p_k - 1 and m.final
      ) l;

    select count(*) into v_alive from playoff_survivors(p_league_id, p_season);

    if coalesce(array_length(v_lost, 1), 0) = 2 and v_alive = 2
       and not exists (select 1 from matchups
                        where league_id = p_league_id and bracket = 'place'
                          and for_place = v_alive + 1 and week = v_week) then
      insert into matchups (league_id, week, home_manager, away_manager,
                            playoff, playoff_round, divisional, bracket, for_place)
      values (p_league_id, v_week, v_lost[1], v_lost[2], true, p_k, false, 'place', v_alive + 1);
      v_made := v_made + 1;
    end if;
  end if;

  return v_made;
end;
$$;

revoke all on function draw_postseason_week(uuid, int, int) from public;
