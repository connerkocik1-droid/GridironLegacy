-- Push notifications that arrive.
--
-- 0049 and 0050 built the queue, and nothing in it was ever sent. The sender
-- needs a signing key nobody had made, the jobs that call it need a secret
-- nobody had put in Vault, and both were left as errands for a person. So
-- this makes the pieces that were missing here, where they are used:
--
--   the jobs' secret, made by the database and never shown to anybody;
--   a place for the app to keep the signing key it makes for itself.
--
-- It also says the things a manager most wants to be told and never was — an
-- offer to answer, a claim settled, his turn to pick — and says them when they
-- happen rather than at the next ten-minute run.

-- --------------------------------------------------------- the jobs' secret ---

-- What pg_cron sends the app to prove it is the league's own database calling.
-- Made once, inside the database. One that is already there is left alone.
do $secret$
begin
  if to_regprocedure('vault.create_secret(text,text,text,uuid)') is null then
    raise notice 'Vault is not available; the frequent jobs have no secret to send';
    return;
  end if;
  if not exists (select 1 from vault.secrets where name = 'pylon_cron_secret') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'pylon_cron_secret',
      'What the scheduled jobs send the app. Made by migration 0082.');
  end if;
end
$secret$;

/**
 * Is this the secret the scheduled jobs send?
 *
 * The app asks rather than holding a copy, so there is nothing to keep in
 * step. Compared as hashes, so how long it takes says nothing about how much
 * of a guess was right. The service key only: a yes or no to anybody else
 * would be a place to guess.
 */
