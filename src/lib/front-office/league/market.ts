/**
 * Free agency: the market a free agent sees, the bids the computer clubs
 * make, and the moment a player picks one.
 *
 * The market runs in rounds (MARKET_ROUNDS): the opening hours, the first
 * days, then the weeks after. Before each round the user can talk to anyone;
 * at the end of a round every free agent with offers weighs them as he would
 * weigh the user's (negotiation.ts) and signs if the best is good enough.
 * Asks fall each round he goes unsigned, faster for players who bargain less.
 *
 * Computer clubs shop for need: a free agent is worth what he adds over the
 * man they would start, weighted by how much the position matters, and they
 * only bid what fits under the cap after keeping room for their draft class.
 * How well a club judges a player, and how hard it pays, depend on the
 * difficulty and on the club (some front offices are simply better).
 */
import { capFor, capHit, minSalary, POSITION_MARKET, rookieDeal } from "../contracts";
import { askingPrice, offerWorth, toContract, type Offer, type Personality, type TeamPitch } from "../negotiation";
import { clamp, gauss, type Rng } from "../rng";
import { seasonAge } from "../ratings";
import type { Player, Pos } from "../types";
import {
  POSITION_MINIMUMS, STARTERS, addEvent, capSpace, indexByTeam, type TeamIndex,
} from "./roster";
import type {
  Bid, CompPick, LeaguePlayer, LeagueState, MarketEntry, Signing, TenderLevel,
} from "./state";

/** What each round of the market is called on screen. */
export const MARKET_ROUNDS = [
  "Opening hours", "Day 2", "Day 3", "End of week 1", "Week 2", "Week 3", "Week 4", "April",
] as const;

/** Free agents below this overall get no computer bids; they are camp bodies. */
export const BID_FLOOR = 55;
/** Below this, only depth bids, once the opening rush is over. */
const STARTER_FLOOR = 62;

/** A stable number from a string, for things that should not change between loads. */
export function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** Who he is at the table: the same player always bargains the same way. */
export function personalityOf(id: string): Personality {
  const u = hashOf(`${id}:priority`);
  const priority = u < 0.45 ? "money" : u < 0.68 ? "winning" : u < 0.86 ? "role" : "loyalty";
  return { priority, stubbornness: Math.round(hashOf(`${id}:stubborn`) * 100) / 100 };
}

/** Free-agent classes by service: restricted players can be matched. */
export function serviceClass(exp: number): "erfa" | "rfa" | "ufa" {
  return exp < 3 ? "erfa" : exp === 3 ? "rfa" : "ufa";
}

/** One-year tender prices, share of the cap (close to the 2024 figures). */
const TENDER_SHARE: Record<Exclude<TenderLevel, "erfa" | "transition">, number> = {
  rofr: 0.0117, second: 0.0179, first: 0.027,
};

export function tenderAmount(level: TenderLevel, p: LeaguePlayer, season: number): number {
  if (level === "erfa" || level === "transition") return minSalary(p.exp, season);
  return Math.max(minSalary(p.exp, season), Math.round(capFor(season) * TENDER_SHARE[level] / 5) * 5);
}

/** A one-year tender: like any one-year deal, but not guaranteed until the season. */
export function tenderContract(season: number, amount: number) {
  return { signed: season, bonuses: [], years: [{ season, base: amount, guaranteed: 0 }] };
}

/** A club's strength for a free agent's eyes: the average of its starters, about 60 to 85. */
export function teamStrength(state: LeagueState, abbr: string, index?: TeamIndex): number {
  const pool = (index?.get(abbr) ?? Object.values(state.players).filter((p) => p.team === abbr))
    .filter((p) => p.team === abbr && p.status !== "RET");
  let sum = 0;
  let n = 0;
  for (const pos of Object.keys(STARTERS) as Pos[]) {
    const best = pool.filter((p) => p.pos === pos).map((p) => p.ovr).sort((a, b) => b - a);
    for (let i = 0; i < STARTERS[pos]; i++) { sum += best[i] ?? 45; n++; }
  }
  return n ? sum / n : 60;
}

/** Where he would stand on a club's depth chart. */
export function depthPlace(state: LeagueState, abbr: string, p: LeaguePlayer, index?: TeamIndex): number {
  const pool = index?.get(abbr) ?? Object.values(state.players);
  return pool.filter((x) => x.team === abbr && x.id !== p.id && x.pos === p.pos && x.status !== "RET" && x.ovr > p.ovr).length + 1;
}

export function pitchFor(state: LeagueState, abbr: string, p: LeaguePlayer, from: string | null, index?: TeamIndex): TeamPitch {
  return {
    strength: clamp(teamStrength(state, abbr, index) + 5, 40, 99),
    starter: depthPlace(state, abbr, p, index) <= STARTERS[p.pos],
    incumbent: from === abbr,
    schemeFit: 0.5,
  };
}

