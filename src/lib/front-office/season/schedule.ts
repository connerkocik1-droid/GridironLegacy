/**
 * Build a regular season by the league's scheduling formula.
 *
 * Every club plays:
 *  - its three division rivals twice (6 games);
 *  - all four clubs of one other division in its conference, on a
 *    three-year rotation (4);
 *  - all four clubs of one division in the other conference, on a four-year
 *    rotation (4);
 *  - the clubs that finished in the same place last season in the two
 *    remaining divisions of its conference (2);
 *  - from 2021, a 17th game against the same-place club of the other
 *    conference's division it met two years earlier, hosted by the AFC in
 *    odd seasons and the NFC in even ones.
 *
 * The rotations are the league's real ones, read off every schedule from 2012
 * to 2026, so a generated season pairs the same divisions the NFL did or
 * will. Weeks are then filled with one bye per club between weeks 5 and 14
 * and division games only in the last week, as the league has done since
 * 2010. Real seasons in a bundle keep their real schedule; this runs for every
 * season after the start.
 */
import { eraFor } from "../eras";
import type { Rng } from "../rng";
import { DIV_NAMES, divisionTeams, type Conf, type DivName } from "./teams";

export interface ScheduledGame {
  id: string;
  season: number;
  week: number;
  type: "REG" | "WC" | "DIV" | "CON" | "SB";
  home: string;
  away: string;
  /** Super Bowl and international games: no home field. */
  neutral?: boolean;
  roof: string | null;
  temp: number | null;
  wind: number | null;
}

/** In-conference pairings by (season - 2012) % 3, as division indexes E=0 N=1 S=2 W=3. */
const INTRA: Array<Array<[number, number]>> = [
  [[0, 2], [1, 3]],
  [[0, 1], [2, 3]],
  [[0, 3], [1, 2]],
];

/** For each AFC division, the NFC division it meets, by (season - 2012) % 4. */
const INTER: number[][] = [
  [3, 0, 1, 2],
  [2, 1, 3, 0],
  [1, 2, 0, 3],
  [0, 3, 2, 1],
];

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Finish place in the division, 1 to 4, for every club. */
export type Places = Record<string, number>;

interface Pairing { home: string; away: string; division: boolean }

/** The season's 272 (or 256) matchups, with home and away set. */
export function seasonMatchups(season: number, places: Places): Pairing[] {
  const era = eraFor(season);
  const games: Pairing[] = [];
  const div = (c: Conf, d: number) => divisionTeams(c, DIV_NAMES[d] as DivName, season);
  const byPlace = (c: Conf, d: number, place: number) => {
    const teams = div(c, d);
    const t = teams.find((x) => places[x] === place);
    if (!t) throw new Error(`no club finished ${place} in ${c} ${DIV_NAMES[d]}`);
    return t;
  };
  const flip = season % 2;

  for (const c of ["AFC", "NFC"] as Conf[]) {
    for (let d = 0; d < 4; d++) {
      const t = div(c, d);
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
        games.push({ home: t[i], away: t[j], division: true }, { home: t[j], away: t[i], division: true });
      }
    }
    const rot = INTRA[mod(season - 2012, 3)];
    for (const [a, b] of rot) {
      const A = div(c, a), B = div(c, b);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const aHome = (i + j + flip) % 2 === 0;
        games.push({ home: aHome ? A[i] : B[j], away: aHome ? B[j] : A[i], division: false });
      }
    }
    // Same-place games: the four divisions form a cycle a-c-b-d-a, oriented
    // so every club hosts one and visits one.
    const [[a, b], [cc, dd]] = rot;
    const cycle = [a, cc, b, dd];
    for (let place = 1; place <= 4; place++) {
      for (let k = 0; k < 4; k++) {
        const x = byPlace(c, cycle[k], place), y = byPlace(c, cycle[(k + 1) % 4], place);
        games.push(flip ? { home: y, away: x, division: false } : { home: x, away: y, division: false });
      }
    }
  }

  const inter = INTER[mod(season - 2012, 4)];
  for (let a = 0; a < 4; a++) {
    const A = div("AFC", a), N = div("NFC", inter[a]);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const aHome = (i + j + flip + 1) % 2 === 0;
      games.push({ home: aHome ? A[i] : N[j], away: aHome ? N[j] : A[i], division: false });
    }
  }

  if (era.regularSeasonGames >= 17) {
    const extra = INTER[mod(season - 2012 - 2, 4)];
    for (let a = 0; a < 4; a++) {
      for (let place = 1; place <= 4; place++) {
        const x = byPlace("AFC", a, place), y = byPlace("NFC", extra[a], place);
        games.push(season % 2 ? { home: x, away: y, division: false } : { home: y, away: x, division: false });
      }
    }
  }
  return games;
}

