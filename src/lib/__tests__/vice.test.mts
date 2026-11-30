/**
 * Vice City Fantasy's two pure pieces: when the window is open, and which
 * banner a scoring play earns.
 *
 * The window matters because the skin has to switch itself off without
 * anybody deploying anything: 10:00 a.m. Central on December 15, for the whole
 * league at once. The banners matter because the rule is narrow on purpose:
 * your players, live, and a touchdown only when the line says one was scored.
 */
import { touchdowns, vicePlay, vicePlayText, type ViceReading } from "../vice-cues";
import { VICE_END, VICE_PREPAINT, VICE_START, viceDaysLeft, viceWindow } from "../vice-window";

let failed = 0;
const ok = (label: string, cond: boolean, note = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${cond || !note ? "" : ` — ${note}`}`);
  if (!cond) failed++;
};

console.log("--- the window ---");
{
  ok("it opens at midnight Central on November 30", VICE_START === Date.parse("2026-11-30T00:00:00-06:00"));
  ok("it closes at 10:00 a.m. Central on December 15", VICE_END === Date.parse("2026-12-15T10:00:00-06:00"));
  ok("the evening of November 29 is outside it", !viceWindow(Date.parse("2026-11-29T23:59:00-06:00")));
  ok("a Sunday in the middle is inside it", viceWindow(Date.parse("2026-12-06T13:00:00-06:00")));
  ok("9:59 on the last morning is still inside", viceWindow(Date.parse("2026-12-15T09:59:00-06:00")));
  ok("10:00 is out", !viceWindow(Date.parse("2026-12-15T10:00:00-06:00")));
  ok("the same instant everywhere, not each phone's own midnight", !viceWindow(Date.parse("2026-12-15T11:30:00-05:00")));
  ok("and it never comes back", !viceWindow(Date.parse("2027-11-30T12:00:00-06:00")));
}

console.log("\n--- before the first frame ---");
{
  // The layout's script, run against a stand-in root at three moments.
  const paint = (now: number, retro = false) => {
    const d = { dataset: { ...(retro ? { retro: "1" } : {}) } as Record<string, string> };
    new Function("d", "Date", VICE_PREPAINT)(d, { now: () => now });
    return d.dataset.vice;
  };
  ok("inside the window it paints the skin", paint(Date.parse("2026-12-06T13:00:00-06:00")) === "1");
  ok("after it, nothing", paint(Date.parse("2026-12-15T10:00:00-06:00")) === undefined);
  ok("and sixteen-bit wins", paint(Date.parse("2026-12-06T13:00:00-06:00"), true) === undefined);
}

console.log("\n--- the days left ---");
{
  ok("the morning it ends is its last day", viceDaysLeft(Date.parse("2026-12-15T08:00:00-06:00")) === 1);
  ok("under a day to go still reads as one", viceDaysLeft(Date.parse("2026-12-14T20:00:00-06:00")) === 1);
  ok("a week out is about a week", viceDaysLeft(Date.parse("2026-12-08T10:00:00-06:00")) === 7);
}

console.log("\n--- counting touchdowns ---");
{
  ok("none on a quiet line", touchdowns("12/20 · 141 pass yds") === 0);
  ok("yards are not touchdowns", touchdowns("11 car · 88 rush yds") === 0);
  ok("a quarterback's two kinds add up", touchdowns("18/27 · 244 pass yds · 31 rush yds · 2 pass TD · 1 rush TD") === 3);
  ok("a receiver's", touchdowns("9 tgt · 6 rec · 104 rec yds · 1 rec TD") === 1);
  ok("a defence's return", touchdowns("3 sack · 1 FR · 0 INT · 260 yds allowed · 1 KORTD") === 1);
}

console.log("\n--- which banner ---");
{
  const line = (name: string, points: number, statLine: string, live = true): ViceReading => ({ name, points, statLine, live });
  const before = [
    line("Lamar Jackson", 10, "12/18 · 140 pass yds · 1 pass TD"),
    line("Bijan Robinson", 6, "9 car · 48 rush yds · 12 rec yds"),
  ];

  ok("a first reading is not a play", vicePlay(null, before) === null);

  const pass = before.map((r) => (r.name === "Lamar Jackson" ? line(r.name, 14.8, "14/21 · 160 pass yds · 2 pass TD") : r));
  const td = vicePlay(before, pass);
  ok("a touchdown pass is a TOUCHDOWN, though it is under six points", td?.kind === "td" && td.name === "Lamar Jackson");
  ok("and the line under it says how much", td != null && vicePlayText(td) === "Lamar Jackson +4.8");

  const run = before.map((r) => (r.name === "Bijan Robinson" ? line(r.name, 10.1, "11 car · 89 rush yds · 12 rec yds") : r));
  ok("a long run with no score is a Big Play", vicePlay(before, run)?.kind === "big");

  const few = before.map((r) => (r.name === "Bijan Robinson" ? line(r.name, 7.2, "10 car · 60 rush yds · 12 rec yds") : r));
  ok("a few yards are nothing", vicePlay(before, few) === null);

  const both = before.map((r) =>
    r.name === "Lamar Jackson" ? line(r.name, 14.2, "13/20 · 150 pass yds · 2 pass TD")
    : line(r.name, 12, "12 car · 108 rush yds · 12 rec yds"));
  ok("a touchdown beats a bigger big play", vicePlay(before, both)?.kind === "td");

  const correction = before.map((r) => (r.name === "Lamar Jackson" ? line(r.name, 6, "12/18 · 140 pass yds") : r));
  ok("a stat correction taking a score away is nothing", vicePlay(before, correction) === null);

  const finished = pass.map((r) => ({ ...r, live: false }));
  ok("a player not in a live game is nothing", vicePlay(before, finished) === null);

  const newcomer = [...before, line("Zay Flowers", 9, "4 tgt · 3 rec · 62 rec yds · 1 rec TD")];
  ok("a player with no prior reading is nothing", vicePlay(before, newcomer) === null);
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
