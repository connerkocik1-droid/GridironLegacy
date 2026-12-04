/**
 * Every tuning knob the game sim has, in one place, per era.
 *
 * The league's own shape (how often teams pass, how far throws travel, how
 * runs are distributed, kicking, penalties) comes from baseline.ts, fit to
 * real play-by-play. These knobs only say how strongly ratings move a play
 * away from that league average, plus a few small offsets where the sim's
 * structure leaves a gap the data alone can't close. calibrate.mts checks
 * the result against real seasons; change a knob, re-run it, and commit the
 * report with the change.
 *
 * Effect sizes are per 10 rating points of difference from the league's
 * average unit, in logit units unless noted.
 */

export interface Knobs {
  /** Pass rush minus protection and the QB's pocket feel, on sack odds. */
  sack: number;
  /** QB mobility on scramble odds. */
  scramble: number;
  /** QB accuracy, receiver quality and coverage on completion odds. */
  cmpQb: number;
  cmpReceiver: number;
  cmpCoverage: number;
  /** Pass rush that didn't get home still hurries throws. */
  cmpRush: number;
  /** QB decision-making and the secondary's ball skills on interception odds. */
  intQb: number;
  intDefense: number;
  /** Arm on how far throws travel (a shift of the air-yards draw). */
  arm: number;
  /** Receiver after-the-catch ability against tackling (shift of the YAC draw). */
  yac: number;
  /** Run blocking and the back against run defense (shift of the run draw). */
  run: number;
  /** Kicker accuracy on make odds; leg on long kicks. */
  kickAccuracy: number;
  kickLeg: number;
  /** Punter on where the return team starts (shift of the punt draw). */
  punt: number;
  /** Home team's edge, in rating units added to all its matchups. */
  home: number;
  /** Extra false starts for a road offense, as a multiplier. */
  roadFalseStart: number;
  /** Seconds between snaps when the clock keeps running. */
  tempoNormal: number;
  tempoHurry: number;
  tempoMilk: number;
  /** Seconds a snap takes from snap to whistle. */
  playSeconds: number;
  /** Logit offsets on the fitted models, to absorb what the sim's structure adds or drops. */
  passCallBias: number;
  goBias: number;
  sackBias: number;
  cmpBias: number;
  intBias: number;
  /** Logit offset on every kick, for the weather and kicker spread the bins average over. */
  fgBias: number;
  /** Shift of the run draw that applies to every team (league ypc). */
  runBias: number;
  /** Completion odds inside the opponent's 10, where the field shrinks. */
  redZoneCmp: number;
  /** Shift of the run draw inside the opponent's 10. */
  redZoneRun: number;
  /** Multiplier on all scrimmage penalty rates. */
  penaltyScale: number;
  /** Chance an onside kick is recovered by the kicking team. */
  onsideRecovery: number;
}

const BASE: Knobs = {
  sack: 0.3,
  scramble: 0.35,
  cmpQb: 0.2,
  cmpReceiver: 0.1,
  cmpCoverage: 0.12,
  cmpRush: 0.05,
  intQb: 0.18,
  intDefense: 0.1,
  arm: 0.12,
  yac: 0.12,
  run: 0.12,
  kickAccuracy: 0.25,
  kickLeg: 0.15,
  punt: 0.15,
  home: 0.07,
  roadFalseStart: 1.2,
  tempoNormal: 33,
  tempoHurry: 12,
  tempoMilk: 38,
  playSeconds: 6,
  passCallBias: 0,
  goBias: 0,
  sackBias: -0.07,
  cmpBias: 0,
  intBias: 0,
  runBias: 0.12,
  fgBias: 0.1,
  redZoneCmp: -0.35,
  redZoneRun: -0.15,
  penaltyScale: 1,
  onsideRecovery: 0.12,
};

/** Per-era changes from the base knobs, keyed by the first season they apply. */
const ERAS: Array<{ from: number; knobs: Partial<Knobs> }> = [
  { from: 2013, knobs: { onsideRecovery: 0.2 } },
  // The 2018 kickoff changes made onside kicks much harder.
  { from: 2018, knobs: { onsideRecovery: 0.1 } },
];

export function knobsFor(season: number): Knobs {
  let k = { ...BASE };
  for (const e of ERAS) if (season >= e.from) k = { ...k, ...e.knobs };
  return k;
}
