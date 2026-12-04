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

export const ENGINE_VERSION = 1;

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
}

export interface DeadMoney { season: number; amount: number; player: string }

export interface LeagueTeam {
  abbr: string;
  headCoach: string | null;
  /** Orders set by hand; positions left out follow overall. */
  depth: DepthOrder;
  dead: DeadMoney[];
  /** Players brought back from injured reserve this season. */
  irReturns: number;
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
  | "re-signing" | "champion" | "relocation" | "playoffs";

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
}

export const EVENT_LIMIT = 1500;
