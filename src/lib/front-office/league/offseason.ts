/**
 * The offseason, from the Super Bowl to week 1 of the next season.
 *
 * Phase 3 runs it in one step, with the staff making every decision, so a
 * save can play season after season:
 *
 *  1. Book every player's season into his career and heal every injury.
 *  2. Retirements (development.ts), more likely for the old, the fading and
 *     the unsigned.
 *  3. Development: each player ages a year and moves toward or away from
 *     his potential; his attributes move with his overall.
 *  4. Expiring contracts: each club re-signs the players it wants to keep,
 *     at market rates; the rest become free agents.
 *  5. Draft: seven rounds in reverse order of finish (champion last), from a
 *     generated class, on slotted rookie deals.
 *  6. Rosters to 53: clubs over cut the players they value least; clubs
 *     under sign the best free agents at the positions they lack.
 *  7. Clubs that really moved change their code, the new schedule is built
 *     by the formula from this season's finish, and week 1 begins.
 *
 * Phase 4 (free agency and the negotiation room) and Phase 5 (real college
 * classes and the draft room) replace steps 4 to 6 with the full systems
 * and put the user's club in charge of its own moves.
 */
import { lastRealSeason, marketValue, rookieDeal } from "../contracts";
import { progress, initialPotential, retirementChance } from "../development";
import { eraFor } from "../eras";
import { clamp, gauss, type Rng } from "../rng";
import { seasonAge } from "../ratings";
import { generateSchedule } from "../season/schedule";
import { RELOCATIONS } from "../season/teams";
import { leagueNorms } from "../sim/team";
import { POSITIONS, type Player, type Pos } from "../types";
import { lineupFor, rngOf, standingsOf } from "./league";
import { inventName } from "./names";
import {
  POSITION_MINIMUMS, addEvent, capSpace, firstToCut, indexByTeam, keepValue, releasePlayer,
  rosterOf, signFreeAgent, simpleContract, streetFreeAgent,
} from "./roster";
import type { CareerLine, LeaguePlayer, LeagueState } from "./state";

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

/** Contracts that end with this season: keep the ones worth keeping, let the rest walk. */
function expiring(state: LeagueState, rng: Rng) {
  const next = state.season + 1;
  const index = indexByTeam(state);
  for (const abbr of Object.keys(state.teams)) {
    const players = (index.get(abbr) ?? []).filter((p) => p.status !== "RET");
    const ending = players.filter((p) => !p.contract || lastRealSeason(p.contract) <= state.season);
    const staying = players.filter((p) => !ending.includes(p));
    // Keep a player if he would start or rotate at his position next year.
    const depthAt = (pos: Pos, p: LeaguePlayer) =>
      staying.filter((x) => x.pos === pos && x.ovr > p.ovr).length;
    const order = ending.slice().sort((a, b) => keepValue(b, next) - keepValue(a, next));
    for (const p of order) {
      const age = seasonAge(p.born, next);
      const need = Math.max(2, POSITION_MINIMUMS[p.pos]);
      const wanted = depthAt(p.pos, p) < need && p.ovr >= 58 && age <= 34;
      const perYear = Math.round(marketValue(p.pos, p.ovr, next, p.exp) * (0.9 + 0.2 * rng()) / 5) * 5;
      const room = capSpace(state, abbr, next, index);
      if (wanted && perYear <= room + 5_000 && rng() < 0.85) {
        const years = age <= 26 ? 4 : age <= 29 ? 3 : age <= 31 ? 2 : 1;
        p.contract = simpleContract(next, years, perYear, years > 1 ? 0.3 : 0);
        p.capHitActual = null;
        staying.push(p);
        addEvent(state, { kind: "re-signing", team: abbr, player: p.id, text: `${abbr} re-sign ${p.pos} ${p.name} (${years} yr).` });
      } else {
        p.team = null;
        p.status = "FA";
        p.contract = null;
        p.capHitActual = null;
      }
    }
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

function draft(state: LeagueState, rng: Rng) {
  const next = state.season + 1;
  const order = draftOrder(state);
  for (let round = 1; round <= 7; round++) {
    order.forEach((abbr, i) => {
      const pick = (round - 1) * 32 + i + 1;
      const pos = pickPosition(rng);
      // Rookies drafted early start better; spread is wide at every slot.
      const ovr = Math.round(clamp(69 - 4.2 * Math.log(pick) + gauss(rng) * 4.5, 42, 82));
      const age = 21 + Math.floor(rng() * 3);
      const pot = clamp(initialPotential(pos, ovr, age) + Math.round(gauss(rng) * 4), ovr, 99);
      const id = `FO-${state.nextId++}`;
      const p: LeaguePlayer = {
        id, name: inventName(rng), pos, born: `${next - age}-0${1 + Math.floor(rng() * 9)}-15`,
        team: abbr, status: "ACT", ovr, pot, confidence: 0.3, attrs: {}, archetype: "",
        exp: 0, pick, draftYear: next, college: null, contract: rookieDeal(pick, next),
        capHitActual: null, injury: null,
      };
      state.players[id] = p;
      if (round === 1) addEvent(state, { kind: "draft", team: abbr, player: id, text: `${abbr} draft ${pos} ${p.name} at No. ${pick}.` });
    });
  }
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
  const next = state.season + 1;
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

function relocate(state: LeagueState, season: number) {
  for (const r of RELOCATIONS) {
    if (r.season !== season || !state.teams[r.from]) continue;
    const t = state.teams[r.from];
    delete state.teams[r.from];
    t.abbr = r.to;
    state.teams[r.to] = t;
    for (const p of Object.values(state.players)) if (p.team === r.from) p.team = r.to;
    if (state.userTeam === r.from) state.userTeam = r.to;
    addEvent(state, { kind: "relocation", team: r.to, text: `The ${r.from} club moves and becomes ${r.to}.` });
  }
}

/** Run the whole offseason and start the next regular season. */
export function advanceOffseason(state: LeagueState): void {
  if (state.phase !== "offseason") throw new Error("the season is not over");
  const rng = rngOf(state);
  const st = standingsOf(state);
  const places: Record<string, number> = {};
  for (const order of Object.values(st.divisions())) order.forEach((t, i) => { places[t] = i + 1; });

  bookCareers(state);
  for (const p of Object.values(state.players)) p.injury = null;
  retire(state, rng);
  develop(state, rng);
  expiring(state, rng);
  draft(state, rng);
  undrafted(state, rng);

  const next = state.season + 1;
  state.season = next;
  relocate(state, next);
  for (const t of Object.values(state.teams)) {
    t.irReturns = 0;
    t.dead = t.dead.filter((d) => d.season >= next - 1);
    // Depth charts set by hand name players who may have left; drop them.
    for (const pos of Object.keys(t.depth) as Pos[]) {
      t.depth[pos] = (t.depth[pos] ?? []).filter((id) => state.players[id]?.team === t.abbr);
    }
  }
  fillRosters(state);

  const moved: Record<string, number> = {};
  for (const [t, place] of Object.entries(places)) {
    const r = RELOCATIONS.find((x) => x.from === t && x.season === next);
    moved[r ? r.to : t] = place;
  }
  state.schedule = generateSchedule(next, moved, rng).map((g) => ({ ...g, result: null }));
  state.week = 1;
  state.phase = "regular";
  state.seeds = null;
  state.norms = leagueNorms(Object.keys(state.teams).map((t) => lineupFor(state, t)));
}
