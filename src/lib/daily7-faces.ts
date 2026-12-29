/**
 * Whose photograph goes on a Daily 7's card.
 *
 * Three places to look. First the commissioner's sheet (daily7-sheet.ts), then
 * daily7-headshots.json, filled by scripts/daily7-headshots.mjs. Both are keyed
 * to the man himself, by the id his row carries, and the caller lays the first
 * over the second.
 *
 * The league's own lookup comes last, and it only knows names: it was built for
 * this season's pool, while the game deals men back to the 1950s. Jacoby Jones
 * of the 2010 Texans is not the rookie of that name, so a name only counts if
 * the man it belongs to was in the league the year the card shows.
 */

import { HEADSHOTS, expOf, find, headshot } from "@/data/league-data";
import aliases from "@/data/name-aliases.json";
import { NOBODY } from "./daily7-sheet";
import { normalizeName } from "./player-names";
import type { Coach, Player } from "./daily7";

/** Key to a picture: an https address, or a path under public/. */
export type Faces = Record<string, string>;

/**
 * The same picture at the width it is drawn. NFL.com keeps its originals up to
 * 3400px wide and will send any size asked for; a card needs a few hundred.
 */
export const sized = (src: string, width: number) =>
  src.startsWith("https://static.www.nfl.com/") ? src.replace("/f_auto,q_auto/", `/f_auto,q_auto,w_${width}/`) : src;

export const faceKey = (x: Coach | Player) => (x.kind === "coach" ? `HC:${x.name}` : x.id);

/** The feed's experience is a year out for some men, so allow it two. */
const SLACK = 2;
const inLeague = (name: string, season: number, year: number) => {
  const experience = expOf({ n: name });
  return experience == null || season >= year - experience - SLACK;
};

let spelled: Map<string, string[]> | null = null;
/** The league's own spellings of a name, for when the two feeds disagree. */
function spellings(name: string): string[] {
  if (!spelled) {
    spelled = new Map();
    for (const n of Object.keys(HEADSHOTS)) spelled.set(normalizeName(n), [...(spelled.get(normalizeName(n)) ?? []), n]);
  }
  const known = aliases.groups.find((group) => group.includes(name)) ?? [name];
  return known.flatMap((n) => spelled!.get(normalizeName(n)) ?? []);
}

export function faceOf(x: Coach | Player, faces: Faces, year = new Date().getFullYear()): string {
  const own = faces[faceKey(x)];
  if (own) return own === NOBODY ? "" : own;
  if (x.kind === "coach") return "";
  if (headshot(x.name)) return inLeague(x.name, x.season, year) ? headshot(x.name) : "";
  // A suffix is often the only thing between a father and his son, so a looser
  // match has to play the same position as well as belong to the same years.
  const same = spellings(x.name).filter((n) => find(n)?.p === x.pos && inLeague(n, x.season, year));
  return same.length === 1 ? headshot(same[0]) : "";
}
