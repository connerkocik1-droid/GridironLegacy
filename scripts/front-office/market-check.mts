/**
 * Front Office free agency against the real 2024 market.
 *
 * Starts a league on the real 2023 week-1 rosters, plays the season, then
 * runs the new league year and free agency with the staff making every
 * club's decisions. Every player whose deal ran out after 2023 is followed to
 * his 2024 deal, and the same is done for the real players from the 2024
 * week-1 bundle. The two markets are compared: how many stayed home, how many
 * moved, how big the deals were.
 *
 *   npx tsx scripts/front-office/market-check.mts            # print the table
 *   npx tsx scripts/front-office/market-check.mts --report   # also write MARKET.md
 *
 * Needs the season bundles in .cache/front-office/bundles (scripts/front-office/build.mts).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { capFor, lastRealSeason, type Contract } from "../../src/lib/front-office/contracts";
import type { SeasonBundle } from "../../src/lib/front-office/bundle";
import { isSeasonOver, newLeague, simUntil } from "../../src/lib/front-office/league/league";
import { beginLeagueYear, finishFreeAgency, openFreeAgency, staffResign, startSeason } from "../../src/lib/front-office/league/offseason";
import { parseBundle } from "../../src/lib/front-office/seasons";

const DIR = ".cache/front-office/bundles";
const load = (season: number): Promise<SeasonBundle> => parseBundle(new Uint8Array(readFileSync(`${DIR}/season-${season}-w01.json.gz`)));

/** Average a year over the real years: base, roster and workout bonuses, and every bonus. */
function apyOf(c: Contract): number {
  const real = c.years.filter((y) => !y.void);
  const pay = real.reduce((s, y) => s + y.base + (y.rosterBonus ?? 0) + (y.workoutBonus ?? 0), 0);
  const bonus = c.bonuses.reduce((s, b) => s + b.amount, 0);
  return (pay + bonus) / Math.max(1, real.length);
}

interface Outcome { id: string; ovr: number; from: string; to: string | null; apy: number }

interface Market {
  expiring: number;
  stayed: number;
  moved: number;
  unsigned: number;
  tiers: number[];
  top25: number;
  biggest: number;
  starters: number;
}

const CAP = capFor(2024);
const TIERS = [0.1, 0.05, 0.02, 0.01];

function summarize(out: Outcome[]): Market {
  const signed = out.filter((o) => o.to);
  const apys = signed.map((o) => o.apy).sort((a, b) => b - a);
  const tiers = TIERS.map((t, i) => apys.filter((a) => a >= t * CAP && (i === 0 || a < TIERS[i - 1] * CAP)).length);
  return {
    expiring: out.length,
    stayed: signed.filter((o) => o.to === o.from).length / out.length,
    moved: signed.filter((o) => o.to !== o.from).length / out.length,
    unsigned: out.filter((o) => !o.to).length / out.length,
    tiers,
    top25: apys.slice(0, 25).reduce((s, a) => s + a, 0) / Math.max(1, Math.min(25, apys.length)),
    biggest: apys[0] ?? 0,
    starters: signed.filter((o) => o.ovr >= 75).length / Math.max(1, out.filter((o) => o.ovr >= 75).length),
  };
}

function realMarket(b23: SeasonBundle, b24: SeasonBundle): Market {
  const top = process.argv.includes("--top");
  const next = new Map(b24.players.map((p) => [p.id, p]));
  const out: Outcome[] = [];
  for (const p of b23.players) {
    if (!p.team || !p.contract || lastRealSeason(p.contract) > 2023) continue;
    const q = next.get(p.id);
    const fresh = q?.team && q.contract && q.contract.signed === 2024 && !q.contract.rookie;
    out.push({ id: p.id, ovr: p.ovr, from: p.team, to: fresh ? q!.team : null, apy: fresh ? apyOf(q!.contract!) : 0 });
  }
  if (top) for (const o of out.filter((x) => x.to).sort((a, b) => b.apy - a.apy).slice(0, 12)) console.log(`  real ${o.ovr} ${o.from}->${o.to} ${m(o.apy)} ${b24.players.find((p) => p.id === o.id)?.name}`);
  return summarize(out);
}

