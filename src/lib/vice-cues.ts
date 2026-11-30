/**
 * Which banner the Vice skin plays for one of the reader's own players, if
 * any. Pure, so it can be tested without a page.
 *
 * TOUCHDOWN is a touchdown: his stat line counts one more TD than it did at
 * the last live reading. It is read off the line rather than off the points,
 * because a passing touchdown is worth less than a long run and a points
 * threshold would call one a big play and the other a touchdown.
 *
 * A Big Play is a big gain that was not a touchdown — the same three-point
 * jump that fires sixteen-bit's fanfare, roughly a thirty-yard play.
 *
 * As there: a first reading is never a play (opening the page mid-game must
 * not banner everybody who has already scored), a drop is never a play, and a
 * player who is not live is skipped. One banner at a time, so one answer: a
 * touchdown beats a big play, and the bigger gain wins a tie between two.
 */

import { FANFARE_MIN } from "./retro-cues";

export interface ViceReading {
  name: string;
  points: number;
  live: boolean;
  statLine: string;
}

export interface VicePlay {
  kind: "td" | "big";
  name: string;
  gain: number;
}

/**
 * Touchdowns in a stat line, as scoring.ts writes one: "2 pass TD · 41 rush
 * yds · 1 rush TD" is three, and a defence's "1 KORTD" is one.
 */
export function touchdowns(statLine: string): number {
  let n = 0;
  for (const m of statLine.matchAll(/(\d+)\s+(?:[a-z]+\s+)?[A-Z]*TD\b/g)) n += Number(m[1]);
  return n;
}

export function vicePlay(before: ViceReading[] | null, after: ViceReading[]): VicePlay | null {
  if (!before) return null;
  const was = new Map(before.map((r) => [r.name, r]));
  let best: VicePlay | null = null;
  for (const r of after) {
    if (!r.live) continue;
    const prior = was.get(r.name);
    if (!prior) continue;
    const gain = r.points - prior.points;
    const scored = touchdowns(r.statLine) > touchdowns(prior.statLine);
    const kind = scored ? "td" : gain >= FANFARE_MIN ? "big" : null;
    if (!kind) continue;
    const play: VicePlay = { kind, name: r.name, gain };
    if (
      !best ||
      (play.kind === "td" && best.kind !== "td") ||
      (play.kind === best.kind && play.gain > best.gain)
    ) {
      best = play;
    }
  }
  return best;
}

/** The line under the banner: "Bijan Robinson +6.1". */
export function vicePlayText(play: VicePlay): string {
  return `${play.name} +${play.gain.toFixed(1)}`;
}
