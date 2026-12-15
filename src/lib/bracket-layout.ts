import { bracketShape, roundName } from "./playoff-picture";

/**
 * Where everything goes in the bracket graphic: one column per round, each a
 * stack of boxes, every box two lines (or one, for a bye).
 *
 * The first round follows the standard bracket order — 1 v 8, 4 v 5 on top,
 * 2 v 7, 3 v 6 below — with the missing seeds of a smaller field turned into
 * byes, so a six-team bracket reads bye 1, 4 v 5, bye 2, 3 v 6. Later rounds
 * reseed, so their games are not fixed by the lines: a drawn game sits level
 * with whichever of its two teams came from higher up, and a round not drawn
 * yet shows the one thing that is certain — the team that rested — and TBD for
 * the rest.
 */

export interface BracketTeam {
  id: string;
  seed: number;
  /** Short name for a narrow box: the franchise's slot abbreviation. */
  abbr: string;
  franchise: string;
  mine?: boolean;
}

export interface BracketGameIn {
  id: string;
  week: number;
  round: number;
  final: boolean;
  winner: string | null;
  home: { id: string; points?: number };
  away: { id: string; points?: number };
  /** The place a placement game decides; null or absent for a bracket game. */
  forPlace?: number | null;
}

export interface BracketLine {
  team: BracketTeam | null;
  /** What an empty line says instead of TBD: "Loser 4 v 5". */
  placeholder?: string;
  points?: number;
  won?: boolean;
  lost?: boolean;
}

export interface BracketBox {
  key: string;
  /** A first-round bye: one team, no game. */
  bye?: boolean;
  /** What a one-team box says beside its team instead of BYE. */
  tag?: string;
  /** The toilet bowl's box, drawn in the pylon's orange. */
  tone?: "toilet";
  /** A word over a box that is not the column's own game: "3RD PLACE". */
  caption?: string;
  /** The game, once it is drawn. */
  gameId?: string;
  week?: number;
  final?: boolean;
  lines: BracketLine[];
}

export interface BracketColumn {
  round: number;
  title: string;
  week: number | null;
  /** Instead of "WEEK n", for a round played over more than one. */
  weekLabel?: string;
  boxes: BracketBox[];
}

export interface BracketLayout {
  columns: BracketColumn[];
  champion: BracketTeam | null;
}

/** Seeds in standard bracket order for a bracket of `size` lines: 1, 8, 4, 5, 2, 7, 3, 6. */
export function bracketOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export function bracketLayout(args: {
  teams: BracketTeam[];
  games: BracketGameIn[];
  /** The week of each round, when known. */
  roundWeeks?: (number | null)[];
  championId?: string | null;
  /** The game for 3rd, once drawn. Its box sits under the final either way. */
  thirdPlace?: BracketGameIn | null;
}): BracketLayout {
  const field = args.teams.length;
  const shape = bracketShape(field);
  const bySeed = new Map(args.teams.map((t) => [t.seed, t]));
  const byId = new Map(args.teams.map((t) => [t.id, t]));
  const games = (round: number) => args.games.filter((g) => g.round === round);

  const lineOf = (g: BracketGameIn, side: "home" | "away"): BracketLine => {
    const id = g[side].id;
    const won = g.final && g.winner === id;
    return { team: byId.get(id) ?? null, points: g[side].points, won, lost: g.final && g.winner != null && !won };
  };
  const boxOf = (g: BracketGameIn, key: string): BracketBox => {
    // Better seed on top.
    const [a, b] = [lineOf(g, "home"), lineOf(g, "away")].sort((x, y) => (x.team?.seed ?? 99) - (y.team?.seed ?? 99));
    return { key, gameId: g.id, week: g.week, final: g.final, lines: [a, b] };
  };
  /** Who comes out of a box: a bye's team, or a settled game's winner. */
  const advancer = (box: BracketBox): BracketTeam | null =>
    box.bye ? box.lines[0].team : box.final ? (box.lines.find((l) => l.won)?.team ?? null) : null;

  const columns: BracketColumn[] = [];

  // Round one, in standard order.
  const order = bracketOrder(2 ** shape.rounds);
  const first: BracketBox[] = [];
  for (let i = 0; i < order.length; i += 2) {
    const [hi, lo] = [order[i], order[i + 1]].sort((a, b) => a - b);
    const top = bySeed.get(hi) ?? null;
    if (lo > field) {
      first.push({ key: `r1:${i / 2}`, bye: true, lines: [{ team: top }] });
      continue;
    }
    const drawn = games(1).find((g) => [g.home.id, g.away.id].includes(top?.id ?? "") && [g.home.id, g.away.id].includes(bySeed.get(lo)?.id ?? ""));
    first.push(drawn ? boxOf(drawn, `r1:${i / 2}`) : { key: `r1:${i / 2}`, lines: [{ team: top }, { team: bySeed.get(lo) ?? null }] });
  }
  columns.push({ round: 1, title: roundName(1, shape.rounds), week: args.roundWeeks?.[0] ?? null, boxes: first });

  for (let round = 2; round <= shape.rounds; round++) {
    const prev = columns[columns.length - 1].boxes;
    const count = 2 ** (shape.rounds - round);
    const drawn = games(round);
    let boxes: BracketBox[];
    if (drawn.length) {
      // Each game sits level with the higher of its two teams' previous boxes.
      const posOf = (id: string) => {
        const at = prev.findIndex((b) => b.lines.some((l) => l.team?.id === id));
        return at < 0 ? 99 : at;
      };
      boxes = [...drawn]
        .sort((a, b) => Math.min(posOf(a.home.id), posOf(a.away.id)) - Math.min(posOf(b.home.id), posOf(b.away.id)))
        .map((g, i) => boxOf(g, `r${round}:${i}`));
      while (boxes.length < count) boxes.push({ key: `r${round}:${boxes.length}`, lines: [{ team: null }, { team: null }] });
    } else {
      // Not drawn: the certain advancers in their place, TBD beside them.
      boxes = Array.from({ length: count }, (_, i) => {
        const known = [advancer(prev[2 * i]), advancer(prev[2 * i + 1])];
        // Only a team that rested is certainly here; a winner may be reseeded.
        const rested = [prev[2 * i], prev[2 * i + 1]].map((b, j) => (b?.bye ? known[j] : null));
        return { key: `r${round}:${i}`, lines: [{ team: rested[0] }, { team: rested[1] }] };
      });
    }
    columns.push({ round, title: roundName(round, shape.rounds), week: args.roundWeeks?.[round - 1] ?? null, boxes });
  }

  // The game for 3rd, under the final, whenever there are semi-finals to
  // lose: the two semi-final losers, played the same week.
  const last = columns[columns.length - 1];
  if (shape.rounds >= 2 && last.boxes.length === 1) {
    last.boxes.push(
      args.thirdPlace
        ? { ...boxOf(args.thirdPlace, "p3"), caption: "3RD PLACE" }
        : { key: "p3", caption: "3RD PLACE", lines: [{ team: null, placeholder: "Semi loser" }, { team: null, placeholder: "Semi loser" }] },
    );
  }

  const finalBox = columns[columns.length - 1].boxes[0];
  const champion = (args.championId ? byId.get(args.championId) : null) ?? (finalBox ? advancer(finalBox) : null) ?? null;
  return { columns, champion };
}

