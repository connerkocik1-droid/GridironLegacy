/**
 * The moments playoff mode stops for: a touchdown, and a player reaching 15,
 * 20, 25, 30, 35, 40, 45 or 50 points. Pure, so it can be tested without a
 * page.
 *
 * A touchdown is one more of them in his stats than at the last live reading,
 * not a jump in points: a long field goal is worth more than a passing
 * touchdown's margin over a big run, and a threshold would get both wrong.
 *
 * As with retro-cues.ts and vice-cues.ts: a first reading is never a moment
 * (opening the page mid-game must not replay the afternoon), a correction
 * downwards is never one, and a player who is not live is skipped. A reading
 * that jumps several marks at once celebrates the highest.
 */

export const MARKS = [15, 20, 25, 30, 35, 40, 45, 50] as const;
export type Mark = (typeof MARKS)[number];

export interface MomentReading {
  name: string;
  points: number;
  live: boolean;
  /** player_scores.stats, as scoring.ts writes it. */
  stats: Record<string, unknown> | null;
}

/** How a touchdown came: thrown, returned or taken away by a defence, or carried or caught. */
export type TdHow = "pass" | "defense" | "score";

export type Moment =
  | { kind: "td"; name: string; gain: number; count: number; how: TdHow }
  | { kind: "mark"; name: string; mark: Mark; points: number };

const TD_KEYS = ["passTd", "rushTd", "recTd", "defTd", "kickReturnTd", "puntReturnTd"];

/** Only the touchdowns out of a stat line, which is all a page needs sent to spot one. */
export function tdStats(stats: Record<string, unknown> | null | undefined): MomentReading["stats"] {
  return Object.fromEntries(TD_KEYS.flatMap((k) => (Number(stats?.[k]) ? [[k, Number(stats?.[k])]] : [])));
}

function howOf(before: MomentReading["stats"], after: MomentReading["stats"]): TdHow {
  const more = (k: string) => (Number(after?.[k]) || 0) > (Number(before?.[k]) || 0);
  if (more("rushTd") || more("recTd")) return "score";
  return more("passTd") ? "pass" : "defense";
}

/** Every touchdown in a player's stats, thrown, run, caught or returned. */
export function touchdownsIn(stats: MomentReading["stats"]): number {
  return TD_KEYS.reduce((n, k) => n + (Number(stats?.[k]) || 0), 0);
}

/** The highest mark crossed going from one score to another, or null. */
export function markCrossed(before: number, after: number): Mark | null {
  return [...MARKS].reverse().find((m) => before < m && after >= m) ?? null;
}

/**
 * What happened between two readings, in the order to play it: touchdowns
 * first, biggest gain first, then marks from the highest down.
 */
export function bigMoments(before: MomentReading[] | null, after: MomentReading[]): Moment[] {
  if (!before) return [];
  const was = new Map(before.map((r) => [r.name, r]));
  const tds: Extract<Moment, { kind: "td" }>[] = [];
  const marks: Extract<Moment, { kind: "mark" }>[] = [];
  for (const r of after) {
    const prior = was.get(r.name);
    if (!r.live || !prior) continue;
    const count = touchdownsIn(r.stats) - touchdownsIn(prior.stats);
    if (count > 0) tds.push({ kind: "td", name: r.name, gain: r.points - prior.points, count, how: howOf(prior.stats, r.stats) });
    const mark = markCrossed(prior.points, r.points);
    if (mark) marks.push({ kind: "mark", name: r.name, mark, points: r.points });
  }
  return [...tds.sort((a, b) => b.gain - a.gain), ...marks.sort((a, b) => b.mark - a.mark)];
}
