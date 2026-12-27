import { COACHES, PLAYERS } from "../../data/daily7-data";
import { REFRESHES } from "../../data/daily7-season";
import {
  CALENDAR, DAY_ONE, SLOTS, THEMES, bestLineup, boardFor, challengeCode, dailySeed, dayNumber, dealFor, fieldOf,
  fitCount, fits, gradesOf, inHall, nextGameAt, poolFrom, readChallenge, replay, rowsFor, scoreFrom, shareText, slotFor, slotsOf,
  standing, themeOf, totalOf, validPicks, worth, type Slot,
} from "../daily7";
import { faceKey, faceOf, sized } from "../daily7-faces";
import { facesFrom } from "../daily7-sheet";
import { streakTo, summarize, withDay, type History } from "../daily7-history";
import { headshot } from "../../data/league-data";
// @ts-expect-error a plain script, with no types of its own
import { everybody, match, parseCsv, standIns } from "../../../scripts/daily7-headshots.mjs";

let failed = 0;
const ok = (label: string, got: boolean, detail = "") => {
  console.log(`${got ? "PASS" : "FAIL"}  ${label}${got || !detail ? "" : ` — ${detail}`}`);
  if (!got) failed++;
};
const eq = (label: string, got: unknown, want: unknown) =>
  ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);

const pool = poolFrom(PLAYERS, COACHES);
/** Dealt once each: the same day comes up many times below. */
const dealt = new Map<number, ReturnType<typeof dealFor>>();
const deal = (day: number) => {
  const known = dealt.get(day) ?? dealFor(pool, dailySeed(day), themeOf(day), day);
  dealt.set(day, known);
  return known;
};

console.log("\n--- the calendar ---");
eq("twenty-three days", CALENDAR.length, 23);
ok("every day has a theme that exists", CALENDAR.every((t) => t in THEMES));
eq("day one", dayNumber(new Date(`${DAY_ONE}T17:00:00Z`)), 1);
eq("the day turns over at midnight Eastern, not before", dayNumber(new Date("2026-12-25T04:59:00Z")), 1);
eq("and not after", dayNumber(new Date("2026-12-25T05:00:00Z")), 2);
eq("daylight saving does not skip or repeat a day", [dayNumber(new Date("2027-03-14T16:00:00Z")), dayNumber(new Date("2027-03-15T16:00:00Z"))], [81, 82]);
eq("the calendar repeats", themeOf(24), CALENDAR[0]);

console.log("\n--- everybody gets the same cards ---");
const again3 = dealFor(pool, dailySeed(3), themeOf(3), 3);
eq("the same day deals the same coaches", deal(3).coaches, again3.coaches);
eq("the same picks see the same boards", replay(deal(3), [1, 2, 3, 4, 5, 0, 1]), replay(again3, [1, 2, 3, 4, 5, 0, 1]));
ok("the next day does not", JSON.stringify(deal(1).coaches) !== JSON.stringify(deal(24).coaches));