function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Byes per week across weeks 5 to 14: even counts that add to 32. */
const BYE_COUNTS = [2, 4, 4, 4, 2, 4, 4, 2, 4, 2];
const FIRST_BYE_WEEK = 5;

/**
 * Put the matchups into weeks. Returns null when the random order paints
 * itself into a corner; the caller retries with fresh draws.
 */
function assignWeeks(games: Pairing[], teams: string[], weeks: number, rng: Rng): Pairing[][] | null {
  const byeTeams = shuffle(teams, rng);
  const bye = new Map<string, number>();
  let at = 0;
  BYE_COUNTS.forEach((n, i) => { for (let k = 0; k < n; k++) bye.set(byeTeams[at++], FIRST_BYE_WEEK + i); });

  // The last week: one division game per club, from each pair's two meetings.
  const remaining = games.slice();
  const last: Pairing[] = [];
  const used = new Set<string>();
  for (const g of shuffle(remaining.filter((x) => x.division), rng)) {
    if (used.has(g.home) || used.has(g.away)) continue;
    // Pair within each division as (0,1) (2,3) or similar: any perfect matching works.
    last.push(g); used.add(g.home); used.add(g.away);
  }
  if (last.length !== teams.length / 2) return null;
  for (const g of last) remaining.splice(remaining.indexOf(g), 1);

  const out: Pairing[][] = [];
  const lastMet = new Map<string, number>();
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (let w = 1; w < weeks; w++) {
    const playing = teams.filter((t) => bye.get(t) !== w);
    const pool = new Map<string, Pairing[]>();
    for (const t of playing) pool.set(t, []);
    for (const g of remaining) {
      if (!pool.has(g.home) || !pool.has(g.away)) continue;
      // Keep a pair's two meetings apart.
      const met = lastMet.get(pairKey(g.home, g.away));
      if (met != null && w - met < 3) continue;
      pool.get(g.home)!.push(g); pool.get(g.away)!.push(g);
    }
    const chosen: Pairing[] = [];
    const taken = new Set<string>();
    let steps = 0;
    const solve = (): boolean => {
      if (++steps > 4000) return false;
      let best: string | null = null;
      let bestOpts: Pairing[] = [];
      for (const t of playing) {
        if (taken.has(t)) continue;
        const opts = pool.get(t)!.filter((g) => !taken.has(g.home) && !taken.has(g.away));
        if (opts.length === 0) return false;
        if (!best || opts.length < bestOpts.length) { best = t; bestOpts = opts; }
      }
      if (!best) return true;
      for (const g of shuffle(bestOpts, rng)) {
        taken.add(g.home); taken.add(g.away); chosen.push(g);
        if (solve()) return true;
        taken.delete(g.home); taken.delete(g.away); chosen.pop();
      }
      return false;
    };
    if (!solve()) return null;
    for (const g of chosen) {
      remaining.splice(remaining.indexOf(g), 1);
      lastMet.set(pairKey(g.home, g.away), w);
    }
    out.push(chosen);
  }
  if (remaining.length) return null;
  out.push(last);
  return out;
}

/** A full regular season by the formula, finish places from the season before. */
export function generateSchedule(season: number, places: Places, rng: Rng): ScheduledGame[] {
  const era = eraFor(season);
  const matchups = seasonMatchups(season, places);
  const teams = [...new Set(matchups.flatMap((g) => [g.home, g.away]))];
  const weeks = era.regularSeasonGames + 1;
  for (let attempt = 0; attempt < 200; attempt++) {
    const weeksOut = assignWeeks(matchups, teams, weeks, rng);
    if (!weeksOut) continue;
    return weeksOut.flatMap((games, i) => games.map((g) => ({
      id: `${season}_${String(i + 1).padStart(2, "0")}_${g.away}_${g.home}`,
      season, week: i + 1, type: "REG" as const, home: g.home, away: g.away,
      roof: null, temp: null, wind: null,
    })));
  }
  throw new Error(`could not fit the ${season} schedule into ${weeks} weeks`);
}
