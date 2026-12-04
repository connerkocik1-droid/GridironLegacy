/**
 * A made-up league for Front Office tests: 32 clubs of 53 under the codes of
 * the season asked for, 400 free agents, and whatever schedule is passed in.
 * Ratings, ages and contracts are drawn from the seed, so a test can make
 * the same league twice.
 */
import results from "./front-office-results.json" with { type: "json" };
import type { BundleGame, BundlePlayer, SeasonBundle } from "../../front-office/bundle";
import { seeded, gauss } from "../../front-office/rng";
import { allTeams } from "../../front-office/season/teams";
import { simpleContract } from "../../front-office/league/roster";
import { POSITIONS, type Pos } from "../../front-office/types";

type Row = [string, number, string, string, number, number];
export const realGames = (season: string, type?: string) =>
  ((results.games as Record<string, Row[]>)[season]).filter((g) => !type || g[0] === type);

const DEPTH: Array<[Pos, number]> = [
  ["QB", 2], ["RB", 4], ["WR", 7], ["TE", 3], ["OT", 4], ["IOL", 6], ["EDGE", 5], ["DT", 5],
  ["LB", 5], ["CB", 6], ["S", 4], ["K", 1], ["P", 1],
];

export function syntheticBundle(season: number, schedule: BundleGame[], seed: number): SeasonBundle {
  const rng = seeded(seed);
  const players: BundlePlayer[] = [];
  let id = 0;
  const make = (team: string | null, pos: Pos, ovr: number): BundlePlayer => {
    const age = 22 + Math.floor(rng() * 10);
    const years = 1 + Math.floor(rng() * 4);
    const first = season - Math.floor(rng() * years);
    return {
      id: `T-${id++}`, name: `Player ${id}`, pos, born: `${season - age}-03-01`, team,
      status: team ? "ACT" : "FA", ovr, pot: Math.max(ovr, Math.min(99, ovr + Math.round(rng() * 8))),
      confidence: 1, attrs: {}, archetype: "", exp: Math.max(0, age - 22), pick: null, draftYear: null, college: null,
      contract: team ? simpleContract(first, years, 900 + Math.round(rng() * 4000)) : null, capHitActual: null,
    };
  };
  const teams = allTeams(season);
  for (const t of teams) {
    const quality = 64 + gauss(rng) * 4;
    for (const [pos, n] of DEPTH) {
      for (let i = 0; i < n; i++) {
        players.push(make(t, pos, Math.round(Math.max(45, Math.min(95, quality + 8 - i * 4 + gauss(rng) * 3)))));
      }
    }
  }
  for (let i = 0; i < 400; i++) players.push(make(null, POSITIONS[i % POSITIONS.length], 50 + Math.round(rng() * 12)));
  return {
    version: 1, season, week: 1, builtAt: "test", sources: [], notes: [],
    teams: teams.map((abbr) => ({ abbr, headCoach: null })), players, schedule,
  };
}

export const bundleGames = (season: string): BundleGame[] => realGames(season).map((g) => ({
  id: `${season}_${g[1]}_${g[2]}_${g[3]}`, week: g[1], type: g[0] as BundleGame["type"], date: "",
  away: g[2], home: g[3], awayScore: null, homeScore: null, roof: null, surface: null, temp: null, wind: null,
}));

