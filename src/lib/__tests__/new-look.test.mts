import assert from "node:assert/strict";
import { appTabFor, APP_TABS, PLAYOFF_TABS, subTabFor } from "../app-tabs";
import { leadPath } from "../lead-path";
import { shortLine } from "../short-line";
import { gameLine, playerGame } from "../player-game";
import type { Game } from "../espn";

const same = (label: string, got: unknown, want: unknown) => {
  assert.deepEqual(got, want, label);
  console.log(`PASS  ${label}`);
};

// ---- the tabs
same("four doors", APP_TABS.map((t) => t.label), ["Home", "League", "Manager", "Arcade"]);
same("the playoffs open Home on the bracket", PLAYOFF_TABS[0].href, "/playoffs");
same("and only Home changes", PLAYOFF_TABS.slice(1), APP_TABS.slice(1));
same("the standings are still Home's in the playoffs", subTabFor(PLAYOFF_TABS[0], "/standings")?.label, "Playoffs");
for (const [path, tab] of [["/lineup", "home"], ["/game/401", "home"], ["/player/x", "league"], ["/team/m1", "league"], ["/draft-order", "league"], ["/trades", "manager"], ["/activity", "manager"], ["/Daily7", "arcade"]] as const) {
  same(`${path} belongs to ${tab}`, appTabFor(path)?.id, tab);
}
same("the draft room lights nothing", appTabFor("/draft"), null);
same("the commissioner's desk lights nothing", appTabFor("/commissioner"), null);

// ---- the lead down the field
const xs = (line: string) => [...line.matchAll(/ (-?[\d.]+) [\d.]+(?=C|$)/g)].map((m) => Number(m[1]));
const ahead = leadPath([[10, 0], [10, 0], [0, 5]]);
assert.ok(ahead.end < 0, "the left side ahead ends on the left");
assert.ok(leadPath([[0, 9]]).end > 0, "the right side ahead ends on the right");
same("level ends in the middle", Math.abs(leadPath([[5, 5], [2, 2]]).end), 0);
same("a rout stays on the field", leadPath([[90, 0]]).end, -30);
same("no slots draws nothing off the field", leadPath([]), { line: "M0 0", end: 0 });
assert.ok(xs(ahead.line).every((x) => Math.abs(x) <= 32));
console.log("PASS  the lead leans to whoever has it");

// ---- stat lines
same("a receiver", shortLine("11 tgt · 9 rec · 140 rec yds · 1 rec TD", "WR"), "9 for 140, 1 TD");
same("a back who runs", shortLine("18 car · 104 rush yds · 2 rec · 22 rec yds · 1 rush TD · 1 rec TD", "RB"), "126 yd, 2 TD");
same("a quarterback", shortLine("24/38 · 312 pass yds · 41 rush yds · 3 pass TD · 1 INT", "QB"), "353 yd, 3 TD");
same("a kicker", shortLine("3/4 FG · 2/2 XP", "K"), "3 FG, 2 XP");
same("a defense", shortLine("4 sack · 1 FR · 2 INT · 17 pts allowed", "D/ST"), "4 sacks, 3 TO, 17 pts");
same("one it cannot read is left alone", shortLine("DNP", "WR"), "DNP");
same("nothing is nothing", shortLine("", "WR"), "");

// ---- a bye is not the same as not knowing
const club = (abbrev: string) => ({ abbrev, name: abbrev, score: 0, homeAway: "home", winner: false, logo: "" }) as Game["home"];
const bal: Game = { id: "1", date: "2027-01-01T01:15:00Z", week: 17, seasonType: 2, state: "pre", completed: false, statusDetail: "", home: club("CIN"), away: club("BAL"), situation: null };
const slate = { games: [bal], week: 17 };
same("no games held for the week says nothing about anybody", playerGame("BAL", null, { games: [], week: null }, 17), null);
same("nor does another week's slate", playerGame("DET", null, { games: [bal], week: 17 }, 16), null);
same("and nothing is what the row says", gameLine(null), "");
same("a club missing from the week we do hold is on its bye", playerGame("DET", null, slate, 17), "bye");
same("the slate answers when the league has not stored the game", (playerGame("BAL", null, slate, 17) as { against: string }).against, "@ CIN");
same("home and away the right way round", (playerGame("CIN", null, slate, 17) as { against: string }).against, "v BAL");
same("the league's own game comes first", (playerGame("BAL", { state: "post", opponent: "KC", away: false, startsAt: "", left: 0 }, slate, 17) as { against: string }).against, "v KC");
same("a free agent has no bye", playerGame("FA", null, slate, 17), null);
