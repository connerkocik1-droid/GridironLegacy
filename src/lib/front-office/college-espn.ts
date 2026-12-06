/**
 * College football data from ESPN's public JSON, for Front Office only.
 *
 * No key and no account: these are the same JSON documents espn.com's own
 * college pages load. They are not a published API, so ESPN can change or
 * close them without notice. Everything here is written to fail soft: a
 * missing field gives a missing value, never a crash, and the fetcher
 * (scripts/front-office/college.mts) caches every raw response so a change
 * only costs the next refresh, not the data already pulled.
 *
 * Kept apart from Pylon Fantasy on purpose: this file shares no code with
 * src/lib/espn.ts and writes nothing to the fantasy tables.
 *
 * Three documents are read:
 *   teams     the FBS (and optionally FCS) team list
 *   roster    one team's roster: position, class year, size, hometown
 *   byathlete league-wide season stats per player, one stat family at a time
 */
import type { SeasonLine } from "./ratings";
import type { CollegeProspect } from "./scouting";
import type { Pos } from "./types";

const SITE = "https://site.api.espn.com/apis/site/v2/sports/football/college-football";
const WEB = "https://site.web.api.espn.com/apis/common/v3/sports/football/college-football";

/** ESPN's division groups: 80 is FBS, 81 is FCS. */
export const GROUP = { fbs: 80, fcs: 81 } as const;

export const espnCollegeUrl = {
  teams: (group: number = GROUP.fbs) => `${SITE}/teams?groups=${group}&limit=400`,
  team: (id: string) => `${SITE}/teams/${id}`,
  roster: (id: string, season?: number) => `${SITE}/teams/${id}/roster${season ? `?season=${season}` : ""}`,
  byAthlete: (season: number, family: StatFamily, page = 1, limit = 500) =>
    `${WEB}/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false` +
    `&category=${FAMILIES[family].category}&sort=${FAMILIES[family].sort}:desc` +
    `&season=${season}&seasontype=2&limit=${limit}&page=${page}`,
};

/** The stat families the byathlete document serves, and what each is sorted by. */
export const FAMILIES = {
  passing: { category: "offense:passing", sort: "passing.passingYards" },
  rushing: { category: "offense:rushing", sort: "rushing.rushingYards" },
  receiving: { category: "offense:receiving", sort: "receiving.receivingYards" },
  defense: { category: "defense:defensive", sort: "defensive.totalTackles" },
  kicking: { category: "specialTeams:kicking", sort: "kicking.fieldGoalsMade" },
  punting: { category: "specialTeams:punting", sort: "punting.punts" },
} as const;
export type StatFamily = keyof typeof FAMILIES;

/**
 * Conferences by ESPN group id. Power conferences count as "p4" for the
 * level discount in scouting.ts; the Pac-12 counts through 2023, its last
 * full season. Notre Dame and other independents count by schedule, so
 * Notre Dame is p4 and the rest g5.
 */
const P4 = new Set(["1", "4", "5", "8"]); // ACC, Big 12, Big Ten, SEC
const PAC12 = "9";
const FCS_PARENT = "81";

// ---------------------------------------------------------------- helpers

type Json = unknown;
const obj = (v: Json): Record<string, Json> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json>) : {});
const arr = (v: Json): Json[] => (Array.isArray(v) ? v : []);
const str = (v: Json): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const numOf = (v: Json): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const n = Number(v.replace(/,/g, ""));
    return v.trim() && Number.isFinite(n) ? n : null;
  }
  return null;
};

// ---------------------------------------------------------------- teams

export interface CollegeTeam {
  id: string;
  abbr: string;
  name: string;
  /** ESPN conference group id, when the document gives it. */
  conference: string | null;
  parentGroup: string | null;
}

export function parseTeams(doc: Json): CollegeTeam[] {
  const out: CollegeTeam[] = [];
  for (const sport of arr(obj(doc).sports)) {
    for (const league of arr(obj(sport).leagues)) {
      for (const entry of arr(obj(league).teams)) {
        const t = obj(obj(entry).team);
        const id = str(t.id);
        if (!id) continue;
        const groups = obj(t.groups);
        out.push({
          id,
          abbr: str(t.abbreviation) ?? id,
          name: str(t.displayName) ?? str(t.name) ?? id,
          conference: str(groups.id),
          parentGroup: str(obj(groups.parent).id),
        });
      }
    }
  }
  return out;
}

