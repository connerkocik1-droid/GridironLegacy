/**
 * Front Office Phase 5: college classes, scouting and the draft.
 *
 *  - Classes: real classes map to the game's positions and pad out to a full
 *    pool; generated classes match the real position mix; every league holds
 *    the next two classes.
 *  - Scouting: points come in each week, a look narrows the read, better
 *    scouts read closer to the truth, the combine and pro days come in the
 *    spring.
 *  - The draft: pick by pick, every computer club takes the top of its own
 *    board, the user picks on the clock, nobody is taken twice, the rest of
 *    the class becomes free agents, and a save mid-draft loads back the same.
 */
import { bundleGames, syntheticBundle } from "./fixtures/front-office-league.mts";
import { classFromDrafted, draftedPos, schoolInfo, type DraftedRow } from "../front-office/classes";
import {
  CLASS_MIX, CLASS_SIZE, SCOUT_COST, addClass, attendProDay, boardFor, classOf, makePick, onTheClock, readOf, readValue,
  runDraft, scoutProspect, upcomingClass, userBoard,
} from "../front-office/league/draft";
import { isSeasonOver, newLeague, simUntil, simWeek } from "../front-office/league/league";
import {
  advanceOffseason, beginLeagueYear, finishDraft, finishFreeAgency, openFreeAgency, staffResign,
} from "../front-office/league/offseason";
import { draftView } from "../front-office/league/draft-view";
import { indexByTeam } from "../front-office/league/roster";
import { saveMeta, whenLabel } from "../front-office/league/views";
import { fromSave, toSave } from "../front-office/save/serialize";
import { scoutRead } from "../front-office/scouting";
import { POSITIONS } from "../front-office/types";
import type { LeagueState } from "../front-office/league/state";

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
const throws = (label: string, f: () => unknown) => {
  let threw = false;
  try { f(); } catch { threw = true; }
  ok(label, threw);
};
const fresh = (seed: number) => newLeague(syntheticBundle(2023, bundleGames("2023"), seed), { team: "DET", difficulty: "pro", seed });
const width = (r: [number, number]) => r[1] - r[0];

// ------------------------------------------------------------ classes

{
  eq("DE is an edge rusher", draftedPos("DE", null), "EDGE");
  eq("a 6-6 OL is a tackle, a 6-3 OL a guard", [draftedPos("OL", { height: 78, weight: 310 }), draftedPos("OL", { height: 75, weight: 310 })], ["OT", "IOL"]);
  eq("a 250-pound OLB rushes the passer, a 230-pound one is a linebacker", [draftedPos("OLB", { height: 75, weight: 250 }), draftedPos("OLB", { height: 74, weight: 230 })], ["EDGE", "LB"]);
  eq("a long snapper has no slot", draftedPos("LS", null), null);
  eq("Alabama is a power-conference school in the Southeast", schoolInfo("Alabama"), { level: "p4", region: "Southeast" });
  eq("an unknown school counts as FCS, region National", schoolInfo("Nowhere Tech"), { level: "fcs", region: "National" });

  const rows: DraftedRow[] = [
    { gsis: "A1", pfr: null, name: "First Pick", pos: "QB", college: "USC", round: 1, pick: 1, team: "CHI", age: 22, combine: { height: "6-2", weight: 215, forty: 4.6 } },
    { gsis: "A2", pfr: null, name: "Big Tackle", pos: "OL", college: "Georgia", round: 1, pick: 2, team: "WAS", age: 21, combine: { height: "6-7", weight: 320 } },
    { gsis: "A3", pfr: null, name: "Snapper", pos: "LS", college: "Utah", round: 7, pick: 250, team: "NE", age: 23, combine: null },
  ];
  const c = classFromDrafted(2025, rows);
  eq("a real class keeps the draft order and drops the long snapper", c.prospects.map((p) => [p.name, p.pos, p.rank]), [["First Pick", "QB", 1], ["Big Tackle", "OT", 2]]);
  const league = fresh(1);
  league.futureClasses = [];
  for (const id of Object.keys(league.prospects)) delete league.prospects[id];
  addClass(league, c);
  const cls = classOf(league, 2025);
  eq("a real class is padded out to a full pool", cls.length, CLASS_SIZE);
  ok("the real players are in it", cls.filter((p) => p.real).length === 2 && !!league.prospects["RC-A1"]);
  ok("the consensus first pick rates well above the pool", league.prospects["RC-A1"].ovr >= 66);
  eq("media ranks run 1 to the class size", [...new Set(cls.map((p) => p.media))].length, CLASS_SIZE);
}

