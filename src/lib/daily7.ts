/**
 * Daily 7's: the rules, with no screen attached.
 *
 * Seven spins a day. The first offers six head coaches, the next six offer
 * players for QB, RB, WR/TE, Flex, the front seven and DB. A lineup's points
 * are the coach's overall, the six season ratings, and three for every player
 * whose style fits the coach's scheme. The score is where those points fall
 * between the worst lineup the day allows, 0, and the best, 100.
 *
 * Everything dealt comes from the day number through a seeded generator, so
 * everybody sees the same pool, and a run is only ever the list of which card
 * was taken. Nothing here needs an account or a database.
 */

import type { CoachRow, PlayerRow } from "@/data/daily7-data";
import type { Refresh } from "@/data/daily7-season";

export const POSITIONS = ["QB", "RB", "WR", "TE", "FR", "DB"] as const;
export type Position = (typeof POSITIONS)[number];
export const LABEL: Record<Position, string> = { QB: "QB", RB: "RB", WR: "WR", TE: "TE", FR: "Front", DB: "DB" };

/**
 * The six spots the players fill. A receiver or tight end goes to WR/TE and a
 * back to RB while those are open; after that any of them goes to Flex.
 */
export const SLOTS = ["QB", "RB", "WT", "FX", "FR", "DB"] as const;
export type Slot = (typeof SLOTS)[number];
export const SPOT: Record<Slot | "HC", string> = {
  HC: "HC", QB: "QB", RB: "RB", WT: "WR/TE", FX: "Flex", FR: "F7", DB: "DB",
};
export const TAKES: Record<Slot, readonly Position[]> = {
  QB: ["QB"], RB: ["RB"], WT: ["WR", "TE"], FX: ["RB", "WR", "TE"], FR: ["FR"], DB: ["DB"],
};

/** Where a player at this position would line up, or null when he has no spot. */
export function slotFor(pos: Position, filled: readonly Slot[]): Slot | null {
  // SLOTS lists the spots of his own before Flex, so he takes those first.
  return SLOTS.find((slot) => TAKES[slot].includes(pos) && !filled.includes(slot)) ?? null;
}

/** The spot each player went to, in the order they were picked. */
export function slotsOf(players: readonly Player[]): Slot[] {
  const filled: Slot[] = [];
  for (const x of players) {
    const slot = slotFor(x.pos, filled);
    if (slot) filled.push(slot);
  }
  return filled;
}

/** Every position that still has somewhere to go. */
export const openPositions = (filled: readonly Slot[]) => POSITIONS.filter((p) => slotFor(p, filled));

export interface Player {
  kind: "player";
  pos: Position;
  id: string;
  name: string;
  season: number;
  team: string;
  jersey: number;
  rating: number;
  style: string;
  line: string;
  /** His best rating, when this season is well short of it. Otherwise 0. */
  peak: number;
  flags: number;
}

export interface Coach {
  kind: "coach";
  name: string;
  offense: string;
  defense: string;
  team: string;
  wins: number;
  losses: number;
  ties: number;
  playoffWins: number;
  titles: number;
  from: number;
  to: number;
  teams: string[];
  flags: number;
  overall: number;
}

export interface Pool {
  players: Record<Position, Player[]>;
  coaches: Coach[];
}

const ROOKIE = 1;
const TEXAS = 2;
const HALL = 4;
export const inHall = (x: Player) => (x.flags & HALL) > 0;

/**
 * The player rows a day deals from. The season in progress is re-rated as it is
 * played, and each refresh starts on a day of its own: a board already dealt has
 * to come out the same for whoever opens it next, or opens it from a challenge.
 */
export function rowsFor(day: number, players: PlayerRow[], refreshes: Refresh[]): PlayerRow[] {
  const latest = refreshes.filter((r) => r.from <= day).at(-1);
  return latest ? [...players.filter((r) => r[3] !== latest.season), ...latest.players] : players;
}

