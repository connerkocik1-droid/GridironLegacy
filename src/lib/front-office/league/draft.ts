/**
 * College prospects, scouting and the draft.
 *
 * Classes: a real class comes from the bundle (who was really drafted that
 * spring, or ESPN's college rosters for the class still in school), padded
 * with generated players to a full pool of undrafted free agents; a class
 * with no real data is generated to match the real ones (position mix and
 * the spread of ratings by draft slot; see scripts/front-office/CLASSES.md).
 * Classes are held for the next two drafts; real classes further out wait
 * in `futureClasses` until they are close.
 *
 * Truth: a prospect's ratings come from where the consensus had him, his
 * combine and, when the college stats are in, his production, never from how
 * his NFL career went. Nobody sees the truth: every club sees its scouts'
 * read (scouting.ts), which narrows with time spent on him.
 *
 * Scouting: the user's scouts earn points each week of the season. Points go
 * on prospects one at a time or on a school's pro day; the combine, at the
 * new league year, makes every class member's numbers public and sharpens
 * every read. Computer clubs spread their scouts' time over the top of the
 * media board, each with its own lean.
 *
 * The draft: picks one at a time. A computer club takes the top player on
 * its own board: its read of each prospect, its needs and the value of the
 * position, with its GM's judgement in the mix. The user picks when on the
 * clock, or lets the staff pick from the user's board.
 */
import { clamp, fromState, gauss, seeded, type Rng } from "../rng";
import { initialPotential } from "../development";
import { rookieDeal } from "../contracts";
import { ovrFromPick, seasonAge } from "../ratings";
import { rateClass, scoutRead, type Read, type Scout } from "../scouting";
import { SCHOOLS, type ClassProspect, type Combine, type DraftClassData } from "../classes";
import { REGIONS } from "../college-espn";
import { POSITIONS, type Pos } from "../types";
import { gmSkill, hashOf } from "./market";
import { inventName } from "./names";
import { STARTERS, addEvent, indexByTeam, rosterOf, type TeamIndex } from "./roster";
import { aiDraftTrade } from "./trades";
import type { LeaguePlayer, LeagueState, LiveDraft, Prospect, ScoutingState } from "./state";

/**
 * Share of each position among players drafted 2014-2026, as the week-1
 * bundles place them in the game's positions (scripts/front-office/CLASSES.md).
 */
export const CLASS_MIX: Record<Pos, number> = {
  QB: 0.046, RB: 0.085, WR: 0.125, TE: 0.056, OT: 0.081, IOL: 0.096, EDGE: 0.103,
  DT: 0.101, LB: 0.096, CB: 0.121, S: 0.075, K: 0.007, P: 0.008,
};

/** Real rookies rate this much above the pick curve in their first week-1 bundle (CLASSES.md). */
const ROOKIE_LIFT = 2;

