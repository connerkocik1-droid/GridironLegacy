import { COACHES, PLAYERS } from "../../data/daily7-data";
import {
  CALENDAR, DAY_ONE, POSITIONS, THEMES, bestLineup, boardFor, dailySeed, dayNumber, dealFor,
  fitCount, inHall, poolFrom, replay, scoreOf, shareText, themeOf, validPicks, type Position,
} from "../daily7";

let failed = 0;
const ok = (label: string, got: boolean, detail = "") => {
  console.log(`${got ? "PASS" : "FAIL"}  ${label}${got || !detail ? "" : ` — ${detail}`}`);
  if (!got) failed++;
};
const eq = (label: string, got: unknown, want: unknown) =>
  ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

const pool = poolFrom(PLAYERS, COACHES);
const deal = (day: number) => dealFor(pool, dailySeed(day), themeOf(day), day);

console.log("\n--- the calendar ---");
eq("twenty-three days", CALENDAR.length, 23);
ok("every day has a theme that exists", CALENDAR.every((t) => t in THEMES));
eq("day one", dayNumber(new Date(`${DAY_ONE}T17:00:00Z`)), 1);
eq("the day turns over at midnight Eastern, not before", dayNumber(new Date("2026-12-25T04:59:00Z")), 1);
eq("and not after", dayNumber(new Date("2026-12-25T05:00:00Z")), 2);
eq("daylight saving does not skip or repeat a day", [dayNumber(new Date("2027-03-14T16:00:00Z")), dayNumber(new Date("2027-03-15T16:00:00Z"))], [81, 82]);
eq("the calendar repeats", themeOf(24), CALENDAR[0]);

console.log("\n--- everybody gets the same cards ---");
eq("the same day deals the same coaches", deal(3).coaches, deal(3).coaches);
eq("the same picks see the same boards", replay(deal(3), [1, 2, 3, 4, 5, 0, 1]), replay(deal(3), [1, 2, 3, 4, 5, 0, 1]));
ok("the next day does not", JSON.stringify(deal(1).coaches) !== JSON.stringify(deal(24).coaches));

console.log("\n--- a new pool every day ---");
const seenOn = (day: number) => {
  const d = deal(day);
  const seen = new Set<string>();
  const filled: Position[] = [];
  while (filled.length < 6) {
    const board = boardFor(d, filled);
    board.cards.forEach((x) => seen.add(x.id));
    filled.push(board.cards[(day + filled.length) % 6].pos);
  }
  return seen;
};
let again = 0;
for (let day = 2; day <= 231; day++) {
  const before = seenOn(day - 1);
  again += [...seenOn(day)].filter((id) => before.has(id)).length;
}
ok("about one man in thirty-six comes back the next day, or fewer", again / 230 <= 1.2, `${(again / 230).toFixed(2)} a day`);
ok("the same theme a cycle later is a different pool", JSON.stringify(deal(1).cards) !== JSON.stringify(deal(24).cards));

console.log("\n--- Hall of Fame day ---");
const hallDay = CALENDAR.indexOf("All Hall of Famers") + 1;
ok("every player on every card is in the Hall", [0, 1, 2, 3].every((c) => Object.values(deal(hallDay + c * 23).cards).flat(2).every(inHall)));
ok("and so is every coach", [0, 1, 2, 3].every((c) => deal(hallDay + c * 23).coaches.every((x) => (x.flags & 4) > 0)));

console.log("\n--- every board, on every theme ---");
const problems: string[] = [];
let widest = 0;
for (let day = 1; day <= 92; day++) {
  const d = deal(day);
  const name = themeOf(day);
  const theme = THEMES[name];
  if (new Set(d.coaches.map((c) => c.name)).size !== 6) problems.push(`day ${day}: coaches repeat`);
  const filled: Position[] = [];
  let hall = 0;
  while (filled.length < 6) {
    const board = boardFor(d, filled);
    const spots = new Set(board.cards.map((x) => x.pos));
    if (board.cards.length !== 6 || board.cards.some((x) => !x)) problems.push(`day ${day}: short board`);
    if (new Set(board.cards.map((x) => x.id)).size !== 6) problems.push(`day ${day}: a man twice`);
    if ([...spots].some((p) => filled.includes(p))) problems.push(`day ${day}: a spot already filled`);
    if (!d.divisions && board.cards.some((x) => !theme.player(x))) problems.push(`day ${day}: off theme`);
    if (board.hall) {
      hall++;
      if (spots.size > 2 || !board.cards.every(inHall)) problems.push(`day ${day}: bad hall spin`);
    } else {
      const r = board.cards.map((x) => x.rating);
      widest = Math.max(widest, Math.max(...r) - Math.min(...r));
    }
    filled.push(board.cards[(day * 7 + filled.length) % 6].pos);
  }
  if (hall > 2) problems.push(`day ${day}: ${hall} hall spins`);
}
eq("no problems in 92 days", problems, []);
ok("nobody on a board is a giveaway", widest <= 18, `widest gap ${widest}`);

console.log("\n--- coaches and players share a scale ---");
ok("every overall is 66 to 99", pool.coaches.every((c) => c.overall >= 66 && c.overall <= 99));
ok("best resume first", pool.coaches.every((c, i, l) => !i || l[i - 1].overall >= c.overall));
const spreads = Array.from({ length: 92 }, (_, i) => { const o = deal(i + 1).coaches.map((c) => c.overall); return Math.max(...o) - Math.min(...o); });
ok("a board of coaches is of one calibre", Math.max(...spreads) <= 12, `widest ${Math.max(...spreads)}`);

console.log("\n--- scoring ---");
const d1 = deal(1);
const run = replay(d1, [0, 0, 0, 0, 0, 0, 0]);
eq("seven picks fill every spot once", run.players.map((x) => x.pos).sort(), [...POSITIONS].sort());
const best = bestLineup(d1);
eq("the best lineup adds up", scoreOf(best.coach, best.players), best.score);
eq("a fit is worth three", scoreOf(run.coach!, run.players) - run.coach!.overall - run.players.reduce((n, x) => n + x.rating, 0), 3 * fitCount(run.coach!, run.players));
let beaten = false;
for (let i = 0; i < 400; i++) {
  const r = replay(d1, [0, 1, 2, 3, 4, 5, 6].map((k) => (i * (k + 3) + k * k) % 6));
  if (scoreOf(r.coach!, r.players) > best.score) beaten = true;
}
ok("and nothing beats it", !beaten);
ok("picks from outside the game are refused", ![[6], [-1], [1.5], ["0"], Array(8).fill(0), "0", null].some(validPicks));

console.log("\n--- the text ---");
eq("score, theme and date", shareText(589, 1), "I just scored 589 on Daily 7's. Today's theme: Modern (2000+) (December 24, 2026)\nhttps://www.pylonn.app/Daily7");

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
