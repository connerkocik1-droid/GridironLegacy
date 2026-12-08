/**
 * Pull college football rosters and season stats from ESPN's public JSON
 * for Front Office's draft classes. No key, no account.
 *
 *   npx tsx scripts/front-office/college.mts --season 2025          rosters + stats, one season
 *   npx tsx scripts/front-office/college.mts --from 2013 --to 2025  stats for a range (rosters only exist for recent seasons)
 *   npx tsx scripts/front-office/college.mts --fcs                  include FCS teams
 *   npx tsx scripts/front-office/college.mts --drafted              past draft classes from nflverse only (no ESPN calls)
 *
 * Written to .cache/front-office/college/ (gitignored):
 *   raw/…                 every ESPN response, so a rerun asks ESPN only for what it lacks
 *   teams-YYYY.json       teams with conference and level
 *   prospects-YYYY.json   draft-eligible players with their last two seasons
 *   drafted-YYYY.json     who was actually drafted that spring, with combine numbers
 *
 * Polite by design: one request at a time, about one a second, three tries
 * with backoff, and a plain client name. These pages are not a published
 * API, so a change on ESPN's side can break a family of stats; the parsers
 * in src/lib/front-office/college-espn.ts return what they can and this
 * script reports which documents came back empty. This is Front Office's
 * own pipeline and shares nothing with Pylon Fantasy's ESPN code or data.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  espnCollegeUrl, FAMILIES, GROUP, mergeStats, parseByAthlete, parseRoster, parseTeamGroups, parseTeams,
  prospectsFor, levelOf, type AthleteStats, type CollegeRosterPlayer, type CollegeTeam, type StatFamily,
} from "../../src/lib/front-office/college-espn";
import { readCsv, num } from "./csv.mts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(ROOT, ".cache/front-office");
const OUT = path.join(CACHE, "college");
const RAW = path.join(OUT, "raw");
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(name);

const PAUSE_MS = 1000;
let last = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const failures: string[] = [];

/** One cached, throttled GET. A cached response is reused unless it is for a season still in progress. */
async function get(url: string, { fresh = false } = {}): Promise<unknown | null> {
  const file = path.join(RAW, crypto.createHash("sha1").update(url).digest("hex") + ".json");
  if (!fresh && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  for (let attempt = 1; attempt <= 3; attempt++) {
    const wait = last + PAUSE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      const res = await fetch(url, { headers: { "User-Agent": "front-office-data/1.0", Accept: "application/json" } });
      if (res.status === 404) break;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      fs.writeFileSync(file, JSON.stringify(body));
      return body;
    } catch (e) {
      if (attempt === 3) failures.push(`${url}: ${(e as Error).message}`);
      else await sleep(2000 * attempt);
    }
  }
  return null;
}

async function teamsFor(season: number, withFcs: boolean, inProgress: boolean): Promise<CollegeTeam[]> {
  const groups = withFcs ? [GROUP.fbs, GROUP.fcs] : [GROUP.fbs];
  const teams: CollegeTeam[] = [];
  for (const g of groups) {
    const list = parseTeams(await get(espnCollegeUrl.teams(g), { fresh: inProgress }));
    for (const t of list) {
      if (!t.conference) Object.assign(t, parseTeamGroups(await get(espnCollegeUrl.team(t.id))));
      if (!t.parentGroup && g === GROUP.fcs) t.parentGroup = String(GROUP.fcs);
      teams.push(t);
    }
  }
  return teams;
}

async function statsFor(season: number, inProgress: boolean): Promise<Map<string, AthleteStats>> {
  const lists: AthleteStats[][] = [];
  for (const family of Object.keys(FAMILIES) as StatFamily[]) {
    let page = 1, pages = 1;
    do {
      const doc = await get(espnCollegeUrl.byAthlete(season, family, page), { fresh: inProgress });
      const parsed = parseByAthlete(doc);
      if (page === 1 && !parsed.athletes.length) console.log(`  ${season} ${family}: no players came back`);
      lists.push(parsed.athletes);
      pages = parsed.pages;
      page++;
    } while (page <= pages && page <= 40);
  }
  return mergeStats(lists);
}