/** Combine means and spreads by position, drafted players 2013-2026. Lower is better for forty, cone and shuttle. */
type Norm = [number, number];
export const COMBINE_NORMS: Record<Pos, Partial<Record<keyof Combine, Norm>>> = {
  QB: { height: [74.9, 1.8], weight: [221, 10], forty: [4.8, 0.17], vertical: [31.8, 3.3], broad: [113.8, 7], cone: [7.11, 0.18], shuttle: [4.32, 0.15] },
  RB: { height: [70.6, 1.7], weight: [214, 13], forty: [4.53, 0.11], bench: [19.4, 5], vertical: [34.8, 3.3], broad: [121.1, 5.2], cone: [7.05, 0.2], shuttle: [4.28, 0.14] },
  WR: { height: [72.6, 2.3], weight: [200, 15.6], forty: [4.46, 0.09], bench: [15.1, 4.4], vertical: [36.2, 3], broad: [123.8, 5.7], cone: [6.94, 0.19], shuttle: [4.22, 0.14] },
  TE: { height: [76.5, 1.4], weight: [251, 8.4], forty: [4.71, 0.12], bench: [20.1, 4.2], vertical: [34, 3.1], broad: [118.9, 5.5], cone: [7.15, 0.19], shuttle: [4.37, 0.12] },
  OT: { height: [77.8, 1.1], weight: [315, 12], forty: [5.17, 0.16], bench: [24.4, 4.5], vertical: [29.1, 3.2], broad: [107.3, 6.3], cone: [7.76, 0.28], shuttle: [4.72, 0.18] },
  IOL: { height: [75.9, 1], weight: [312, 9.8], forty: [5.18, 0.16], bench: [26.9, 5.2], vertical: [28.7, 3], broad: [105.4, 6], cone: [7.73, 0.25], shuttle: [4.7, 0.16] },
  EDGE: { height: [75.8, 1.4], weight: [263, 15], forty: [4.75, 0.16], bench: [23.6, 4.6], vertical: [34, 3.2], broad: [118.8, 6.2], cone: [7.2, 0.23], shuttle: [4.38, 0.15] },
  DT: { height: [75.2, 1.5], weight: [308, 16], forty: [5.07, 0.17], bench: [27.1, 4.8], vertical: [29.5, 3], broad: [107.3, 6.5], cone: [7.72, 0.27], shuttle: [4.68, 0.17] },
  LB: { height: [73.8, 1.5], weight: [238, 8.8], forty: [4.63, 0.12], bench: [21.8, 3.9], vertical: [35.1, 3.1], broad: [121.1, 5.5], cone: [7.07, 0.2], shuttle: [4.29, 0.13] },
  CB: { height: [71.7, 1.6], weight: [193, 7.9], forty: [4.47, 0.08], bench: [14.7, 3.9], vertical: [36.6, 2.9], broad: [124.9, 5.5], cone: [6.93, 0.19], shuttle: [4.18, 0.14] },
  S: { height: [72.5, 1.5], weight: [206, 8.5], forty: [4.51, 0.09], bench: [17.2, 3.7], vertical: [36.2, 3.1], broad: [123.6, 6.3], cone: [6.95, 0.2], shuttle: [4.22, 0.13] },
  K: { height: [72.5, 2.2], weight: [197, 15] },
  P: { height: [74.3, 1.9], weight: [209, 10] },
};

/** How much a club values a player at each position, over his rating, when it drafts. */
const POS_VALUE: Record<Pos, number> = {
  QB: 3, EDGE: 1.5, OT: 1, CB: 1, WR: 0.5, DT: 0.5, S: 0, IOL: -0.5, LB: -0.5, TE: -0.5, RB: -0.5, K: -7, P: -8,
};

/** A full class: the draft and a pool of undrafted free agents behind it. */
export const CLASS_SIZE = 450;
/** Points a scout earns a week: base plus skill. */
const SCOUT_BASE = 3;
const SCOUT_SKILL = 4;
/** What a look costs, and what a pro day costs and gives each of the school's prospects. */
export const SCOUT_COST = 5;
export const PRO_DAY_COST = 8;
export const PRO_DAY_POINTS = 3;
/** Points every club gets on every prospect from the combine. */
const COMBINE_POINTS = 4;
/** Points a computer club's scouts spend over a season. */
const AI_SEASON_WEEKS = 20;
const BANK_LIMIT = 400;

const regionNames = Object.keys(REGIONS);

// ---------------------------------------------------------------- truth

/** Athletic testing against his position: about -3 to +3. */
export function athleticism(pos: Pos, c: Combine | null): number {
  if (!c) return 0;
  const n = COMBINE_NORMS[pos];
  const z: number[] = [];
  const add = (k: keyof Combine, lowerBetter: boolean) => {
    const v = c[k];
    const norm = n[k];
    if (v == null || !norm) return;
    z.push(((v - norm[0]) / norm[1]) * (lowerBetter ? -1 : 1));
  };
  add("forty", true); add("vertical", false); add("broad", false); add("cone", true); add("shuttle", true);
  if (!z.length) return 0;
  return clamp((z.reduce((a, b) => a + b, 0) / z.length) * 1.6, -3, 3);
}

