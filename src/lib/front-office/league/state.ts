/**
 * The whole of a Front Office save: one plain object, so it serializes as
 * JSON and a loaded save carries on exactly where it stopped.
 *
 * The functions that advance a league (league.ts, offseason.ts) change the
 * state they are given in place: a season touches thousands of players
 * every week, and copying the save each time would cost more than the sim.
 * Randomness comes only from `rng`, which lives in the state, so the same
 * save advanced the same way always gives the same league.
 */
import type { BundlePlayer } from "../bundle";
import type { RngState } from "../rng";
import type { ScheduledGame } from "../season/schedule";
import type { PlayoffSeeds, Round } from "../season/playoffs";
import type { PlayerLine, TeamStats } from "../sim/game";
import type { DepthOrder, Units } from "../sim/team";
import type { Offer, Personality } from "../negotiation";
import type { ClassProspect, DraftClassData } from "../classes";
import type { Scout } from "../scouting";
import type { Pos } from "../types";

export const ENGINE_VERSION = 3;

export type Difficulty = "rookie" | "pro" | "all-pro" | "legend";
export type Phase = "regular" | "playoffs" | "offseason";

export interface Injury {
  weeks: number;
  seasonEnding: boolean;
  season: number;
  week: number;
}

export interface LeaguePlayer extends Omit<BundlePlayer, "born" | "status"> {
  born: string;
  /** No birthday on record; this one is a guess from his years in the league. */
  bornEstimated?: boolean;
  /** RET: retired, kept for history. */
  status: BundlePlayer["status"] | "RET";
  injury: Injury | null;
  /** League years he was franchise or transition tagged, oldest first. */
  tagged?: number[];
}

export interface DeadMoney {
  season: number;
  amount: number;
  player: string;
  /**
   * A post-June 1 release before June: his whole cap hit stays on the books
   * until the June date, then drops to this.
   */
  afterJune1?: number;
}

export interface LeagueTeam {
  abbr: string;
  headCoach: string | null;
  /** Orders set by hand; positions left out follow overall. */
  depth: DepthOrder;
  dead: DeadMoney[];
  /** Players brought back from injured reserve this season. */
  irReturns: number;
  /** Room left unspent last league year, added to this year's cap. */
  rollover?: { season: number; amount: number };
  /** Post-June 1 designations used this league year. */
  june1Cuts?: { season: number; count: number };
  /** The club's scouts (Phase 7 adds hiring and firing). */
  scouts?: Scout[];
}

/** Where a draft pick went: a pick swap (offer-sheet compensation, later trades). */
export interface PickMove { season: number; round: number; from: string; to: string; why: string }

/** A compensatory pick: added at the end of a round for free agents lost. */
export interface CompPick { season: number; round: number; team: string; apy: number; player: string }

/** One club's offer to a free agent. */
export interface Bid { team: string; offer: Offer; round: number }

export interface MarketEntry {
  /** His club last season, when his deal ran out there (counts toward comp picks). */
  from: string | null;
  /** Unrestricted (his deal ran out); cut players are free agents too but count for no picks. */
  ufa: boolean;
  personality: Personality;
  /** What he wants now. Falls as the market goes on without him. */
  apy: number;
  years: number;
  guaranteedShare: number;
  bids: Bid[];
  /** Restricted free agent: his club can match any offer sheet. */
  rfa?: { team: string; level: TenderLevel };
  /** Times the user's club has offered him, for how patient he is. */
  userRounds?: number;
  /** He stopped taking the user's calls until this round. */
  walkedUntil?: number;
}

export type TenderLevel = "erfa" | "rofr" | "second" | "first" | "transition";

export interface Signing {
  round: number;
  player: string;
  team: string;
  from: string | null;
  apy: number;
  years: number;
  ufa: boolean;
}

export type OffseasonStage = "re-sign" | "free-agency" | "draft" | "camp";

/** The new league year, from re-signing through camp. Null between the Super Bowl and the new league year. */
export interface OffseasonState {
  stage: OffseasonStage;
  /** Draft order for this year's draft, from last season's finish. */
  draftOrder: string[];
  /** Division finish last season, for the schedule formula. */
  places: Record<string, number>;
  /** Free agency round, from 0. */
  round: number;
  /** The user's players whose deals ran out and who have not been re-signed or let go. */
  expiring: string[];
  market: Record<string, MarketEntry>;
  signings: Signing[];
  /** Has the draft been held? */
  drafted: boolean;
  /** Tags used this year, by club. */
  tags: Record<string, string>;
  /** Last season's cap hit for each player whose deal ran out: the floor for a tag. */
  priorHits: Record<string, number>;
}

export interface GameScore {
  homeScore: number;
  awayScore: number;
  overtime: boolean;
}

export interface LeagueGame extends ScheduledGame {
  result: GameScore | null;
}

