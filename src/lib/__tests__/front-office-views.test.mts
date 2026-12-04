/**
 * Front Office's screens read the league through small views
 * (league/views.ts); this checks what they say against the state, that a
 * depth chart set by hand is the one the game dresses, that reading a view
 * never moves the save's random stream, that the views stay small enough to
 * send across to the screens every week, and where season files come from.
 */
import { gzipSync } from "node:zlib";
import { bundleGames, syntheticBundle } from "./fixtures/front-office-league.mts";
import { isSeasonOver, lineupFor, newLeague, simUntil, simWeek } from "../front-office/league/league";
import { advanceOffseason } from "../front-office/league/offseason";
import { setDepth } from "../front-office/league/roster";
import { homeView, leagueView, rosterView, saveMeta, teamsView, whenLabel } from "../front-office/league/views";
import { nickname, teamName } from "../front-office/season/teams";
import { parseBundle, seasonsBase } from "../front-office/seasons";

let failed = 0;
const ok = (label: string, got: boolean) => {
  console.log(`${got ? "PASS" : "FAIL"}  ${label}`);
  if (!got) failed++;
};
const eq = (label: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!pass) failed++;
};
const kb = (x: unknown) => JSON.stringify(x).length / 1024;

// ------------------------------------------------------------ names

eq("Washington before 2020", teamName("WAS", 2019), "Washington Redskins");
eq("Washington in 2021", teamName("WAS", 2021), "Washington Football Team");
eq("Washington from 2022", teamName("WAS", 2023), "Washington Commanders");
eq("the Raiders in Oakland", teamName("OAK", 2019), "Oakland Raiders");
eq("the Raiders in Las Vegas", teamName("LV", 2020), "Las Vegas Raiders");
eq("a code from before a move reads as the old city", teamName("LV", 2018), "Oakland Raiders");
eq("the Rams in St. Louis", teamName("STL", 2015), "St. Louis Rams");
eq("a nickname", nickname("KC", 2023), "Chiefs");
eq("Washington's nickname in 2021", nickname("WAS", 2021), "Washington");

// ------------------------------------------------------------ a new league

const league = newLeague(syntheticBundle(2023, bundleGames("2023"), 11), { team: "DET", difficulty: "pro", seed: 5 });
{
  const meta = saveMeta(league);
  eq("a new league starts at week 1", meta.label, "Week 1, 2023");
  eq("with no record", meta.record, "0-0");
  eq("the user's club by name", meta.teamName, "Detroit Lions");
  eq("32 clubs in the picker", teamsView(league).length, 32);

  const rngBefore = JSON.stringify(league.rng);
  const home = homeView(league);
  ok("next game is set before kickoff", !!home.next && home.next.week === 1);
  ok("no last game yet", home.last === null);
  eq("the division has four clubs", home.division.rows.length, 4);
  ok("the user's club is in its division table", home.division.rows.some((r) => r.abbr === "DET"));
  eq("the division is named", home.division.name, "NFC North");
  ok("cap space is a number of thousands", Number.isFinite(home.cap.space) && home.cap.cap > 100_000);
  ok("no leaders before a game", home.leaders.length === 0);
  ok("the playoff field is not set yet", home.inPlayoffs === null && !home.eliminated);

  const roster = rosterView(league);
  eq("53 active", roster.counts.active, 53);
  eq("every active player is on the chart", Object.values(roster.depth).reduce((s, d) => s + d.length, 0), 53);
  eq("one starting quarterback", roster.players.filter((p) => p.pos === "QB" && p.starter).length, 1);
  ok("the chart starts with the best player at each position", Object.entries(roster.depth).every(([, ids]) =>
    ids.every((id, i) => i === 0 || league.players[ids[i - 1]].ovr >= league.players[id].ovr)));
  ok("contracts show years left", roster.players.every((p) => p.capHit === 0 || p.years >= 1));
  ok("nothing set by hand yet", roster.custom.length === 0);
  ok("another club's roster can be read", rosterView(league, "GB").team === "GB" && !rosterView(league, "GB").isUser);
  eq("reading views does not move the random stream", JSON.stringify(league.rng), rngBefore);

  // The depth chart by hand.
  const [qb1, qb2] = roster.depth.QB;
  setDepth(league, "DET", "QB", [qb2, qb1, "nobody", qb2]);
  const after = rosterView(league);
  eq("the backup moved to the top", after.depth.QB, [qb2, qb1]);
  eq("the order is kept without the unknown id or the repeat", league.teams.DET.depth.QB, [qb2, qb1]);
  ok("the position shows as set by hand", after.custom.includes("QB"));
  eq("the game starts the quarterback the chart says", lineupFor(league, "DET").qb, qb2);
  setDepth(league, "DET", "QB", []);
  ok("an empty order goes back to by-overall", !league.teams.DET.depth.QB && lineupFor(league, "DET").qb === qb1);
  setDepth(league, "DET", "QB", [rosterView(league, "GB").depth.QB[0]]);
  ok("another club's player cannot go on the chart", !league.teams.DET.depth.QB);
}

