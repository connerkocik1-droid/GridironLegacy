/**
 * The play-by-play game sim.
 *
 * A state machine over quarter, clock, possession, down, distance, yard line,
 * score and timeouts. Each snap: the clock runs off between plays at the
 * situation's tempo (with the two-minute warning and timeouts), the offense
 * decides (kneel, go or kick on fourth down, run or pass) with models fit to
 * real play calls, a penalty may wipe the snap, and the play resolves from
 * the league's real yardage tables, shifted by the matchup between units.
 * Scoring, tries, kickoffs, punts, overtime and ties follow the era's rules.
 *
 * Pure and seeded: the same input and seed give the same game. Quick-sim and
 * watch mode (Phase 8) share it; onPlay lets a viewer step through plays.
 */
import { clamp, type Rng } from "../rng";
import { eraFor } from "../eras";
import { baselineFor, type Baseline, type PenaltyKind } from "./baseline";
import { knobsFor, type Knobs } from "./calibration";
import { callFeatures, drawShifted, fgFeatures, goFeatures, linear, logit, sigmoid, type Situation } from "./models";
import type { Lineup, Receiver, Runner, Units } from "./team";

/** How a head coach and his coordinators lean, as logit offsets (0 is the league). */
export interface CoachLean {
  /** Fourth downs and two-point tries. */
  aggression: number;
  /** Run/pass balance. */
  passLean: number;
  /** Penalty rate multiplier exponent: positive is cleaner. */
  discipline: number;
}

export const NEUTRAL_COACH: CoachLean = { aggression: 0, passLean: 0, discipline: 0 };

export interface GameInput {
  season: number;
  home: Lineup;
  away: Lineup;
  norms: Units;
  roof?: string | null;
  temp?: number | null;
  wind?: number | null;
  playoff?: boolean;
  /** No home field (a neutral site or the Super Bowl). */
  neutral?: boolean;
  coaches?: [CoachLean, CoachLean];
  /** Called after every play, for watch mode and debugging. */
  onPlay?: (p: PlayLog) => void;
}

export interface TeamStats {
  points: number;
  plays: number;
  passAtt: number;
  completions: number;
  passYds: number;
  passTd: number;
  ints: number;
  sacked: number;
  sackYds: number;
  rushes: number;
  rushYds: number;
  rushTd: number;
  fumblesLost: number;
  penalties: number;
  penaltyYds: number;
  firstDowns: number;
  thirdAtt: number;
  thirdConv: number;
  fourthDowns: number;
  fourthGo: number;
  fourthConv: number;
  /** Field goals by kick distance: under 30, 30s, 40s, 50 and over. */
  fgAtt: [number, number, number, number];
  fgMade: [number, number, number, number];
  xpAtt: number;
  xpMade: number;
  twoAtt: number;
  twoMade: number;
  punts: number;
  timeOfPossession: number;
}

export interface PlayerLine {
  team: string;
  passAtt: number; passCmp: number; passYds: number; passTd: number; passInt: number; sacked: number;
  rushAtt: number; rushYds: number; rushTd: number; fumLost: number;
  targets: number; rec: number; recYds: number; recTd: number;
  sacks: number; ints: number;
  fgAtt: number; fgMade: number; xpAtt: number; xpMade: number; punts: number;
}

export interface PlayLog {
  qtr: number;
  clock: number;
  offense: string;
  down: number;
  togo: number;
  yardline: number;
  kind: string;
  yards: number;
  text: string;
  score: [number, number];
}

export interface GameResult {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  overtime: boolean;
  stats: [TeamStats, TeamStats];
  players: Record<string, PlayerLine>;
}

const emptyStats = (): TeamStats => ({
  points: 0, plays: 0, passAtt: 0, completions: 0, passYds: 0, passTd: 0, ints: 0, sacked: 0, sackYds: 0,
  rushes: 0, rushYds: 0, rushTd: 0, fumblesLost: 0, penalties: 0, penaltyYds: 0, firstDowns: 0,
  thirdAtt: 0, thirdConv: 0, fourthDowns: 0, fourthGo: 0, fourthConv: 0,
  fgAtt: [0, 0, 0, 0], fgMade: [0, 0, 0, 0], xpAtt: 0, xpMade: 0, twoAtt: 0, twoMade: 0, punts: 0, timeOfPossession: 0,
});

