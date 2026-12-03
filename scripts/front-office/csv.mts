/** A small CSV reader for the nflverse files: quoted fields, commas and newlines inside quotes. */
import fs from "node:fs";
import zlib from "node:zlib";

export type Row = Record<string, string>;

export function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  if (!head) return [];
  return body.filter((r) => r.length > 1 || r[0]).map((r) => {
    const o: Row = {};
    head.forEach((h, i) => { o[h] = r[i] ?? ""; });
    return o;
  });
}

/** Read a cached file, gzipped or not. Missing files read as no rows. */
export function readCsv(file: string): Row[] {
  if (!fs.existsSync(file)) return [];
  const buf = fs.readFileSync(file);
  const text = file.endsWith(".gz") ? zlib.gunzipSync(buf).toString("utf8") : buf.toString("utf8");
  return parseCsv(text);
}

/** A number, or undefined for blanks and NA. */
export const num = (v: string | undefined): number | undefined => {
  if (v == null || v === "" || v === "NA") return undefined;
  const x = Number(v);
  return Number.isFinite(x) ? x : undefined;
};
