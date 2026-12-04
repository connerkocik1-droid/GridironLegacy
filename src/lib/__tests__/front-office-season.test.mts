/**
 * Front Office's season loop: the league's shape, the scheduling formula,
 * standings and tiebreakers, the playoff bracket, injuries, the offseason,
 * and saves. Real 2022 and 2023 results (fixtures/front-office-results.json)
 * check the schedule pairings, the tiebreakers and the bracket against what
 * really happened; a synthetic league checks that ten seasons play through
 * without a broken roster, and that a save picks up exactly where it stopped.
 */
import results from "./fixtures/front-office-results.json" with { type: "json" };
import type { BundleGame, BundlePlayer, SeasonBundle } from "../front-office/bundle";
import { seeded, gauss } from "../front-office/rng";
import { eraFor } from "../front-office/eras";
import { generateSchedule, seasonMatchups } from "../front-office/season/schedule";
import { Standings } from "../front-office/season/standings";
import { nextRound, roundWeek } from "../front-office/season/playoffs";
import { allTeams, codeIn, divisionOf, franchise, sameDivision } from "../front-office/season/teams";
import { drawInjuries, INJURY_MODEL } from "../front-office/sim/injuries";
import { isSeasonOver, newLeague, simUntil, simWeek, standingsOf, type ResultSource } from "../front-office/league/league";
import { advanceOffseason } from "../front-office/league/offseason";
import { simpleContract } from "../front-office/league/roster";
import type { LeagueState } from "../front-office/league/state";
import { compressSave, decompressSave, fromSave, toSave } from "../front-office/save/serialize";
import { POSITIONS, type Pos } from "../front-office/types";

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

type Row = [string, number, string, string, number, number];
const games = (season: string, type?: string) =>
  ((results.games as Record<string, Row[]>)[season]).filter((g) => !type || g[0] === type);
const finals = (season: string) => games(season, "REG").map((g) => ({ away: g[2], home: g[3], awayScore: g[4], homeScore: g[5] }));

// ------------------------------------------------------------ teams

eq("32 clubs in 2023", allTeams(2023).length, 32);
eq("Rams were STL in 2015 and LA in 2016", [codeIn("LA", 2015), codeIn("LA", 2016)], ["STL", "LA"]);
eq("Raiders were OAK in 2019 and LV in 2020", [codeIn("LV", 2019), codeIn("LV", 2020)], ["OAK", "LV"]);
eq("an old code keeps its division", divisionOf("SD"), { conf: "AFC", div: "West" });
eq("franchise maps old codes to today's", franchise("STL"), "LA");
ok("2016 has LA and SD", allTeams(2016).includes("LA") && allTeams(2016).includes("SD"));

// ------------------------------------------------------------ scheduling formula

const real22 = new Standings(allTeams(2022), finals("2022"), seeded(1));
const places22: Record<string, number> = {};
for (const order of Object.values(real22.divisions())) order.forEach((t, i) => { places22[t] = i + 1; });
const pairKey = (a: string, b: string) => [a, b].sort().join("-");
const count = (keys: string[]) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());
{
  const gen = count(seasonMatchups(2023, places22).map((g) => pairKey(g.home, g.away)));
  const real = count(games("2023", "REG").map((g) => pairKey(g[2], g[3])));
  let same = 0;
  for (const [k, n] of gen) same += Math.min(n, real.get(k) ?? 0);
  eq("the formula with 2022's finish gives every real 2023 pairing", same, 272);
}
for (const season of [2019, 2023, 2031]) {
  const places: Record<string, number> = {};
  allTeams(season).forEach((t, i) => { places[t] = (i % 4) + 1; });
  const sched = generateSchedule(season, places, seeded(season));
  const era = eraFor(season);
  const per = new Map<string, number[]>();
  const home = new Map<string, number>();
  for (const g of sched) {
    for (const t of [g.home, g.away]) per.set(t, [...(per.get(t) ?? []), g.week]);
    home.set(g.home, (home.get(g.home) ?? 0) + 1);
  }
  const weeks = era.regularSeasonGames + 1;
  ok(`${season}: every club plays ${era.regularSeasonGames} games`, [...per.values()].every((w) => w.length === era.regularSeasonGames));
  ok(`${season}: nobody plays twice in a week`, [...per.values()].every((w) => new Set(w).size === w.length));
  ok(`${season}: one bye each, between weeks 5 and 14`, [...per.values()].every((w) => {
    const bye = Array.from({ length: weeks }, (_, i) => i + 1).filter((x) => !w.includes(x));
    return bye.length === 1 && bye[0] >= 5 && bye[0] <= 14;
  }));
  ok(`${season}: the last week is all division games`, sched.filter((g) => g.week === weeks).every((g) => sameDivision(g.home, g.away)));
  const homes = [...home.values()];
  ok(`${season}: home games split evenly (8 or 9)`, homes.every((h) => h === 8 || h === 9) && homes.length === 32);
  ok(`${season}: division rivals meet home and away`, allTeams(season).every((t) => {
    const rivals = allTeams(season).filter((x) => x !== t && sameDivision(x, t));
    return rivals.every((r) => sched.some((g) => g.home === t && g.away === r) && sched.some((g) => g.home === r && g.away === t));
  }));
}

