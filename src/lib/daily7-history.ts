/**
 * What this browser remembers of the days it has played. There is no account,
 * so this is all there is: clear the browser's storage and the streak goes too.
 */

/** The days finished, for the streak. Older than the scores, so it can hold days they do not. */
const DAYS_KEY = "pylon:daily7:days";
/** Score and picks for each day finished since scores ran 0 to 100. */
const RESULTS_KEY = "pylon:daily7:results";
/** Whether the wrap-up should run short. */
const QUICK_KEY = "pylon:daily7:quick";
const KEPT = 400;

export interface Result { score: number; picks: number[] }
export interface History { days: number[]; results: Record<number, Result> }

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null; // Storage off, or something else's value under the key.
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not kept. Nothing on the screen depends on it.
  }
}

export function readHistory(): History {
  const days = read(DAYS_KEY);
  const kept = read(RESULTS_KEY);
  const results: Record<number, Result> = {};
  for (const [day, r] of Object.entries(kept && typeof kept === "object" ? kept : {})) {
    const { score, picks } = (r ?? {}) as Partial<Result>;
    if (typeof score === "number" && Array.isArray(picks)) results[Number(day)] = { score, picks };
  }
  return { days: Array.isArray(days) ? days.filter((n): n is number => Number.isInteger(n)) : [], results };
}

/** The history with a day added to it. The first score for a day is the one that stands. */
export function withDay(h: History, day: number, result: Result): History {
  return {
    days: h.days.includes(day) ? h.days : [...h.days, day],
    results: h.results[day] ? h.results : { ...h.results, [day]: result },
  };
}
export function record(day: number, result: Result) {
  const h = withDay(readHistory(), day, result);
  write(DAYS_KEY, h.days.slice(-KEPT));
  write(RESULTS_KEY, Object.fromEntries(Object.entries(h.results).slice(-KEPT)));
}

/** Days in a row up to this one, or up to the day before when this one is still to play. */
export function streakTo(day: number, days: number[]): number {
  const played = new Set(days);
  let last = played.has(day) ? day : day - 1;
  let n = 0;
  while (played.has(last)) { n++; last--; }
  return n;
}

export interface Summary {
  played: number;
  streak: number;
  longest: number;
  average: number | null;
  best: number | null;
  /** The last two weeks, oldest first, with null for a day missed. */
  recent: { day: number; score: number | null }[];
}
export function summarize({ days, results }: History, today: number): Summary {
  const scores = Object.values(results).map((r) => r.score);
  const first = Math.max(1, today - 13);
  return {
    played: days.length,
    streak: streakTo(today, days),
    longest: days.reduce((most, day) => Math.max(most, streakTo(day, days)), 0),
    average: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    best: scores.length ? Math.max(...scores) : null,
    recent: Array.from({ length: today - first + 1 }, (_, i) => ({ day: first + i, score: results[first + i]?.score ?? null })),
  };
}

export const readQuick = () => read(QUICK_KEY) === true;
export const saveQuick = (quick: boolean) => write(QUICK_KEY, quick);
