/**
 * The offseason, from the Super Bowl to week 1 of the next season, in the
 * steps the real league year takes:
 *
 *  1. New league year (`beginLeagueYear`): seasons are booked into careers,
 *     injuries heal, players retire and develop, unspent room rolls over, and
 *     money left in void years lands as dead money. Every computer club
 *     settles its expiring deals: re-sign, tag, tender, or let him go. The
 *     user's expiring players wait for the user (stage "re-sign").
 *  2. Free agency (`openFreeAgency`, `advanceMarket`): the user's players
 *     still unsigned hit the market with everyone else's, and the market runs
 *     round by round (market.ts).
 *  3. The draft and camp (`finishFreeAgency`): the last rounds run,
 *     compensatory picks are awarded for next year, the draft is held with
 *     this year's comp picks and pick swaps, post-June 1 cuts come off the
 *     books, and camp opens (stage "camp").
 *  4. Week 1 (`startSeason`): every roster to 53 and the schedule built by the
 *     formula from last season's finish.
 *
 * `advanceOffseason` runs whatever is left in one go, with the staff making
 * the user's decisions, so a save can still play season after season.
 * Phase 5 replaces the generated draft with real classes and a draft room.
 */
import { capFor, capHit, lastRealSeason, marketValue, minSalary, restructure, rookieDeal, tagAmount, tagContract, voidAcceleration } from "../contracts";
import { progress, initialPotential, retirementChance } from "../development";
import { eraFor } from "../eras";
import { clamp, gauss, type Rng } from "../rng";
import { seasonAge } from "../ratings";
import { generateSchedule } from "../season/schedule";
import { RELOCATIONS } from "../season/teams";
import { leagueNorms } from "../sim/team";
import { POSITIONS, type Player, type Pos } from "../types";
import { lineupFor, rngOf, standingsOf } from "./league";
import {
  MARKET_ROUNDS, aiBids, compPicks, decayAsks, decide, newEntry, serviceClass, tenderAmount, tenderContract,
} from "./market";
import { inventName } from "./names";
import {
  POSITION_MINIMUMS, addEvent, capSheetOf, capSpace, firstToCut, indexByTeam, keepValue, releasePlayer,
  rosterOf, signFreeAgent, simpleContract, streetFreeAgent, type TeamIndex,
} from "./roster";
import type { CareerLine, LeaguePlayer, LeagueState, OffseasonState } from "./state";

/** Share of a real draft class at each position (2013 to 2025 drafts). */
const DRAFT_MIX: Record<Pos, number> = {
  QB: 0.05, RB: 0.08, WR: 0.13, TE: 0.06, OT: 0.08, IOL: 0.09, EDGE: 0.1,
  DT: 0.08, LB: 0.09, CB: 0.12, S: 0.08, K: 0.02, P: 0.02,
};

function bookCareers(state: LeagueState) {
  for (const [id, line] of Object.entries(state.stats)) {
    const compact: CareerLine["line"] = {};
    for (const [k, v] of Object.entries(line)) {
      if (k === "team" || k === "games") continue;
      if (typeof v === "number" && v !== 0) (compact as Record<string, number>)[k] = Math.round(v * 10) / 10;
    }
    (state.careers[id] ??= []).push({ season: state.season, team: line.team, games: line.games, line: compact });
  }
  state.stats = {};
  state.teamStats = {};
}

function retire(state: LeagueState, rng: Rng) {
  for (const p of Object.values(state.players)) {
    if (p.status === "RET") continue;
    let chance = retirementChance(p as Player, state.season);
    if (!p.team) chance = Math.min(0.95, chance + (p.ovr < 60 ? 0.35 : 0.15));
    if (rng() >= chance) continue;
    // A player who never took a snap in the save leaves no record to keep.
    if (!state.careers[p.id] && !p.team) { delete state.players[p.id]; continue; }
    if (p.team) addEvent(state, { kind: "retirement", team: p.team, player: p.id, text: `${p.pos} ${p.name} retires.` });
    p.status = "RET";
    p.team = null;
    p.contract = null;
    p.injury = null;
  }
}

