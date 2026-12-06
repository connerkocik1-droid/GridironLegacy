/**
 * Front Office draft classes against the real ones.
 *
 * Real side: every rookie drafted in 2014 to 2026, as rated in that season's
 * week-1 bundle (the ratings pipeline's view of him before he has played).
 * Game side: the class the game builds for the same spring, both from the
 * real draft order (what a league started in the year before holds) and
 * generated from nothing (what a league holds for a spring with no data).
 *
 * Compared: the position mix of the 262 picks, the mean and spread of their
 * ratings, and the mean by round. The game passes when each figure is within
 * 10% of the real one.
 *
 *   npx tsx scripts/front-office/class-check.mts            # print the table
 *   npx tsx scripts/front-office/class-check.mts --report   # also write CLASSES.md
 *
 * Needs the season bundles in .cache/front-office/bundles (scripts/front-office/build.mts).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { SeasonBundle } from "../../src/lib/front-office/bundle";
import { addClass, CLASS_MIX, classOf, generateClass } from "../../src/lib/front-office/league/draft";
import { newLeague } from "../../src/lib/front-office/league/league";
import { parseBundle } from "../../src/lib/front-office/seasons";
import type { Pos } from "../../src/lib/front-office/types";

const DIR = ".cache/front-office/bundles";
const PICKS = 262;
const load = (season: number): Promise<SeasonBundle> => parseBundle(new Uint8Array(readFileSync(`${DIR}/season-${season}-w01.json.gz`)));

interface Summary { n: number; mean: number; sd: number; rounds: number[]; mix: Partial<Record<Pos, number>> }

function summarize(rows: Array<{ pos: Pos; ovr: number; pick: number }>): Summary {
  const sorted = [...rows].sort((a, b) => a.pick - b.pick).slice(0, PICKS);
  const n = sorted.length;
  const mean = sorted.reduce((s, r) => s + r.ovr, 0) / n;
  const sd = Math.sqrt(sorted.reduce((s, r) => s + (r.ovr - mean) ** 2, 0) / n);
  const rounds = [0, 1, 2, 3, 4, 5, 6].map((r) => {
    const g = sorted.filter((_, i) => Math.min(6, Math.floor(i / 32)) === r && i < PICKS);
    return g.reduce((s, x) => s + x.ovr, 0) / Math.max(1, g.length);
  });
  const mix: Partial<Record<Pos, number>> = {};
  for (const r of sorted) mix[r.pos] = (mix[r.pos] ?? 0) + 1 / n;
  return { n, mean, sd, rounds, mix };
}

function average(list: Summary[]): Summary {
  const k = list.length;
  const mix: Partial<Record<Pos, number>> = {};
  for (const s of list) for (const [p, v] of Object.entries(s.mix)) mix[p as Pos] = (mix[p as Pos] ?? 0) + (v ?? 0) / k;
  return {
    n: list.reduce((s, x) => s + x.n, 0) / k,
    mean: list.reduce((s, x) => s + x.mean, 0) / k,
    sd: list.reduce((s, x) => s + x.sd, 0) / k,
    rounds: [0, 1, 2, 3, 4, 5, 6].map((r) => list.reduce((s, x) => s + x.rounds[r], 0) / k),
    mix,
  };
}

const real: Summary[] = [];
const fromOrder: Summary[] = [];
const generated: Summary[] = [];

for (let season = 2014; season <= 2026; season++) {
  if (!existsSync(`${DIR}/season-${season}-w01.json.gz`) || !existsSync(`${DIR}/season-${season - 1}-w01.json.gz`)) continue;
  const now = await load(season);
  const rookies = now.players.filter((p) => p.draftYear === season && p.pick != null && p.exp === 0);
  real.push(summarize(rookies.map((p) => ({ pos: p.pos, ovr: p.ovr, pick: p.pick! }))));

  const before = await load(season - 1);
  for (const [i, list] of [fromOrder, generated].entries()) {
    const b = i === 0 ? before : { ...before, classes: [] };
    const league = newLeague(b, { team: before.teams[0].abbr, difficulty: "pro", seed: season * 7 + i });
    if (i === 1) {
      for (const id of Object.keys(league.prospects)) delete league.prospects[id];
      addClass(league, generateClass(league, season));
    }
    const cls = classOf(league, season);
    list.push(summarize(cls.map((p) => ({ pos: p.pos, ovr: p.ovr, pick: p.rank }))));
  }
  console.error(`${season}: ${rookies.length} real rookies`);
}

const R = average(real);
const O = average(fromOrder);
const G = average(generated);
const within = (a: number, b: number, tol = 0.1) => Math.abs(a - b) <= Math.abs(b) * tol;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const f1 = (x: number) => x.toFixed(1);

const lines: string[] = [];
const out = (s = "") => { lines.push(s); console.log(s); };
out("# Front Office draft classes against the real ones");
out("");
out(`Real: drafted rookies in the week-1 bundles, ${real.length} springs (2014 to 2026). Game: the class a league builds for the same spring,`);
out("from the real draft order and generated from nothing. The first 262 of each class by draft position (the game's consensus rank).");
out("");
out("| | Real | From the order | | Generated | |");
out("|---|---|---|---|---|---|");
const row = (label: string, r: number, o: number, g: number, fmt = f1, tol = 0.1) =>
  out(`| ${label} | ${fmt(r)} | ${fmt(o)} | ${within(o, r, tol) ? "in" : "OUT"} | ${fmt(g)} | ${within(g, r, tol) ? "in" : "OUT"} |`);
row("Mean rating", R.mean, O.mean, G.mean);
row("Spread (sd)", R.sd, O.sd, G.sd);
for (let r = 0; r < 7; r++) row(`Round ${r + 1} mean`, R.rounds[r], O.rounds[r], G.rounds[r]);
out("");
out("Position mix (share of the 262; the generator's target is the real 2014 to 2026 share). Within 10% of the share, or a point and a half for the small groups.");
out("");
out("| Position | Real | Target | Generated | |");
out("|---|---|---|---|---|");
for (const pos of Object.keys(CLASS_MIX) as Pos[]) {
  const r = R.mix[pos] ?? 0;
  const g = G.mix[pos] ?? 0;
  const ok = within(g, r) || Math.abs(g - r) <= 0.015;
  out(`| ${pos} | ${pct(r)} | ${pct(CLASS_MIX[pos] ?? 0)} | ${pct(g)} | ${ok ? "in" : "OUT"} |`);
}

if (process.argv.includes("--report")) writeFileSync("scripts/front-office/CLASSES.md", lines.join("\n") + "\n");
