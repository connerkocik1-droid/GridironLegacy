/**
 * Daily 7's: the rules, with no screen attached.
 *
 * Seven spins a day. The first offers six head coaches, the next six offer
 * players, and the day's score is the coach's overall, the six season ratings
 * and three points for every player whose style fits the coach's scheme.
 *
 * Everything dealt comes from the day number through a seeded generator, so
 * everybody sees the same pool, and a run is only ever the list of which card
 * was taken. Nothing here needs an account or a database.
 */

import type { CoachRow, PlayerRow } from "@/data/daily7-data";

export const POSITIONS = ["QB", "RB", "WR", "TE", "FR", "DB"] as const;
export type Position = (typeof POSITIONS)[number];
export const LABEL: Record<Position | "HC", string> = {
  HC: "Coach", QB: "QB", RB: "RB", WR: "WR", TE: "TE", FR: "Front", DB: "DB",
};
/** The two-letter form, for the narrow columns. */
export const SHORT: Record<Position | "HC", string> = {
  HC: "HC", QB: "QB", RB: "RB", WR: "WR", TE: "TE", FR: "F7", DB: "DB",
};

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
  /** cards[position][spin 1-6] is what that position would offer on that spin. */
  cards: Record<Position, Player[][]>;
  order: Position[][];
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

  const cards = {} as Record<Position, Player[][]>;
  for (const pos of POSITIONS) {
    const roll = seeded(`${seed}${pos}`);
    // A man on the day's Hall of Fame spin is not also on an ordinary one.
    const used = new Set(hallSpins.length ? hallCards[pos].flat().map((x) => x.id) : []);
    const when = new Map(pool.players[pos].map((x) => [x.id, wait(x.id, day)]));
    const due = (x: Player) => when.get(x.id) as number;
    cards[pos] = [[]];
    for (let spin = 1; spin <= 6; spin++) {
      const half = 6.5 - 0.4 * spin;
      const target = Math.min(targets[spin], 99 - half);
      const from = (divisions ? only(spin) : base)[pos];
      const band = from.filter((x) => Math.abs(x.rating - target) <= half);
      const down = band.filter((x) => x.peak);
      const here = new Set<string>();
      const board: Player[] = [];
      // Six cards over the spots still open is the most one spot can be asked
      // for, and dealing no more leaves more men for the other days.
      for (let i = 0; i < Math.ceil(6 / (7 - spin)); i++) {
        const free = (l: Player[]) => {
          const left = l.filter((x) => !used.has(x.id));
          const soonest = Math.min(...left.map(due));
          return left.filter((x) => due(x) === soonest);
        };
        // Now and then a star in a down year, on purpose.
        const traps = roll() < 0.3 ? free(down).filter((x) => due(x) === 0) : [];
        const picks = traps.length ? traps : free(band);
        const u = roll();
        const distance = (x: Player) => Math.abs(x.rating - target) + due(x) + (used.has(x.id) ? 5 : 0);
        const card = picks.length
          ? picks[Math.floor(u * picks.length)]
          : ([...from].sort((a, b) => distance(a) - distance(b)).find((x) => !here.has(x.id)) ??
            from[Math.floor(u * from.length)]);
        used.add(card.id);
        here.add(card.id);
        board.push(card);
      }
      cards[pos].push(board);
    }
  }

  const order: Position[][] = [[]];
  for (let spin = 1; spin <= 6; spin++) order.push(shuffled(POSITIONS, seeded(`${seed}mix${spin}`)));
  return { coaches, cards, order, hallSpins, hallCards, divisions };
}

export interface Board {
  cards: Player[];
  hall: boolean;
}

/** The six cards on the next player spin, given the spots already filled. */
export function boardFor(deal: Deal, filled: Position[]): Board {
  const spin = filled.length + 1;
  const open = deal.order[spin].filter((p) => !filled.includes(p));
  const hall = deal.hallSpins.indexOf(spin);
  if (hall >= 0) {
    // Two positions at most.
    const pair = open.filter((p) => deal.hallCards[p][hall].length >= 3).slice(0, 2);
    const single = open.find((p) => deal.hallCards[p][hall].length >= 6);
    if (pair.length === 2) return { hall: true, cards: [0, 1, 2].flatMap((i) => pair.map((p) => deal.hallCards[p][hall][i])) };
    if (single) return { hall: true, cards: deal.hallCards[single][hall] };
  }
  const taken: Partial<Record<Position, number>> = {};
  const cards: Player[] = [];
  for (let i = 0; i < 6; i++) {
    const p = open[i % open.length];
    const n = taken[p] ?? 0;
    cards.push(deal.cards[p][spin][n]);
    taken[p] = n + 1;
  }
  return { hall: false, cards };
}

// ------------------------------------------------------------- scoring ---

export interface Run {
  coach: Coach | null;
  players: Player[];
  /** The player boards already chosen from, in order. */
  boards: Board[];
}

/** Whether a list of picks could have come from the game at all. */
export const validPicks = (picks: unknown): picks is number[] =>
  Array.isArray(picks) && picks.length <= 7 && picks.every((n) => Number.isInteger(n) && n >= 0 && n < 6);

export function replay(deal: Deal, picks: number[]): Run {
  const run: Run = { coach: null, players: [], boards: [] };
  picks.forEach((pick, i) => {
    if (i === 0) {
      run.coach = deal.coaches[pick];
      return;
    }
    const board = boardFor(deal, run.players.map((x) => x.pos));
    run.boards.push(board);
    run.players.push(board.cards[pick]);
  });
  return run;
}

export const fitCount = (c: Coach, players: Player[]) => players.filter((x) => fits(c, x)).length;
export const scoreOf = (c: Coach, players: Player[]) => players.reduce((sum, x) => sum + worth(x, c), c.overall);

export interface Lineup {
  coach: Coach;
  players: Player[];
  score: number;
}

/** The highest score the day allows, over every coach and every order of spots. */
export function bestLineup(deal: Deal): Lineup {
  let best: Lineup | null = null;
  for (const coach of deal.coaches) {
    const memo = new Map<string, { score: number; players: Player[] }>();
    const from = (filled: Position[]): { score: number; players: Player[] } => {
      if (filled.length === 6) return { score: 0, players: [] };
      const key = [...filled].sort().join();
      const known = memo.get(key);
      if (known) return known;
      const top = new Map<Position, Player>();
      for (const x of boardFor(deal, filled).cards) {
        const now = top.get(x.pos);
        if (!now || worth(x, coach) > worth(now, coach)) top.set(x.pos, x);
      }
      let found = { score: -1, players: [] as Player[] };
      for (const x of top.values()) {
        const rest = from([...filled, x.pos]);
        const score = rest.score + worth(x, coach);
        if (score > found.score) found = { score, players: [x, ...rest.players] };
      }
      memo.set(key, found);
      return found;
    };
    const line = from([]);
    if (!best || line.score + coach.overall > best.score) best = { coach, players: line.players, score: line.score + coach.overall };
  }
  return best as Lineup;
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

/** "December 24, 2026", from the day's number rather than from a clock. */
export const dateOf = (day: number) =>
  new Date(Date.parse(DAY_ONE) + (day - 1) * 864e5).toLocaleDateString("en-US", {
    timeZone: "UTC", year: "numeric", month: "long", day: "numeric",
  });

/** What goes into the group chat. Says nothing about who was on the cards. */
export const shareText = (score: number, day: number) =>
  `I just scored ${score} on Daily 7's. Today's theme: ${themeOf(day)} (${dateOf(day)})\nhttps://www.pylonn.app/Daily7`;
