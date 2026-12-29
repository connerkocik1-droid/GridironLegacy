"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { seasonPlayers } from "@/lib/league-story";
import { useMe } from "@/lib/use-me";
import { useRefreshable } from "@/lib/use-refresh";
import { openPlayer } from "@/lib/player-sheet";
import { Face, Message, Pager, Screen, Tabs, YOU } from "./ui";

const POSITIONS = ["All", "QB", "RB", "WR", "TE", "K", "D/ST"] as const;
type Pos = (typeof POSITIONS)[number];
const SIZE = 10;
/** Per game needs a few games behind it, or one good afternoon leads the league. */
const LEAST_GAMES = 6;

/**
 * League → Players: everybody the league has scored, by season total or per
 * game, ten to a page. The bar under a row is his share of the leader.
 */
export default function PlayersView() {
  const me = useMe();
  const [pos, setPos] = useState<Pos>("All");
  const [per, setPer] = useState(false);
  const [page, setPage] = useState(0);
  const [find, setFind] = useState<string | null>(null);
  const [ranks, setRanks] = useState<{ points: Record<string, { total: number; games: number }>; rostered: Record<string, string> } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/rankings", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      setRanks({ points: body.points ?? {}, rostered: body.rostered ?? {} });
      setError(null);
    } catch {
      setError("Could not read the season's scoring. Pull down to try again.");
    }
  }, []);
  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const players = useMemo(() => (ranks ? seasonPlayers(ranks.points, ranks.rostered).filter((p) => p.pos) : []), [ranks]);
  const mine = me.manager?.franchise ?? null;
  const rate = (p: { points: number; games: number }) => (p.games ? p.points / p.games : 0);
  const value = per ? rate : (p: { points: number }) => p.points;

  const list = useMemo(() => {
    const word = find?.trim().toLowerCase();
    const v = per ? rate : (p: { points: number }) => p.points;
    return players
      .filter((p) => (word ? p.name.toLowerCase().includes(word) : (pos === "All" || p.pos === pos) && p.points > 0 && (!per || p.games >= LEAST_GAMES)))
      .sort((a, b) => v(b) - v(a));
  }, [players, pos, per, find]);

  if (!ranks) return error ? <Message>{error}</Message> : <Message busy />;
  const top = list[0] ? Math.max(0.1, value(list[0])) : 1;
  const shown = list.slice(page * SIZE, page * SIZE + SIZE);
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(0);
  };

  return (
    <Screen least={600} label="Player rankings">
      <div className="py-head" style={{ alignItems: "center", minHeight: 40, gap: 4 }}>
        {find == null ? (
          <h1>Player rankings</h1>
        ) : (
          <input
            autoFocus
            aria-label="Search players"
            placeholder="Search players"
            value={find}
            onChange={(e) => change(setFind)(e.target.value)}
            style={{ flex: 1, minWidth: 0, height: 38, boxSizing: "border-box", border: 0, borderBottom: "2px solid var(--ap-accent)", background: "transparent", color: "var(--text)", font: "inherit", fontSize: 16, outlineOffset: 2 }}
          />
        )}
        <button type="button" className="py-bare" aria-label={find == null ? "Search players" : "Close search"} onClick={() => change(setFind)(find == null ? "" : null)} style={{ width: 40, height: 40, marginRight: "auto", display: "grid", placeItems: "center", color: "var(--accent-link)" }}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
            <path d={find == null ? "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20" : "M6 6l12 12M18 6L6 18"} />
          </svg>
        </button>
        {[false, true].map((k) => (
          <button key={String(k)} type="button" className="py-bare" aria-pressed={per === k} onClick={() => change(setPer)(k)} style={{ minHeight: 40, padding: "0 7px", fontWeight: 600, fontStretch: "86%", color: per === k ? YOU : "var(--text-dim)" }}>
            {k ? "Per game" : "Total"}
          </button>
        ))}
      </div>
      <Tabs label="Position" options={POSITIONS.map((p) => [p, p] as const)} value={pos} onChange={change(setPos)} />
      <div style={{ flex: 1, minHeight: SIZE * 40, marginTop: 4, display: "grid", gridTemplateRows: `repeat(${SIZE}, minmax(0, 1fr))` }}>
        {shown.map((p, i) => {
          const you = mine != null && p.franchise === mine;
          const ink = you ? YOU : "#fff";
          return (
            <button key={p.name} type="button" className="py-bare" onClick={() => openPlayer(p.name)} aria-label={`Card for ${p.name}`} style={{ position: "relative", width: "100%", minWidth: 0, display: "flex", alignItems: "center", gap: 9, whiteSpace: "nowrap" }}>
              <span style={{ flex: "none", width: 30, textAlign: "center", fontSize: 21, fontWeight: 300, fontStretch: "66%", color: "var(--text-3)" }}>{page * SIZE + i + 1}</span>
              <Face name={p.name} size={34} />
              <span className="py-cut" style={{ flex: 1, lineHeight: "18px" }}>
                <span style={{ fontSize: 15, fontWeight: 500, fontStretch: "84%", color: ink }}>{p.name.replace(/ D\/ST$/, "")}</span> <span style={{ fontSize: 13, fontStretch: "80%", color: "var(--text-dim)" }}>{p.pos}</span>
                <br />
                <span style={{ fontSize: 13, fontStretch: "80%", color: you ? YOU : p.franchise ? "var(--text-dim)" : "var(--accent-link)" }}>{[p.team, you ? "yours" : (p.franchise ?? "free agent")].filter(Boolean).join(", ")}</span>
              </span>
              <span style={{ textAlign: "right", lineHeight: "18px" }}>
                <b style={{ fontSize: 16, fontWeight: 600, fontStretch: "88%", color: ink }}>{value(p).toFixed(1)}</b>
                <br />
                <span style={{ fontSize: 13, fontStretch: "84%", color: "var(--text-dim)" }}>{per ? `${p.points.toFixed(1)} total` : `${rate(p).toFixed(1)} a game`}</span>
              </span>
              <span aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 1, background: "#1d4c58" }} />
              <span aria-hidden style={{ position: "absolute", left: 0, bottom: 0, height: 2, width: `${Math.max(0, (100 * value(p)) / top)}%`, background: you ? "#ff8a3d" : "#5fa9d6", boxShadow: `0 0 8px ${you ? "#ff8a3d" : "#5fa9d6"}` }} />
            </button>
          );
        })}
      </div>
      <Pager page={page} size={SIZE} total={list.length} onPage={setPage} />
    </Screen>
  );
}
