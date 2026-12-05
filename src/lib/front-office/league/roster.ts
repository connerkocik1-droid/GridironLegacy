/**
 * Roster moves the season loop makes on its own: signing a free agent,
 * cutting a player, injured reserve. Phase 4 puts the same moves in the
 * player's hands with negotiation; until then the staff makes them.
 */
import { capHit, capSheet, marketValue, minSalary, release, type CapSheet, type Contract } from "../contracts";
import { clamp, fromState, gauss } from "../rng";
import { seasonAge } from "../ratings";
import { inventName } from "./names";
import type { Pos } from "../types";
import { EVENT_LIMIT, type LeagueEvent, type LeaguePlayer, type LeagueState } from "./state";

/** Starters at each position: the lineup the sim fields and the market shops for. */
export const STARTERS: Record<Pos, number> = {
  QB: 1, RB: 1, WR: 3, TE: 1, OT: 2, IOL: 3, EDGE: 2, DT: 2, LB: 3, CB: 3, S: 2, K: 1, P: 1,
};

/** Players a club keeps at each position at least. */
export const POSITION_MINIMUMS: Record<Pos, number> = {
  QB: 2, RB: 3, WR: 5, TE: 3, OT: 4, IOL: 5, EDGE: 4, DT: 4, LB: 4, CB: 5, S: 4, K: 1, P: 1,
};

export function addEvent(state: LeagueState, e: Omit<LeagueEvent, "season" | "week">) {
  state.events.push({ season: state.season, week: state.week, ...e });
  if (state.events.length > EVENT_LIMIT) state.events.splice(0, state.events.length - EVENT_LIMIT);
}

/** A plain deal: equal base salary each year, an optional signing bonus spread over the years, year one guaranteed. */
export function simpleContract(season: number, years: number, perYear: number, bonusShare = 0): Contract {
  const total = perYear * years;
  const bonus = Math.round(total * bonusShare);
  const base = Math.round((total - bonus) / years);
  const ys = Array.from({ length: years }, (_, i) => ({
    season: season + i,
    base,
    guaranteed: i === 0 ? base : 0,
  }));
  return {
    signed: season,
    years: ys,
    bonuses: bonus > 0 ? [{ label: "Signing bonus", amount: bonus, seasons: ys.map((y) => y.season).slice(0, 5) }] : [],
  };
}

export function minimumContract(season: number, exp: number): Contract {
  return simpleContract(season, 1, minSalary(exp, season));
}

/** Every club's players, built in one pass. Rebuild it after a move. */
export type TeamIndex = Map<string, LeaguePlayer[]>;

export function indexByTeam(state: LeagueState): TeamIndex {
  const out: TeamIndex = new Map();
  for (const abbr of Object.keys(state.teams)) out.set(abbr, []);
  for (const p of Object.values(state.players)) if (p.team) out.get(p.team)?.push(p);
  return out;
}

export function rosterOf(state: LeagueState, abbr: string, status: LeaguePlayer["status"] = "ACT", index?: TeamIndex): LeaguePlayer[] {
  const pool = index?.get(abbr) ?? Object.values(state.players).filter((p) => p.team === abbr);
  return pool.filter((p) => p.team === abbr && p.status === status);
}

/** A club's books for a season. */
export function capSheetOf(state: LeagueState, abbr: string, season = state.season, index?: TeamIndex): CapSheet {
  const pool = index?.get(abbr) ?? Object.values(state.players);
  const contracts = pool
    .filter((p) => p.team === abbr && p.contract && p.status !== "RET")
    .map((p) => p.contract!);
  const team = state.teams[abbr];
  const dead = team.dead.map((d) => ({ label: d.player, season: d.season, amount: d.amount }));
  // Until the season starts only the top 51 count; a league year still to come counts that way too.
  const offseason = season > state.season || (season === state.season && state.phase === "offseason" && state.offseason != null);
  const rollover = team.rollover?.season === season ? team.rollover.amount : 0;
  return capSheet(contracts, dead, season, { offseason, rollover });
}

export function capSpace(state: LeagueState, abbr: string, season = state.season, index?: TeamIndex): number {
  return capSheetOf(state, abbr, season, index).space;
}

/** How much a club wants to keep a player: rating, with age and cost counted against him. */
export function keepValue(p: LeaguePlayer, season: number): number {
  const age = seasonAge(p.born, season);
  const agePenalty = Math.max(0, age - 30) * 1.5;
  const cost = p.contract ? capHit(p.contract, season) / 1000 : 0;
  return p.ovr - agePenalty - cost * 0.15 + (p.pot - p.ovr) * 0.3;
}

/**
 * Is it past June 1 in the league year? From camp and through the season a
 * cut splits its dead money over this year and next.
 */
export function pastJune1(state: LeagueState): boolean {
  if (state.phase !== "offseason") return true;
  return state.offseason?.stage === "camp";
}

