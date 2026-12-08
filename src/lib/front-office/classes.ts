/**
 * Draft classes as the bundles carry them: real classes from who was really
 * drafted (nflverse, with combine numbers), or from ESPN's college rosters
 * and stats when `college.mts` has pulled them, and the school facts the
 * scouting model needs (home state, so a regional scout knows the area, and
 * level of competition).
 *
 * A real class carries a consensus rank and nothing about how a player's NFL
 * career went: the game rates prospects from the consensus, the combine and,
 * where the college stats are in, production (see league/draft.ts).
 */
import { REGIONS } from "./college-espn";
import type { SeasonLine } from "./ratings";
import { LEVEL, rateClass, type CollegeProspect } from "./scouting";
import type { Pos } from "./types";

export interface Combine {
  /** Inches. */
  height: number | null;
  weight: number | null;
  forty: number | null;
  bench: number | null;
  vertical: number | null;
  broad: number | null;
  cone: number | null;
  shuttle: number | null;
}

export type Level = keyof typeof LEVEL;

export interface ClassProspect {
  id: string;
  name: string;
  pos: Pos;
  /** Estimated from his age at the draft where the record gives no birthday. */
  born: string;
  school: string;
  level: Level;
  region: string;
  /** Where the consensus had him: 1 is the first name off the board. */
  rank: number;
  combine: Combine | null;
  /** His last college seasons, when ESPN's stats are in. */
  lines?: SeasonLine[];
}

export interface DraftClassData {
  /** The spring the class is drafted. */
  season: number;
  source: "drafted" | "espn";
  prospects: ClassProspect[];
}

// ---------------------------------------------------------------- schools

/**
 * Home state and level for the schools that produce nearly every pick
 * (the top 170 cover 97% of picks since 2013). "p4" is the power
 * conferences and Notre Dame. Schools not listed count as FCS, region
 * "National".
 */
