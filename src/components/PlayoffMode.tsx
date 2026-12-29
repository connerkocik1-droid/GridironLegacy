"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useMe } from "@/lib/use-me";

const First = createContext(false);

/**
 * Whether the league is in playoff mode, to every screen that changes with it.
 *
 * The layout answers first, from the server, so the tabs are right on the
 * first frame; the session store answers after that, so a phone left open when
 * the bracket is drawn changes over by itself. See playoff-mode.ts.
 */
export function PlayoffMode({ on, children }: { on: boolean; children: ReactNode }) {
  return <First.Provider value={on}>{children}</First.Provider>;
}

export function usePlayoffMode(): boolean {
  const first = useContext(First);
  return useMe().playoffs ?? first;
}