export function poolFrom(players: PlayerRow[], coaches: CoachRow[]): Pool {
  const by = Object.fromEntries(POSITIONS.map((p) => [p, [] as Player[]])) as Record<Position, Player[]>;
  for (const [pos, id, name, season, team, jersey, rating, style, line, peak, flags] of players) {
    by[pos as Position].push({ kind: "player", pos: pos as Position, id, name, season, team, jersey, rating, style, line, peak, flags });
  }
  return {
    players: by,
    coaches: coaches.map(([name, offense, defense, team, wins, losses, ties, playoffWins, titles, [from, to], teams, flags, overall]) => ({
      kind: "coach" as const, name, offense, defense, team, wins, losses, ties, playoffWins, titles, from, to, teams, flags, overall,
    })),
  };
}

// ------------------------------------------------------------- schemes ---

/** Name, then the style it wants at QB, RB, WR and TE. */
const OFFENSES: Record<string, [string, string, string, string, string]> = {
  WC: ["West Coast", "Field general", "Receiving back", "Catch and run", "Safety valve"],
  WZ: ["Wide zone", "Field general", "Home run hitter", "Catch and run", "Seam stretcher"],
  PO: ["Power run", "Field general", "Workhorse", "Chain mover", "Red zone target"],
  VT: ["Vertical", "Gunslinger", "Receiving back", "Deep threat", "Seam stretcher"],
  SO: ["Spread option", "Dual threat", "Home run hitter", "Deep threat", "Red zone target"],
  AR: ["Air raid", "Dual threat", "Receiving back", "Chain mover", "Safety valve"],
};
/** Name, then the style it wants up front and in the secondary. */
const DEFENSES: Record<string, [string, string, string]> = {
  C3: ["Cover 3", "Pass rusher", "Enforcer"],
  PR: ["Pressure", "Pass rusher", "Ball hawk"],
  MT: ["Man coverage", "Run stopper", "Pass breaker"],
  ZM: ["Two-high zone", "Rangy tackler", "Pass breaker"],
  T2: ["Tampa 2", "Rangy tackler", "Ball hawk"],
};

export const offenseName = (c: Coach) => OFFENSES[c.offense][0];
export const defenseName = (c: Coach) => DEFENSES[c.defense][0];

/** The style a coach is looking for at a position. */
export function wants(c: Coach, pos: Position): string {
  if (pos === "FR") return DEFENSES[c.defense][1];
  if (pos === "DB") return DEFENSES[c.defense][2];
  return OFFENSES[c.offense][1 + POSITIONS.indexOf(pos)];
}
export const fits = (c: Coach, x: Player) => wants(c, x.pos) === x.style;
export const FIT_POINTS = 3;
export const worth = (x: Player, c: Coach) => x.rating + (fits(c, x) ? FIT_POINTS : 0);

// -------------------------------------------------------------- themes ---

/** Today's alignment, by franchise. OIL is the Titans before they moved. */
const DIVISIONS: Record<string, string[]> = {
  "AFC East": ["BUF", "MIA", "NE", "NYJ"],
  "AFC North": ["BAL", "CIN", "CLE", "PIT"],
  "AFC South": ["HOU", "IND", "JAX", "TEN", "OIL"],
  "AFC West": ["DEN", "KC", "LV", "LAC"],
  "NFC East": ["DAL", "NYG", "PHI", "WAS"],
  "NFC North": ["CHI", "DET", "GB", "MIN"],
  "NFC South": ["ATL", "CAR", "NO", "TB"],
  "NFC West": ["ARI", "LA", "SF", "SEA"],
};

interface Theme {
  player: (x: Player) => boolean;
  coach: (c: Coach) => boolean;
  /** Set when the theme is a list of clubs, so a coach is shown with one of them. */
  teams?: string[];
  /** Every spin is already the Hall of Fame. */
  hallOnly?: boolean;
  /** Each spin is held to a division of its own. */
  divisionPerSpin?: boolean;
}

