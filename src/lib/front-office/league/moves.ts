/**
 * The moves the user's front office makes with its own books: cut, restructure,
 * tag, tender, extend, re-sign and sign. Each checks the rules first and
 * throws a plain-English reason when the move is not allowed, so the screen
 * can show it as is.
 *
 * Talks go through the same weighing the market uses (market.ts and
 * negotiation.ts): the player answers yes, counters, or walks after too many
 * offers he does not like. In free agency he also measures the user's offer
 * against the best one a computer club has on the table.
 */
import {
  capFor, capHit, lastRealSeason, minSalary, release, restructure, type Contract, type Extension, extend,
  tagContract,
} from "../contracts";
import { eraFor } from "../eras";
import { offerWorth, toContract, type Offer } from "../negotiation";
import type { Player } from "../types";
import {
  canAfford, newEntry, offerSheet, pitchFor, serviceClass, signOffer, tenderAmount, tenderContract, wantOf,
} from "./market";
import { positionCapHits, tagPrice } from "./offseason";
import { addEvent, capSpace, indexByTeam, pastJune1, releasePlayer } from "./roster";
import type { LeaguePlayer, LeagueState, MarketEntry, TenderLevel } from "./state";

export type TalkKind = "re-sign" | "free-agent" | "extension";

function mine(state: LeagueState, id: string): LeaguePlayer {
  const p = state.players[id];
  if (!p) throw new Error("no such player");
  if (p.team !== state.userTeam) throw new Error(`${p.name} is not on your roster`);
  return p;
}

/** Between the Super Bowl and the new league year the books are closed. */
function booksOpen(state: LeagueState) {
  if (state.phase === "offseason" && !state.offseason) throw new Error("Moves open when the new league year begins.");
}

export interface CutPreview { deadNow: number; deadNext: number; savingsNow: number; june1: boolean; designationsLeft: number }

/** What cutting him would do, without doing it. */
export function previewCut(state: LeagueState, id: string, designate = false): CutPreview {
  const p = mine(state, id);
  if (!p.contract) throw new Error(`${p.name} has no deal to cut`);
  const after = pastJune1(state);
  const r = release(p.contract, state.season, after || designate);
  const t = state.teams[state.userTeam];
  const used = t.june1Cuts?.season === state.season ? t.june1Cuts.count : 0;
  return { ...r, june1: after || designate, designationsLeft: Math.max(0, eraFor(state.season).postJuneFirstDesignations - used) };
}

/**
 * Cut him. Before June 1 the user may designate up to two cuts a year as
 * post-June 1: the dead money splits over two years, but his hit stays on the
 * books until June.
 */
export function cutPlayer(state: LeagueState, id: string, designate = false): CutPreview {
  booksOpen(state);
  const preview = previewCut(state, id, designate);
  const t = state.teams[state.userTeam];
  if (designate && !pastJune1(state)) {
    if (preview.designationsLeft <= 0) throw new Error("Both post-June 1 designations are used this year.");
    t.june1Cuts = { season: state.season, count: (t.june1Cuts?.season === state.season ? t.june1Cuts.count : 0) + 1 };
  }
  const off = state.offseason;
  if (off) off.expiring = off.expiring.filter((x) => x !== id);
  releasePlayer(state, id, designate && !pastJune1(state) ? "release (post-June 1)" : "release", designate);
  return preview;
}

/** Turn base salary into bonus: room now, money pushed into later years. */
export function restructurePlayer(state: LeagueState, id: string, o: { amount?: number; voidYears?: number } = {}): Contract {
  booksOpen(state);
  const p = mine(state, id);
  if (!p.contract) throw new Error(`${p.name} has no deal`);
  if (p.contract.tag) throw new Error("A tag cannot be restructured.");
  const year = p.contract.years.find((y) => y.season === state.season);
  if (!year || year.void || year.base <= minSalary(p.exp, state.season)) throw new Error("There is no salary above the minimum to convert this year.");
  if (lastRealSeason(p.contract) === state.season && !o.voidYears) throw new Error("A deal in its last year needs void years to spread the bonus.");
  const before = capHit(p.contract, state.season);
  p.contract = restructure(p.contract, state.season, { amount: o.amount, addVoidYears: o.voidYears, exp: p.exp });
  const saved = before - capHit(p.contract, state.season);
  addEvent(state, { kind: "restructure", team: state.userTeam, player: id, text: `${state.userTeam} restructure ${p.pos} ${p.name} ($${(saved / 1000).toFixed(1)}M of room).` });
  return p.contract;
}

