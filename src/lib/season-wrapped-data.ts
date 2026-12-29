/**
 * Season Wrapped, from the league's own tables.
 *
 * Shut until the season is over. The league writes every final place in one go
 * when its last game is graded (record_season_finish), so those rows are the
 * lock: there are none until the title game is final, and nothing here is
 * worked out, or sent to anybody, before there are.
 */
import { everyRow } from "./every-row";
import { firstNames } from "./first-names";
import { player } from "./roster";
import { isConfigured, serverClient } from "./supabase";
import { wrapSeason, type WrapInput, type WrapLine, type WrapSeason } from "./season-wrapped";

type Db = Awaited<ReturnType<typeof serverClient>>;

interface Line {
  name?: string;
  points?: number;
}

/** The rows a Wrapped is made from, as the database spells them. */
export interface WrapRows {
  /** In slot order, which is the league's last tiebreak. */
  managers: { id: string; name: string; franchise: string; division: string | null }[];
  matchups: {
    week: number;
    home_manager: string | null;
    away_manager: string | null;
    home_points: number | string;
    away_points: number | string;
    bracket: string | null;
    for_place: number | null;
    playoff: boolean;
    final: boolean;
    winner: string | null;
    home_starters: unknown;
    away_starters: unknown;
  }[];
  draft: { overall: number; round: number; manager_id: string | null; player_name: string | null }[];
  moves: { manager_id: string | null; kind: string; player_name: string; created_at: string }[];
  trades: { from_manager: string; to_manager: string; offer: unknown; executed_at: string | null; created_at: string }[];
  scores: { player_name: string; points: number | string }[];
  players: { name: string; position: string | null; team: string | null }[];
  picks: { round: number; origin_manager: string; manager_id: string }[];
  finish: { place: number; manager_id: string | null }[];
  field: number;
  /** The season's first kickoff. Weeks turn over on Tuesdays. */
  kickoff: string | null;
}

const WEEK = 7 * 24 * 3600 * 1000;

/** The Tuesday the season's first week opened on: weeks turn over then, once Monday night is in. */
function tuesdayBefore(kickoff: string) {
  const d = new Date(kickoff);
  const back = (d.getUTCDay() + 5) % 7;
  const tuesday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back, 8);
  return tuesday <= d.getTime() ? tuesday : tuesday - WEEK;
}

