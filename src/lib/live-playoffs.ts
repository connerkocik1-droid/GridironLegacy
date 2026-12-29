import { slotsOf } from "@/data/league-sim";
import { bestBallOdds, bestTotal, pointsNeeded, stillToPlay, type OddsPlayer } from "./best-ball-odds";
import { tdStats, type MomentReading } from "./big-moments";
import { expected, positionOf, type Averages, type Score } from "./matchup";
import type { TeamGame } from "./nfl-week";
import { recentAverages } from "./recent-form";
import { player, type LeagueShape } from "./roster";
import { scoringOf } from "./scoring-format";
import type { serverClient } from "./supabase";

type Db = Awaited<ReturnType<typeof serverClient>>;

/** One man on an active roster, and where his week has got to. */
export interface LivePlayer extends OddsPlayer {
  name: string;
  team: string;
  /** Questionable, out: what the injury report says, or null. */
  status: string | null;
  startsAt: string | null;
  stats: MomentReading["stats"];
}

export interface LiveSide {
  points: number;
  left: Pick<LivePlayer, "name" | "position" | "team" | "points" | "projected" | "state" | "status" | "startsAt">[];
}

export interface LiveGame {
  home: LiveSide;
  away: LiveSide;
  /** The home side's chance, 0 to 1. */
  homeWins: number;
  /** What the side behind needs, when it comes down to one man. */
  need: { name: string; points: number } | null;
}

/**
 * Everybody on these rosters who can score this week, with what he has, what
 * he is expected to get and whether he is done. Injured reserve is left out by
 * the caller, the way it is left out of the lineup.
 *
 * A man with no game this week is finished. When the week's fixtures are not
 * known at all nobody is, for the reason /api/matchup gives: not knowing
 * whether a game has been played is not the same as knowing it has.
 */
export function livePlayers(
  names: string[],
  week: {
    scores: Map<string, Score>;
    averages?: Averages;
    games: Record<string, TeamGame>;
    injuries?: Map<string, string>;
    league: LeagueShape | null;
  },
): LivePlayer[] {
  const known = Object.keys(week.games).length > 0;
  const format = scoringOf(week.league);
  // In name order, so both pages play a game out from the same list.
  return [...names].sort().map((name) => {
    const score = week.scores.get(name);
    const team = player(name)?.t ?? "";
    const game = week.games[team];
    const status = week.injuries?.get(name) ?? null;
    return {
      name,
      team,
      position: positionOf(name, week.scores),
      points: score?.points ?? 0,
      projected: expected(name, format, week.averages),
      state: known ? (game?.state ?? "post") : "pre",
      left: game?.left ?? null,
      startsAt: game?.startsAt ?? null,
      status,
      out: status === "out" || status === "ir" || status === "suspended",
      stats: tdStats(score?.line as Record<string, unknown> | undefined),
    };
  });
}

/** One game as it stands: both best-ball totals, the odds, and what it would take. */
export function liveGame(home: LivePlayer[], away: LivePlayer[], league: LeagueShape | null): LiveGame {
  const slots = slotsOf(league ?? undefined);
  const side = (players: LivePlayer[]): LiveSide => ({
    points: Math.round(bestTotal(players, slots) * 100) / 100,
    left: players
      .filter(stillToPlay)
      .sort((a, b) => b.projected - a.projected)
      .map(({ name, position, team, points, projected, state, status, startsAt }) => ({ name, position, team, points, projected, state, status, startsAt })),
  });
  const [h, a] = [side(home), side(away)];
  const [behind, theirs, target] = h.points < a.points ? [home, h, a.points] : [away, a, h.points];
  const who = theirs.left.length === 1 ? behind.find((p) => p.name === theirs.left[0].name) : undefined;
  const needed = who ? pointsNeeded(behind, who, target, slots) : null;
  return { home: h, away: a, homeWins: bestBallOdds(home, away, slots), need: who && needed != null ? { name: who.name, points: needed } : null };
}

/** The live state of a week's games, one read of the week for all of them. Keyed by the game's id. */
export async function liveGames(
  db: Db,
  leagueId: string,
  week: number,
  games: { id: string; home: string; away: string }[],
  league: LeagueShape | null,
  nfl: Record<string, TeamGame>,
): Promise<Map<string, LiveGame>> {
  if (!games.length) return new Map();
  const { data: slots } = await db
    .from("roster_slots")
    .select("player_name, manager_id, lineup_slot")
    .eq("league_id", leagueId)
    .in("manager_id", games.flatMap((g) => [g.home, g.away]));
  const active = (slots ?? []).filter((s) => s.lineup_slot !== "IR");
  const names = active.map((s) => s.player_name as string);

  // Only a man still to play needs a projection, and it is his last five starts
  // however far back they go — the same number /api/matchup works from, so the
  // two pages give a game the same odds. Read a page at a time: before the
  // first kickoff that is every man on ten rosters, all season.
  const waiting = names.filter((n) => (nfl[player(n)?.t ?? ""]?.state ?? "post") !== "post");
  const history = async () => {
    const rows: { player_name: string; week: number; points: number }[] = [];
    for (let from = 0; waiting.length && from < 5000; from += 1000) {
      const { data } = await db
        .from("player_scores")
        .select("player_name, week, points")
        .eq("league_id", leagueId)
        .lt("week", week)
        .in("player_name", waiting)
        .order("week", { ascending: false })
        .order("player_name")
        .range(from, from + 999);
      rows.push(...((data ?? []) as typeof rows));
      if ((data ?? []).length < 1000) break;
    }
    return rows;
  };
  const [{ data: scoreRows }, past, { data: hurt }] = await Promise.all([
    db.from("player_scores").select("player_name, points, stat_line, stats").eq("league_id", leagueId).eq("week", week).in("player_name", names),
    history(),
    db.from("nfl_players").select("name, injury_status").in("name", names).not("injury_status", "is", null),
  ]);

  const context = {
    scores: new Map<string, Score>(
      (scoreRows ?? []).map((r) => [r.player_name, { points: Number(r.points), statLine: r.stat_line ?? "", line: r.stats ?? undefined }]),
    ),
    averages: recentAverages(past, week),
    games: nfl,
    injuries: new Map((hurt ?? []).map((r) => [r.name as string, r.injury_status as string])),
    league,
  };
  const roster = (id: string) => livePlayers(active.filter((s) => s.manager_id === id).map((s) => s.player_name as string), context);
  return new Map(games.map((g) => [g.id, liveGame(roster(g.home), roster(g.away), league)]));
}