// ------------------------------------------------------------ tiebreakers on real seasons

eq("2022 AFC seeds", real22.seeds("AFC", 14), ["KC", "BUF", "CIN", "JAX", "LAC", "BAL", "MIA"]);
eq("2022 NFC seeds", real22.seeds("NFC", 14), ["PHI", "SF", "MIN", "TB", "DAL", "NYG", "SEA"]);
const real23 = new Standings(allTeams(2023), finals("2023"), seeded(1));
// 2023 needed the rule book: BUF over MIA (head-to-head), BUF over KC for the 2 seed,
// HOU over JAX and IND, TB over NO, DAL over PHI, and GB from a three-way tie with SEA and NO.
eq("2023 AFC seeds", real23.seeds("AFC", 14), ["BAL", "BUF", "KC", "HOU", "CLE", "MIA", "PIT"]);
eq("2023 NFC seeds", real23.seeds("NFC", 14), ["SF", "DAL", "DET", "TB", "PHI", "LA", "GB"]);
eq("2023 AFC East order", real23.divisions()["AFC East"], ["BUF", "MIA", "NYJ", "NE"]);
eq("2023 NFC South order", real23.divisions()["NFC South"], ["TB", "NO", "ATL", "CAR"]);
eq("a tie counts as half a win", (() => {
  const s = new Standings(["BUF", "MIA"], [{ home: "BUF", away: "MIA", homeScore: 20, awayScore: 20 }], seeded(1));
  return s.records.BUF.overall;
})(), { w: 0, l: 0, t: 1 });

// ------------------------------------------------------------ playoff bracket

{
  const seeds = { AFC: real23.seeds("AFC", 14), NFC: real23.seeds("NFC", 14) };
  const wc = nextRound(2023, seeds, [])!;
  eq("2023 wild-card games", wc.games.map((g) => `${g.away}@${g.home}`).sort(),
    games("2023", "WC").map((g) => `${g[2]}@${g[3]}`).sort());
  eq("12-team era gives two byes a conference", nextRound(2019, {
    AFC: ["BAL", "KC", "NE", "HOU", "BUF", "TEN"], NFC: ["SF", "GB", "NO", "PHI", "SEA", "MIN"],
  }, [])!.games.length, 4);
  eq("Super Bowl week follows an off week", roundWeek(2023, "SB"), 22);
}

// ------------------------------------------------------------ injuries

{
  const rng = seeded(3);
  const depth: Partial<Record<Pos, string[]>> = {};
  for (const pos of POSITIONS) depth[pos] = Array.from({ length: 5 }, (_, i) => `${pos}${i}`);
  let n = 0, starters = 0, long = 0;
  const N = 4000;
  for (let g = 0; g < N; g++) {
    for (const inj of drawInjuries(depth, rng)) {
      n++;
      if (inj.id.endsWith("0")) starters++;
      if (inj.weeks >= 8) long++;
    }
  }
  const expected = Object.values(INJURY_MODEL.positions).reduce((s, p) => s + p.perTeamGame, 0);
  ok(`injuries per team game near the real rate (${(n / N).toFixed(2)} vs ${expected.toFixed(2)})`, Math.abs(n / N - expected) < 0.08 * expected);
  ok("starters get hurt more than backups", starters > n / 5);
  ok("some injuries are long", long > 0 && long < n * 0.25);
}

// ------------------------------------------------------------ a synthetic league

const DEPTH: Array<[Pos, number]> = [
  ["QB", 2], ["RB", 4], ["WR", 7], ["TE", 3], ["OT", 4], ["IOL", 6], ["EDGE", 5], ["DT", 5],
  ["LB", 5], ["CB", 6], ["S", 4], ["K", 1], ["P", 1],
];