/** The rows, as the calculator reads them. Pure. */
export function wrapInput(rows: WrapRows): WrapInput | null {
  const champion = rows.finish.find((f) => f.place === 1)?.manager_id;
  const games = rows.matchups.filter((g) => g.final && g.home_manager && g.away_manager);
  const regularWeeks = rows.matchups.filter((g) => !g.playoff).reduce((max, g) => Math.max(max, g.week), 0);
  if (!champion || !games.length || !regularWeeks) return null;

  const start = rows.kickoff ? tuesdayBefore(rows.kickoff) : null;
  const weekOf = (at: string) => (start == null ? 1 : Math.max(1, Math.floor((Date.parse(at) - start) / WEEK) + 1));

  // Every player who scored, was drafted or was in a lineup, once.
  const total = new Map<string, number>();
  for (const s of rows.scores) total.set(s.player_name, (total.get(s.player_name) ?? 0) + Number(s.points));
  const listed = new Map(rows.players.map((p) => [p.name, p]));
  const names = new Set(total.keys());
  for (const d of rows.draft) if (d.player_name) names.add(d.player_name);
  const lines = (raw: unknown): Line[] => (Array.isArray(raw) ? (raw as Line[]) : []);
  for (const g of games) for (const l of [...lines(g.home_starters), ...lines(g.away_starters)]) if (l.name) names.add(l.name);
  const index = new Map([...names].map((n, i) => [n, i]));
  const lineup = (raw: unknown): WrapLine[] =>
    lines(raw).flatMap((l): WrapLine[] => {
      const i = l.name == null ? undefined : index.get(l.name);
      return i == null ? [] : [[i, Number(l.points ?? 0)]];
    });

  const ids = rows.managers.map((m) => m.id);
  const src: WrapInput["src"] = Object.fromEntries(ids.map((id) => [id, {}]));
  const traded: WrapInput["traded"] = Object.fromEntries(ids.map((id) => [id, []]));
  const came = (id: string | null, name: string, week: number, how: number) => {
    const i = index.get(name);
    if (id == null || i == null || !src[id]) return;
    (src[id][i] ??= []).push([week, how]);
  };

  for (const d of rows.draft) if (d.player_name) came(d.manager_id, d.player_name, 0, 0);
  const adds: Record<string, number> = {};
  for (const t of rows.moves) {
    if (t.kind !== "add" && t.kind !== "waiver") continue;
    came(t.manager_id, t.player_name, weekOf(t.created_at), 1);
    if (t.manager_id) adds[t.manager_id] = (adds[t.manager_id] ?? 0) + 1;
  }

  const made: Record<string, number> = {};
  const pair = new Map<string, [string, string, number]>();
  for (const t of rows.trades) {
    const week = weekOf(t.executed_at ?? t.created_at);
    const offer = (t.offer ?? {}) as { get?: unknown; give?: unknown };
    const men = (x: unknown) => (Array.isArray(x) ? x.filter((n): n is string => typeof n === "string") : []);
    for (const [to, from, list] of [
      [t.from_manager, t.to_manager, men(offer.get)],
      [t.to_manager, t.from_manager, men(offer.give)],
    ] as const)
      for (const n of list) {
        came(to, n, week, 2);
        const i = index.get(n);
        if (i != null) traded[from]?.push([i, week]);
      }
    for (const id of [t.from_manager, t.to_manager]) made[id] = (made[id] ?? 0) + 1;
    const [a, b] = [t.from_manager, t.to_manager].sort();
    const was = pair.get(a + b);
    if (was) was[2]++;
    else pair.set(a + b, [a, b, 1]);
  }
  for (const id of ids) {
    for (const l of Object.values(src[id])) l.sort((x, y) => x[0] - y[0]);
    traded[id].sort((x, y) => x[1] - y[1]);
  }

  const rounds = rows.picks.reduce((max, p) => Math.max(max, p.round), 0);
  const first = firstNames(rows.managers.map((m) => m.name));
  return {
    regularWeeks,
    field: rows.field,
    players: [...names].map((n) => [
      n,
      listed.get(n)?.position ?? player(n)?.p ?? "WR",
      listed.get(n)?.team ?? player(n)?.t ?? null,
      total.get(n) ?? 0,
    ]),
    teams: rows.managers.map((m, i) => ({
      id: m.id,
      name: first[i],
      fr: m.franchise,
      div: m.division ?? "",
      adds: adds[m.id] ?? 0,
      trades: made[m.id] ?? 0,
      p27: Array.from({ length: rounds }, (_, r) =>
        rows.picks
          .filter((p) => p.round === r + 1 && p.manager_id === m.id)
          .map((p) => p.origin_manager)
          .sort((a, b) => Number(b === m.id) - Number(a === m.id)),
      ),
      first: rows.picks.find((p) => p.round === 1 && p.origin_manager === m.id)?.manager_id ?? m.id,
    })),
    games: games.map((g) => [
      g.week,
      g.home_manager!,
      g.away_manager!,
      Number(g.home_points),
      Number(g.away_points),
      g.bracket ?? "title",
      g.for_place,
      lineup(g.home_starters),
      lineup(g.away_starters),
      g.winner,
    ]),
    draft: rows.draft.flatMap((d): WrapInput["draft"] =>
      d.player_name && d.manager_id ? [[d.overall, d.round, d.manager_id, index.get(d.player_name)!]] : [],
    ),
    src,
    traded,
    pairs: [...pair.values()].sort((a, b) => b[2] - a[2]),
    trades: rows.trades.length,
    places: Object.fromEntries(rows.finish.flatMap((f) => (f.manager_id ? [[f.manager_id, f.place]] : []))),
    champion,
  };
}

