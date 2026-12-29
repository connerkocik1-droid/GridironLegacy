import { bestBallOdds, bestTotal, pointsNeeded, type OddsPlayer } from "../best-ball-odds";
import { pickRange, picksFor, placesOpen, type PlaceGame } from "../playoff-places";
import { liveGame, livePlayers } from "../live-playoffs";
import { bestLineup, type Score } from "../matchup";
import { slotsOf } from "@/data/league-sim";

let failed = 0;
const same = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "FLEX", "D/ST", "K"];
const p = (position: string, points: number, state: OddsPlayer["state"] = "post", projected = 0, more: Partial<OddsPlayer> = {}): OddsPlayer => ({ position, points, state, projected, ...more });

console.log("--- the lineup's total ---");
{
  const roster = [p("QB", 20), p("QB", 25), p("RB", 10), p("RB", 12), p("RB", 8), p("WR", 15), p("WR", 9), p("WR", 7), p("TE", 5), p("TE", 11), p("K", 9), p("D/ST", -2)];
  // 25 + 12 + 10 + 15 + 9 + 11, then 8 and 7 in the flex, 9, and a defence on minus two that still has to play.
  same("the best at every slot, the next two in the flex", bestTotal(roster, SLOTS), 104);
  same("a position nobody plays is an empty slot", bestTotal([p("QB", 20)], SLOTS), 20);

  // The same answer the matchup page's lineup gives, on real names.
  const names = ["Josh Allen", "Saquon Barkley", "James Cook III", "Derrick Henry", "Ja'Marr Chase", "CeeDee Lamb", "Zay Flowers", "Trey McBride", "Sam LaPorta"];
  const scores = new Map<string, Score>(names.map((n, i) => [n, { points: 30 - i * 2.3, statLine: "" }]));
  const league = { starters: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 2, K: 1, "D/ST": 1 } };
  const page = bestLineup(names, league, scores, "points").reduce((s, r) => s + (r.entry?.points ?? 0), 0);
  const mine = bestTotal(livePlayers(names, { scores, games: {}, league }), slotsOf(league));
  same("and it agrees with the matchup page", mine.toFixed(2), page.toFixed(2));
}

console.log("\n--- the odds ---");
{
  const done = [p("QB", 20), p("RB", 12), p("RB", 10), p("WR", 15), p("WR", 9), p("TE", 8), p("RB", 7), p("WR", 6), p("K", 9), p("D/ST", 5)];
  same("nobody left: whoever is ahead has won", [bestBallOdds(done, done.slice(1), SLOTS), bestBallOdds(done.slice(1), done, SLOTS)], [1, 0]);
  same("nobody left and level", bestBallOdds(done, done, SLOTS), 0.5);
  const rich = done.map((x) => (x.position === "QB" ? { ...x, points: 24 } : x));
  const hope = [...done, p("RB", 0, "pre", 14)];
  const odds = bestBallOdds(hope, rich, SLOTS);
  same("a man out of the lineup on nought who has not kicked off is still a chance", odds > 0.4 && odds < 0.75, true);
  same("the same scores always give the same odds", bestBallOdds(hope, rich, SLOTS), odds);
  same("ruled out, he is not", bestBallOdds([...done, p("RB", 0, "pre", 14, { out: true })], rich, SLOTS), 0);
  const early = bestBallOdds([...done, p("RB", 3, "in", 14, { left: 0.8 })], rich, SLOTS);
  const late = bestBallOdds([...done, p("RB", 3, "in", 14, { left: 0.05 })], rich, SLOTS);
  same("and it drains with the clock", early > late && late < 0.05, true);

  const back = hope[hope.length - 1];
  // 101 against 105: he takes the last flex spot off six points, so he needs those and the four, and a tenth.
  same("what he needs counts the man he pushes out", pointsNeeded(hope, back, bestTotal(rich, SLOTS), SLOTS), 10.1);
  same("and a man with no slot to take could never get there", pointsNeeded([...done, back], p("LB", 0), 200, SLOTS), null);
}

