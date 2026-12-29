#!/usr/bin/env node
/**
 * Fills src/data/daily7-headshots.json from a photo source you supply.
 *
 *   npm run daily7:headshots -- photos.csv            add or update pictures
 *   npm run daily7:headshots -- photos.csv --check    say what it would do
 *   npm run daily7:headshots -- --missing needed.csv  list who has no picture
 *
 * The source is any CSV with a heading row. It needs one column for the
 * picture (photo, headshot, headshot_url, url) and at least one that says who
 * it is (key, gsis_id, id, or a name: name, display_name, full_name). The list
 * --missing writes is itself a valid source once its photo column is filled.
 *
 * An id always wins. A name is only trusted when exactly one row carries it,
 * and, if the source says when he played, when those years touch the card's.
 * Coaches are matched by key, or by name in a row whose position says coach:
 * plenty of them played, and a player file would give their playing photo.
 *
 * A source with no photo of a man often sends the same stand-in for all of
 * them, each under an address of its own. So every web picture is asked for its
 * fingerprint, which takes a few minutes, and one that several men share is
 * dropped: a real photo belongs to one man.
 *
 * Only use pictures you have the right to show. /Daily7 is a public page.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COACHES, PLAYERS } from "../src/data/daily7-data.js";
import { REFRESHES } from "../src/data/daily7-season.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src/data/daily7-headshots.json");

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const body = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (body[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(Boolean)) rows.push(row);
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

/** Everybody the game can deal, once each. */
export function everybody() {
  const men = new Map();
  for (const [pos, id, name, season, team] of [...PLAYERS, ...REFRESHES.flatMap((r) => r.players)]) {
    const m = men.get(id) ?? { key: id, name, position: pos, first: season, last: season, teams: new Set() };
    m.first = Math.min(m.first, season);
    m.last = Math.max(m.last, season);
    m.teams.add(team);
    men.set(id, m);
  }
  for (const [name, , , team] of COACHES) men.set(`HC:${name}`, { key: `HC:${name}`, name, position: "HC", first: null, last: null, teams: new Set([team]) });
  return [...men.values()];
}

const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "").replace(/[^a-z]/g, "");
const pick = (r, names) => names.map((n) => r[n]).find(Boolean) ?? "";
const usable = (src) => /^https:\/\/[^\s"'<>]+$/.test(src) || (/^\/[\w./-]+$/.test(src) && !src.includes("..") && fs.existsSync(path.join(ROOT, "public", src)));

export function match(men, rows) {
  const byKey = new Map(), byName = new Map();
  let unusable = 0;
  for (const r of rows) {
    const photo = pick(r, ["photo", "headshot", "headshot_url", "url"]);
    if (!photo) continue;
    if (!usable(photo)) { unusable++; continue; }
    const row = { photo, first: Number(pick(r, ["rookie_season", "first"])) || null, last: Number(pick(r, ["last_season", "last"])) || null, coach: /^(hc|coach|head coach)$/i.test(pick(r, ["position", "type"])) };
    const key = pick(r, ["key", "gsis_id", "id"]);
    if (key) byKey.set(key, row);
    const name = plain(pick(r, ["name", "display_name", "full_name"]));
    if (name) byName.set(name, [...(byName.get(name) ?? []), row]);
  }
  const found = {}, unsure = [];
  for (const m of men) {
    const own = byKey.get(m.key);
    if (own) { found[m.key] = own.photo; continue; }
    const coach = m.position === "HC";
    const named = (byName.get(plain(m.name)) ?? []).filter((r) => r.coach === coach && (coach || !r.first || !r.last || (r.first <= m.first && r.last >= m.last)));
    if (named.length === 1) found[m.key] = named[0].photo;
    else if (named.length > 1) unsure.push(m.name);
  }
  return { found, unsure, unusable };
}

/** Everybody whose picture is the same file as somebody else's. Two could be a father and son mixed up; three is a stand-in. */
export function standIns(prints) {
  const sharing = new Map();
  for (const [key, print] of Object.entries(prints)) if (print) sharing.set(print, [...(sharing.get(print) ?? []), key]);
  return [...sharing.values()].filter((keys) => keys.length >= 3).flat();
}

/** The server's fingerprint of each picture, without fetching the picture. */
async function fingerprints(found) {
  const queue = Object.keys(found).filter((k) => found[k].startsWith("https:"));
  const prints = {};
  const worker = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      try {
        const res = await fetch(found[key], { method: "HEAD", signal: AbortSignal.timeout(20_000) });
        prints[key] = res.ok ? res.headers.get("etag") : null;
      } catch {
        prints[key] = null; // Not answering is not the same as being a stand-in.
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return prints;
}

async function main() {
  const args = process.argv.slice(2);
  const men = everybody();
  const have = JSON.parse(fs.readFileSync(OUT, "utf8"));
  const list = args.indexOf("--missing");
  const source = args.find((a, i) => !a.startsWith("--") && i !== list + 1) ?? (list < 0 ? args[0] : null);
  if (!source && list < 0) {
    console.error("Usage: npm run daily7:headshots -- photos.csv [--check] | --missing needed.csv");
    process.exit(1);
  }
  if (source) {
    const { found, unsure, unusable } = match(men, parseCsv(fs.readFileSync(source, "utf8")));
    console.log("Checking the pictures. This can take a few minutes.");
    const dropped = standIns(await fingerprints(found));
    for (const key of dropped) delete found[key];
    Object.assign(have, found);
    const players = men.filter((m) => m.position !== "HC"), coaches = men.filter((m) => m.position === "HC");
    const got = (l) => `${l.filter((m) => have[m.key]).length} of ${l.length}`;
    console.log(`Players with their own picture: ${got(players)}`);
    console.log(`Coaches with their own picture: ${got(coaches)}`);
    if (unusable) console.log(`Rows skipped, not an https address or a file under public/: ${unusable}`);
    if (dropped.length) console.log(`Left out, the same stand-in picture for all of them: ${dropped.length}`);
    if (unsure.length) console.log(`More than one man of that name, left alone: ${unsure.join(", ")}`);
    if (args.includes("--check")) console.log("Nothing written.");
    else fs.writeFileSync(OUT, `${JSON.stringify(Object.fromEntries(Object.entries(have).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1)}\n`);
  }
  if (list >= 0) {
    const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
    const need = men.filter((m) => !have[m.key]);
    const lines = need.map((m) => [m.key, m.name, m.position, m.first ?? "", m.last ?? "", [...m.teams].join(" "), ""].map(cell).join(","));
    fs.writeFileSync(args[list + 1], `key,name,position,first,last,teams,photo\n${lines.join("\n")}\n`);
    console.log(`${need.length} still need a picture: ${args[list + 1]}`);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
