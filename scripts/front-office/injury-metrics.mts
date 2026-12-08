/**
 * Fit the season loop's injury model from nflverse injury reports and weekly
 * rosters, and write src/lib/front-office/sim/injury-data.json.
 *
 *   node scripts/front-office/fetch.mjs        (injuries and weekly rosters are in the default set)
 *   npx tsx scripts/front-office/injury-metrics.mts
 *
 * A player is out in a week when the report lists him Out or Doubtful, or
 * the weekly roster has him on a reserve list (injured reserve, PUP). A new
 * injury is a week out after a week he was available on the same club, and
 * it lasts as long as the weeks out run on. The model keeps, per position:
 *  - new injuries per team game (spread over the position's players in the
 *    sim by playing time);
 *  - weeks missed, as quantiles, from injuries that began by week 9 so the
 *    season's end cuts few of them short. An injury still running at the
 *    season's end counts as season-ending.
 * Derived numbers only, so the file is committed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readCsv } from "./csv.mts";
import { mapPos } from "./build.mts";
import { quantiles } from "../../src/lib/front-office/sim/models.ts";
import { POSITIONS, type Pos } from "../../src/lib/front-office/types.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(ROOT, ".cache/front-office");
const OUT = path.join(ROOT, "src/lib/front-office/sim/injury-data.json");
const SEASONS = Array.from({ length: 10 }, (_, i) => 2015 + i);
const ALIAS: Record<string, string> = { ARZ: "ARI", BLT: "BAL", CLV: "CLE", HST: "HOU", SL: "STL", LAR: "LA" };
const team = (t: string) => ALIAS[t] ?? t;
/** Weeks a season-ending injury is counted as: it heals over the offseason. */
const SEASON_ENDING = 20;

const spells: Record<Pos, number> = Object.fromEntries(POSITIONS.map((p) => [p, 0])) as Record<Pos, number>;
const lengths: Record<Pos, number[]> = Object.fromEntries(POSITIONS.map((p) => [p, []])) as Record<Pos, number[]>;
let teamGames = 0;

for (const season of SEASONS) {
  const roster = readCsv(path.join(CACHE, `weekly_rosters/roster_weekly_${season}.csv`)).filter((r) => r.game_type === "REG");
  const reports = readCsv(path.join(CACHE, `injuries/injuries_${season}.csv`)).filter((r) => r.game_type === "REG");
  if (!roster.length || !reports.length) { console.log(`${season}: missing files, skipped`); continue; }
  const lastWeek = Math.max(...roster.map((r) => Number(r.week)));
  const out = new Set<string>();
  for (const r of reports) {
    if (r.report_status === "Out" || r.report_status === "Doubtful") out.add(`${r.gsis_id}|${r.week}`);
  }
  // gsis -> week -> {status, team, pos}
  const weeks = new Map<string, Map<number, { status: string; team: string; pos: Pos | null }>>();
  for (const r of roster) {
    if (!r.gsis_id) continue;
    if (!weeks.has(r.gsis_id)) weeks.set(r.gsis_id, new Map());
    weeks.get(r.gsis_id)!.set(Number(r.week), {
      status: r.status, team: team(r.team), pos: mapPos(r.position, r.depth_chart_position, ""),
    });
  }
  const isOut = (g: string, w: number) => {
    const e = weeks.get(g)?.get(w);
    if (!e) return false;
    return e.status === "RES" || e.status === "PUP" || (e.status === "ACT" && out.has(`${g}|${w}`));
  };
  const available = (g: string, w: number) => {
    const e = weeks.get(g)?.get(w);
    return !!e && e.status === "ACT" && !out.has(`${g}|${w}`);
  };
  for (const [g, byWeek] of weeks) {
    for (let w = 2; w <= lastWeek; w++) {
      const now = byWeek.get(w), before = byWeek.get(w - 1);
      if (!now || !before || now.team !== before.team || !now.pos) continue;
      if (!available(g, w - 1) || !isOut(g, w)) continue;
      spells[now.pos]++;
      if (w > 9) continue;
      let len = 0, ended = false;
      for (let k = w; k <= lastWeek; k++) {
        const e = byWeek.get(k);
        if (!e || e.status === "CUT" || e.team !== now.team) { ended = true; break; }
        if (!isOut(g, k)) { ended = true; break; }
        len++;
      }
      lengths[now.pos].push(ended ? len : SEASON_ENDING);
    }
  }
  // Team games in weeks 1 to lastWeek - 1 (an injury in week w shows as out in week w + 1).
  const games = readCsv(path.join(CACHE, "schedules/games.csv"))
    .filter((r) => Number(r.season) === season && r.game_type === "REG" && Number(r.week) < lastWeek);
  teamGames += games.length * 2;
  console.log(`${season}: ${games.length * 2} team games`);
}

const data = {
  note: "Built by scripts/front-office/injury-metrics.mts from nflverse injury reports and weekly rosters, 2015 to 2024.",
  seasonEndingWeeks: SEASON_ENDING,
  positions: Object.fromEntries(POSITIONS.map((p) => [p, {
    perTeamGame: Math.round((spells[p] / teamGames) * 10000) / 10000,
    weeks: quantiles(lengths[p]),
    seasonEnding: Math.round((lengths[p].filter((x) => x === SEASON_ENDING).length / Math.max(1, lengths[p].length)) * 1000) / 1000,
  }])),
};
fs.writeFileSync(OUT, JSON.stringify(data, null, 1) + "\n");
for (const p of POSITIONS) {
  const d = data.positions[p];
  console.log(`${p.padEnd(5)} ${d.perTeamGame.toFixed(3)} per team game, median ${d.weeks[13]} weeks, ${(d.seasonEnding * 100).toFixed(0)}% season-ending (${lengths[p].length} spells)`);
}