create or replace function is_cron_secret(p_secret text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null then return false; end if;
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'pylon_cron_secret' limit 1;
  if v_secret is null or p_secret is null then return false; end if;
  return sha256(convert_to(v_secret, 'UTF8')) = sha256(convert_to(p_secret, 'UTF8'));
end;
$$;

revoke all on function is_cron_secret(text) from public, anon, authenticated;
grant execute on function is_cron_secret(text) to service_role;

-- --------------------------------------------------------- the signing key ---

/**
 * The pair the app signs its notifications with.
 *
 * One row, ever. Every phone signs up against the public half, so a second
 * pair would quietly cut off everybody who had already said yes. In the
 * private schema, which no browser key can reach.
 */
create table if not exists private.push_keys (
  only_one    boolean primary key default true check (only_one),
  public_key  text not null,
  private_key text not null,
  created_at  timestamptz not null default now()
);
revoke all on private.push_keys from public, anon, authenticated;

/**
 * The pair, keeping the one offered if there is none yet. Whoever asks gets
 * the pair that was kept, so two servers starting at once agree on it.
 */
create or replace function push_keys(p_public text default null, p_private text default null)
returns table (public_key text, private_key text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_public is not null and p_private is not null then
    insert into private.push_keys (public_key, private_key)
    values (p_public, p_private) on conflict (only_one) do nothing;
  end if;
  return query select k.public_key, k.private_key from private.push_keys k;
end;
$$;

revoke all on function push_keys(text, text) from public, anon, authenticated;
grant execute on function push_keys(text, text) to service_role;

-- ------------------------------------------------------- what they can want ---

alter table managers add column if not exists push_trades boolean not null default false;
alter table managers add column if not exists push_moves  boolean not null default false;
alter table managers add column if not exists push_draft  boolean not null default false;

grant select (push_trades, push_moves, push_draft) on managers to authenticated, anon;
grant update (push_trades, push_moves, push_draft) on managers to authenticated;

alter table push_outbox drop constraint if exists push_outbox_kind_check;
alter table push_outbox add constraint push_outbox_kind_check
  check (kind in ('scores', 'recap', 'injuries', 'projections', 'trades', 'moves', 'draft'));

create or replace function enqueue_push(
  p_manager_id uuid,
  p_kind       text,
  p_title      text,
  p_body       text,
  p_href       text,
  p_dedupe     text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_m     managers;
  v_wants boolean;
begin
  select * into v_m from managers where id = p_manager_id;
  if v_m.id is null then return false; end if;

  v_wants := case p_kind
    when 'scores'      then v_m.push_scores
    when 'recap'       then v_m.push_recap
    when 'injuries'    then v_m.push_injuries
    when 'projections' then v_m.push_projections
    when 'trades'      then v_m.push_trades
    when 'moves'       then v_m.push_moves
    when 'draft'       then v_m.push_draft
    else false
  end;

  if not v_wants then return false; end if;

  -- No device, nothing to queue. A row nobody can be sent would sit in the
  -- outbox forever being claimed and released.
  if not exists (select 1 from push_subscriptions where manager_id = p_manager_id) then
    return false;
  end if;

  insert into push_outbox (league_id, manager_id, kind, title, body, href, dedupe)
  values (v_m.league_id, p_manager_id, p_kind, p_title, p_body, p_href, p_dedupe)
      on conflict (manager_id, dedupe) do nothing;

  return found;
end;
$$;

revoke all on function enqueue_push(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function enqueue_push(uuid, text, text, text, text, text) to service_role;

-- ------------------------------------------------------- the bell, out loud ---

/**
 * Everything the bell says, the phone says too.
 *
 * On the notice rather than in the dozen places that write one, so a trade, a
 * claim or a pick announced in the app cannot forget the phone. A phone that
 * cannot be told never undoes the trade it was about.
 */
create or replace function push_a_notice()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform enqueue_push(
    new.manager_id,
    case new.kind when 'trade' then 'trades' when 'draft' then 'draft' else 'moves' end,
    case new.kind when 'trade' then 'Trade' when 'draft' then 'Your pick' when 'waiver' then 'Waivers' else 'Your league' end,
    new.body, coalesce(new.href, '/'), 'notice:' || new.id);
  return new;
exception when others then
  raise warning 'could not push a notice: %', sqlerrm;
  return new;
end;
$$;

revoke all on function push_a_notice() from public, anon, authenticated;

drop trigger if exists notices_push on notices;
create trigger notices_push after insert on notices
  for each row execute function push_a_notice();

-- ------------------------------------------------------------------ now ---

/**
 * Sends the queue as soon as something is in it.
 *
 * The request goes out when the transaction commits, once however many
 * messages it wrote. The ten-minute run is still there for whatever a push
 * service turned away, and for what waited for morning.
 */
create or replace function push_the_queue()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from fresh) then return null; end if;
  if current_setting('pylon.push_called', true) = 'yes' then return null; end if;
  perform set_config('pylon.push_called', 'yes', true);
  perform private.call_cron_route('/api/cron/push', '*/10 * * * *');
  return null;
exception when others then
  -- The ten-minute run will send it.
  return null;
end;
$$;

revoke all on function push_the_queue() from public, anon, authenticated;

drop trigger if exists push_outbox_now on push_outbox;
create trigger push_outbox_now after insert on push_outbox
  referencing new table as fresh
  for each statement execute function push_the_queue();

/**
 * Does this wait for morning?
 *
 * Waivers run at two in the morning and the injury report is read before that.
 * Between eleven and eight, Central, only a game being played and a draft
 * clock running are worth a phone lighting up.
 */
create or replace function push_waits(p_kind text, p_at timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_kind not in ('scores', 'draft')
     and extract(hour from p_at at time zone 'America/Chicago') not between 8 and 22;
$$;

revoke all on function push_waits(text, timestamptz) from public, anon, authenticated;

create or replace function claim_push(p_limit int default 40)
returns table (
  id         uuid,
  endpoint   text,
  p256dh     text,
  auth       text,
  kind       text,
  title      text,
  body       text,
  href       text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with claimed as (
    update push_outbox o
       set claimed_at = now()
     where o.id in (
       select q.id from push_outbox q
        where q.claimed_at is null
          -- A notification nobody has sent within the day is not news any
          -- more; a score from last Sunday buzzing on Wednesday is worse than
          -- no score at all.
          and q.created_at > now() - interval '1 day'
          and not push_waits(q.kind)
        order by q.created_at
        limit greatest(1, least(200, coalesce(p_limit, 40)))
        for update skip locked
     )
    returning o.id, o.manager_id, o.kind, o.title, o.body, o.href
  )
  select c.id, s.endpoint, s.p256dh, s.auth, c.kind, c.title, c.body, c.href
    from claimed c
    join push_subscriptions s on s.manager_id = c.manager_id
   -- Five refusals in a row is a device that is gone in every way but the
   -- row. It stops being tried, and comes back the moment it re-subscribes.
   where s.failures < 5;
end;
$$;

revoke all on function claim_push(int) from public, anon, authenticated;
grant execute on function claim_push(int) to service_role;

-- ------------------------------------------------------- only what is news ---

/**
 * How the week finished, and that Season Wrapped is open.
 *
 * Only within a few days of the week's last kickoff. This is asked every few
 * minutes all year, and the week it is asked about stops moving in January:
 * without that, a manager who signed up in March would be told how December
 * went, and everybody else would be told again each time the queue was swept.
 */
create or replace function push_recap_news(p_league_id uuid, p_week int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_m      record;
  v_season int;
  v_last   timestamptz;
  v_queued int := 0;
begin
  select season into v_season from leagues where id = p_league_id;
  select max(starts_at) into v_last from nfl_games
   where season = v_season and week = p_week and season_type = 2;
  if v_last < now() - interval '4 days' then return 0; end if;

  for v_m in
    select m.home_manager, m.away_manager, m.home_points, m.away_points,
           m.winner, m.is_tie,
           h.franchise as home_name, a.franchise as away_name
      from matchups m
      join managers h on h.id = m.home_manager
      join managers a on a.id = m.away_manager
     where m.league_id = p_league_id
       and m.week = p_week
       and m.final
  loop
    if enqueue_push(v_m.home_manager, 'recap',
         format('Week %s: %s', p_week,
           case when v_m.is_tie then 'a draw'
                when v_m.winner = v_m.home_manager then 'won'
                else 'lost' end),
         format('%s %s, %s %s.', v_m.home_name, round(v_m.home_points, 1),
                                 v_m.away_name, round(v_m.away_points, 1)),
         format('/matchup?week=%s', p_week),
         format('recap:w%s', p_week))
    then v_queued := v_queued + 1; end if;

    if enqueue_push(v_m.away_manager, 'recap',
         format('Week %s: %s', p_week,
           case when v_m.is_tie then 'a draw'
                when v_m.winner = v_m.away_manager then 'won'
                else 'lost' end),
         format('%s %s, %s %s.', v_m.away_name, round(v_m.away_points, 1),
                                 v_m.home_name, round(v_m.home_points, 1)),
         format('/matchup?week=%s', p_week),
         format('recap:w%s', p_week))
    then v_queued := v_queued + 1; end if;
  end loop;

  -- The season has a finishing order the moment its title game is graded,
  -- which is also what opens Season Wrapped.
  if exists (select 1 from season_finish f where f.league_id = p_league_id and f.season = v_season) then
    for v_m in select id from managers where league_id = p_league_id loop
      if enqueue_push(v_m.id, 'recap',
           format('Your %s Season Wrapped is ready', v_season),
           'The title game is final. See how your season went.',
           '/wrapped', format('wrapped:%s', v_season))
      then v_queued := v_queued + 1; end if;
    end loop;
  end if;

  return v_queued;
end;
$$;

revoke all on function push_recap_news(uuid, int) from public, anon, authenticated;
grant execute on function push_recap_news(uuid, int) to service_role;

-- When a player's designation last changed. injury_synced_at moves every time
-- the report rewords its sentence about him, which is most days.
alter table nfl_players add column if not exists injury_since timestamptz;

create or replace function mark_injury_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.injury_status is distinct from old.injury_status then new.injury_since := now(); end if;
  return new;
end;
$$;

revoke all on function mark_injury_change() from public, anon, authenticated;

drop trigger if exists nfl_players_injury_since on nfl_players;
create trigger nfl_players_injury_since before update on nfl_players
  for each row execute function mark_injury_change();

/**
 * Somebody on your roster is hurt, and it is new.
 *
 * The designation is in the key, so a man out for three weeks is announced
 * once, and only on the day and a half after it changed: without that, turning
 * this on would set off a message for everybody who was already hurt.
 */
create or replace function push_injury_news(p_league_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_p      record;
  v_queued int := 0;
begin
  for v_p in
    select r.manager_id, r.player_name, p.injury_status, p.injury_detail
      from roster_slots r
      join nfl_players p on p.name = r.player_name
     where r.league_id = p_league_id
       and p.injury_status in ('out', 'doubtful', 'ir', 'suspended')
       and p.injury_since > now() - interval '36 hours'
       -- Already stashed is already known. The manager put him there.
       and r.lineup_slot <> 'IR'
  loop
    if enqueue_push(v_p.manager_id, 'injuries',
         v_p.player_name,
         case v_p.injury_status
           when 'out'       then 'Out'
           when 'doubtful'  then 'Doubtful'
           when 'ir'        then 'On injured reserve'
           when 'suspended' then 'Suspended'
           else initcap(v_p.injury_status)
         end
         -- The report gives a body part, a sentence, or the designation again.
         || case
              when coalesce(v_p.injury_detail, '') = '' or lower(v_p.injury_detail) = v_p.injury_status then '.'
              when v_p.injury_detail like '%.' then '. ' || left(v_p.injury_detail, 200)
              else ', ' || lower(v_p.injury_detail) || '.'
            end,
         '/my-team',
         format('injury:%s:%s', v_p.player_name, v_p.injury_status))
    then v_queued := v_queued + 1; end if;
  end loop;

  return v_queued;
end;
$$;

revoke all on function push_injury_news(uuid) from public, anon, authenticated;
grant execute on function push_injury_news(uuid) to service_role;
