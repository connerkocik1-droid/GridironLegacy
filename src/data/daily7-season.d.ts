import type { PlayerRow } from "./daily7-data";

export interface Refresh {
  /** The first day that deals from it. */
  from: number;
  season: number;
  players: PlayerRow[];
}
/** Oldest first. */
export const REFRESHES: Refresh[];
