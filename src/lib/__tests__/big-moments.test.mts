import { bigMoments, markCrossed, touchdownsIn, type MomentReading } from "../big-moments";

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
  [{ kind: "td", name: "QB", gain: 4, count: 1 }],
);
same(
  "touchdowns play before marks, biggest first",
  bigMoments([r("A", 12, { recTd: 0 }), r("B", 29), r("C", 1, { rushTd: 0 })], [r("A", 20, { recTd: 1 }), r("B", 30.5), r("C", 7, { rushTd: 1 })]).map((m) => (m.kind === "td" ? `${m.name} td` : `${m.name} ${m.mark}`)),
  ["A td", "C td", "B 30", "A 20"],
);
if (failed) process.exit(1);