function develop(state: LeagueState, rng: Rng) {
  const next = state.season + 1;
  for (const p of Object.values(state.players)) {
    if (p.status === "RET") continue;
    const { player } = progress(p as Player, next, rng);
    const delta = player.ovr - p.ovr;
    if (delta) {
      // Attributes move with the overall; the sim reads attributes.
      for (const k of Object.keys(p.attrs)) p.attrs[k] = Math.round(clamp(p.attrs[k] + delta * 1.1, 30, 99) * 10) / 10;
    }
    p.ovr = player.ovr;
    p.pot = player.pot;
    p.exp = player.exp;
  }
}

/** Every contracted player's cap hit at a position this league year, for tag prices. */
export function positionCapHits(state: LeagueState, pos: Pos): number[] {
  return Object.values(state.players)
    .filter((p) => p.pos === pos && p.contract && p.status !== "RET")
    .map((p) => capHit(p.contract!, state.season));
}

/** A tag's price for him this year: off the position's top hits, and higher for a second or third straight tag. */
export function tagPrice(state: LeagueState, p: LeaguePlayer, kind: "franchise" | "transition", priorHit: number): number {
  const straight = (p.tagged ?? []).filter((s) => s >= state.season - 2).length;
  const factor = straight >= 2 ? 1.44 : 1.2;
  // The real price averages five years of cap shares, so it trails the market today.
  const base = tagAmount(kind, positionCapHits(state, p.pos), 0) * 0.8;
  return Math.round(Math.max(base, priorHit * factor) / 5) * 5;
}

/**
 * A computer club's expiring deals: keep the players who would start or
 * rotate for it next year, at market rates if it can, with the tag for a star
 * it cannot sign; tender the restricted ones it wants; let the rest go.
 */
function aiExpiring(state: LeagueState, abbr: string, ending: LeaguePlayer[], priorHits: Record<string, number>, rng: Rng, index: TeamIndex) {
  const season = state.season;
  const off = state.offseason!;
  const staying = (index.get(abbr) ?? []).filter((p) => p.status !== "RET" && p.contract && !ending.includes(p));
  const depthAt = (pos: Pos, p: LeaguePlayer) => staying.filter((x) => x.pos === pos && x.ovr > p.ovr).length;
  for (const p of ending.slice().sort((a, b) => keepValue(b, season) - keepValue(a, season))) {
    const age = seasonAge(p.born, season);
    const need = Math.max(2, POSITION_MINIMUMS[p.pos]);
    const wanted = depthAt(p.pos, p) < need && p.ovr >= 58 && age <= 34;
    const kind = serviceClass(p.exp);
    const room = capSpace(state, abbr, season, index);
    if (wanted && kind !== "ufa") {
      const level = kind === "erfa" ? "erfa" : p.ovr >= 78 ? "first" : p.ovr >= 70 ? "second" : "rofr";
      const amount = tenderAmount(level, p, season);
      if (amount <= room) {
        p.contract = tenderContract(season, amount);
        staying.push(p);
        if (level !== "erfa") off.market[p.id] = { ...newEntry(p, season, abbr, false), rfa: { team: abbr, level } };
        continue;
      }
    }
    const perYear = Math.round(marketValue(p.pos, p.ovr, season, p.exp) * (0.9 + 0.2 * rng()) / 5) * 5;
    if (wanted && perYear <= room + 5_000 && rng() < 0.7) {
      const years = age <= 26 ? 4 : age <= 29 ? 3 : age <= 31 ? 2 : 1;
      p.contract = simpleContract(season, years, perYear, years > 1 ? 0.3 : 0);
      staying.push(p);
      addEvent(state, { kind: "re-signing", team: abbr, player: p.id, text: `${abbr} re-sign ${p.pos} ${p.name} (${years} yr).` });
      continue;
    }
    if (wanted && p.ovr >= 80 && age <= 30 && !off.tags[abbr]) {
      const price = tagPrice(state, p, "franchise", priorHits[p.id] ?? 0);
      if (price <= room) {
        p.contract = tagContract("franchise", season, price);
        p.tagged = [...(p.tagged ?? []), season];
        off.tags[abbr] = p.id;
        staying.push(p);
        addEvent(state, { kind: "tag", team: abbr, player: p.id, text: `${abbr} franchise tag ${p.pos} ${p.name}.` });
        continue;
      }
    }
    letGo(state, p, abbr, kind === "ufa");
  }
}

