import type { LiveGame } from "./live-playoffs";
import { placesOpen, type PlaceGame } from "./playoff-places";

/**
 * /api/playoffs, turned into what the Playoffs page draws. Pure, so it can be
 * tested without a page.
 */

export interface ApiSide {
  id: string;
  franchise: string;
  slot?: string | null;
  who?: string | null;
  seed: number | null;
  mine: boolean;
  points?: number;
}

export interface ApiGame {
  id: string;
  week: number;
  round?: number;
  final: boolean;
  winner: string | null;
  forPlace?: number | null;
  live?: LiveGame | null;
  home: ApiSide;
  away: ApiSide;
}

export interface PlayoffsData {
  seeded: boolean;
  season: number | null;
  champions: { season: number; franchise: string; manager_id?: string }[];
  field?: number;
  rounds?: number;
  roundWeeks?: (number | null)[];
  seeds?: (ApiSide & { seed: number })[];
  consolationSeeds?: (ApiSide & { seed: number })[];
  drawn?: { round: number; games: ApiGame[] }[];
  consolation?: ApiGame[];
  placement?: ApiGame[];
  toilet?: {
    id: string;
    weeks: number[];
    winner: string | null;
    final: boolean;
    byWeek?: { week: number; final: boolean; live: LiveGame | null; home: number; away: number }[];
    home: ApiSide;
    away: ApiSide;
  } | null;
  finish?: (ApiSide & { place: number })[];
  now?: {
    week: number;
    started: boolean;
    live: boolean;
    phase: "upcoming" | "live" | "final";
    nfl: { home: string; away: string; startsAt: string; state: string }[];
  };
  teams?: (ApiSide & { record: { wins: number; losses: number; ties: number } })[];
  results?: { week: number; home: string; away: string; homePoints: number; awayPoints: number }[];
  draft?: { season: number; firsts: { from: string; owner: string }[] };
}

export interface Team {
  id: string;
  /** The person: "Kevin". The franchise when nobody has claimed it. */
  name: string;
  franchise: string;
  seed: number;
  mine: boolean;
  inField: boolean;
  record: string;
}

export type GameState = "pre" | "live" | "final";

export interface Game {
  id: string;
  week: number;
  round: number;
  bracket: PlaceGame["bracket"];
  forPlace: number | null;
  state: GameState;
  home: string;
  away: string;
  points: Record<string, number>;
  /** Ahead right now; the better seed when level. */
  leader: string;
  trailer: string;
  /** Won it, or cannot be caught: the side behind has nobody left to play. */
  winner: string | null;
  live: LiveGame | null;
}

export interface Model {
  stage: "first" | "semis" | "final" | "champion";
  season: number;
  teams: Map<string, Team>;
  me: string | null;
  games: Game[];
  champion: string | null;
  total: number;
  /** The week the last round is played, when every place is settled. */
  lastWeek: number;
  /** Where a team can still finish; `hold` if every score stands. Null when the shape is not known. */
  places: (team: string, hold?: boolean) => number[] | null;
  /** Who holds a team's own first-rounder in the next rookie draft. */
  firstOwner: (team: string) => string;
}

