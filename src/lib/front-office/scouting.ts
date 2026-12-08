/**
 * College prospects, and how sure you can be about them.
 *
 * A prospect's true rating is built from what he did in college, ranked
 * against his position that season and discounted by the level he did it
 * against, with his recruiting grade as the prior for a thin résumé and his
 * age deciding how much room he has left. Nobody sees the true number: every
 * team sees a range, and the range narrows as scouts spend time on him. A
 * good scout who covers his region narrows it faster and centres it closer to
 * the truth; a poor one can be confidently wrong.
 */
import { initialPotential } from "./development";
import { percentileToOvr, productionScore, type SeasonLine } from "./ratings";
import { clamp, gauss, seeded } from "./rng";
import type { Pos } from "./types";

/** How much the competition he faced discounts what he did. */
export const LEVEL: Record<"p4" | "g5" | "fcs" | "other", number> = { p4: 1, g5: 0.86, fcs: 0.72, other: 0.6 };

export interface CollegeProspect {
  id: string;
  name: string;
  pos: Pos;
  born: string;
  school: string;
  level: keyof typeof LEVEL;
  region: string;
  /** 0-5 stars, as recruited out of high school. */
  stars?: number;
  /** His last two college seasons, most recent last. */
  lines: SeasonLine[];
}

export interface TrueRating { ovr: number; pot: number }

/**
 * The truth about a class: rank each prospect's college production within his
 * position, scale it by level, blend in his recruiting grade, and set his
 * ceiling by age. NFL-ready ratings sit well below veterans': a top-ten pick
 * is usually a 70-76 on arrival.
 */
export function rateClass(prospects: CollegeProspect[], draftSeason: number): Map<string, TrueRating> {
  const scores = prospects.map((p) => {
    const recent = p.lines.slice(-2);
    const s = recent.map((l, i) => (productionScore(p.pos, l) ?? 0) * (i === recent.length - 1 ? 0.65 : 0.35))
      .reduce((a, b) => a + b, 0);
    return { p, score: s * LEVEL[p.level] };
  });
  const byPos = new Map<Pos, number[]>();
  scores.forEach(({ p, score }) => { if (!byPos.has(p.pos)) byPos.set(p.pos, []); byPos.get(p.pos)!.push(score); });
  byPos.forEach((l) => l.sort((a, b) => a - b));

  const out = new Map<string, TrueRating>();
  for (const { p, score } of scores) {
    const pool = byPos.get(p.pos)!;
    const pct = pool.length > 1 ? pool.filter((x) => x < score).length / (pool.length - 1) : 0.5;
    // College production maps to a narrower, lower NFL band than veterans'.
    const production = 46 + (percentileToOvr(pct) - 45) * 0.55;
    const recruit = 48 + (p.stars ?? 2.5) * 4.5;
    const ovr = clamp(Math.round(0.75 * production + 0.25 * recruit), 42, 78);
    const age = draftSeason - Number(p.born.slice(0, 4));
    out.set(p.id, { ovr, pot: initialPotential(p.pos, ovr, age) });
  }
  return out;
}

export interface Scout {
  name: string;
  /** 0-1. Accuracy of his reads. */
  skill: number;
  /** Region he knows; reads there are sharper. */
  region: string;
}

export interface Read {
  /** What the board shows: a low and a high guess at each number. */
  ovr: [number, number];
  pot: [number, number];
  /** 0-1. How settled the read is. */
  confidence: number;
}

/**
 * Your read of a prospect after `points` of scouting time from `scout`.
 * Deterministic per team, scout and prospect, so reopening the board does not
 * reroll it; more points always narrow the range.
 */
export function scoutRead(truth: TrueRating, prospect: Pick<CollegeProspect, "id" | "region">, scout: Scout, points: number, teamSeed: number): Read {
  const local = scout.region === prospect.region ? 1.5 : 1;
  const effort = points * local * (0.5 + scout.skill);
  const confidence = clamp(effort / (effort + 12), 0, 0.97);
  // A bias that does not shrink with effort: what a poor scout gets wrong.
  let h = teamSeed;
  for (const ch of prospect.id + scout.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const rng = seeded(h);
  const bias = gauss(rng) * (1 - scout.skill) * 4;
  const noise = gauss(rng) * 7 * (1 - confidence);
  const centreOvr = truth.ovr + bias + noise;
  const centrePot = truth.pot + bias * 1.4 + noise * 1.3;
  const half = 1 + 9 * (1 - confidence);
  const r = (x: number) => clamp(Math.round(x), 40, 99);
  return {
    ovr: [r(centreOvr - half), r(centreOvr + half)],
    pot: [r(centrePot - half * 1.4), r(centrePot + half * 1.4)],
    confidence: Math.round(confidence * 100) / 100,
  };
}
