/**
 * How players grow and how they fade.
 *
 * Every position has its own window: running backs arrive early and leave
 * early, quarterbacks and kickers last. Before the window a player climbs
 * toward his potential, fastest when the gap is widest; inside it he holds,
 * give or take a point; after it he slides, a little more each year.
 *
 * Coaching moves the climb. A staff that is good with a position group (a
 * quarterback developer, a defensive line coach who gets the most out of
 * raw edge rushers) speeds growth there; a poor one slows it. Nothing here is
 * certain: a seeded draw adds the breakouts and the busts real careers have.
 */
import { clamp, gauss, type Rng } from "./rng";
import { seasonAge } from "./ratings";
import type { Player, Pos } from "./types";

export interface Curve {
  /** First and last age of his prime. */
  peak: [number, number];
  /** Share of the gap to potential closed in a typical offseason before the prime. */
  growth: number;
  /** Points lost the first year past the prime; it steepens each year after. */
  decline: number;
}

export const CURVES: Record<Pos, Curve> = {
  QB: { peak: [27, 34], growth: 0.22, decline: 1.8 },
  RB: { peak: [23, 26], growth: 0.38, decline: 4.2 },
  WR: { peak: [24, 29], growth: 0.3, decline: 2.8 },
  TE: { peak: [25, 30], growth: 0.24, decline: 2.6 },
  OT: { peak: [25, 31], growth: 0.25, decline: 2.2 },
  IOL: { peak: [25, 31], growth: 0.27, decline: 2.2 },
  EDGE: { peak: [24, 29], growth: 0.3, decline: 3.0 },
  DT: { peak: [25, 30], growth: 0.27, decline: 2.6 },
  LB: { peak: [24, 28], growth: 0.32, decline: 3.0 },
  CB: { peak: [23, 28], growth: 0.33, decline: 3.5 },
  S: { peak: [24, 29], growth: 0.3, decline: 2.8 },
  K: { peak: [26, 37], growth: 0.2, decline: 1.0 },
  P: { peak: [26, 37], growth: 0.2, decline: 1.0 },
};

/**
 * What a staff does for each position group, -1 (holds players back) to +1
 * (gets the most out of them). Built from the coaches' traits; a missing
 * position is an average staff.
 */
export type StaffInfluence = Partial<Record<Pos, number>>;

/** The deterministic part: where he heads next year with average luck. */
export function expectedChange(p: Player, season: number, staff: StaffInfluence = {}): number {
  const c = CURVES[p.pos];
  const age = seasonAge(p.born, season);
  const coach = clamp(staff[p.pos] ?? 0, -1, 1);
  if (age < c.peak[0]) {
    const rate = c.growth * (1 + 0.35 * coach);
    return Math.max(0, (p.pot - p.ovr) * rate);
  }
  if (age <= c.peak[1]) return 0.15 * coach;
  const past = age - c.peak[1];
  // Good staffs slow the slide a little; they do not stop it.
  return -c.decline * (1 + 0.3 * (past - 1)) * (1 - 0.15 * coach);
}

/** Headroom a player of this age and rating is given before anybody has seen him grow. */
export function initialPotential(pos: Pos, ovr: number, age: number): number {
  const c = CURVES[pos];
  const years = Math.max(0, c.peak[0] - age);
  // The further from the top, the more room; the younger, the more time to use it.
  return clamp(Math.round(ovr + Math.min(28, years * (99 - ovr) * 0.09)), ovr, 99);
}

export interface Progression {
  player: Player;
  delta: number;
  /** "breakout", "bust" or null: the draws worth a headline. */
  event: "breakout" | "bust" | null;
}

/** One offseason of development, entering `season`. */
export function progress(p: Player, season: number, rng: Rng, staff: StaffInfluence = {}): Progression {
  const c = CURVES[p.pos];
  const age = seasonAge(p.born, season);
  let pot = p.pot;
  let event: Progression["event"] = null;

  if (age < c.peak[1]) {
    const roll = rng();
    // Late bloomers and busts, rarer the older he is.
    const youth = clamp((c.peak[0] + 2 - age) / 6, 0.2, 1);
    if (roll < 0.06 * youth) { pot = Math.min(99, pot + 3 + Math.round(rng() * 6)); event = "breakout"; }
    else if (roll > 1 - 0.07 * youth) { pot = Math.max(p.ovr, pot - 3 - Math.round(rng() * 7)); event = "bust"; }
  }

  const expected = expectedChange({ ...p, pot }, season, staff);
  const spread = age < c.peak[0] ? 2.2 : age <= c.peak[1] ? 1.4 : 1.8;
  const delta = Math.round(expected + gauss(rng) * spread);
  const ovr = clamp(p.ovr + delta, 40, 99);
  // Past his prime the ceiling is wherever he is now.
  pot = age > c.peak[1] ? ovr : Math.max(pot, ovr);
  return { player: { ...p, ovr, pot, exp: p.exp + 1 }, delta: ovr - p.ovr, event };
}

/** His rating `years` seasons from now, with average luck. Used to value him. */
export function projectOvr(p: Player, fromSeason: number, years: number, staff: StaffInfluence = {}): number {
  let cur = { ...p };
  for (let i = 1; i <= years; i++) {
    const d = expectedChange(cur, fromSeason + i, staff);
    const ovr = clamp(cur.ovr + d, 40, 99);
    cur = { ...cur, ovr, pot: Math.max(cur.pot, ovr) };
  }
  return Math.round(cur.ovr * 10) / 10;
}

/** Chance he retires after `season`: age, decline and how little he plays. */
export function retirementChance(p: Player, season: number): number {
  const c = CURVES[p.pos];
  const age = seasonAge(p.born, season);
  const past = age - c.peak[1];
  if (past < 0) return p.ovr < 55 ? 0.04 : 0.01;
  return clamp(0.08 + 0.12 * past + (p.ovr < 65 ? 0.2 : 0) - (p.ovr > 85 ? 0.1 : 0), 0, 0.95);
}