export function modelOf(p: PlayoffsData): Model | null {
  if (!p.seeded || !p.seeds?.length) return null;
  const rounds = p.rounds ?? 1;
  const inField = new Set(p.seeds.map((s) => s.id));
  const sides = [...p.seeds, ...(p.consolationSeeds ?? [])];
  const recordOf = new Map((p.teams ?? []).map((t) => [t.id, t.record]));
  const teams = new Map<string, Team>(
    sides.map((s) => {
      const r = recordOf.get(s.id);
      return [
        s.id,
        {
          id: s.id,
          name: s.who?.trim().split(/\s+/)[0] || s.franchise,
          franchise: s.franchise,
          seed: s.seed,
          mine: s.mine,
          inField: inField.has(s.id),
          record: r ? `${r.wins}–${r.losses}${r.ties ? `–${r.ties}` : ""}` : "",
        },
      ];
    }),
  );
  const seed = (id: string) => teams.get(id)?.seed ?? 99;

  const gameOf = (g: ApiGame, bracket: Game["bracket"], round: number): Game => {
    const [h, a] = [g.home.id, g.away.id];
    const points = { [h]: g.home.points ?? 0, [a]: g.away.points ?? 0 };
    const leader = g.winner ?? (points[h] === points[a] ? (seed(h) <= seed(a) ? h : a) : points[h] > points[a] ? h : a);
    const trailer = leader === h ? a : h;
    const chasing = g.live ? (trailer === h ? g.live.home : g.live.away).left.length : null;
    return {
      id: g.id,
      week: g.week,
      round,
      bracket,
      forPlace: g.forPlace ?? (bracket === "title" && round === rounds ? 1 : null),
      state: g.final ? "final" : g.live ? "live" : "pre",
      home: h,
      away: a,
      points,
      leader,
      trailer,
      winner: g.final ? leader : chasing === 0 ? leader : null,
      live: g.live ?? null,
    };
  };

  const games: Game[] = [
    ...(p.drawn ?? []).flatMap((r) => r.games.map((g) => gameOf(g, "title", r.round))),
    ...(p.consolation ?? []).map((g) => gameOf(g, "consolation", g.round ?? 1)),
    ...(p.placement ?? []).map((g) => gameOf(g, "place", g.round ?? rounds)),
  ];
  // The toilet bowl is one game over two weeks: the total decides it, and only
  // once the second week has nobody left who could turn it round.
  const t = p.toilet;
  if (t) {
    const weeks = t.byWeek ?? [];
    const latest = weeks[weeks.length - 1];
    const second = weeks.length === 2;
    const g = gameOf(
      { id: t.id, week: latest?.week ?? t.weeks[t.weeks.length - 1], final: t.final, winner: t.winner, live: latest?.live ?? null, home: t.home, away: t.away },
      "toilet",
      second ? rounds : rounds - 1,
    );
    if (!t.final && !second) g.winner = null;
    // Between the two weeks it is under way, not waiting.
    if (g.state === "pre" && weeks.some((w) => w.final)) g.state = "live";
    games.push(g);
  }

  const last = games.find((g) => g.bracket === "title" && g.round === rounds);
  const crowned = p.champions.find((c) => c.season === p.season)?.manager_id ?? null;
  const champion = crowned ?? (last?.state === "final" ? last.winner : null);
  const drawn = Math.max(1, ...games.filter((g) => g.bracket === "title").map((g) => g.round));
  const shape = { field: p.field ?? p.seeds.length, total: teams.size, rounds };
  const placeGames: PlaceGame[] = games.map((g) => ({
    bracket: g.bracket,
    round: g.round,
    forPlace: g.bracket === "toilet" ? null : g.forPlace,
    home: g.home,
    away: g.away,
    winner: g.winner,
    leader: g.state === "pre" ? null : g.leader,
  }));
  const settled = new Map((p.finish ?? []).map((f) => [f.id, f.place]));
  const firsts = new Map((p.draft?.firsts ?? []).map((f) => [f.from, f.owner]));

  return {
    stage: champion ? "champion" : drawn >= rounds ? "final" : drawn === rounds - 1 ? "semis" : "first",
    season: p.season ?? 0,
    teams,
    me: [...teams.values()].find((x) => x.mine)?.id ?? null,
    games,
    champion,
    total: teams.size,
    lastWeek: p.roundWeeks?.[rounds - 1] ?? Math.max(...games.map((g) => g.week)),
    places: (team, hold = false) => {
      const place = settled.get(team);
      return place != null ? [place] : placesOpen(team, inField.has(team), placeGames, shape, hold);
    },
    firstOwner: (team) => firsts.get(team) ?? team,
  };
}

/** Who is likelier to win from here, which is not always who is ahead. */
export const favorite = (g: Game): string => g.winner ?? (chanceOf(g, g.leader).value >= 0.5 ? g.leader : g.trailer);

/** The chance a side wins, and the words for it. */
export function chanceOf(g: Game, team: string): { value: number; text: string } {
  if (g.winner) return g.winner === team ? { value: 1, text: "100%" } : { value: 0, text: "0%" };
  const p = g.live ? (g.home === team ? g.live.homeWins : 1 - g.live.homeWins) : 0.5;
  const whole = Math.round(p * 100);
  return { value: p, text: whole < 1 ? "<1%" : whole > 99 ? ">99%" : `${whole}%` };
}
