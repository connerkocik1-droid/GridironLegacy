/**
 * The salary cap, done the way the league does it.
 *
 * Every figure is in thousands of dollars. The rules modelled here are the
 * real mechanics a capologist works with:
 *
 *  - a signing bonus is paid up front but charged to the cap in equal shares
 *    over at most five league years, void years included;
 *  - a cap hit is base salary, that year's share of every bonus, roster and
 *    workout bonuses, and the incentives counted as likely to be earned;
 *  - cutting a man accelerates the bonus money not yet charged. Before June 1
 *    it all lands this year; after June 1 (or with a designation) this year
 *    keeps only its own share and the rest lands next year;
 *  - a restructure turns base salary into bonus, so this year's hit drops and
 *    the money is pushed into later years, void years included;
 *  - void years carry proration only, and when they void the bonus left in
 *    them accelerates into the next league year;
 *  - incentives are "likely" if he reached them last season. Unlikely ones
 *    that get earned are charged to next year; likely ones that are missed
 *    come back as a credit next year;
 *  - drafted players sign a slotted four-year deal, first-rounders carry a
 *    fifth-year option, tags are priced off the top of the position's market,
 *    and unused cap rolls into next year;
 *  - in the offseason only a team's 51 largest cap hits count.
 *
 * The dollar tables (cap, minimums, position markets, rookie slots) are close
 * to the real league today and meant to be replaced by the imported figures;
 * the mechanics are what this file is for.
 */
import type { Pos } from "./types";

export interface Incentive {
  label: string;
  amount: number;
  /** Likely to be earned: counts on this year's cap. */
  ltbe: boolean;
}

export interface ContractYear {
  season: number;
  base: number;
  /** How much of the base is guaranteed. Owed even if he is cut. */
  guaranteed: number;
  rosterBonus?: number;
  workoutBonus?: number;
  incentives?: Incentive[];
  /** A year that exists only to carry proration. No salary, voids before it starts. */
  void?: boolean;
  /** A team option: exercising it pays this bonus, prorated like a signing bonus. */
  option?: { bonus: number; exercised?: boolean; declined?: boolean };
}

export interface Bonus {
  label: string;
  amount: number;
  /** The league years it is charged to, in equal shares. At most five. */
  seasons: number[];
  /**
   * When the cash was paid, if not the first of `seasons`: an extension that
   * re-spreads an old bonus keeps the year it was really paid.
   */
  paidIn?: number;
}

/** The league year a bonus was paid in. */
export const bonusPaidIn = (b: Bonus) => b.paidIn ?? b.seasons[0];

export interface Contract {
  signed: number;
  years: ContractYear[];
  bonuses: Bonus[];
  /** Set on a drafted rookie's deal. */
  rookie?: { pick: number; fifthYearOption?: boolean };
  tag?: "franchise" | "transition";
}

/** Proration cannot run longer than this many league years. */
export const MAX_PRORATION = 5;

/**
 * League salary cap by season, in thousands. 2013 is the earliest season a
 * franchise can start in. 2026 is close to the announced figure; beyond the
 * table the cap grows at an assumed rate.
 */
export const CAP_HISTORY: Record<number, number> = {
  2013: 123_000, 2014: 133_000, 2015: 143_280, 2016: 155_270, 2017: 167_000,
  2018: 177_200, 2019: 188_200, 2020: 198_200, 2021: 182_500, 2022: 208_200,
  2023: 224_800, 2024: 255_400, 2025: 279_200, 2026: 301_200,
};
export const CAP_BASE = { season: 2026, amount: CAP_HISTORY[2026] };
export const CAP_GROWTH = 0.065;
export const EARLIEST_START = 2013;

export function capFor(season: number): number {
  if (CAP_HISTORY[season]) return CAP_HISTORY[season];
  const last = Math.max(...Object.keys(CAP_HISTORY).map(Number));
  const first = Math.min(...Object.keys(CAP_HISTORY).map(Number));
  if (season < first) return CAP_HISTORY[first];
  return Math.round(CAP_HISTORY[last] * Math.pow(1 + CAP_GROWTH, season - last) / 100) * 100;
}

/** League minimum base salary by accrued seasons, growing with the cap. */
export function minSalary(exp: number, season: number): number {
  const table = [885, 1_005, 1_075, 1_145, 1_215, 1_215, 1_215, 1_300];
  const base = table[Math.min(exp, table.length - 1)];
  return Math.round((base * capFor(season)) / capFor(CAP_BASE.season) / 5) * 5;
}

