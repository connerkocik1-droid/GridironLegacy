/**
 * The league's shape: conferences, divisions, and the clubs that moved.
 *
 * Divisions have been fixed since 2002. Three clubs moved between 2013 and
 * now, and each kept its division: the Rams (STL to LA in 2016), the
 * Chargers (SD to LAC in 2017) and the Raiders (OAK to LV in 2020). A save
 * that starts before a move makes it on schedule, at the season rollover.
 */

export type Conf = "AFC" | "NFC";
export type DivName = "East" | "North" | "South" | "West";
export const DIV_NAMES: DivName[] = ["East", "North", "South", "West"];

export interface DivisionId {
  conf: Conf;
  div: DivName;
}

/** Each division's clubs under their current codes. */
const DIVISIONS: Record<Conf, Record<DivName, string[]>> = {
  AFC: {
    East: ["BUF", "MIA", "NE", "NYJ"],
    North: ["BAL", "CIN", "CLE", "PIT"],
    South: ["HOU", "IND", "JAX", "TEN"],
    West: ["DEN", "KC", "LV", "LAC"],
  },
  NFC: {
    East: ["DAL", "NYG", "PHI", "WAS"],
    North: ["CHI", "DET", "GB", "MIN"],
    South: ["ATL", "CAR", "NO", "TB"],
    West: ["ARI", "LA", "SF", "SEA"],
  },
};

/** Club moves: the old code, the new code and the first season under it. */
export const RELOCATIONS: Array<{ from: string; to: string; season: number }> = [
  { from: "STL", to: "LA", season: 2016 },
  { from: "SD", to: "LAC", season: 2017 },
  { from: "OAK", to: "LV", season: 2020 },
];

const CURRENT: Record<string, string> = Object.fromEntries(RELOCATIONS.map((r) => [r.from, r.to]));

/** The club's code today, whatever season the code came from. */
export const franchise = (abbr: string) => CURRENT[abbr] ?? abbr;

/** The code a club used in a season. */
export function codeIn(abbr: string, season: number): string {
  const today = franchise(abbr);
  const move = RELOCATIONS.find((r) => r.to === today);
  return move && season < move.season ? move.from : today;
}

const LOOKUP: Record<string, DivisionId> = {};
for (const conf of ["AFC", "NFC"] as Conf[]) {
  for (const div of DIV_NAMES) for (const t of DIVISIONS[conf][div]) LOOKUP[t] = { conf, div };
}

export function divisionOf(abbr: string): DivisionId {
  const d = LOOKUP[franchise(abbr)];
  if (!d) throw new Error(`unknown club ${abbr}`);
  return d;
}

export const divKey = (d: DivisionId) => `${d.conf} ${d.div}`;

/** The clubs of a division, under the codes they used in `season`. */
export function divisionTeams(conf: Conf, div: DivName, season: number): string[] {
  return DIVISIONS[conf][div].map((t) => codeIn(t, season));
}

/** Every club in `season`, AFC East first. */
export function allTeams(season: number): string[] {
  return (["AFC", "NFC"] as Conf[]).flatMap((c) => DIV_NAMES.flatMap((d) => divisionTeams(c, d, season)));
}

export const sameDivision = (a: string, b: string) => divKey(divisionOf(a)) === divKey(divisionOf(b));
export const sameConference = (a: string, b: string) => divisionOf(a).conf === divisionOf(b).conf;

/** Club names under the code they used, with Washington's three names by season. */
const NAMES: Record<string, string> = {
  ARI: "Arizona Cardinals", ATL: "Atlanta Falcons", BAL: "Baltimore Ravens", BUF: "Buffalo Bills",
  CAR: "Carolina Panthers", CHI: "Chicago Bears", CIN: "Cincinnati Bengals", CLE: "Cleveland Browns",
  DAL: "Dallas Cowboys", DEN: "Denver Broncos", DET: "Detroit Lions", GB: "Green Bay Packers",
  HOU: "Houston Texans", IND: "Indianapolis Colts", JAX: "Jacksonville Jaguars", KC: "Kansas City Chiefs",
  LA: "Los Angeles Rams", LAC: "Los Angeles Chargers", LV: "Las Vegas Raiders", MIA: "Miami Dolphins",
  MIN: "Minnesota Vikings", NE: "New England Patriots", NO: "New Orleans Saints", NYG: "New York Giants",
  NYJ: "New York Jets", OAK: "Oakland Raiders", PHI: "Philadelphia Eagles", PIT: "Pittsburgh Steelers",
  SD: "San Diego Chargers", SEA: "Seattle Seahawks", SF: "San Francisco 49ers", STL: "St. Louis Rams",
  TB: "Tampa Bay Buccaneers", TEN: "Tennessee Titans",
};

export function teamName(abbr: string, season: number): string {
  if (abbr === "WAS") return season >= 2022 ? "Washington Commanders" : season >= 2020 ? "Washington Football Team" : "Washington Redskins";
  return NAMES[codeIn(abbr, season)] ?? abbr;
}

/** The nickname alone: "Chiefs". */
export function nickname(abbr: string, season: number): string {
  const full = teamName(abbr, season);
  if (full === "Washington Football Team") return "Washington";
  return full.split(" ").slice(-1)[0];
}
