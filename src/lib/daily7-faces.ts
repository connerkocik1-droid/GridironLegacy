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

import { expOf, headshot } from "@/data/league-data";
import type { Coach, Player } from "./daily7";

/** Key to a picture: an https address, or a path under public/. */
export type Faces = Record<string, string>;

export const faceKey = (x: Coach | Player) => (x.kind === "coach" ? `HC:${x.name}` : x.id);

/** The feed's experience is a year out for some men, so allow it two. */
const SLACK = 2;

export function faceOf(x: Coach | Player, faces: Faces, year = new Date().getFullYear()): string {
  const own = faces[faceKey(x)];
  if (own) return own;
  if (x.kind === "coach") return "";
  const experience = expOf({ n: x.name });
  if (experience != null && x.season < year - experience - SLACK) return "";
  return headshot(x.name);
}
