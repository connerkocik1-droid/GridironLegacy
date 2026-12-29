/**
 * Where each team can still finish, and so which pick its first-rounder can
 * still be. Pure, so it can be tested without a page.
 *
 * The rookie draft goes last place first, so a place is a pick: tenth of ten
 * picks first. The postseason plays every place out — the final, then the
 * games for 3rd, 5th and 7th, and the toilet bowl for 9th — so a team's range
 * is whatever its last game leaves open.
 */

export interface PlaceGame {
  bracket: "title" | "consolation" | "place" | "toilet";
  /** 1 is the first playoff week. */
  round: number;
  /** The place it decides, for a game that decides one. */
  forPlace: number | null;
  home: string;
  away: string;
  /** Who won, or who can no longer be caught. Null while it is open. */
  winner: string | null;
  /** Who is ahead right now. Null before it starts, or when level. */
  leader: string | null;
}

export interface PlaceShape {
  /** Teams in the title bracket. */
  field: number;
  /** Teams in the league. */
  total: number;
  /** Rounds in the title bracket. */
  rounds: number;
}

const span = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/**
 * The places a team can still finish in, best first.
 *
 * `hold` answers a different question: where it lands if every game in
 * progress ends the way it stands. Null for a league whose postseason is not
 * this shape — six in the field and four outside it.
 */
export function placesOpen(team: string, inField: boolean, games: PlaceGame[], shape: PlaceShape, hold = false): number[] | null {
  if (shape.field !== 6 || shape.total !== 10 || shape.rounds !== 3) return null;
  const mine = games
    .filter((g) => g.home === team || g.away === team)
    .sort((a, b) => b.round - a.round);
  const g = mine[0];
  // A top seed resting through the first round is in the semi-finals already.
  if (!g) return inField ? span(1, 4) : span(5, 10);

  const winner = g.winner ?? (hold ? g.leader : null);
  const split = (win: number[], lose: number[]) => (winner == null ? [...win, ...lose] : winner === team ? win : lose);

  if (g.bracket === "toilet") {
    // One game over two weeks: a lead at half-way is not a place.
    return g.round < shape.rounds && !(hold && g.leader)
      ? [shape.total - 1, shape.total]
      : split([shape.total - 1], [shape.total]);
  }
  const place = g.forPlace ?? (g.bracket === "title" && g.round === shape.rounds ? 1 : null);
  if (place != null) return split([place], [place + 1]);
  if (g.bracket === "title") return g.round === 1 ? split(span(1, 4), span(5, 8)) : split([1, 2], [3, 4]);
  return g.round === 1 ? split(span(5, 8), span(9, 10)) : split([5, 6], [7, 8]);
}

/** The picks a range of places is worth, earliest first. */
export const picksFor = (places: number[], total: number) => places.map((p) => total + 1 - p).sort((a, b) => a - b);

/** "No. 3", "No. 3 or 4", "No. 7 to 10". */
export function pickRange(picks: number[]): string {
  if (picks.length === 1) return `No. ${picks[0]}`;
  if (picks.length === 2) return `No. ${picks[0]} or ${picks[1]}`;
  return `No. ${picks[0]} to ${picks[picks.length - 1]}`;
}