const PEN_KINDS: PenaltyKind[] = ["offPre", "defPre", "offHold", "defHold", "dpi", "offOther", "defOther"];

function pick<T>(items: T[], weight: (t: T) => number, rng: Rng): T {
  let total = 0;
  for (const it of items) total += weight(it);
  let u = rng() * total;
  for (const it of items) { u -= weight(it); if (u <= 0) return it; }
  return items[items.length - 1];
}

type Mode = "modified" | "both";

class Game {
  readonly b: Baseline;
  readonly k: Knobs;
  readonly lineups: [Lineup, Lineup];
  readonly coaches: [CoachLean, CoachLean];
  readonly stats: [TeamStats, TeamStats] = [emptyStats(), emptyStats()];
  readonly players: Record<string, PlayerLine> = {};
  readonly era;
  score: [number, number] = [0, 0];
  timeouts: [number, number] = [3, 3];
  qtr = 1;
  clock = 900;
  pos: 0 | 1 = 0;
  y = 75;
  down = 1;
  togo = 10;
  running = false;
  oobRestart = false;
  over = false;
  openingReceiver: 0 | 1 = 0;
  ot = { active: false, possessions: 0, mode: "modified" as Mode };
  /** Weather penalties on kicking and deep passing, in logit units. */
  kickWeather = 0;
  deepWeather = 0;

  constructor(readonly input: GameInput, readonly rng: Rng) {
    this.b = baselineFor(input.season);
    this.k = knobsFor(input.season);
    this.era = eraFor(input.season);
    this.lineups = [input.home, input.away];
    this.coaches = input.coaches ?? [NEUTRAL_COACH, NEUTRAL_COACH];
    const indoor = /dome|closed/i.test(input.roof ?? "");
    if (!indoor) {
      const wind = input.wind ?? 0;
      const temp = input.temp ?? 60;
      this.kickWeather = -0.04 * Math.max(0, wind - 10) - (temp < 32 ? 0.15 : 0);
      this.deepWeather = -0.02 * Math.max(0, wind - 12);
    }
  }

  // ---------------------------------------------------------------- helpers

  get off() { return this.lineups[this.pos].units; }
  get def() { return this.lineups[1 - this.pos].units; }
  /** Difference from the league average, in tens of rating points. */
  d(u: Units, key: keyof Units): number { return (u[key] - this.input.norms[key]) / 10; }
  /** The offense's home edge in rating units (negative on the road). */
  get edge(): number { return this.input.neutral ? 0 : this.pos === 0 ? this.k.home : -this.k.home; }
  get diff(): number { return this.score[this.pos] - this.score[1 - this.pos]; }
  get gameSecs(): number { return this.qtr <= 4 ? (4 - this.qtr) * 900 + this.clock : 0; }
  get halfSecs(): number { return this.qtr === 1 || this.qtr === 3 ? this.clock + 900 : this.clock; }
  situation(): Situation {
    return { down: this.down, togo: this.togo, yardline: this.y, diff: this.diff, gameSecs: this.gameSecs, halfSecs: this.halfSecs };
  }
  line(id: string | null, team: number): PlayerLine | null {
    if (!id) return null;
    return (this.players[id] ??= {
      team: this.lineups[team].abbr,
      passAtt: 0, passCmp: 0, passYds: 0, passTd: 0, passInt: 0, sacked: 0,
      rushAtt: 0, rushYds: 0, rushTd: 0, fumLost: 0, targets: 0, rec: 0, recYds: 0, recTd: 0,
      sacks: 0, ints: 0, fgAtt: 0, fgMade: 0, xpAtt: 0, xpMade: 0, punts: 0,
    });
  }
  log(kind: string, yards: number, text: string) {
    this.input.onPlay?.({
      qtr: this.qtr, clock: Math.round(this.clock), offense: this.lineups[this.pos].abbr, down: this.down,
      togo: this.togo, yardline: this.y, kind, yards, text, score: [this.score[0], this.score[1]],
    });
  }
  tick(seconds: number) {
    const s = Math.min(seconds, this.clock);
    this.clock -= s;
    this.stats[this.pos].timeOfPossession += s;
  }

  // ------------------------------------------------------------ the game