const yearOf = (c: Contract, season: number) => c.years.find((y) => y.season === season);
const realYears = (c: Contract) => c.years.filter((y) => !y.void);
export const lastRealSeason = (c: Contract) => Math.max(...realYears(c).map((y) => y.season));
export const firstSeason = (c: Contract) => Math.min(...c.years.map((y) => y.season));

/**
 * Seasons a bonus paid in `season` is spread over: this one and the ones
 * after it still on the deal, void years included, at most five.
 */
export function prorationSeasons(c: Contract, season: number): number[] {
  return c.years
    .map((y) => y.season)
    .filter((s) => s >= season)
    .sort((a, b) => a - b)
    .slice(0, MAX_PRORATION);
}

export function prorationIn(c: Contract, season: number): number {
  return c.bonuses.reduce(
    (sum, b) => sum + (b.seasons.includes(season) ? b.amount / b.seasons.length : 0),
    0,
  );
}

/** What the deal counts against the cap in one league year. */
export function capHit(c: Contract, season: number): number {
  const y = yearOf(c, season);
  if (!y) return 0;
  const prorated = prorationIn(c, season);
  if (y.void) return Math.round(prorated);
  const ltbe = (y.incentives ?? []).filter((i) => i.ltbe).reduce((s, i) => s + i.amount, 0);
  return Math.round(y.base + (y.rosterBonus ?? 0) + (y.workoutBonus ?? 0) + ltbe + prorated);
}

/** Cash actually paid out in a league year — what an owner feels. */
export function cashIn(c: Contract, season: number): number {
  const y = yearOf(c, season);
  const bonusCash = c.bonuses
    .filter((b) => bonusPaidIn(b) === season)
    .reduce((s, b) => s + b.amount, 0);
  if (!y || y.void) return bonusCash;
  return y.base + (y.rosterBonus ?? 0) + (y.workoutBonus ?? 0) + bonusCash;
}

/** Bonus money still to be charged from `season` onward. */
export function remainingProration(c: Contract, season: number): number {
  return c.bonuses.reduce((sum, b) => {
    const left = b.seasons.filter((s) => s >= season).length;
    return sum + (b.amount / b.seasons.length) * left;
  }, 0);
}

export interface Release {
  /** Dead money charged to the season he is cut in. */
  deadNow: number;
  /** Dead money pushed to next season (post-June 1 only). */
  deadNext: number;
  /** Cap room this season gained by cutting him (negative means it costs room). */
  savingsNow: number;
}

/**
 * Cut him in `season`. Guaranteed salary still owed and every bonus share not
 * yet charged become dead money; a post-June 1 release charges this year only
 * its own share and pushes the rest into next year.
 */
export function release(c: Contract, season: number, postJune1 = false): Release {
  const owedNow = yearOf(c, season)?.guaranteed ?? 0;
  const owedLater = c.years
    .filter((y) => y.season > season && !y.void)
    .reduce((s, y) => s + y.guaranteed, 0);
  const thisShare = prorationIn(c, season);
  const laterShares = remainingProration(c, season + 1);
  const deadNow = postJune1 ? owedNow + thisShare : owedNow + owedLater + thisShare + laterShares;
  const deadNext = postJune1 ? owedLater + laterShares : 0;
  return {
    deadNow: Math.round(deadNow),
    deadNext: Math.round(deadNext),
    savingsNow: Math.round(capHit(c, season) - deadNow),
  };
}

/** A trade: the new team takes base and bonuses due; the old team keeps the bonus. */
export function tradeAway(c: Contract, season: number): { deadForOldTeam: number; forNewTeam: Contract } {
  const deadForOldTeam = Math.round(prorationIn(c, season) + remainingProration(c, season + 1));
  const forNewTeam: Contract = {
    ...c,
    years: c.years.filter((y) => y.season >= season && !y.void),
    bonuses: [],
  };
  return { deadForOldTeam, forNewTeam };
}

const clone = (c: Contract): Contract => JSON.parse(JSON.stringify(c));

export interface RestructureOptions {
  /** How much base to convert. Defaults to everything above the minimum. */
  amount?: number;
  /** Void years to add at the end so the bonus spreads thinner. */
  addVoidYears?: number;
  /** His accrued seasons, for the minimum he must keep. */
  exp: number;
}

/**
 * Convert base salary into a bonus paid now and charged over the years left.
 * This year's hit drops; every later year (and any void year) carries more.
 */
