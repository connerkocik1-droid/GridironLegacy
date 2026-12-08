/**
 * Download the public NFL data Front Office is built from.
 *
 * Every file comes from nflverse's data releases (free, versioned, bulk
 * downloads). Nothing is committed: the files land in .cache/front-office/,
 * which is gitignored, and the later steps (rate, contracts, bundle) read
 * them from there. A file already on disk is kept unless --force is passed,
 * except the current season's files, which change every week.
 *
 *   node scripts/front-office/fetch.mjs                 2013 to the current season
 *   node scripts/front-office/fetch.mjs --from 2022     a shorter range
 *   node scripts/front-office/fetch.mjs --force         download everything again
 *   node scripts/front-office/fetch.mjs --pbp           also play-by-play (about 19 MB a season),
 *                                                       for the sim's league baselines
 *
 * College data comes from scripts/front-office/college.mts (ESPN's public
 * JSON). Neither script needs a key.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const CACHE = path.join(ROOT, ".cache/front-office");
const RELEASES = "https://github.com/nflverse/nflverse-data/releases/download";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const FORCE = process.argv.includes("--force");
const PBP = process.argv.includes("--pbp");

/** The NFL season in progress (or just finished) on a given day. */
export function currentSeason(now = new Date()) {
  // A season runs September to February; until September the last one counts.
  return now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

/** Files that cover every season at once. */
export const ALL_SEASONS = [
  "players/players.csv",
  "draft_picks/draft_picks.csv",
  "combine/combine.csv",
  "contracts/historical_contracts.parquet",
  "schedules/games.csv",
  "pfr_advstats/advstats_season_pass.csv",
  "pfr_advstats/advstats_season_rush.csv",
  "pfr_advstats/advstats_season_rec.csv",
  "pfr_advstats/advstats_season_def.csv",
  "nextgen_stats/ngs_passing.csv.gz",
  "nextgen_stats/ngs_receiving.csv.gz",
  "nextgen_stats/ngs_rushing.csv.gz",
];

/** Files published one season at a time. */
export const PER_SEASON = (y) => [
  `stats_player/stats_player_reg_${y}.csv`,
  `rosters/roster_${y}.csv`,
  `weekly_rosters/roster_weekly_${y}.csv`,
  `snap_counts/snap_counts_${y}.csv`,
  `injuries/injuries_${y}.csv`,
  `depth_charts/depth_charts_${y}.csv`,
];

async function download(rel, { refresh }) {
  const dest = path.join(CACHE, rel);
  if (!refresh && fs.existsSync(dest) && fs.statSync(dest).size > 0) return "kept";
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(`${RELEASES}/${rel}`, { redirect: "follow" });
  if (res.status === 404) return "missing";
  if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest + ".part", buf);
  fs.renameSync(dest + ".part", dest);
  return `${(buf.length / 1e6).toFixed(1)} MB`;
}

async function main() {
  const last = Number(arg("--to", currentSeason()));
  const first = Number(arg("--from", 2013));
  const jobs = ALL_SEASONS.map((rel) => ({ rel, refresh: true }));
  for (let y = first; y <= last; y++) {
    for (const rel of PER_SEASON(y)) jobs.push({ rel, refresh: FORCE || y === currentSeason() });
    // The season in progress is left out: its baseline waits until it is complete.
    if (PBP && y < currentSeason()) jobs.push({ rel: `pbp/play_by_play_${y}.csv.gz`, refresh: FORCE });
  }
  // A start in 2013 rates players on 2010 to 2012, so those seasons' stats
  // (and the first season of snap counts, 2012) are needed too.
  for (let y = first - 3; y < first; y++) {
    jobs.push({ rel: `stats_player/stats_player_reg_${y}.csv`, refresh: FORCE });
    if (y >= 2012) jobs.push({ rel: `snap_counts/snap_counts_${y}.csv`, refresh: FORCE });
  }
  // The all-seasons files grow every week, so they are always refreshed;
  // finished seasons never change and are only fetched once.
  let missing = 0;
  for (let i = 0; i < jobs.length; i += 4) {
    const batch = jobs.slice(i, i + 4);
    const results = await Promise.all(batch.map((j) => download(j.rel, j).catch((e) => `error: ${e.message}`)));
    batch.forEach((j, k) => {
      if (results[k] === "missing" || String(results[k]).startsWith("error")) missing++;
      console.log(`${results[k].padEnd(10)} ${j.rel}`);
    });
  }
  if (missing) console.log(`\n${missing} file(s) not available yet; the rate and bundle steps skip them.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
