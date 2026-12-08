#!/usr/bin/env bash
#
# Runs the database rule tests against a throwaway Postgres.
#
# The rules that keep a league consistent — a player drafted once, a trade that
# either fully applies or not at all, a franchise nobody can delete out from
# under its owner — live in SQL, so they are tested in SQL.
#
#   ./scripts/test-db.sh
#
# Needs a local Postgres install (the `postgres` user and initdb/pg_ctl). It
# creates a cluster under a temporary directory and removes it afterwards.

set -euo pipefail

PGBIN=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}
PORT=${PGPORT:-5433}
DATA=$(mktemp -d)
SOCK=$(mktemp -d)
ROOT=$(cd "$(dirname "$0")/.." && pwd)

if [ ! -x "$PGBIN/initdb" ]; then
  echo "Could not find initdb. Set PGBIN to your Postgres bin directory." >&2
  exit 1
fi

cleanup() {
  su postgres -c "$PGBIN/pg_ctl -D $DATA stop -m immediate" >/dev/null 2>&1 || true
  rm -rf "$DATA" "$SOCK"
}
trap cleanup EXIT

# initdb insists on owning its data directory; the socket directory only has
# to be writable by the server and readable by psql.
chown postgres "$DATA" 2>/dev/null || true
chmod 777 "$SOCK"

su postgres -c "$PGBIN/initdb -D $DATA -U postgres --auth=trust" >/dev/null

# Listen on the socket only. Nothing outside this script needs to reach the
# cluster, and it keeps the run from colliding with anything on the port.
if ! su postgres -c \
  "$PGBIN/pg_ctl -D $DATA -o '-p $PORT -k $SOCK -c listen_addresses=' -l $DATA/log start" >/dev/null; then
  echo "Postgres did not start:" >&2
  cat "$DATA/log" >&2 || true
  exit 1
fi

for _ in $(seq 1 20); do
  psql -h "$SOCK" -p "$PORT" -U postgres -c 'select 1' >/dev/null 2>&1 && break
  sleep 0.5
done

psql() { command psql -h "$SOCK" -p "$PORT" -U postgres -d postgres "$@"; }
bundle_psql() { command psql -h "$SOCK" -p "$PORT" -U postgres -d bundle "$@"; }

# Stand-ins for what Supabase provides, so the migrations run unmodified.
psql -q -v ON_ERROR_STOP=1 <<'SQL'
create schema if not exists auth;
create table auth.users (id uuid primary key default gen_random_uuid());
create role authenticated;
create role anon;
create role service_role bypassrls;

-- The tests set test.uid to choose who is signed in.
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid;
$$;

-- Supabase lets the authenticated role reach auth.uid(); without mirroring
-- that, any check running as that role fails on the schema rather than on the
-- rule it is meant to be testing.
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;

create publication supabase_realtime;

-- What a Supabase project grants before any migration runs. Every table,
-- function and sequence created in public is granted to anon, authenticated
-- and service_role by name, not only through PUBLIC. Without this the tests
-- run against a database stricter than the real one: until 0078, every
-- `revoke all on function f from public` passed here and closed nothing in
-- production, because the named grants were still there.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- Vault and pg_net, as far as private.call_cron_route needs them.
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
create schema net;
create table net.calls (url text, headers jsonb);
create function net.http_get(url text, headers jsonb, timeout_milliseconds int)
returns bigint language sql as $$
  insert into net.calls values (url, headers);
  select 1::bigint;
$$;
SQL

for migration in "$ROOT"/supabase/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 -f "$migration"
done

# The file that actually reaches production.
#
# The loop above applies each migration on its own, at the top level, which is
# not how any of this is ever run for real: all-migrations.sql wraps every
# migration in a PL/pgSQL block, and statements that are perfectly good at the
# top level are not always good inside one. A bare `select f();` is the example
# that got through — valid above, "query has no destination for result data"
# below, and nothing here would have known until it was pasted into the
# Supabase editor.
#
# So the bundle is run too, on a database of its own, and run twice: it is
# advertised as safe to re-run and that claim should cost something to break.
echo "checking supabase/all-migrations.sql runs, twice…"
psql -q -v ON_ERROR_STOP=1 -c 'create database bundle' >/dev/null

# Roles are cluster-wide rather than per-database, so the ones the rule tests
# created already exist by the time this runs.
bundle_psql -q -v ON_ERROR_STOP=1 <<'SQL'
create schema if not exists auth;
create table auth.users (id uuid primary key default gen_random_uuid());
do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
end
$roles$;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
create publication supabase_realtime;
SQL

for pass in first second; do
  if ! bundle_psql -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/all-migrations.sql"         > "$DATA/bundle.log" 2>&1; then
    echo "all-migrations.sql failed on the $pass run:" >&2
    grep -v '^NOTICE' "$DATA/bundle.log" | tail -20 >&2
    exit 1
  fi
done

# The claim window (0061's weekday; since 0068, the 24 hours after a week is
# locked) is real time on a real clock. Every league these
# tests build before that migration existed would otherwise refuse free-agent
# adds whenever the suite happens to run on the claim day — thirty-seven checks
# failed on a Tuesday for that reason alone, and passed again on the Wednesday.
# So a league that says nothing about a claim day gets none; the checks that
# are about the claim day set one explicitly, relative to today.
psql -q -v ON_ERROR_STOP=1 <<'SQL'
create or replace function test_no_claim_day() returns trigger language plpgsql as $$
begin
  if not (new.settings ? 'waiverDay') then
    new.settings := new.settings || '{"waiverDay": -1}'::jsonb;
  end if;
  return new;
end;
$$;
create trigger test_no_claim_day before insert on leagues
  for each row execute function test_no_claim_day();
SQL

OUTPUT=$(psql -q -f "$ROOT/supabase/tests/rules.sql" 2>&1)
# The forgery checks run as the authenticated role, which cannot be switched
# from inside a function, so they are a separate script rather than a section.
OUTPUT="$OUTPUT
$(psql -q -f "$ROOT/supabase/tests/forgery.sql" 2>&1)"
echo "$OUTPUT"

FAILED=$(echo "$OUTPUT" | grep -c '^FAIL' || true)
PASSED=$(echo "$OUTPUT" | grep -c '^PASS' || true)

echo "$PASSED passed, $FAILED failed"
[ "$FAILED" -eq 0 ]