export interface SeasonSummary {
  season: number;
  champion: string | null;
  runnerUp: string | null;
  seeds: PlayoffSeeds | null;
  /** Final regular-season record and points for every club. */
  records: Record<string, { w: number; l: number; t: number; pf: number; pa: number; place: number }>;
  playoffs: Array<{ round: Round; home: string; away: string; homeScore: number; awayScore: number }>;
}

export type EventKind =
  | "injury" | "ir" | "return" | "signing" | "release" | "retirement" | "draft"
  | "re-signing" | "champion" | "relocation" | "playoffs" | "tag" | "tender" | "restructure"
  | "extension" | "comp-pick" | "offer-sheet" | "trade";

export interface LeagueEvent {
  season: number;
  week: number;
  kind: EventKind;
  team?: string;
  player?: string;
  text: string;
}

/** One player's season at one club, zero fields left out to keep saves small. */
export interface CareerLine {
  season: number;
  team: string;
  games: number;
  line: Partial<Omit<PlayerLine, "team">>;
}

export interface LeagueState {
  engineVersion: number;
  seed: number;
  rng: RngState;
  /** Where the save began. */
  start: { season: number; week: number };
  season: number;
  /** Week of the season; 0 in the offseason. */
  week: number;
  phase: Phase;
  userTeam: string;
  difficulty: Difficulty;
  teams: Record<string, LeagueTeam>;
  players: Record<string, LeaguePlayer>;
  /** This season's games, regular season first, then playoff rounds as they are set. */
  schedule: LeagueGame[];
  seeds: PlayoffSeeds | null;
  /** League average units at the season's start: what every game is measured against. */
  norms: Units | null;
  stats: Record<string, PlayerLine & { games: number }>;
  teamStats: Record<string, TeamStats>;
  history: SeasonSummary[];
  careers: Record<string, CareerLine[]>;
  /** Newest last; trimmed to the most recent EVENT_LIMIT. */
  events: LeagueEvent[];
  nextId: number;
  /** The new league year in progress; null otherwise. */
  offseason: OffseasonState | null;
  compPicks: CompPick[];
  pickMoves: PickMove[];
  /** The user's talks with players this league year: offers made, and who stopped listening. */
  talks?: Record<string, Talk>;
  /** College prospects in the classes being scouted (the next two drafts). */
  prospects: Record<string, Prospect>;
  /** Real classes further out, held as the bundle gave them until they are close. */
  futureClasses: DraftClassData[];
  scouting: ScoutingState;
  /** The draft in progress; null otherwise. */
  draft: LiveDraft | null;
  /** The last few drafts, newest last. */
  drafts: DraftRecap[];
  /** Every trade, newest last, trimmed to the most recent few hundred. Older saves have none. */
  trades?: TradeRecord[];
  /** The user's players on the trade block. */
  tradeBlock?: string[];
}

/** One trade: what each of the two clubs got, in words. */
export interface TradeRecord {
  season: number;
  week: number;
  when: "season" | "offseason" | "draft";
  teams: [string, string];
  /** What teams[0] got, then what teams[1] got. */
  gets: [string[], string[]];
  /** The user's club was in it. */
  user: boolean;
  /** Where each club stood when it dealt: contending, in the middle, rebuilding. */
  modes?: [string, string];
}

export interface Prospect extends ClassProspect {
  /** The spring he is drafted. */
  classOf: number;
  /** The truth: nobody sees these, every club sees its scouts' read. */
  ovr: number;
  pot: number;
  /** Where the draft media rank him: public, and not the truth. */
  media: number;
  /** From a real class (the bundle), not generated. */
  real: boolean;
}

/** The user's scouting: points the scouts earn each week, and where they went. */
export interface ScoutingState {
  bank: number;
  points: Record<string, number>;
  /** The user's big board, best first; prospects left off follow the scouts' read. */
  board: string[];
  /** Schools whose pro day the user's scouts attended this spring. */
  proDays: string[];
  /** The spring the combine was last held: that class's numbers are public. */
  combineHeld: number | null;
}

export interface DraftPick {
  pick: number;
  round: number;
  team: string;
  comp: boolean;
  player: string | null;
  /** Where the media had the player taken, to show a reach or a steal. */
  media?: number;
}

export interface LiveDraft {
  season: number;
  picks: DraftPick[];
  /** Index of the pick on the clock. */
  at: number;
}

export interface DraftRecap {
  season: number;
  picks: Array<{ pick: number; round: number; team: string; player: string; name: string; pos: Pos; school: string; media: number }>;
}

export interface Talk {
  season: number;
  rounds: number;
  /** He walked: no more talks until the market moves on (or this season ends). */
  walked?: { stage: OffseasonStage | "season"; round: number };
}

export const EVENT_LIMIT = 1500;