/** Fill in a team's conference from its own team document. */
export function parseTeamGroups(doc: Json): { conference: string | null; parentGroup: string | null } {
  const groups = obj(obj(obj(doc).team).groups);
  return { conference: str(groups.id), parentGroup: str(obj(groups.parent).id) };
}

export function levelOf(team: Pick<CollegeTeam, "conference" | "parentGroup" | "abbr">, season: number): CollegeProspect["level"] {
  if (team.parentGroup === FCS_PARENT) return "fcs";
  if (team.abbr === "ND") return "p4";
  if (team.conference && P4.has(team.conference)) return "p4";
  if (team.conference === PAC12 && season <= 2023) return "p4";
  if (team.conference || team.parentGroup === String(GROUP.fbs)) return "g5";
  return "other";
}

// ---------------------------------------------------------------- rosters

export interface CollegeRosterPlayer {
  espnId: string;
  name: string;
  posAbbr: string;
  pos: Pos | null;
  /** 1 freshman ... 4 senior, 5 for a fifth year or graduate. */
  classYear: number | null;
  redshirt: boolean;
  heightIn: number | null;
  weightLb: number | null;
  born: string | null;
  hometown: string | null;
  jersey: string | null;
}

const CLASS_WORDS: Record<string, number> = { freshman: 1, sophomore: 2, junior: 3, senior: 4, graduate: 5, fifth: 5 };

function classYearOf(exp: Record<string, Json>): { year: number | null; redshirt: boolean } {
  const label = (str(exp.displayValue) ?? str(exp.abbreviation) ?? "").toLowerCase();
  const redshirt = /redshirt|^rs/.test(label);
  for (const [w, y] of Object.entries(CLASS_WORDS)) if (label.includes(w)) return { year: y, redshirt };
  const short: Record<string, number> = { fr: 1, so: 2, jr: 3, sr: 4, gr: 5 };
  const m = label.replace(/^rs[- ]?/, "").match(/^(fr|so|jr|sr|gr)/);
  if (m) return { year: short[m[1]], redshirt };
  const years = numOf(exp.years);
  return { year: years != null ? Math.min(5, Math.max(1, years + 1)) : null, redshirt };
}

export function parseRoster(doc: Json): CollegeRosterPlayer[] {
  const out: CollegeRosterPlayer[] = [];
  const groups = arr(obj(doc).athletes);
  // The document is either grouped (offense / defense / special teams, each
  // with items) or a flat list of athletes; read both.
  const athletes = groups.some((g) => Array.isArray(obj(g).items)) ? groups.flatMap((g) => arr(obj(g).items)) : groups;
  for (const a of athletes) {
    const p = obj(a);
    const id = str(p.id);
    if (!id) continue;
    const pos = obj(p.position);
    const posAbbr = str(pos.abbreviation) ?? "";
    const { year, redshirt } = classYearOf(obj(p.experience));
    const place = obj(p.birthPlace);
    const hometown = [str(place.city), str(place.state)].filter(Boolean).join(", ") || null;
    const dob = str(p.dateOfBirth);
    out.push({
      espnId: id,
      name: str(p.fullName) ?? str(p.displayName) ?? id,
      posAbbr,
      pos: mapCollegePos(posAbbr),
      classYear: year,
      redshirt,
      heightIn: numOf(p.height),
      weightLb: numOf(p.weight),
      born: dob ? dob.slice(0, 10) : null,
      hometown,
      jersey: str(p.jersey),
    });
  }
  return out;
}

/** College position labels to the game's positions. Plain "OL" is taken as interior; scouts sort tackles from guards. */
export function mapCollegePos(abbr: string): Pos | null {
  const a = abbr.toUpperCase();
  if (a === "QB") return "QB";
  if (["RB", "HB", "TB", "FB", "APB"].includes(a)) return "RB";
  if (["WR", "SB", "FL", "SE"].includes(a)) return "WR";
  if (a === "TE") return "TE";
  if (["OT", "T", "LT", "RT"].includes(a)) return "OT";
  if (["OL", "G", "OG", "C", "IOL", "LG", "RG"].includes(a)) return "IOL";
  if (["DE", "EDGE", "ED", "BUCK", "JACK", "RUSH"].includes(a)) return "EDGE";
  if (["DT", "NT", "DL", "IDL"].includes(a)) return "DT";
  if (["LB", "ILB", "MLB", "OLB", "WLB", "SLB"].includes(a)) return "LB";
  if (["CB", "NB", "NICKEL"].includes(a)) return "CB";
  if (["S", "SAF", "FS", "SS", "DB", "STAR"].includes(a)) return a === "DB" ? "CB" : "S";
  if (["PK", "K"].includes(a)) return "K";
  if (a === "P") return "P";
  return null;
}

