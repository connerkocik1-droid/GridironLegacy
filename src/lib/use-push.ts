"use client";

import { useCallback, useEffect, useState } from "react";

/** What a manager can be told, in the order he is asked. */
export const KINDS = [
  { key: "trades", title: "Trades", note: "Offers, counters and answers" },
  { key: "scores", title: "Scoring updates", note: "When the lead in your matchup changes" },
  { key: "recap", title: "Weekly recap", note: "How your week finished" },
  { key: "injuries", title: "Injuries", note: "When one of your players is ruled out" },
  { key: "moves", title: "Waivers", note: "How your claims went" },
  { key: "projections", title: "Weekly projections", note: "Before the week kicks off" },
  { key: "draft", title: "Draft night", note: "When it’s your pick" },
] as const;

export type Kind = (typeof KINDS)[number]["key"];
export type Prefs = Record<Kind, boolean>;

const all = (on: boolean) => Object.fromEntries(KINDS.map((k) => [k.key, on])) as Prefs;

/**
 * Where this browser stands. "install" is an iPhone looking at the site in a
 * browser tab, where Apple allows no notifications until the app is on the
 * Home Screen; "blocked" is somebody who said no, which only the phone's own
 * settings can undo.
 */
export type PushState = "loading" | "install" | "unsupported" | "unready" | "blocked" | "off" | "on";

/** The application key, as the byte array pushManager.subscribe insists on. */
function keyBytes(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const able = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const iPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** This browser's subscription, if it has one. Never waits for a worker that is not coming. */
async function current(): Promise<globalThis.PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/**
 * Phone alerts: this browser's switch, and the manager's choices.
 *
 * Two things that behave differently. Permission and the subscription belong
 * to this browser, so turning them on here does nothing for a laptop. The
 * choices belong to the manager and follow him everywhere he signs in.
 */
export function usePush() {
  const [state, setState] = useState<PushState>("loading");
  const [prefs, setPrefs] = useState<Prefs>(() => all(false));
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const can = able();
      const sub = can ? await current() : null;
      const res = await fetch(`/api/push${sub ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : ""}`, { cache: "no-store" });
      if (!res.ok) return;
      const body = await res.json();
      setPublicKey(body.publicKey ?? null);
      setPrefs({ ...all(false), ...(body.prefs ?? {}) });
      setState(
        !can ? (iPhone() ? "install" : "unsupported")
        : !body.configured ? "unready"
        : Notification.permission === "denied" ? "blocked"
        // On only when both halves agree. A browser that was reset keeps its
        // permission and loses its subscription, and would otherwise say on
        // while hearing nothing.
        : sub && body.subscribed ? "on" : "off",
      );
    } catch {
      // Leave it as it was. The next opening asks again.
    }
  }, []);

  useEffect(() => {
    // Sets state only once the request resolves, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const save = useCallback(async (next: Prefs) => {
    setPrefs(next);
    setError(null);
    const res = await fetch("/api/push", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(next) }).catch(() => null);
    if (!res?.ok) {
      await load();
      setError("That didn’t save. Try again.");
    }
  }, [load]);

  const send = useCallback(async (endpoint: string) => {
    const res = await fetch("/api/push/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint }) }).catch(() => null);
    if (res?.ok) return true;
    setError((await res?.json().catch(() => null))?.error ?? "The test didn’t go out. Try again.");
    if (res?.status === 410 || res?.status === 404) setState("off");
    return false;
  }, []);

  /** Runs one press at a time, and leaves whatever it had to say. */
  const run = useCallback(async (what: () => Promise<void>, sorry: string) => {
    setBusy(true);
    setNote(null);
    setError(null);
    try {
      await what();
    } catch {
      setError(sorry);
    } finally {
      setBusy(false);
    }
  }, []);

  const turnOn = () => run(async () => {
    if (!publicKey) return setError("Pylon can’t send alerts yet. Try again in a minute.");
    // First, and before anything is waited for: an iPhone only asks while it
    // can still tell that a finger did it.
    const permission = await Notification.requestPermission();
    if (permission === "denied") return setState("blocked");
    if (permission !== "granted") return;

    await navigator.serviceWorker.register("/sw.js");
    const registration = await navigator.serviceWorker.ready;
    let sub = await registration.pushManager.getSubscription();
    const key = keyBytes(publicKey);
    // One made against another key can never be sent to, and has to go first.
    const made = sub?.options.applicationServerKey;
    if (sub && made && new Uint8Array(made).join() !== key.join()) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await registration.pushManager.subscribe({
      // Required, and honoured: every message this app sends shows something.
      userVisibleOnly: true,
      applicationServerKey: key as BufferSource,
    });

    const res = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sub) });
    if (!res.ok) return setError("Your phone said yes, but Pylon couldn’t save it. Try again.");
    setState("on");
    // On with nothing chosen is a switch that does nothing.
    if (!Object.values(prefs).some(Boolean)) await save(all(true));
    if (await send(sub.endpoint)) setNote("Alerts are on. A test is on its way to this phone.");
  }, "This phone wouldn’t sign up for alerts. Close Pylon, open it again and retry.");

  const turnOff = () => run(async () => {
    const sub = await current();
    if (sub) {
      await fetch(`/api/push?endpoint=${encodeURIComponent(sub.endpoint)}`, { method: "DELETE" });
      await sub.unsubscribe();
    }
    setState("off");
    setNote("Alerts are off on this phone.");
  }, "That didn’t work. Try again.");

  const test = () => run(async () => {
    const sub = await current();
    if (!sub) return setState("off");
    if (await send(sub.endpoint)) setNote("Sent. It should be here in a few seconds.");
  }, "The test didn’t go out. Try again.");

  return { state, prefs, busy, note, error, turnOn, turnOff, test, pick: (k: Kind, on: boolean) => save({ ...prefs, [k]: on }) };
}