/** His deal ran out and his club let him go: onto the market, remembered for comp picks. */
function letGo(state: LeagueState, p: LeaguePlayer, from: string, ufa: boolean) {
  p.team = null;
  p.status = "FA";
  p.contract = null;
  p.capHitActual = null;
  state.offseason!.market[p.id] = newEntry(p, state.season, from, ufa);
}

/**
 * A computer club over the line before free agency makes room: restructures
 * its biggest salaries, then cuts the players who cost more than they give.
 */
function aiClearRoom(state: LeagueState, abbr: string, index: TeamIndex) {
  const season = state.season;
  const target = Math.round(capFor(season) * 0.02);
  const players = () => (index.get(abbr) ?? []).filter((p) => p.team === abbr && p.contract && p.status !== "RET");
  let space = capSpace(state, abbr, season, index);
  if (space >= target) return;
  const bigBases = players()
    .filter((p) => !p.contract!.tag && !p.contract!.rookie && lastRealSeason(p.contract!) > season)
    .map((p) => ({ p, base: p.contract!.years.find((y) => y.season === season)?.base ?? 0 }))
    .filter((x) => x.base > minSalary(x.p.exp, season) + 2_000)
    .sort((a, b) => b.base - a.base)
    .slice(0, 3);
  for (const { p } of bigBases) {
    if (space >= target) break;
    p.contract = restructure(p.contract!, season, { exp: p.exp });
    addEvent(state, { kind: "restructure", team: abbr, player: p.id, text: `${abbr} restructure ${p.pos} ${p.name}'s deal.` });
    space = capSpace(state, abbr, season, index);
  }
  for (let guard = 0; guard < 8 && space < 0; guard++) {
    const cut = firstToCut(state, abbr, new Set(), index);
    if (!cut || !cut.contract || capHit(cut.contract, season) <= 0) break;
    releasePlayer(state, cut.id, "release");
    index.set(abbr, (index.get(abbr) ?? []).filter((x) => x.id !== cut.id));
    space = capSpace(state, abbr, season, index);
  }
}

/** Draft order: worst record first, playoff clubs by how far they went, champion last. */
function draftOrder(state: LeagueState): string[] {
  const summary = state.history[state.history.length - 1];
  const st = standingsOf(state);
  const playoffClubs = new Set([...(summary.seeds?.AFC ?? []), ...(summary.seeds?.NFC ?? [])]);
  const exitRound = (t: string) => {
    const lost = summary.playoffs.find((g) => (g.homeScore > g.awayScore ? g.away : g.home) === t);
    return lost ? ["WC", "DIV", "CON", "SB"].indexOf(lost.round) : 4;
  };
  const nonPlayoff = st.rankWithin(Object.keys(state.teams).filter((t) => !playoffClubs.has(t)), "wildcard").reverse();
  // Within a round, the worse regular season picks first.
  const recordRank = st.rankWithin([...playoffClubs], "wildcard").reverse();
  const playoff = [...playoffClubs].sort((a, b) => exitRound(a) - exitRound(b) || recordRank.indexOf(a) - recordRank.indexOf(b));
  return [...nonPlayoff, ...playoff];
}

function pickPosition(rng: Rng): Pos {
  let u = rng();
  for (const pos of POSITIONS) { u -= DRAFT_MIX[pos]; if (u <= 0) return pos; }
  return "WR";
}

/** This year's draft, in order: each round's slots with pick swaps applied, then that round's comp picks. */
export function draftSlots(state: LeagueState, order: string[]): Array<{ round: number; team: string; comp: boolean }> {
  const season = state.season;
  const out: Array<{ round: number; team: string; comp: boolean }> = [];
  for (let round = 1; round <= 7; round++) {
    for (const abbr of order) {
      const moved = state.pickMoves.find((m) => m.season === season && m.round === round && m.from === abbr);
      out.push({ round, team: moved ? moved.to : abbr, comp: false });
    }
    for (const c of state.compPicks.filter((c) => c.season === season && c.round === round).sort((a, b) => b.apy - a.apy)) {
      if (state.teams[c.team]) out.push({ round, team: c.team, comp: true });
    }
  }
  return out;
}