const idSeed = (state: LeagueState, s: string) => Math.floor(hashOf(`${state.seed}:${s}`) * 4294967296);

/** Truth for one prospect: the consensus slot's rating, his testing, his production, and his own luck. */
function truthOf(state: LeagueState, p: ClassProspect, classOf: number, production?: number): { ovr: number; pot: number } {
  const rng = seeded(idSeed(state, `truth:${p.id}`));
  const consensus = ovrFromPick(p.rank) + ROOKIE_LIFT;
  const base = production == null ? consensus : 0.7 * consensus + 0.3 * production;
  const ovr = Math.round(clamp(base + athleticism(p.pos, p.combine) + gauss(rng) * 4.2, 44, 82));
  const age = seasonAge(p.born, classOf);
  const pot = clamp(initialPotential(p.pos, ovr, age) + Math.round(gauss(rng) * 4), ovr, 99);
  return { ovr, pot };
}

/** The media's board: the consensus, blurred. */
function mediaRanks(state: LeagueState, list: Array<{ id: string; rank: number }>): Map<string, number> {
  const scored = list.map((p) => {
    const rng = seeded(idSeed(state, `media:${p.id}`));
    return { id: p.id, s: Math.log(p.rank) + gauss(rng) * 0.25 };
  }).sort((a, b) => a.s - b.s);
  return new Map(scored.map((x, i) => [x.id, i + 1]));
}

// ---------------------------------------------------------------- classes

function makeCombine(pos: Pos, rng: Rng, skip: number): Combine {
  const n = COMBINE_NORMS[pos];
  const draw = (k: keyof Combine, dp: number): number | null => {
    const norm = n[k];
    if (!norm || rng() < skip) return null;
    return Math.round((norm[0] + gauss(rng) * norm[1]) * 10 ** dp) / 10 ** dp;
  };
  return {
    height: Math.round((n.height![0] + gauss(rng) * n.height![1])),
    weight: Math.round(n.weight![0] + gauss(rng) * n.weight![1]),
    forty: draw("forty", 2), bench: draw("bench", 0), vertical: draw("vertical", 1), broad: draw("broad", 0),
    cone: draw("cone", 2), shuttle: draw("shuttle", 2),
  };
}

/** Schools weighted by how many players they send to the draft, the top ones first. */
const SCHOOL_LIST = [...SCHOOLS.keys()];

function pickPos(rng: Rng, rank: number): Pos {
  for (;;) {
    let u = rng();
    let pos: Pos = "WR";
    for (const p of POSITIONS) { u -= CLASS_MIX[p]; if (u <= 0) { pos = p; break; } }
    // Kickers and punters go late, if at all.
    if ((pos === "K" || pos === "P") && rank < 90) continue;
    return pos;
  }
}

/** Invented prospects for ranks `from`..`to` of a class. */
function invent(state: LeagueState, season: number, from: number, to: number, salt: string): ClassProspect[] {
  const rng = seeded(idSeed(state, `class:${season}:${salt}`));
  const out: ClassProspect[] = [];
  for (let rank = from; rank <= to; rank++) {
    const pos = pickPos(rng, rank);
    // Schools near the top of the list send more players; the rest are spread thin.
    const i = Math.min(SCHOOL_LIST.length - 1, Math.floor(SCHOOL_LIST.length * rng() ** 2.2));
    const school = SCHOOL_LIST[i];
    const info = SCHOOLS.get(school)!;
    const age = 21 + Math.floor(rng() * 2.6);
    out.push({
      id: `GP-${season}-${salt}-${rank}`, name: inventName(rng), pos, born: `${season - age}-0${1 + Math.floor(rng() * 9)}-15`,
      school, level: info.level, region: info.region, rank, combine: makeCombine(pos, rng, rank > 260 ? 0.35 : 0.15),
    });
  }
  return out;
}