console.log("\n--- one game, live ---");
{
  const league = { starters: { QB: 1, RB: 1 } };
  const games = { DET: { state: "pre" as const, opponent: "NYG", away: false, startsAt: "2026-12-29T01:15:00Z", left: 1 }, BUF: { state: "post" as const, opponent: "NE", away: false, startsAt: "2026-12-27T18:00:00Z", left: 0 } };
  const scores = new Map<string, Score>([["Josh Allen", { points: 26.1, statLine: "" }], ["James Cook III", { points: 12, statLine: "" }]]);
  const context = { scores, games, league, averages: new Map([["Jahmyr Gibbs", 20]]) };
  const g = liveGame(livePlayers(["Josh Allen", "James Cook III"], context), livePlayers(["Jahmyr Gibbs"], context), league);
  same("both totals, and who is still to play", [g.home.points, g.away.points, g.away.left.map((x) => x.name)], [38.1, 0, ["Jahmyr Gibbs"]]);
  same("and exactly what he needs", g.need, { name: "Jahmyr Gibbs", points: 38.2 });
  same("a man out is not still to play", liveGame(livePlayers(["Josh Allen"], context), livePlayers(["Jahmyr Gibbs"], { ...context, injuries: new Map([["Jahmyr Gibbs", "out"]]) }), league).away.left, []);
}

console.log("\n--- the places ---");
{
  const shape = { field: 6, total: 10, rounds: 3 };
  const g = (bracket: PlaceGame["bracket"], round: number, home: string, away: string, winner: string | null = null, forPlace: number | null = null, leader: string | null = null): PlaceGame => ({ bracket, round, home, away, winner, forPlace, leader });
  same("a top seed resting", placesOpen("A", true, [], shape), [1, 2, 3, 4]);
  same("a wild card not played yet", placesOpen("A", true, [g("title", 1, "A", "B")], shape), [1, 2, 3, 4, 5, 6, 7, 8]);
  same("lost it: down to the consolation", placesOpen("B", true, [g("title", 1, "A", "B", "A")], shape), [5, 6, 7, 8]);
  const semi = [g("title", 1, "A", "B", "A"), g("title", 2, "C", "A", null, null, "C")];
  same("a semi-final still open", placesOpen("A", true, semi, shape), [1, 2, 3, 4]);
  same("the same if the lead holds", [placesOpen("A", true, semi, shape, true), placesOpen("C", true, semi, shape, true)], [[3, 4], [1, 2]]);
  same("a consolation semi won", placesOpen("G", false, [g("consolation", 2, "G", "B", "G")], shape), [5, 6]);
  same("a consolation first round lost", placesOpen("H", false, [g("consolation", 1, "G", "H", "G")], shape), [9, 10]);
  same("the toilet bowl is not decided at half-way", placesOpen("H", false, [g("toilet", 2, "H", "I", "H")], shape), [9, 10]);
  same("it is after the second week", placesOpen("I", false, [g("toilet", 2, "H", "I"), g("toilet", 3, "H", "I", "H", 9)], shape), [10]);
  same("the final, won and lost", ["A", "C"].map((t) => placesOpen(t, true, [g("title", 3, "A", "C", "A")], shape)), [[1], [2]]);
  same("the game for seventh, open", placesOpen("B", true, [g("consolation", 3, "B", "F", null, 7)], shape), [7, 8]);
  same("another shape of postseason says nothing", placesOpen("A", true, [], { field: 4, total: 12, rounds: 2 }), null);
  same("a place is a pick from the other end", [picksFor([10], 10), picksFor([1, 2], 10), picksFor([5, 6, 7, 8], 10)], [[1], [9, 10], [3, 4, 5, 6]]);
  same("said the short way", [[1], [9, 10], [3, 4, 5, 6]].map(pickRange), ["No. 1", "No. 9 or 10", "No. 3 to 6"]);
}
if (failed) process.exit(1);