  play(): GameResult {
    this.openingReceiver = this.rng() < 0.5 ? 0 : 1;
    this.kickoff((1 - this.openingReceiver) as 0 | 1);
    let guard = 0;
    while (!this.over && guard++ < 2000) {
      if (this.clock <= 0) { this.endPeriod(); continue; }
      this.snap();
    }
    const [h, a] = this.lineups;
    return {
      home: h.abbr, away: a.abbr, homeScore: this.score[0], awayScore: this.score[1],
      overtime: this.qtr >= 5, stats: this.stats, players: this.players,
    };
  }

  endPeriod() {
    this.running = false;
    if (this.qtr === 1 || this.qtr === 3) { this.qtr++; this.clock = 900; return; }
    if (this.qtr === 2) {
      this.qtr = 3; this.clock = 900; this.timeouts = [3, 3];
      this.kickoff(this.openingReceiver);
      return;
    }
    if (this.score[0] !== this.score[1]) { this.over = true; return; }
    if (this.qtr >= 5 && !this.input.playoff) { this.over = true; return; }
    // Overtime.
    const s = this.input.season;
    const both = this.input.playoff ? s >= 2022 : this.era.overtime.regularBothPossess;
    this.qtr++;
    this.clock = this.input.playoff ? 900 : this.era.overtime.regularMinutes * 60;
    this.timeouts = [2, 2];
    if (!this.ot.active) {
      this.ot = { active: true, possessions: 0, mode: both ? "both" : "modified" };
      const receiver = this.rng() < 0.5 ? 0 : 1;
      this.kickoff((1 - receiver) as 0 | 1);
    }
  }

  /** Whether an overtime game is decided after a score or a change of possession. */
  otDecided(defensiveScore = false, offensiveTd = false): boolean {
    if (!this.ot.active || this.score[0] === this.score[1]) return false;
    if (defensiveScore) return true;
    if (this.ot.possessions >= 2) return true;
    return this.ot.mode === "modified" && offensiveTd;
  }

  newPossession(team: 0 | 1, yardline: number) {
    if (this.ot.active && this.ot.possessions >= 2 && this.score[0] !== this.score[1]) { this.over = true; return; }
    this.pos = team;
    this.y = clamp(Math.round(yardline), 1, 99);
    this.down = 1;
    this.togo = Math.min(10, this.y);
    this.running = false;
    if (this.ot.active) {
      this.ot.possessions++;
      if (this.ot.possessions >= 3 && this.score[0] !== this.score[1]) this.over = true;
    }
  }

  // ---------------------------------------------------------- kicking game

  kickoff(kicker: 0 | 1) {
    if (this.over) return;
    const recv = (1 - kicker) as 0 | 1;
    const kDiff = this.score[kicker] - this.score[recv];
    this.pos = kicker;
    const late = (this.qtr === 4 && this.clock < 180) || (this.qtr >= 5 && kDiff < 0);
    if (late && kDiff < 0 && kDiff >= -16) {
      // Onside kick.
      if (this.rng() < this.k.onsideRecovery) { this.newPossession(kicker, 55); this.log("onside", 0, "onside kick recovered"); }
      else this.newPossession(recv, 45);
      this.tick(4);
      return;
    }
    const flagged = this.rng() < this.b.kickPenaltyRate;
    if (flagged) this.penalty(recv, 10);
    if (!flagged && this.rng() < this.b.kickReturnTd) {
      this.tick(12);
      this.pos = recv;
      this.log("kickoff", 100, "kickoff returned for a touchdown");
      this.touchdown(recv, false);
      return;
    }
    const start = Math.round(drawShifted(this.b.kickoffQ, this.rng));
    const touchback = start === 100 - this.era.kickoffTouchbackLine;
    this.tick(touchback ? 0 : 6);
    // A flag on the return team (usually holding) backs it up ten yards.
    this.newPossession(recv, clamp(flagged ? start + 10 : start, 1, 99));
  }

  /** A penalty charged to a team, counted in its stats. */
  penalty(team: number, yards: number) {
    this.stats[team].penalties++;
    this.stats[team].penaltyYds += yards;
  }

