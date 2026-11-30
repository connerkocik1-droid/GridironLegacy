"use client";

import { useSyncExternalStore } from "react";

/**
 * Vice City Fantasy: a limited-time skin for the whole league.
 *
 * Built the way sixteen-bit mode is — one attribute on the root element,
 * data-vice="1", which theme.css and globals.css hang every change off — so no
 * component forks into a Vice version of itself. Unlike sixteen-bit it is not
 * a choice: it is on for everybody inside the window and off for everybody
 * outside it, and there is no switch.
 *
 * The window (vice-window.ts) is two fixed instants rather than two local
 * dates, so the whole league goes back to the standard look at the same
 * moment: 10:00 a.m. Central on Tuesday December 15. After that the attribute
 * is never set again, and every rule keyed on it is inert. A screen left open
 * across that moment is switched back by a timer rather than at the next
 * launch.
 *
 * Sixteen-bit wins: somebody who has switched that on gets that, and Vice
 * comes back when they switch it off.
 *
 * The pre-paint script in layout.tsx makes the same decision before the first
 * frame, so a launch inside the window never flashes the standard look first.
 */

import { VICE_END, viceWindow } from "./vice-window";

export { VICE_END, VICE_START, viceDaysLeft, viceWindow } from "./vice-window";

const listeners = new Set<() => void>();
let on = false;
let started = false;
let endTimer: ReturnType<typeof setTimeout> | undefined;

function emit() {
  for (const listener of listeners) listener();
}

/**
 * Puts the attribute where the window and sixteen-bit say it should be. Called
 * on first use, when sixteen-bit is switched, and when the window closes on a
 * screen that has been left open across it.
 */
export function syncVice() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const next = viceWindow(Date.now()) && root.dataset.retro !== "1";
  if (next) root.dataset.vice = "1";
  else delete root.dataset.vice;
  if (next !== on) {
    on = next;
    emit();
  }
}

function armEnd() {
  if (endTimer) clearTimeout(endTimer);
  const left = VICE_END - Date.now();
  // setTimeout cannot hold more than about 24.8 days; the window is shorter.
  if (left > 0 && left < 2 ** 31 - 1) endTimer = setTimeout(syncVice, left + 50);
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (!started) {
    started = true;
    on = document.documentElement.dataset.vice === "1";
    syncVice();
    armEnd();
  }
  return () => {
    listeners.delete(onChange);
  };
}

/** Whether the Vice skin is on. Off on the server; the pre-paint script decides first. */
export function useVice(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => on,
    () => false,
  );
}

function isOn(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.vice === "1";
}

/* ------------------------------------------------------------- the cues ---
   What the skin draws over the app rather than into it: the VHS tear on a tab
   change, and the two banners. Anything can fire one; ViceLayer draws it.
   Each is a no-op while the skin is off, so callers do not need to ask. */

export type ViceCue =
  | { kind: "tear"; at: number }
  | { kind: "td" | "big"; at: number; text: string };

const cueListeners = new Set<(cue: ViceCue) => void>();

export function onViceCue(listener: (cue: ViceCue) => void): () => void {
  cueListeners.add(listener);
  return () => {
    cueListeners.delete(listener);
  };
}

/** The 0.5s tracking tear, on a bottom-tab change. */
export function viceTear() {
  if (!isOn()) return;
  const cue: ViceCue = { kind: "tear", at: Date.now() };
  for (const listener of cueListeners) listener(cue);
}

/** TOUCHDOWN, or a Big Play, for one of the reader's own players. */
export function viceBanner(kind: "td" | "big", text: string) {
  if (!isOn()) return;
  const cue: ViceCue = { kind, at: Date.now(), text };
  for (const listener of cueListeners) listener(cue);
}