const years = (a: number, b: number): Theme => ({
  player: (x) => x.season >= a && x.season <= b,
  coach: (c) => c.from <= b && c.to >= a,
});
const clubs = (teams: string[]): Theme => ({
  player: (x) => teams.includes(x.team),
  coach: (c) => c.teams.some((t) => teams.includes(t)),
  teams,
});
const flagged = (flag: number): Theme => ({
  player: (x) => (x.flags & flag) > 0,
  coach: (c) => (c.flags & flag) > 0,
});
const conference = (name: string) =>
  Object.keys(DIVISIONS).filter((d) => d.startsWith(name)).flatMap((d) => DIVISIONS[d]);
const everyone: Theme = { player: () => true, coach: () => true };

export const THEMES: Record<string, Theme> = {
  "Modern (2000+)": years(2000, 2099),
  "All Hall of Famers": { ...flagged(HALL), hallOnly: true },
  "2010-2016": years(2010, 2016),
  "AFC only": clubs(conference("AFC")),
  "NFC only": clubs(conference("NFC")),
  "2017-2020": years(2017, 2020),
  "Only Texas born": flagged(TEXAS),
  "All NFL": everyone,
  "2020-2026": years(2020, 2026),
  "This season": years(2026, 2026),
  "Rookie seasons": { player: (x) => (x.flags & ROOKIE) > 0, coach: () => true },
  "One division per spin": { ...everyone, divisionPerSpin: true },
  ...Object.fromEntries(Object.entries(DIVISIONS).map(([name, teams]) => [name, clubs(teams)])),
};

/** Day 1 is the first of these, and the calendar repeats after the last. */
export const CALENDAR = [
  "Modern (2000+)", "All Hall of Famers", "2010-2016", "AFC only", "NFC only", "2017-2020", "Only Texas born",
  "All NFL", "2020-2026", "This season", "Rookie seasons", "All NFL", "All NFL", "All NFL",
  "AFC North", "NFC South", "AFC East", "NFC West", "AFC South", "NFC North", "AFC West", "NFC East",
  "One division per spin",
];
export const themeOf = (day: number) => CALENDAR[(day - 1) % CALENDAR.length];

/** The date of Day 1. Move this to move the whole calendar. */
export const DAY_ONE = "2026-12-24";
/** The clock the waiver day runs on, so the league turns over together. */
export const CLOCK = "America/New_York";

export function dayNumber(at: Date = new Date()): number {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: CLOCK, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  return Math.max(1, Math.round((Date.parse(today) - Date.parse(DAY_ONE)) / 864e5) + 1);
}
/** What the arcade says about today's game, and tomorrow's. */
export function dailyThemes(at: Date = new Date()): { day: number; today: string; tomorrow: string } {
  const day = dayNumber(at);
  return { day, today: themeOf(day), tomorrow: themeOf(day + 1) };
}

export const dailySeed = (day: number) => `day${day}`;

// ------------------------------------------------------------- dealing ---