const SCHOOL_TABLE = `
Alabama|AL|p4;Ohio St.|OH|p4;Georgia|GA|p4;LSU|LA|p4;Michigan|MI|p4;Florida|FL|p4;Clemson|SC|p4;Notre Dame|IN|p4;
Penn St.|PA|p4;Oklahoma|OK|p4;Miami (FL)|FL|p4;Oregon|OR|p4;Florida St.|FL|p4;Texas|TX|p4;Texas A&M|TX|p4;USC|CA|p4;
Auburn|AL|p4;Washington|WA|p4;UCLA|CA|p4;Iowa|IA|p4;Stanford|CA|p4;South Carolina|SC|p4;Mississippi|MS|p4;Utah|UT|p4;
Wisconsin|WI|p4;Missouri|MO|p4;Tennessee|TN|p4;Arkansas|AR|p4;TCU|TX|p4;North Carolina|NC|p4;Mississippi St.|MS|p4;
Pittsburgh|PA|p4;Kentucky|KY|p4;Louisville|KY|p4;Virginia Tech|VA|p4;North Carolina St.|NC|p4;Maryland|MD|p4;
Boston Col.|MA|p4;Michigan St.|MI|p4;Baylor|TX|p4;Cincinnati|OH|g5;Minnesota|MN|p4;Texas Tech|TX|p4;West Virginia|WV|p4;
California|CA|p4;Arizona St.|AZ|p4;Kansas St.|KS|p4;Illinois|IL|p4;Nebraska|NE|p4;Oklahoma St.|OK|p4;Houston|TX|g5;
Boise St.|ID|g5;Central Florida|FL|g5;Oregon St.|OR|p4;Indiana|IN|p4;Purdue|IN|p4;Rutgers|NJ|p4;Arizona|AZ|p4;
San Diego St.|CA|g5;Iowa St.|IA|p4;Wake Forest|NC|p4;BYU|UT|g5;Syracuse|NY|p4;Washington St.|WA|p4;Georgia Tech|GA|p4;
Colorado|CO|p4;Virginia|VA|p4;Tulane|LA|g5;Memphis|TN|g5;Northwestern|IL|p4;Connecticut|CT|g5;Temple|PA|g5;SMU|TX|g5;
Louisiana Tech|LA|g5;Western Kentucky|KY|g5;Duke|NC|p4;North Dakota St.|ND|fcs;Vanderbilt|TN|p4;Kansas|KS|p4;
Louisiana|LA|g5;Western Michigan|MI|g5;Toledo|OH|g5;South Florida|FL|g5;Fresno St.|CA|g5;Colorado St.|CO|g5;
Central Michigan|MI|g5;Southern Miss|MS|g5;Marshall|WV|g5;Utah St.|UT|g5;Appalachian St.|NC|g5;Wyoming|WY|g5;
San Jose St.|CA|g5;Georgia Southern|GA|g5;Nevada|NV|g5;Florida Atlantic|FL|g5;Northern Iowa|IA|fcs;
South Dakota St.|SD|fcs;Florida International|FL|g5;Buffalo|NY|g5;Miami (OH)|OH|g5;Massachusetts|MA|g5;
Northern Illinois|IL|g5;Coastal Carolina|SC|g5;Ala-Birmingham|AL|g5;Navy|MD|g5;Rice|TX|g5;William & Mary|VA|fcs;
Ohio|OH|g5;Tennessee St.|TN|fcs;East Carolina|NC|g5;Central Arkansas|AR|fcs;Texas-San Antonio|TX|g5;
Eastern Michigan|MI|g5;Charlotte|NC|g5;Old Dominion|VA|g5;Tulsa|OK|g5;Illinois St.|IL|fcs;Bowling Green|OH|g5;
Princeton|NJ|fcs;Southern Utah|UT|fcs;Samford|AL|fcs;Liberty|VA|g5;Ball St.|IN|g5;Middle Tenn. St.|TN|g5;
Georgia St.|GA|g5;Hawaii|HI|g5;South Carolina St.|SC|fcs;Montana St.|MT|fcs;South Alabama|AL|g5;Troy|AL|g5;
Texas-El Paso|TX|g5;Southeastern Louisiana|LA|fcs;Valdosta St.|GA|other;James Madison|VA|fcs;New Mexico St.|NM|g5;
Montana|MT|fcs;Maine|ME|fcs;Chattanooga|TN|fcs;Delaware|DE|fcs;Eastern Washington|WA|fcs;Sam Houston St.|TX|fcs;
Villanova|PA|fcs;Youngstown St.|OH|fcs;North Carolina A&T|NC|fcs;S.F. Austin|TX|fcs;Yale|CT|fcs;New Mexico|NM|g5;
SE Missouri St.|MO|fcs;Air Force|CO|g5;Kent St.|OH|g5;Harvard|MA|fcs;UT Martin|TN|fcs;Richmond|VA|fcs;
Tarleton St.|TX|fcs;Jacksonville St.|AL|fcs;Grand Valley St.|MI|other;East Central (OK)|OK|other;Elon|NC|fcs;
New Hampshire|NH|fcs;Arkansas St.|AR|g5;Eastern Illinois|IL|fcs;Towson|MD|fcs;NW Missouri St.|MO|other;
Murray St.|KY|fcs;South Dakota|SD|fcs;Texas St.|TX|g5;Southern Illinois|IL|fcs;Eastern Kentucky|KY|fcs;
La-Monroe|LA|g5;Akron|OH|g5;North Texas|TX|g5;UNLV|NV|g5;Idaho|ID|fcs;Furman|SC|fcs;Kennesaw St.|GA|fcs;
Jackson St.|MS|fcs;Alabama St.|AL|fcs;Florida A&M|FL|fcs;Grambling St.|LA|fcs;Weber St.|UT|fcs;Sacramento St.|CA|fcs;
Portland St.|OR|fcs;Pennsylvania|PA|fcs;Cornell|NY|fcs;Fordham|NY|fcs;Holy Cross|MA|fcs;Bucknell|PA|fcs;
Rhode Island|RI|fcs;Missouri State|MO|fcs;Lamar|TX|fcs;Prairie View A&M|TX|fcs;Texas Southern|TX|fcs;
Alabama A&M|AL|fcs;Morgan St.|MD|fcs;Delaware St.|DE|fcs;North Carolina Central|NC|fcs;Western Carolina|NC|fcs;
Western Illinois|IL|fcs;North Dakota|ND|fcs;Southern|LA|fcs;Lindenwood|MO|fcs;Houston Christian|TX|fcs;
Pittsburg St.|KS|other;Washburn|KS|other;Lenoir-Rhyne|NC|other;Harding|AR|other;Ferris St.|MI|other;
Central Missouri|MO|other;Missouri Western St.|MO|other;Missouri Southern|MO|other;Chadron St.|NE|other;
Fort Hays St.|KS|other;Saginaw Valley St.|MI|other;Ashland|OH|other;Findlay|OH|other;Wingate|NC|other;
Newberry|SC|other;Mars Hill|NC|other;West Alabama|AL|other;West Georgia|GA|other;Kutztown (PA)|PA|other;
Bloomsburg|PA|other;California (PA)|PA|other;Charleston (WV)|WV|other;Midwestern St.|TX|other;Sioux Falls|SD|other;
Concordia-St.Paul (MN)|MN|other;Saint John's (MN)|MN|other;Wisconsin–Whitewater|WI|other;Northern Michigan|MI|other;
Humboldt St.|CA|other;Colorado State-Pueblo|CO|other;Virginia St.|VA|other;Fayetteville St.|NC|other;
Albany State (GA)|GA|other;Ouachita Baptist|AR|other;NE State (OK)|OK|other;Hobart|NY|other;East Texas A&M|TX|fcs`;

const STATE_REGION = new Map<string, string>();
for (const [region, states] of Object.entries(REGIONS)) for (const st of states) STATE_REGION.set(st, region);

