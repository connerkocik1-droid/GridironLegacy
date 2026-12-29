/**
 * The wire between whoever reads the scores and the layer that celebrates
 * them (BigMomentLayer.tsx). Module state rather than a context, so the last
 * reading of a game outlives the page it was read on: a touchdown while
 * somebody was moving from Playoffs to Matchup is still a touchdown.
 */

import { bigMoments, touchdownsIn, type Moment, type MomentReading } from "./big-moments";

/** One player as /api/matchup sends him. */
export interface Watched extends MomentReading {
  side: "home" | "away";
}

export interface Owner {
  name: string;
  mine: boolean;
}

export type Cue = Moment & { owner: Owner };

/**
 * Readings further apart than this are not two looks at the same afternoon. A
 * phone that has been in a pocket for an hour gets the score, not an hour of
 * touchdowns one after another.
 */
export const STALE_MS = 10 * 60_000;

const last = new Map<string, { at: number; readings: Watched[] }>();
const played = new Set<string>();
const listeners = new Set<(cues: Cue[]) => void>();

/**
 * What to celebrate between the last reading of this game and this one. Each
 * thing once: a stat taken away and given back, or an old response arriving
 * late, does not play it twice.
 */
export function momentsSince(key: string, readings: Watched[], now: number, watching = true): (Moment & { side: Watched["side"] })[] {
  const before = last.get(key);
  last.set(key, { at: now, readings });
  if (!before || !watching || now - before.at > STALE_MS) return [];
  const by = new Map(readings.map((r) => [r.name, r]));
  return bigMoments(before.readings, readings).flatMap((m) => {
    const r = by.get(m.name)!;
    const id = `${key}:${m.name}:${m.kind === "td" ? `td${touchdownsIn(r.stats)}` : m.mark}`;
    if (played.has(id)) return [];
    played.add(id);
    return [{ ...m, side: r.side }];
  });
}

/** Hands a fresh reading of a game over; anything worth stopping for is played. */
export function feedMoments(key: string, readings: Watched[] | undefined, owners: Record<"home" | "away", Owner>) {
  if (!readings?.length) return;
  const watching = typeof document === "undefined" || document.visibilityState === "visible";
  const cues = momentsSince(key, readings, Date.now(), watching).map(({ side, ...m }) => ({ ...m, owner: owners[side] }));
  if (cues.length) play(cues);
}

export function play(cues: Cue[]) {
  for (const listener of listeners) listener(cues);
}

export function onMoments(listener: (cues: Cue[]) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