console.log("\n--- a new pool every day ---");
const seenOn = (day: number) => {
  const d = deal(day);
  const seen = new Set<string>();
  const filled: Slot[] = [];
  while (filled.length < 6) {
    const board = boardFor(d, filled);
    board.cards.forEach((x) => seen.add(x.id));
    filled.push(slotFor(board.cards[(day + filled.length) % 6].pos, filled)!);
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
  const filled: Slot[] = [];
  let hall = 0;
  while (filled.length < 6) {
    const board = boardFor(d, filled);
    const spots = new Set(board.cards.map((x) => x.pos));
    if (board.cards.length !== 6 || board.cards.some((x) => !x)) problems.push(`day ${day}: short board`);
    if (new Set(board.cards.map((x) => x.id)).size !== 6) problems.push(`day ${day}: a man twice`);
    if ([...spots].some((p) => !slotFor(p, filled))) problems.push(`day ${day}: a spot already filled`);
    if (!d.divisions && board.cards.some((x) => !theme.player(x))) problems.push(`day ${day}: off theme`);
    if (board.hall) {
      hall++;
      if (spots.size > 2 || !board.cards.every(inHall)) problems.push(`day ${day}: bad hall spin`);
    } else {
      const r = board.cards.map((x) => x.rating);
      widest = Math.max(widest, Math.max(...r) - Math.min(...r));
    }
    filled.push(slotFor(board.cards[(day * 7 + filled.length) % 6].pos, filled)!);
  }
  if (hall > 2) problems.push(`day ${day}: ${hall} hall spins`);
}
eq("no problems in 92 days", problems, []);
ok("nobody on a board is a giveaway", widest <= 18, `widest gap ${widest}`);

console.log("\n--- nobody can be picked twice ---");
// Every order the spots can fill in, on every theme and then some.
const twice: string[] = [];
for (let day = 1; day <= 69; day++) {
  const d = deal(day);
  const walk = (filled: Slot[], offered: Map<string, string>) => {
    if (filled.length === 6) return;
    const cards = boardFor(d, filled).cards;
    for (const x of cards) if (offered.get(x.id)) twice.push(`day ${day}: ${x.name}`);
    const bySlot = new Map<Slot, typeof cards>();
    for (const x of cards) { const slot = slotFor(x.pos, filled)!; bySlot.set(slot, [...(bySlot.get(slot) ?? []), x]); }
    // Any one of these could be the man taken here, so none may be offered again.
    for (const [slot, men] of bySlot) walk([...filled, slot], new Map([...offered, ...men.map((x) => [x.id, x.name] as const)]));
  };
  walk([], new Map());
}
eq("in any order, in 69 days", [...new Set(twice)], []);

console.log("\n--- coaches and players share a scale ---");
ok("every overall is 66 to 99", pool.coaches.every((c) => c.overall >= 66 && c.overall <= 99));
ok("best resume first", pool.coaches.every((c, i, l) => !i || l[i - 1].overall >= c.overall));
const spreads = Array.from({ length: 92 }, (_, i) => { const o = deal(i + 1).coaches.map((c) => c.overall); return Math.max(...o) - Math.min(...o); });
ok("a board of coaches is of one calibre", Math.max(...spreads) <= 12, `widest ${Math.max(...spreads)}`);

console.log("\n--- scoring ---");
const d1 = deal(1);
const run = replay(d1, [0, 0, 0, 0, 0, 0, 0]);
eq("seven picks fill every spot once", slotsOf(run.players).sort(), [...SLOTS].sort());
eq("a back takes RB, then Flex, then nothing", [slotFor("RB", []), slotFor("RB", ["RB"]), slotFor("RB", ["RB", "FX"])], ["RB", "FX", null]);
eq("a receiver or tight end takes WR/TE, then Flex", [slotFor("TE", []), slotFor("WR", ["WT"]), slotFor("TE", ["WT", "FX"])], ["WT", "FX", null]);
const best = bestLineup(d1);
eq("the best lineup adds up", totalOf(best.coach, best.players), best.total);
eq("a fit is worth three", totalOf(run.coach!, run.players) - run.coach!.overall - run.players.reduce((n, x) => n + x.rating, 0), 3 * fitCount(run.coach!, run.players));
let beaten = false;
for (let i = 0; i < 400; i++) {
  const r = replay(d1, [0, 1, 2, 3, 4, 5, 6].map((k) => (i * (k + 3) + k * k) % 6));
  if (totalOf(r.coach!, r.players) > best.total) beaten = true;
}
ok("and nothing beats it", !beaten);

console.log("\n--- 0 to 100 ---");
const field = fieldOf(d1);
eq("the top of the scale is the best lineup", field.best, best.total);
// The long way round: play every one of the 6^7 lineups and count.
const totals: number[] = [];
for (const c of d1.coaches) {
  const boards = new Map<string, ReturnType<typeof boardFor>["cards"]>();
  const play = (filled: Slot[], sum: number) => {
    if (filled.length === 6) { totals.push(sum); return; }
    const key = [...filled].sort().join();
    const cards = boards.get(key) ?? boardFor(d1, filled).cards;
    boards.set(key, cards);
    for (const x of cards) play([...filled, slotFor(x.pos, filled)!], sum + worth(x, c));
  };
  play([], c.overall);
}
eq("there are 279,936 of them", totals.length, 6 ** 7);
eq("the worst is the bottom of the scale", totals.reduce((a, b) => Math.min(a, b)), field.worst);
const middle = Math.round((field.best + field.worst) / 2);
ok("and the comparison is the true share", Math.abs(field.below(middle) - totals.filter((t) => t < middle).length / totals.length) < 1e-9);
eq("only the ends score 0 and 100", [field.worst, field.worst + 1, field.best - 1, field.best].map((t) => scoreFrom(t, field)), [0, 1, 99, 100]);
eq("in words", [standing(field.worst, field), standing(field.best, field)], ["Worse than nearly every lineup", "The best lineup possible"]);
let sum = 0;
for (let day = 1; day <= 23; day++) {
  const d = deal(day);
  const f = fieldOf(d);
  for (let i = 0; i < 40; i++) {
    const r = replay(d, [0, 1, 2, 3, 4, 5, 6].map((k) => (Math.imul(day * 40 + i, 2654435761 + k * 40503) >>> 7) % 6));
    sum += scoreFrom(totalOf(r.coach!, r.players), f);
  }
}
ok("picking blind lands near the middle", sum / 920 > 38 && sum / 920 < 58, (sum / 920).toFixed(1));

console.log("\n--- challenges ---");
const sentPicks = [5, 0, 3, 2, 1, 4, 5];
for (const day of [1, 4, 23, 400]) eq(`day ${day} survives the link`, readChallenge(challengeCode(day, sentPicks)), { day, picks: sentPicks });
eq("leading zeros too", readChallenge(challengeCode(2, [0, 0, 0, 0, 0, 0, 0])), { day: 2, picks: [0, 0, 0, 0, 0, 0, 0] });
eq("anything else is ignored", ["", "hello", "zzzzzzz", "../../x", null, undefined].map((c) => readChallenge(c)), Array(6).fill(null));

console.log("\n--- the season in progress ---");
eq("days already played deal from the rows they had", rowsFor(REFRESHES[0].from - 1, PLAYERS, REFRESHES), PLAYERS);
const after = rowsFor(REFRESHES[0].from, PLAYERS, REFRESHES);
eq("later days swap that season and nothing else", [after.filter((r) => r[3] === 2026).length, after.filter((r) => r[3] !== 2026).length], [REFRESHES[0].players.length, PLAYERS.filter((r) => r[3] !== 2026).length]);
ok("refreshes are in order, and all of one season each", REFRESHES.every((r, i) => (!i || REFRESHES[i - 1].from < r.from) && r.players.every((p) => p[3] === r.season)));

console.log("\n--- the clock and the record ---");
eq("the next game opens at midnight Eastern", nextGameAt(new Date("2026-12-27T10:30:00Z")), Date.parse("2026-12-28T05:00:00Z"));
eq("on the day the clocks go back too", nextGameAt(new Date("2027-11-07T05:30:00Z")), Date.parse("2027-11-08T05:00:00Z"));
const played: History = { days: [1, 2, 3, 5, 6], results: { 5: { score: 40, picks: sentPicks }, 6: { score: 80, picks: sentPicks } } };
eq("a streak runs to today", streakTo(6, played.days), 2);
eq("and is not lost before today's game", streakTo(7, played.days), 2);
eq("but is after a day missed", streakTo(8, played.days), 0);
eq("the summary", (({ played: n, streak, longest, average, best: top }) => [n, streak, longest, average, top])(summarize(played, 6)), [5, 2, 3, 60, 80]);
eq("the first score for a day stands", withDay(played, 6, { score: 99, picks: sentPicks }).results[6].score, 80);

ok("picks from outside the game are refused", ![[6], [-1], [1.5], ["0"], Array(8).fill(0), "0", null].some(validPicks));

console.log("\n--- the right man's face ---");
const cardOf = (name: string, season: number) => Object.values(pool.players).flat().find((x) => x.name === name && x.season === season)!;
ok("the league does have a Jacoby Jones and a Kyle Williams", Boolean(headshot("Jacoby Jones") && headshot("Kyle Williams")));
eq("but not the 2010 Texan", faceOf(cardOf("Jacoby Jones", 2010), {}, 2026), "");
eq("nor the 2013 Bill", faceOf(cardOf("Kyle Williams", 2013), {}, 2026), "");
eq("a man it does have keeps his", faceOf(cardOf("Jared Goff", 2019), {}, 2026), headshot("Jared Goff"));
eq("a suffix does not lose a man his picture", faceOf(cardOf("James Cook", 2025), {}, 2026), headshot("James Cook III"));
eq("nor does a nickname", Boolean(faceOf(cardOf("Marquise Brown", 2021), {}, 2026)), Boolean(headshot("Hollywood Brown") || headshot("Marquise Brown")));
eq("nor give a father his son's", ["Frank Gore", "Marvin Harrison", "Michael Pittman"].map((n) => faceOf(Object.values(pool.players).flat().find((x) => x.name === n && x.season < 2010)!, {}, 2026)), ["", "", ""]);
const texan = cardOf("Jacoby Jones", 2010);
eq("a picture filed under his own id comes first", faceOf(texan, { [faceKey(texan)]: "/his.png" }, 2026), "/his.png");
const men = everybody() as { key: string; name: string; position: string }[];
eq("everybody has a key of his own", new Set(men.map((m) => m.key)).size, men.length);
const csv = [
  "gsis_id,display_name,position,rookie_season,last_season,headshot",
  `${texan.id},"Jones, Jacoby",WR,2007,2015,https://example.com/a.png`,
  ",Champ Bailey,CB,1999,2013,https://example.com/b.png",
  ",Champ Bailey,LB,2019,2020,https://example.com/wrong.png",
  ",Dan Campbell,TE,1999,2009,https://example.com/playing-days.png",
  ",Andy Reid,HC,,,https://example.com/c.png",
  ",Jared Goff,QB,2016,2026,javascript:alert(1)",
].join("\r\n");
const got = match(men, parseCsv(csv)) as { found: Record<string, string>; unusable: number };
eq("matched by id", got.found[texan.id], "https://example.com/a.png");
eq("matched by name, in the years he played", men.filter((m) => m.name === "Champ Bailey").map((m) => got.found[m.key]), men.filter((m) => m.name === "Champ Bailey").map(() => "https://example.com/b.png"));
eq("a coach is not given his playing photo", got.found["HC:Dan Campbell"], undefined);
eq("a coach's own row is his", got.found["HC:Andy Reid"], "https://example.com/c.png");
eq("anything but a picture address is refused", got.unusable, 1);
eq("a picture several men share is nobody's", standIns({ a: "helmet", b: "helmet", c: "helmet", d: "his", e: null, f: null, g: null }), ["a", "b", "c"]);
eq("asked for at the width it is drawn", sized("https://static.www.nfl.com/image/private/f_auto,q_auto/league/x", 600), "https://static.www.nfl.com/image/private/f_auto,q_auto,w_600/league/x");
eq("other addresses are left alone", sized("/his.png", 600), "/his.png");

console.log("\n--- the photo sheet ---");
const sheet = [
  'Daily 7\'s headshots,,,,', '"Paste a link, in the yellow column",,,,', ",,,,",
  "Player,Position,Photo link,Preview,ID",
  `"Jones, Jacoby",WR,https://example.com/new.png,,${texan.id}`,
  "Andy Reid,HC, https://example.com/reid.jpg ,,HC:Andy Reid",
  "Mike Smith,HC,,,HC:Mike Smith",
  "Tom Landry,HC,http://example.com/not-secure.jpg,,HC:Tom Landry",
  "Jared Goff,QB,None,,goff",
].join("\r\n");
eq("reads the links, under notes and out of order", facesFrom(sheet), { [texan.id]: "https://example.com/new.png", "HC:Andy Reid": "https://example.com/reid.jpg", goff: "none" });
eq("the sheet wins over a photo loaded earlier", faceOf(texan, { ...{ [texan.id]: "/old.png" }, ...facesFrom(sheet) }, 2026), "https://example.com/new.png");
eq("none puts the portrait back", faceOf(cardOf("Jared Goff", 2019), { [cardOf("Jared Goff", 2019).id]: "none" }, 2026), "");
ok("a page that is not the sheet is refused", (() => { try { facesFrom("<html>Sign in</html>"); return false; } catch { return true; } })());

console.log("\n--- the text ---");
const picks = [0, 1, 2, 3, 4, 5, 0];
const mine = replay(d1, picks);
const grades = gradesOf(mine);
eq("a square for every player", grades.length, 6);
// Whatever the day dealt, a square has to agree with the card it stands for.
const wrong: string[] = [];
for (let i = 0; i < 300; i++) {
  const r = replay(deal(1 + (i % 23)), [0, 1, 2, 3, 4, 5, 6].map((k) => (i * (k + 3) + k * k) % 6));
  gradesOf(r).forEach((g, k) => {
    const x = r.players[k];
    const top = r.boards[k].cards.every((c) => worth(c, r.coach!) <= worth(x, r.coach!));
    const want = !fits(r.coach!, x) ? "normal" : top ? "both" : "fit";
    if (g !== want) wrong.push(`${x.name}: ${g}, not ${want}`);
  });
}
eq("purple fits and is the best, gold fits, white is neither", wrong, []);
const code = challengeCode(1, picks);
eq("what gets texted", shareText({ score: 72, place: "Better than 84% of lineups", grades: ["both", "fit", "normal", "normal", "both", "fit"], theme: themeOf(1), day: 1, streak: 3, code }), [
  "I scored 72/100 on Daily 7's 🏈", "Better than 84% of lineups, 3-day streak", "", "🟪🟨⬜⬜🟪🟨", "", "Theme: Modern (2000+), Dec 24", "Can you beat it?", `https://www.pylonn.app/Daily7?c=${code}`,
].join("\n"));
ok("and it names nobody", ![mine.coach!, ...mine.players].some((x) => shareText({ score: 1, place: "", grades, theme: themeOf(1), day: 1, code }).includes(x.name)));
ok("a practice round has no link to follow", !shareText({ score: 1, place: "", grades, theme: "All NFL" }).includes("http"));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