const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 >= 11 && n % 100 <= 13 ? 0 : n % 10 < 4 ? n % 10 : 0]}`;

/** The title bracket's first-round games, by seed, in the order the bracket draws them: 4 v 5, then 3 v 6. */
export function wildCardPairs(field: number): [number, number][] {
  const shape = bracketShape(field);
  const order = bracketOrder(2 ** shape.rounds);
  const pairs: [number, number][] = [];
  for (let i = 0; i < order.length; i += 2) {
    const [hi, lo] = [order[i], order[i + 1]].sort((a, b) => a - b);
    if (lo <= field) pairs.push([hi, lo]);
  }
  return pairs;
}

/**
 * The consolation, drawn the way the handoff does it: round one is the four
 * teams outside the field, 7 v 10 and 8 v 9, with a slot above each game for
 * the wild-card loser who drops in against its winner in week two; the semis,
 * reseeded; then the game for 5th.
 *
 * Only for that shape — a six-team field and four outside it, two wild-card
 * games. Anything else returns null and the panel lists the games instead.
 */
export function consolationLayout(args: {
  /** Every team with a postseason seed, the field and the consolation both. */
  teams: BracketTeam[];
  field: number;
  /** The consolation's games, all three rounds of it. */
  games: BracketGameIn[];
  /** Each wild-card game's loser once it is known, in wildCardPairs order. */
  wildCardLosers: (BracketTeam | null)[];
  roundWeeks: (number | null)[];
}): BracketLayout | null {
  const outside = args.teams.filter((t) => t.seed > args.field).sort((a, b) => a.seed - b.seed);
  const wc = wildCardPairs(args.field);
  if (outside.length !== 4 || wc.length !== 2) return null;

  const byId = new Map(args.teams.map((t) => [t.id, t]));
  const games = (round: number) => args.games.filter((g) => g.round === round);
  const lineOf = (g: BracketGameIn, side: "home" | "away"): BracketLine => {
    const id = g[side].id;
    const won = g.final && g.winner === id;
    return { team: byId.get(id) ?? null, points: g[side].points, won, lost: g.final && g.winner != null && !won };
  };
  const boxOf = (g: BracketGameIn, key: string): BracketBox => {
    const [a, b] = [lineOf(g, "home"), lineOf(g, "away")].sort((x, y) => (x.team?.seed ?? 99) - (y.team?.seed ?? 99));
    return { key, gameId: g.id, week: g.week, final: g.final, lines: [a, b] };
  };

  // Round one: drop-in slot, 7 v 10, drop-in slot, 8 v 9.
  const [s7, s8, s9, s10] = outside;
  const firstGame = (a: BracketTeam, b: BracketTeam, key: string): BracketBox => {
    const drawn = games(1).find((g) => [g.home.id, g.away.id].includes(a.id) && [g.home.id, g.away.id].includes(b.id));
    return drawn ? boxOf(drawn, key) : { key, lines: [{ team: a }, { team: b }] };
  };
  const dropIn = (i: number): BracketBox => {
    const team = args.wildCardLosers[i] ?? null;
    return {
      key: `c1:in${i}`,
      bye: true,
      tag: team ? "WC" : undefined,
      lines: [{ team, placeholder: `Loser ${wc[i][0]} v ${wc[i][1]}` }],
    };
  };
  const first = [dropIn(0), firstGame(s7, s10, "c1:0"), dropIn(1), firstGame(s8, s9, "c1:1")];

  // The semis reseed, so a drawn game sits level with its higher team's slot.
  const drawnSemis = games(2);
  const posOf = (id: string) => {
    const at = first.findIndex((b) => b.lines.some((l) => l.team?.id === id));
    return at < 0 ? 99 : at;
  };
  const semis: BracketBox[] = drawnSemis.length
    ? [...drawnSemis]
        .sort((a, b) => Math.min(posOf(a.home.id), posOf(a.away.id)) - Math.min(posOf(b.home.id), posOf(b.away.id)))
        .map((g, i) => boxOf(g, `c2:${i}`))
    : [0, 1].map((i) => ({
        key: `c2:${i}`,
        lines: [
          { team: first[2 * i].lines[0].team, placeholder: "Wild card loser" },
          { team: null, placeholder: "R1 winner" },
        ],
      }));
  while (semis.length < 2) semis.push({ key: `c2:${semis.length}`, lines: [{ team: null }, { team: null }] });

  // Round three is two games: the semi-final winners for 5th, and its
  // losers for 7th beneath.
  const place = 2 ** (bracketShape(args.field).rounds - 1) + 1;
  const thirdRound = [...games(3)].sort((a, b) => (a.forPlace ?? 0) - (b.forPlace ?? 0));
  const finalGame = thirdRound.find((g) => (g.forPlace ?? place) === place) ?? thirdRound[0];
  const lowerGame = thirdRound.find((g) => g !== finalGame) ?? null;
  const last: BracketBox = finalGame ? boxOf(finalGame, "c3:0") : { key: "c3:0", lines: [{ team: null }, { team: null }] };
  const lower: BracketBox = lowerGame
    ? { ...boxOf(lowerGame, "c3:1"), caption: `${ordinal(place + 2).toUpperCase()} PLACE` }
    : {
        key: "c3:1",
        caption: `${ordinal(place + 2).toUpperCase()} PLACE`,
        lines: [{ team: null, placeholder: "Semi loser" }, { team: null, placeholder: "Semi loser" }],
      };

  return {
    columns: [
      { round: 1, title: "Round 1", week: args.roundWeeks[0] ?? null, boxes: first },
      { round: 2, title: "Semis", week: args.roundWeeks[1] ?? null, boxes: semis },
      { round: 3, title: `${ordinal(place)} place`, week: args.roundWeeks[2] ?? null, boxes: [last, lower] },
    ],
    champion: null,
  };
}

/**
 * The toilet bowl: one box, the two losers of the consolation's first round,
 * scored on the total of both its weeks. The loser finishes last.
 */
export function toiletLayout(args: {
  teams: BracketTeam[];
  /** The two-week game once it is drawn, with each side's total so far. */
  game: { id: string; week: number; final: boolean; winner: string | null; home: { id: string; points: number }; away: { id: string; points: number } } | null;
  /** What the two empty lines say before it is: "Loser 7 v 10", "Loser 8 v 9". */
  placeholders: [string, string];
  weeks: [number | null, number | null];
}): BracketLayout {
  const byId = new Map(args.teams.map((t) => [t.id, t]));
  const g = args.game;
  const lines: BracketLine[] = g
    ? (["home", "away"] as const)
        .map((side) => {
          const won = g.final && g.winner === g[side].id;
          return { team: byId.get(g[side].id) ?? null, points: g[side].points, won, lost: g.final && g.winner != null && !won };
        })
        .sort((x, y) => (x.team?.seed ?? 99) - (y.team?.seed ?? 99))
    : args.placeholders.map((placeholder) => ({ team: null, placeholder }));
  const [w1, w2] = args.weeks;
  return {
    columns: [
      {
        round: 1,
        title: "Toilet bowl",
        week: null,
        weekLabel: w1 && w2 ? `WEEKS ${w1}–${w2}` : undefined,
        boxes: [{ key: "tb", tone: "toilet", gameId: g?.id, week: g?.week, final: g?.final, lines }],
      },
    ],
    champion: null,
  };
}