function draft(state: LeagueState, rng: Rng, order: string[]) {
  const season = state.season;
  draftSlots(state, order).forEach(({ round, team: abbr }, i) => {
    const pick = i + 1;
    const pos = pickPosition(rng);
    // Rookies drafted early start better; spread is wide at every slot.
    const ovr = Math.round(clamp(69 - 4.2 * Math.log(pick) + gauss(rng) * 4.5, 42, 82));
    const age = 21 + Math.floor(rng() * 3);
    const pot = clamp(initialPotential(pos, ovr, age) + Math.round(gauss(rng) * 4), ovr, 99);
    const id = `FO-${state.nextId++}`;
    const p: LeaguePlayer = {
      id, name: inventName(rng), pos, born: `${season - age}-0${1 + Math.floor(rng() * 9)}-15`,
      team: abbr, status: "ACT", ovr, pot, confidence: 0.3, attrs: {}, archetype: "",
      exp: 0, pick, draftYear: season, college: null, contract: rookieDeal(pick, season),
      capHitActual: null, injury: null,
    };
    state.players[id] = p;
    if (round === 1) addEvent(state, { kind: "draft", team: abbr, player: id, text: `${abbr} draft ${pos} ${p.name} at No. ${pick}.` });
  });
}

/** Every club to exactly 53 active players with every position covered. */
export function fillRosters(state: LeagueState) {
  const size = eraFor(state.season).activeRoster;
  const index = indexByTeam(state);
  for (const abbr of Object.keys(state.teams)) {
    for (const p of rosterOf(state, abbr, "DEV", index)) p.status = "ACT";
    for (const p of rosterOf(state, abbr, "RES", index)) p.status = "ACT";
    let active = rosterOf(state, abbr, "ACT", index);
    while (active.length > size) {
      const cut = firstToCut(state, abbr, new Set(), index);
      if (!cut) break;
      releasePlayer(state, cut.id);
      active = rosterOf(state, abbr, "ACT", index);
    }
  }
  // Clubs short of players sign free agents in turn, neediest position first.
  const pool = Object.values(state.players).filter((p) => p.status === "FA" && !p.injury).sort((a, b) => b.ovr - a.ovr);
  const take = (pos: Pos | null) => {
    const i = pool.findIndex((p) => p.status === "FA" && (!pos || p.pos === pos));
    return i < 0 ? null : pool.splice(i, 1)[0];
  };
  const sign = (abbr: string, p: LeaguePlayer) => {
    signFreeAgent(state, abbr, p.id);
    index.get(abbr)!.push(p);
  };
  for (let pass = 0; pass < 60; pass++) {
    let signed = false;
    for (const abbr of Object.keys(state.teams)) {
      const active = rosterOf(state, abbr, "ACT", index);
      const count = (pos: Pos) => active.filter((p) => p.pos === pos).length;
      const short = POSITIONS.filter((pos) => count(pos) < POSITION_MINIMUMS[pos])
        .sort((a, b) => (count(a) - POSITION_MINIMUMS[a]) - (count(b) - POSITION_MINIMUMS[b]));
      if (active.length >= size && !short.length) continue;
      if (active.length >= size) {
        // Full but missing a position: make room first.
        const cut = firstToCut(state, abbr, new Set(), index);
        if (!cut) continue;
        releasePlayer(state, cut.id);
      }
      const pos = short[0] ?? null;
      const fa = take(pos) ?? (pos ? streetFreeAgent(state, pos) : take(null));
      if (!fa) continue;
      sign(abbr, fa);
      signed = true;
    }
    if (!signed) break;
  }
}

/** Undrafted rookies: enough of a pool that every club can fill its roster and cover injuries. */
function undrafted(state: LeagueState, rng: Rng) {
  const next = state.season;
  for (let i = 0; i < 320; i++) {
    const pos = pickPosition(rng);
    const age = 22 + Math.floor(rng() * 2);
    const ovr = Math.round(clamp(52 + gauss(rng) * 4, 42, 64));
    const id = `FO-${state.nextId++}`;
    state.players[id] = {
      id, name: inventName(rng), pos, born: `${next - age}-0${1 + Math.floor(rng() * 9)}-15`,
      team: null, status: "FA", ovr, pot: clamp(initialPotential(pos, ovr, age) + Math.round(gauss(rng) * 4), ovr, 99),
      confidence: 0.2, attrs: {}, archetype: "", exp: 0, pick: null, draftYear: null, college: null,
      contract: null, capHitActual: null, injury: null,
    };
  }
}

