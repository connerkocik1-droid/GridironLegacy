/**
 * What a player is worth to a week he has not played yet: the average of his
 * last five starts.
 *
 * A start is a week he scored at least a point. That leaves out the weeks that
 * say nothing about him — a bye, which has no score at all; a game he left in
 * the first quarter; a week he was inactive and the feed wrote him a nought —
 * so one bad Sunday on the injury report does not sink him for a month. The
 * five are counted back from the week before the one being projected, over
 * however many weeks it takes to find them.
 *
 * A player with no start yet (the first week, or a man who has not played)
 * has no average; the caller says what stands in for him.
 */

export const RECENT_STARTS = 5;
/** A week under this is not a start. */
export const START_FLOOR = 1;

export interface WeekScore {
  player_name: string;
  week: number;
  points: number | string;
}

export function recentAverages(rows: WeekScore[], beforeWeek: number): Map<string, number> {
  const byPlayer = new Map<string, { week: number; points: number }[]>();
  for (const r of rows) {
    const points = Number(r.points);
    if (r.week >= beforeWeek || !(points >= START_FLOOR)) continue;
    const list = byPlayer.get(r.player_name) ?? [];
    list.push({ week: r.week, points });
    byPlayer.set(r.player_name, list);
  }

  const out = new Map<string, number>();
  for (const [name, starts] of byPlayer) {
    const last = starts.sort((a, b) => b.week - a.week).slice(0, RECENT_STARTS);
    out.set(name, Math.round((last.reduce((s, x) => s + x.points, 0) / last.length) * 10) / 10);
  }
  return out;
}
