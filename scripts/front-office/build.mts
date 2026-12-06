/**
 * Build Front Office season bundles from the cached nflverse files.
 *
 *   node scripts/front-office/fetch.mjs        first, to fill .cache/front-office
 *   npx tsx scripts/front-office/build.mts     every season from 2013, week 1, plus this week
 *   npx tsx scripts/front-office/build.mts --season 2019
 *   npx tsx scripts/front-office/build.mts --hindsight --season 2019
 *
 * --hindsight rates week-1 rosters with the season's own games included
 * (seasons S, S-1, S-2 instead of S-1 to S-3) and writes to bundles/hindsight/.
 * Those bundles never ship: calibration uses them to check that the sim
 * turns how good teams really were into wins, apart from what a preseason
 * rating can know.
 *
 * Steps for each start point:
 *  1. Rate every player who appeared in each earlier season (attributes.ts):
 *     box score, advanced charting (2018+), Next Gen (2016+), snap counts,
 *     combine speed, and team context for linemen.
 *  2. Carry the last three seasons into a starting overall, attributes,
 *     archetype and potential.
 *  3. Attach the contract in force, year by year, with this season's cap
 *     figure exactly as the league recorded it.
 *  4. Add the schedule (scores only for games already played at the start
 *     point, so nothing from the future leaks in), coaches and free agents.
 *  5. Check the bundle (bundle.ts) and write it, gzipped, to
 *     .cache/front-office/bundles/, with a manifest and a report.
 *
 * Nothing is uploaded: the snapshot cron (later phase) does that.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { readCsv, num, type Row } from "./csv.mts";
import {
  rateSeasonAttributes, startingOverall, startingAttributes, archetype,
  type AttrInputs, type SeasonRating,
} from "../../src/lib/front-office/attributes";
import { initialPotential } from "../../src/lib/front-office/development";
import { seasonAge } from "../../src/lib/front-office/ratings";
import { eraFor } from "../../src/lib/front-office/eras";
import { capHit, type Contract, type ContractYear, type Bonus } from "../../src/lib/front-office/contracts";
import {
  BUNDLE_VERSION, checkBundle,
  type SeasonBundle, type BundlePlayer, type BundleGame, type BundleTeam,
} from "../../src/lib/front-office/bundle";
import type { Pos } from "../../src/lib/front-office/types";
import { classFromDrafted, classFromEspn, type DraftClassData, type DraftedRow } from "../../src/lib/front-office/classes";
import type { CollegeProspect } from "../../src/lib/front-office/scouting";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(ROOT, ".cache/front-office");
const OUT = path.join(CACHE, "bundles");
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};

/** The same club under every code nflverse feeds have used for it. */
const TEAM_ALIASES: Record<string, string> = { ARZ: "ARI", BLT: "BAL", CLV: "CLE", HST: "HOU", SL: "STL", LAR: "LA" };
const team = (t: string | undefined) => (t ? TEAM_ALIASES[t] ?? t : "");

/** Map the many position labels in the feeds onto the game's thirteen. */
export function mapPos(position: string, depth: string, pff: string): Pos | null {
  const p = position.toUpperCase(), d = depth.toUpperCase(), f = pff.toUpperCase();
  if (p === "QB") return "QB";
  if (["RB", "HB", "FB"].includes(p)) return "RB";
  if (p === "WR") return "WR";
  if (p === "TE") return "TE";
  if (["K", "PK"].includes(p)) return "K";
  if (p === "P") return "P";
  if (p === "LS") return null;
  // Season roster detail wins for the line and the secondary, because the
  // PFF field holds a player's current position, not his position then.
  if (["T", "OT", "LT", "RT"].includes(p)) return "OT";
  if (["G", "OG", "C", "LG", "RG"].includes(p)) return "IOL";
  if (p === "OL") {
    if (["T", "LT", "RT", "OT"].includes(d)) return "OT";
    if (["G", "OG", "C", "LG", "RG"].includes(d)) return "IOL";
    return f === "T" ? "OT" : "IOL";
  }
  if (p === "CB") return "CB";
  if (["S", "SS", "FS", "SAF"].includes(p)) return "S";
  if (p === "DB") {
    if (d === "CB") return "CB";
    if (["SS", "FS", "S", "SAF"].includes(d)) return "S";
    return f === "S" ? "S" : "CB";
  }
  // Front-seven roles depend on the scheme, so the PFF role (edge or
  // interior) is the better guide there.
  if (f === "ED") return "EDGE";
  if (f === "DI") return "DT";
  if (["DT", "NT"].includes(p)) return "DT";
  if (p === "DE") return "EDGE";
  if (p === "DL") return ["DE", "LDE", "RDE"].includes(d) ? "EDGE" : "DT";
  if (["LB", "ILB", "MLB", "OLB", "LILB", "RILB", "WILL", "MIKE", "SAM"].includes(p)) return "LB";
  return null;
}

