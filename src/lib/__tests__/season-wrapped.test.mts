import { wrapInput, wrapped, type WrapRows } from "../season-wrapped-data";
import { deck, wrappedView } from "../season-wrapped-view";

let failed = 0;
const ok = (label: string, cond: boolean) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
  if (!cond) failed++;
};

/**
 * A made-up league of ten: a full season of fixed scores, a draft, one trade
 * and one pickup. `t0` is the best team and `t9` the worst, apart from what
 * each test changes.
 */
const POS = ["QB", "RB", "WR", "TE", "K", "D/ST"];
const id = (i: number) => `t${i}`;
const man = (t: number, p: number) => (POS[p] === "D/ST" ? `City ${t} Owls D/ST` : `Player${t}${p} Last${t}${p}`);
const points = (t: number, p: number, w: number) => 24 - t + p + ((w * 7 + t * 3 + p) % 11);
// t5 and t6 swap running backs in October, and each starts the other's from then on.
const starts = (t: number, p: number, w: number) => man(p === 1 && w > 8 && (t === 5 || t === 6) ? 11 - t : t, p);
const lineup = (t: number, w: number, boost = 0) =>
  POS.map((_, p) => ({ name: starts(t, p, w), slot: POS[p], points: points(t, p, w) + (p === 0 ? boost : 0) }));
const total = (t: number, w: number, boost = 0) => lineup(t, w, boost).reduce((a, l) => a + l.points, 0);

function game(
  week: number,
  h: number,
  a: number,
  extra: Partial<WrapRows["matchups"][number]> = {},
  hb = 0,
  ab = 0,
): WrapRows["matchups"][number] {
  const home = total(h, week, hb);
  const away = total(a, week, ab);
  return {
    week,
    home_manager: id(h),
    away_manager: id(a),
    home_points: home,
    away_points: String(away),
    bracket: "title",
    for_place: null,
    playoff: false,
    final: true,
    winner: home > away ? id(h) : id(a),
    home_starters: lineup(h, week, hb),
    away_starters: lineup(a, week, ab),
    ...extra,
  };
}

/** A season that ends with `champ` and `loser` in the title game. */
function season(champ: number, loser: number, over = true): WrapRows {
  const matchups: WrapRows["matchups"] = [];
  for (let w = 1; w <= 14; w++)
    for (let i = 0; i < 5; i++) {
      const ring = [0, ...Array.from({ length: 9 }, (_, k) => 1 + ((k + w) % 9))];
      matchups.push(game(w, ring[i], ring[9 - i]));
    }
  const post = { playoff: true };
  matchups.push(
    game(15, 2, 5, post),
    game(15, 3, 4, post),
    game(15, 6, 9, { ...post, bracket: "consolation" }),
    game(15, 7, 8, { ...post, bracket: "consolation" }),
  );
  matchups.push(
    game(16, 0, 3, post),
    game(16, 1, 2, post),
    game(16, 4, 6, { ...post, bracket: "consolation" }),
    game(16, 5, 7, { ...post, bracket: "consolation" }),
    game(16, 8, 9, { ...post, bracket: "toilet" }),
  );
  matchups.push(
    game(17, champ, loser, { ...post, for_place: 1, final: over }, 60, 0),
    game(17, 2, 3, { ...post, bracket: "place", for_place: 3, final: over }),
    game(17, 4, 5, { ...post, bracket: "consolation", for_place: 5, final: over }),
    game(17, 6, 7, { ...post, bracket: "consolation", for_place: 7, final: over }),
    game(17, 8, 9, { ...post, bracket: "toilet", for_place: 9, final: over }),
  );
  const order = [champ, loser, 2, 3, 4, 5, 6, 7, 8, 9];
  return {
    managers: Array.from({ length: 10 }, (_, i) => ({
      id: id(i),
      name: `Name${i} Surname`,
      franchise: `Team ${i}`,
      division: i % 2 ? "North" : "South",
    })),
    matchups,
    draft: Array.from({ length: 60 }, (_, n) => ({
      overall: n + 1,
      round: Math.floor(n / 10) + 1,
      manager_id: id(n % 10),
      player_name: man(n % 10, Math.floor(n / 10)),
    })),
    moves: [
      { manager_id: id(4), kind: "add", player_name: "Some Pickup", created_at: "2026-10-01T00:00:00Z" },
      { manager_id: id(4), kind: "drop", player_name: "Somebody Else", created_at: "2026-10-01T00:00:00Z" },
    ],
    trades: [
      {
        from_manager: id(5),
        to_manager: id(6),
        offer: { get: [man(6, 1)], give: [man(5, 1)], getPicks: [], givePicks: [] },
        executed_at: "2026-10-20T12:00:00Z",
        created_at: "2026-10-18T12:00:00Z",
      },
    ],
    scores: Array.from({ length: 10 }, (_, t) => t).flatMap((t) =>
      POS.flatMap((_, p) => Array.from({ length: 17 }, (_, w) => ({ player_name: man(t, p), points: points(t, p, w + 1) }))),
    ),
    players: Array.from({ length: 10 }, (_, t) => t).flatMap((t) =>
      POS.map((pos, p) => ({ name: man(t, p), position: pos, team: p % 2 ? "DET" : "SEA" })),
    ),
    picks: Array.from({ length: 5 }, (_, r) => r + 1).flatMap((round) =>
      Array.from({ length: 10 }, (_, i) => ({
        round,
        origin_manager: id(i),
        manager_id: round === 1 && i === 5 ? id(6) : id(i),
      })),
    ),
    finish: over ? order.map((t, i) => ({ place: i + 1, manager_id: id(t) })) : [],
    field: 6,
    kickoff: "2026-09-10T00:20:00Z",
  };
}