// ---------------------------------------------------------------- stats

export interface AthleteStats {
  espnId: string;
  name: string;
  teamId: string | null;
  posAbbr: string;
  /** Stat name (ESPN's own, like passingYards) to value, across every family read. */
  stats: Record<string, number>;
}

/**
 * One page of the byathlete document. Each category lists stat names once
 * at the top; each athlete then carries values in the same order.
 */
export function parseByAthlete(doc: Json): { athletes: AthleteStats[]; pages: number } {
  const d = obj(doc);
  const names = new Map<string, string[]>();
  for (const c of arr(d.categories)) {
    const cat = obj(c);
    const n = str(cat.name);
    if (n) names.set(n, arr(cat.names).map((x) => str(x) ?? ""));
  }
  const athletes: AthleteStats[] = [];
  for (const e of arr(d.athletes)) {
    const entry = obj(e);
    const a = obj(entry.athlete);
    const id = str(a.id);
    if (!id) continue;
    const stats: Record<string, number> = {};
    for (const c of arr(entry.categories)) {
      const cat = obj(c);
      const catName = str(cat.name) ?? "";
      const keys = names.get(catName) ?? arr(cat.names).map((x) => str(x) ?? "");
      const values = arr(cat.values).length ? arr(cat.values) : arr(cat.totals);
      keys.forEach((k, i) => {
        const v = numOf(values[i]);
        if (!k || v == null) return;
        // The same name can mean different things in two families
        // (interceptions thrown, interceptions made), so each value is also
        // kept under its family's name.
        if (catName) stats[`${catName}.${k}`] = v;
        if (!(k in stats)) stats[k] = v;
      });
    }
    athletes.push({
      espnId: id,
      name: str(a.displayName) ?? str(a.fullName) ?? id,
      teamId: str(a.teamId) ?? str(obj(a.team).id),
      posAbbr: str(obj(a.position).abbreviation) ?? "",
      stats,
    });
  }
  const pages = numOf(obj(d.pagination).pages) ?? 1;
  return { athletes, pages };
}

/** Merge pages and families into one record per player. */
export function mergeStats(lists: AthleteStats[][]): Map<string, AthleteStats> {
  const out = new Map<string, AthleteStats>();
  for (const list of lists) {
    for (const a of list) {
      const have = out.get(a.espnId);
      if (!have) out.set(a.espnId, { ...a, stats: { ...a.stats } });
      else for (const [k, v] of Object.entries(a.stats)) if (!(k in have.stats)) have.stats[k] = v;
    }
  }
  return out;
}

/** ESPN's stat names to the engine's season line. */
export function toSeasonLine(s: Record<string, number>): SeasonLine {
  const g = (...keys: string[]) => { for (const k of keys) if (s[k] != null) return s[k]; return undefined; };
  const line: SeasonLine = { gp: g("gamesPlayed", "games") ?? 0 };
  const att = g("passingAttempts");
  if (att) {
    line.pass = {
      att, cmp: g("completions", "passingCompletions") ?? 0, yds: g("passingYards") ?? 0,
      td: g("passingTouchdowns") ?? 0, int: g("passing.interceptions", "passingInterceptions", "interceptions") ?? 0,
      sacks: g("passing.sacks", "timesSacked"), sackYds: g("sackYardsLost"),
    };
  }
  const car = g("rushingAttempts");
  if (car) line.rush = { att: car, yds: g("rushingYards") ?? 0, td: g("rushingTouchdowns") ?? 0 };
  const rec = g("receptions");
  if (rec) {
    line.rec = { tgt: g("receivingTargets") ?? Math.round(rec / 0.62), rec, yds: g("receivingYards") ?? 0, td: g("receivingTouchdowns") ?? 0 };
  }
  const tkl = g("totalTackles");
  const defInt = g("defensiveInterceptions.interceptions", "defensiveInterceptions", "interceptionsDefense");
  if (tkl != null || defInt != null) {
    line.def = {
      tkl: tkl ?? 0, sacks: g("defensive.sacks", "defensiveSacks", "sacksDefense") ?? 0, int: defInt ?? 0,
      pd: g("passesDefended") ?? 0, ff: g("fumblesForced"), tfl: g("tacklesForLoss"), qbHits: g("QBHits", "qbHits"),
    };
  }
  const fga = g("fieldGoalAttempts", "fieldGoalsAttempted");
  if (fga) {
    line.kick = {
      fg: g("fieldGoalsMade") ?? 0, fga,
      f50: g("fieldGoalsMade50", "fieldGoalsMade50Plus"), xp: g("extraPointsMade"), xpa: g("extraPointAttempts", "extraPointsAttempted"),
    };
  }
  const punts = g("punts");
  if (punts) {
    const net = g("netAvgPuntYards", "netPuntingAverage") ?? (g("puntYards") ?? 0) / punts;
    line.punt = { punts, net };
  }
  return line;
}

