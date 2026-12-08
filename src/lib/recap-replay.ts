"use client";

import type { RecapData } from "./recap";

/**
 * Playing the week recap again, on request, from anywhere in the app.
 *
 * The recap arrives on its own once a week (WeekRecap, on the Matchup page),
 * and once is the point of that. But a manager who closed it in a hurry, or
 * opened the app somewhere else, still wants to watch their week — so the
 * avatar menu can ask for it, and RecapReplay, mounted once above the router,
 * plays it over whatever page is there.
 */

export interface RecapAnswer {
  recap: RecapData | null;
  seenWeek: number | null;
  opensAt: number | null;
}

/** The latest recap, as /api/recap answers. Null when it cannot be had. */
export async function fetchRecap(): Promise<RecapAnswer | null> {
  try {
    const res = await fetch("/api/recap", { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as RecapAnswer;
  } catch {
    return null;
  }
}

/** Whether a recap is there to replay: one exists, and its week has opened. */
export function canReplay(answer: RecapAnswer | null, now = Date.now()): answer is RecapAnswer & { recap: RecapData } {
  return !!answer?.recap && answer.opensAt != null && now >= answer.opensAt;
}

const listeners = new Set<(data: RecapData) => void>();

export function onReplay(listener: (data: RecapData) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Plays this recap now, over the current page. */
export function replayRecap(data: RecapData) {
  for (const listener of listeners) listener(data);
}

/**
 * Marks a week's recap seen, so it does not then pop up on its own as well.
 * Fire and forget, as WeekRecap's own dismissal is.
 */
export function markRecapSeen(week: number) {
  void fetch("/api/recap", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ week }),
  }).catch(() => {});
}