export const SCHOOLS: ReadonlyMap<string, { state: string; level: Level; region: string }> = new Map(
  SCHOOL_TABLE.split(";").map((s) => s.trim()).filter(Boolean).map((row) => {
    const [name, state, level] = row.split("|");
    return [name, { state, level: level as Level, region: STATE_REGION.get(state) ?? "National" }];
  }),
);

export function schoolInfo(name: string): { level: Level; region: string } {
  const s = SCHOOLS.get(name);
  return s ? { level: s.level, region: s.region } : { level: "fcs", region: "National" };
}

// ---------------------------------------------------------------- positions

const inches = (h: string | number | null | undefined): number | null => {
  if (h == null || h === "") return null;
  if (typeof h === "number") return h;
  const m = /^(\d+)-(\d+)$/.exec(h);
  return m ? Number(m[1]) * 12 + Number(m[2]) : Number(h) || null;
};

/**
 * The game's position for a drafted player, from the position he was drafted
 * at and, where that is a family (OL, DL, DB, OLB), his size. Long snappers
 * and fullbacks-only have no slot of their own: a fullback plays RB, a long
 * snapper is left out.
 */
export function draftedPos(pos: string, combine: Pick<Combine, "height" | "weight"> | null, id = ""): Pos | null {
  const w = combine?.weight ?? null;
  const h = combine?.height ?? null;
  switch (pos.toUpperCase()) {
    case "QB": return "QB";
    case "RB": case "HB": case "FB": return "RB";
    case "WR": return "WR";
    case "TE": return "TE";
    case "T": case "OT": return "OT";
    case "G": case "OG": case "C": return "IOL";
    case "OL": return h != null && h >= 77 ? "OT" : "IOL";
    case "DE": case "EDGE": return "EDGE";
    case "DT": case "NT": return "DT";
    case "DL": return w != null && w >= 290 ? "DT" : "EDGE";
    case "OLB": return w != null && w >= 245 ? "EDGE" : "LB";
    case "LB": case "ILB": case "MLB": return "LB";
    case "CB": return "CB";
    case "S": case "SAF": case "FS": case "SS": return "S";
    // A "DB" is a corner unless he has a safety's size; a stable coin when the size is missing.
    case "DB": return w != null ? (w >= 203 ? "S" : "CB") : (hashId(id) < 0.6 ? "CB" : "S");
    case "K": case "PK": return "K";
    case "P": return "P";
    default: return null;
  }
}

function hashId(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- building classes

/** One row of `drafted-YYYY.json` as college.mts writes it. */
export interface DraftedRow {
  gsis: string | null;
  pfr: string | null;
  name: string;
  pos: string;
  college: string;
  round: number;
  pick: number;
  team: string;
  age: number | null;
  combine: Partial<Record<keyof Combine, number | string | null>> | null;
}

/** A real class, in the order it was drafted: the draft itself is the consensus. */
export function classFromDrafted(season: number, rows: DraftedRow[]): DraftClassData {
  const prospects: ClassProspect[] = [];
  for (const r of [...rows].sort((a, b) => a.pick - b.pick)) {
    const id = `RC-${r.gsis || r.pfr || `${season}-${r.pick}`}`;
    const c = r.combine;
    const combine: Combine | null = c ? {
      height: inches(c.height as string | number | null),
      weight: c.weight == null ? null : Number(c.weight),
      forty: c.forty == null ? null : Number(c.forty),
      bench: c.bench == null ? null : Number(c.bench),
      vertical: c.vertical == null ? null : Number(c.vertical),
      broad: c.broad == null ? null : Number(c.broad),
      cone: c.cone == null ? null : Number(c.cone),
      shuttle: c.shuttle == null ? null : Number(c.shuttle),
    } : null;
    const pos = draftedPos(r.pos, combine, id);
    if (!pos) continue;
    const age = r.age ?? 22;
    const school = r.college || "Unknown";
    prospects.push({
      id, name: r.name, pos, born: `${season - age}-01-01`, school, ...schoolInfo(school),
      rank: r.pick, combine,
    });
  }
  return { season, source: "drafted", prospects };
}

/**
 * A class from ESPN's college data (the current class, before it is drafted):
 * ranked by what the scouting model makes of each player's production.
 * `collegeSeason` is the fall the stats are from; the draft is the spring after.
 */
export function classFromEspn(collegeSeason: number, prospects: CollegeProspect[], keep = 450): DraftClassData {
  const season = collegeSeason + 1;
  const truth = rateClass(prospects, season);
  const ranked = prospects
    .filter((p) => p.lines.length)
    .map((p) => ({ p, t: truth.get(p.id)! }))
    .sort((a, b) => (b.t.ovr * 0.6 + b.t.pot * 0.4) - (a.t.ovr * 0.6 + a.t.pot * 0.4))
    .slice(0, keep);
  return {
    season,
    source: "espn",
    prospects: ranked.map(({ p }, i) => ({
      id: p.id, name: p.name, pos: p.pos, born: p.born, school: p.school, level: p.level, region: p.region,
      rank: i + 1, combine: null, lines: p.lines,
    })),
  };
}