/** A small seeded generator: the same string gives the same run everywhere. */
function seeded(seed: string): () => number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(list: readonly T[], next: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Every player belongs to one day in seven, by his id, and a day deals from
 * its own men first. That keeps one day's faces out of the next day's pool
 * without having to know what the days before it dealt. A thin theme can run
 * short, and then it borrows from the days furthest away on either side.
 */
const ROTATION = 7;
const turnOf = (id: string) => Math.floor(seeded(`turn${id}`)() * ROTATION);
/** 0 for a man whose day it is, then 1 to 3 as his day gets nearer. */
function wait(id: string, day: number | undefined): number {
  if (day == null) return 0;
  const apart = (((turnOf(id) - day) % ROTATION) + ROTATION) % ROTATION;
  return apart === 0 ? 0 : 4 - Math.min(apart, ROTATION - apart);
}

export interface Deal {
  coaches: Coach[];
  /** cards[spot][spin 1-6] is what that spot would offer on that spin. */
  cards: Record<Slot, Player[][]>;
  order: Slot[][];
  hallSpins: number[];
  hallCards: Record<Position, [Player[], Player[]]>;
  /** One per spin, coach first, on a division-per-spin day. */
  divisions: string[] | null;
}

/** `day` is left out of a practice round, which may deal anybody. */
export function dealFor(pool: Pool, seed: string, themeName: string, day?: number): Deal {
  const theme = THEMES[themeName] ?? everyone;
  const next = seeded(`${seed}hc`);
  const divisions = theme.divisionPerSpin ? shuffled(Object.keys(DIVISIONS), seeded(`${seed}div`)).slice(0, 7) : null;
  const allowed = (spin: number) =>
    divisions ? (x: Player) => DIVISIONS[divisions[spin]].includes(x.team) : theme.player;

  // Coaches: six neighbours in resume order, from a stretch where all six are close.
  const list = pool.coaches.filter(
    divisions ? (c) => c.teams.some((t) => DIVISIONS[divisions[0]].includes(t)) : theme.coach,
  );
  const windows: [number, number][] = [];
  for (let s = 0; s + 6 <= list.length; s++) windows.push([s, list[s].overall - list[s + 5].overall]);
  const close = windows.filter(([s, gap]) => gap <= 5 && (list.length < 30 || s < list.length * 0.62));
  const options = close.length ? close : [windows.reduce((a, b) => (b[1] < a[1] ? b : a))];
  // Coaches take turns too: each day draws from its own seventh of the list,
  // and the next day's is three sevenths away.
  const u = next();
  const start = options[Math.floor(options.length * (day == null ? u : (((day * 3) % ROTATION) + u) / ROTATION))][0];
  const own = divisions ? DIVISIONS[divisions[0]] : theme.teams;
  const coaches = shuffled(list.slice(start, start + 6), next).map((c) =>
    own ? { ...c, team: c.teams.find((t) => own.includes(t)) ?? c.team } : c,
  );

  // Players: each board has one target rating and everybody on it sits near
  // it, so no card gives itself away. The band narrows as the spots fill.
  const only = (spin: number) =>
    Object.fromEntries(POSITIONS.map((p) => [p, pool.players[p].filter(allowed(spin))])) as Record<Position, Player[]>;
  const base = only(0);
  const ratings = Object.values(divisions ? pool.players : base).flat().map((x) => x.rating).sort((a, b) => a - b);
  const at = (q: number) => ratings[Math.floor(ratings.length * q)];
  const low = Math.max(75, at(0.35));
  const high = Math.max(low, Math.min(93, at(0.86)));
  const targets = [0, 1, 2, 3, 4, 5, 6].map(() => low + next() * (high - low));

  // Two of the six player spins are the Hall of Fame, when the theme has
  // enough of them to fill a board.
  const hallCards = {} as Record<Position, [Player[], Player[]]>;
  let deep = 0;
  for (const pos of POSITIONS) {
    const seen = new Set<string>();
    const men: Player[] = [];
    const eligible = pool.players[pos].filter((x) => inHall(x) && x.rating >= 88 && !divisions && theme.player(x));
    const queue = shuffled(eligible, seeded(`${seed}hf${pos}`)).sort((a, b) => wait(a.id, day) - wait(b.id, day));
    for (const x of queue) {
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      men.push(x);
    }
    // Three to a position is the usual board, so both spins get three before
    // either gets six.
    const [a, b, c, d] = [0, 3, 6, 9].map((k) => men.slice(k, k + 3));
    hallCards[pos] = [[...a, ...c], [...b, ...d]];
    if (men.length >= 6) deep++;
  }
  const hallSpins =
    theme.hallOnly || deep < 2
      ? []
      : shuffled(deep > 4 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3], seeded(`${seed}hof`)).slice(0, 2).sort();

  // Flex means a second back or a second receiver, so nobody may come round
  // twice where he could be picked twice. A back is only ever offered for the
  // RB spot before a back has been taken, so it is the Flex cards that have to
  // be new: they are dealt first, and kept off the RB and WR/TE cards of that
  // spin and every one before it.
  const cards = {} as Record<Slot, Player[][]>;
  const used = new Set<string>();
  const barred = new Set(
    hallSpins.length ? POSITIONS.flatMap((p) => hallCards[p].filter((l) => l.length >= 3).flat()).map((x) => x.id) : [],
  );
  const flexed: Set<string>[] = [];
  const when = new Map(POSITIONS.flatMap((p) => pool.players[p]).map((x) => [x.id, wait(x.id, day)]));
  const due = (x: Player) => when.get(x.id) as number;
  for (const slot of ["FX", "QB", "RB", "WT", "FR", "DB"] as const) {
    const roll = seeded(`${seed}${slot}`);
    const mix = seeded(`${seed}${slot}mix`);
    cards[slot] = [[]];
    for (let spin = 1; spin <= 6; spin++) {
      const half = 6.5 - 0.4 * spin;
      const target = Math.min(targets[spin], 99 - half);
      const all = divisions ? only(spin) : base;
      const here = new Set<string>();
      const board: Player[] = [];
      // Two receivers to a tight end at WR/TE, and one of each at Flex.
      const third: Position[] = slot === "WT" ? ["WR", "WR", "TE"] : slot === "FX" ? ["RB", "WR", "TE"] : [slot, slot, slot];
      const turns = [...shuffled(third, mix), ...shuffled(third, mix)];
      const allowedHere = (x: Player) =>
        !barred.has(x.id) && !here.has(x.id) &&
        !(slot === "FX" ? flexed : flexed.slice(spin)).some((men) => men.has(x.id));
      // Six cards over the spots still open is the most one spot can be asked
      // for, and dealing no more leaves more men for the other days.
      for (let i = 0; i < Math.ceil(6 / (7 - spin)); i++) {
        const near = (l: Player[]) => l.filter((x) => Math.abs(x.rating - target) <= half);
        const free = (l: Player[]) => {
          const left = l.filter((x) => !used.has(x.id));
          const soonest = Math.min(...left.map(due));
          return left.filter((x) => due(x) === soonest);
        };
        const distance = (x: Player) => Math.abs(x.rating - target) + due(x) + (used.has(x.id) ? 5 : 0);
        // His own position's turn first. When it has nobody new near the
        // rating, a spot that takes several positions tries the others.
        const own = near(all[turns[i]].filter(allowedHere));
        // Now and then a star in a down year, on purpose.
        const traps = roll() < 0.3 ? free(own.filter((x) => x.peak)).filter((x) => due(x) === 0) : [];
        const anybody = TAKES[slot].flatMap((p) => all[p]);
        const picks = [traps, free(own), free(near(anybody.filter(allowedHere)))].find((l) => l.length);
        const u = roll();
        const spare = anybody.filter(allowedHere);
        const card = picks
          ? picks[Math.floor(u * picks.length)]
          : (spare.length ? spare : anybody).reduce((a, b) => (distance(b) < distance(a) ? b : a));
        used.add(card.id);
        here.add(card.id);
        board.push(card);
      }
      cards[slot].push(board);
      if (slot === "FX") flexed[spin] = here;
    }
  }

  const order: Slot[][] = [[]];
  for (let spin = 1; spin <= 6; spin++) order.push(shuffled(SLOTS, seeded(`${seed}mix${spin}`)));
  return { coaches, cards, order, hallSpins, hallCards, divisions };
}

