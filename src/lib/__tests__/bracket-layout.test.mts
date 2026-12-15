import { bracketLayout, bracketOrder, consolationLayout, toiletLayout, wildCardPairs, type BracketGameIn, type BracketTeam } from "../bracket-layout";

let failed = 0;
const eq = (label: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!pass) failed++;
};

const TEAMS: BracketTeam[] = ["ORBT", "FLUX", "BLZ", "TITN", "HELX", "NOVA"].map((abbr, i) => ({
  id: abbr.toLowerCase(), seed: i + 1, abbr, franchise: abbr,
}));
const show = (layout: ReturnType<typeof bracketLayout>) =>
  layout.columns.map((c) => c.boxes.map((b) => (b.bye ? `bye:${b.lines[0].team?.seed}` : b.lines.map((l) => l.team?.seed ?? "?").join("v"))).join(" "));

console.log("--- the order ---");
eq("eight lines in standard order", bracketOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
eq("four", bracketOrder(4), [1, 4, 2, 3]);

console.log("\n--- nothing played ---");
{
  const layout = bracketLayout({ teams: TEAMS, games: [], roundWeeks: [15, 16, 17] });
  eq("six: byes for 1 and 2, then 4 v 5 and 3 v 6; the rested in the semi-finals, the rest TBD", show(layout),
    ["bye:1 4v5 bye:2 3v6", "1v? 2v?", "?v? ?v?"]);
  eq("columns named from the end, with their weeks", layout.columns.map((c) => `${c.title}@${c.week}`),
    ["Wild card@15", "Semi-finals@16", "Championship@17"]);
  eq("and no champion", layout.champion, null);
}

const game = (id: string, round: number, week: number, home: string, away: string, final: boolean, winner: string | null, hp = 0, ap = 0): BracketGameIn =>
  ({ id, round, week, final, winner, home: { id: home, points: hp }, away: { id: away, points: ap } });

console.log("\n--- the wild card played, with an upset ---");
{
  const games = [
    game("a", 1, 15, "titn", "helx", true, "titn", 110, 100),
    game("b", 1, 15, "blz", "nova", true, "nova", 90, 120),
    // Reseeded: 1 plays the lowest left (6), 2 plays 4.
    game("c", 2, 16, "orbt", "nova", false, null),
    game("d", 2, 16, "flux", "titn", false, null),
  ];
  const layout = bracketLayout({ teams: TEAMS, games });
  eq("the semi-finals as drawn, each level with its top team", show(layout), ["bye:1 4v5 bye:2 3v6", "1v6 2v4", "?v? ?v?"]);
  eq("the winner and loser are marked", layout.columns[0].boxes[3].lines.map((l) => [l.team?.abbr, l.won, l.lost]),
    [["BLZ", false, true], ["NOVA", true, false]]);
}

console.log("\n--- the whole thing ---");
{
  const games = [
    game("a", 1, 15, "titn", "helx", true, "titn"),
    game("b", 1, 15, "blz", "nova", true, "blz"),
    game("c", 2, 16, "orbt", "titn", true, "orbt"),
    game("d", 2, 16, "flux", "blz", true, "blz"),
    game("e", 3, 17, "orbt", "blz", true, "blz"),
  ];
  const third = { ...game("f", 3, 17, "titn", "flux", true, "flux"), forPlace: 3 };
  const layout = bracketLayout({ teams: TEAMS, games, thirdPlace: third });
  eq("every round filled in, the game for 3rd under the final", show(layout), ["bye:1 4v5 bye:2 3v6", "1v4 2v3", "1v3 2v4"]);
  eq("which says what it is for", layout.columns[2].boxes[1].caption, "3RD PLACE");
  eq("the final's winner is the champion, not the 3rd-place winner", layout.champion?.abbr, "BLZ");
  const waiting = bracketLayout({ teams: TEAMS, games: games.slice(0, 4) });
  eq("before it is drawn, the game for 3rd waits on the semi losers",
    waiting.columns[2].boxes[1].lines.map((l) => l.placeholder), ["Semi loser", "Semi loser"]);
}

console.log("\n--- four teams, no byes ---");
eq("1 v 4 and 2 v 3, then the final and the game for 3rd", show(bracketLayout({ teams: TEAMS.slice(0, 4), games: [] })), ["1v4 2v3", "?v? ?v?"]);
eq("two teams is a final and nothing else", show(bracketLayout({ teams: TEAMS.slice(0, 2), games: [] })), ["1v2"]);

console.log("\n--- the consolation ---");
{
  const TEN: BracketTeam[] = Array.from({ length: 10 }, (_, i) => ({ id: `t${i + 1}`, seed: i + 1, abbr: `T${i + 1}`, franchise: `Team ${i + 1}` }));
  const label = (l: { team: BracketTeam | null; placeholder?: string }) => l.team?.seed ?? l.placeholder ?? "?";
  const cols = (layout: NonNullable<ReturnType<typeof consolationLayout>>) =>
    layout.columns.map((c) => c.boxes.map((b) => b.lines.map(label).join(" v ")).join(" | "));

  eq("a six-team field has two wild-card games, 4 v 5 then 3 v 6", wildCardPairs(6), [[4, 5], [3, 6]]);

  const before = consolationLayout({ teams: TEN, field: 6, games: [], wildCardLosers: [], roundWeeks: [15, 16, 17] })!;
  eq("round one: a drop-in slot above each game, 7 v 10 and 8 v 9", cols(before)[0], "Loser 4 v 5 | 7 v 10 | Loser 3 v 6 | 8 v 9");
  eq("the semis wait on a wild-card loser and a winner", cols(before)[1], "Wild card loser v R1 winner | Wild card loser v R1 winner");
  eq("and the last round is for 5th", before.columns[2].title, "5th place");
  eq("with the semi losers' game for 7th beneath", [before.columns[2].boxes[1].caption, cols(before)[2]],
    ["7TH PLACE", "? v ? | Semi loser v Semi loser"]);
  eq("one week a round", before.columns.map((c) => c.week), [15, 16, 17]);

  const g = (id: string, round: number, h: number, a: number, winner: number | null): BracketGameIn => ({
    id, week: 14 + round, round, final: winner != null, winner: winner ? `t${winner}` : null,
    home: { id: `t${h}`, points: 100 }, away: { id: `t${a}`, points: 90 },
  });
  const after = consolationLayout({
    teams: TEN, field: 6,
    games: [g("c1", 1, 7, 10, 10), g("c2", 1, 8, 9, 8), g("s1", 2, 5, 10, null), g("s2", 2, 6, 8, null)],
    wildCardLosers: [TEN[4], TEN[5]],
    roundWeeks: [15, 16, 17],
  })!;
  eq("the wild-card losers fill their slots", cols(after)[0], "5 | 7 v 10 | 6 | 8 v 9");
  eq("tagged as wild cards", after.columns[0].boxes[0].tag, "WC");
  eq("the drawn semis, reseeded", cols(after)[1], "5 v 10 | 6 v 8");

  const done = consolationLayout({
    teams: TEN, field: 6,
    games: [
      g("c1", 1, 7, 10, 10), g("c2", 1, 8, 9, 8), g("s1", 2, 5, 10, 5), g("s2", 2, 6, 8, 8),
      // Listed 7th first, so the order they arrive in is not what places them.
      { ...g("p7", 3, 6, 10, null), forPlace: 7 }, { ...g("p5", 3, 5, 8, null), forPlace: 5 },
    ],
    wildCardLosers: [TEN[4], TEN[5]],
    roundWeeks: [15, 16, 17],
  })!;
  eq("the game for 5th on top and the game for 7th beneath", cols(done)[2], "5 v 8 | 6 v 10");

  eq("another shape is left to the list", consolationLayout({ teams: TEN.slice(0, 8), field: 6, games: [], wildCardLosers: [], roundWeeks: [] }), null);

  const tb = toiletLayout({ teams: TEN, game: null, placeholders: ["Loser 7 v 10", "Loser 8 v 9"], weeks: [16, 17] });
  eq("the toilet bowl before it is drawn", tb.columns[0].boxes[0].lines.map(label), ["Loser 7 v 10", "Loser 8 v 9"]);
  eq("over two weeks", tb.columns[0].weekLabel, "WEEKS 16–17");
  const played = toiletLayout({
    teams: TEN,
    game: { id: "tb", week: 16, final: true, winner: "t7", home: { id: "t9", points: 195 }, away: { id: "t7", points: 200 } },
    placeholders: ["", ""], weeks: [16, 17],
  });
  eq("after it, on the totals, the better seed on top", played.columns[0].boxes[0].lines.map((l) => [l.team?.seed, l.points, !!l.won]), [[7, 200, true], [9, 195, false]]);
}

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