// ------------------------------------------------------------- the lock ---

ok("there is no Wrapped until the final places are written", wrapInput(season(0, 1, false)) === null);
ok("nor for a season with no games", wrapInput({ ...season(0, 1), matchups: [] }) === null);

// ------------------------------------------------------- it follows the result ---

const a = wrapped(2026, wrapInput(season(0, 1))!);
const b = wrapped(2026, wrapInput(season(1, 0))!);
const of = (w: typeof a, t: number) => w.season.m.find((m) => m.id === id(t))!;

ok("the champion is whoever finished first", a.season.final.a === "t0" && b.season.final.a === "t1");
ok("the title score is the winner's first", b.season.final.x > b.season.final.y);
ok("the champion's type is The Champion, either way", of(a, 0).type[0] === "The Champion" && of(b, 1).type[0] === "The Champion");
ok("and the team that lost the title game is not", of(b, 0).type[0] !== "The Champion");
ok("places are the league's own", of(a, 0).place === 1 && of(b, 0).place === 2 && of(a, 9).place === 10);

for (const [label, w] of [
  ["first result", a],
  ["other result", b],
] as const) {
  ok(`${label}: nobody shares a manager type`, new Set(w.season.m.map((m) => m.type[0])).size === 10);
  ok(
    `${label}: everybody has a number of their own`,
    w.season.m.every((m) => m.sig.k !== "" && m.sig.big !== ""),
  );
}

// ------------------------------------------------------------- the figures ---

const top = of(a, 0);
ok(
  "wins and losses add up to the regular season",
  a.season.m.every((m) => m.w + m.l === 14),
);
ok("the league's wins equal its losses", a.season.m.reduce((n, m) => n + m.w, 0) === a.season.m.reduce((n, m) => n + m.l, 0));
ok("points are the regular season's", Math.abs(top.pf - top.weeks.reduce((n, w) => n + w[1], 0)) < 0.01);
ok(
  "the all-play record is nine games a week",
  a.season.m.every((m) => m.ap[0] + m.ap[1] === 14 * 9),
);
ok("the seeds are one to ten", [...a.season.m.map((m) => m.seed)].sort((x, y) => x - y).join() === "1,2,3,4,5,6,7,8,9,10");
ok("a top seed's bye is a bye", of(a, 0).post[0].bye === true && of(a, 0).post.length === 3);
ok(
  "shares of points add up",
  a.season.m.every((m) => m.src.reduce((x, y) => x + y, 0) === 100),
);
ok("a traded player counts as a trade once he arrives", of(a, 5).src[2] > 0 && of(a, 6).src[2] > 0);
ok("and a team that did nothing got it all from the draft", of(a, 0).src.join() === "100,0,0");
ok("a pickup is counted and a drop is not", of(a, 4).adds === 1);
ok(
  "a traded pick shows under its new owner",
  of(a, 6).p27[0].join() === "t6,t5" && of(a, 5).p27[0].length === 0 && of(a, 5).first === "t6",
);
ok(
  "a defense goes by its nickname on the draft board",
  of(a, 0).board.some((p) => p[1] === "Owls"),
);
ok("managers go by first names", top.name === "Name0");

// ------------------------------------------------------------- every slide ---

let holes = 0;
for (const w of [a, b])
  for (const m of w.season.m)
    for (const all of [false, true])
      deck(all).forEach((_, i) => {
        const v = JSON.stringify(
          wrappedView(w.season, w.year, m.id, all, i, { sting: false, on: false, said: null }, (n) => w.people[n] ?? ["", null]),
        );
        if (/NaN|undefined|Infinity/.test(v)) holes++;
      });
ok("every slide is whole for every manager, whoever wins", holes === 0);
ok(
  "every player a slide draws has a position",
  Object.values(a.people).every((p) => p[0] !== ""),
);

const none = season(0, 1);
const quiet = wrapped(2026, wrapInput({ ...none, trades: [], moves: [] })!);
ok(
  "a league with no trades still has a trade slide",
  wrappedView(quiet.season, 2026, "t0", false, 1, { sting: false, on: false, said: null }, () => ["", null]).tr.x ===
    "Everybody kept what they had.",
);

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
