"use client";

/**
 * The screens' side of the worker: one worker for the whole tab, kept at
 * module level so moving between Front Office pages keeps the league open.
 * `call` sends a command and resolves with its result; `useFrontOffice`
 * gives a component the open save, whether a command is running, and a
 * version number that goes up whenever the league changes, so views know to
 * read themselves again.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import type { SaveMeta } from "@/lib/front-office/league/views";
import type { Command, Response, Results } from "@/lib/front-office/worker-protocol";

interface Snapshot {
  ready: boolean;
  meta: SaveMeta | null;
  slot: string | null;
  busy: string | null;
  error: string | null;
  version: number;
}

let snap: Snapshot = { ready: false, meta: null, slot: null, busy: null, error: null, version: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<Snapshot>) => {
  snap = { ...snap, ...patch };
  for (const l of listeners) l();
};

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; label: string | null }>();

/** Commands that change the league, and what to say while they run. */
const CHANGES: Partial<Record<Command["cmd"], string>> = {
  newGame: "Starting the league",
  load: "Opening the save",
  import: "Opening the save",
  sim: "Simulating",
  offseason: "Running the offseason",
  setDepth: "Saving the depth chart",
  step: "Moving the offseason on",
  staffResign: "The staff is settling your expiring deals",
  offer: "Making the offer",
  cut: "Releasing",
  restructure: "Restructuring",
  tag: "Applying the tag",
  tender: "Sending the tender",
  scout: "",
  proDay: "Sending the scouts",
  setBoard: "",
  pick: "Turning in the card",
  simDraft: "On the clock",
  delete: "",
  proposeTrade: "Calling the other GM",
  setBlock: "",
};

function boot(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("../../workers/front-office.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<Response>) => {
    const r = e.data;
    const p = pending.get(r.id);
    if (!p) return;
    if ("progress" in r) { if (p.label != null) set({ busy: r.progress }); return; }
    pending.delete(r.id);
    if (p.label != null && ![...pending.values()].some((x) => x.label != null)) set({ busy: null });
    if (r.ok) p.resolve(r.result);
    else p.reject(new Error(r.error));
  };
  worker.onerror = (e) => set({ error: e.message || "the game engine stopped", busy: null });
  // Find out what is open (nothing, on a fresh tab).
  call("status").then((s) => set({ ready: true, meta: s.meta, slot: s.slot })).catch(() => set({ ready: true }));
  return worker;
}

type Args<K extends Command["cmd"]> = Omit<Extract<Command, { cmd: K }>, "cmd">;

export function call<K extends Command["cmd"]>(cmd: K, args?: Args<K>, transfer: Transferable[] = []): Promise<Results[K]> {
  const w = boot();
  const id = nextId++;
  const label = CHANGES[cmd] ?? null;
  if (label) set({ busy: label, error: null });
  const done = new Promise<Results[K]>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, label });
  });
  w.postMessage({ id, cmd, ...(args ?? {}) }, transfer);
  if (cmd in CHANGES) {
    done.then(
      () => call("status").then((s) => set({ meta: s.meta, slot: s.slot, version: snap.version + 1 })),
      (e: Error) => set({ error: e.message }),
    );
  }
  return done;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  boot();
  return () => { listeners.delete(l); };
};

const server: Snapshot = { ready: false, meta: null, slot: null, busy: null, error: null, version: 0 };

export function useFrontOffice(): Snapshot {
  return useSyncExternalStore(subscribe, () => snap, () => server);
}

export const clearError = () => set({ error: null });

/**
 * Read a view from the worker, and read it again whenever the league
 * changes. Returns null until the first answer.
 */
export function useView<K extends "home" | "roster" | "league" | "cap" | "freeAgency" | "talk" | "draft" | "trades">(cmd: K, args?: Args<K>): { data: Results[K] | null; error: string | null } {
  const { version, meta } = useFrontOffice();
  const argKey = JSON.stringify(args ?? {});
  const [state, setState] = useState<{ data: Results[K] | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    if (!meta) return;
    let live = true;
    call(cmd, JSON.parse(argKey) as Args<K>).then(
      (data) => { if (live) setState({ data, error: null }); },
      (e: Error) => { if (live) setState({ data: null, error: e.message }); },
    );
    return () => { live = false; };
  }, [cmd, argKey, version, meta]);
  return state;
}

/** Thousands of dollars as "$12.4M". */
export function money(k: number): string {
  const sign = k < 0 ? "-" : "";
  const m = Math.abs(k) / 1000;
  return sign + "$" + (m >= 100 ? m.toFixed(0) : m.toFixed(1)) + "M";
}
