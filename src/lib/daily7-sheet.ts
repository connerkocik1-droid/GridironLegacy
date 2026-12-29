/**
 * The spreadsheet of Daily 7's photos: one row for each player and coach, with
 * a column for a link to his picture. The commissioner fills it in, and the
 * game reads it through /api/daily7/photos, so a new photo needs no release.
 *
 * The sheet is shared so that anybody with its link can view it, which is what
 * lets the server read it without a key. Only its owner can edit it.
 */

import type { Faces } from "./daily7-faces";

export const SHEET_ID = "1mvmU2510rpAWNcfbeO5tvi6cysxfmh3lllkfJhVN-rU";
/** The Headshots tab. */
const TAB = 431819809;
const SHEET_CSV = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${TAB}`;
/** How long a copy is good for, in seconds. */
export const FRESH = 120;

/** Typed in place of a link, this puts the drawn portrait back. */
export const NOBODY = "none";

function rows(csv: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (csv[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === "\n") {
      row.push(cell.trim());
      cell = "";
      if (ch === "\n") { out.push(row); row = []; }
    } else if (ch !== "\r") cell += ch;
  }
  row.push(cell.trim());
  out.push(row);
  return out;
}

/**
 * Whoever has a usable link, by the id in the sheet's last column. The heading
 * row is found by name, so notes above it and columns moved about do no harm.
 */
export function facesFrom(csv: string): Faces {
  const all = rows(csv);
  const top = all.findIndex((r) => r.includes("Photo link") && r.includes("ID"));
  if (top < 0) throw new Error("no heading row");
  const link = all[top].indexOf("Photo link");
  const id = all[top].indexOf("ID");
  const faces: Faces = {};
  for (const r of all.slice(top + 1)) {
    const src = r[link] ?? "";
    if (!r[id]) continue;
    if (src.toLowerCase() === NOBODY) faces[r[id]] = NOBODY;
    else if (/^https:\/\/[^\s"'<>]+$/.test(src)) faces[r[id]] = src;
  }
  return faces;
}

export async function readSheet(): Promise<Faces> {
  const res = await fetch(SHEET_CSV, { next: { revalidate: FRESH }, signal: AbortSignal.timeout(8000) });
  // A sheet that is no longer shared answers with a sign-in page, and a 200.
  if (!res.ok || !res.headers.get("content-type")?.includes("text/csv")) throw new Error(`sheet answered ${res.status}`);
  return facesFrom(await res.text());
}