// ------------------------------------------------------------ during the season

{
  for (let i = 0; i < 6; i++) simWeek(league);
  const home = homeView(league);
  ok("a last game after six weeks", !!home.last && home.last.us >= 0 && (home.last.won === null || typeof home.last.won === "boolean"));
  const m = saveMeta(league);
  const [w, l, t = 0] = m.record.split("-").map(Number);
  const played = league.schedule.filter((g) => g.result && (g.home === "DET" || g.away === "DET")).length;
  eq("the record counts every game played", w + l + t, played);
  eq("the week moves on", m.label, "Week 7, 2023");
  ok("team leaders appear", home.leaders.some((x) => x.pos === "QB"));
  ok("news is newest first", home.news.length > 0 && home.news.every((e, i) => i === 0 || e.week <= home.news[i - 1].week));

  const lv = leagueView(league);
  eq("eight divisions", lv.conferences.flatMap((c) => c.divisions).length, 8);
  const rows = lv.conferences.flatMap((c) => c.divisions.flatMap((d) => d.rows));
  eq("wins and losses balance across the league", rows.reduce((s, r) => s + r.w, 0), rows.reduce((s, r) => s + r.l, 0));
  eq("sixteen clubs in each conference's race", [lv.race.AFC.length, lv.race.NFC.length], [16, 16]);
  eq("seven in position in each conference", lv.race.AFC.filter((r) => r.seed).length, 7);
  eq("the week shown is the last one played", lv.week.label, "Week 6");
  ok("every game shown has a score", lv.week.games.every((g) => g.homeScore != null));
  ok("league leaders are sorted", lv.leaders.every((l) => l.rows.every((r, i) => i === 0 || r.value <= l.rows[i - 1].value)));
  ok("no bracket in the regular season", lv.bracket.length === 0);
  ok("the views stay small", kb(home) < 20 && kb(lv) < 60 && kb(rosterView(league)) < 40);
  console.log(`      sizes: home ${kb(home).toFixed(1)} KB, league ${kb(lv).toFixed(1)} KB, roster ${kb(rosterView(league)).toFixed(1)} KB`);
}

// ------------------------------------------------------------ the playoffs and after

{
  simUntil(league, (s) => s.phase !== "regular");
  ok("the playoff label names the round", whenLabel(league) === "Wild Card round, 2023");
  const home = homeView(league);
  ok("the user's club is either in or out", home.inPlayoffs === true || (home.inPlayoffs === false && home.eliminated));
  const lv = leagueView(league);
  eq("six wild-card games in the bracket", lv.bracket.filter((g) => g.type === "WC").length, 6);
  ok("seeds show in the standings", lv.conferences.flatMap((c) => c.divisions.flatMap((d) => d.rows)).filter((r) => r.seed).length === 14);

  simUntil(league, isSeasonOver);
  const done = leagueView(league);
  eq("the whole bracket is kept", done.bracket.length, 13);
  eq("the season is in the history", done.history.map((h) => h.season), [2023]);
  ok("the champion is named", !!done.history[0].champion && !!homeView(league).lastChampion);
  eq("the offseason label", saveMeta(league).label, "2023 offseason");
  ok("the user's record is in the history", done.history[0].userRecord === saveMeta(league).record);

  advanceOffseason(league);
  eq("the next season opens at week 1", saveMeta(league).label, "Week 1, 2024");
  eq("its record starts over", saveMeta(league).record, "0-0");
  ok("the champion note is gone once the season starts", homeView(league).lastChampion === null);
  eq("the history keeps last season", leagueView(league).history.length, 1);
  ok("rookies show on the roster", rosterView(league).players.some((p) => p.exp === 0));
}

// ------------------------------------------------------------ where seasons come from

eq("a seasons URL wins", seasonsBase({ seasons: "https://files.example/fo/", supabase: "https://x.supabase.co" }), "https://files.example/fo");
eq("otherwise the public bucket", seasonsBase({ supabase: "https://x.supabase.co/" }), "https://x.supabase.co/storage/v1/object/public/front-office-seasons");
eq("nothing set", seasonsBase({}), null);

{
  const b = syntheticBundle(2019, [], 3);
  const text = JSON.stringify(b);
  const plain = await parseBundle(new TextEncoder().encode(text));
  const zipped = await parseBundle(new Uint8Array(gzipSync(text)));
  ok("a bundle reads whether or not it is gzipped", plain.season === 2019 && zipped.players.length === b.players.length);
  let refused = false;
  try { await parseBundle(new TextEncoder().encode(JSON.stringify({ hello: 1 }))); } catch { refused = true; }
  ok("a file that is not a season is refused", refused);
}

console.log(failed ? `\n${failed} failed` : "\nall passed");
if (failed) process.exit(1);