/** How well a computer front office reads players and how hard it pays. */
export function gmSkill(state: LeagueState, abbr: string): { noise: number; aggression: number } {
  const base = { rookie: 7, pro: 5, "all-pro": 3.5, legend: 2.2 }[state.difficulty];
  const pay = { rookie: 1.1, pro: 1.04, "all-pro": 1.0, legend: 0.97 }[state.difficulty];
  const club = hashOf(`${state.seed}:${abbr}:gm`) - 0.5;
  return { noise: base * (1 + club * 0.8), aggression: pay + club * 0.08 };
}

/** Cap room a club keeps back for its draft class and for injuries in the season. */
export function reserveFor(state: LeagueState, abbr: string): number {
  const off = state.offseason;
  let rookies = 0;
  if (off && !off.drafted) {
    const slot = Math.max(0, off.draftOrder.indexOf(abbr));
    for (let r = 0; r < 7; r++) rookies += capHit(rookieDeal(r * 32 + slot + 1, state.season), state.season);
    rookies *= 0.6; // rookies push out players already counted in the top 51
  }
  return Math.round(rookies + capFor(state.season) * 0.012);
}

/** The asking price he opens the market with. */
export function newEntry(p: LeaguePlayer, season: number, from: string | null, ufa: boolean): MarketEntry {
  const personality = personalityOf(p.id);
  const ask = askingPrice(p as Player, season, personality);
  return { from, ufa, personality, apy: ask.apy, years: ask.years, guaranteedShare: ask.guaranteedShare, bids: [] };
}

/** What he needs to feel for an offer to be good enough, in the units of offerWorth. */
export function wantOf(e: MarketEntry, round = 0): number {
  const baseline = 1 + 0.35 * e.guaranteedShare + 0.1 * 0.3;
  return e.apy * baseline * (1 + 0.02 * round * e.personality.stubbornness);
}

/** An offer made the way agents expect one: his years, his guarantee, a normal bonus. */
export function standardOffer(e: MarketEntry, apy: number, years = e.years): Offer {
  const total = apy * years;
  return {
    years,
    apy: Math.round(apy / 5) * 5,
    signingBonus: Math.round(total * 0.3 / 5) * 5,
    guaranteed: Math.round(total * e.guaranteedShare / 5) * 5,
  };
}

const rosterLimit = (state: LeagueState) => (state.phase === "offseason" ? 90 : 53);

export function rosterCount(state: LeagueState, abbr: string, index?: TeamIndex): number {
  const pool = index?.get(abbr) ?? Object.values(state.players);
  return pool.filter((p) => p.team === abbr && (state.phase === "offseason" ? p.status !== "RET" : p.status === "ACT")).length;
}

/** Can a club take this offer on today? Cap room for year one, and a roster spot. */
export function canAfford(state: LeagueState, abbr: string, offer: Offer, index?: TeamIndex): string | null {
  const hit = capHit(toContract(offer, state.season), state.season);
  if (hit > capSpace(state, abbr, state.season, index)) return "not enough cap room";
  if (rosterCount(state, abbr, index) >= rosterLimit(state)) return "no roster spot";
  return null;
}

/** Sign him to an offer. The market entry goes; the signing stays in the log for comp picks. */
export function signOffer(state: LeagueState, abbr: string, id: string, offer: Offer, how = "sign"): void {
  const p = state.players[id];
  const e = state.offseason?.market[id];
  p.contract = toContract(offer, state.season);
  p.capHitActual = null;
  p.team = abbr;
  p.status = "ACT";
  const years = offer.years;
  const money = `${years} yr, $${(offer.apy * years / 1000).toFixed(1)}M`;
  addEvent(state, { kind: e?.from === abbr ? "re-signing" : "signing", team: abbr, player: id, text: `${abbr} ${how} ${p.pos} ${p.name} (${money}).` });
  if (state.offseason) {
    const s: Signing = {
      round: state.offseason.round, player: id, team: abbr, from: e?.from ?? null, apy: offer.apy, years, ufa: e?.ufa ?? false,
    };
    state.offseason.signings.push(s);
    delete state.offseason.market[id];
  }
}

/**
 * How much a club would gain from him: over the man it would start, or, for
 * a depth signing, over the last man it keeps at the position.
 */
function gainFor(pool: LeaguePlayer[], pos: Pos, ovr: number): number {
  const at = pool.filter((p) => p.pos === pos).map((p) => p.ovr).sort((a, b) => b - a);
  const starter = Math.max(0, ovr - (at[STARTERS[pos] - 1] ?? 40));
  const keep = POSITION_MINIMUMS[pos] + 1;
  const depth = at.length <= keep ? Math.max(0, ovr - (at[keep - 1] ?? 40)) * 0.6 + (at.length < POSITION_MINIMUMS[pos] ? 3 : 0) : 0;
  return Math.max(starter, depth);
}