export interface Board {
  cards: Player[];
  hall: boolean;
}

/** The six cards on the next player spin, given the spots already filled. */
export function boardFor(deal: Deal, filled: readonly Slot[]): Board {
  const spin = filled.length + 1;
  const open = deal.order[spin].filter((slot) => !filled.includes(slot));
  const hall = deal.hallSpins.indexOf(spin);
  if (hall >= 0) {
    // Two positions at most, from different spots when there are two.
    const reach = [...new Set([0, 1, 2].flatMap((i) => open.map((slot) => TAKES[slot][i])).filter(Boolean))];
    const pair = reach.filter((p) => deal.hallCards[p][hall].length >= 3).slice(0, 2);
    const single = reach.find((p) => deal.hallCards[p][hall].length >= 6);
    if (pair.length === 2) return { hall: true, cards: [0, 1, 2].flatMap((i) => pair.map((p) => deal.hallCards[p][hall][i])) };
    if (single) return { hall: true, cards: deal.hallCards[single][hall] };
  }
  const cards = [0, 1, 2, 3, 4, 5].map((i) => deal.cards[open[i % open.length]][spin][Math.floor(i / open.length)]);
  return { hall: false, cards };
}

// ------------------------------------------------------------- scoring ---

export interface Run {
  coach: Coach | null;
  players: Player[];
  /** The player boards already chosen from, in order. */
  boards: Board[];
}

