/**
 * Front Office's game sim: the fitted models, the league baselines, lineups,
 * single games and a full season. The real calibration runs offline on real
 * rosters (scripts/front-office/calibrate.mts); these checks use a synthetic
 * league so they run anywhere, and hold the sim to the same shape: league
 * averages near the real baseline, better teams winning, the rules of the
 * game kept, and a season fast enough for a phone.
 */
import type { BundleGame, BundlePlayer, SeasonBundle } from "../front-office/bundle";
import { seeded } from "../front-office/rng";
import { BASELINE_SEASONS, baselineFor, passingLeaders, targetsFor } from "../front-office/sim/baseline";
import { knobsFor } from "../front-office/sim/calibration";
import { simGame, type GameResult, type PlayLog } from "../front-office/sim/game";
import { leagueMetrics } from "../front-office/sim/metrics";
import {
  callFeatures, drawShifted, fgFeatures, fitLogistic, goFeatures, quantileAt, quantiles, QUANTILE_LEVELS, sigmoid,
  type Situation,
} from "../front-office/sim/models";
import { simSeason } from "../front-office/sim/season";
import { attrFromOvr, buildLineup, leagueNorms } from "../front-office/sim/team";
import { POSITION_SPECS } from "../front-office/attributes";
import type { Pos } from "../front-office/types";