/** Add a class to the league: truth, media board, and generated players to fill it out. */
export function addClass(state: LeagueState, data: DraftClassData): void {
  const season = data.season;
  if (Object.values(state.prospects).some((p) => p.classOf === season)) return;
  const real = data.prospects;
  // Production, where the college stats are in, as a rating the consensus can be blended with.
  const withLines = real.filter((p) => p.lines?.length);
  const production = withLines.length
    ? rateClass(withLines.map((p) => ({ ...p, lines: p.lines! })), season)
    : new Map<string, { ovr: number }>();
  const filler = real.length < CLASS_SIZE ? invent(state, season, real.length + 1, CLASS_SIZE, "fill") : [];
  const all = [...real.map((p) => ({ p, real: true })), ...filler.map((p) => ({ p, real: false }))];
  const media = mediaRanks(state, all.map(({ p }) => p));
  for (const { p, real: isReal } of all) {
    const t = truthOf(state, p, season, production.get(p.id)?.ovr);
    state.prospects[p.id] = { ...p, classOf: season, ovr: t.ovr, pot: t.pot, media: media.get(p.id)!, real: isReal };
  }
}

/** A generated class for a spring with no real data. */
export function generateClass(state: LeagueState, season: number): DraftClassData {
  return { season, source: "drafted", prospects: invent(state, season, 1, CLASS_SIZE, "gen") };
}

/** The spring of the next draft: this spring during the league year, next spring in the season. */
export function upcomingClass(state: LeagueState): number {
  // In the offseason this spring's class is next, until its draft is on the record.
  const drafted = state.drafts.some((d) => d.season === state.season);
  return state.phase === "offseason" && state.offseason && !drafted ? state.season : state.season + 1;
}

/** Hold the next two classes: real ones when the bundle had them, else generated. */
export function ensureClasses(state: LeagueState): void {
  const first = upcomingClass(state);
  for (const season of [first, first + 1]) {
    if (Object.values(state.prospects).some((p) => p.classOf === season)) continue;
    const i = state.futureClasses.findIndex((c) => c.season === season);
    if (i >= 0) {
      addClass(state, state.futureClasses[i]);
      state.futureClasses.splice(i, 1);
    } else {
      addClass(state, generateClass(state, season));
    }
  }
  state.futureClasses = state.futureClasses.filter((c) => c.season > first);
}

export function classOf(state: LeagueState, season = upcomingClass(state)): Prospect[] {
  return Object.values(state.prospects).filter((p) => p.classOf === season);
}

// ---------------------------------------------------------------- scouts

/** Three scouts a club, each covering a region; computer clubs' quality follows the difficulty. */
export function makeScouts(state: LeagueState): void {
  const mean = { rookie: 0.42, pro: 0.52, "all-pro": 0.6, legend: 0.68 }[state.difficulty];
  for (const abbr of Object.keys(state.teams)) {
    const t = state.teams[abbr];
    if (t.scouts?.length) continue;
    const rng = seeded(idSeed(state, `scouts:${abbr}`));
    const centre = abbr === state.userTeam ? 0.55 : mean + (hashOf(`${state.seed}:${abbr}:gm`) - 0.5) * 0.25;
    const start = Math.floor(rng() * regionNames.length);
    t.scouts = [0, 1, 2].map((i) => ({
      name: inventName(rng),
      skill: Math.round(clamp(centre + gauss(rng) * 0.1, 0.2, 0.95) * 100) / 100,
      region: regionNames[(start + i * 2) % regionNames.length],
    }));
  }
}

export function weeklyPoints(scouts: Scout[] = []): number {
  return Math.round(scouts.reduce((s, x) => s + SCOUT_BASE + SCOUT_SKILL * x.skill, 0));
}

export function newScouting(): ScoutingState {
  return { bank: 0, points: {}, board: [], proDays: [], combineHeld: null };
}

