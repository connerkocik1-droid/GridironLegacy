/**
 * Who wins a best-ball game that is still being played, and what it would
 * take. Pure, so it can be tested without a page.
 *
 * win-probability.ts answers this from the lineup as it stands, which misses
 * the one thing best ball is about. On a Monday every slot is taken by
 * somebody who has already played, so a man still to kick off is out of it
 * on nought and the lineup says nothing is left to happen — when thirty points
 * from him would push somebody out and win it.
 *
 * So this plays the rest of the week out. Everybody still to finish is given a
 * score, both lineups are refilled around it, and the share of runs each side
 * wins is its chance. A score is drawn the way win-probability.ts models one:
 * what he has banked, plus his projection's share of the time he has left,
 * with the same spread around it.
 */

import { SPREAD } from "./win-probability";

export interface OddsPlayer {
  position: string;
  /** What he has scored so far. */
  points: number;
  /** What he is expected to score in a whole game. */
  projected: number;
  state: "pre" | "in" | "post";
  /** How much of his game is left, 0 to 1. Read only while he is playing. */
  left?: number | null;
  /** Ruled out, so his nought is final. */
  out?: boolean;
}

const FLEX = ["RB", "WR", "TE"];
const RUNS = 2000;

/** Whether he can still change anything. */
export const stillToPlay = (p: OddsPlayer) => (p.state === "pre" ? !p.out : p.state === "in");

/** The best lineup's total: every slot its best scorer, the flex the best of what is left. */
export function bestTotal(players: { position: string; points: number }[], slots: string[]): number {
  const by = new Map<string, number[]>();
  for (const p of players) by.set(p.position, [...(by.get(p.position) ?? []), p.points]);
  for (const list of by.values()) list.sort((a, b) => b - a);

  let total = 0;
  for (const slot of slots) if (slot !== "FLEX") total += by.get(slot)?.shift() ?? 0;
  const rest = FLEX.flatMap((pos) => by.get(pos) ?? []).sort((a, b) => b - a);
  for (const slot of slots) if (slot === "FLEX") total += rest.shift() ?? 0;
  return total;
}

/** A small seeded generator, so the same scores always give the same chance and a poll cannot make it jitter. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finish(p: OddsPlayer, random: () => number): number {
  if (!stillToPlay(p)) return p.points;
  const share = p.state === "pre" ? 1 : Math.min(1, Math.max(0, p.left ?? 0.5));
  const base = Math.max(0, p.projected);
  // Box-Muller, held at nought: what is still to come is never negative.
  const z = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  return p.points + Math.max(0, base * share + z * SPREAD * base * Math.sqrt(share));
}

/** The home side's chance, 0 to 1. A level finish counts half each way. */
export function bestBallOdds(home: OddsPlayer[], away: OddsPlayer[], slots: string[]): number {
  const settled = ![...home, ...away].some(stillToPlay);
  const random = seeded(home.length * 7919 + away.length);
  const runs = settled ? 1 : RUNS;
  let won = 0;
  for (let i = 0; i < runs; i++) {
    const h = bestTotal(home.map((p) => ({ position: p.position, points: finish(p, random) })), slots);
    const a = bestTotal(away.map((p) => ({ position: p.position, points: finish(p, random) })), slots);
    won += Math.abs(h - a) < 0.005 ? 0.5 : h > a ? 1 : 0;
  }
  return won / runs;
}

/**
 * The points `who` has to finish on for his side to pass `target`, if nobody
 * else on it adds anything. Null when no score of his would do it.
 *
 * Not simply the gap: his first points only take a slot off somebody, so a
 * side thirteen behind can need twenty-two from him.
 */
export function pointsNeeded(side: OddsPlayer[], who: OddsPlayer, target: number, slots: string[]): number | null {
  const passes = (points: number) =>
    bestTotal(side.map((p) => ({ position: p.position, points: p === who ? points : p.points })), slots) > target + 0.004;
  const MOST = 1000;
  if (!passes(MOST / 10)) return null;
  // Tenths, which is as finely as a score is shown.
  let lo = Math.floor(who.points * 10);
  let hi = MOST;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (passes(mid / 10)) hi = mid;
    else lo = mid;
  }
  return hi / 10;
}