function relocate(state: LeagueState, season: number, off: OffseasonState) {
  for (const r of RELOCATIONS) {
    if (r.season !== season || !state.teams[r.from]) continue;
    const t = state.teams[r.from];
    delete state.teams[r.from];
    t.abbr = r.to;
    state.teams[r.to] = t;
    for (const p of Object.values(state.players)) if (p.team === r.from) p.team = r.to;
    if (state.userTeam === r.from) state.userTeam = r.to;
    off.draftOrder = off.draftOrder.map((t) => (t === r.from ? r.to : t));
    if (off.places[r.from] != null) { off.places[r.to] = off.places[r.from]; delete off.places[r.from]; }
    addEvent(state, { kind: "relocation", team: r.to, text: `The ${r.from} club moves and becomes ${r.to}.` });
  }
}

/**
 * The new league year. Runs after the Super Bowl; ends with every computer
 * club's expiring deals settled and the user's waiting (stage "re-sign").
 */
export function beginLeagueYear(state: LeagueState): void {
  if (state.phase !== "offseason" || state.offseason) throw new Error("the league year has already begun");
  const rng = rngOf(state);
  const st = standingsOf(state);
  const places: Record<string, number> = {};
  for (const order of Object.values(st.divisions())) order.forEach((t, i) => { places[t] = i + 1; });
  const off: OffseasonState = {
    stage: "re-sign", draftOrder: draftOrder(state), places, round: 0, expiring: [], market: {}, signings: [],
    drafted: false, tags: {}, priorHits: {},
  };
  const old = state.season;
  const rollover: Record<string, number> = {};
  for (const abbr of Object.keys(state.teams)) rollover[abbr] = Math.max(0, capSheetOf(state, abbr, old).space);

  bookCareers(state);
  for (const p of Object.values(state.players)) p.injury = null;
  retire(state, rng);
  develop(state, rng);

  const next = old + 1;
  state.season = next;
  state.week = 0;
  state.offseason = off;
  state.schedule = [];
  state.seeds = null;
  relocate(state, next, off);
  for (const [abbr, t] of Object.entries(state.teams)) {
    const was = rollover[abbr] != null ? abbr : RELOCATIONS.find((r) => r.to === abbr && r.season === next)?.from;
    t.irReturns = 0;
    t.rollover = { season: next, amount: was ? rollover[was] ?? 0 : 0 };
    t.june1Cuts = { season: next, count: 0 };
    t.dead = t.dead.filter((d) => d.season >= next - 1);
  }
  state.compPicks = state.compPicks.filter((c) => c.season >= next);
  state.talks = {};
  state.pickMoves = state.pickMoves.filter((m) => m.season >= next);

  // Deals that ran out: money left in void years lands now, then each club decides.
  const priorHits: Record<string, number> = {};
  const endingBy = new Map<string, LeaguePlayer[]>();
  for (const p of Object.values(state.players)) {
    if (!p.team || p.status === "RET" || (p.contract && lastRealSeason(p.contract) >= next)) continue;
    if (p.contract) {
      priorHits[p.id] = capHit(p.contract, old);
      const v = voidAcceleration(p.contract);
      if (v && v.season === next) state.teams[p.team].dead.push({ season: next, amount: v.amount, player: p.id });
    }
    p.contract = null;
    p.capHitActual = null;
    const list = endingBy.get(p.team) ?? [];
    list.push(p);
    endingBy.set(p.team, list);
  }
  off.priorHits = priorHits;
  const index = indexByTeam(state);
  for (const abbr of Object.keys(state.teams)) {
    const ending = endingBy.get(abbr) ?? [];
    if (abbr === state.userTeam) {
      off.expiring = ending.sort((a, b) => b.ovr - a.ovr).map((p) => p.id);
      for (const p of ending) off.market[p.id] = newEntry(p, next, abbr, serviceClass(p.exp) === "ufa");
      continue;
    }
    aiExpiring(state, abbr, ending, priorHits, rng, index);
    aiClearRoom(state, abbr, index);
  }
}

/** The staff settles the user's expiring deals the way a computer club would. */
export function staffResign(state: LeagueState): void {
  const off = state.offseason;
  if (!off || off.stage !== "re-sign") return;
  const ending = off.expiring.map((id) => state.players[id]).filter((p) => p && !p.contract && p.team === state.userTeam);
  for (const p of ending) delete off.market[p.id];
  aiExpiring(state, state.userTeam, ending, off.priorHits, rngOf(state), indexByTeam(state));
  off.expiring = [];
}

