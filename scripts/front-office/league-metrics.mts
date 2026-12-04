/**
 * Fit the sim's league baselines and calibration targets from nflverse
 * play-by-play, season by season, and write src/lib/front-office/sim/league-data.json.
 *
 *   node scripts/front-office/fetch.mjs --pbp        download play-by-play (about 19 MB a season)
 *   npx tsx scripts/front-office/league-metrics.mts  fit every season that has a file
 *
 * Only derived numbers go in the JSON (model weights, quantiles, rates), never
 * play-by-play rows, so the output can be committed and the game needs no
 * download to play.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  callFeatures, fgFeatures, fitLogistic, goFeatures, quantiles, type Situation,
} from "../../src/lib/front-office/sim/models.ts";
import type { Baseline, PenaltyKind, Targets } from "../../src/lib/front-office/sim/baseline.ts";
import { num, readCsv } from "./csv.mts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(ROOT, ".cache/front-office");
const OUT = path.join(ROOT, "src/lib/front-office/sim/league-data.json");

/** Split one CSV record, honoring quotes. */
function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

async function* pbpRows(season: number): AsyncGenerator<Record<string, string>> {
  const file = path.join(CACHE, `pbp/play_by_play_${season}.csv.gz`);
  const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let header: string[] | null = null;
  let pending = "";
  for await (const raw of rl) {
    const line = pending ? pending + "\n" + raw : raw;
    if ((line.match(/"/g)?.length ?? 0) % 2 === 1) { pending = line; continue; }
    pending = "";
    const cells = splitCsv(line);
    if (!header) { header = cells; continue; }
    const row: Record<string, string> = {};
    for (let i = 0; i < header.length; i++) row[header[i]] = cells[i] ?? "";
    yield row;
  }
}

const AIR_BINS = [-99, 0, 5, 10, 15, 20, 30];
const FG_BINS = [0, 25, 30, 35, 40, 45, 50, 55, 60];
const PUNT_BINS = [0, 45, 55, 65, 75, 85];
const binOf = (edges: number[], v: number) => {
  let i = 0;
  while (i + 1 < edges.length && v >= edges[i + 1]) i++;
  return i;
};

const PRE_OFF = new Set(["False Start", "Delay of Game", "Illegal Formation", "Illegal Shift", "Illegal Motion",
  "Offensive Too Many Men on Field", "Illegal Substitution", "Offensive Offside"]);
const PRE_DEF = new Set(["Defensive Offside", "Neutral Zone Infraction", "Encroachment", "Defensive Delay of Game",
  "Defensive Too Many Men on Field"]);

function penaltyKind(type: string, onOffense: boolean): PenaltyKind {
  if (onOffense) {
    if (PRE_OFF.has(type)) return "offPre";
    if (type === "Offensive Holding") return "offHold";
    return "offOther";
  }
  if (PRE_DEF.has(type)) return "defPre";
  if (type === "Defensive Holding" || type === "Illegal Contact") return "defHold";
  if (type === "Defensive Pass Interference") return "dpi";
  return "defOther";
}

const r4 = (x: number) => +x.toFixed(4);
const safe = (a: number, b: number) => (b ? a / b : 0);

async function fitSeason(season: number, games: Record<string, string>[]): Promise<{ baseline: Baseline; targets: Targets }> {
  const callX: number[][] = []; const callY: number[] = [];
  const goX: number[][] = []; const goY: number[] = [];
  const kickX: number[][] = []; const kickY: number[] = [];
  const fgDist: number[] = []; const fgMade: number[] = [];
  let xpAtt = 0, xpMade = 0, tds = 0, twoAtt = 0, twoMade = 0;
  let dropbacks = 0, sacks = 0, scrambles = 0;
  const sackYds: number[] = [], scrYds: number[] = [], rushYds: number[] = [], air: number[] = [];
  const cmpBin = AIR_BINS.map(() => [0, 0]); const intBin = AIR_BINS.map(() => 0);
  const yac = { behind: [] as number[], short: [] as number[], deep: [] as number[] };
  let rushes = 0, rushFum = 0, catches = 0, catchFum = 0, sackFum = 0;
  const intRet: number[] = []; let ints = 0, pick6 = 0;
  const puntQ = PUNT_BINS.map(() => [] as number[]); let punts = 0, puntTd = 0;
  const koQ: number[] = []; let kicks = 0, koTd = 0;
  let runOob = 0, runN = 0, catchOob = 0;
  const pen: Record<PenaltyKind, { n: number; yds: number }> = {
    offPre: { n: 0, yds: 0 }, defPre: { n: 0, yds: 0 }, offHold: { n: 0, yds: 0 }, defHold: { n: 0, yds: 0 },
    dpi: { n: 0, yds: 0 }, offOther: { n: 0, yds: 0 }, defOther: { n: 0, yds: 0 },
  };
  let snaps = 0, kickPlays = 0, kickPens = 0, allPens = 0;
  // Targets.
  let offPlays = 0, att = 0, cmp = 0, passYds = 0, sk = 0, intN = 0, carries = 0, carryYds = 0;
  let fourth = 0, fourthGo = 0;
  const fgBand = [[0, 0], [0, 0], [0, 0], [0, 0]];
  let pendingKick: { kind: "punt" | "ko"; bin: number; game: string; team: string } | null = null;

  for await (const r of pbpRows(season)) {
    if (r.season_type !== "REG") continue;
    const pt = r.play_type;
    const pen1 = r.penalty === "1";
    if (pen1) allPens++;
    const down = num(r.down);
    const y = num(r.yardline_100);

    // Where a kick left the receiving team: the first play they run after it.
    if (pendingKick && down != null && y != null) {
      if (r.game_id === pendingKick.game && r.posteam === pendingKick.team && down === 1) {
        if (pendingKick.kind === "ko") koQ.push(y); else puntQ[pendingKick.bin].push(y);
      }
      pendingKick = null;
    }

    if (pt === "kickoff") {
      kickPlays++; if (pen1) kickPens++;
      if (r.kickoff_attempt === "1" && !/onside/i.test(r.desc)) {
        kicks++;
        if (r.return_touchdown === "1") koTd++;
        else if (r.posteam) pendingKick = { kind: "ko", bin: 0, game: r.game_id, team: r.posteam };
      }
      continue;
    }
    if (pt === "punt") {
      kickPlays++; if (pen1) kickPens++;
      if (y != null && r.punt_blocked !== "1") {
        punts++;
        if (r.return_touchdown === "1") puntTd++;
        else pendingKick = { kind: "punt", bin: binOf(PUNT_BINS, y), game: r.game_id, team: r.defteam };
      }
    }
    if (pt === "extra_point") {
      kickPlays++; if (pen1) kickPens++;
      xpAtt++; if (r.extra_point_result === "good") xpMade++;
    }
    if (r.two_point_attempt === "1") { twoAtt++; if (r.two_point_conv_result === "success") twoMade++; }
    if (r.touchdown === "1" && r.td_team && pt !== "extra_point" && r.two_point_attempt !== "1") tds++;
    if (pt === "field_goal") {
      kickPlays++; if (pen1) kickPens++;
      const d = num(r.kick_distance);
      if (d != null) {
        fgDist.push(d); fgMade.push(r.field_goal_result === "made" ? 1 : 0);
        const b = d < 30 ? 0 : d < 40 ? 1 : d < 50 ? 2 : 3;
        fgBand[b][0]++; if (r.field_goal_result === "made") fgBand[b][1]++;
      }
    }

    if (down == null || y == null || r.two_point_attempt === "1") continue;
    const gs = num(r.game_seconds_remaining) ?? 0;
    const hs = num(r.half_seconds_remaining) ?? 0;
    const s: Situation = {
      down, togo: num(r.ydstogo) ?? 10, yardline: y, diff: num(r.score_differential) ?? 0,
      gameSecs: num(r.qtr) === 5 ? 0 : gs, halfSecs: hs,
    };

    if (down === 4 && ["pass", "run", "punt", "field_goal"].includes(pt) && r.qb_kneel !== "1") {
      fourth++;
      const went = pt === "pass" || pt === "run";
      if (went) fourthGo++;
      goX.push(goFeatures(s)); goY.push(went ? 1 : 0);
      if (!went) { kickX.push(fgFeatures(s)); kickY.push(pt === "field_goal" ? 1 : 0); }
    }

    if (pt === "pass" || pt === "run" || (pt === "no_play" && pen1)) snaps++;
    if (pen1 && r.penalty_type && pt !== "punt") {
      const k = penaltyKind(r.penalty_type, r.penalty_team === r.posteam);
      pen[k].n++; pen[k].yds += num(r.penalty_yards) ?? 0;
    }

    if (pt === "qb_kneel" || pt === "qb_spike") {
      offPlays++;
      if (pt === "qb_kneel") { carries++; carryYds += num(r.rushing_yards) ?? num(r.yards_gained) ?? 0; }
      else att++;
      continue;
    }
    if (pt !== "pass" && pt !== "run") continue;
    offPlays++;
    const scramble = r.qb_scramble === "1";
    const sack = r.sack === "1";
    const gained = num(r.yards_gained) ?? 0;
    if (down <= 3 || (down === 4)) { callX.push(callFeatures(s)); callY.push(pt === "pass" || scramble ? 1 : 0); }

    if (pt === "pass" || scramble) {
      dropbacks++;
      if (sack) {
        sacks++; sk++; sackYds.push(gained);
        if (r.fumble_lost === "1") sackFum++;
        continue;
      }
      if (scramble) {
        scrambles++; scrYds.push(gained);
        carries++; carryYds += num(r.rushing_yards) ?? gained;
        continue;
      }
      if (r.pass_attempt !== "1") continue;
      att++;
      const a = num(r.air_yards);
      const complete = r.complete_pass === "1";
      const intercepted = r.interception === "1";
      if (complete) { cmp++; passYds += num(r.passing_yards) ?? gained; }
      if (intercepted) {
        intN++; ints++;
        intRet.push(num(r.return_yards) ?? 0);
        if (r.return_touchdown === "1") pick6++;
      }
      if (a != null) {
        air.push(a);
        const b = binOf(AIR_BINS, a);
        cmpBin[b][0]++; if (complete) cmpBin[b][1]++;
        if (intercepted) intBin[b]++;
        if (complete) {
          catches++;
          if (r.fumble_lost === "1") catchFum++;
          if (r.out_of_bounds === "1") catchOob++;
          const yc = num(r.yards_after_catch) ?? 0;
          (a < 0 ? yac.behind : a < 10 ? yac.short : yac.deep).push(yc);
        }
      }
      continue;
    }
    // Designed run.
    rushes++; runN++; carries++;
    carryYds += num(r.rushing_yards) ?? gained;
    rushYds.push(gained);
    if (r.fumble_lost === "1") rushFum++;
    if (r.out_of_bounds === "1") runOob++;
  }

  // Games and results from the schedule.
  const reg = games.filter((g) => g.season === String(season) && g.game_type === "REG" && g.home_score !== "");
  let pts = 0, homeWins = 0;
  const wins: Record<string, number> = {};
  for (const g of reg) {
    const hs = Number(g.home_score), as = Number(g.away_score);
    pts += hs + as;
    wins[g.home_team] ??= 0; wins[g.away_team] ??= 0;
    if (hs > as) { wins[g.home_team]++; homeWins++; } else if (as > hs) wins[g.away_team]++;
    else { wins[g.home_team] += 0.5; wins[g.away_team] += 0.5; homeWins += 0.5; }
  }
  const teamGames = reg.length * 2;

  const leader = Math.max(0, ...readCsv(path.join(CACHE, `stats_player/stats_player_reg_${season}.csv`))
    .map((p) => num(p.passing_yards) ?? 0));

  const fgN = FG_BINS.map(() => [0, 0]);
  fgDist.forEach((d, i) => { const b = binOf(FG_BINS, d); fgN[b][0]++; fgN[b][1] += fgMade[i]; });
  const penalties = Object.fromEntries(Object.entries(pen).map(([k, v]) =>
    [k, { rate: r4(safe(v.n, snaps)), yards: +safe(v.yds, v.n).toFixed(1) }])) as Baseline["penalties"];

  const baseline: Baseline = {
    season,
    call: fitLogistic(callX, callY),
    go: fitLogistic(goX, goY),
    fgOrPunt: fitLogistic(kickX, kickY),
    fgBins: FG_BINS,
    // Thin bins (60+) borrow from a light prior so one lucky kick doesn't set the rate.
    fgRates: fgN.map(([n, m], i) => r4((m + 3 * (i === FG_BINS.length - 1 ? 0.35 : 0.5)) / (n + 3))),
    xpMake: r4(safe(xpMade, xpAtt)),
    twoPtShare: r4(safe(twoAtt, tds)),
    twoPtSuccess: r4(safe(twoMade, twoAtt)),
    sackPerDropback: r4(safe(sacks, dropbacks)),
    scramblePerDropback: r4(safe(scrambles, dropbacks)),
    sackYardsQ: quantiles(sackYds),
    scrambleQ: quantiles(scrYds),
    rushQ: quantiles(rushYds),
    airQ: quantiles(air),
    airBins: AIR_BINS,
    cmpByAir: cmpBin.map(([n, c]) => r4(safe(c, n))),
    intByAir: cmpBin.map(([n], i) => r4(safe(intBin[i], n))),
    yacQ: { behind: quantiles(yac.behind), short: quantiles(yac.short), deep: quantiles(yac.deep) },
    fumbleLost: { rush: r4(safe(rushFum, rushes)), catch: r4(safe(catchFum, catches)), sack: r4(safe(sackFum, sacks)) },
    intReturnQ: quantiles(intRet),
    pickSix: r4(safe(pick6, ints)),
    puntBins: PUNT_BINS,
    puntQ: puntQ.map((v) => quantiles(v)),
    puntReturnTd: r4(safe(puntTd, punts)),
    kickoffQ: quantiles(koQ),
    kickReturnTd: r4(safe(koTd, kicks)),
    outOfBounds: { run: r4(safe(runOob, runN)), catch: r4(safe(catchOob, catches)) },
    penalties,
    kickPenaltyRate: r4(safe(kickPens, kickPlays)),
  };
  const pct = (b: number[]) => +(100 * safe(b[1], b[0])).toFixed(1);
  const targets: Targets = {
    season,
    games: reg.length,
    pointsPerTeamGame: +safe(pts, teamGames).toFixed(2),
    playsPerTeamGame: +safe(offPlays, teamGames).toFixed(2),
    completionPct: +(100 * safe(cmp, att)).toFixed(2),
    yardsPerAttempt: +safe(passYds, att).toFixed(2),
    sackRate: +(100 * safe(sk, att + sk)).toFixed(2),
    intRate: +(100 * safe(intN, att)).toFixed(2),
    yardsPerCarry: +safe(carryYds, carries).toFixed(2),
    fourthDownGoRate: +(100 * safe(fourthGo, fourth)).toFixed(2),
    fgPct: { under30: pct(fgBand[0]), thirties: pct(fgBand[1]), forties: pct(fgBand[2]), fiftyPlus: pct(fgBand[3]) },
    penaltiesPerTeamGame: +safe(allPens, teamGames).toFixed(2),
    homeWinPct: +(100 * safe(homeWins, reg.length)).toFixed(1),
    wins,
    passingLeaderYards: leader,
  };
  return { baseline, targets };
}

async function main() {
  const games = readCsv(path.join(CACHE, "schedules/games.csv"));
  const seasons = fs.readdirSync(path.join(CACHE, "pbp"))
    .map((f) => /play_by_play_(\d{4})\.csv\.gz$/.exec(f)?.[1]).filter(Boolean).map(Number).sort();
  const out = { builtAt: new Date().toISOString(), baselines: {} as Record<string, Baseline>, targets: {} as Record<string, Targets> };
  for (const s of seasons) {
    const t0 = Date.now();
    const { baseline, targets } = await fitSeason(s, games);
    if (targets.games < 200) { console.log(`${s}: only ${targets.games} games final, skipped`); continue; }
    out.baselines[s] = baseline;
    out.targets[s] = targets;
    console.log(`${s}: ${targets.games} games, ${targets.pointsPerTeamGame} pts, ${targets.playsPerTeamGame} plays, ` +
      `cmp ${targets.completionPct}%, ${targets.yardsPerAttempt} ypa, ${targets.yardsPerCarry} ypc, ` +
      `4th go ${targets.fourthDownGoRate}%, pen ${targets.penaltiesPerTeamGame} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
  fs.writeFileSync(OUT, JSON.stringify(out) + "\n");
  console.log(`wrote ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
