/**
 * The average a Matchup board shows for a player who has not played yet: his
 * last five starts, a start being a week of a point or more.
 */
import { recentAverages, type WeekScore } from "../recent-form";

let failed = 0;
const eq = (label: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!pass) failed++;
};

const weeks = (name: string, points: (number | null)[]): WeekScore[] =>
  points.flatMap((p, i) => (p == null ? [] : [{ player_name: name, week: i + 1, points: p }]));

console.log("--- the last five starts ---");
{
  // Weeks 1–8; the average for week 9 is weeks 4–8.
  const rows = weeks("A", [30, 30, 30, 10, 12, 14, 16, 18]);
  eq("the five most recent weeks", recentAverages(rows, 9).get("A"), 14);
  eq("and only weeks before the one being projected", recentAverages(rows, 7).get("A"), 19.2);
}

console.log("\n--- what is not a start ---");
{
  // A bye in week 6 (no score at all) and a game he left early in week 7.
  const rows = weeks("B", [10, 10, 20, 20, 20, null, 0.4, 20, 20]);
  eq("a bye and a week under a point are skipped, and the count reaches back past them", recentAverages(rows, 10).get("B"), 20);
  eq("a nought written for an inactive week is not a start", recentAverages(weeks("C", [12, 0, 0, 0, 0, 0]), 7).get("C"), 12);
  eq("a string from the database is read as a number", recentAverages([{ player_name: "D", week: 1, points: "8.25" }], 2).get("D"), 8.3);
}

console.log("\n--- fewer than five ---");
{
  eq("two starts average over two", recentAverages(weeks("E", [10, 20]), 3).get("E"), 15);
  eq("no starts, no average", recentAverages(weeks("F", [0, 0.5]), 3).has("F"), false);
  eq("and nobody at all in week one", recentAverages(weeks("G", [25]), 1).size, 0);
}

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