/** Free agency opens: the user's players still unsigned go to the market with everyone else. */
export function openFreeAgency(state: LeagueState): void {
  const off = state.offseason;
  if (!off || off.stage !== "re-sign") throw new Error("free agency is not next");
  const rng = rngOf(state);
  for (const id of off.expiring) {
    const p = state.players[id];
    if (!p || p.contract || p.team !== state.userTeam) continue;
    const e = off.market[id] ?? newEntry(p, state.season, state.userTeam, serviceClass(p.exp) === "ufa");
    p.team = null;
    p.status = "FA";
    off.market[id] = e;
    addEvent(state, { kind: "release", team: state.userTeam, player: id, text: `${p.pos} ${p.name} leaves ${state.userTeam} for free agency.` });
  }
  off.expiring = [];
  for (const p of Object.values(state.players)) {
    if (p.status === "FA" && !off.market[p.id]) off.market[p.id] = newEntry(p, state.season, null, false);
  }
  off.stage = "free-agency";
  off.round = 0;
  aiBids(state, rng);
}

/** One round of the market: players decide, asks fall, and the clubs make the next round's offers. */
export function advanceMarket(state: LeagueState): void {
  const off = state.offseason;
  if (!off || off.stage !== "free-agency") throw new Error("free agency is not open");
  if (off.round >= MARKET_ROUNDS.length - 1) { finishFreeAgency(state); return; }
  const rng = rngOf(state);
  decide(state);
  decayAsks(state);
  off.round += 1;
  aiBids(state, rng);
}

/**
 * The rest of the market, then the draft: comp picks for next year, this
 * year's draft, undrafted rookies, post-June 1 cuts off the books, and camp.
 */
export function finishFreeAgency(state: LeagueState): void {
  const off = state.offseason;
  if (!off || off.stage !== "free-agency") throw new Error("free agency is not open");
  const rng = rngOf(state);
  while (off.round < MARKET_ROUNDS.length - 1) {
    decide(state);
    decayAsks(state);
    off.round += 1;
    aiBids(state, rng);
  }
  decide(state);
  for (const e of Object.values(off.market)) { e.bids = []; delete e.rfa; }

  const comps = compPicks(state);
  state.compPicks.push(...comps);
  for (const c of comps) {
    addEvent(state, { kind: "comp-pick", team: c.team, player: c.player, text: `${c.team} get a round ${c.round} compensatory pick for ${c.season}.` });
  }
  draft(state, rng, off.draftOrder);
  undrafted(state, rng);
  off.drafted = true;
  for (const p of Object.values(state.players)) {
    if (p.status === "FA" && !off.market[p.id]) off.market[p.id] = newEntry(p, state.season, null, false);
  }
  decayAsks(state, 2);
  for (const t of Object.values(state.teams)) {
    for (const d of t.dead) if (d.afterJune1 != null && d.season === state.season) { d.amount = d.afterJune1; delete d.afterJune1; }
  }
  off.stage = "camp";
}

/** Camp breaks: every roster to 53, the schedule by the formula, and week 1. */
export function startSeason(state: LeagueState): void {
  const off = state.offseason;
  if (!off || off.stage !== "camp") throw new Error("camp is not open");
  const rng = rngOf(state);
  fillRosters(state);
  for (const t of Object.values(state.teams)) {
    // Depth charts set by hand name players who may have left; drop them.
    for (const pos of Object.keys(t.depth) as Pos[]) {
      t.depth[pos] = (t.depth[pos] ?? []).filter((id) => state.players[id]?.team === t.abbr);
    }
  }
  state.schedule = generateSchedule(state.season, off.places, rng).map((g) => ({ ...g, result: null }));
  state.offseason = null;
  state.week = 1;
  state.phase = "regular";
  state.seeds = null;
  state.norms = leagueNorms(Object.keys(state.teams).map((t) => lineupFor(state, t)));
}

/** Run whatever is left of the offseason, the staff deciding for the user, and start the next season. */
export function advanceOffseason(state: LeagueState): void {
  if (state.phase !== "offseason") throw new Error("the season is not over");
  if (!state.offseason) beginLeagueYear(state);
  if (state.offseason!.stage === "re-sign") { staffResign(state); openFreeAgency(state); }
  if (state.offseason!.stage === "free-agency") finishFreeAgency(state);
  startSeason(state);
}
