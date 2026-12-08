/**
 * Put the built season files where the game reads them: the public
 * front-office-seasons bucket of the app's Supabase project (seasons.ts).
 *
 * Uploads manifest.json and every season-YYYY-wNN.json.gz from
 * .cache/front-office/bundles (scripts/front-office/build.mts), each with a
 * long cache life except the manifest, which is re-read on every new game.
 * It never deletes, and it touches no other bucket, table or setting. The
 * bucket itself is created separately, once, by the project's owner.
 *
 *   npx tsx scripts/front-office/upload.mts             # list what would go up (the default)
 *   SUPABASE_URL=… SUPABASE_KEY=… npx tsx scripts/front-office/upload.mts --upload
 *
 * SUPABASE_KEY needs upload rights on the bucket (a service-role key, or a
 * key covered by an insert policy on it). Re-running replaces the files in
 * place (upsert), so a rebuilt season goes up the same way.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { BUCKET } from "../../src/lib/front-office/seasons";

const DIR = ".cache/front-office/bundles";
const files = ["manifest.json", ...readdirSync(DIR).filter((f) => /^season-\d{4}-w\d{2}\.json\.gz$/.test(f)).sort()];
const total = files.reduce((s, f) => s + statSync(path.join(DIR, f)).size, 0);

console.log(`${files.length} files, ${(total / 1024 / 1024).toFixed(1)} MB, to the "${BUCKET}" bucket:`);
for (const f of files) console.log(`  ${f}  ${(statSync(path.join(DIR, f)).size / 1024).toFixed(0)} KB`);

if (!process.argv.includes("--upload")) {
  console.log("\nDry run. Add --upload, with SUPABASE_URL and SUPABASE_KEY set, to send them.");
  process.exit(0);
}

const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
const key = process.env.SUPABASE_KEY;
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_KEY.");
  process.exit(1);
}

let failed = 0;
for (const f of files) {
  const manifest = f === "manifest.json";
  const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${f}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      apikey: key,
      "x-upsert": "true",
      // The bundles are stored gzipped and served as they are; parseBundle undoes the gzip.
      "content-type": manifest ? "application/json" : "application/gzip",
      "cache-control": manifest ? "max-age=60" : "max-age=86400",
    },
    body: readFileSync(path.join(DIR, f)),
  });
  console.log(`${res.ok ? "sent" : "FAILED"}  ${f}${res.ok ? "" : ` (${res.status} ${await res.text()})`}`);
  if (!res.ok) failed++;
}
if (failed) process.exit(1);
console.log(`\nDone. The season list is at ${url}/storage/v1/object/public/${BUCKET}/manifest.json`);
