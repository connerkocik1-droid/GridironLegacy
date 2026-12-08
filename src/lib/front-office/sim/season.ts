/**
 * Sim a regular season on a bundle's real rosters and schedule.
 *
 * Phase 2 uses this for calibration: every team dresses its best players at
 * each position all year (injuries, depth changes and transactions arrive
 * with the season loop in Phase 3).
 */
import type { SeasonBundle } from "../bundle";
import { seeded, type Rng } from "../rng";
import { simGame, type GameResult, type PlayerLine, type TeamStats } from "./game";
import { buildLineup, leagueNorms, type Lineup, type Units } from "./team";

export interface SeasonResult {
  season: number;
  games: GameResult[];
  /** Regular-season wins per team, ties as half. */
  wins: Record<string, number>;
  teamStats: Record<string, TeamStats>;
  players: Record<string, PlayerLine>;
  /** Milliseconds the sim took. */
  ms: number;
}

export function lineupsFor(bundle: SeasonBundle): { lineups: Record<string, Lineup>; norms: Units } {
  const lineups: Record<string, Lineup> = {};
  for (const t of bundle.teams) {
    const active = bundle.players.filter((p) => p.team === t.abbr && p.status === "ACT");
    lineups[t.abbr] = buildLineup(t.abbr, active);
  }
  return { lineups, norms: leagueNorms(Object.values(lineups)) };
}

function addStats(into: TeamStats, s: TeamStats) {
  for (const key of Object.keys(s) as Array<keyof TeamStats>) {
    const v = s[key];
    if (Array.isArray(v)) {
      const arr = into[key] as number[];
      v.forEach((x, i) => { arr[i] += x; });
    } else (into[key] as number) += v as number;
  }
}

function addLine(into: PlayerLine, l: PlayerLine) {
  for (const key of Object.keys(l) as Array<keyof PlayerLine>) {
    if (key !== "team") (into[key] as number) += l[key] as number;
  }
}

export function simSeason(bundle: SeasonBundle, seed: number | Rng): SeasonResult {
  const t0 = Date.now();
  const rng = typeof seed === "function" ? seed : seeded(seed);
  const { lineups, norms } = lineupsFor(bundle);
  const games: GameResult[] = [];
  const wins: Record<string, number> = {};
  const teamStats: Record<string, TeamStats> = {};
  const players: Record<string, PlayerLine> = {};
  for (const t of bundle.teams) wins[t.abbr] = 0;
  for (const g of bundle.schedule) {
    if (g.type !== "REG" || !lineups[g.home] || !lineups[g.away]) continue;
    const r = simGame({
      season: bundle.season, home: lineups[g.home], away: lineups[g.away], norms,
      roof: g.roof, temp: g.temp, wind: g.wind,
    }, rng);
    games.push(r);
    if (r.homeScore > r.awayScore) wins[r.home]++;
    else if (r.awayScore > r.homeScore) wins[r.away]++;
    else { wins[r.home] += 0.5; wins[r.away] += 0.5; }
    [r.home, r.away].forEach((abbr, i) => {
      if (!teamStats[abbr]) teamStats[abbr] = JSON.parse(JSON.stringify(r.stats[i]));
      else addStats(teamStats[abbr], r.stats[i]);
    });
    for (const [id, l] of Object.entries(r.players)) {
      if (!players[id]) players[id] = { ...l };
      else addLine(players[id], l);
    }
  }
  return { season: bundle.season, games, wins, teamStats, players, ms: Date.now() - t0 };
}