// ---------------------------------------------------------------- prospects

/**
 * A draft-eligible player: three years out of high school. A junior or
 * older is eligible for next spring's draft; so is a redshirt sophomore.
 */
export function draftEligible(p: Pick<CollegeRosterPlayer, "classYear" | "redshirt">): boolean {
  if (p.classYear == null) return false;
  return p.classYear >= 3 || (p.classYear === 2 && p.redshirt);
}

/** When ESPN gives no birthday, estimate one from class year (a freshman is about 18 in the fall). */
export function estimatedBirth(season: number, p: Pick<CollegeRosterPlayer, "classYear" | "redshirt">): string {
  const age = 18 + Math.max(0, (p.classYear ?? 3) - 1) + (p.redshirt ? 1 : 0);
  return `${season - age}-03-01`;
}

/**
 * Build the scouting module's prospects for one draft class: players on a
 * roster in `season` who are draft-eligible, with this season's line and
 * last season's when known.
 */
export function prospectsFor(
  season: number,
  teams: CollegeTeam[],
  rosters: Map<string, CollegeRosterPlayer[]>,
  stats: Map<number, Map<string, AthleteStats>>,
): CollegeProspect[] {
  const out: CollegeProspect[] = [];
  const now = stats.get(season) ?? new Map<string, AthleteStats>();
  const before = stats.get(season - 1) ?? new Map<string, AthleteStats>();
  for (const t of teams) {
    for (const p of rosters.get(t.id) ?? []) {
      if (!p.pos || !draftEligible(p)) continue;
      const lines: SeasonLine[] = [];
      const prev = before.get(p.espnId);
      const cur = now.get(p.espnId);
      if (prev) lines.push(toSeasonLine(prev.stats));
      if (cur) lines.push(toSeasonLine(cur.stats));
      out.push({
        id: `espn-${p.espnId}`,
        name: p.name,
        pos: p.pos,
        born: p.born ?? estimatedBirth(season, p),
        school: t.name,
        level: levelOf(t, season),
        region: regionOf(p.hometown),
        lines,
      });
    }
  }
  return out;
}

/** Scouting regions, from a hometown's state (the scouting module assigns scouts by region). */
export const REGIONS: Record<string, string[]> = {
  Northeast: ["ME", "NH", "VT", "MA", "RI", "CT", "NY", "NJ", "PA", "DE", "MD", "DC"],
  Southeast: ["VA", "WV", "NC", "SC", "GA", "FL", "KY", "TN", "AL", "MS"],
  Midwest: ["OH", "MI", "IN", "IL", "WI", "MN", "IA", "MO", "ND", "SD", "NE", "KS"],
  South: ["TX", "LA", "AR", "OK"],
  West: ["CA", "OR", "WA", "NV", "AZ", "UT", "CO", "NM", "ID", "MT", "WY", "AK", "HI"],
};
const STATE_NAMES: Record<string, string> = {
  Texas: "TX", California: "CA", Florida: "FL", Georgia: "GA", Ohio: "OH", Alabama: "AL", Louisiana: "LA",
  Pennsylvania: "PA", Michigan: "MI", "North Carolina": "NC", "South Carolina": "SC", Virginia: "VA",
  Tennessee: "TN", Mississippi: "MS", "New Jersey": "NJ", "New York": "NY", Illinois: "IL", Maryland: "MD",
  Arizona: "AZ", Washington: "WA", Oklahoma: "OK", Missouri: "MO", Indiana: "IN", Kentucky: "KY",
};
export function regionOf(hometown: string | null): string {
  const st = hometown?.split(",").pop()?.trim() ?? "";
  const code = STATE_NAMES[st] ?? st.toUpperCase();
  for (const [r, states] of Object.entries(REGIONS)) if (states.includes(code)) return r;
  return "National";
}
