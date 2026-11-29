/**
 * Fitness, and the five words the league runs on.
 *
 * ESPN publishes a longer and less consistent list than the five a manager
 * acts on, so the mapping is the whole of the app's opinion about what its
 * words mean. Getting one wrong shows the wrong badge beside a name on every
 * screen at once, which is the sort of thing that costs somebody a Sunday.
 */
import { canStash, toHealth, worthShowing, HEALTH_LABEL, HEALTH_SHORT } from "../health";
import { healthOf } from "../use-player-health";
import { normalizeName } from "../player-names";
import { POOL } from "../../data/league-data";
import { injuriesFromRoster, mergeInjuryReports } from "../espn";
import { applyOverrides } from "../injury-overrides";
import { reportFrom } from "../../app/api/player-status/route";

let failed = 0;
const eq = (label: string, got: unknown, want: unknown) => {
  const pass = got === want;
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : ` — got ${JSON.stringify(got)}`}`);
  if (!pass) failed++;
};
const ok = (label: string, got: boolean) => {
  console.log(`${got ? "PASS" : "FAIL"}  ${label}`);
  if (!got) failed++;
};

console.log("--- ESPN's words, in ours ---");

for (const [espn, want] of [
  ["Questionable", "questionable"],
  ["questionable", "questionable"],
  ["Doubtful", "questionable"],
  ["Out", "out"],
  ["Injured Reserve", "ir"],
  ["IR", "ir"],
  ["Reserve/Injured", "ir"],
  ["Suspension", "suspended"],
  ["Reserve/Suspended", "suspended"],
  ["Physically Unable to Perform", "out"],
  ["PUP", "out"],
  ["Active", "active"],

  // Not game designations, and the reason a Q stopped meaning anything.
  // Limited is a Wednesday practice participation; probable was abolished by
  // the league in 2016; day-to-day is a reporter's phrase ESPN leaves on a
  // player for weeks after he is fine. A manager reading a badge wants to
  // know there is a decision to make on Sunday.
  ["Day-To-Day", "active"],
  ["Probable", "active"],
  ["Limited Participation", "active"],
] as const) {
  eq(`"${espn}"`, toHealth(espn), want);
}

console.log("\n--- and the ones that are not a status at all ---");
eq("nothing", toHealth(""), "active");
eq("null", toHealth(null), "active");
eq("undefined", toHealth(undefined), "active");
eq("a word nobody recognises", toHealth("Fine, probably"), "active");

console.log("\n--- the two that must not be confused ---");
// "Reserve/Suspended" contains both words. A suspension is not an injury, and
// a league that stashes a suspended player on IR has a roster rule broken.
eq("a suspension is not injured reserve", toHealth("Reserve/Suspended"), "suspended");
// And a name that merely contains the letters "ir" is not a status.
eq("Irvin is not on IR", toHealth("Michael Irvin"), "active");

console.log("\n--- what gets shown ---");
ok("a fit player wears no badge", !worthShowing("active"));
for (const s of ["questionable", "out", "ir", "suspended"] as const) {
  ok(`${s} does`, worthShowing(s));
}

console.log("\n--- every state has words for it ---");
for (const s of ["active", "questionable", "out", "ir", "suspended"] as const) {
  ok(`${s} has a label`, Boolean(HEALTH_LABEL[s]));
}
// Active's short form is deliberately empty: it is the one never drawn.
eq("active has no short badge", HEALTH_SHORT.active, "");
for (const s of ["questionable", "out", "ir", "suspended"] as const) {
  ok(`${s} has a short badge`, HEALTH_SHORT[s].length > 0 && HEALTH_SHORT[s].length <= 3);
}

console.log("\n--- and a badge only for somebody actually on the report ---");

/**
 * The bug: healthOf used to fall back to the draft pool's `q` column whenever
 * the injury report said nothing, which is the normal case for a fit player.
 * The column is a snapshot from months before the season, so the fallback
 * fired constantly and never expired — 138 of 944 players wore a permanent Q,
 * Christian McCaffrey and Puka Nacua among them.
 */
{
  const report = {
    [normalizeName("Puka Nacua")]: { status: "out" as const, detail: "Out", note: "ankle" },
  };

  eq("somebody on the report gets what the report says",
    healthOf(report, "Puka Nacua")?.status, "out");

  // He is flagged in the pool. He is not on the report. He is fit.
  const flagged = POOL.find((p) => p.q);
  ok(`the pool still remembers a draft-season designation (${flagged?.n})`, Boolean(flagged));
  eq("but it is not today's status", healthOf({}, flagged!.n), null);

  eq("and nobody unknown to either is anything", healthOf({}, "Somebody Nobody Signed"), null);

  // The whole point, stated as a number: with an empty report, nobody wears a
  // badge. Anything else is furniture that hides the names that matter.
  const wearing = POOL.filter((p) => healthOf({}, p.n) !== null).length;
  eq(`no report means no badges, for all ${POOL.length} of them`, wearing, 0);

  eq("a spelling the feed uses still finds him",
    healthOf(report, "Puka Nacua ")?.status, "out");
}

console.log("\n--- and who makes it onto the report at all ---");
{
  // ESPN's injury feed is the whole league's, hundreds deep, and it carries
  // entries with an empty status, a practice note, or a phrase nobody has
  // seen. Every one of them used to be forced to questionable.
  const report = reportFrom([
    { name: "Puka Nacua", status: "Questionable", detail: "knee" },
    { name: "James Cook", status: "Out", detail: "ankle" },
    { name: "Trey McBride", status: "Injured Reserve", detail: "" },
    { name: "Somebody Fine", status: "", detail: "" },
    { name: "Somebody Practising", status: "Limited Participation", detail: "" },
    { name: "Somebody Knocked", status: "Day-To-Day", detail: "" },
    { name: "Somebody Odd", status: "Sore After Wednesday", detail: "" },
  ]);

  eq("only the real designations get through", Object.keys(report).length, 3);
  eq("questionable stays questionable", report[normalizeName("Puka Nacua")]?.status, "questionable");
  eq("out stays out", report[normalizeName("James Cook")]?.status, "out");
  eq("and reserve is reserve", report[normalizeName("Trey McBride")]?.status, "ir");

  for (const name of ["Somebody Fine", "Somebody Practising", "Somebody Knocked", "Somebody Odd"]) {
    eq(`"${name}" is not given a designation he does not have`,
      report[normalizeName(name)], undefined);
  }

  eq("a nameless entry cannot key anything",
    Object.keys(reportFrom([{ name: "  ", status: "Out" }])).length, 0);

  // The word ESPN used is kept beside our five, because it is more precise.
  eq("ESPN's own word is carried through",
    report[normalizeName("Trey McBride")]?.detail, "Injured Reserve");
}

console.log("\n--- who the reserve will take ---");
{
  // The app's half of a rule the database also holds. ir_eligible() in
  // migration 0060 is the other half, and supabase/tests/rules.sql asserts the
  // same five answers against it — if these two ever disagree, the profile
  // draws a button the database refuses, which is the one outcome this whole
  // arrangement exists to prevent.
  eq("a man ruled out for the week", canStash("out"), true);
  eq("one on injured reserve", canStash("ir"), true);
  eq("one under suspension", canStash("suspended"), true);

  // The line, and where it holds. A questionable player usually plays, so a
  // reserve that took him would be a roster spot anybody could conjure.
  eq("but not a doubt", canStash("questionable"), false);
  eq("nor a fit player", canStash("active"), false);

  // The report says nothing about most of the league, and silence is fitness.
  eq("nor one the report has never mentioned", canStash(null), false);
  eq("nor an empty string", canStash(""), false);
  eq("nor a status nobody recognises", canStash("dayto-day"), false);
}

console.log("\n--- the second source: team rosters ---");
{
  // Grouped by unit, the way ESPN's roster endpoint returns it.
  const roster = {
    athletes: [
      {
        position: "offense",
        items: [
          { displayName: "Puka Nacua", injuries: [{ status: "Out", date: "2026-11-27", details: { type: "Ankle" } }], status: { name: "Active", type: "active" } },
          { displayName: "Matthew Stafford", injuries: [], status: { name: "Active", type: "active" } },
          { displayName: "Kyren Williams", injuries: [{ status: "Day-To-Day" }], status: { name: "Active" } },
          { displayName: "Tutu Atwell", injuries: [], status: { name: "Injured Reserve", type: "injured-reserve" } },
        ],
      },
    ],
  };
  const read = injuriesFromRoster(roster, "LAR");
  eq("an athlete's own injury entry is read", read.find((r) => r.name === "Puka Nacua")?.status, "Out");
  eq("with its detail", read.find((r) => r.name === "Puka Nacua")?.detail, "Ankle");
  eq("so is his roster status", toHealth(read.find((r) => r.name === "Tutu Atwell")?.status), "ir");
  eq("and the fit are left out, day-to-day included", read.map((r) => r.name).join(", "), "Puka Nacua, Tutu Atwell");
  eq("a flat list reads the same", injuriesFromRoster({ athletes: roster.athletes[0].items }, "LAR").length, 2);

  const report = [
    { name: "Puka Nacua", team: "Los Angeles Rams", status: "Questionable", detail: "Nacua (ankle) did not practice Wednesday." },
    { name: "Steve Avila", team: "Los Angeles Rams", status: "Out", detail: "out" },
  ];
  const merged = mergeInjuryReports(report, read);
  const puka = merged.find((m) => m.name === "Puka Nacua");
  eq("the more serious of the two wins", `${puka?.status} from the ${puka?.source}`, "Out from the roster");
  eq("keeping the league report's fuller note", puka?.detail, "Nacua (ankle) did not practice Wednesday.");
  eq("a player only the roster knows is added", merged.some((m) => m.name === "Tutu Atwell" && m.source === "roster"), true);
  eq("and one only the report knows is kept", merged.find((m) => m.name === "Steve Avila")?.source, "report");
  eq("a roster never softens the report", mergeInjuryReports([{ name: "A B", team: "X", status: "Injured Reserve", detail: "" }], [{ name: "A B", team: "X", status: "Questionable", detail: "" }])[0].status, "Injured Reserve");
}

console.log("\n--- the commissioner's word ---");
{
  const espn = [
    { name: "Steve Avila", team: "LAR", status: "Out", detail: "out" },
    { name: "Davante Adams", team: "LAR", status: "Injured Reserve", detail: "hamstring" },
  ];
  const at = "2026-11-29T00:00:00Z";
  const laid = applyOverrides(espn, [
    { player_name: "Puka Nacua", status: "out", note: "Ankle, left Sunday", set_at: at },
    { player_name: "Davante Adams", status: "active", note: "", set_at: at },
  ]);
  const puka = laid.find((e) => e.name === "Puka Nacua");
  eq("a player ESPN has not listed is added", toHealth(puka?.status), "out");
  eq("with the commissioner's note", puka?.detail, "Ankle, left Sunday");
  eq("so he can go to the reserve", canStash(toHealth(puka?.status)), true);
  eq("a 'healthy' override takes a player off the report", laid.some((e) => e.name === "Davante Adams"), false);
  eq("and everybody else is ESPN's", laid.find((e) => e.name === "Steve Avila")?.status, "Out");
  eq("no overrides changes nothing", applyOverrides(espn, []).length, 2);
}

console.log(failed ? `\n${failed} failed` : "\nall passed");
if (failed) process.exitCode = 1;