  touchdown(team: 0 | 1, defensive: boolean) {
    this.score[team] += 6;
    this.stats[team].points += 6;
    if (this.otDecided(defensive, !defensive)) { this.over = true; return; }
    this.tryAfter(team);
    if (this.otDecided(defensive, false)) { this.over = true; return; }
    if (this.clock <= 0 && (this.qtr === 2 || this.qtr === 4)) { this.pos = team; return; }
    this.kickoff(team);
  }

  tryAfter(team: 0 | 1) {
    const diff = this.score[team] - this.score[1 - team];
    const late = this.qtr >= 4 && (this.qtr >= 5 || this.clock < 600);
    const chart = [1, 5, 12, -2, -5, -10];
    const coach = this.coaches[team];
    const goTwo = late
      ? chart.includes(diff)
      : this.rng() < this.b.twoPtShare * 0.6 * Math.exp(coach.aggression);
    const kicker = this.line(this.lineups[team].kicker, team);
    if (goTwo) {
      this.stats[team].twoAtt++;
      if (this.rng() < this.b.twoPtSuccess) { this.score[team] += 2; this.stats[team].points += 2; this.stats[team].twoMade++; }
      return;
    }
    this.stats[team].xpAtt++;
    if (kicker) kicker.xpAtt++;
    const u = this.lineups[team].units;
    const p = sigmoid(logit(this.b.xpMake) + this.k.kickAccuracy * 0.5 * ((u.kAccuracy - this.input.norms.kAccuracy) / 10) + this.kickWeather);
    if (this.rng() < p) {
      this.score[team] += 1; this.stats[team].points += 1; this.stats[team].xpMade++;
      if (kicker) kicker.xpMade++;
    }
  }

  safety(conceding: 0 | 1) {
    const scorer = (1 - conceding) as 0 | 1;
    this.score[scorer] += 2;
    this.stats[scorer].points += 2;
    this.log("safety", 0, "safety");
    if (this.otDecided(true)) { this.over = true; return; }
    if (this.clock <= 0 && (this.qtr === 2 || this.qtr === 4)) return;
    this.tick(6);
    this.newPossession(scorer, 60 + 8 * (this.rng() - 0.5) * 2);
  }

  fieldGoal() {
    const team = this.pos;
    const dist = this.y + 17;
    const band = dist < 30 ? 0 : dist < 40 ? 1 : dist < 50 ? 2 : 3;
    const st = this.stats[team];
    st.fgAtt[band]++;
    const kicker = this.line(this.lineups[team].kicker, team);
    if (kicker) kicker.fgAtt++;
    const legEdge = dist >= 50 ? this.k.kickLeg * this.d(this.off, "kLeg") : 0;
    let bin = 0;
    while (bin + 1 < this.b.fgBins.length && dist >= this.b.fgBins[bin + 1]) bin++;
    const p = sigmoid(logit(clamp(this.b.fgRates[bin], 0.02, 0.995)) + this.k.fgBias + this.k.kickAccuracy * this.d(this.off, "kAccuracy") + legEdge + this.kickWeather);
    if (this.rng() < this.b.kickPenaltyRate * 0.3) this.penalty(1 - team, 5);
    this.tick(5);
    if (this.rng() < p) {
      st.fgMade[band]++;
      if (kicker) kicker.fgMade++;
      this.score[team] += 3; st.points += 3;
      this.log("fg", 0, `${dist}-yard field goal is good`);
      if (this.otDecided()) { this.over = true; return; }
      if (this.clock <= 0 && (this.qtr === 2 || this.qtr === 4)) return;
      this.kickoff(team);
    } else {
      this.log("fg", 0, `${dist}-yard field goal is no good`);
      const spot = this.y + 7;
      this.newPossession((1 - team) as 0 | 1, spot < 20 ? 80 : 100 - spot);
    }
  }

  punt() {
    const team = this.pos;
    const recv = (1 - team) as 0 | 1;
    this.stats[team].punts++;
    const punter = this.line(this.lineups[team].punter, team);
    if (punter) punter.punts++;
    let i = 0;
    while (i + 1 < this.b.puntBins.length && this.y >= this.b.puntBins[i + 1]) i++;
    this.tick(8);
    if (this.rng() < this.b.puntReturnTd) {
      this.log("punt", 0, "punt returned for a touchdown");
      this.pos = recv;
      this.touchdown(recv, false);
      return;
    }
    let start = Math.round(drawShifted(this.b.puntQ[i], this.rng, this.k.punt * this.d(this.off, "punting")));
    if (this.rng() < this.b.kickPenaltyRate) { this.penalty(recv, 10); start = Math.min(99, start + 10); }
    this.log("punt", 0, "punt");
    this.newPossession(recv, start);
  }