let failed = 0;
const ok = (label: string, got: boolean) => {
  console.log(`${got ? "PASS" : "FAIL"}  ${label}`);
  if (!got) failed++;
};
const eq = (label: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : ` — got ${JSON.stringify(got)}`}`);
  if (!pass) failed++;
};

// ------------------------------------------------------------ a synthetic league

const DEPTH: Array<[Pos, number]> = [
  ["QB", 2], ["RB", 3], ["WR", 5], ["TE", 3], ["OT", 4], ["IOL", 5], ["EDGE", 4], ["DT", 4],
  ["LB", 4], ["CB", 5], ["S", 4], ["K", 1], ["P", 1],
];

function player(team: string, pos: Pos, i: number, ovr: number): BundlePlayer {
  const attrs: Record<string, number> = {};
  for (const a of POSITION_SPECS[pos].attrs) attrs[a.key] = Math.round(attrFromOvr(ovr));
  return {
    id: `${team}-${pos}-${i}`, name: `${team} ${pos}${i}`, pos, born: "1995-01-01", team, status: "ACT",
    ovr, pot: ovr, confidence: 1, attrs, archetype: "", exp: 4, pick: null, draftYear: null, college: null,
    contract: null, capHitActual: null,
  };
}

function roster(team: string, level: number, rng = seeded(team.length * 97 + level)): BundlePlayer[] {
  const out: BundlePlayer[] = [];
  for (const [pos, n] of DEPTH) {
    for (let i = 0; i < n; i++) out.push(player(team, pos, i, Math.round(Math.max(45, Math.min(97, level - 6 * i + (rng() - 0.5) * 8)))));
  }
  return out;
}

const TEAMS = Array.from({ length: 32 }, (_, i) => `T${String(i).padStart(2, "0")}`);

/** 17 games a team: the eight teams on each side around a circle, plus the team straight across. */
function schedule(season: number): BundleGame[] {
  const games: BundleGame[] = [];
  const pairs = new Set<string>();
  for (let i = 0; i < 32; i++) {
    for (const d of [1, 2, 3, 4, 5, 6, 7, 8, 16]) {
      const j = (i + d) % 32;
      const key = [i, j].sort().join("-");
      if (pairs.has(key)) continue;
      pairs.add(key);
      const home = d % 2 ? i : j;
      const away = home === i ? j : i;
      games.push({
        id: `${season}_${games.length}`, week: 1 + (games.length % 17), type: "REG", date: `${season}-09-10`,
        away: TEAMS[away], home: TEAMS[home], awayScore: null, homeScore: null,
        roof: games.length % 4 ? "outdoors" : "dome", surface: "grass", temp: 60, wind: 6,
      });
    }
  }
  return games;
}

function league(season: number): SeasonBundle {
  const players = TEAMS.flatMap((t, i) => roster(t, 66 + ((i * 7) % 16)));
  return {
    version: 1, season, week: 1, builtAt: "", sources: [], notes: [],
    teams: TEAMS.map((abbr) => ({ abbr, headCoach: null })), players, schedule: schedule(season),
  };
}

// ------------------------------------------------------------------ models

{
  const t = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26];
  eq("a quantile table reads its own levels back", [quantileAt(t, 0), quantileAt(t, 0.5), quantileAt(t, 1)], [0, 12, 26]);
  ok("between levels it interpolates", Math.abs(quantileAt(t, 0.525) - 12.5) < 1e-9);
  eq("quantiles of 0 to 100 sit at the levels", quantiles(Array.from({ length: 101 }, (_, i) => i)).slice(0, 4), [0, 1, 2.5, 5]);
  eq("every table is stored at the same levels", quantiles([1, 2, 3]).length, QUANTILE_LEVELS.length);

  const rng = seeded(4);
  const mean = (shift: number) => { let s = 0; for (let i = 0; i < 4000; i++) s += drawShifted(baselineFor(2019).rushQ, rng, shift); return s / 4000; };
  const lo = mean(-0.4), mid = mean(0), hi = mean(0.4);
  ok(`a positive matchup shift lengthens runs (${lo.toFixed(2)} < ${mid.toFixed(2)} < ${hi.toFixed(2)})`, lo < mid && mid < hi);
  ok("the unshifted draw keeps the league's yards per carry within half a yard", Math.abs(mid - 4.3) < 0.5);

  const r2 = seeded(9);
  const X: number[][] = [], y: number[] = [];
  for (let i = 0; i < 3000; i++) {
    const x = (r2() - 0.5) * 4;
    X.push([1, x]);
    y.push(r2() < sigmoid(-0.5 + 1.5 * x) ? 1 : 0);
  }
  const w = fitLogistic(X, y);
  ok(`logistic fit recovers its weights (${w.join(", ")})`, Math.abs(w[0] + 0.5) < 0.2 && Math.abs(w[1] - 1.5) < 0.25);
}

// --------------------------------------------------------------- baselines

{
  ok("baselines cover 2013 to 2025", BASELINE_SEASONS[0] === 2013 && BASELINE_SEASONS.includes(2025));
  eq("a season past the data uses the newest baseline", baselineFor(2031).season, BASELINE_SEASONS[BASELINE_SEASONS.length - 1]);
  eq("a season before the data uses the first", baselineFor(2009).season, 2013);
  const s: Situation = { down: 1, togo: 10, yardline: 75, diff: 0, gameSecs: 3600, halfSecs: 1800 };
  for (const season of BASELINE_SEASONS) {
    const b = baselineFor(season);
    if (b.call.length !== callFeatures(s).length || b.go.length !== goFeatures(s).length || b.fgOrPunt.length !== fgFeatures(s).length) {
      ok(`${season}: model weights match the features`, false);
    }
  }
  ok("every season's models match their features", true);

  const b = baselineFor(2019);
  const pass = (x: Partial<Situation>) => sigmoid(b.call.reduce((z, c, i) => z + c * callFeatures({ ...s, ...x })[i], 0));
  ok("teams pass more on third and long than first and ten", pass({ down: 3, togo: 9 }) > pass({}) + 0.25);
  ok("a team ahead late runs more than one behind", pass({ diff: 14, gameSecs: 400, halfSecs: 400 }) < pass({ diff: -14, gameSecs: 400, halfSecs: 400 }) - 0.3);
  const go = (x: Partial<Situation>) => sigmoid(b.go.reduce((z, c, i) => z + c * goFeatures({ ...s, down: 4, ...x })[i], 0));
  ok("fourth and 1 at midfield goes more often than fourth and 8 on your own 20",
    go({ togo: 1, yardline: 50 }) > go({ togo: 8, yardline: 80 }) + 0.2);
  ok("field goals get harder with distance", b.fgRates[1] > b.fgRates[4] && b.fgRates[4] > b.fgRates[7]);
  ok("completions get harder with depth", b.cmpByAir[1] > b.cmpByAir[3] && b.cmpByAir[3] > b.cmpByAir[6]);
  ok("interceptions get likelier with depth", b.intByAir[1] < b.intByAir[6]);

  const t = targetsFor(2019)!;
  ok("2019's real league is on file", t.games === 256 && Math.abs(t.pointsPerTeamGame - 22.8) < 0.5 && Object.keys(t.wins).length === 32);
  ok("passing leaders are on file for every season", passingLeaders().length === BASELINE_SEASONS.length && passingLeaders().every((y) => y > 4000));
  ok("knobs carry per era", knobsFor(2015).onsideRecovery > knobsFor(2019).onsideRecovery);
}

// ----------------------------------------------------------------- lineups

{
  ok("attribute scale from overall rises with overall", attrFromOvr(60) < attrFromOvr(75) && attrFromOvr(75) < attrFromOvr(95));
  const good = buildLineup("A", roster("A", 85));
  const bad = buildLineup("B", roster("B", 58));
  ok("starters are the best at each position", good.qb === "A-QB-0" && good.kicker === "A-K-0");
  ok("a better roster has better units everywhere", (Object.keys(good.units) as Array<keyof typeof good.units>).every((k) => good.units[k] > bad.units[k]));
  ok("target shares sum to about one", Math.abs(good.receivers.reduce((s, r) => s + r.share, 0) - 1) < 0.02);
  ok("carry shares sum to about one", Math.abs(good.runners.reduce((s, r) => s + r.share, 0) - 1) < 0.02);
  const thin = buildLineup("C", roster("C", 70).filter((p) => p.pos !== "K" && p.pos !== "P"));
  ok("a team without a kicker still has a kicking unit at replacement level", thin.kicker === null && thin.units.kAccuracy === 50);
  const norms = leagueNorms([good, bad]);
  ok("league norms sit between the teams", norms.qbAccuracy < good.units.qbAccuracy && norms.qbAccuracy > bad.units.qbAccuracy);
}

// ------------------------------------------------------------------- games

{
  const A = buildLineup("A", roster("A", 74));
  const B = buildLineup("B", roster("B", 74));
  const norms = leagueNorms([A, B]);
  const input = { season: 2023, home: A, away: B, norms };
  const g1 = simGame(input, seeded(42));
  const g2 = simGame(input, seeded(42));
  eq("the same seed plays the same game", [g1.homeScore, g1.awayScore, g1.stats[0].plays], [g2.homeScore, g2.awayScore, g2.stats[0].plays]);

  const games: GameResult[] = [];
  for (let i = 0; i < 300; i++) games.push(simGame(input, seeded(1000 + i)));
  ok("team points add up to the final score", games.every((g) => g.stats[0].points === g.homeScore && g.stats[1].points === g.awayScore));
  ok("completions never exceed attempts", games.every((g) => g.stats.every((s) => s.completions <= s.passAtt)));
  ok("scores are never negative or impossible", games.every((g) => g.homeScore >= 0 && g.awayScore >= 0 && g.homeScore !== 1 && g.awayScore !== 1));
  const qbYds = games.reduce((s, g) => s + (g.players["A-QB-0"]?.passYds ?? 0), 0);
  ok("the starting quarterback's yards are the team's passing yards", qbYds === games.reduce((s, g) => s + g.stats[0].passYds, 0));
  const recYds = games.reduce((s, g) => s + Object.entries(g.players).filter(([id, l]) => id.startsWith("A-") && l.team === "A").reduce((t, [, l]) => t + l.recYds, 0), 0);
  ok("receiving yards add up to passing yards", recYds === qbYds);
  const m = leagueMetrics(games);
  ok(`even teams score like the league (${m.pointsPerTeamGame} points)`, m.pointsPerTeamGame > 18 && m.pointsPerTeamGame < 27);
  ok(`even teams complete passes like the league (${m.completionPct}%)`, Math.abs(m.completionPct - 64.5) < 3);
  ok(`about 63 plays a side (${m.playsPerTeamGame})`, Math.abs(m.playsPerTeamGame - 63) < 4);
  ok(`overtime happens sometimes (${m.overtimePct}%)`, m.overtimePct > 1 && m.overtimePct < 12);
  ok("penalties are called", m.penaltiesPerTeamGame > 4 && m.penaltiesPerTeamGame < 9);

  const playoff = Array.from({ length: 200 }, (_, i) => simGame({ ...input, playoff: true }, seeded(5000 + i)));
  ok("playoff games never end tied", playoff.every((g) => g.homeScore !== g.awayScore));

  const strong = buildLineup("S", roster("S", 79));
  const weak = buildLineup("W", roster("W", 67));
  const n2 = leagueNorms([strong, weak, A, B]);
  let sw = 0;
  for (let i = 0; i < 200; i++) {
    const g = simGame({ season: 2019, home: i % 2 ? strong : weak, away: i % 2 ? weak : strong, norms: n2 }, seeded(9000 + i));
    const strongHome = i % 2 === 1;
    if ((strongHome && g.homeScore > g.awayScore) || (!strongHome && g.awayScore > g.homeScore)) sw++;
  }
  ok(`a much better team wins most games but not all (${sw} of 200)`, sw > 130 && sw < 192);

  let home = 0;
  for (let i = 0; i < 600; i++) {
    const g = simGame(input, seeded(20000 + i));
    if (g.homeScore > g.awayScore) home++; else if (g.homeScore === g.awayScore) home += 0.5;
  }
  ok(`home teams win a little more than half (${(home / 6).toFixed(1)}%)`, home / 600 > 0.5 && home / 600 < 0.62);

  const log: PlayLog[] = [];
  simGame({ ...input, onPlay: (p) => log.push(p) }, seeded(77));
  ok("watch mode sees every play in order", log.length > 100 && log.every((p, i) => i === 0 || p.qtr >= log[i - 1].qtr));
  ok("downs stay between first and fourth", log.every((p) => p.down >= 1 && p.down <= 4));
  ok("the ball stays on the field", log.every((p) => p.yardline >= 0 && p.yardline <= 100));
}

// ------------------------------------------------------------------ season

{
  const bundle = league(2023);
  const res = simSeason(bundle, 3);
  eq("every scheduled game is played", res.games.length, bundle.schedule.length);
  eq("17 games a team", Object.keys(res.teamStats).every((t) => res.games.filter((g) => g.home === t || g.away === t).length === 17), true);
  const totalWins = Object.values(res.wins).reduce((s, w) => s + w, 0);
  eq("wins add up to games", totalWins, res.games.length);
  ok(`a season sims in well under five seconds (${res.ms} ms)`, res.ms < 5000);
  const top = TEAMS.slice().sort((a, b) => res.wins[b] - res.wins[a])[0];
  const lvl = (t: string) => 66 + ((TEAMS.indexOf(t) * 7) % 16);
  ok("the season's best record belongs to one of the stronger rosters", lvl(top) >= 72);
  const leader = Math.max(...Object.values(res.players).map((p) => p.passYds));
  ok(`a passing leader in a believable range (${leader} yards)`, leader > 3500 && leader < 6000);
  const again = simSeason(bundle, 3);
  eq("a season replays exactly from its seed", again.wins, res.wins);
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nAll Front Office sim checks passed");