function expiringOf(state: LeagueState, id: string): LeaguePlayer {
  const off = state.offseason;
  const p = mine(state, id);
  if (!off || off.stage !== "re-sign" || !off.expiring.includes(id)) throw new Error(`${p.name} is not among your expiring deals right now.`);
  return p;
}

/** Tag a player whose deal ran out: one tag a year, priced off the position's top hits. */
export function tagPlayer(state: LeagueState, id: string, kind: "franchise" | "transition"): number {
  const p = expiringOf(state, id);
  const off = state.offseason!;
  if (off.tags[state.userTeam]) throw new Error("You have used your tag this year.");
  if (serviceClass(p.exp) !== "ufa") throw new Error(`${p.name} is a restricted free agent: tender him instead.`);
  const price = tagPrice(state, p, kind, off.priorHits[id] ?? 0);
  if (price > capSpace(state, state.userTeam)) throw new Error("Not enough cap room for the tag.");
  p.contract = tagContract(kind, state.season, price);
  p.tagged = [...(p.tagged ?? []), state.season];
  off.tags[state.userTeam] = id;
  off.expiring = off.expiring.filter((x) => x !== id);
  // A transition tag lets other clubs make offers the user can match.
  if (kind === "transition") off.market[id] = { ...newEntry(p, state.season, state.userTeam, false), rfa: { team: state.userTeam, level: "transition" } };
  else delete off.market[id];
  addEvent(state, { kind: "tag", team: state.userTeam, player: id, text: `${state.userTeam} ${kind} tag ${p.pos} ${p.name}.` });
  return price;
}

export function tagQuote(state: LeagueState, id: string): { franchise: number; transition: number } {
  const p = expiringOf(state, id);
  const prior = state.offseason!.priorHits[id] ?? 0;
  return { franchise: tagPrice(state, p, "franchise", prior), transition: tagPrice(state, p, "transition", prior) };
}

/** Tender a restricted player: one year, and a pick back if another club signs him away. */
export function tenderPlayer(state: LeagueState, id: string, level: TenderLevel): number {
  const p = expiringOf(state, id);
  const off = state.offseason!;
  const cls = serviceClass(p.exp);
  if (cls === "ufa") throw new Error(`${p.name} is unrestricted: there is no tender for him.`);
  if (cls === "erfa" && level !== "erfa") throw new Error(`${p.name} has under three seasons: he gets the exclusive rights tender.`);
  if (cls === "rfa" && (level === "erfa" || level === "transition")) throw new Error("Pick a right of first refusal, second-round or first-round tender.");
  const amount = tenderAmount(level, p, state.season);
  if (amount > capSpace(state, state.userTeam)) throw new Error("Not enough cap room for the tender.");
  p.contract = tenderContract(state.season, amount);
  off.expiring = off.expiring.filter((x) => x !== id);
  if (level === "erfa") delete off.market[id];
  else off.market[id] = { ...newEntry(p, state.season, state.userTeam, false), rfa: { team: state.userTeam, level } };
  addEvent(state, { kind: "tender", team: state.userTeam, player: id, text: `${state.userTeam} tender ${p.pos} ${p.name}.` });
  return amount;
}

/** What kind of talk the user can have with him now, or why none. */
export function talkKind(state: LeagueState, id: string): TalkKind {
  booksOpen(state);
  const p = state.players[id];
  if (!p) throw new Error("no such player");
  const off = state.offseason;
  if (p.team === state.userTeam && off?.stage === "re-sign" && off.expiring.includes(id)) return "re-sign";
  if (p.status === "FA") {
    if (off?.stage === "re-sign") throw new Error("Free agency has not opened yet.");
    return "free-agent";
  }
  // A restricted player tendered elsewhere can sign an offer sheet.
  const rfa = off?.market[id]?.rfa;
  if (p.team !== state.userTeam && rfa && rfa.team === p.team && off?.stage === "free-agency") return "free-agent";
  if (p.team !== state.userTeam) throw new Error(`${p.name} is under contract elsewhere.`);
  const c = p.contract;
  if (!c) throw new Error(`${p.name} has no deal to extend.`);
  if (c.rookie && p.exp < 3) throw new Error("A rookie deal can be extended after his third season.");
  if (!c.tag && lastRealSeason(c) > state.season + 1) throw new Error("Extensions open with two years or less left on his deal.");
  return "extension";
}

/** Where he stands: his ask, how he weighs things, and the best offer he has. */
export interface Quote {
  kind: TalkKind;
  apy: number;
  years: number;
  guaranteedShare: number;
  priority: string;
  stubbornness: number;
  /** Clubs with an offer on the table (free agency). */
  interest: number;
  /** Offers made to him so far this year. */
  rounds: number;
  walked: boolean;
  minimum: number;
  /** Restricted: his club may match. */
  restricted?: string;
}