/** A week of the season: the user's scouts earn their points. */
export function scoutingWeek(state: LeagueState): void {
  const s = state.scouting;
  s.bank = Math.min(BANK_LIMIT, s.bank + weeklyPoints(state.teams[state.userTeam]?.scouts));
}

/** The best of a club's scouts for this prospect: skill, and more for his own region. */
function scoutFor(scouts: Scout[], p: Prospect): Scout {
  let best = scouts[0];
  let bestScore = -1;
  for (const s of scouts) {
    const score = s.skill * (s.region === p.region ? 1.5 : 1);
    if (score > bestScore) { best = s; bestScore = score; }
  }
  return best ?? { name: "staff", skill: 0.4, region: "National" };
}

/** What everyone knows about a prospect without sending a scout: more for the names at the top. */
function publicPoints(state: LeagueState, p: Prospect): number {
  return 3 + 9 / (1 + (p.media - 1) / 24) + (state.scouting.combineHeld === p.classOf ? COMBINE_POINTS : 0);
}

/** Points a computer club's scouts put on a prospect over the season: the top of the media board, with its own lean. */
function aiPoints(state: LeagueState, abbr: string, p: Prospect): number {
  if (p.media > 180) return 0;
  const budget = AI_SEASON_WEEKS * weeklyPoints(state.teams[abbr].scouts);
  const lean = 0.4 + hashOf(`${state.seed}:${abbr}:${p.id}:lean`) * 1.2;
  return (budget / 27) * lean / Math.sqrt(p.media);
}

export function pointsOn(state: LeagueState, abbr: string, p: Prospect): number {
  if (abbr === state.userTeam) {
    const s = state.scouting;
    return (s.points[p.id] ?? 0) + (s.proDays.includes(p.school) && state.season === p.classOf ? PRO_DAY_POINTS : 0);
  }
  return aiPoints(state, abbr, p);
}

/** A club's read of a prospect. */
export function readOf(state: LeagueState, abbr: string, p: Prospect): Read {
  const scouts = state.teams[abbr]?.scouts ?? [];
  const points = publicPoints(state, p) + pointsOn(state, abbr, p);
  const teamSeed = idSeed(state, `team:${abbr}`);
  return scoutRead({ ovr: p.ovr, pot: p.pot }, { id: p.id, region: p.region }, scoutFor(scouts, p), points, teamSeed);
}

const mid = (r: [number, number]) => (r[0] + r[1]) / 2;
/** The single number a read comes to: mostly what he is, some of what he could be. */
export const readValue = (r: Read) => mid(r.ovr) * 0.55 + mid(r.pot) * 0.45;

export function scoutProspect(state: LeagueState, id: string, points = SCOUT_COST): void {
  const p = state.prospects[id];
  if (!p) throw new Error("No such prospect");
  if (p.classOf !== upcomingClass(state) && p.classOf !== upcomingClass(state) + 1) throw new Error(`${p.name} is not in a class being scouted`);
  if (state.draft) throw new Error("The draft has started");
  const s = state.scouting;
  if (s.bank < points) throw new Error(`Your scouts have ${s.bank} points left`);
  s.bank -= points;
  s.points[id] = (s.points[id] ?? 0) + points;
}

/** Send the scouts to a school's pro day: every prospect from there in this spring's class gets a look. */
export function attendProDay(state: LeagueState, school: string): void {
  const s = state.scouting;
  if (!(state.phase === "offseason" && state.offseason && state.offseason.stage !== "camp" && !state.draft)) {
    throw new Error("Pro days are in the spring, between the combine and the draft");
  }
  if (s.proDays.includes(school)) throw new Error(`Your scouts were already at ${school}`);
  if (!classOf(state).some((p) => p.school === school)) throw new Error(`Nobody from ${school} is in this class`);
  if (s.bank < PRO_DAY_COST) throw new Error(`Your scouts have ${s.bank} points left`);
  s.bank -= PRO_DAY_COST;
  s.proDays.push(school);
}