/** Computer clubs make this round's offers. */
export function aiBids(state: LeagueState, rng: Rng): void {
  const off = state.offseason;
  if (!off) return;
  const index = indexByTeam(state);
  const entries = Object.entries(off.market)
    .map(([id, e]) => ({ id, e, p: state.players[id] }))
    .filter(({ p, e }) => p && p.ovr >= (off.round >= 3 ? BID_FLOOR : STARTER_FLOOR) && (p.status === "FA" || (e.rfa && p.team === e.rfa.team)))
    .sort((a, b) => b.p.ovr - a.p.ovr);
  const clubs = Object.keys(state.teams).filter((t) => t !== state.userTeam);
  // A different club gets first look each round.
  clubs.sort((a, b) => hashOf(`${state.seed}:${off.round}:${a}`) - hashOf(`${state.seed}:${off.round}:${b}`));
  for (const abbr of clubs) {
    const skill = gmSkill(state, abbr);
    const pool = (index.get(abbr) ?? []).filter((p) => p.status !== "RET");
    if (rosterCount(state, abbr, index) >= 88) continue;
    const committed = entries.reduce((s, { e }) => s + e.bids.filter((b) => b.team === abbr).reduce((t, b) => t + b.offer.apy, 0), 0);
    let budget = capSpace(state, abbr, state.season, index) - reserveFor(state, abbr) - committed;
    if (budget <= 0) continue;
    const wants: Array<{ id: string; e: MarketEntry; p: LeaguePlayer; score: number; apy: number }> = [];
    for (const { id, e, p } of entries) {
      if (e.bids.some((b) => b.team === abbr) || e.rfa?.team === abbr) continue;
      const seen = p.ovr + gauss(rng) * skill.noise;
      // Offer sheets cost picks; only a clear starter is worth one.
      if (e.rfa && seen < (e.rfa.level === "first" ? 86 : e.rfa.level === "second" ? 80 : 75)) continue;
      const age = seasonAge(p.born, state.season);
      const gain = gainFor(pool, p.pos, seen) - Math.max(0, age - 30) * 1.5;
      if (gain < 1.5) continue;
      const apy = e.apy * skill.aggression;
      if (apy > budget) continue;
      const weight = 0.5 + POSITION_MARKET[p.pos] / POSITION_MARKET.QB;
      wants.push({ id, e, p, apy, score: gain * weight - (apy / capFor(state.season)) * 25 });
    }
    wants.sort((a, b) => b.score - a.score);
    const max = off.round === 0 ? 3 : off.round >= 3 ? 4 : 2;
    let made = 0;
    for (const w of wants) {
      if (made >= max || w.score <= 0) break;
      if (w.apy > budget) continue;
      const bid: Bid = { team: abbr, offer: standardOffer(w.e, w.apy), round: off.round };
      w.e.bids.push(bid);
      budget -= w.apy;
      made++;
    }
  }
}

/**
 * Every free agent with offers weighs them. The best one he likes enough he
 * signs, if the club can still fit him; a restricted player's club may match.
 */
export function decide(state: LeagueState): void {
  const off = state.offseason;
  if (!off) return;
  const ids = Object.keys(off.market).filter((id) => off.market[id].bids.length)
    .sort((a, b) => state.players[b].ovr - state.players[a].ovr);
  // A signing only moves the one player, so the index follows him rather than being rebuilt.
  const index = indexByTeam(state);
  const order = new Map(Object.keys(state.players).map((id, i) => [id, i]));
  for (const id of ids) {
    const e = off.market[id];
    const p = state.players[id];
    if (!p || !(p.status === "FA" || e.rfa)) { delete off.market[id]; continue; }
    const ranked = e.bids
      .map((b) => ({ b, worth: offerWorth(p as Player, state.season, b.offer, pitchFor(state, b.team, p, e.from, index), e.personality) }))
      .sort((x, y) => y.worth - x.worth);
    const bar = wantOf(e) * (ranked.length >= 2 ? 0.93 : 1);
    for (const { b, worth } of ranked) {
      if (worth < bar) break;
      if (canAfford(state, b.team, b.offer, index)) { e.bids = e.bids.filter((x) => x !== b); continue; }
      const was = p.team;
      if (e.rfa && e.rfa.team !== b.team) {
        offerSheet(state, id, b, index);
      } else {
        signOffer(state, b.team, id, b.offer);
      }
      moveInIndex(index, order, p, was);
      break;
    }
  }
}