  // --------------------------------------------------------------- snaps

  tempo(): number {
    const d = this.diff;
    const q = this.qtr;
    const hurry = (q === 2 && this.clock <= 120) || (q === 4 && d <= 0 && this.clock <= 300) ||
      (q === 4 && d < -8 && this.clock <= 720) || (q >= 5 && d <= 0 && this.clock <= 180);
    if (hurry) return this.k.tempoHurry;
    if ((q === 4 && d > 0) || (q >= 3 && d >= 17)) return this.k.tempoMilk;
    return this.k.tempoNormal;
  }

  /** Inside the last two minutes of the first half or five of the second, out of bounds stops the clock. */
  get oobStops(): boolean {
    return (this.qtr === 2 && this.clock <= 120) || (this.qtr >= 4 && this.clock <= 300);
  }

  /** Run the clock between plays; returns false if the period ended. */
  betweenPlays(): boolean {
    if (!this.running) return true;
    const offTrailing = this.diff < 0 || (this.diff === 0 && this.qtr >= 4);
    const twoMin = (this.qtr === 2 || this.qtr >= 4) && this.clock <= 120;
    if (twoMin && this.timeouts[this.pos] > 0 && (this.qtr === 2 ? this.y < 75 : offTrailing)) {
      this.timeouts[this.pos]--; this.running = false; return true;
    }
    const defTrailing = this.diff > 0;
    if (this.qtr >= 4 && defTrailing && this.clock <= 180 && this.timeouts[1 - this.pos] > 0 && !this.shouldKneel()) {
      this.timeouts[1 - this.pos]--; this.running = false; return true;
    }
    let runoff = this.tempo();
    if (this.oobRestart) runoff = Math.max(4, runoff - 12);
    this.oobRestart = false;
    if ((this.qtr === 2 || this.qtr === 4 || this.qtr === 5) && this.clock > 120 && this.clock - runoff < 120) {
      this.tick(this.clock - 120);
      this.running = false;
      return true;
    }
    this.tick(runoff);
    return this.clock > 0;
  }

  shouldKneel(): boolean {
    if (this.diff <= 0) return false;
    if (this.qtr === 2) return this.clock <= 30 && this.y >= 70 && this.down < 4;
    if (this.qtr < 4) return false;
    if (this.down === 4) return this.clock <= 5;
    const kneels = 4 - this.down;
    const canDrain = kneels * 42 - this.timeouts[1 - this.pos] * 40;
    return this.clock <= canDrain + 2;
  }

  snap() {
    if (!this.betweenPlays()) return;
    if (this.clock <= 0) return;
    const team = this.pos;
    const st = this.stats[team];

    // Last play of a half or a game.
    const lastPlay = this.clock <= this.k.playSeconds + 1;
    if (lastPlay && this.y <= 45 && (this.qtr === 2 || (this.qtr >= 4 && this.diff >= -3 && this.diff <= 0))) {
      this.fieldGoal();
      return;
    }
    if (this.shouldKneel()) {
      st.plays++; st.rushes++; st.rushYds -= 1;
      const qb = this.line(this.lineups[team].qb, team);
      if (qb) { qb.rushAtt++; qb.rushYds -= 1; }
      this.tick(2);
      this.y = Math.min(99, this.y + 1);
      this.advanceDown(-1);
      this.running = true;
      this.log("kneel", -1, "kneel");
      return;
    }

    if (this.down === 4) {
      st.fourthDowns++;
      const s = this.situation();
      const coach = this.coaches[team];
      let go = sigmoid(linear(this.b.go, goFeatures(s)) + this.k.goBias + coach.aggression) > this.rng();
      const inRange = this.y + 17 <= 64;
      // Plain late-game sense the fitted model can blur.
      if (this.qtr >= 4 && this.clock <= 120 && this.diff < -3) go = true;
      if (this.qtr >= 4 && this.clock <= 120 && this.diff >= -3 && this.diff <= 0 && inRange) go = false;
      if (!go) {
        const fg = inRange && (this.y <= 3 || sigmoid(linear(this.b.fgOrPunt, fgFeatures(s))) > this.rng());
        if (fg) this.fieldGoal(); else if (this.y < 35 && inRange) this.fieldGoal(); else this.punt();
        return;
      }
      st.fourthGo++;
    }

    const coach = this.coaches[team];
    const pPass = sigmoid(linear(this.b.call, callFeatures(this.situation())) + this.k.passCallBias + coach.passLean);
    const pass = this.rng() < pPass;
    if (this.maybePenalty(pass)) return;

    const down = this.down;
    if (down === 3) st.thirdAtt++;
    const outcome = pass ? this.passPlay() : this.runPlay();
    if (outcome === "converted" || outcome === "td") {
      if (down === 3) st.thirdConv++;
      if (down === 4) st.fourthConv++;
    }
  }