function entryFor(state: LeagueState, p: LeaguePlayer, kind: TalkKind): MarketEntry {
  const off = state.offseason;
  const e = off?.market[p.id];
  if (e && kind !== "extension") return e;
  const fresh = newEntry(p, state.season, kind === "free-agent" ? null : state.userTeam, false);
  // Once the season is on, a free agent still out there takes much less.
  if (kind === "free-agent" && state.phase !== "offseason") {
    fresh.apy = Math.max(minSalary(p.exp, state.season), Math.round(fresh.apy * 0.6 / 5) * 5);
    fresh.years = Math.min(fresh.years, 2);
  }
  return fresh;
}

function talkOf(state: LeagueState, id: string) {
  const talks = (state.talks ??= {});
  const t = talks[id];
  if (!t || t.season !== state.season) talks[id] = { season: state.season, rounds: 0 };
  return talks[id];
}

function isWalked(state: LeagueState, id: string): boolean {
  const t = state.talks?.[id];
  if (!t?.walked || t.season !== state.season) return false;
  const stage = state.offseason?.stage ?? "season";
  if (t.walked.stage !== stage) return false;
  return stage !== "free-agency" || state.offseason!.round < t.walked.round + 2;
}

export function quote(state: LeagueState, id: string): Quote {
  const kind = talkKind(state, id);
  const p = state.players[id];
  const e = entryFor(state, p, kind);
  const t = state.talks?.[id];
  return {
    kind, apy: e.apy, years: e.years, guaranteedShare: e.guaranteedShare,
    priority: e.personality.priority, stubbornness: e.personality.stubbornness,
    interest: e.bids.length, rounds: t && t.season === state.season ? t.rounds : 0, walked: isWalked(state, id),
    minimum: minSalary(p.exp, state.season), restricted: e.rfa?.team,
  };
}

/** An extension's new years from an offer: base rising each year, guarantees on the early years. */
export function offerToExtension(o: Offer): Extension {
  const salary = o.apy * o.years - o.signingBonus;
  const weights = Array.from({ length: o.years }, (_, i) => 1 + 0.08 * i);
  const wsum = weights.reduce((s, w) => s + w, 0);
  let left = Math.max(0, o.guaranteed - o.signingBonus);
  const bases = weights.map((w) => Math.round((salary * w) / wsum));
  const guaranteed = bases.map((b) => { const g = Math.min(b, left); left -= g; return g; });
  return { bases, guaranteed, signingBonus: o.signingBonus, voidYears: o.voidYears };
}

/** The contract an offer would make, for the cap preview. */
export function contractFor(state: LeagueState, id: string, o: Offer): Contract {
  const kind = talkKind(state, id);
  const p = state.players[id];
  if (kind === "extension" && p.contract && !p.contract.tag) return extend(p.contract, state.season, offerToExtension(o));
  return toContract(o, state.season);
}

export interface TalkResult {
  accept: boolean;
  walked?: boolean;
  counter?: Offer;
  note: string;
}

/**
 * Make him an offer. Accepted, the deal is signed at once; otherwise he
 * counters, and after enough offers he does not like he walks.
 */
