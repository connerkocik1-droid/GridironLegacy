/**
 * Front Office's starting data: the season rules, ratings built from real
 * production, and the season bundles a new save loads. The real bundles are
 * built offline from public data, so these checks use small synthetic
 * seasons and a fixture bundle that exercise the same code.
 */
import {
  archetype, POSITION_SPECS, rateSeasonAttributes, startingAttributes, startingOverall, type AttrInputs,
} from "../front-office/attributes";
import { checkBundle, BUNDLE_VERSION, type BundlePlayer, type SeasonBundle } from "../front-office/bundle";
import { capHit, type Contract } from "../front-office/contracts";
import { eraFor, FIRST_ERA } from "../front-office/eras";
import {
  draftEligible, espnCollegeUrl, estimatedBirth, levelOf, mapCollegePos, mergeStats, parseByAthlete, parseRoster,
  parseTeamGroups, parseTeams, prospectsFor, regionOf, toSeasonLine,
} from "../front-office/college-espn";
import { rateClass } from "../front-office/scouting";
import { mapPos, rosterAt } from "../../../scripts/front-office/build.mts";
import { defenseDoc, passingDoc, rosterDoc, teamsDoc, tulaneTeamDoc } from "./fixtures/espn-college.mts";
import { parseCsv } from "../../../scripts/front-office/csv.mts";
import type { Pos } from "../front-office/types";