/** The season in play, and its final places once there are any. */
async function finished(db: Db, leagueId: string) {
  const { data: league } = await db.from("leagues").select("season, settings").eq("id", leagueId).maybeSingle();
  if (league?.season == null) return null;
  const { data } = await db
    .from("season_finish")
    .select("place, manager_id")
    .eq("league_id", leagueId)
    .eq("season", league.season)
    .order("place");
  if (!data?.length) return null;
  return {
    season: league.season as number,
    settings: league.settings as { playoffTeams?: number } | null,
    finish: data as WrapRows["finish"],
  };
}

/**
 * Whether Wrapped is open: the season's last game is graded. The season it
 * belongs to, or null while it is shut — and null when the database cannot
 * say, because early is the one way to get this wrong.
 */
export async function wrappedSeason(leagueId: string): Promise<number | null> {
  if (!isConfigured()) return null;
  try {
    return (await finished(await serverClient(), leagueId))?.season ?? null;
  } catch {
    return null;
  }
}

export interface Wrapped {
  year: number;
  season: WrapSeason;
  /** Position and team for every player a slide can name. */
  people: Record<string, [string, string | null]>;
}

/** Everybody's Wrapped, or null while it is shut. */
export async function loadWrapped(leagueId: string): Promise<Wrapped | null> {
  if (!isConfigured()) return null;
  const db = await serverClient();
  const over = await finished(db, leagueId);
  if (!over) return null;

  const [managers, matchups, draft, trades, picks, kickoff, moves, scores, players] = await Promise.all([
    db.from("managers").select("id, name, franchise, division").eq("league_id", leagueId).order("slot"),
    db
      .from("matchups")
      .select(
        "week, home_manager, away_manager, home_points, away_points, bracket, for_place, playoff, final, winner, home_starters, away_starters",
      )
      .eq("league_id", leagueId)
      .order("week"),
    db.from("draft_picks").select("overall, round, manager_id, player_name").eq("league_id", leagueId).order("overall"),
    db
      .from("trades")
      .select("from_manager, to_manager, offer, executed_at, created_at")
      .eq("league_id", leagueId)
      .eq("status", "executed"),
    db
      .from("draft_pick_assets")
      .select("round, origin_manager, manager_id")
      .eq("league_id", leagueId)
      .eq("season", over.season + 1),
    db.from("nfl_games").select("starts_at").eq("season", over.season).eq("week", 1).order("starts_at").limit(1).maybeSingle(),
    everyRow((from, to) =>
      db
        .from("transactions")
        .select("id, manager_id, kind, player_name, created_at")
        .eq("league_id", leagueId)
        .order("created_at")
        .order("id")
        .range(from, to),
    ),
    everyRow((from, to) =>
      db
        .from("player_scores")
        .select("week, player_name, points")
        .eq("league_id", leagueId)
        .order("week")
        .order("player_name")
        .range(from, to),
    ),
    everyRow((from, to) => db.from("nfl_players").select("name, position, team").order("name").range(from, to)),
  ]);

  const input = wrapInput({
    managers: managers.data ?? [],
    matchups: matchups.data ?? [],
    draft: draft.data ?? [],
    moves,
    trades: trades.data ?? [],
    scores,
    players,
    picks: picks.data ?? [],
    finish: over.finish,
    field: Number(over.settings?.playoffTeams ?? 6),
    kickoff: (kickoff.data?.starts_at as string | undefined) ?? null,
  });
  return input ? wrapped(over.season, input) : null;
}

/** The season worked out, with only the players it names sent along. */
export function wrapped(year: number, input: WrapInput): Wrapped {
  const season = wrapSeason(input);
  const named = new Set<string>(season.best.map((b) => b[1]));
  for (const m of season.m) {
    for (const p of [...m.top, ...m.best.top, ...m.nfl[2]]) named.add(p[0]);
  }
  return {
    year,
    season,
    people: Object.fromEntries(input.players.filter((p) => named.has(p[0])).map((p) => [p[0], [p[1], p[2]]])),
  };
}