export function restructure(c: Contract, season: number, o: RestructureOptions): Contract {
  const y = yearOf(c, season);
  if (!y || y.void) throw new Error("no salary to restructure that season");
  const room = y.base - minSalary(o.exp, season);
  const amount = Math.min(o.amount ?? room, room);
  if (amount <= 0) throw new Error("base is already at the minimum");
  const next = clone(c);
  const last = Math.max(...next.years.map((x) => x.season));
  for (let i = 1; i <= (o.addVoidYears ?? 0); i++) {
    next.years.push({ season: last + i, base: 0, guaranteed: 0, void: true });
  }
  const ny = yearOf(next, season)!;
  ny.base -= amount;
  // Converted salary is paid now, so it is guaranteed by being paid.
  ny.guaranteed = Math.min(ny.guaranteed, ny.base);
  next.bonuses.push({ label: `Restructure ${season}`, amount, seasons: prorationSeasons(next, season) });
  return next;
}

/** He agrees to less base this year. Guarantees cannot exceed what is left. */
export function payCut(c: Contract, season: number, newBase: number): Contract {
  const next = clone(c);
  const y = yearOf(next, season);
  if (!y || y.void) throw new Error("no salary that season");
  y.base = newBase;
  y.guaranteed = Math.min(y.guaranteed, newBase);
  return next;
}

export interface Extension {
  /** New seasons to add after the last real year. Their base, in order. */
  bases: number[];
  /** Guarantees on those seasons. */
  guaranteed?: number[];
  signingBonus: number;
  /** Void years to tack on after the new years. */
  voidYears?: number;
}

/**
 * Extend him in `season`: new years go after the last real one (replacing any
 * void years, whose proration accelerates into this deal's years), and the
 * new signing bonus is spread from now across up to five years.
 */
export function extend(c: Contract, season: number, e: Extension): Contract {
  const next = clone(c);
  const lastReal = lastRealSeason(next);
  next.years = next.years.filter((y) => !y.void);
  e.bases.forEach((base, i) =>
    next.years.push({ season: lastReal + 1 + i, base, guaranteed: e.guaranteed?.[i] ?? 0 }),
  );
  const end = lastReal + e.bases.length;
  for (let i = 1; i <= (e.voidYears ?? 0); i++) next.years.push({ season: end + i, base: 0, guaranteed: 0, void: true });
  // Bonus shares that sat in removed void years move onto the real years left.
  const seasons = new Set(next.years.map((y) => y.season));
  next.bonuses = next.bonuses.map((b) => {
    const kept = b.seasons.filter((s) => seasons.has(s));
    if (kept.length === b.seasons.length || !kept.length) return b;
    const charged = b.seasons.filter((s) => s < season).length;
    const left = b.amount - (b.amount / b.seasons.length) * charged;
    // Already-charged shares stay where they were; what is left re-spreads.
    const remain = kept.filter((s) => s >= season);
    return { ...b, amount: left, seasons: remain.length ? remain : [season], paidIn: bonusPaidIn(b) };
  });
  next.tag = undefined;
  next.bonuses.push({ label: `Extension ${season}`, amount: e.signingBonus, seasons: prorationSeasons(next, season) });
  return next;
}

/** Exercise or decline a team option in `season`. Exercised, its bonus prorates. */
export function decideOption(c: Contract, season: number, exercise: boolean): Contract {
  const next = clone(c);
  const y = yearOf(next, season);
  if (!y?.option) throw new Error("no option that season");
  if (!exercise) {
    y.option.declined = true;
    // Declining ends the deal after this point; remaining bonus accelerates.
    next.years = next.years.filter((x) => x.season < season);
    return next;
  }
  y.option.exercised = true;
  next.bonuses.push({ label: `Option ${season}`, amount: y.option.bonus, seasons: prorationSeasons(next, season) });
  return next;
}

/** When the void years void: bonus left in them lands on the next league year. */
export function voidAcceleration(c: Contract): { season: number; amount: number } | null {
  const last = lastRealSeason(c);
  const amount = remainingProration(c, last + 1);
  return amount > 0 ? { season: last + 1, amount: Math.round(amount) } : null;
}

/**
 * Settle a season's incentives. An unlikely one earned is charged to next
 * year; a likely one missed comes back as a credit next year.
 */
export function settleIncentives(c: Contract, season: number, earned: string[]): number {
  const y = yearOf(c, season);
  let next = 0;
  for (const i of y?.incentives ?? []) {
    const got = earned.includes(i.label);
    if (got && !i.ltbe) next += i.amount;
    if (!got && i.ltbe) next -= i.amount;
  }
  return next;
}

/** Top of each position's market (average per year), and what drives it. */
export const POSITION_MARKET: Record<Pos, number> = {
  QB: 55_000, EDGE: 41_000, WR: 40_000, DT: 34_000, OT: 30_000, CB: 30_000,
  S: 21_000, IOL: 21_000, LB: 20_000, RB: 19_000, TE: 19_000, K: 6_400, P: 4_200,
};