/** A coach and six players. */
export const PICKS = 7;

/** Whether a list of picks could have come from the game at all. */
export const validPicks = (picks: unknown): picks is number[] =>
  Array.isArray(picks) && picks.length <= PICKS && picks.every((n) => Number.isInteger(n) && n >= 0 && n < 6);

export function replay(deal: Deal, picks: number[]): Run {
  const run: Run = { coach: null, players: [], boards: [] };
  picks.forEach((pick, i) => {
    if (i === 0) {
      run.coach = deal.coaches[pick];
      return;
    }
    const board = boardFor(deal, slotsOf(run.players));
    run.boards.push(board);
    run.players.push(board.cards[pick]);
  });
  return run;
}

export const fitCount = (c: Coach, players: Player[]) => players.filter((x) => fits(c, x)).length;
export const totalOf = (c: Coach, players: Player[]) => players.reduce((sum, x) => sum + worth(x, c), c.overall);

export interface Lineup {
  coach: Coach;
  players: Player[];
  total: number;
}

/** The most points the day allows, over every coach and every order of spots. */
export function bestLineup(deal: Deal): Lineup {
  let best: Lineup | null = null;
  for (const coach of deal.coaches) {
    const memo = new Map<string, { total: number; players: Player[] }>();
    const from = (filled: Slot[]): { total: number; players: Player[] } => {
      if (filled.length === 6) return { total: 0, players: [] };
      const key = [...filled].sort().join();
      const known = memo.get(key);
      if (known) return known;
      let found = { total: -1, players: [] as Player[] };
      for (const x of boardFor(deal, filled).cards) {
        const rest = from([...filled, slotFor(x.pos, filled) as Slot]);
        const total = rest.total + worth(x, coach);
        if (total > found.total) found = { total, players: [x, ...rest.players] };
      }
      memo.set(key, found);
      return found;
    };
    const line = from([]);
    if (!best || line.total + coach.overall > best.total) best = { coach, players: line.players, total: line.total + coach.overall };
  }
  return best as Lineup;
}

// -------------------------------------------------------- the 0 to 100 ---

/** Every lineup the day could produce, by what it totals. */
export interface Field {
  worst: number;
  best: number;
  /** The share of them, 0 to 1, that total less than this. */
  below: (total: number) => number;
}

/**
 * Counted rather than sampled. Every board has six cards, so a day has 6^7 ways
 * to play it, and the ways to finish from a given set of filled spots do not
 * depend on how it was reached.
 */