  /** Draw a penalty for this snap; true if one wiped the play. */
  maybePenalty(pass: boolean): boolean {
    const team = this.pos;
    const defTeam = 1 - team;
    const pen = this.b.penalties;
    const offDisc = Math.exp(-0.08 * this.d(this.off, "discipline") - this.coaches[team].discipline);
    const defDisc = Math.exp(-0.08 * this.d(this.def, "discipline") - this.coaches[defTeam].discipline);
    const road = this.input.neutral ? 1 : this.pos === 1 ? this.k.roadFalseStart : 1 / this.k.roadFalseStart;
    let u = this.rng();
    for (const kind of PEN_KINDS) {
      const onOff = kind.startsWith("off");
      let rate = pen[kind].rate * this.k.penaltyScale * (onOff ? offDisc : defDisc);
      if (kind === "offPre") rate *= road;
      u -= rate;
      if (u > 0) continue;
      const k = kind === "dpi" && !pass ? "defHold" : kind;
      this.applyPenalty(k, onOff ? team : defTeam);
      return true;
    }
    return false;
  }

  applyPenalty(kind: PenaltyKind, onTeam: number) {
    const yards = Math.round(this.b.penalties[kind].yards);
    const pre = kind === "offPre" || kind === "defPre";
    if (!pre) this.tick(this.k.playSeconds);
    if (kind.startsWith("off")) {
      const back = this.y + yards > 99 ? Math.floor((100 - this.y) / 2) : yards;
      this.y += back;
      this.togo += back;
      this.penalty(onTeam, back);
      this.log("penalty", -back, `penalty on the offense, ${back} yards`);
    } else {
      let fwd = yards;
      if (kind === "dpi") fwd = Math.max(5, Math.round(drawShifted(this.b.airQ, this.rng, 1.2)));
      if (fwd >= this.y) fwd = kind === "dpi" ? this.y - 1 : Math.floor(this.y / 2);
      fwd = Math.max(1, fwd);
      this.y -= fwd;
      this.penalty(onTeam, fwd);
      if (kind === "defPre") {
        this.togo -= fwd;
        if (this.togo <= 0) this.firstDown();
      } else this.firstDown();
      this.log("penalty", fwd, `penalty on the defense, ${fwd} yards`);
    }
    if (pre) return;
    this.running = !this.oobStops;
  }

  firstDown() {
    this.down = 1;
    this.togo = Math.min(10, this.y);
    this.stats[this.pos].firstDowns++;
  }

  /** Move the chains after a gain; handles turnover on downs. Returns whether it moved them. */
  advanceDown(gain: number): boolean {
    if (gain >= this.togo) { this.firstDown(); return true; }
    if (this.down === 4) {
      this.log("downs", 0, "turnover on downs");
      this.newPossession((1 - this.pos) as 0 | 1, 100 - this.y);
      return false;
    }
    this.togo -= gain;
    this.down++;
    return false;
  }

  /** Finish a play that gained yards from scrimmage. */
  finish(gain: number, inBounds: boolean): "td" | "safety" | "converted" | "short" {
    const team = this.pos;
    this.tick(this.k.playSeconds);
    const newY = this.y - gain;
    if (newY <= 0) {
      this.stats[team].firstDowns++;
      this.y = 0;
      this.touchdown(team, false);
      return "td";
    }
    if (newY >= 100) { this.safety(team); return "safety"; }
    this.y = newY;
    this.running = inBounds || !this.oobStops;
    this.oobRestart = !inBounds && !this.oobStops;
    return this.advanceDown(gain) ? "converted" : "short";
  }