// ---------------------------------------------------------------- loading

interface Person {
  name: string; born: string | null; position: string; pff: string; pfr: string;
  pick: number | null; draftYear: number | null; rookieSeason: number | null; college: string | null;
}

function loadPeople() {
  const people = new Map<string, Person>();
  const byPfr = new Map<string, string>();
  for (const r of readCsv(path.join(CACHE, "players/players.csv"))) {
    if (!r.gsis_id) continue;
    people.set(r.gsis_id, {
      name: r.display_name, born: r.birth_date || null, position: r.position, pff: r.pff_position,
      pfr: r.pfr_id, pick: num(r.draft_pick) ?? null, draftYear: num(r.draft_year) ?? null,
      rookieSeason: num(r.rookie_season) ?? null, college: r.college_name || null,
    });
    if (r.pfr_id) byPfr.set(r.pfr_id, r.gsis_id);
  }
  const forty = new Map<string, number>();
  for (const r of readCsv(path.join(CACHE, "combine/combine.csv"))) {
    const f = num(r.forty);
    if (r.pfr_id && f) forty.set(r.pfr_id, f);
  }
  return { people, byPfr, forty };
}

/** One row per player from a season-level advanced file, the busiest row when he moved teams. */
function bySeason(file: string, key: string, gamesCol = "g") {
  const out = new Map<string, Row>();
  for (const r of readCsv(file)) {
    const k = `${r.season}:${r[key]}`;
    const prev = out.get(k);
    if (!prev || (num(r[gamesCol]) ?? 0) > (num(prev[gamesCol]) ?? 0)) out.set(k, r);
  }
  return out;
}

function loadAdvanced() {
  const dir = path.join(CACHE, "pfr_advstats");
  const ngs = (f: string) => {
    const m = new Map<string, Row>();
    for (const r of readCsv(path.join(CACHE, "nextgen_stats", f))) {
      if (r.week === "0" && r.season_type === "REG") m.set(`${r.season}:${r.player_gsis_id}`, r);
    }
    return m;
  };
  return {
    def: bySeason(path.join(dir, "advstats_season_def.csv"), "pfr_id"),
    pass: bySeason(path.join(dir, "advstats_season_pass.csv"), "pfr_id", "pass_attempts"),
    rush: bySeason(path.join(dir, "advstats_season_rush.csv"), "pfr_id"),
    rec: bySeason(path.join(dir, "advstats_season_rec.csv"), "pfr_id"),
    ngsPass: ngs("ngs_passing.csv.gz"),
    ngsRec: ngs("ngs_receiving.csv.gz"),
    ngsRush: ngs("ngs_rushing.csv.gz"),
  };
}

interface Snaps { share: number; games: number; team: string }

