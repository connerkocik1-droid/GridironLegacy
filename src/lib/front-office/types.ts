/**
 * Front Office: the shapes every part of the GM engine agrees on.
 *
 * Front Office is a single-player NFL general manager game that sits beside
 * the league, not inside it. Nothing here reads or writes the Pylon Fantasy
 * tables; a franchise is its own save, and the engine below is pure functions
 * over these types so every rule can be tested without a browser or a
 * database. See FRONT-OFFICE.md for the plan this is the first piece of.
 */

/** Every position a 53-man roster carries. */
export const POSITIONS = [
  "QB", "RB", "WR", "TE", "OT", "IOL",
  "EDGE", "DT", "LB", "CB", "S", "K", "P",
] as const;
export type Pos = (typeof POSITIONS)[number];

import type { Contract } from "./contracts";

export interface Player {
  id: string;
  name: string;
  pos: Pos;
  /** ISO birthday. An age is right for one day; a birthday stays right. */
  born: string;
  /** NFL team abbreviation, or null for a free agent or a prospect. */
  team: string | null;
  /** Current ability, 40-99. */
  ovr: number;
  /** The ceiling development is aiming at, 40-99. Never below ovr. */
  pot: number;
  /** Seasons in the league; 0 for a rookie. */
  exp: number;
  /** Overall pick number he was drafted at, or null if undrafted. */
  pick?: number | null;
  contract?: Contract;
}

/** A draft pick as a tradeable asset. */
export interface Pick {
  id: string;
  /** Team that owns it now. */
  owner: string;
  /** Team whose record decides where it lands. */
  from: string;
  season: number;
  round: number;
  /** Known once the season it belongs to has finished; estimated before that. */
  overall?: number;
}

/** What a front office is trying to do this year. Shapes what it values. */
export type Mode = "contend" | "balanced" | "rebuild";

export interface Team {
  abbr: string;
  mode: Mode;
  roster: Player[];
  picks: Pick[];
}
