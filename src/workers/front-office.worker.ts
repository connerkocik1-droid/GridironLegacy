/**
 * The Front Office league, off the main thread.
 *
 * Holds one league in memory, runs the season and offseason on request,
 * autosaves to IndexedDB (gzipped) after anything that moves the game on,
 * and answers the screens with small views (league/views.ts), never the
 * whole state.
 */
import { isSeasonOver, newLeague, simUntil, simWeek } from "../lib/front-office/league/league";
import { advanceOffseason } from "../lib/front-office/league/offseason";
import { setDepth } from "../lib/front-office/league/roster";
import type { LeagueState } from "../lib/front-office/league/state";
import { homeView, leagueView, rosterView, saveMeta } from "../lib/front-office/league/views";
import { compressSave, decompressSave, fromSave, toSave } from "../lib/front-office/save/serialize";
import { deleteSlot, listSlots, readSlot, writeSlot, type SlotMeta } from "../lib/front-office/save/store";
import { fetchBundle, parseBundle } from "../lib/front-office/seasons";
import type { Command, Request, Response } from "../lib/front-office/worker-protocol";

let state: LeagueState | null = null;
let slot: { id: string; name: string } | null = null;

const post = (r: Response, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(r, transfer);

function need(): LeagueState {
  if (!state) throw new Error("no league is open");
  return state;
}

const newId = () => `fo-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;

async function persist(): Promise<SlotMeta> {
  const s = need();
  const savedAt = new Date().toISOString();
  const gz = await compressSave(toSave(s, savedAt));
  const meta: SlotMeta = { ...saveMeta(s), id: slot!.id, name: slot!.name, savedAt, bytes: gz.byteLength };
  await writeSlot(meta, gz);
  return meta;
}

async function handle(c: Command, progress: (text: string) => void): Promise<[unknown, Transferable[]?]> {
  switch (c.cmd) {
    case "status":
      return [{ slot: slot?.id ?? null, meta: state ? saveMeta(state) : null }];
    case "list":
      return [await listSlots()];
    case "newGame": {
      progress("Loading the season");
      const bundle = "bytes" in c.source ? await parseBundle(c.source.bytes) : await fetchBundle(c.source.base, c.source.file);
      progress("Building the league");
      const seed = c.seed ?? Math.floor(Math.random() * 2 ** 31);
      state = newLeague(bundle, { team: c.team, difficulty: c.difficulty, seed });
      slot = { id: newId(), name: c.name?.trim() || `${c.team} ${bundle.season}` };
      return [await persist()];
    }
    case "load": {
      const gz = await readSlot(c.slot);
      if (!gz) throw new Error("that save is gone");
      state = fromSave(await decompressSave(gz));
      const list = await listSlots();
      const meta = list.find((m) => m.id === c.slot);
      slot = { id: c.slot, name: meta?.name ?? "Save" };
      return [meta ?? (await persist())];
    }
    case "delete":
      await deleteSlot(c.slot);
      if (slot?.id === c.slot) { state = null; slot = null; }
      return [null];
    case "rename": {
      const list = await listSlots();
      const meta = list.find((m) => m.id === c.slot);
      const gz = await readSlot(c.slot);
      if (!meta || !gz) throw new Error("that save is gone");
      const name = c.name.trim() || meta.name;
      await writeSlot({ ...meta, name }, gz);
      if (slot?.id === c.slot) slot.name = name;
      return [null];
    }
    case "export": {
      const s = need();
      const gz = await compressSave(toSave(s, new Date().toISOString()));
      return [{ bytes: gz, name: `${slot?.name ?? "front-office"}.fosave`.replace(/[^\w.-]+/g, "-") }, [gz.buffer]];
    }
    case "import": {
      const text = c.bytes[0] === 0x1f && c.bytes[1] === 0x8b ? await decompressSave(c.bytes) : new TextDecoder().decode(c.bytes);
      state = fromSave(text);
      slot = { id: newId(), name: `${state.userTeam} ${state.season} (imported)` };
      return [await persist()];
    }
    case "sim": {
      const s = need();
      if (s.phase === "offseason") throw new Error("the season is over; run the offseason first");
      if (c.to === "week") simWeek(s);
      else if (c.to === "playoffs") {
        simUntil(s, (x) => { if (x.phase === "regular") progress(`Week ${x.week}`); return x.phase !== "regular"; });
      } else {
        simUntil(s, (x) => { progress(x.phase === "regular" ? `Week ${x.week}` : "Playoffs"); return isSeasonOver(x); });
      }
      await persist();
      return [saveMeta(s)];
    }
    case "offseason": {
      const s = need();
      progress("Retirements, development, re-signings, the draft");
      advanceOffseason(s);
      await persist();
      return [saveMeta(s)];
    }
    case "setDepth": {
      const s = need();
      setDepth(s, s.userTeam, c.pos, c.order);
      await persist();
      return [null];
    }
    case "home":
      return [homeView(need())];
    case "roster":
      return [rosterView(need(), c.team)];
    case "league":
      return [leagueView(need())];
  }
}

// One command at a time, in the order they came, so a view never reads a half-run week.
let queue: Promise<void> = Promise.resolve();

self.onmessage = (e: MessageEvent<Request>) => {
  const req = e.data;
  queue = queue.then(async () => {
    try {
      const [result, transfer] = await handle(req, (text) => post({ id: req.id, progress: text }));
      post({ id: req.id, ok: true, result }, transfer ?? []);
    } catch (err) {
      post({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
};