/** Keeps a team index right after one player changes clubs, in the order a rebuild would give. */
function moveInIndex(index: TeamIndex, order: Map<string, number>, p: LeaguePlayer, was: string | null): void {
  if (was === p.team) return;
  if (was) {
    const from = index.get(was);
    const i = from?.indexOf(p) ?? -1;
    if (i >= 0) from!.splice(i, 1);
  }
  const to = p.team ? index.get(p.team) : undefined;
  if (!to) return;
  const rank = order.get(p.id) ?? Infinity;
  const at = to.findIndex((q) => (order.get(q.id) ?? Infinity) > rank);
  to.splice(at < 0 ? to.length : at, 0, p);
}

/**
 * A restricted player signs another club's offer sheet: his club matches and
 * keeps him on those terms, or lets him go for the tender's pick. True when
 * his club matched.
 */
export function offerSheet(state: LeagueState, id: string, b: Bid, index = indexByTeam(state)): boolean {
  const e = state.offseason!.market[id];
  const p = state.players[id];
  const from = e.rfa!.team;
  if (matchesSheet(state, id, e, b, index)) {
    addEvent(state, { kind: "offer-sheet", team: from, player: id, text: `${from} match ${b.team}'s offer sheet for ${p.pos} ${p.name}.` });
    signOffer(state, from, id, b.offer, "match an offer sheet and keep");
    return true;
  }
  sheetCompensation(state, e.rfa!.level, from, b.team, id);
  signOffer(state, b.team, id, b.offer, "sign restricted free agent");
  addEvent(state, { kind: "offer-sheet", team: from, player: id, text: `${from} decline to match; ${p.name} goes to ${b.team}.` });
  return false;
}

/**
 * A club matches an offer sheet when he would start for it and it has the
 * room. The user's club matches whenever it has the room: keeping him is the
 * point of the tender.
 */
function matchesSheet(state: LeagueState, id: string, e: MarketEntry, b: Bid, index: TeamIndex): boolean {
  const team = e.rfa!.team;
  const p = state.players[id];
  const room = capSpace(state, team, state.season, index) + (p.contract ? capHit(p.contract, state.season) : 0);
  const firstYear = capHit(toContract(b.offer, state.season), state.season);
  if (team === state.userTeam) return room >= firstYear;
  return depthPlace(state, team, p, index) <= STARTERS[p.pos] && room >= firstYear * 1.05;
}

/** An unmatched offer sheet costs the signing club the tender's pick in this year's draft. */
function sheetCompensation(state: LeagueState, level: TenderLevel, from: string, to: string, id: string) {
  const round = level === "first" ? 1 : level === "second" ? 2 : 0;
  if (!round) return;
  const season = state.offseason?.drafted ? state.season + 1 : state.season;
  state.pickMoves.push({ season, round, from: to, to: from, why: `offer sheet for ${state.players[id].name}` });
}

/** Asks come down for every free agent still unsigned. */
export function decayAsks(state: LeagueState, after = 1): void {
  const off = state.offseason;
  if (!off) return;
  for (const [id, e] of Object.entries(off.market)) {
    const p = state.players[id];
    if (!p || p.status !== "FA") continue;
    const rate = 0.93 + 0.04 * e.personality.stubbornness;
    e.apy = Math.max(minSalary(p.exp, state.season), Math.round(e.apy * Math.pow(rate, after) / 5) * 5);
    if (e.years > 1 && after >= 2) e.years -= 1;
  }
}

/**
 * Compensatory picks for next year's draft: each club's unrestricted free
 * agents lost, net of the ones it signed, ranked by what they signed for.
 * Third round down to seventh by share of the cap.
 */
export function compPicks(state: LeagueState): CompPick[] {
  const off = state.offseason;
  if (!off) return [];
  const cap = capFor(state.season);
  const qualifies = (s: Signing) => s.ufa && s.from && s.from !== s.team && s.apy >= cap * 0.005;
  const picks: CompPick[] = [];
  for (const abbr of Object.keys(state.teams)) {
    const lost = off.signings.filter((s) => qualifies(s) && s.from === abbr).sort((a, b) => b.apy - a.apy);
    const gained = off.signings.filter((s) => qualifies(s) && s.team === abbr).sort((a, b) => b.apy - a.apy);
    // Each one signed cancels the loss closest to him in value.
    for (const g of gained) {
      if (!lost.length) break;
      let k = 0;
      for (let i = 1; i < lost.length; i++) if (Math.abs(lost[i].apy - g.apy) < Math.abs(lost[k].apy - g.apy)) k = i;
      lost.splice(k, 1);
    }
    for (const l of lost.slice(0, 4)) {
      const share = l.apy / cap;
      const round = share >= 0.06 ? 3 : share >= 0.035 ? 4 : share >= 0.02 ? 5 : share >= 0.01 ? 6 : 7;
      picks.push({ season: state.season + 1, round, team: abbr, apy: l.apy, player: l.player });
    }
  }
  return picks.sort((a, b) => b.apy - a.apy).slice(0, 32);
}