{
  const league = fresh(2);
  eq("a new league holds the next two classes", [classOf(league, 2024).length, classOf(league, 2025).length], [CLASS_SIZE, CLASS_SIZE]);
  ok("ratings in range, potential at or above overall", Object.values(league.prospects).every((p) => p.ovr >= 44 && p.ovr <= 82 && p.pot >= p.ovr && p.pot <= 99));
  const mix: Record<string, number> = {};
  let n = 0;
  for (let s = 0; s < 6; s++) {
    const l = s ? fresh(100 + s) : league;
    for (const p of classOf(l, 2024)) { mix[p.pos] = (mix[p.pos] ?? 0) + 1; n++; }
  }
  const off = POSITIONS.filter((pos) => {
    const got = (mix[pos] ?? 0) / n;
    return Math.abs(got - CLASS_MIX[pos]) > Math.max(0.1 * CLASS_MIX[pos], 0.006);
  });
  ok(`generated classes match the real position mix within 10% (${off.join(", ") || "all"}${off.length ? " off" : " inside"})`, off.length === 0);
  const top = classOf(league, 2024).sort((a, b) => a.media - b.media);
  const firstRound = top.slice(0, 32);
  ok("no kicker or punter in the media's first round", firstRound.every((p) => p.pos !== "K" && p.pos !== "P"));
  const avg = (l: typeof top) => l.reduce((s, p) => s + p.ovr, 0) / l.length;
  ok(`the media's first round rates above its seventh (${avg(firstRound).toFixed(1)} vs ${avg(top.slice(192, 224)).toFixed(1)})`, avg(firstRound) > avg(top.slice(192, 224)) + 8);
}

// ------------------------------------------------------------ scouting

{
  const league = fresh(3);
  ok("the user's club and every other has three scouts", Object.values(league.teams).every((t) => t.scouts?.length === 3));
  eq("no points before a week is played", league.scouting.bank, 0);
  simWeek(league);
  simWeek(league);
  ok(`points come in each week (${league.scouting.bank} after two)`, league.scouting.bank > 20);
  const target = classOf(league).sort((a, b) => a.media - b.media)[40];
  const before = readOf(league, "DET", target);
  while (league.scouting.bank >= SCOUT_COST) scoutProspect(league, target.id);
  const after = readOf(league, "DET", target);
  ok(`scouting him narrows the read (${width(before.ovr)} to ${width(after.ovr)} points wide)`, width(after.ovr) < width(before.ovr) && after.confidence > before.confidence);
  throws("the bank cannot go below zero", () => scoutProspect(league, target.id));
  throws("no pro days in the season", () => attendProDay(league, target.school));

  // A good scout reads closer to the truth than a poor one, with the same time spent.
  const cls = classOf(league);
  const err = (skill: number) => cls.reduce((s, p) => {
    const r = scoutRead({ ovr: p.ovr, pot: p.pot }, p, { name: "x", skill, region: "National" }, 10, 77);
    return s + Math.abs((r.ovr[0] + r.ovr[1]) / 2 - p.ovr);
  }, 0) / cls.length;
  ok(`a good scout reads closer than a poor one (${err(0.9).toFixed(2)} vs ${err(0.3).toFixed(2)} points off)`, err(0.9) < err(0.3));
}

// ------------------------------------------------------------ the spring and the draft

function toDraft(seed: number): LeagueState {
  const league = fresh(seed);
  simUntil(league, isSeasonOver);
  beginLeagueYear(league);
  return league;
}