function loadSnaps(season: number): Map<string, Snaps> {
  const games = eraFor(season).regularSeasonGames;
  const acc = new Map<string, { sum: number; games: number; byTeam: Map<string, number> }>();
  for (const r of readCsv(path.join(CACHE, `snap_counts/snap_counts_${season}.csv`))) {
    if (r.game_type !== "REG" || !r.pfr_player_id) continue;
    const pct = Math.max(num(r.offense_pct) ?? 0, num(r.defense_pct) ?? 0);
    const snaps = (num(r.offense_snaps) ?? 0) + (num(r.defense_snaps) ?? 0);
    const a = acc.get(r.pfr_player_id) ?? { sum: 0, games: 0, byTeam: new Map() };
    a.sum += pct;
    if (snaps > 0) a.games++;
    a.byTeam.set(team(r.team), (a.byTeam.get(team(r.team)) ?? 0) + snaps);
    acc.set(r.pfr_player_id, a);
  }
  const out = new Map<string, Snaps>();
  for (const [k, a] of acc) {
    const t = [...a.byTeam.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "";
    out.set(k, { share: Math.min(1, a.sum / games), games: a.games, team: t });
  }
  return out;
}

// ---------------------------------------------------------------- rating

type Ctx = ReturnType<typeof loadPeople> & { adv: ReturnType<typeof loadAdvanced> };

/** Every player who took the field in a season, rated. */
function rateSeason(ctx: Ctx, season: number, rosterPos: Map<string, Pos>): Map<string, SeasonRating> {
  const stats = readCsv(path.join(CACHE, `stats_player/stats_player_reg_${season}.csv`));
  const snaps = loadSnaps(season);
  const { people, byPfr, forty, adv } = ctx;

  // Team context for linemen: how often the team's passers were sacked and
  // how well it ran the ball.
  const teamAcc = new Map<string, { sacks: number; db: number; rushEpa: number; carries: number }>();
  for (const r of stats) {
    const t = team(r.recent_team);
    const a = teamAcc.get(t) ?? { sacks: 0, db: 0, rushEpa: 0, carries: 0 };
    a.sacks += num(r.sacks_suffered) ?? 0;
    a.db += (num(r.attempts) ?? 0) + (num(r.sacks_suffered) ?? 0);
    a.rushEpa += num(r.rushing_epa) ?? 0;
    a.carries += num(r.carries) ?? 0;
    teamAcc.set(t, a);
  }
  const teamCtx = (t: string) => {
    const a = teamAcc.get(t);
    return a && a.db > 100 ? { teamSackRate: a.sacks / a.db, teamRushEpa: a.carries ? a.rushEpa / a.carries : undefined } : {};
  };

  const inputs = new Map<string, AttrInputs>();
  const statsTeam = new Map<string, string>();
  for (const r of stats) {
    const g = r.player_id;
    if (!g) continue;
    statsTeam.set(g, team(r.recent_team));
    inputs.set(g, {
      gp: num(r.games), penalties: num(r.penalties),
      att: num(r.attempts), cmp: num(r.completions), passYds: num(r.passing_yards), passTd: num(r.passing_tds),
      int: num(r.passing_interceptions), sacks: num(r.sacks_suffered), sackYds: num(r.sack_yards_lost),
      cpoe: num(r.passing_cpoe), passAir: num(r.passing_air_yards), passEpa: num(r.passing_epa), pass20: num(r.passing_20),
      carries: num(r.carries), rushYds: num(r.rushing_yards), rushTd: num(r.rushing_tds), rushFd: num(r.rushing_first_downs),
      rush20: num(r.rushing_20), fumLost: (num(r.rushing_fumbles_lost) ?? 0) + (num(r.receiving_fumbles_lost) ?? 0),
      targets: num(r.targets), rec: num(r.receptions), recYds: num(r.receiving_yards), recTd: num(r.receiving_tds),
      recAir: num(r.receiving_air_yards), recYac: num(r.receiving_yards_after_catch), rec20: num(r.receiving_20),
      targetShare: num(r.target_share),
      tackles: (num(r.def_tackles_solo) ?? 0) + 0.5 * (num(r.def_tackle_assists) ?? 0),
      tfl: num(r.def_tackles_for_loss), defSacks: num(r.def_sacks), qbHits: num(r.def_qb_hits),
      ints: num(r.def_interceptions), pd: num(r.def_pass_defended), ff: num(r.def_fumbles_forced),
      fgMade: num(r.fg_made), fgAtt: num(r.fg_att), fgLong: num(r.fg_long),
      fg50Made: (num(r.fg_made_50_59) ?? 0) + (num(r.fg_made_60_) ?? 0),
      xpMade: num(r.pat_made), xpAtt: num(r.pat_att),
      punts: num(r.pt_att), puntNet: num(r.pt_net_yards), puntIn20: num(r.pt_inside_20), puntTb: num(r.pt_touchback),
    });
  }
  // Linemen and others with snaps but no box-score line still get rated.
  const snapByGsis = new Map<string, Snaps>();
  for (const [pfr, s] of snaps) {
    const g = byPfr.get(pfr);
    if (!g) continue;
    snapByGsis.set(g, s);
    if (!inputs.has(g)) inputs.set(g, { gp: s.games });
  }

  const entries: { id: string; pos: Pos; x: AttrInputs }[] = [];
  for (const [g, x] of inputs) {
    const person = people.get(g);
    const pos = rosterPos.get(g) ?? (person ? mapPos(person.position, "", person.pff) : null);
    if (!pos) continue;
    const s = snapByGsis.get(g);
    if (s) x.snapShare = s.share;
    const pfr = person?.pfr ?? "";
    const key = `${season}:${pfr}`;
    const d = adv.def.get(key), pa = adv.pass.get(key), ru = adv.rush.get(key), re = adv.rec.get(key);
    if (d) Object.assign(x, {
      pressures: num(d.prss), hurries: num(d.hrry), missTklPct: num(d.m_tkl_percent),
      tgtAllowed: num(d.tgt), ydsPerTgtAllowed: num(d.yds_tgt), cmpPctAllowed: num(d.cmp_percent),
    });
    if (pa) Object.assign(x, { pressurePct: num(pa.pressure_pct), onTgtPct: num(pa.on_tgt_pct), badThrowPct: num(pa.bad_throw_pct) });
    if (ru) Object.assign(x, { rushBrkTkl: num(ru.brk_tkl), yacoPerAtt: num(ru.yac_att) });
    if (re) Object.assign(x, { dropPct: num(re.drop_percent), recBrkTkl: num(re.brk_tkl) });
    const nk = `${season}:${g}`;
    const np = adv.ngsPass.get(nk), nr = adv.ngsRec.get(nk), nu = adv.ngsRush.get(nk);
    if (np) x.timeToThrow = num(np.avg_time_to_throw);
    if (nr) Object.assign(x, { separation: num(nr.avg_separation), yacOE: num(nr.avg_yac_above_expectation) });
    if (nu) x.ryoePerAtt = num(nu.rush_yards_over_expected_per_att);
    if (pfr && forty.has(pfr)) x.forty = forty.get(pfr);
    if (pos === "OT" || pos === "IOL") Object.assign(x, teamCtx(s?.team || statsTeam.get(g) || ""));
    entries.push({ id: g, pos, x });
  }
  return rateSeasonAttributes(entries);
}

// ---------------------------------------------------------------- contracts

interface OtcYear {
  year: string; team: string; base_salary: number | null; prorated_bonus: number | null; option_bonus: number | null;
  roster_bonus: number | null; guaranteed_salary: number | null; cap_number: number | null;
  workout_bonus: number | null; per_game_roster_bonus: number | null; other_bonus: number | null;
}
interface OtcDeal { team: string; contract_type: string; year_signed: number; yrs: number; total: number; guarantees: number }
interface OtcPlayer { years: Map<number, OtcYear>; deals: OtcDeal[] }

async function loadContracts(): Promise<Map<string, OtcPlayer>> {
  const file = await asyncBufferFromFile(path.join(CACHE, "contracts/historical_contracts.parquet"));
  const rows = await parquetReadObjects({ file, columns: ["gsis_id", "year_signed", "season_history", "contract_history"] });
  const out = new Map<string, OtcPlayer>();
  const toNum = (v: unknown) => (v == null ? null : Number(v));
  for (const r of rows as Record<string, unknown>[]) {
    const g = r.gsis_id as string | null;
    if (!g) continue;
    // A player appears once per contract; every row carries his whole history,
    // so the newest row is the fullest.
    const prev = out.get(g);
    const signed = toNum(r.year_signed) ?? 0;
    if (prev && (prev as OtcPlayer & { signed?: number }).signed! > signed) continue;
    const years = new Map<number, OtcYear>();
    for (const y of (r.season_history as OtcYear[] | null) ?? []) {
      const yr = Number(y.year);
      if (!Number.isFinite(yr)) continue;
      // A traded or cut player can have two rows for one season; the larger cap figure is his.
      const have = years.get(yr);
      if (!have || (Number(y.cap_number) || 0) > (Number(have.cap_number) || 0)) years.set(yr, y);
    }
    const deals = ((r.contract_history as Record<string, unknown>[] | null) ?? []).map((d) => ({
      team: String(d.team ?? ""), contract_type: String(d.contract_type ?? ""), year_signed: Number(d.year_signed),
      yrs: Number(d.yrs), total: Number(d.total), guarantees: Number(d.guarantees),
    })).filter((d) => Number.isFinite(d.year_signed) && Number.isFinite(d.yrs));
    out.set(g, Object.assign({ years, deals }, { signed }));
  }
  return out;
}

const k = (m: number | null | undefined) => Math.round((Number(m) || 0) * 1000);

/**
 * The contract in force at the start of a season, from that season on.
 * Each year's figures are the ones the league recorded for it, so this
 * season's cap hit is exact; later years can include restructures that
 * happened afterwards, which the notes call out.
 */
function contractFor(o: OtcPlayer | undefined, season: number, pick: number | null): { contract: Contract | null; actual: number | null } {
  if (!o || !o.years.has(season)) return { contract: null, actual: null };
  const deal = o.deals
    .filter((d) => d.year_signed <= season && d.year_signed + Math.max(1, d.yrs) - 1 >= season)
    .sort((a, b) => b.year_signed - a.year_signed)[0];
  const end = deal ? deal.year_signed + Math.max(1, deal.yrs) - 1 : season;
  const years: ContractYear[] = [];
  const bonuses: Bonus[] = [];
  for (let y = season; y <= end; y++) {
    const h = o.years.get(y);
    if (!h) break;
    let base = k(h.base_salary);
    const roster = k(h.roster_bonus) + k(h.per_game_roster_bonus) + k(h.other_bonus);
    const workout = k(h.workout_bonus);
    const cap = k(h.cap_number);
    // Whatever the recorded cap figure holds beyond salary and in-year
    // bonuses is proration (signing and option bonuses).
    let prorated = cap - base - roster - workout;
    let rosterPaid = roster, workoutPaid = workout;
    if (prorated < 0) {
      // A recorded cap figure below the listed pay (a release or a
      // split deal): take the gap from salary first, then bonuses.
      let gap = -prorated;
      const cut = (v: number) => { const c = Math.min(v, gap); gap -= c; return v - c; };
      base = cut(base); rosterPaid = cut(rosterPaid); workoutPaid = cut(workoutPaid);
      prorated = 0;
    }
    years.push({
      season: y, base, guaranteed: Math.min(base, k(h.guaranteed_salary)),
      ...(rosterPaid ? { rosterBonus: rosterPaid } : {}), ...(workoutPaid ? { workoutBonus: workoutPaid } : {}),
    });
    if (prorated > 0) bonuses.push({ label: `Proration ${y}`, amount: prorated, seasons: [y] });
  }
  const type = deal?.contract_type ?? "";
  const contract: Contract = {
    signed: deal?.year_signed ?? season,
    years,
    bonuses,
    ...(/franchise/i.test(type) ? { tag: "franchise" as const } : /transition/i.test(type) ? { tag: "transition" as const } : {}),
    ...(/draft|rookie/i.test(type) && pick ? { rookie: { pick } } : {}),
  };
  return { contract, actual: k(o.years.get(season)!.cap_number) };
}

/** A one-year minimum deal for a rostered player the contract feed does not cover. */
function minimumDeal(season: number, exp: number): Contract {
  const base = eraFor(season).minimumSalary[Math.min(exp, 7)];
  return { signed: season, years: [{ season, base, guaranteed: 0 }], bonuses: [] };
}

// ---------------------------------------------------------------- bundles

const STATUS: Record<string, BundlePlayer["status"] | undefined> = {
  // TRC, TRD, TRT and NWT are 2013-2015 transaction codes for players who
  // were on the roster that week.
  ACT: "ACT", INA: "ACT", TRC: "ACT", TRD: "ACT", TRT: "ACT", NWT: "ACT", RES: "RES", RSN: "RES", RSR: "RES", PUP: "RES", SUS: "RES", NON: "RES", EXE: "RES", DEV: "DEV",
};

/** Stars that should rate near the top of their position at these start points. */

/**
 * Each team's roster at a week. A team with no rows that week (a bye, or
 * a game moved by a storm) takes its nearest later week, else its latest
 * earlier one. Some early-season files still list camp bodies as active;
 * when a team shows more actives than the rules allow, only the players
 * still active for it over the next weeks count.
 */
export function rosterAt(rows: Row[], season: number, week: number): Row[] {
  const byTeamWeek = new Map<string, Map<number, Row[]>>();
  for (const r of rows) {
    const t = team(r.team), w = Number(r.week);
    if (!byTeamWeek.has(t)) byTeamWeek.set(t, new Map());
    const m = byTeamWeek.get(t)!;
    if (!m.has(w)) m.set(w, []);
    m.get(w)!.push(r);
  }
  const max = eraFor(season).activeRoster + (season >= 2020 ? 2 : 0);
  const out: Row[] = [];
  for (const [, weeks] of byTeamWeek) {
    const ws = [...weeks.keys()].sort((a, b) => a - b);
    const at = ws.find((w) => w >= week) ?? ws.filter((w) => w < week).pop();
    if (at == null) continue;
    let list = weeks.get(at)!;
    const isAct = (r: Row) => STATUS[r.status] === "ACT";
    const later = ws.filter((w) => w > at).slice(0, 3);
    const actIn = (w: number) => new Set(weeks.get(w)!.filter(isAct).map((r) => r.gsis_id));
    if (list.filter(isAct).length > max && later.length) {
      const settled = actIn(later[later.length - 1]);
      list = list.filter((r) => !isAct(r) || settled.has(r.gsis_id));
    }
    // The 2013-2015 files leave some rostered players out of week 1; fill
    // in players who were active for the team over the next weeks.
    const listed = new Set(list.map((r) => r.gsis_id));
    for (const w of later) {
      if (list.filter(isAct).length >= eraFor(season).gamedayActives + 4) break;
      for (const r of weeks.get(w)!) {
        if (!isAct(r) || listed.has(r.gsis_id)) continue;
        if (list.filter(isAct).length >= eraFor(season).activeRoster) break;
        list.push(r);
        listed.add(r.gsis_id);
      }
    }
    out.push(...list);
  }
  return out;
}

/**
 * Players listed first on their team's depth chart going into a week. The
 * files up to 2024 hold one chart per game week; later ones are daily
 * snapshots, so the last snapshot before kickoff counts.
 */
export function startersAt(season: number, week: number, kickoff: string | null): Set<string> {
  const rows = readCsv(path.join(CACHE, `depth_charts/depth_charts_${season}.csv`));
  const out = new Set<string>();
  if (!rows.length) return out;
  if ("depth_team" in rows[0]) {
    const weeks = [...new Set(rows.filter((r) => r.game_type === "REG").map((r) => Number(r.week)))].sort((a, b) => a - b);
    const at = weeks.find((w) => w >= week) ?? weeks[weeks.length - 1];
    for (const r of rows) if (r.game_type === "REG" && Number(r.week) === at && r.depth_team === "1" && r.gsis_id) out.add(r.gsis_id);
    return out;
  }
  const days = [...new Set(rows.map((r) => r.dt.slice(0, 10)))].sort();
  const day = (kickoff ? days.filter((d) => d < kickoff).pop() : null) ?? days[0];
  for (const r of rows) if (r.dt.startsWith(day) && r.pos_rank === "1" && r.gsis_id) out.add(r.gsis_id);
  return out;
}

export const STAR_CHECKS: { season: number; name: string; pos: Pos }[] = [
  { season: 2014, name: "Peyton Manning", pos: "QB" },
  { season: 2014, name: "Calvin Johnson", pos: "WR" },
  { season: 2014, name: "Robert Quinn", pos: "EDGE" },
  { season: 2016, name: "Cam Newton", pos: "QB" },
  { season: 2016, name: "Antonio Brown", pos: "WR" },
  { season: 2016, name: "Aaron Donald", pos: "DT" },
  { season: 2016, name: "Von Miller", pos: "EDGE" },
  { season: 2019, name: "Patrick Mahomes", pos: "QB" },
  { season: 2019, name: "DeAndre Hopkins", pos: "WR" },
  { season: 2019, name: "Aaron Donald", pos: "DT" },
  { season: 2020, name: "Lamar Jackson", pos: "QB" },
  { season: 2020, name: "Michael Thomas", pos: "WR" },
  { season: 2020, name: "Christian McCaffrey", pos: "RB" },
  { season: 2022, name: "Aaron Rodgers", pos: "QB" },
  { season: 2022, name: "Cooper Kupp", pos: "WR" },
  { season: 2022, name: "Jonathan Taylor", pos: "RB" },
  { season: 2022, name: "T.J. Watt", pos: "EDGE" },
  { season: 2024, name: "Lamar Jackson", pos: "QB" },
  { season: 2024, name: "Tyreek Hill", pos: "WR" },
  { season: 2024, name: "Christian McCaffrey", pos: "RB" },
  { season: 2024, name: "Myles Garrett", pos: "EDGE" },
  { season: 2025, name: "Josh Allen", pos: "QB" },
  { season: 2025, name: "Ja'Marr Chase", pos: "WR" },
  { season: 2025, name: "Saquon Barkley", pos: "RB" },
];

/**
 * Real draft classes: who was drafted each spring (college.mts --drafted),
 * and the class still in school from ESPN's rosters and stats when
 * college.mts has pulled them. A save starting in season S carries every
 * class after S.
 */
function loadClasses(): DraftClassData[] {
  const dir = path.join(CACHE, "college");
  if (!fs.existsSync(dir)) return [];
  const out = new Map<number, DraftClassData>();
  for (const f of fs.readdirSync(dir)) {
    const m = /^drafted-(\d{4})\.json$/.exec(f);
    if (m) out.set(Number(m[1]), classFromDrafted(Number(m[1]), JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as DraftedRow[]));
  }
  for (const f of fs.readdirSync(dir)) {
    const m = /^prospects-(\d{4})\.json$/.exec(f);
    if (!m || out.has(Number(m[1]) + 1)) continue;
    const list = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as CollegeProspect[];
    if (list.length) out.set(Number(m[1]) + 1, classFromEspn(Number(m[1]), list));
  }
  return [...out.values()].sort((a, b) => a.season - b.season);
}

async function main() {
  const only = arg("--season") ? Number(arg("--season")) : null;
  const hindsight = process.argv.includes("--hindsight");
  const outDir = hindsight ? path.join(OUT, "hindsight") : OUT;
  const now = new Date();
  const current = now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const ctx: Ctx = { ...loadPeople(), adv: loadAdvanced() };
  console.log(`people ${ctx.people.size}`);
  const contracts = await loadContracts();
  console.log(`contracts ${contracts.size}`);
  const games = readCsv(path.join(CACHE, "schedules/games.csv"));
  const classes = loadClasses();
  console.log(`draft classes ${classes.map((c) => `${c.season}${c.source === "espn" ? " (ESPN)" : ""}`).join(", ") || "none"}`);

  // Positions as each season's roster listed them.
  const posBySeason = new Map<number, Map<string, Pos>>();
  const rosterPos = (season: number) => {
    if (posBySeason.has(season)) return posBySeason.get(season)!;
    const m = new Map<string, Pos>();
    for (const r of readCsv(path.join(CACHE, `rosters/roster_${season}.csv`))) {
      const person = ctx.people.get(r.gsis_id);
      const p = mapPos(r.position, r.depth_chart_position, person?.pff ?? "");
      if (p && r.gsis_id) m.set(r.gsis_id, p);
    }
    posBySeason.set(season, m);
    return m;
  };
  const rated = new Map<number, Map<string, SeasonRating>>();
  const ratingsFor = (season: number) => {
    if (!rated.has(season)) rated.set(season, rateSeason(ctx, season, rosterPos(season)));
    return rated.get(season)!;
  };

  const starts: { season: number; week: number }[] = [];
  for (let s = 2013; s <= current; s++) if (!only || s === only) starts.push({ season: s, week: 1 });
  // This week: the latest week the current season's rosters cover.
  if (!hindsight && (!only || only === current)) {
    const weekly = readCsv(path.join(CACHE, `weekly_rosters/roster_weekly_${current}.csv`));
    const latest = Math.max(0, ...weekly.filter((r) => r.game_type === "REG").map((r) => Number(r.week)));
    if (latest > 1) starts.push({ season: current, week: latest });
  }

  fs.mkdirSync(outDir, { recursive: true });
  const report: string[] = ["# Front Office bundle report", "", `Built ${now.toISOString()}`, ""];
  const manifest: { season: number; week: number; file: string; players: number; issues: number }[] = [];
  let failed = 0;

  for (const { season, week } of starts) {
    const allWeekly = readCsv(path.join(CACHE, `weekly_rosters/roster_weekly_${season}.csv`)).filter((r) => r.game_type === "REG");
    const rosterRows = allWeekly.length ? rosterAt(allWeekly, season, week) : readCsv(path.join(CACHE, `rosters/roster_${season}.csv`));
    // Ratings rest on completed seasons, plus this season's games so far
    // for a mid-season start.
    const kickoff = games.filter((r) => Number(r.season) === season && Number(r.week) === week && r.game_type === "REG")
      .map((r) => r.gameday).sort()[0] ?? null;
    const starters = startersAt(season, week, kickoff);
    const history = week > 1 || hindsight
      ? [ratingsFor(season), ratingsFor(season - 1), ratingsFor(season - 2)]
      : [ratingsFor(season - 1), ratingsFor(season - 2), ratingsFor(season - 3)];

    const players: BundlePlayer[] = [];
    const seen = new Set<string>();
    const build = (g: string, pos: Pos, teamAbbr: string | null, status: BundlePlayer["status"], expHint?: number) => {
      const person = ctx.people.get(g);
      const exp = expHint ?? (person?.rookieSeason ? Math.max(0, season - person.rookieSeason) : 0);
      const h = { seasons: history.map((m) => m.get(g)), pick: person?.pick ?? null, pos, exp, starter: starters.has(g) };
      const { ovr, confidence } = startingOverall(h);
      const attrs = startingAttributes(pos, h, ovr);
      const born = person?.born ?? null;
      const age = born ? seasonAge(born, season) : 26;
      const { contract, actual } = contractFor(contracts.get(g), season, person?.pick ?? null);
      players.push({
        id: g, name: person?.name ?? g, pos, born, team: teamAbbr, status,
        ovr, pot: initialPotential(pos, ovr, age), confidence: Math.round(confidence * 100) / 100,
        attrs, archetype: archetype(pos, attrs), exp, pick: person?.pick ?? null,
        draftYear: person?.draftYear ?? null, college: person?.college ?? null,
        contract: contract ?? (status === "ACT" && teamAbbr ? minimumDeal(season, exp) : null),
        capHitActual: contract ? actual : null,
      });
      seen.add(g);
    };

    for (const r of rosterRows) {
      const status = STATUS[r.status];
      if (!status || !r.gsis_id || seen.has(r.gsis_id)) continue;
      const person = ctx.people.get(r.gsis_id);
      const pos = mapPos(r.position, r.depth_chart_position, person?.pff ?? "");
      if (!pos) continue;
      build(r.gsis_id, pos, team(r.team), status, num(r.years_exp));
    }
    // Free agents: anyone rated last season who is on no roster now.
    const last = history[week > 1 || hindsight ? 1 : 0];
    for (const [g, s] of last) {
      if (seen.has(g) || s.observed == null) continue;
      const person = ctx.people.get(g);
      const pos = rosterPos(season - 1).get(g) ?? (person ? mapPos(person.position, "", person.pff) : null);
      if (!pos || !person?.born || seasonAge(person.born, season) > 36) continue;
      build(g, pos, null, "FA");
    }

    const seasonGames = games.filter((r) => Number(r.season) === season);
    const schedule: BundleGame[] = seasonGames.map((r) => {
      const wk = Number(r.week);
      const played = wk < week && r.home_score !== "";
      return {
        id: r.game_id, week: wk, type: r.game_type as BundleGame["type"], date: r.gameday,
        away: team(r.away_team), home: team(r.home_team),
        awayScore: played ? Number(r.away_score) : null, homeScore: played ? Number(r.home_score) : null,
        roof: r.roof || null, surface: r.surface || null, temp: num(r.temp) ?? null, wind: num(r.wind) ?? null,
      };
    });
    const teams: BundleTeam[] = [...new Set(seasonGames.filter((r) => r.game_type === "REG").flatMap((r) => [team(r.home_team), team(r.away_team)]))]
      .sort()
      .map((abbr) => {
        const g = seasonGames.find((r) => r.game_type === "REG" && Number(r.week) >= week && (team(r.home_team) === abbr || team(r.away_team) === abbr))
          ?? seasonGames.find((r) => team(r.home_team) === abbr || team(r.away_team) === abbr);
        const coach = g ? (team(g.home_team) === abbr ? g.home_coach : g.away_coach) : "";
        return { abbr, headCoach: coach || null };
      });

    const bundle: SeasonBundle = {
      version: BUNDLE_VERSION, season, week, builtAt: now.toISOString(),
      sources: ["nflverse (rosters, stats, snap counts, Next Gen Stats, PFR advanced stats, combine, schedules)", "OverTheCap via nflverse (contracts)"],
      teams, players, schedule,
      classes: classes.filter((c) => c.season > season),
      notes: [
        "Ratings are this game's own, built from each player's last three seasons of production and playing time.",
        "This season's cap figures are as recorded; later contract years can include restructures made after the start point.",
        "Players the contract feed does not cover are on one-year minimum deals.",
      ],
    };
    const issues = checkBundle(bundle);
    const errors = issues.filter((i) => i.level === "error");
    if (errors.length) failed++;
    const file = `season-${season}-w${String(week).padStart(2, "0")}.json.gz`;
    fs.writeFileSync(path.join(outDir, file), zlib.gzipSync(JSON.stringify(bundle)));
    manifest.push({ season, week, file, players: players.length, issues: issues.length });

    // Report: counts, issues, the top of each position, the star checks.
    const active = players.filter((p) => p.status === "ACT");
    report.push(`## ${season} week ${week}`, "",
      `${players.length} players (${active.length} active, ${players.filter((p) => p.status === "FA").length} free agents), ` +
      `${players.filter((p) => p.contract && p.capHitActual != null).length} with recorded contracts, ` +
      `${fs.statSync(path.join(outDir, file)).size >> 10} KB gzipped.`, "");
    for (const i of issues.slice(0, 15)) report.push(`- ${i.level}: ${i.message}`);
    if (issues.length > 15) report.push(`- and ${issues.length - 15} more`);
    report.push("", "| Pos | Top three |", "| --- | --- |");
    for (const pos of ["QB", "RB", "WR", "TE", "OT", "IOL", "EDGE", "DT", "LB", "CB", "S", "K", "P"] as Pos[]) {
      const top = active.filter((p) => p.pos === pos).sort((a, b) => b.ovr - a.ovr).slice(0, 3);
      report.push(`| ${pos} | ${top.map((p) => `${p.name} ${p.ovr}`).join(", ")} |`);
    }
    for (const star of STAR_CHECKS.filter((s) => s.season === season && week === 1)) {
      const pool = active.filter((p) => p.pos === star.pos).map((p) => p.ovr).sort((a, b) => a - b);
      const p = players.find((x) => x.name === star.name && x.pos === star.pos);
      if (!p) { report.push(`- star check: ${star.name} not found at ${star.pos}`); continue; }
      const pct = pool.filter((v) => v < p.ovr).length / Math.max(1, pool.length);
      report.push(`- star check: ${star.name} ${star.pos} ${p.ovr}, top ${Math.round((1 - pct) * 100)}% ${pct >= 0.85 ? "PASS" : "FAIL"}`);
    }
    report.push("");
    console.log(`${file}: ${players.length} players, ${errors.length} errors, ${issues.length - errors.length} warnings`);
    for (const e of errors.slice(0, 5)) console.log(`  ${e.message}`);
    void capHit;
  }

  if (hindsight) { console.log(`\nWrote ${manifest.length} hindsight bundles to ${path.relative(ROOT, outDir)}`); return; }
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify({ version: BUNDLE_VERSION, builtAt: now.toISOString(), starts: manifest }, null, 2));
  fs.writeFileSync(path.join(OUT, "report.md"), report.join("\n"));
  console.log(`\nWrote ${manifest.length} bundles to ${path.relative(ROOT, OUT)}; report in report.md`);
  if (failed) { console.log(`${failed} bundle(s) have errors`); process.exitCode = 1; }
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
