/**
 * Calibration harness for the game sim (plan section 13.2).
 *
 * Sims full regular seasons on the real week-1 rosters of each checked season
 * and compares the league it produces with that season's real league, metric
 * by metric, against the plan's tolerances.
 *
 *   npx tsx scripts/front-office/calibrate.mts                 2015, 2019 and 2023, ten runs each
 *   npx tsx scripts/front-office/calibrate.mts --seasons 2021 --runs 3
 *   npx tsx scripts/front-office/calibrate.mts --report        also write scripts/front-office/CALIBRATION.md
 *
 * Needs the season bundles and the hindsight bundles for the checked seasons
 * (scripts/front-office/build.mts, with and without --hindsight). Exits non-zero
 * when any metric is out of tolerance.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import type { SeasonBundle } from "../../src/lib/front-office/bundle.ts";
import { passingLeaders, targetsFor } from "../../src/lib/front-office/sim/baseline.ts";
import type { GameResult } from "../../src/lib/front-office/sim/game.ts";
import { leagueMetrics } from "../../src/lib/front-office/sim/metrics.ts";
import { simSeason } from "../../src/lib/front-office/sim/season.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BUNDLES = path.join(ROOT, ".cache/front-office/bundles");
const REPORT = path.join(ROOT, "scripts/front-office/CALIBRATION.md");

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};

export function loadBundle(season: number, week = 1, hindsight = false): SeasonBundle {
  const file = path.join(BUNDLES, hindsight ? "hindsight" : "", `season-${season}-w${String(week).padStart(2, "0")}.json.gz`);
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString());
}

function percentile(values: number[], p: number): number {
  const v = [...values].sort((a, b) => a - b);
  const i = p * (v.length - 1);
  const lo = Math.floor(i);
  return v[lo] + (i - lo) * ((v[Math.ceil(i)] ?? v[lo]) - v[lo]);
}

function correlation(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return num / Math.sqrt(da * db);
}

export interface Check { metric: string; real: number | string; sim: number | string; tolerance: string; pass: boolean }

export function calibrateSeason(season: number, runs: number, seed = 1): { checks: Check[]; msPerSeason: number; extra: Record<string, number> } {
  const t = targetsFor(season);
  if (!t) throw new Error(`no real targets for ${season}; run league-metrics.mts`);
  const bundle = loadBundle(season);
  const games: GameResult[] = [];
  const winSum: Record<string, number> = {};
  const winsSq: number[] = [];
  const leaders: number[] = [];
  let ms = 0;
  for (let r = 0; r < runs; r++) {
    const res = simSeason(bundle, seed * 1000 + r);
    ms += res.ms;
    games.push(...res.games);
    for (const [team, w] of Object.entries(res.wins)) { winSum[team] = (winSum[team] ?? 0) + w; winsSq.push(w); }
    leaders.push(Math.max(...Object.values(res.players).map((p) => p.passYds)));
  }
  const m = leagueMetrics(games);
  const teams = Object.keys(t.wins).filter((k) => winSum[k] != null);
  const preseasonCorr = correlation(teams.map((k) => winSum[k] / runs), teams.map((k) => t.wins[k]));
  // Wins are checked on hindsight ratings (the season's own games included):
  // the question is whether the sim turns how good teams were into wins,
  // not whether a preseason rating could have known about injuries and breakouts.
  const hasHind = fs.existsSync(path.join(BUNDLES, "hindsight", `season-${season}-w01.json.gz`));
  const hind = hasHind ? loadBundle(season, 1, true) : bundle;
  const hindWins: Record<string, number> = {};
  for (let r = 0; r < (hasHind ? runs : 0); r++) {
    const res = simSeason(hind, seed * 7000 + r);
    for (const [team, w] of Object.entries(res.wins)) hindWins[team] = (hindWins[team] ?? 0) + w;
  }
  const corr = hasHind ? correlation(teams.map((k) => hindWins[k] / runs), teams.map((k) => t.wins[k])) : NaN;
  const all = passingLeaders();
  const lo = percentile(all, 0.1), hi = percentile(all, 0.9);
  const leader = leaders.reduce((s, x) => s + x, 0) / leaders.length;
  const near = (metric: string, real: number, sim: number, tol: number, unit = ""): Check => ({
    metric, real: +real.toFixed(2), sim: +sim.toFixed(2), tolerance: `±${tol}${unit}`, pass: Math.abs(sim - real) <= tol + 1e-9,
  });
  const checks: Check[] = [
    near("Points per team per game", t.pointsPerTeamGame, m.pointsPerTeamGame, 1.0),
    near("Plays per team per game", t.playsPerTeamGame, m.playsPerTeamGame, 2),
    near("Completion rate", t.completionPct, m.completionPct, 1.5, " pts"),
    near("Yards per pass attempt", t.yardsPerAttempt, m.yardsPerAttempt, 0.3),
    near("Sack rate", t.sackRate, m.sackRate, 0.8, " pts"),
    near("Interception rate", t.intRate, m.intRate, 0.4, " pts"),
    near("Rush yards per carry", t.yardsPerCarry, m.yardsPerCarry, 0.2),
    near("Fourth-down go rate", t.fourthDownGoRate, m.fourthDownGoRate, 3, " pts"),
    near("FG rate, under 30 yards", t.fgPct.under30, m.fgPct.under30, 4, " pts"),
    near("FG rate, 30 to 39", t.fgPct.thirties, m.fgPct.thirties, 4, " pts"),
    near("FG rate, 40 to 49", t.fgPct.forties, m.fgPct.forties, 4, " pts"),
    near("FG rate, 50 and over", t.fgPct.fiftyPlus, m.fgPct.fiftyPlus, 4, " pts"),
    near("Penalties per team per game", t.penaltiesPerTeamGame, m.penaltiesPerTeamGame, 1.0),
    {
      metric: "Passing leader yards", real: `${Math.round(lo)} to ${Math.round(hi)}`, sim: Math.round(leader),
      tolerance: "10th to 90th percentile of real leaders", pass: leader >= lo && leader <= hi,
    },
    {
      metric: "Team wins vs real (correlation, hindsight ratings)", real: "at least 0.5",
      sim: hasHind ? +corr.toFixed(2) : "no hindsight bundle", tolerance: "at least 0.5", pass: hasHind && corr >= 0.5,
    },
  ];
  const meanW = winsSq.reduce((s, x) => s + x, 0) / winsSq.length;
  const sdW = Math.sqrt(winsSq.reduce((s, x) => s + (x - meanW) ** 2, 0) / winsSq.length);
  const realW = Object.values(t.wins);
  const realMean = realW.reduce((s, x) => s + x, 0) / realW.length;
  const realSd = Math.sqrt(realW.reduce((s, x) => s + (x - realMean) ** 2, 0) / realW.length);
  return {
    checks,
    msPerSeason: ms / runs,
    extra: {
      homeWinPctReal: t.homeWinPct, homeWinPctSim: m.homeWinPct, overtimePct: m.overtimePct, tiePct: m.tiePct,
      winSdSim: +sdW.toFixed(2), winSdReal: +realSd.toFixed(2), preseasonCorr: +preseasonCorr.toFixed(2),
    },
  };
}

function main() {
  const seasons = arg("--seasons", "2015,2019,2023").split(",").map(Number);
  const runs = Number(arg("--runs", "10"));
  const seed = Number(arg("--seed", "1"));
  let failed = 0;
  const sections: string[] = [];
  for (const s of seasons) {
    const { checks, msPerSeason, extra } = calibrateSeason(s, runs, seed);
    console.log(`\n${s} (${runs} seasons, ${Math.round(msPerSeason)} ms per season)`);
    for (const c of checks) {
      console.log(`  ${c.pass ? "PASS" : "FAIL"}  ${c.metric.padEnd(32)} real ${String(c.real).padEnd(14)} sim ${String(c.sim).padEnd(8)} ${c.tolerance}`);
      if (!c.pass) failed++;
    }
    console.log(`  info  home win % real ${extra.homeWinPctReal} sim ${extra.homeWinPctSim}; overtime ${extra.overtimePct}%, ties ${extra.tiePct}%; win spread real ${extra.winSdReal} sim ${extra.winSdSim}; preseason-rating win correlation ${extra.preseasonCorr}`);
    sections.push([
      `## ${s}`,
      "",
      `${runs} simulated seasons on the real week-1 rosters, ${Math.round(msPerSeason)} ms per season on the build machine.`,
      "",
      "| Metric | Real | Sim | Tolerance | Result |",
      "| --- | --- | --- | --- | --- |",
      ...checks.map((c) => `| ${c.metric} | ${c.real} | ${c.sim} | ${c.tolerance} | ${c.pass ? "pass" : "FAIL"} |`),
      "",
      `Also watched (no tolerance): home teams won ${extra.homeWinPctSim}% (real ${extra.homeWinPctReal}%); ${extra.overtimePct}% of games went to overtime and ${extra.tiePct}% ended tied; the spread of team wins was ${extra.winSdSim} (real ${extra.winSdReal}). On the preseason ratings a new save starts from, sim wins correlated ${extra.preseasonCorr} with real wins.`,
      "",
    ].join("\n"));
  }
  if (process.argv.includes("--report")) {
    fs.writeFileSync(REPORT, [
      "# Front Office sim calibration",
      "",
      "Written by `npx tsx scripts/front-office/calibrate.mts --report`. Real figures come from nflverse play-by-play and schedules",
      "(`scripts/front-office/league-metrics.mts`); the tuning knobs are in `src/lib/front-office/sim/calibration.ts`.",
      "",
      ...sections,
    ].join("\n"));
    console.log(`\nwrote ${path.relative(ROOT, REPORT)}`);
  }
  console.log(failed ? `\n${failed} metric(s) out of tolerance` : "\nevery metric inside tolerance");
  if (failed) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) main();
