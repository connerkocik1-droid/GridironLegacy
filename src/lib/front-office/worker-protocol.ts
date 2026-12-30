/**
 * The messages between the Front Office screens and the worker that runs the
 * league. Every request carries an id; the worker answers once with the same
 * id, either a result or an error message.
 */
import type { LabMove, LabResult } from "./league/caplab";
import type { CutPreview, TalkResult } from "./league/moves";
import type { DraftView } from "./league/draft-view";
import type { Deal, FoundDeal, TradePreview, TradesView } from "./league/trades";
import type { CapView, FreeAgencyView, OfferPreview, TalkView } from "./league/office-views";
import type { Difficulty, TenderLevel } from "./league/state";
import type { Offer } from "./negotiation";
import type { HomeView, LeagueView, RosterView, SaveMeta } from "./league/views";
import type { SlotMeta } from "./save/store";
import type { Pos } from "./types";

export type SimTarget = "week" | "playoffs" | "season";

export type OffseasonStep = "league-year" | "free-agency" | "next-round" | "draft" | "camp" | "week-1";

export type DraftUntil = "user" | "next" | "end";

/** Ways to look for a deal: offers for one of yours, the price of one of theirs, a starter at a position, or fill in your side. */
export type TradeFinder =
  | { kind: "shop"; id: string }
  | { kind: "target"; partner: string; id: string }
  | { kind: "position"; pos: Pos }
  | { kind: "complete"; deal: Deal };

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
  /** One step of the offseason: the new league year, free agency, the next market round, the draft, camp, week 1. */
  | { cmd: "step"; to: OffseasonStep }
  /** The staff settles the user's expiring deals. */
  | { cmd: "staffResign" }
  | { cmd: "cap" }
  | { cmd: "freeAgency"; pos?: Pos }
  | { cmd: "talk"; id: string }
  | { cmd: "preview"; id: string; offer: Offer }
  | { cmd: "offer"; id: string; offer: Offer }
  | { cmd: "cut"; id: string; designate?: boolean }
  | { cmd: "restructure"; id: string; voidYears?: number }
  | { cmd: "tag"; id: string; kind: "franchise" | "transition" }
  | { cmd: "tender"; id: string; level: TenderLevel }
  | { cmd: "capLab"; moves: LabMove[] }
  | { cmd: "setDepth"; pos: Pos; order: string[] }
  /** The draft room: the class with the user's reads, the scouts, the draft while it is on. */
  | { cmd: "draft"; pos?: Pos }
  | { cmd: "scout"; id: string }
  | { cmd: "proDay"; school: string }
  | { cmd: "setBoard"; order: string[] }
  | { cmd: "pick"; id: string }
  /** Run the draft to the user's next pick, one pick, or the end. */
  | { cmd: "simDraft"; until: DraftUntil }
  /** The trade desk: your assets, one partner's, the block, the league's deals. */
  | { cmd: "trades"; partner?: string }
  | { cmd: "tradePreview"; deal: Deal }
  | { cmd: "proposeTrade"; deal: Deal }
  | { cmd: "setBlock"; ids: string[] }
  | { cmd: "tradeFinder"; find: TradeFinder }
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
  step: SaveMeta;
  staffResign: null;
  cap: CapView;
  freeAgency: FreeAgencyView;
  talk: TalkView;
  preview: OfferPreview;
  offer: TalkResult;
  cut: CutPreview;
  restructure: null;
  tag: number;
  tender: number;
  capLab: LabResult;
  setDepth: null;
  draft: DraftView;
  scout: null;
  proDay: null;
  setBoard: null;
  pick: null;
  simDraft: null;
  trades: TradesView;
  tradePreview: TradePreview;
  proposeTrade: string;
  setBlock: null;
  tradeFinder: FoundDeal[];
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
