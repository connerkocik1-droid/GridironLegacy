/**
 * League metrics from simulated games, defined the same way
 * scripts/front-office/league-metrics.mts measures the real league, so the
 * two can be compared line for line.
 */
import type { GameResult } from "./game";

export interface SimMetrics {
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
  overtimePct: number;
  tiePct: number;
}

export function leagueMetrics(games: GameResult[]): SimMetrics {
  let pts = 0, plays = 0, att = 0, cmp = 0, yds = 0, sk = 0, ints = 0, car = 0, ryds = 0;
  let fourth = 0, go = 0, pens = 0, homeW = 0, ot = 0, ties = 0;
  const fa = [0, 0, 0, 0], fm = [0, 0, 0, 0];
  for (const g of games) {
    for (const s of g.stats) {
      pts += s.points; plays += s.plays; att += s.passAtt; cmp += s.completions; yds += s.passYds;
      sk += s.sacked; ints += s.ints; car += s.rushes; ryds += s.rushYds;
      fourth += s.fourthDowns; go += s.fourthGo; pens += s.penalties;
      s.fgAtt.forEach((v, i) => { fa[i] += v; fm[i] += s.fgMade[i]; });
    }
    if (g.homeScore > g.awayScore) homeW++;
    else if (g.homeScore === g.awayScore) { homeW += 0.5; ties++; }
    if (g.overtime) ot++;
  }
  const tg = games.length * 2 || 1;
  const pct = (a: number, b: number) => +(100 * (b ? a / b : 0)).toFixed(2);
  return {
    games: games.length,
    pointsPerTeamGame: +(pts / tg).toFixed(2),
    playsPerTeamGame: +(plays / tg).toFixed(2),
    completionPct: pct(cmp, att),
    yardsPerAttempt: +(att ? yds / att : 0).toFixed(2),
    sackRate: pct(sk, att + sk),
    intRate: pct(ints, att),
    yardsPerCarry: +(car ? ryds / car : 0).toFixed(2),
    fourthDownGoRate: pct(go, fourth),
    fgPct: { under30: pct(fm[0], fa[0]), thirties: pct(fm[1], fa[1]), forties: pct(fm[2], fa[2]), fiftyPlus: pct(fm[3], fa[3]) },
    penaltiesPerTeamGame: +(pens / tg).toFixed(2),
    homeWinPct: pct(homeW, games.length),
    overtimePct: pct(ot, games.length),
    tiePct: pct(ties, games.length),
  };
}