/** The combine, at the new league year: every number public, every read a little sharper. */
export function holdCombine(state: LeagueState): void {
  ensureClasses(state);
  state.scouting.combineHeld = state.season;
  state.scouting.proDays = [];
}

/** Set the user's big board (best first). */
export function setBoard(state: LeagueState, order: string[]): void {
  const season = upcomingClass(state);
  state.scouting.board = order.filter((id) => state.prospects[id]?.classOf === season);
}

// ---------------------------------------------------------------- boards

/** How much a club needs a player at a position: starters it lacks, or weak ones. */
function needAt(state: LeagueState, abbr: string, pos: Pos, index: TeamIndex): number {
  const at = rosterOf(state, abbr, "ACT", index).filter((p) => p.pos === pos).sort((a, b) => b.ovr - a.ovr);
  const n = STARTERS[pos];
  const starters = at.slice(0, n);
  const missing = n - starters.length;
  const weak = starters.filter((p) => p.ovr < 68).length;
  // A young franchise quarterback means no need, however good the prospect.
  if (pos === "QB" && starters[0] && starters[0].ovr >= 78 && seasonAge(starters[0].born, state.season) < 31) return -4;
  return clamp(missing * 2.5 + weak * 1.2 - Math.max(0, at.length - n * 2) * 0.5, -1, 4);
}

export interface BoardEntry { id: string; value: number; read: Read }

/**
 * A computer club's board for the class: its scouts' read, the value of the
 * position, its needs, and its GM's own judgement, best first.
 */
export function boardFor(state: LeagueState, abbr: string, index = indexByTeam(state), season = upcomingClass(state)): BoardEntry[] {
  const { noise } = gmSkill(state, abbr);
  const needs = new Map<Pos, number>(POSITIONS.map((pos) => [pos, needAt(state, abbr, pos, index)]));
  return classOf(state, season).map((p) => {
    const read = readOf(state, abbr, p);
    const taste = (hashOf(`${state.seed}:${abbr}:${p.id}:gm`) - 0.5) * noise * 0.8;
    return { id: p.id, read, value: readValue(read) + POS_VALUE[p.pos] + needs.get(p.pos)! + taste };
  }).sort((a, b) => b.value - a.value);
}

/** The user's board: the order set by hand, then everyone else by the scouts' read. */
export function userBoard(state: LeagueState, season = upcomingClass(state)): BoardEntry[] {
  const me = state.userTeam;
  const entries = classOf(state, season).map((p) => {
    const read = readOf(state, me, p);
    return { id: p.id, read, value: readValue(read) };
  });
  const hand = new Map(state.scouting.board.map((id, i) => [id, i]));
  return entries.sort((a, b) => {
    const ha = hand.get(a.id);
    const hb = hand.get(b.id);
    if (ha != null || hb != null) return (ha ?? Infinity) - (hb ?? Infinity);
    return b.value - a.value;
  });
}

// ---------------------------------------------------------------- the draft

/** Open the draft: the order with pick swaps and comp picks, and the class to choose from. */
export function openDraft(state: LeagueState, slots: Array<{ round: number; team: string; comp: boolean }>): void {
  ensureClasses(state);
  state.draft = { season: state.season, at: 0, picks: slots.map((s, i) => ({ pick: i + 1, round: s.round, team: s.team, comp: s.comp, player: null })) };
}

export function onTheClock(state: LeagueState): LiveDraft["picks"][number] | null {
  const d = state.draft;
  return d && d.at < d.picks.length ? d.picks[d.at] : null;
}

