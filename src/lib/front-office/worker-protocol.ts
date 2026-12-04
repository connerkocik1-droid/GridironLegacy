/**
 * The messages between the Front Office screens and the worker that runs the
 * league. Every request carries an id; the worker answers once with the same
 * id, either a result or an error message.
 */
import type { Difficulty } from "./league/state";
import type { HomeView, LeagueView, RosterView, SaveMeta } from "./league/views";
import type { SlotMeta } from "./save/store";
import type { Pos } from "./types";

export type SimTarget = "week" | "playoffs" | "season";

export type BundleSource = { base: string; file: string } | { bytes: Uint8Array };

export type Command =
  | { cmd: "status" }
  | { cmd: "list" }
  | { cmd: "newGame"; source: BundleSource; team: string; difficulty: Difficulty; seed?: number; name?: string }
  | { cmd: "load"; slot: string }
  | { cmd: "delete"; slot: string }
  | { cmd: "rename"; slot: string; name: string }
  | { cmd: "export" }
  | { cmd: "import"; bytes: Uint8Array }
  | { cmd: "sim"; to: SimTarget }
  | { cmd: "offseason" }
  | { cmd: "setDepth"; pos: Pos; order: string[] }
  | { cmd: "home" }
  | { cmd: "roster"; team?: string }
  | { cmd: "league" };

export interface Results {
  status: { slot: string | null; meta: SaveMeta | null };
  list: SlotMeta[];
  newGame: SlotMeta;
  load: SlotMeta;
  delete: null;
  rename: null;
  export: { bytes: Uint8Array; name: string };
  import: SlotMeta;
  sim: SaveMeta;
  offseason: SaveMeta;
  setDepth: null;
  home: HomeView;
  roster: RosterView;
  league: LeagueView;
}

export type Request = Command & { id: number };

export type Response =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string }
  /** Sent while a long command runs. */
  | { id: number; progress: string };