function syntheticBundle(season: number, schedule: BundleGame[], seed: number): SeasonBundle {
  const rng = seeded(seed);
  const players: BundlePlayer[] = [];
  let id = 0;
  const make = (team: string | null, pos: Pos, ovr: number): BundlePlayer => {
    const age = 22 + Math.floor(rng() * 10);
    const years = 1 + Math.floor(rng() * 4);
    const first = season - Math.floor(rng() * years);
    return {
      id: `T-${id++}`, name: `Player ${id}`, pos, born: `${season - age}-03-01`, team,
      status: team ? "ACT" : "FA", ovr, pot: Math.max(ovr, Math.min(99, ovr + Math.round(rng() * 8))),
      confidence: 1, attrs: {}, archetype: "", exp: Math.max(0, age - 22), pick: null, draftYear: null, college: null,
      contract: team ? simpleContract(first, years, 900 + Math.round(rng() * 4000)) : null, capHitActual: null,
    };
  };
  const teams = allTeams(season);
  for (const t of teams) {
    const quality = 64 + gauss(rng) * 4;
    for (const [pos, n] of DEPTH) {
      for (let i = 0; i < n; i++) {
        players.push(make(t, pos, Math.round(Math.max(45, Math.min(95, quality + 8 - i * 4 + gauss(rng) * 3)))));
      }
    }
  }
  for (let i = 0; i < 400; i++) players.push(make(null, POSITIONS[i % POSITIONS.length], 50 + Math.round(rng() * 12)));
  return {
    version: 1, season, week: 1, builtAt: "test", sources: [], notes: [],
    teams: teams.map((abbr) => ({ abbr, headCoach: null })), players, schedule,
  };
}

const bundleGames = (season: string): BundleGame[] => games(season).map((g) => ({
  id: `${season}_${g[1]}_${g[2]}_${g[3]}`, week: g[1], type: g[0] as BundleGame["type"], date: "",
  away: g[2], home: g[3], awayScore: null, homeScore: null, roof: null, surface: null, temp: null, wind: null,
}));

{
  const league = newLeague(syntheticBundle(2023, bundleGames("2023"), 11), { team: "DET", difficulty: "pro", seed: 5 });
  ok("53 players on every roster", Object.keys(league.teams).every((t) =>
    Object.values(league.players).filter((p) => p.team === t && p.status === "ACT").length === 53));
  ok("the bundle's playoff games are left out", league.schedule.every((g) => g.type === "REG"));

  // Replay the real 2023 season, playoffs included.
  const real = new Map(games("2023").map((g) => [`${g[0]}|${g[2]}|${g[3]}`, { awayScore: g[4], homeScore: g[5], overtime: false }]));
  const replay: ResultSource = (g) => real.get(`${g.type}|${g.away}|${g.home}`) ?? null;
  simUntil(league, (s) => s.phase !== "regular", replay);
  eq("replayed 2023 seeds the real AFC field", league.seeds?.AFC, ["BAL", "BUF", "KC", "HOU", "CLE", "MIA", "PIT"]);
  eq("replayed 2023 seeds the real NFC field", league.seeds?.NFC, ["SF", "DAL", "DET", "TB", "PHI", "LA", "GB"]);
  simUntil(league, isSeasonOver, replay);
  const playoffGames = league.schedule.filter((g) => g.type !== "REG");
  eq("every real 2023 playoff game is set in the bracket", playoffGames.map((g) => `${g.type} ${[g.away, g.home].sort().join("-")}`).sort(),
    games("2023").filter((g) => g[0] !== "REG").map((g) => `${g[0]} ${[g[2], g[3]].sort().join("-")}`).sort());
  eq("the replayed champion", league.history[0]?.champion, "KC");
  eq("and the runner-up", league.history[0]?.runnerUp, "SF");
}