/** Turn the prospect into a player on the club that took him, on his rookie deal. */
function select(state: LeagueState, id: string): void {
  const d = state.draft!;
  const slot = d.picks[d.at];
  const p = state.prospects[id];
  if (!p || p.classOf !== d.season) throw new Error("That prospect is not in this draft");
  const player: LeaguePlayer = {
    id: p.id, name: p.name, pos: p.pos, born: p.born, team: slot.team, status: "ACT", ovr: p.ovr, pot: p.pot,
    confidence: 0.3, attrs: {}, archetype: "", exp: 0, pick: slot.pick, draftYear: d.season, college: p.school,
    contract: rookieDeal(slot.pick, d.season), capHitActual: null, injury: null,
  };
  state.players[id] = player;
  slot.player = id;
  slot.media = p.media;
  delete state.prospects[id];
  delete state.scouting.points[id];
  state.scouting.board = state.scouting.board.filter((x) => x !== id);
  if (slot.round === 1 || slot.team === state.userTeam) {
    addEvent(state, { kind: "draft", team: slot.team, player: id, text: `${slot.team} draft ${p.pos} ${p.name} (${p.school}) at No. ${slot.pick}.` });
  }
  d.at += 1;
}

/** The user's pick. */
export function makePick(state: LeagueState, id: string): void {
  const slot = onTheClock(state);
  if (!slot) throw new Error("The draft is not on");
  if (slot.team !== state.userTeam) throw new Error(`${slot.team} are on the clock`);
  select(state, id);
}

/** The club on the clock takes the top of its board (the user's staff use the user's board). */
export function autoPick(state: LeagueState, index = indexByTeam(state)): string {
  const slot = onTheClock(state);
  if (!slot) throw new Error("The draft is not on");
  const top = slot.team === state.userTeam ? userBoard(state, state.draft!.season)[0] : boardFor(state, slot.team, index, state.draft!.season)[0];
  if (!top) throw new Error("Nobody left to draft");
  const p = state.prospects[top.id];
  select(state, top.id);
  const list = index.get(slot.team) ?? [];
  list.push(state.players[p.id]);
  index.set(slot.team, list);
  return top.id;
}

/**
 * Run the draft: to the user's next pick ("user"), one pick ("next"), or to
 * the end with the staff picking for the user ("end"). Returns true once
 * every pick is in.
 */
export function runDraft(state: LeagueState, until: "user" | "next" | "end"): boolean {
  let index = indexByTeam(state);
  const rng = fromState(state.rng);
  let made = 0;
  for (;;) {
    let slot = onTheClock(state);
    if (!slot) return true;
    if (until === "user" && slot.team === state.userTeam) return false;
    if (until === "next" && made > 0) return false;
    // Now and then a club further back moves up into this pick.
    if (slot.team !== state.userTeam && slot.round <= 4 && rng() < DRAFT_TRADE_CHANCE && aiDraftTrade(state, rng)) {
      index = indexByTeam(state);
      slot = onTheClock(state)!;
    }
    autoPick(state, index);
    made++;
  }
}

/** Chance a pick in the first four rounds is traded on the clock. */
export const DRAFT_TRADE_CHANCE = 0.06;

/**
 * Close the draft: the rest of the class become undrafted free agents, the
 * draft goes in the record, and the class after next is added.
 */
export function closeDraft(state: LeagueState): void {
  const d = state.draft;
  if (!d) return;
  if (onTheClock(state)) runDraft(state, "end");
  for (const p of classOf(state, d.season)) {
    state.players[p.id] = {
      id: p.id, name: p.name, pos: p.pos, born: p.born, team: null, status: "FA", ovr: p.ovr, pot: p.pot,
      confidence: 0.2, attrs: {}, archetype: "", exp: 0, pick: null, draftYear: null, college: p.school,
      contract: null, capHitActual: null, injury: null,
    };
    delete state.prospects[p.id];
  }
  state.drafts.push({
    season: d.season,
    picks: d.picks.filter((x) => x.player).map((x) => {
      const p = state.players[x.player!];
      return { pick: x.pick, round: x.round, team: x.team, player: p.id, name: p.name, pos: p.pos, school: p.college ?? "", media: x.media ?? 0 };
    }),
  });
  state.drafts = state.drafts.slice(-3);
  state.scouting.points = {};
  state.scouting.board = [];
  state.draft = null;
  ensureClasses(state);
}
