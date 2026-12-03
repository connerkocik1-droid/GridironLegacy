/**
 * The league's rules, season by season, from 2013.
 *
 * Everything the engine needs to play a season the way it was really played:
 * how many games, how many teams make the playoffs, roster and practice squad
 * sizes, injured reserve returns, the trade deadline, kickoff and overtime
 * rules, the minimum salaries. Past the last listed season the newest rules
 * carry forward (league evolution may change them later).
 *
 * Money is in thousands of dollars, like contracts.ts.
 */
import { capFor } from "./contracts";

export interface Era {
  season: number;
  cap: number;
  regularSeasonGames: number;
  preseasonGames: number;
  playoffTeams: number;
  /** Players who may dress on game day. */
  gamedayActives: number;
  activeRoster: number;
  offseasonRoster: number;
  practiceSquad: number;
  /** Players a team may bring back from injured reserve in a season. */
  irReturns: number;
  /** Weeks a player must stay on injured reserve before he can return. */
  irMinWeeks: number;
  /** The deadline falls after this regular-season week. */
  tradeDeadlineAfterWeek: number;
  kickoff: "classic" | "fair-catch-25" | "dynamic";
  kickoffTouchbackLine: number;
  /** Line of scrimmage for an extra point kick. */
  patLine: number;
  overtime: {
    regularMinutes: number;
    /** Whether both teams get the ball even after an opening touchdown. */
    regularBothPossess: boolean;
    playoffBothPossess: boolean;
  };
  /** Minimum base salary by accrued seasons (0 = rookie), thousands. */
  minimumSalary: number[];
  /** "2011" uses the old fifth-year option formula, "2020" the tiered one. */
  fifthYearOption: "2011" | "2020";
  postJuneFirstDesignations: number;
  compPicksMax: number;
  compPicksPerTeamMax: number;
}

/** Rookie minimums under the 2011 and 2020 bargaining agreements. */
const ROOKIE_MIN: Record<number, number> = {
  2013: 405, 2014: 420, 2015: 435, 2016: 450, 2017: 465, 2018: 480, 2019: 495,
  2020: 610, 2021: 660, 2022: 705, 2023: 750, 2024: 795, 2025: 840, 2026: 885,
};
/** How far above the rookie minimum each step of service sits, by agreement. */
const MIN_STEPS_2011 = [0, 75, 150, 225, 300, 300, 300, 450];
const MIN_STEPS_2020_SHARE = [1, 1.136, 1.215, 1.294, 1.373, 1.373, 1.373, 1.469];

export const FIRST_ERA = 2013;
export const LAST_LISTED_ERA = 2026;

export function eraFor(season: number): Era {
  const s = Math.max(FIRST_ERA, season);
  const listed = Math.min(s, LAST_LISTED_ERA);
  const rookieMin = ROOKIE_MIN[listed] * (s > LAST_LISTED_ERA ? capFor(s) / capFor(LAST_LISTED_ERA) : 1);
  const minimumSalary = s < 2020
    ? MIN_STEPS_2011.map((step) => Math.round(rookieMin + step))
    : MIN_STEPS_2020_SHARE.map((m) => Math.round((rookieMin * m) / 5) * 5);
  return {
    season: s,
    cap: capFor(s),
    regularSeasonGames: s >= 2021 ? 17 : 16,
    preseasonGames: s === 2020 ? 0 : s >= 2021 ? 3 : 4,
    playoffTeams: s >= 2020 ? 14 : 12,
    gamedayActives: s >= 2020 ? 48 : 46,
    activeRoster: 53,
    offseasonRoster: 90,
    practiceSquad: s === 2013 ? 8 : s < 2020 ? 10 : s < 2025 ? 16 : 17,
    irReturns: s < 2017 ? 1 : s < 2020 ? 2 : s < 2022 ? 99 : 8,
    irMinWeeks: s < 2020 ? 8 : s < 2022 ? 3 : 4,
    tradeDeadlineAfterWeek: s >= 2022 ? 9 : 8,
    kickoff: s >= 2024 ? "dynamic" : s >= 2023 ? "fair-catch-25" : "classic",
    kickoffTouchbackLine: s >= 2025 ? 35 : s >= 2024 ? 30 : s >= 2016 ? 25 : 20,
    patLine: s >= 2015 ? 15 : 2,
    overtime: {
      regularMinutes: s >= 2017 ? 10 : 15,
      regularBothPossess: s >= 2025,
      playoffBothPossess: s >= 2022,
    },
    minimumSalary,
    fifthYearOption: s >= 2021 ? "2020" : "2011",
    postJuneFirstDesignations: 2,
    compPicksMax: 32,
    compPicksPerTeamMax: 4,
  };
}
