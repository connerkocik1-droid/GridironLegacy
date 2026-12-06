/**
 * Saves: the league state as versioned JSON, gzip-compressed for storage.
 *
 * `toSave` and `fromSave` are pure and synchronous (JSON text in and out),
 * so they run the same in the worker, in tests and in a script. Compression
 * uses the platform's CompressionStream (browsers and Node 18+), so no
 * library is needed. A save from an older engine goes through `migrate`
 * before it is used; a save from a newer one is refused.
 */
import { ENGINE_VERSION, type LeagueState } from "../league/state";
import { ensureClasses, makeScouts, newScouting } from "../league/draft";

export interface SaveFile {
  format: "front-office-save";
  engineVersion: number;
  savedAt: string;
  state: LeagueState;
}

export function toSave(state: LeagueState, savedAt: string): string {
  const file: SaveFile = { format: "front-office-save", engineVersion: state.engineVersion, savedAt, state };
  return JSON.stringify(file);
}

/** Bring an older save up to this engine. Each version's changes go here as they happen. */
export function migrate(file: SaveFile): SaveFile {
  if (file.engineVersion > ENGINE_VERSION) {
    throw new Error(`this save is from a newer version of Front Office (engine ${file.engineVersion})`);
  }
  const state = file.state as LeagueState & Partial<Pick<LeagueState, "offseason" | "compPicks" | "pickMoves">>;
  // Version 2 split the offseason into steps and added comp picks and pick swaps.
  if (file.engineVersion < 2) {
    state.offseason ??= null;
    state.compPicks ??= [];
    state.pickMoves ??= [];
    state.engineVersion = 2;
    file.engineVersion = 2;
  }
  // Version 3 added college classes, scouts and the draft room; older saves get generated classes.
  if (file.engineVersion < 3) {
    const s3 = state as LeagueState & Partial<Pick<LeagueState, "prospects" | "futureClasses" | "scouting" | "draft" | "drafts">>;
    s3.prospects ??= {};
    s3.futureClasses ??= [];
    s3.scouting ??= newScouting();
    s3.draft ??= null;
    s3.drafts ??= [];
    makeScouts(state);
    ensureClasses(state);
    state.engineVersion = 3;
    file.engineVersion = 3;
  }
  return file;
}

export function fromSave(text: string): LeagueState {
  const file = JSON.parse(text) as SaveFile;
  if (file.format !== "front-office-save") throw new Error("not a Front Office save");
  return migrate(file).state;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function compressSave(text: string): Promise<Uint8Array> {
  return pipe(new TextEncoder().encode(text), new CompressionStream("gzip"));
}

export async function decompressSave(bytes: Uint8Array): Promise<string> {
  return new TextDecoder().decode(await pipe(bytes, new DecompressionStream("gzip")));
}
