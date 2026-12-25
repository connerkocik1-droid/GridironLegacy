/**
 * Whose photograph goes on a Daily 7's card.
 *
 * Two places to look. daily7-headshots.json is keyed to the man himself, by
 * the id his row carries, and is filled by scripts/daily7-headshots.mjs. The
 * league's own lookup comes second, and it only knows names: it was built for
 * this season's pool, while the game deals men back to the 1950s. Jacoby Jones
 * of the 2010 Texans is not the rookie of that name, so a name only counts if
 * the man it belongs to was in the league the year the card shows.
 */

import { HEADSHOTS, expOf, find, headshot } from "@/data/league-data";
import type { Coach, Player } from "./daily7";

/** Key to a picture: an https address, or a path under public/. */
export type Faces = Record<string, string>;

export const faceKey = (x: Coach | Player) => (x.kind === "coach" ? `HC:${x.name}` : x.id);

/** The feed's experience is a year out for some men, so allow it two. */
const SLACK = 2;
const inLeague = (name: string, season: number, year: number) => {
  const experience = expOf({ n: name });
  return experience == null || season >= year - experience - SLACK;
};

/** A name without its accents, points and suffix: James Cook III is James Cook. */
const plain = (name: string) =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "");
let spelled: Map<string, string[]> | null = null;
/** The league's own spellings of a name, for when the two feeds disagree. */
function spellings(name: string): string[] {
  if (!spelled) {
    spelled = new Map();
    for (const n of Object.keys(HEADSHOTS)) spelled.set(plain(n), [...(spelled.get(plain(n)) ?? []), n]);
  }
  return spelled.get(plain(name)) ?? [];
}

export function faceOf(x: Coach | Player, faces: Faces, year = new Date().getFullYear()): string {
  const own = faces[faceKey(x)];
  if (own) return own;
  if (x.kind === "coach") return "";
  if (headshot(x.name)) return inLeague(x.name, x.season, year) ? headshot(x.name) : "";
  // A suffix is often the only thing between a father and his son, so a looser
  // match has to play the same position as well as belong to the same years.
  const same = spellings(x.name).filter((n) => find(n)?.p === x.pos && inLeague(n, x.season, year));
  return same.length === 1 ? headshot(same[0]) : "";
}