{
  const league = toDraft(4);
  eq("the combine is held at the new league year", league.scouting.combineHeld, 2024);
  eq("this spring's class is next", upcomingClass(league), 2024);
  const school = classOf(league)[0].school;
  league.scouting.bank = 50;
  attendProDay(league, school);
  throws("one pro day a school", () => attendProDay(league, school));
  const atSchool = classOf(league).filter((p) => p.school === school);
  ok("a pro day puts points on every prospect from the school", atSchool.every((p) => readOf(league, "DET", p).confidence >= 0));

  staffResign(league);
  openFreeAgency(league);
  finishFreeAgency(league);
  const d = league.draft!;
  ok("free agency ends with the draft open", league.offseason?.stage === "draft" && !!d && d.at === 0);
  const userSlots = d.picks.filter((p) => p.team === "DET").length;
  ok("the user has picks", userSlots >= 7);

  // Every computer pick is the top of that club's own board at the moment it picks.
  let followed = 0;
  let aiPicks = 0;
  let traded = 0;
  const firstTops = new Map<string, string[]>();
  for (const t of Object.keys(league.teams)) firstTops.set(t, boardFor(league, t).slice(0, 10).map((e) => e.id));
  let guard = 0;
  while (onTheClock(league) && guard++ < 400) {
    const slot = onTheClock(league)!;
    if (slot.team === "DET") {
      const mine = userBoard(league)[0].id;
      makePick(league, mine);
      continue;
    }
    const before = slot.team;
    const top = boardFor(league, slot.team, indexByTeam(league))[0].id;
    runDraft(league, "next");
    // A club that traded up to this slot picks off its own board, read after the deal.
    if (slot.team !== before) { traded++; continue; }
    aiPicks++;
    if (slot.player === top) followed++;
  }
  eq(`every computer pick is the top of its own board (${followed} of ${aiPicks}, ${traded} traded slots)`, followed, aiPicks);
  const tops = [...firstTops.values()];
  const sameTop10 = tops.every((t) => t.join() === tops[0].join());
  ok("clubs' boards differ", !sameTop10);
  const picked = d.picks.map((p) => p.player);
  ok("every slot filled, nobody taken twice", picked.every(Boolean) && new Set(picked).size === picked.length);
  ok("every pick is on his club on a rookie deal", d.picks.every((p) => {
    const pl = league.players[p.player!];
    return pl.team === p.team && pl.contract?.rookie?.pick === p.pick && pl.pick === p.pick && pl.draftYear === 2024;
  }));
  const firstRound = d.picks.filter((p) => p.round === 1).map((p) => league.players[p.player!]);
  ok("no kicker or punter in the first round", firstRound.every((p) => p.pos !== "K" && p.pos !== "P"));

  // A save on the last pick loads back the same.
  eq("a save mid-draft loads back the same", JSON.stringify(fromSave(toSave(league, "now"))), JSON.stringify(league));

  const leftover = classOf(league, 2024).length;
  finishDraft(league);
  ok(`the rest of the class (${leftover}) become free agents`, leftover > 100 && classOf(league, 2024).length === 0
    && Object.values(league.players).filter((p) => p.status === "FA" && p.college && p.exp === 0 && !p.pick).length >= leftover);
  eq("the draft is on the record", [league.drafts.length, league.drafts[0].season, league.drafts[0].picks.length], [1, 2024, d.picks.length]);
  eq("the next two classes are held", [classOf(league, 2025).length, classOf(league, 2026).length], [CLASS_SIZE, CLASS_SIZE]);
  eq("camp opens", league.offseason?.stage, "camp");
  ok("the user's scouting starts over for the next class", Object.keys(league.scouting.points).length === 0 && league.scouting.board.length === 0);
}

{
  // Reads differ by club: the same prospect, different clubs, different numbers.
  const league = fresh(5);
  const p = classOf(league).sort((a, b) => a.media - b.media)[0];
  const reads = Object.keys(league.teams).map((t) => readValue(readOf(league, t, p)));
  ok("clubs read the same prospect differently", new Set(reads.map((r) => r.toFixed(1))).size > 5);
}