/**
 * Cut a player: dead money to his club, and he becomes a free agent. A
 * `designated` cut before June 1 keeps his whole hit on the books until June,
 * then charges this year only its own share and pushes the rest to next year.
 */
export function releasePlayer(state: LeagueState, id: string, reason = "released", designated = false) {
  const p = state.players[id];
  if (!p || !p.team) return;
  const team = state.teams[p.team];
  if (p.contract) {
    const after = pastJune1(state);
    const r = release(p.contract, state.season, after || designated);
    if (!after && designated) {
      const full = capHit(p.contract, state.season);
      team.dead.push({ season: state.season, amount: full, player: id, afterJune1: r.deadNow });
    } else if (r.deadNow > 0) {
      team.dead.push({ season: state.season, amount: r.deadNow, player: id });
    }
    if (r.deadNext > 0) team.dead.push({ season: state.season + 1, amount: r.deadNext, player: id });
  }
  addEvent(state, { kind: "release", team: p.team, player: id, text: `${p.team} ${reason} ${p.pos} ${p.name}.` });
  p.team = null;
  p.status = "FA";
  p.contract = null;
  p.capHitActual = null;
}

/** The free agent a club would sign at a position, best first, healthy only. */
export function bestFreeAgent(state: LeagueState, pos: Pos | null, exclude = new Set<string>()): LeaguePlayer | null {
  let best: LeaguePlayer | null = null;
  for (const p of Object.values(state.players)) {
    if (p.status !== "FA" || p.injury || exclude.has(p.id)) continue;
    if (pos && p.pos !== pos) continue;
    if (!best || p.ovr > best.ovr) best = p;
  }
  return best;
}

/** Sign a free agent: a minimum one-year deal unless he is good enough to ask for more and the club has room. */
export function signFreeAgent(state: LeagueState, abbr: string, id: string, why = "signed") {
  const p = state.players[id];
  const season = state.season;
  const room = capSpace(state, abbr);
  const min = minSalary(p.exp, season);
  // A free agent still unsigned once the season is on takes less than his market.
  const asks = Math.max(min, Math.round(marketValue(p.pos, p.ovr, season, p.exp) * 0.7 / 5) * 5);
  const perYear = asks <= room ? asks : min;
  const years = perYear > min && seasonAge(p.born, season) < 30 ? 2 : 1;
  p.contract = simpleContract(season, years, perYear, perYear > min ? 0.2 : 0);
  p.capHitActual = null;
  p.team = abbr;
  p.status = "ACT";
  addEvent(state, { kind: "signing", team: abbr, player: id, text: `${abbr} ${why} ${p.pos} ${p.name}.` });
}

/** The player a club would cut first to make room, never below a position's minimum. */
export function firstToCut(state: LeagueState, abbr: string, protect = new Set<string>(), index?: TeamIndex): LeaguePlayer | null {
  const active = rosterOf(state, abbr, "ACT", index);
  const count: Partial<Record<Pos, number>> = {};
  for (const p of active) count[p.pos] = (count[p.pos] ?? 0) + 1;
  let worst: LeaguePlayer | null = null;
  let worstV = Infinity;
  for (const p of active) {
    if (protect.has(p.id)) continue;
    if ((count[p.pos] ?? 0) <= POSITION_MINIMUMS[p.pos]) continue;
    const v = keepValue(p, state.season);
    if (v < worstV) { worst = p; worstV = v; }
  }
  return worst;
}

/** A player off the street when nobody at a position is left unsigned. */
export function streetFreeAgent(state: LeagueState, pos: Pos): LeaguePlayer {
  const rng = fromState(state.rng);
  const age = 25 + Math.floor(rng() * 5);
  const ovr = Math.round(clamp(50 + gauss(rng) * 3, 42, 58));
  const id = `FO-${state.nextId++}`;
  const p: LeaguePlayer = {
    id, name: inventName(rng), pos, born: `${state.season - age}-06-15`, team: null, status: "FA",
    ovr, pot: ovr, confidence: 0.2, attrs: {}, archetype: "", exp: 2, pick: null, draftYear: null,
    college: null, contract: null, capHitActual: null, injury: null,
  };
  state.players[id] = p;
  return p;
}

/**
 * Set a position's depth order by hand. Ids not on the club's active roster
 * at that position are dropped; an empty order goes back to by-overall.
 */
export function setDepth(state: LeagueState, abbr: string, pos: Pos, order: string[]): void {
  const team = state.teams[abbr];
  if (!team) throw new Error(`unknown club ${abbr}`);
  const valid = order.filter((id, i) => {
    const p = state.players[id];
    return p && p.team === abbr && p.pos === pos && p.status === "ACT" && order.indexOf(id) === i;
  });
  if (valid.length) team.depth[pos] = valid;
  else delete team.depth[pos];
}
