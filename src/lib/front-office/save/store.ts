/**
 * Save slots in the browser's IndexedDB: a small "meta" record per slot for
 * the saves list, and the gzipped save itself in "data", so listing the
 * saves never reads a whole league. Runs in the worker (or any window).
 */
import type { SaveMeta } from "../league/views";

export interface SlotMeta extends SaveMeta {
  id: string;
  name: string;
  savedAt: string;
  bytes: number;
}

const DB = "front-office";
const VERSION = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "id" });
      if (!db.objectStoreNames.contains("data")) db.createObjectStore("data");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let db: Promise<IDBDatabase> | null = null;
const conn = () => (db ??= open());

function run<T>(stores: string[], mode: IDBTransactionMode, body: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  return conn().then((d) => new Promise<T>((resolve, reject) => {
    const tx = d.transaction(stores, mode);
    let result: T;
    const req = body(tx);
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("save was not written"));
  }));
}

export function listSlots(): Promise<SlotMeta[]> {
  return run<SlotMeta[]>(["meta"], "readonly", (tx) => tx.objectStore("meta").getAll())
    .then((all) => (all ?? []).sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
}

export function writeSlot(meta: SlotMeta, gz: Uint8Array): Promise<void> {
  return run<void>(["meta", "data"], "readwrite", (tx) => {
    tx.objectStore("meta").put(meta);
    tx.objectStore("data").put(gz, meta.id);
  });
}

export function readSlot(id: string): Promise<Uint8Array | undefined> {
  return run<Uint8Array | undefined>(["data"], "readonly", (tx) => tx.objectStore("data").get(id));
}

export function deleteSlot(id: string): Promise<void> {
  return run<void>(["meta", "data"], "readwrite", (tx) => {
    tx.objectStore("meta").delete(id);
    tx.objectStore("data").delete(id);
  });
}