/** Past draft classes from nflverse: who went where, from which school, with combine numbers. */
function drafted(year: number) {
  const picks = readCsv(path.join(CACHE, "draft_picks/draft_picks.csv")).filter((r) => Number(r.season) === year);
  const combine = new Map(readCsv(path.join(CACHE, "combine/combine.csv"))
    .filter((r) => Number(r.season) === year).map((r) => [r.pfr_id || `${r.player_name}|${r.school}`, r]));
  return picks.map((p) => {
    const c = combine.get(p.pfr_player_id) ?? combine.get(`${p.pfr_player_name}|${p.college}`);
    return {
      gsis: p.gsis_id || null, pfr: p.pfr_player_id || null, name: p.pfr_player_name, pos: p.position,
      college: p.college, round: num(p.round), pick: num(p.pick), team: p.team, age: num(p.age),
      combine: c ? {
        height: c.ht || null, weight: num(c.wt) ?? null, forty: num(c.forty) ?? null, bench: num(c.bench) ?? null,
        vertical: num(c.vertical) ?? null, broad: num(c.broad_jump) ?? null, cone: num(c.cone) ?? null, shuttle: num(c.shuttle) ?? null,
      } : null,
    };
  });
}

async function main() {
  fs.mkdirSync(RAW, { recursive: true });
  const now = new Date();
  const current = now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;

  if (flag("--drafted")) {
    for (let y = Number(arg("--from") ?? 2013); y <= Number(arg("--to") ?? current + 1); y++) {
      const list = drafted(y);
      if (!list.length) continue;
      fs.writeFileSync(path.join(OUT, `drafted-${y}.json`), JSON.stringify(list));
      console.log(`drafted-${y}.json: ${list.length} picks, ${list.filter((p) => p.combine).length} with combine numbers`);
    }
    return;
  }

  const only = arg("--season");
  const from = Number(only ?? arg("--from") ?? current);
  const to = Number(only ?? arg("--to") ?? current);
  for (let season = from; season <= to; season++) {
    const inProgress = season === current;
    console.log(`College ${season}${inProgress ? " (in progress, refetching)" : ""}`);
    const teams = await teamsFor(season, flag("--fcs"), inProgress);
    if (!teams.length) {
      console.log("  ESPN returned no teams; nothing written. Check the network, or whether the teams document moved.");
      process.exitCode = 1;
      break;
    }
    fs.writeFileSync(path.join(OUT, `teams-${season}.json`),
      JSON.stringify(teams.map((t) => ({ ...t, level: levelOf(t, season) }))));
    const stats = new Map<number, Map<string, AthleteStats>>([
      [season, await statsFor(season, inProgress)],
      [season - 1, await statsFor(season - 1, false)],
    ]);
    // ESPN keeps rosters for recent seasons only; older classes come from
    // the stats documents and nflverse's draft records instead.
    const rosters = new Map<string, CollegeRosterPlayer[]>();
    for (const t of teams) rosters.set(t.id, parseRoster(await get(espnCollegeUrl.roster(t.id, season), { fresh: inProgress })));
    const prospects = prospectsFor(season, teams, rosters, stats);
    fs.writeFileSync(path.join(OUT, `prospects-${season}.json`), JSON.stringify(prospects));
    const rostered = [...rosters.values()].reduce((n, r) => n + r.length, 0);
    console.log(`  ${teams.length} teams, ${rostered} rostered players, ${stats.get(season)!.size} with stats, ${prospects.length} draft-eligible`);
  }
  if (failures.length) {
    console.log(`\n${failures.length} requests failed:`);
    for (const f of failures.slice(0, 20)) console.log(`  ${f}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
