/** [position, id, name, season, team, jersey, rating, style, stat line, career peak in a down year or 0, flags] */
export type PlayerRow = [string, string, string, number, string, number, number, string, string, number, number];
/** [name, offense, defense, team, wins, losses, ties, playoff wins, titles, [first, last season since 2000], teams, flags, overall] */
export type CoachRow = [string, string, string, string, number, number, number, number, number, [number, number], string[], number, number];

/** Flags are 1 for a rookie season, 2 for born in Texas, 4 for the Hall of Fame. */
export const PLAYERS: PlayerRow[];
/** Best resume first: a board is six neighbours in this order. */
export const COACHES: CoachRow[];