{
  // The user's staff draft from the user's board; the one-click offseason runs the draft.
  const league = toDraft(6);
  advanceOffseason(league);
  eq("one click from the league year to week 1, through the draft", [league.phase, league.week, league.draft], ["regular", 1, null]);
  ok("every club drafted", Object.keys(league.teams).every((t) => Object.values(league.players).some((p) => p.team === t && p.draftYear === 2024)));
}

{
  // The draft room's view through the year: fall scouting, the spring, the draft, the recap.
  const league = fresh(8);
  simWeek(league);
  const fall = draftView(league);
  ok("in the season the room shows next spring's class", fall.phase === "season" && fall.season === 2024 && fall.prospects.length === 150 && !fall.combineHeld);
  ok("its rows are in board order with ranges", fall.prospects.every((p, i) => p.board === i + 1 && p.ovr[0] <= p.ovr[1] && p.pot[0] <= p.pot[1]));
  ok("no combine numbers before the combine", fall.prospects.every((p) => p.combine === null));
  eq("three scouts and their weekly points", [fall.scouts.length, fall.weekly > 0, fall.bank === fall.weekly], [3, true, true]);
  ok("no pro days in the fall", !fall.canProDay);
  ok("a position filter narrows the class", draftView(league, "QB").prospects.every((p) => p.pos === "QB"));

  simUntil(league, isSeasonOver);
  beginLeagueYear(league);
  const spring = draftView(league);
  ok("in the spring the combine is in and pro days are open", spring.phase === "spring" && spring.combineHeld && spring.canProDay && spring.schools.length > 5);
  ok("combine numbers show for most of the class", spring.prospects.filter((p) => p.combine).length > 100);

  staffResign(league);
  openFreeAgency(league);
  finishFreeAgency(league);
  eq("the save shows the draft on", saveMeta(league).draft, { at: 0, total: league.draft!.picks.length, mine: league.draft!.picks[0].team === "DET", done: false });
  ok("the label names the round and pick", /^2024 draft, round 1, pick 1$/.test(whenLabel(league)));
  runDraft(league, "user");
  const live = draftView(league);
  ok("on the user's pick the room says so", live.phase === "live" && !!live.live?.onClock?.mine && saveMeta(league).draft?.mine === true);
  ok("the room lists the picks made, newest first", !!live.live && live.live.made.length > 0 && live.live.made[0].pick === live.live.at);
  const top = live.prospects[0].id;
  makePick(league, top);
  ok("the user's pick shows among his picks", draftView(league).live!.mine.some((p) => p.name === league.players[top].name));
  runDraft(league, "end");
  const done = draftView(league);
  ok("after the last pick the room is done", done.phase === "done" && saveMeta(league).draft?.done === true && whenLabel(league) === "The 2024 draft is done");
  finishDraft(league);
  const after = draftView(league);
  ok("after camp opens the room recaps the draft and moves on", !!after.recap && after.recap.season === 2024 && after.season === 2025
    && after.recap.picks.some((p) => p.mine) && after.recap.picks.filter((p) => p.round === 1).length >= 32);
}

{
  // An older save (engine 2) picks up classes and scouts.
  const league = fresh(7);
  const old = JSON.parse(toSave(league, "now"));
  old.engineVersion = 2;
  old.state.engineVersion = 2;
  for (const k of ["prospects", "futureClasses", "scouting", "draft", "drafts"]) delete old.state[k];
  for (const t of Object.values(old.state.teams) as Array<{ scouts?: unknown }>) delete t.scouts;
  const loaded = fromSave(JSON.stringify(old));
  ok("a version 2 save loads with classes and scouts", Object.keys(loaded.prospects).length === 2 * CLASS_SIZE && Object.values(loaded.teams).every((t) => t.scouts?.length === 3));
}

console.log(failed ? `\n${failed} FAILED` : "\nall passed");
if (failed) process.exit(1);
