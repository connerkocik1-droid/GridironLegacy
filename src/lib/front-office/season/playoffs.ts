/**
 * The playoff bracket by era: 12 clubs through 2019 (two byes a
 * conference), 14 from 2020 (one bye). The higher seed hosts every game
 * before the Super Bowl, and the bracket reseeds each round: the best seed
 * left plays the worst seed left.
 */
import { eraFor } from "../eras";
import type { ScheduledGame } from "./schedule";
import type { Conf } from "./teams";

export type Round = "WC" | "DIV" | "CON" | "SB";
export const ROUNDS: Round[] = ["WC", "DIV", "CON", "SB"];

export interface PlayoffSeeds { AFC: string[]; NFC: string[] }

export interface PlayoffGameResult {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
}

/** Week number of each round: right after the regular season, with an off week before the Super Bowl. */
export function roundWeek(season: number, round: Round): number {
  const last = eraFor(season).regularSeasonGames + 1;
  return last + { WC: 1, DIV: 2, CON: 3, SB: 4 }[round];
}

const winner = (g: PlayoffGameResult) => (g.homeScore > g.awayScore ? g.home : g.away);

function game(season: number, round: Round, home: string, away: string, neutral = false): ScheduledGame {
  const week = roundWeek(season, round);
  return {
    id: `${season}_${week}_${away}_${home}`, season, week, type: round, home, away,
    neutral: neutral || undefined, roof: null, temp: null, wind: null,
  };
}

/** Clubs still alive in a conference, in seed order, after the rounds played. */
function alive(seeds: string[], played: PlayoffGameResult[]): string[] {
  const out = new Set<string>();
  for (const g of played) out.add(winner(g) === g.home ? g.away : g.home);
  return seeds.filter((t) => !out.has(t));
}

/**
 * The next round's games, given the seeds and every playoff result so far.
 * Returns an empty list once the Super Bowl has been played.
 */
export function nextRound(season: number, seeds: PlayoffSeeds, played: Array<PlayoffGameResult & { round: Round }>): { round: Round; games: ScheduledGame[] } | null {
  const done = new Set(played.map((g) => g.round));
  const round = ROUNDS.find((r) => !done.has(r));
  if (!round) return null;
  if (round === "SB") {
    const champs = (["AFC", "NFC"] as Conf[]).map((c) => alive(seeds[c], played)[0]);
    // The designated home team alternates by conference; there is no home field.
    const [home, away] = season % 2 ? champs : [champs[1], champs[0]];
    return { round, games: [game(season, "SB", home, away, true)] };
  }
  const games: ScheduledGame[] = [];
  for (const c of ["AFC", "NFC"] as Conf[]) {
    const left = alive(seeds[c], played);
    const byes = round === "WC" ? (seeds[c].length === 6 ? 2 : 1) : 0;
    const playing = left.slice(byes);
    for (let i = 0; i < playing.length / 2; i++) {
      games.push(game(season, round, playing[i], playing[playing.length - 1 - i]));
    }
  }
  return { round, games };
}

export const champion = (played: Array<PlayoffGameResult & { round: Round }>) => {
  const sb = played.find((g) => g.round === "SB");
  return sb ? winner(sb) : null;
};