  turnover(spotFromOffense: number, returnYards: number, td: boolean) {
    const team = this.pos;
    const other = (1 - team) as 0 | 1;
    if (td) { this.pos = other; this.touchdown(other, true); return; }
    // Defense's yards to the goal it attacks.
    let y = 100 - spotFromOffense - returnYards;
    if (spotFromOffense <= 0) y = 80;
    if (y <= 0) { this.pos = other; this.touchdown(other, true); return; }
    this.newPossession(other, Math.min(99, y));
  }

  passPlay(): ReturnType<Game["finish"]> | "turnover" | "incomplete" {
    const team = this.pos;
    const L = this.lineups[team];
    const D = this.lineups[1 - team];
    const st = this.stats[team];
    const k = this.k;
    const edge = this.edge;
    const qb = this.line(L.qb, team);
    st.plays++;

    // Pressure and sacks.
    const rushGap = this.d(this.def, "passRush") - this.d(this.off, "passPro") - 0.5 * this.d(this.off, "qbPocket") - edge;
    if (this.rng() < sigmoid(logit(this.b.sackPerDropback) + k.sackBias + k.sack * rushGap)) {
      const yds = Math.round(drawShifted(this.b.sackYardsQ, this.rng));
      st.sacked++; st.sackYds -= yds;
      if (qb) qb.sacked++;
      const rusher = pick(D.passRushers, (r) => r.w, this.rng);
      const rl = this.line(rusher?.id ?? null, 1 - team);
      if (rl) rl.sacks++;
      if (this.rng() < this.b.fumbleLost.sack) {
        this.tick(k.playSeconds);
        st.fumblesLost++;
        if (qb) qb.fumLost++;
        this.log("sack", yds, "strip sack");
        this.turnover(this.y - yds, 0, false);
        return "turnover";
      }
      this.log("sack", yds, "sacked");
      return this.finish(yds, true);
    }

    // Scrambles count as runs.
    if (this.rng() < sigmoid(logit(this.b.scramblePerDropback) + k.scramble * this.d(this.off, "qbMobility"))) {
      const yds = Math.round(drawShifted(this.b.scrambleQ, this.rng, k.run * (this.d(this.off, "qbMobility") - this.d(this.def, "runDefense") * 0.5 + edge)));
      const gain = Math.min(yds, this.y);
      st.rushes++; st.rushYds += gain;
      if (qb) { qb.rushAtt++; qb.rushYds += gain; }
      if (gain >= this.y) { st.rushTd++; if (qb) qb.rushTd++; }
      this.log("scramble", gain, "scramble");
      return this.finish(gain, this.rng() > 0.3);
    }

    // The throw.
    st.passAtt++;
    if (qb) qb.passAtt++;
    let air = Math.round(drawShifted(this.b.airQ, this.rng, k.arm * this.d(this.off, "qbArm")));
    if (this.down >= 3 && this.togo >= 5 && this.rng() < 0.35) {
      air = Math.max(air, Math.round(drawShifted(this.b.airQ, this.rng, k.arm * this.d(this.off, "qbArm"))));
    }
    air = Math.min(air, this.y + 5);
    const into = air >= this.y;
    const deep = air >= 15;
    const target = pick(L.receivers, (r: Receiver) => r.share * Math.exp((r.quality - 65) / 25) * (deep ? Math.exp((r.deep - 60) / 25) : 1), this.rng);
    const rec = this.line(target?.id ?? null, team);
    if (rec) rec.targets++;
    let bin = 0;
    while (bin + 1 < this.b.airBins.length && air >= this.b.airBins[bin + 1]) bin++;
    const recEdge = target ? (target.quality - this.input.norms.receiving) / 10 : -1;
    const pCmpBase = this.b.cmpByAir[bin];
    const pIntBase = this.b.intByAir[bin];
    const cmpZ = logit(pCmpBase) + k.cmpBias + k.cmpQb * this.d(this.off, "qbAccuracy") + k.cmpReceiver * recEdge -
      k.cmpCoverage * this.d(this.def, "coverage") - k.cmpRush * (this.d(this.def, "passRush") - this.d(this.off, "passPro")) +
      0.5 * edge + (deep ? this.deepWeather : 0) + (this.y <= 10 ? k.redZoneCmp : 0);
    const intZ = logit(Math.max(0.002, pIntBase)) + k.intBias - k.intQb * this.d(this.off, "qbDecision") +
      k.intDefense * this.d(this.def, "ballSkills") - 0.5 * edge;
    const pInt = sigmoid(intZ);
    const pCmp = Math.min(0.98, sigmoid(cmpZ) / (1 - pInt));
    const u = this.rng();
    if (u < pInt) {
      st.ints++;
      if (qb) qb.passInt++;
      const dfd = pick(D.defenders, (x) => x.w, this.rng);
      const dl = this.line(dfd?.id ?? null, 1 - team);
      if (dl) dl.ints++;
      this.tick(k.playSeconds);
      const pick6 = this.rng() < this.b.pickSix;
      const ret = Math.round(drawShifted(this.b.intReturnQ, this.rng));
      this.log("int", 0, "intercepted");
      this.turnover(into ? 0 : this.y - air, ret, pick6);
      return "turnover";
    }
    if (this.rng() >= pCmp) {
      this.tick(k.playSeconds);
      this.running = false;
      this.log("incomplete", 0, "incomplete");
      this.advanceDown(0);
      return "incomplete";
    }
    const group = air < 0 ? "behind" : air < 10 ? "short" : "deep";
    const yacShift = k.yac * ((target ? (target.yac - 62) / 10 : -1) - this.d(this.def, "tackling"));
    const yac = into ? 0 : Math.round(drawShifted(this.b.yacQ[group], this.rng, yacShift));
    const gain = Math.min(this.y, air + Math.max(yac, -Math.max(0, air) - 3));
    st.completions++; st.passYds += gain;
    if (qb) { qb.passCmp++; qb.passYds += gain; }
    if (rec) { rec.rec++; rec.recYds += gain; }
    if (gain >= this.y) { st.passTd++; if (qb) qb.passTd++; if (rec) rec.recTd++; }
    if (gain < this.y && this.rng() < this.b.fumbleLost.catch) {
      this.tick(k.playSeconds);
      st.fumblesLost++;
      if (rec) rec.fumLost++;
      this.log("fumble", gain, "catch and fumble");
      this.turnover(this.y - gain, 0, false);
      return "turnover";
    }
    this.log("pass", gain, `pass complete for ${gain}`);
    return this.finish(gain, this.rng() >= this.b.outOfBounds.catch);
  }