export function makeOffer(state: LeagueState, id: string, o: Offer): TalkResult {
  const kind = talkKind(state, id);
  const p = state.players[id];
  if (isWalked(state, id)) return { accept: false, walked: true, note: "He is not taking your calls right now." };
  if (o.years < 1 || o.years > 7 || o.apy <= 0) throw new Error("An offer runs one to seven years.");
  if (o.signingBonus < 0 || o.signingBonus > o.apy * o.years) throw new Error("The signing bonus has to fit inside the deal.");
  if (o.guaranteed < o.signingBonus || o.guaranteed > o.apy * o.years) throw new Error("Guarantees include the bonus and cannot exceed the deal.");
  const e = entryFor(state, p, kind);
  const minimum = minSalary(p.exp, state.season);
  if (o.apy < minimum) return { accept: false, note: `That is below the league minimum ($${(minimum / 1000).toFixed(2)}M).` };

  // Room: an extension is measured by the change it makes to this year's hit.
  const index = indexByTeam(state);
  if (kind === "extension") {
    const now = p.contract ? capHit(p.contract, state.season) : 0;
    const after = capHit(contractFor(state, id, o), state.season);
    if (after - now > capSpace(state, state.userTeam, state.season, index)) throw new Error("Not enough cap room for this year's hit.");
  } else {
    const why = kind === "re-sign" ? null : canAfford(state, state.userTeam, o, index);
    if (why) throw new Error(why === "no roster spot" ? "Your roster is full." : "Not enough cap room for year one.");
    if (kind === "re-sign" && capHit(toContract(o, state.season), state.season) > capSpace(state, state.userTeam, state.season, index)) {
      throw new Error("Not enough cap room for year one.");
    }
  }

  const talk = talkOf(state, id);
  const pitch = pitchFor(state, state.userTeam, p, kind === "free-agent" ? e.from : state.userTeam, index);
  if (kind !== "free-agent") pitch.incumbent = true;
  const want = wantOf(e, talk.rounds);
  const got = offerWorth(p as Player, state.season, o, pitch, e.personality);
  // Another club's offer on the table sets the bar too.
  const rival = e.bids.reduce((best, b) => Math.max(best, offerWorth(p as Player, state.season, b.offer, pitchFor(state, b.team, p, e.from, index), e.personality)), 0);
  if (got >= want && got >= rival) {
    if (e.rfa && e.rfa.team !== state.userTeam) {
      const { team, level } = e.rfa;
      const matched = offerSheet(state, id, { team: state.userTeam, offer: o, round: state.offseason!.round }, index);
      if (matched) return { accept: false, note: `He signed your offer sheet, and ${team} matched it.` };
      const pick = level === "first" ? "first-round pick" : level === "second" ? "second-round pick" : null;
      return { accept: true, note: pick ? `He signs; ${team} take your ${pick} as compensation.` : `He signs; ${team} decline to match.` };
    }
    sign(state, id, o, kind);
    return { accept: true, note: "He signs." };
  }
  talk.rounds += 1;
  const bar = Math.max(want, rival * 1.01);
  const gap = (bar - got) / bar;
  if (talk.rounds >= 3 + Math.round((1 - e.personality.stubbornness) * 3) && gap > 0.15) {
    talk.walked = { stage: state.offseason?.stage ?? "season", round: state.offseason?.round ?? 0 };
    return { accept: false, walked: true, note: "He is taking other meetings." };
  }
  const baseline = 1 + 0.35 * e.guaranteedShare + 0.03;
  const wantApy = bar / baseline;
  const apy = Math.round(Math.max(o.apy, (o.apy + wantApy * 1.04) / 2) / 5) * 5;
  const counter: Offer = {
    years: e.years,
    apy,
    signingBonus: Math.max(o.signingBonus, Math.round(apy * e.years * 0.3 / 5) * 5),
    guaranteed: Math.max(o.guaranteed, Math.round(apy * e.years * e.guaranteedShare / 5) * 5),
    voidYears: o.voidYears,
  };
  counter.guaranteed = Math.min(counter.guaranteed, counter.apy * counter.years);
  const note = rival > want && got < rival ? "Another club has offered more."
    : gap > 0.25 ? "Not close." : gap > 0.1 ? "There is a deal here, but not at that number." : "Almost.";
  return { accept: false, counter, note };
}

function sign(state: LeagueState, id: string, o: Offer, kind: TalkKind) {
  const p = state.players[id];
  const off = state.offseason;
  if (kind === "extension") {
    p.contract = contractFor(state, id, o);
    p.capHitActual = null;
    addEvent(state, { kind: "extension", team: state.userTeam, player: id, text: `${state.userTeam} extend ${p.pos} ${p.name} (${o.years} more yr, $${(o.apy * o.years / 1000).toFixed(1)}M).` });
    return;
  }
  if (kind === "re-sign" && off) off.expiring = off.expiring.filter((x) => x !== id);
  if (off) signOffer(state, state.userTeam, id, o, kind === "re-sign" ? "re-sign" : "sign");
  else {
    p.contract = toContract(o, state.season);
    p.capHitActual = null;
    p.team = state.userTeam;
    p.status = "ACT";
    addEvent(state, { kind: "signing", team: state.userTeam, player: id, text: `${state.userTeam} sign ${p.pos} ${p.name}.` });
  }
}

/** The ask shaped as an offer, to start the talk from. */
export function openingOffer(state: LeagueState, id: string): Offer {
  const q = quote(state, id);
  const total = q.apy * q.years;
  return {
    years: q.years, apy: q.apy,
    signingBonus: Math.round(total * 0.3 / 5) * 5,
    guaranteed: Math.round(total * q.guaranteedShare / 5) * 5,
  };
}

/** The most recent tag prices at a position, for the screen. */
export function topHits(state: LeagueState, id: string, n = 5): number[] {
  const p = state.players[id];
  return positionCapHits(state, p.pos).sort((a, b) => b - a).slice(0, n);
}

export const capShare = (state: LeagueState, amount: number) => amount / capFor(state.season);