export function fieldOf(deal: Deal): Field {
  const SIZE = 900;
  const counts = new Array<number>(SIZE).fill(0);
  for (const coach of deal.coaches) {
    const memo = new Map<string, number[]>();
    const from = (filled: Slot[]): number[] => {
      const key = [...filled].sort().join();
      const known = memo.get(key);
      if (known) return known;
      const ways = new Array<number>(SIZE).fill(0);
      if (filled.length === 6) ways[0] = 1;
      else {
        for (const x of boardFor(deal, filled).cards) {
          const rest = from([...filled, slotFor(x.pos, filled) as Slot]);
          for (let t = worth(x, coach); t < SIZE; t++) ways[t] += rest[t - worth(x, coach)];
        }
      }
      memo.set(key, ways);
      return ways;
    };
    const ways = from([]);
    for (let t = coach.overall; t < SIZE; t++) counts[t] += ways[t - coach.overall];
  }
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const all = sum(counts);
  let best = SIZE - 1;
  while (!counts[best]) best--;
  return { worst: counts.findIndex((n) => n > 0), best, below: (total) => sum(counts.slice(0, Math.max(0, total))) / all };
}

/** Points on the day's own scale. Only the best lineup is 100, and only the worst is 0. */
export function scoreFrom(total: number, field: Field): number {
  if (total >= field.best) return 100;
  if (total <= field.worst) return 0;
  return Math.min(99, Math.max(1, Math.round((100 * (total - field.worst)) / (field.best - field.worst))));
}

/** "Better than 84% of lineups", for a score and for the text. */
export function standing(total: number, field: Field): string {
  if (total >= field.best) return "The best lineup possible";
  const pct = Math.floor(100 * field.below(total));
  return pct < 1 ? "Worse than nearly every lineup" : `Better than ${pct}% of lineups`;
}

// ---------------------------------------------------------- challenges ---

/**
 * A finished day as a short code for a link. It holds the day and the picks
 * and nothing about who made them; the score is worked out again by whoever
 * opens it, so a doctored link can only claim a lineup the day really allowed.
 */
export function challengeCode(day: number, picks: number[]): string {
  const v = picks.reduce((n, p) => n * 6 + p, day);
  return (v * 31 + ((v * 7 + 11) % 31)).toString(36);
}
export function readChallenge(code: string | null | undefined): { day: number; picks: number[] } | null {
  if (!code || !/^[0-9a-z]{5,10}$/.test(code)) return null;
  const n = parseInt(code, 36);
  let v = Math.floor(n / 31);
  if (n % 31 !== (v * 7 + 11) % 31) return null;
  const picks: number[] = [];
  for (let i = 0; i < PICKS; i++) { picks.unshift(v % 6); v = Math.floor(v / 6); }
  return v >= 1 ? { day: v, picks } : null;
}

/** When the next day's game opens, in milliseconds since the epoch. */
export function nextGameAt(at: Date = new Date()): number {
  const day = dayNumber(at);
  let from = at.getTime();
  let to = from + 26 * 36e5; // The day the clocks go back is 25 hours long.
  while (to - from > 500) {
    const mid = (from + to) / 2;
    if (dayNumber(new Date(mid)) > day) to = mid; else from = mid;
  }
  return Math.round(to / 1000) * 1000;
}

// --------------------------------------------------------------- names ---

/** First name and the rest, with the suffix left off. */
export function nameParts(name: string): [string, string] {
  const words = name.replace(/ (Jr\.|Sr\.|II|III|IV)$/, "").split(" ");
  return [words[0], words.slice(1).join(" ") || words[0]];
}
export const lastName = (name: string) => nameParts(name)[1];
export const initials = (name: string) => nameParts(name).map((w) => w[0]).join("");
export const record = (c: Coach) => `${c.wins}-${c.losses}${c.ties ? `-${c.ties}` : ""}`;
export const plural = (n: number, word: string) => `${n || "No"} ${word}${n === 1 ? "" : "s"}`;

