import { momentsSince, STALE_MS, type Watched } from "../big-moment-cues";
import { bigMoments, markCrossed, tdStats, touchdownsIn, type MomentReading } from "../big-moments";

let failed = 0;
const same = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const r = (name: string, points: number, stats: MomentReading["stats"] = {}, live = true): MomentReading => ({ name, points, stats, live });

same("a stat row counts every kind of touchdown", touchdownsIn({ passTd: 3, rushTd: 1, recTd: 0, recYards: 80 }), 4);
same("no stats is no touchdowns", touchdownsIn(null), 0);
same("reaching a mark exactly counts", markCrossed(14.9, 15), 15);
same("already past it does not", markCrossed(15, 19.9), null);
same("jumping two marks takes the higher", markCrossed(14, 26), 25);
same("past fifty there is nothing left to cross", markCrossed(50, 61), null);
same("a correction downwards is not a mark", markCrossed(26, 24), null);
same("the first reading is never a moment", bigMoments(null, [r("A", 40, { rushTd: 4 })]), []);
same("a player not seen before is not one either", bigMoments([r("A", 1)], [r("B", 40, { rushTd: 4 })]), []);
same("a player whose game is over is skipped", bigMoments([r("A", 10)], [r("A", 16, { rushTd: 1 }, false)]), []);
same("points without a touchdown are not a touchdown", bigMoments([r("K", 3)], [r("K", 8)]), []);
same(
  "a passing touchdown counts at four points",
  bigMoments([r("QB", 8, { passTd: 0 })], [r("QB", 12, { passTd: 1 })]),
  [{ kind: "td", name: "QB", gain: 4, count: 1, how: "pass" }],
);
same("a defence's touchdown says so", bigMoments([r("D", 8)], [r("D", 14, { defTd: 1 })]).map((m) => m.kind === "td" && m.how), ["defense"]);
same("only the touchdowns are sent, and only the ones there are", tdStats({ passTd: 2, rushTd: 0, passYards: 280 }), { passTd: 2 });
same(
  "touchdowns play before marks, biggest first",
  bigMoments([r("A", 12, { recTd: 0 }), r("B", 29), r("C", 1, { rushTd: 0 })], [r("A", 20, { recTd: 1 }), r("B", 30.5), r("C", 7, { rushTd: 1 })]).map((m) => (m.kind === "td" ? `${m.name} td` : `${m.name} ${m.mark}`)),
  ["A td", "C td", "B 30", "A 20"],
);

{
  const w = (points: number, tds = 0): Watched[] => [{ ...r("A", points, { rushTd: tds }), side: "home" }];
  const say = (key: string, points: number, tds: number, at: number, watching = true) =>
    momentsSince(key, w(points, tds), at, watching).map((m) => (m.kind === "td" ? "td" : m.mark));
  same("opening the page mid-game plays nothing", say("g", 14, 1, 0), []);
  same("then a touchdown past a mark plays both", say("g", 20.5, 2, 60_000), ["td", 20]);
  same("the same reading again plays nothing", say("g", 20.5, 2, 61_000), []);
  same("an old response arriving late, then the new one, plays nothing twice", [say("g", 14, 1, 62_000), say("g", 20.5, 2, 63_000)], [[], []]);
  same("another game keeps its own reading", say("h", 30, 3, 64_000), []);
  same("not looking: nothing plays, and nothing is saved up", [say("g", 26, 3, 70_000, false), say("g", 27, 3, 80_000)], [[], []]);
  same("back after an hour: the score, not the hour", say("g", 45, 5, 80_000 + STALE_MS + 1), []);
}
if (failed) process.exit(1);