let failed = 0;
const ok = (label: string, got: boolean) => {
  console.log(`${got ? "PASS" : "FAIL"}  ${label}`);
  if (!got) failed++;
};
const eq = (label: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : ` — got ${JSON.stringify(got)}`}`);
  if (!pass) failed++;
};

// ---------------------------------------------------------------- eras

{
  eq("2013 plays 16 games, 2021 plays 17", [eraFor(2013).regularSeasonGames, eraFor(2021).regularSeasonGames], [16, 17]);
  eq("the playoffs grow to 14 teams in 2020", [eraFor(2019).playoffTeams, eraFor(2020).playoffTeams], [12, 14]);
  eq("no preseason in 2020", eraFor(2020).preseasonGames, 0);
  eq("the trade deadline moves a week later in 2022", [eraFor(2021).tradeDeadlineAfterWeek, eraFor(2022).tradeDeadlineAfterWeek], [8, 9]);
  eq("kickoffs: classic, then fair catch, then dynamic", [eraFor(2022).kickoff, eraFor(2023).kickoff, eraFor(2024).kickoff], ["classic", "fair-catch-25", "dynamic"]);
  eq("the extra point moves back in 2015", [eraFor(2014).patLine, eraFor(2015).patLine], [2, 15]);
  eq("both teams possess in regular-season overtime from 2025", [eraFor(2024).overtime.regularBothPossess, eraFor(2025).overtime.regularBothPossess], [false, true]);
  eq("seasons before 2013 use 2013's rules", eraFor(2005).season, FIRST_ERA);
  let rising = true;
  for (let s = 2014; s <= 2026; s++) if (eraFor(s).minimumSalary[0] < eraFor(s - 1).minimumSalary[0]) rising = false;
  ok("the rookie minimum never falls", rising);
  ok("minimum salaries rise with service time", eraFor(2024).minimumSalary.every((m, i, a) => i === 0 || m >= a[i - 1]));
  ok("rules past the last listed season carry forward", eraFor(2031).regularSeasonGames === 17 && eraFor(2031).minimumSalary[0] > eraFor(2026).minimumSalary[0]);
}

// ---------------------------------------------------------------- ratings

/** A league of quarterbacks whose efficiency rises with their index. */
const qbSeason = (n: number) =>
  Array.from({ length: n }, (_, i): { id: string; pos: Pos; x: AttrInputs } => ({
    id: `qb${i}`,
    pos: "QB",
    x: {
      gp: 16, att: 500, cmp: 300 + 4 * i, passYds: 3500 + 60 * i, passTd: 18 + i, int: 16 - Math.floor(i / 3),
      sacks: 40 - i, sackYds: 250, passEpa: -40 + 8 * i, cpoe: -4 + 0.4 * i, passAir: 3800, pass20: 40 + i,
      rushYds: 100, rushTd: 1, snapShare: 0.9,
    },
  }));

{
  const r = rateSeasonAttributes([...qbSeason(30), { id: "cameo", pos: "QB", x: { gp: 2, att: 30 } }]);
  const best = r.get("qb29")!, worst = r.get("qb0")!;
  ok("the most efficient passer rates highest", (best.observed ?? 0) > 90 && (best.observed ?? 0) > (worst.observed ?? 99));
  ok("the least efficient passer rates lowest", (worst.observed ?? 99) < 55);
  eq("a two-game cameo is not ranked", r.get("cameo")!.observed, null);
  ok("attributes sit between 40 and 99", [...r.values()].every((s) => Object.values(s.attrs).every((v) => v == null || (v >= 40 && v <= 99))));
  ok("accuracy follows completion over expected", (best.attrs.accuracy ?? 0) > (worst.attrs.accuracy ?? 99));

  const ranked = [...r.values()].map((s) => s.observed).filter((v): v is number => v != null);
  ok("ranks only within a position", ranked.length === 30);

  // Kickers: the worst of a league of starters is still a capable kicker.
  const ks = Array.from({ length: 32 }, (_, i): { id: string; pos: Pos; x: AttrInputs } => ({
    id: `k${i}`, pos: "K", x: { gp: 16, fgAtt: 30, fgMade: 22 + Math.floor(i / 4), fgLong: 50 + (i % 8), fg50Made: i % 6, xpAtt: 40, xpMade: 38 + (i % 3) },
  }));
  const kr = rateSeasonAttributes(ks);
  const kWorst = Math.min(...[...kr.values()].map((s) => s.observed ?? 99));
  ok(`the worst starting kicker still rates above 60 (got ${kWorst})`, kWorst >= 60);
  ok("every position has attributes", (Object.keys(POSITION_SPECS) as Pos[]).every((p) => POSITION_SPECS[p].attrs.length >= 2));
}

{
  const great = { observed: 97, gp: 17, attrs: { accuracy: 95 } };
  const breakout = startingOverall({ seasons: [great, { observed: 62, gp: 1, attrs: {} }, undefined], pick: 10, exp: 2 });
  ok(`one full great season is believed (got ${breakout.ovr})`, breakout.ovr >= 94);
  const rookie = startingOverall({ seasons: [], pick: 1, exp: 0 });
  const late = startingOverall({ seasons: [], pick: 220, exp: 0 });
  ok("a rookie rests on his draft slot", rookie.ovr > late.ovr && rookie.confidence === 0);
  const unknownVet = startingOverall({ seasons: [], pick: 5, exp: 6 });
  ok("a veteran with no record is a backup", unknownVet.ovr <= 62);
  const unknownStarter = startingOverall({ seasons: [], pick: 40, exp: 6, starter: true });
  ok(`a starting lineman with no record starts above a backup (got ${unknownStarter.ovr})`, unknownStarter.ovr > unknownVet.ovr && unknownStarter.ovr <= 80);
  const kicker = startingOverall({ seasons: [], pick: null, exp: 0, pos: "K" });
  ok("an undrafted kicker is not rated like an undrafted lineman", kicker.ovr >= 64);
  const steady = startingOverall({ seasons: [great, great, great], pick: 100, exp: 8 });
  ok("three great seasons give full confidence", steady.confidence === 1 && steady.ovr === 97);

  const attrs = startingAttributes("QB", { seasons: [great], exp: 4 }, 90);
  ok("starting attributes cover the whole position", POSITION_SPECS.QB.attrs.every((a) => typeof attrs[a.key] === "number"));
  ok("every archetype has a name", (Object.keys(POSITION_SPECS) as Pos[]).every((p) => archetype(p, {}).length > 0));
  eq("a rushing quarterback is a dual threat", archetype("QB", { mobility: 90, accuracy: 70, arm: 70, decision: 70, pocket: 60 }), "Dual Threat");
}

// ---------------------------------------------------------------- roster files

{
  eq("a 3-4 end listed on the line is interior when PFF says so", mapPos("DL", "DE", "DI"), "DT");
  eq("an outside linebacker who rushes is an edge", mapPos("LB", "OLB", "ED"), "EDGE");
  eq("the season roster wins over a later move to safety", mapPos("DB", "CB", "S"), "CB");
  eq("a lineman listed at guard that season is interior", mapPos("OL", "G", "T"), "IOL");
  eq("long snappers are not rated", mapPos("LS", "", ""), null);

  const row = (team: string, week: number, id: string, status = "ACT") =>
    ({ team, week: String(week), gsis_id: id, status, game_type: "REG", position: "QB", depth_chart_position: "QB" });
  // KC has a bye in week 2; NYJ lists 60 actives in week 1, ten of them gone by week 4.
  const rows = [
    ...Array.from({ length: 50 }, (_, i) => row("KC", 1, `kc${i}`)),
    ...Array.from({ length: 50 }, (_, i) => row("KC", 3, `kc${i}`)),
    ...Array.from({ length: 60 }, (_, i) => row("NYJ", 1, `nyj${i}`)),
    ...[2, 3, 4].flatMap((w) => Array.from({ length: 50 }, (_, i) => row("NYJ", w, `nyj${i}`))),
  ];
  const wk2 = rosterAt(rows, 2019, 2);
  eq("a team on a bye takes its next week's roster", wk2.filter((r) => r.team === "KC").length, 50);
  const wk1 = rosterAt(rows, 2019, 1);
  eq("camp bodies listed as active in week 1 are dropped", wk1.filter((r) => r.team === "NYJ").length, 50);

  const csv = parseCsv('a,b,c\n1,"x, y",3\n4,"say ""hi""",6\n');
  eq("quoted commas and quotes parse", csv.map((r) => r.b), ["x, y", 'say "hi"']);
}

// ---------------------------------------------------------------- bundles

const deal = (season: number, base: number): Contract => ({ signed: season, years: [{ season, base, guaranteed: 0 }], bonuses: [] });

function fixtureBundle(): SeasonBundle {
  const season = 2019;
  const teams = Array.from({ length: 32 }, (_, i) => ({ abbr: `T${String(i).padStart(2, "0")}`, headCoach: `Coach ${i}` }));
  const players: BundlePlayer[] = [];
  for (const t of teams) {
    for (let j = 0; j < 53; j++) {
      const pos: Pos = j < 3 ? "QB" : (["RB", "WR", "TE", "OT", "IOL", "EDGE", "DT", "LB", "CB", "S"] as Pos[])[j % 10];
      const c = deal(season, 1000 + j * 50);
      players.push({
        id: `${t.abbr}-${j}`, name: `Player ${t.abbr} ${j}`, pos, born: "1994-05-01", team: t.abbr, status: "ACT",
        ovr: 60 + (j % 30), pot: 65 + (j % 30), confidence: 0.8, attrs: {}, archetype: "Balanced", exp: 3,
        pick: null, draftYear: null, college: null, contract: c, capHitActual: capHit(c, season),
      });
    }
  }
  const schedule = [];
  for (let w = 1; w <= 16; w++) {
    for (let g = 0; g < 16; g++) {
      schedule.push({
        id: `${season}_${w}_${g}`, week: w, type: "REG" as const, date: "2019-09-08",
        away: teams[(g + w) % 32].abbr, home: teams[(g + w + 16) % 32].abbr,
        awayScore: null, homeScore: null, roof: null, surface: null, temp: null, wind: null,
      });
    }
  }
  return { version: BUNDLE_VERSION, season, week: 1, builtAt: "2026-12-03T00:00:00Z", sources: [], teams, players, schedule, notes: [] };
}

{
  const b = fixtureBundle();
  eq("a sound bundle has no errors", checkBundle(b).filter((i) => i.level === "error").map((i) => i.message), []);

  const dup = fixtureBundle();
  dup.players.push({ ...dup.players[0] });
  ok("a duplicate player is an error", checkBundle(dup).some((i) => i.level === "error" && /appears twice/.test(i.message)));

  const noQb = fixtureBundle();
  for (const p of noQb.players) if (p.team === "T05" && p.pos === "QB") p.pos = "WR";
  ok("a team with no quarterback is an error", checkBundle(noQb).some((i) => i.level === "error" && /T05: no quarterback/.test(i.message)));

  const wrongCap = fixtureBundle();
  wrongCap.players[10].capHitActual = (wrongCap.players[10].capHitActual ?? 0) + 900;
  ok("a cap hit that misses the record is an error", checkBundle(wrongCap).some((i) => i.level === "error" && /does not match/.test(i.message)));

  const badPot = fixtureBundle();
  badPot.players[3].pot = badPot.players[3].ovr - 5;
  ok("potential below overall is an error", checkBundle(badPot).some((i) => i.level === "error" && /potential/.test(i.message)));

  const oneShort = fixtureBundle();
  oneShort.schedule.pop();
  const short = checkBundle(oneShort).find((i) => /regular-season games/.test(i.message));
  eq("one missing game is a warning, like 2022's cancelled game", short?.level, "warn");
  const manyShort = fixtureBundle();
  manyShort.schedule.splice(0, 10);
  ok("several missing games is an error", checkBundle(manyShort).some((i) => i.level === "error" && /regular-season games/.test(i.message)));

  const elevated = fixtureBundle();
  elevated.season = 2021;
  for (let w = 17, g = 0; g < 16; g++) {
    elevated.schedule.push({ ...elevated.schedule[g], id: `x${g}`, week: w });
  }
  const t = elevated.players.filter((p) => p.team === "T00");
  elevated.players.push({ ...t[5], id: "elev1" }, { ...t[6], id: "elev2" });
  ok("two practice-squad elevations are allowed from 2020", !checkBundle(elevated).some((i) => /T00: 55 active/.test(i.message)));
}

// ---------------------------------------------------------------- college

{
  const teams = parseTeams(teamsDoc);
  eq("teams without an id are skipped", teams.map((t) => t.abbr), ["ALA", "TULN", "ND"]);
  const tulane = teams.find((t) => t.abbr === "TULN")!;
  eq("a team's own document fills in its conference", parseTeamGroups(tulaneTeamDoc), { conference: "151", parentGroup: "80" });
  Object.assign(tulane, parseTeamGroups(tulaneTeamDoc));
  eq("SEC is a power conference, the American is not, Notre Dame counts as power",
    teams.map((t) => levelOf(t, 2025)), ["p4", "g5", "p4"]);
  eq("the Pac-12 counts as power through 2023", [levelOf({ abbr: "WSU", conference: "9", parentGroup: "80" }, 2023), levelOf({ abbr: "WSU", conference: "9", parentGroup: "80" }, 2024)], ["p4", "g5"]);
  eq("an FCS school is FCS", levelOf({ abbr: "NDSU", conference: "21", parentGroup: "81" }, 2025), "fcs");
  eq("a broken teams document gives no teams, not a crash", parseTeams({ sports: "nope" }), []);

  const roster = parseRoster(rosterDoc);
  eq("every rostered player with an id is read", roster.length, 5);
  const qb = roster.find((p) => p.espnId === "4431")!;
  eq("a senior quarterback's details", [qb.pos, qb.classYear, qb.heightIn, qb.born, qb.hometown], ["QB", 4, 74, "2003-06-11", "Mobile, AL"]);
  const ol = roster.find((p) => p.espnId === "4432")!;
  eq("a redshirt sophomore lineman", [ol.pos, ol.classYear, ol.redshirt], ["IOL", 2, true]);
  eq("class read from an abbreviation", roster.find((p) => p.espnId === "4433")!.classYear, 1);
  eq("long snappers have no position here", roster.find((p) => p.espnId === "4435")!.pos, null);
  eq("draft eligibility: senior yes, redshirt sophomore yes, freshman no",
    ["4431", "4432", "4433"].map((id) => draftEligible(roster.find((p) => p.espnId === id)!)), [true, true, false]);
  eq("a birthday estimated from class year", estimatedBirth(2025, { classYear: 4, redshirt: true }), "2003-03-01");
  eq("college positions", ["T", "OL", "DE", "NT", "OLB", "DB", "FS", "PK", "LS"].map(mapCollegePos), ["OT", "IOL", "EDGE", "DT", "LB", "CB", "S", "K", null]);
  eq("regions from a hometown", [regionOf("Mobile, AL"), regionOf("Houston, Texas"), regionOf(null)], ["Southeast", "South", "National"]);

  const pass = parseByAthlete(passingDoc);
  eq("pagination is read", pass.pages, 2);
  eq("athletes without an id are skipped", pass.athletes.length, 1);
  eq("comma-grouped numbers parse", pass.athletes[0].stats.passingYards, 3512);
  const merged = mergeStats([pass.athletes, parseByAthlete(defenseDoc).athletes]);
  eq("the first family's games played stands", merged.get("4431")!.stats.gamesPlayed, 13);
  const qbLine = toSeasonLine(merged.get("4431")!.stats);
  eq("a passing line", qbLine.pass, { att: 391, cmp: 262, yds: 3512, td: 31, int: 6, sacks: 22, sackYds: undefined });
  eq("a quarterback's rushing", qbLine.rush, { att: 98, yds: 512, td: 9 });
  const deLine = toSeasonLine(merged.get("4434")!.stats);
  eq("a pass rusher's line, with interceptions made kept apart from interceptions thrown",
    [deLine.gp, deLine.def?.tkl, deLine.def?.sacks, deLine.def?.tfl, deLine.def?.int, deLine.pass], [12, 48, 11.5, 17, 0, undefined]);

  const statsBySeason = new Map([[2025, merged]]);
  const prospects = prospectsFor(2025, teams, new Map([["333", roster]]), statsBySeason);
  eq("prospects are the draft-eligible players with a position", prospects.map((p) => p.name), ["Jalen Carter-Smith", "Marcus Bell", "Kobe Ward"]);
  ok("a prospect carries his level and a season line", prospects[0].level === "p4" && prospects[0].lines.length === 1);
  const truth = rateClass(prospects, 2026);
  ok("the scouting module can rate a scraped class", truth.size === 3 && [...truth.values()].every((r) => r.pot >= r.ovr));
  ok("stat URLs carry the season and family", espnCollegeUrl.byAthlete(2024, "defense", 3).includes("season=2024") && espnCollegeUrl.byAthlete(2024, "defense", 3).includes("page=3"));
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nAll Front Office data checks passed");
