/**
 * What the real league looked like, season by season, as the sim needs it.
 *
 * league-data.json is written by scripts/front-office/league-metrics.mts from
 * nflverse play-by-play and schedules (2013 on). It holds two things per
 * season: the baseline the sim draws from (call models, yardage tables,
 * kicking, penalties) and the targets calibration compares against. It is
 * derived numbers only, never raw play-by-play, so it is safe to commit.
 */
import data from "./league-data.json";

export type PenaltyKind =
  | "offPre" | "defPre" | "offHold" | "defHold" | "dpi" | "offOther" | "defOther";

export interface Baseline {
  season: number;
  /** Logistic models; see models.ts for the features. */
  call: number[];
  go: number[];
  fgOrPunt: number[];
  /** Field goal make rate by kick distance; fgBins are the lower edges. */
  fgBins: number[];
  fgRates: number[];
  xpMake: number;
  /** Share of touchdowns followed by a two-point try, and how often it worked. */
  twoPtShare: number;
  twoPtSuccess: number;
  sackPerDropback: number;
  scramblePerDropback: number;
  sackYardsQ: number[];
  scrambleQ: number[];
  rushQ: number[];
  airQ: number[];
  /** Lower edges of the air-yard bins the next two tables use. */
  airBins: number[];
  cmpByAir: number[];
  intByAir: number[];
  yacQ: { behind: number[]; short: number[]; deep: number[] };
  fumbleLost: { rush: number; catch: number; sack: number };
  intReturnQ: number[];
  pickSix: number;
  /** Lower edges (punting team's yardline_100) of the punt tables. */
  puntBins: number[];
  /** Where the receiving team starts (its yardline_100) after a punt, by bin. */
  puntQ: number[][];
  puntReturnTd: number;
  /** Where the receiving team starts after a kickoff (its yardline_100). */
  kickoffQ: number[];
  kickReturnTd: number;
  outOfBounds: { run: number; catch: number };
  /** Accepted penalties per scrimmage snap by kind, with average yards. */
  penalties: Record<PenaltyKind, { rate: number; yards: number }>;
  /** Accepted penalties per kicking play. */
  kickPenaltyRate: number;
}

export interface Targets {
  season: number;
  games: number;
  pointsPerTeamGame: number;
  playsPerTeamGame: number;
  completionPct: number;
  yardsPerAttempt: number;
  sackRate: number;
  intRate: number;
  yardsPerCarry: number;
  fourthDownGoRate: number;
  fgPct: { under30: number; thirties: number; forties: number; fiftyPlus: number };
  penaltiesPerTeamGame: number;
  homeWinPct: number;
  /** Regular-season wins per team, ties as half. */
  wins: Record<string, number>;
  /** The season's passing yards leader. */
  passingLeaderYards: number;
}

interface LeagueData {
  builtAt: string;
  baselines: Record<string, Baseline>;
  targets: Record<string, Targets>;
}

const LEAGUE = data as unknown as LeagueData;

export const BASELINE_SEASONS = Object.keys(LEAGUE.baselines).map(Number).sort((a, b) => a - b);

/** The baseline for a season; seasons past the data use the newest one. */
export function baselineFor(season: number): Baseline {
  const s = BASELINE_SEASONS.reduce((best, y) => (y <= season ? y : best), BASELINE_SEASONS[0]);
  return LEAGUE.baselines[String(s)];
}

export function targetsFor(season: number): Targets | null {
  return LEAGUE.targets[String(season)] ?? null;
}

/** Every season's passing leader, for the calibration band. */
export function passingLeaders(): number[] {
  return Object.values(LEAGUE.targets).map((t) => t.passingLeaderYards).filter((y) => y > 0);
}