  runPlay(): ReturnType<Game["finish"]> | "turnover" {
    const team = this.pos;
    const L = this.lineups[team];
    const st = this.stats[team];
    const k = this.k;
    st.plays++;
    const runner: Runner | undefined = L.runners.length ? pick(L.runners, (r) => r.share, this.rng) : undefined;
    const rl = this.line(runner?.id ?? null, team);
    const backEdge = runner ? (runner.quality - this.input.norms.rushing) / 10 : -1;
    const shift = k.runBias + (this.y <= 10 ? k.redZoneRun : 0) + k.run * (this.d(this.off, "runBlock") + 0.6 * backEdge - this.d(this.def, "runDefense") + this.edge);
    const gain = Math.min(this.y, Math.round(drawShifted(this.b.rushQ, this.rng, shift)));
    st.rushes++; st.rushYds += gain;
    if (rl) { rl.rushAtt++; rl.rushYds += gain; }
    const fum = this.b.fumbleLost.rush * Math.exp(-((runner?.security ?? 60) - 60) / 20);
    if (gain < this.y && this.rng() < fum) {
      this.tick(k.playSeconds);
      st.fumblesLost++;
      if (rl) rl.fumLost++;
      this.log("fumble", gain, "fumble");
      this.turnover(this.y - gain, 0, false);
      return "turnover";
    }
    if (gain >= this.y) { st.rushTd++; if (rl) rl.rushTd++; }
    this.log("run", gain, `run for ${gain}`);
    return this.finish(gain, this.rng() >= this.b.outOfBounds.run);
  }
}

export function simGame(input: GameInput, rng: Rng): GameResult {
  return new Game(input, rng).play();
}