function checkLeague(s: LeagueState, label: string) {
  const size = eraFor(s.season).activeRoster;
  const teams = Object.keys(s.teams);
  ok(`${label}: 32 clubs`, teams.length === 32);
  const sizes = teams.map((t) => Object.values(s.players).filter((p) => p.team === t && p.status === "ACT").length);
  ok(`${label}: every club at ${size} active (${Math.min(...sizes)} to ${Math.max(...sizes)})`, sizes.every((n) => n === size));
  ok(`${label}: every club has a QB, K and P`, teams.every((t) => (["QB", "K", "P"] as Pos[]).every((pos) =>
    Object.values(s.players).some((p) => p.team === t && p.status === "ACT" && p.pos === pos))));
  ok(`${label}: ratings in range`, Object.values(s.players).every((p) => p.ovr >= 40 && p.ovr <= 99 && p.pot >= p.ovr));
  ok(`${label}: rostered players have contracts running this season`, Object.values(s.players)
    .filter((p) => p.team).every((p) => p.contract && p.contract.years.some((y) => y.season === s.season)));
  eq(`${label}: full schedule`, s.schedule.length, (32 * eraFor(s.season).regularSeasonGames) / 2);
}

{
  // Ten seasons from 2019: the Raiders move to Las Vegas on the way.
  const places: Record<string, number> = {};
  allTeams(2019).forEach((t, i) => { places[t] = (i % 4) + 1; });
  const sched: BundleGame[] = generateSchedule(2019, places, seeded(9)).map((g) => ({
    id: g.id, week: g.week, type: "REG", date: "", away: g.away, home: g.home, awayScore: null, homeScore: null,
    roof: null, surface: null, temp: null, wind: null,
  }));
  const league = newLeague(syntheticBundle(2019, sched, 21), { team: "OAK", difficulty: "pro", seed: 8 });
  checkLeague(league, "2019 start");
  const t0 = Date.now();
  let injuries = 0, ir = 0;
  for (let y = 0; y < 10; y++) {
    simUntil(league, isSeasonOver);
    injuries += league.events.filter((e) => e.kind === "injury" && e.season === league.season).length;
    ir += league.events.filter((e) => e.kind === "ir" && e.season === league.season).length;
    const h = league.history[league.history.length - 1];
    ok(`${h.season}: a champion is crowned`, !!h.champion && h.playoffs.length === (eraFor(h.season).playoffTeams === 14 ? 13 : 11));
    advanceOffseason(league);
    checkLeague(league, `${league.season} start`);
  }
  const ms = Date.now() - t0;
  ok(`ten seasons in ${ms} ms (under 20 s)`, ms < 20000);
  eq("the save follows the Raiders to Las Vegas", [league.userTeam, !!league.teams.OAK], ["LV", false]);
  ok(`injuries happen (${injuries}) and some go to injured reserve (${ir})`, injuries > 1500 && ir > 50);
  eq("a full draft class comes in every year", Object.values(league.players).filter((p) => p.draftYear === league.season).length, 224);
  const careers = Object.values(league.careers);
  ok("careers are kept", careers.length > 1500 && careers.some((c) => c.length >= 8));
  const save = toSave(league, "test");
  ok(`a ten-season save stays small (${Math.round(save.length / 1024)} KB raw)`, save.length < 8_000_000);
}

// ------------------------------------------------------------ saves

{
  const a = newLeague(syntheticBundle(2023, bundleGames("2023"), 31), { team: "KC", difficulty: "legend", seed: 77 });
  for (let w = 0; w < 6; w++) simWeek(a);
  const text = toSave(a, "2026-12-04T00:00:00Z");
  const b = fromSave(text);
  eq("a save loads back to the same league", toSave(b, "2026-12-04T00:00:00Z"), text);
  simUntil(a, isSeasonOver);
  simUntil(b, isSeasonOver);
  eq("a loaded save plays on exactly as the original", toSave(b, "x"), toSave(a, "x"));
  advanceOffseason(a); advanceOffseason(b);
  eq("…through the offseason too", toSave(b, "x"), toSave(a, "x"));
  const packed = await compressSave(text);
  ok(`compression shrinks a save (${Math.round(packed.length / 1024)} KB)`, packed.length < text.length / 4);
  eq("and unpacks to the same text", await decompressSave(packed), text);
  let refused = false;
  try { fromSave(JSON.stringify({ format: "front-office-save", engineVersion: 999, savedAt: "", state: a })); } catch { refused = true; }
  ok("a save from a newer engine is refused", refused);
  const c = newLeague(syntheticBundle(2023, bundleGames("2023"), 31), { team: "KC", difficulty: "legend", seed: 77 });
  const d = newLeague(syntheticBundle(2023, bundleGames("2023"), 31), { team: "KC", difficulty: "legend", seed: 78 });
  simUntil(c, isSeasonOver); simUntil(d, isSeasonOver);
  ok("a different seed plays a different season", JSON.stringify(standingsOf(c).records) !== JSON.stringify(standingsOf(d).records));
}

console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