function simMarket(b23: SeasonBundle, seed: number): Market {
  const league = newLeague(b23, { team: "KC", difficulty: "pro", seed });
  simUntil(league, isSeasonOver);
  // Every deal that ran out, retirements included, like the real count.
  const before = new Map(Object.values(league.players)
    .filter((p) => p.team && p.contract && lastRealSeason(p.contract) <= 2023)
    .map((p) => [p.id, p.team!]));
  beginLeagueYear(league);
  staffResign(league);
  openFreeAgency(league);
  finishFreeAgency(league);
  startSeason(league);
  const out: Outcome[] = [...before.keys()].map((id) => {
    const p = league.players[id];
    if (!p) return { id, ovr: 0, from: before.get(id)!, to: null, apy: 0 };
    const fresh = !!(p.team && p.contract && p.contract.signed === 2024 && !p.contract.rookie);
    return { id, ovr: p.ovr, from: before.get(id)!, to: fresh ? p.team : null, apy: fresh ? apyOf(p.contract!) : 0 };
  });
  if (process.argv.includes("--top") && seed === 1) {
    const top = out.filter((o) => o.to).sort((a, b) => b.apy - a.apy).slice(0, 12);
    for (const o of top) { const p = league.players[o.id]; console.log(`  ${p.pos} ${p.name} ${o.ovr} ${o.from}->${o.to} ${m(o.apy)}${p.contract?.tag ? " tag" : ""}`); }
  }
  return summarize(out);
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const m = (k: number) => `$${(k / 1000).toFixed(1)}M`;

const b23 = await load(2023);
const b24 = await load(2024);
const real = realMarket(b23, b24);
const seeds = [1, 2, 3];
const sims = seeds.map((s) => simMarket(b23, s));
const avg = (f: (x: Market) => number) => sims.reduce((s, x) => s + f(x), 0) / sims.length;
const sim: Market = {
  expiring: avg((x) => x.expiring), stayed: avg((x) => x.stayed), moved: avg((x) => x.moved), unsigned: avg((x) => x.unsigned),
  tiers: TIERS.map((_, i) => avg((x) => x.tiers[i])), top25: avg((x) => x.top25), biggest: avg((x) => x.biggest), starters: avg((x) => x.starters),
};

interface Row { label: string; real: string; sim: string; tol: string; pass: boolean }
const within = (a: number, b: number, rel: number) => Math.abs(a - b) <= Math.abs(b) * rel;
const rows: Row[] = [
  { label: "Deals that ran out after 2023", real: `${real.expiring}`, sim: `${Math.round(sim.expiring)}`, tol: "±25%", pass: within(sim.expiring, real.expiring, 0.25) },
  { label: "Re-signed with their club", real: pct(real.stayed), sim: pct(sim.stayed), tol: "±12 pts", pass: Math.abs(sim.stayed - real.stayed) <= 0.12 },
  { label: "Signed with a new club", real: pct(real.moved), sim: pct(sim.moved), tol: "±12 pts", pass: Math.abs(sim.moved - real.moved) <= 0.12 },
  { label: "Starters (75+) who got a deal", real: pct(real.starters), sim: pct(sim.starters), tol: "±15 pts", pass: Math.abs(sim.starters - real.starters) <= 0.15 },
  { label: "Deals of 10% of the cap or more", real: `${real.tiers[0]}`, sim: sim.tiers[0].toFixed(1), tol: "±60%, or 3", pass: within(sim.tiers[0], real.tiers[0], 0.6) || Math.abs(sim.tiers[0] - real.tiers[0]) <= 3 },
  { label: "Deals of 5% to 10%", real: `${real.tiers[1]}`, sim: sim.tiers[1].toFixed(1), tol: "±50%", pass: within(sim.tiers[1], real.tiers[1], 0.5) },
  { label: "Deals of 2% to 5%", real: `${real.tiers[2]}`, sim: sim.tiers[2].toFixed(1), tol: "±50%", pass: within(sim.tiers[2], real.tiers[2], 0.5) },
  { label: "Deals of 1% to 2%", real: `${real.tiers[3]}`, sim: sim.tiers[3].toFixed(1), tol: "±50%", pass: within(sim.tiers[3], real.tiers[3], 0.5) },
  { label: "Average of the 25 biggest deals (per year)", real: m(real.top25), sim: m(sim.top25), tol: "±25%", pass: within(sim.top25, real.top25, 0.25) },
];
const watched = `The biggest deal averaged ${m(sim.biggest)} a year in the sim (real ${m(real.biggest)}); ${pct(sim.unsigned)} of expiring players were left unsigned (real ${pct(real.unsigned)}, retirements included).`;

for (const r of rows) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.label}: real ${r.real}, sim ${r.sim} (${r.tol})`);
console.log(watched);

if (process.argv.includes("--report")) {
  const md = [
    "# Front Office free agency against the 2024 market",
    "",
    "Written by `npx tsx scripts/front-office/market-check.mts --report`. The sim plays 2023 on the real week-1 rosters, then runs the",
    `new league year and free agency with the staff deciding for every club (${seeds.length} seeds, averaged). Real outcomes follow each`,
    "player whose deal ran out after 2023 to his deal in the 2024 week-1 bundle. Deal sizes are average per year over the real years.",
    "",
    "| Metric | Real | Sim | Tolerance | Result |",
    "| --- | --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.label} | ${r.real} | ${r.sim} | ${r.tol} | ${r.pass ? "pass" : "fail"} |`),
    "",
    `Also watched (no tolerance): ${watched}`,
    "",
  ].join("\n");
  writeFileSync("scripts/front-office/MARKET.md", md);
  console.log("wrote scripts/front-office/MARKET.md");
}
if (rows.some((r) => !r.pass)) process.exitCode = 1;
