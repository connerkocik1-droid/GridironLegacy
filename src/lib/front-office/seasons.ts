/**
 * Where the season bundles come from.
 *
 * Bundles are static files built by scripts/front-office/build.mts: a
 * manifest.json and one season-YYYY-wNN.json.gz per start point. The game
 * reads them from NEXT_PUBLIC_FRONT_OFFICE_SEASONS_URL when that is set,
 * otherwise from the public front-office-seasons bucket of the app's
 * Supabase project. When neither answers, the new-game screen offers to open
 * a bundle file from disk instead.
 */
import type { SeasonBundle } from "./bundle";

export interface StartPoint {
  season: number;
  week: number;
  file: string;
  players: number;
  issues: number;
}

export interface Manifest {
  version: number;
  builtAt: string;
  starts: StartPoint[];
}

export const BUCKET = "front-office-seasons";

/** The folder the bundles sit in, without a trailing slash, or null when none is configured. */
export function seasonsBase(env: { seasons?: string; supabase?: string } = {
  seasons: process.env.NEXT_PUBLIC_FRONT_OFFICE_SEASONS_URL,
  supabase: process.env.NEXT_PUBLIC_SUPABASE_URL,
}): string | null {
  if (env.seasons) return env.seasons.replace(/\/+$/, "");
  if (env.supabase) return `${env.supabase.replace(/\/+$/, "")}/storage/v1/object/public/${BUCKET}`;
  return null;
}

export async function fetchManifest(base: string): Promise<Manifest> {
  const res = await fetch(`${base}/manifest.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(`season list unavailable (${res.status})`);
  const m = (await res.json()) as Manifest;
  if (!Array.isArray(m.starts)) throw new Error("season list is malformed");
  return m;
}

const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/** A bundle from its bytes, gzipped or not (a server may already have undone the gzip). */
export async function parseBundle(bytes: Uint8Array): Promise<SeasonBundle> {
  let data = bytes;
  if (isGzip(bytes)) {
    const out = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
    data = new Uint8Array(await new Response(out).arrayBuffer());
  }
  const b = JSON.parse(new TextDecoder().decode(data)) as SeasonBundle;
  if (!b || typeof b.season !== "number" || !Array.isArray(b.players) || !Array.isArray(b.teams)) {
    throw new Error("that file is not a Front Office season");
  }
  return b;
}

export async function fetchBundle(base: string, file: string): Promise<SeasonBundle> {
  const res = await fetch(`${base}/${file}`);
  if (!res.ok) throw new Error(`season file unavailable (${res.status})`);
  return parseBundle(new Uint8Array(await res.arrayBuffer()));
}
