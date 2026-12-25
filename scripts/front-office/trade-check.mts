/**
 * Phase 6 trade check against real season bundles: how many trades computer
 * clubs make in a league year, and who buys and who sells at the deadline.
 * The 1,000 random user offers are checked in front-office-trades.test.mts.
 *
 *   npx tsx scripts/front-office/trade-check.mts [season] [seed]
 *
 * Needs the bundles in .cache/front-office/bundles (scripts/front-office/build.mts).
 */
import { readFileSync } from "node:fs";
import { newLeague, simWeek, isSeasonOver } from "../../src/lib/front-office/league/league";
import { advanceOffseason } from "../../src/lib/front-office/league/offseason";
import { eraFor } from "../../src/lib/front-office/eras";
import { parseBundle } from "../../src/lib/front-office/seasons";
import type { LeagueState } from "../../src/lib/front-office/league/state";

const season = Number(process.argv[2] ?? 2024);
const seed = Number(process.argv[3] ?? 7);
const bundle = await parseBundle(new Uint8Array(readFileSync(`.cache/front-office/bundles/season-${season}-w01.json.gz`)));
const state: LeagueState = newLeague(bundle, { team: "DET", difficulty: "pro", seed });

const t0 = Date.now();
while (!isSeasonOver(state)) simWeek(state);
const inSeason = (state.trades ?? []).filter((t) => t.season === season);
console.log(`${season} season: ${inSeason.length} computer trades (${Date.now() - t0} ms)`);

// The next league year: offseason, draft, then the season to the deadline.
const t1 = Date.now();
advanceOffseason(state);
while (!isSeasonOver(state)) simWeek(state);
const year = (state.trades ?? []).filter((t) => t.season === season + 1);
const by = (w: string) => year.filter((t) => t.when === w).length;
console.log(`${season + 1} league year: ${year.length} computer trades (offseason ${by("offseason")}, draft ${by("draft")}, season ${by("season")}) (${Date.now() - t1} ms)`);
for (const t of year.slice(0, 12)) console.log(`  [${t.when}${t.when === "season" ? ` wk ${t.week}` : ""}] ${t.teams[0]} get ${t.gets[0].join(", ")}; ${t.teams[1]} get ${t.gets[1].join(", ")}`);

// At the deadline (its week and the two before), contenders should do the buying.
const deadline = eraFor(season + 1).tradeDeadlineAfterWeek;
const rush = year.filter((t) => t.when === "season" && t.week >= deadline - 2 && !t.user);
const buys = rush.filter((t) => t.modes?.[0] === "contend" || t.modes?.[1] === "rebuild").length;
console.log(`deadline weeks: ${rush.length} trades, ${buys} a contender buying or a rebuilder selling (${rush.length ? Math.round((100 * buys) / rush.length) : 0}%)`);