const CLUBS: Record<string, [string, string]> = {
  ARI: ["Cardinals", "#97233f"], ATL: ["Falcons", "#a71930"], BAL: ["Ravens", "#241773"], BUF: ["Bills", "#00338d"],
  CAR: ["Panthers", "#0085ca"], CHI: ["Bears", "#0b162a"], CIN: ["Bengals", "#fb4f14"], CLE: ["Browns", "#311d00"],
  DAL: ["Cowboys", "#003594"], DEN: ["Broncos", "#fb4f14"], DET: ["Lions", "#0076b6"], GB: ["Packers", "#203731"],
  HOU: ["Texans", "#03202f"], IND: ["Colts", "#002c5f"], JAX: ["Jaguars", "#006778"], KC: ["Chiefs", "#e31837"],
  LA: ["Rams", "#003594"], LAC: ["Chargers", "#0080c6"], LV: ["Raiders", "#111111"], MIA: ["Dolphins", "#008e97"],
  MIN: ["Vikings", "#4f2683"], NE: ["Patriots", "#002244"], NO: ["Saints", "#111111"], OIL: ["Oilers", "#418fde"],
  NYG: ["Giants", "#0b2265"], NYJ: ["Jets", "#125740"], PHI: ["Eagles", "#004c54"], PIT: ["Steelers", "#101820"],
  SEA: ["Seahawks", "#002244"], SF: ["49ers", "#aa0000"], TB: ["Buccaneers", "#d50a0a"], TEN: ["Titans", "#0c2340"],
  WAS: ["Washington", "#5a1414"],
};
export const clubColor = (team: string) => CLUBS[team]?.[1] ?? "#262a60";
export const seasonOf = (x: Player) =>
  `${x.season} ${x.team === "WAS" && x.season > 2021 ? "Commanders" : (CLUBS[x.team]?.[0] ?? x.team)}`;

/** "Dec 24", from the day's number rather than from a clock. */
export const dateOf = (day: number, month: "short" | "long" = "long") =>
  new Date(Date.parse(DAY_ONE) + (day - 1) * 864e5).toLocaleDateString("en-US", { timeZone: "UTC", month, day: "numeric" });

/** What a pick was worth saying about: it fit the scheme, it fit and was the best on its board, or neither. */
export type Grade = "both" | "fit" | "normal";

/**
 * The six players in the order they were picked. The coach has no square: the
 * scheme is his own, so there is nothing for him to fit.
 */
export function gradesOf(run: Run): Grade[] {
  const coach = run.coach;
  if (!coach) return [];
  return run.players.map((x, i) => {
    if (!fits(coach, x)) return "normal";
    return worth(x, coach) >= Math.max(...run.boards[i].cards.map((c) => worth(c, coach))) ? "both" : "fit";
  });
}

export const SQUARE: Record<Grade, string> = { both: "\u{1F7EA}", fit: "\u{1F7E8}", normal: "\u2B1C" };

/**
 * What goes into the group chat. The squares say which picks fit and nothing
 * says who, so it can be sent to somebody who has yet to play. The link carries
 * the lineup as a challenge, and is last and alone on its line, which is where
 * Messages draws a preview.
 */
export function shareText({ score, place, grades, theme, day, streak, code }: {
  score: number; /** From standing(). */ place: string; grades: Grade[]; theme: string;
  /** Left out of a practice round, which nobody else can play. */
  day?: number; streak?: number; code?: string;
}): string {
  return [
    `I scored ${score}/100 ${day ? "on Daily 7's" : "in Daily 7's practice"} \u{1F3C8}`,
    streak && streak > 1 ? `${place}, ${streak}-day streak` : place,
    "",
    grades.map((g) => SQUARE[g]).join(""),
    "",
    day ? `Theme: ${theme}, ${dateOf(day, "short")}` : `Theme: ${theme}`,
    ...(day ? ["Can you beat it?", `https://www.pylonn.app/Daily7${code ? `?c=${code}` : ""}`] : []),
  ].join("\n");
}