/**
 * What a player of this rating at this position would command on the open
 * market, per year, before age and negotiation. Value climbs steeply near the
 * top: the gap from 85 to 95 costs far more than 65 to 75.
 */
export function marketValue(pos: Pos, ovr: number, season: number, exp = 4): number {
  const f = Math.pow(Math.max(0, (ovr - 58) / 41), 2.6);
  const grown = (POSITION_MARKET[pos] * capFor(season)) / capFor(CAP_BASE.season);
  return Math.max(minSalary(exp, season), Math.round((grown * f) / 5) * 5);
}

/**
 * The slotted rookie deal for overall pick `pick`. Total value falls off
 * steeply through the first round and flattens after it; the signing bonus is
 * most of a first-rounder's money and little of a seventh-rounder's.
 */
export function rookieDeal(pick: number, draftSeason: number): Contract {
  const scale = capFor(draftSeason) / capFor(CAP_BASE.season);
  const total = Math.round((4_300 + 46_000 * Math.exp(-(pick - 1) / 14) + 2_400 * Math.exp(-(pick - 1) / 70)) * scale);
  const bonusShare = pick <= 32 ? 0.64 : pick <= 64 ? 0.4 : pick <= 100 ? 0.22 : 0.1;
  const bonus = Math.round(total * bonusShare);
  const salary = total - bonus;
  const steps = [0.19, 0.23, 0.27, 0.31];
  const fullyGuaranteed = pick <= 40;
  const years: ContractYear[] = steps.map((s, i) => {
    const base = Math.max(minSalary(i, draftSeason + i), Math.round(salary * s));
    return { season: draftSeason + i, base, guaranteed: fullyGuaranteed ? base : i === 0 ? base : 0 };
  });
  return {
    signed: draftSeason,
    years,
    bonuses: [{ label: "Rookie signing bonus", amount: bonus, seasons: years.map((y) => y.season) }],
    rookie: { pick },
  };
}

/** Fifth-year option for a first-rounder: priced off his position's market and how good he became. */
export function fifthYearOptionAmount(pos: Pos, season: number, tier: "base" | "starter" | "pro-bowl" | "all-pro"): number {
  const top = marketValue(pos, 97, season);
  const share = { base: 0.34, starter: 0.42, "pro-bowl": 0.62, "all-pro": 0.8 }[tier];
  return Math.round((top * share) / 5) * 5;
}

/**
 * A tag's one-year price: the average of the position's top cap numbers
 * (five for the franchise tag, ten for the transition tag), or 120% of his
 * own last cap hit, whichever is more.
 */
export function tagAmount(kind: "franchise" | "transition", positionCapHits: number[], priorCapHit: number): number {
  const top = positionCapHits.slice().sort((a, b) => b - a).slice(0, kind === "franchise" ? 5 : 10);
  const avg = top.length ? top.reduce((s, x) => s + x, 0) / top.length : 0;
  return Math.round(Math.max(avg, priorCapHit * 1.2));
}

export function tagContract(kind: "franchise" | "transition", season: number, amount: number): Contract {
  return { signed: season, tag: kind, bonuses: [], years: [{ season, base: amount, guaranteed: amount }] };
}

export interface DeadEntry { season: number; amount: number; label: string }

export interface CapSheet {
  cap: number;
  rollover: number;
  adjusted: number;
  active: number;
  dead: number;
  used: number;
  space: number;
}

/**
 * A team's books for a season. In the offseason only the 51 biggest hits on
 * the roster count; from the opening game on, all of them do.
 */
export function capSheet(
  contracts: Contract[],
  dead: DeadEntry[],
  season: number,
  opts: { rollover?: number; offseason?: boolean } = {},
): CapSheet {
  const hits = contracts.map((c) => capHit(c, season)).filter((h) => h > 0).sort((a, b) => b - a);
  const counted = opts.offseason ? hits.slice(0, 51) : hits;
  const active = counted.reduce((s, h) => s + h, 0);
  const deadSum = dead.filter((d) => d.season === season).reduce((s, d) => s + d.amount, 0);
  const cap = capFor(season);
  const rollover = opts.rollover ?? 0;
  const adjusted = cap + rollover;
  const used = active + deadSum;
  return { cap, rollover, adjusted, active, dead: deadSum, used, space: adjusted - used };
}

/** Room left unspent carries into next year's adjusted cap. */
export const rolloverInto = (sheet: CapSheet) => Math.max(0, sheet.space);
