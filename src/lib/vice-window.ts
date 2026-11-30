/**
 * When Vice City Fantasy is on: two fixed instants, so the whole league goes
 * back to the standard look at the same moment rather than at each phone's
 * own midnight. Kept apart from vice.ts, which is a client module, so the
 * layout's pre-paint script can be written from the same two numbers.
 */

/** Midnight Central, Monday November 30. */
export const VICE_START = Date.UTC(2026, 10, 30, 6);
/** 10:00 a.m. Central, Tuesday December 15 (CST is UTC−6 in December). */
export const VICE_END = Date.UTC(2026, 11, 15, 16);

export function viceWindow(now: number): boolean {
  return now >= VICE_START && now < VICE_END;
}

/** Whole days left, counting today, for the menu row. Never below one while it runs. */
export function viceDaysLeft(now: number): number {
  return Math.max(1, Math.ceil((VICE_END - Math.max(now, VICE_START)) / 86_400_000));
}

/**
 * The pre-paint half: sets the attribute before the first frame, so a launch
 * inside the window never flashes the standard look. Sixteen-bit wins, so it
 * runs after that has been decided.
 */
export const VICE_PREPAINT = `try{var n=Date.now();if(n>=${VICE_START}&&n<${VICE_END}&&d.dataset.retro!=="1")d.dataset.vice="1";}catch(e){}`;
