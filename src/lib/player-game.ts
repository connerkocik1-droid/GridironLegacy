import type { Game } from "./espn";
import type { TeamGame } from "./nfl-week";
import { gameFor, shortStatus } from "./use-nfl-games";

/** A player's game this week, however it came to be known. */
export interface PlayerGame {
  state: "pre" | "in" | "post";
  /** "@ CIN" or "v BAL". */
  against: string;
  startsAt: string;
  /** "Q3 4:12" while it is on. */
  clock: string;
}

/**
 * What his club is doing this week: a game, a bye, or not known.
 *
 * Those last two are not the same. A bye is a week whose games we hold and his
 * club is not in; holding none of them says nothing about him. Between Monday
 * night and ESPN turning its own week over, the league is already on the next
 * one with no fixtures stored for it, and reading that as a bye told every
 * manager that every player he had was off.
 *
 * The league's own copy answers first (`own`), then the slate on screen, and
 * the slate only when it is for the week being asked about.
 */
export function playerGame(
  team: string | null | undefined,
  own: TeamGame | null | undefined,
  slate: { games: Game[]; week: number | null },
  week: number | null | undefined,
): PlayerGame | "bye" | null {
  const rightWeek = slate.games.length > 0 && (week == null || slate.week == null || slate.week === week);
  const g = rightWeek ? gameFor(slate.games, team) : null;
  const clock = g?.state === "in" ? shortStatus(g.statusDetail) : "";
  if (own) return { state: own.state, against: `${own.away ? "@" : "v"} ${own.opponent}`, startsAt: own.startsAt, clock };
  if (g && team) {
    const home = gameFor([{ ...g, away: null }], team) != null;
    return { state: g.state, against: `${home ? "v" : "@"} ${(home ? g.away : g.home)?.abbrev ?? ""}`.trim(), startsAt: g.date, clock };
  }
  return rightWeek && team && team !== "FA" ? "bye" : null;
}

/** "Sun 12:00", on the reader's own clock. */
export function kickoffShort(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).replace(/\s[AP]M/, "");
}

/** The line under his name. Nothing at all when nothing is known. */
export function gameLine(g: PlayerGame | "bye" | null): string {
  if (g === "bye") return "No game this week";
  if (!g) return "";
  if (g.state === "in") return `${g.against} ${g.clock}`.trim();
  return g.state === "post" ? `${g.against} F` : `${g.against} ${kickoffShort(g.startsAt)}`.trim();
}
