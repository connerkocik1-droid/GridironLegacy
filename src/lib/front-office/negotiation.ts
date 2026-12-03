/**
 * Signing a player: what he asks for, how he weighs an offer, and how he
 * answers one he does not like.
 *
 * A player is not a price tag. He cares about the total, but a guaranteed
 * dollar is worth more to him than one he can be cut out of, and money up
 * front more than money in year five. How long he wants to sign for depends
 * on his age: a young star wants to hit the market again, a veteran wants
 * security. He weighs the team too — some players chase a ring, some a
 * starting job, some only the money — and he remembers how many times you
 * have come back with the same number.
 */
import { capHit, marketValue, minSalary, type Contract, type ContractYear } from "./contracts";
import { CURVES } from "./development";
import { seasonAge } from "./ratings";
import { clamp } from "./rng";
import type { Player } from "./types";

export type Priority = "money" | "winning" | "role" | "loyalty";

export interface Personality {
  priority: Priority;
  /** 0-1. How hard he bargains and how quickly he walks. */
  stubbornness: number;
}

export interface Offer {
  years: number;
  /** Average per year, thousands. */
  apy: number;
  /** Paid up front and prorated. */
  signingBonus: number;
  /** Total guaranteed, signing bonus included. */
  guaranteed: number;
  /** Void years added for cap purposes. Players do not mind them. */
  voidYears?: number;
  /** Unlikely incentives he could earn on top, per year. */
  incentives?: number;
}

export interface Ask { years: number; apy: number; guaranteedShare: number }

/** What he asks for when he reaches the market. */
export function askingPrice(p: Player, season: number, personality: Personality): Ask {
  const age = seasonAge(p.born, season);
  const c = CURVES[p.pos];
  const apy = marketValue(p.pos, p.ovr, season, p.exp) * (1 + 0.12 * personality.stubbornness);
  // Before his prime he wants a short deal to cash in again; past it, all the years he can get.
  const years = age < c.peak[0] ? 2 + (p.ovr > 85 ? 0 : 1) : age <= c.peak[1] ? (p.ovr > 80 ? 4 : 3) : 1 + (p.ovr > 80 ? 1 : 0);
  const guaranteedShare = clamp(0.25 + (p.ovr - 60) / 70, 0.1, 0.85);
  return { years, apy: Math.round(apy / 5) * 5, guaranteedShare };
}

export interface TeamPitch {
  /** 40-99. How good the team is. */
  strength: number;
  /** Would he start there? */
  starter: boolean;
  /** Is it the team he just played for? */
  incumbent?: boolean;
  /** 0-1. How well his skills fit what they run. */
  schemeFit?: number;
}

/**
 * What an offer is worth to him, in thousands per year as he feels it.
 * Guarantees and bonus count extra; incentives count a little; extra years
 * count for or against him depending on what he asked for.
 */
export function offerWorth(p: Player, season: number, o: Offer, pitch: TeamPitch, personality: Personality): number {
  const ask = askingPrice(p, season, personality);
  const total = o.apy * o.years;
  const guaranteeBoost = 0.35 * (o.guaranteed / Math.max(1, total));
  const bonusBoost = 0.1 * (o.signingBonus / Math.max(1, total));
  let worth = o.apy * (1 + guaranteeBoost + bonusBoost) + 0.25 * (o.incentives ?? 0);
  // Years off what he wanted cost him, either way.
  worth *= 1 - 0.06 * Math.abs(o.years - ask.years);

  const tilt = { money: 0.03, winning: 0.18, role: 0.12, loyalty: 0.1 }[personality.priority];
  let team = 0;
  team += (pitch.strength - 75) / 25 * (personality.priority === "winning" ? tilt : 0.04);
  team += pitch.starter ? (personality.priority === "role" ? tilt : 0.04) : -0.08;
  if (pitch.incumbent) team += personality.priority === "loyalty" ? tilt : 0.02;
  team += ((pitch.schemeFit ?? 0.5) - 0.5) * 0.1;
  return Math.round(worth * (1 + team));
}

export interface Answer {
  accept: boolean;
  /** What he would sign for instead, when he does not accept. */
  counter?: Offer;
  /** He has heard enough. */
  walked?: boolean;
  note: string;
}

/**
 * Answer an offer. `round` is how many times this team has already offered;
 * a stubborn player walks sooner, and every lowball makes the next ask firmer.
 */
export function respond(
  p: Player, season: number, o: Offer, pitch: TeamPitch, personality: Personality, round = 0,
): Answer {
  const ask = askingPrice(p, season, personality);
  if (o.apy < minSalary(p.exp, season)) return { accept: false, note: "That is below the league minimum.", walked: false };
  // He asked for a number with a normal guarantee and bonus behind it, so that
  // is the bar, felt the same way offerWorth feels it.
  const baseline = 1 + 0.35 * ask.guaranteedShare + 0.1 * 0.3;
  const want = ask.apy * baseline * (1 + 0.02 * round * personality.stubbornness);
  const got = offerWorth(p, season, o, pitch, personality);
  if (got >= want) return { accept: true, note: "He signs." };

  const gap = (want - got) / want;
  const wantApy = want / baseline;
  if (round >= 2 + Math.round((1 - personality.stubbornness) * 3) && gap > 0.15) {
    return { accept: false, walked: true, note: "He is taking other meetings." };
  }
  // Meet in the middle on money; ask for the guarantee and the years he wanted.
  const apy = Math.round(((o.apy + wantApy) / 2) / 5) * 5;
  const counter: Offer = {
    years: ask.years,
    apy,
    signingBonus: Math.max(o.signingBonus, Math.round(apy * ask.years * 0.3)),
    guaranteed: Math.max(o.guaranteed, Math.round(apy * ask.years * ask.guaranteedShare)),
    voidYears: o.voidYears,
  };
  const note = gap > 0.25 ? "Not close." : gap > 0.1 ? "There is a deal here, but not at that number." : "Almost.";
  return { accept: false, counter, note };
}

/**
 * Turn an agreed offer into a contract: the signing bonus prorates across
 * the real years and any void years, the base escalates year to year, and
 * guarantees fill the early years first, the way agents structure them.
 */
export function toContract(o: Offer, season: number): Contract {
  const total = o.apy * o.years;
  const salary = total - o.signingBonus;
  const weights = Array.from({ length: o.years }, (_, i) => 1 + 0.08 * i);
  const wsum = weights.reduce((s, w) => s + w, 0);
  let leftToGuarantee = Math.max(0, o.guaranteed - o.signingBonus);
  const years: ContractYear[] = weights.map((w, i) => {
    const base = Math.round((salary * w) / wsum);
    const g = Math.min(base, leftToGuarantee);
    leftToGuarantee -= g;
    const y: ContractYear = { season: season + i, base, guaranteed: g };
    if (o.incentives) y.incentives = [{ label: "Playing-time and performance", amount: o.incentives, ltbe: false }];
    return y;
  });
  for (let i = 0; i < (o.voidYears ?? 0); i++) {
    years.push({ season: season + o.years + i, base: 0, guaranteed: 0, void: true });
  }
  const span = years.map((y) => y.season).slice(0, 5);
  return { signed: season, years, bonuses: o.signingBonus ? [{ label: "Signing bonus", amount: o.signingBonus, seasons: span }] : [] };
}

/** First-year cap hit of an offer, so the screen can show it before you send it. */
export const firstYearHit = (o: Offer, season: number) => capHit(toContract(o, season), season);
