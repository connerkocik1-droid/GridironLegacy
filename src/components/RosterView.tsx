"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRefreshable } from "@/lib/use-refresh";
import { player, proj, type LeagueShape } from "@/lib/roster";
import { scoringOf } from "@/lib/scoring-format";
import { shortLine } from "@/lib/short-line";
import { optimalLineup } from "@/lib/start-rate";
import { openPlayer } from "@/lib/player-sheet";
import { gameFor, shortStatus, useNflGames } from "@/lib/use-nfl-games";
import { useHealthReport, healthOf } from "@/lib/use-player-health";
import DuesNotice from "./DuesNotice";
import { Face, Message, Screen, YOU, lastName } from "./ui";

interface Feed {
  me?: { franchise: string };
  settings: LeagueShape | null;
  mine?: boolean;
  roster: string[];
  injuredReserve: string[];
  started: boolean;
  scores: Record<string, { points: number; statLine: string }>;
  irReturns?: string[];
  irLimit?: number;
  rosterCount?: number;
  rosterLimit?: number;
}

const SLOT_ORDER = ["QB", "RB", "WR", "TE", "FLEX", "K", "DST", "D/ST"];
const POLL_MS = 60_000;

/**
 * Home → Roster: everybody you hold, side by side — the lineup best ball is
 * counting, and the bench, whose best scores are first because they are next
 * in. Injured reserve sits under both. Tapping a man opens his card, which is
 * where trading, dropping and moving him to the reserve live.
 *
 * Given a `manager` it is somebody else's team, which anybody in the league may
 * look at: his card then offers a trade and nothing else.
 */
export default function RosterView({ manager }: { manager?: string } = {}) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { games } = useNflGames();
  const report = useHealthReport();

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/lineup${manager ? `?manager=${encodeURIComponent(manager)}` : ""}`, { cache: "no-store" });
      if (res.status === 401) return setError("Sign in to see this roster.");
      if (res.status === 404) return setError("There’s no such team in this league.");
      if (!res.ok) throw new Error(String(res.status));
      setFeed(await res.json());
      setError(null);
    } catch {
      setError("Could not load this roster. Pull down to try again.");
    }
  }, [manager]);
  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void load();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  // Live points once anybody has scored; his projection before that.
  const live = Boolean(feed?.started) && (feed?.roster ?? []).some((n) => feed?.scores?.[n] != null);
  const out = useCallback((name: string) => ["out", "ir", "suspended"].includes(String(healthOf(report, name)?.status ?? "")), [report]);
  const values = useMemo(() => {
    const v = new Map<string, number>();
    for (const n of feed?.roster ?? []) v.set(n, live ? (feed?.scores?.[n]?.points ?? 0) : out(n) ? 0 : proj(n, scoringOf(feed?.settings)));
    return v;
  }, [feed, live, out]);
  const slots = useMemo(() => (feed ? optimalLineup(feed.roster, feed.settings, values) : new Map<string, string>()), [feed, values]);

  if (!feed) return error ? <Message>{error}</Message> : <Message busy />;
  if (!feed.roster.length && !feed.injuredReserve.length) return <Message>Nobody here until the draft runs. Every team starts empty.</Message>;

  const starters = feed.roster
    .filter((n) => slots.has(n))
    .sort((a, b) => {
      const [sa, sb] = [slots.get(a) ?? "", slots.get(b) ?? ""];
      return SLOT_ORDER.indexOf(sa.replace(/\d+$/, "")) - SLOT_ORDER.indexOf(sb.replace(/\d+$/, "")) || sa.localeCompare(sb);
    });
  // Still to play, then what they have, then nobody who can help.
  const hope = (n: string) => {
    const g = gameFor(games, player(n)?.t);
    return !g ? -3 : out(n) ? -2 : live && !feed.scores?.[n] && g.state === "pre" ? 999 : (values.get(n) ?? 0);
  };
  const bench = feed.roster.filter((n) => !slots.has(n)).sort((a, b) => hope(b) - hope(a));
  const rows = Math.max(starters.length, bench.length, 1);
  const irLimit = Number(feed.irLimit ?? feed.settings?.ir ?? 0);
  const returns = feed.irReturns ?? [];
  const over = feed.rosterCount != null && feed.rosterLimit != null && feed.rosterCount > feed.rosterLimit;
  const total = starters.reduce((s, n) => s + (values.get(n) ?? 0), 0);

  const cell = (name: string, slot: string | null, reserve = false) => {
    const p = player(name);
    const g = gameFor(games, p?.t);
    const scored = feed.scores?.[name];
    const sits = reserve || out(name);
    const playing = g?.state === "in";
    const doubt = healthOf(report, name)?.status === "questionable";
    const home = !!g?.home && g.home.abbrev === p?.t;
    const opp = g ? `${home ? "v" : "@"} ${(home ? g.away : g.home)?.abbrev ?? ""}` : "";
    const when = () => {
      const d = new Date(g!.date);
      return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).replace(/ [AP]M/, "");
    };
    const game = !g ? "No game this week" : playing ? `${opp} ${shortStatus(g.statusDetail)}` : g.state === "post" ? `${opp} F` : `${opp} ${when()}`;
    const waiting = !scored && g?.state === "pre";
    const show = !g ? "Bye" : reserve ? "IR" : out(name) ? "Out" : scored ? scored.points.toFixed(1) : waiting ? proj(name, scoringOf(feed.settings)).toFixed(1) : "–";
    const tag = !g || sits;
    const line = sits ? "Proj 0.0" : scored ? shortLine(scored.statLine, p?.p ?? "") : waiting ? "projected" : "";
    return (
      <button key={name} type="button" className="py-bare" onClick={() => openPlayer(name)} aria-label={`${name}, ${slot ?? (reserve ? "injured reserve" : "bench")}, ${show}`} style={{ minWidth: 0, width: "100%", padding: "0 6px", display: "flex", alignItems: "center", gap: 7, whiteSpace: "nowrap" }}>
        <Face name={name} size={30} />
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 4, lineHeight: "18px", fontWeight: 500, color: slot ? "#fff" : "var(--text-3)" }}>
            <span style={{ display: "flex", alignItems: "baseline", gap: 4, minWidth: 0 }}>
              <span className="py-cut" style={{ fontStretch: "72%" }}>{lastName(name)}</span>
              <span style={{ fontSize: 12, fontWeight: 400, fontStretch: "75%", color: "var(--text-dim)" }}>{slot && /^FLEX/.test(slot) ? "Flex" : p?.p}{doubt ? <b style={{ color: "#ffe14a" }}> Q</b> : null}</span>
            </span>
            <span style={{ fontStretch: "84%", fontWeight: waiting ? 400 : 600, color: waiting ? "var(--text-dim)" : undefined, ...(tag ? { padding: "0 5px", borderRadius: 3, fontSize: 13, boxShadow: `inset 0 0 0 1px ${!g ? "#ffe14a" : "#a9c6cc"}` } : {}) }}>{show}</span>
          </span>
          <span style={{ display: "flex", justifyContent: "space-between", gap: 4, lineHeight: "15px", fontSize: 12, fontStretch: "64%", color: "var(--text-3)" }}>
            <span style={{ flex: "none", color: playing ? "#ffb46a" : "var(--text-dim)" }}>{playing ? <i aria-hidden className="py-live" /> : null}{game}</span>
            <span className="py-cut">{line}</span>
          </span>
        </span>
      </button>
    );
  };
  const column = (names: string[], slotted: boolean) => (
    <div style={{ minWidth: 0, display: "grid", gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
      {names.map((n) => cell(n, slotted ? (slots.get(n) ?? null) : null))}
    </div>
  );
  const heading = (text: string, right: string, on: boolean) => (
    <h2 style={{ margin: "0 6px", height: 26, boxSizing: "border-box", display: "flex", justifyContent: "space-between", fontSize: 14, lineHeight: "20px", fontWeight: 700, color: on ? YOU : "var(--text-3)", borderBottom: `2px solid ${on ? "#ff8a3d" : "#3e7483"}`, boxShadow: on ? "0 9px 9px -8px rgba(255,138,61,.65)" : undefined }}>
      {text}
      <span style={{ fontWeight: 600, fontStretch: "86%" }}>{right}</span>
    </h2>
  );

  return (
    <Screen least={rows * 38 + 130} label={manager ? "Roster" : "Your roster"}>
      {manager ? null : <DuesNotice />}
      <div className="py-head">
        <h1 className="py-cut">{feed.me?.franchise ?? "Your roster"}</h1>
        {manager && feed.mine === false ? (
          <Link href={`/lineup?home=${encodeURIComponent(manager)}`} className="py-link" style={{ margin: "-12px 0 -12px auto", padding: "12px 0" }}>Matchup ›</Link>
        ) : null}
        <span>
          {feed.rosterCount ?? feed.roster.length} of {feed.rosterLimit ?? feed.roster.length} spots
        </span>
      </div>
      {feed.mine !== false && returns.length ? (
        <p role="status" className="py-key" style={{ marginTop: 6, lineHeight: "19px" }}>
          {returns.map(lastName).join(", ")} {returns.length === 1 ? "is" : "are"} cleared to play and back on your roster.
          {over ? ` You’re at ${feed.rosterCount}, so drop somebody before you add anybody.` : ""}
        </p>
      ) : null}
      {error ? <p role="status" className="py-key" style={{ marginTop: 6 }}>{error}</p> : null}
      <div style={{ flex: "none", margin: "8px -6px 0", display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", columnGap: 8 }}>
        {heading("Starters", `${total.toFixed(1)}${live ? "" : " proj"}`, true)}
        {heading("Bench", String(bench.length), false)}
      </div>
      <div style={{ flex: 1, minHeight: 0, maxHeight: rows * 54, margin: "0 -6px", display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", columnGap: 8 }}>
        {column(starters, true)}
        {column(bench, false)}
      </div>
      {irLimit || feed.injuredReserve.length ? (
        <section aria-label="Injured reserve" style={{ flex: "none", margin: "8px -6px 0", display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gridAutoRows: 46, columnGap: 8, background: "#124550" }}>
          {feed.injuredReserve.map((n) => cell(n, null, true))}
          {Array.from({ length: Math.max(0, irLimit - feed.injuredReserve.length) }, (_, i) => (
            <div key={i} style={{ padding: "0 6px", display: "flex", alignItems: "center", gap: 8, color: "var(--text-dim)" }}>
              <span aria-hidden style={{ width: 30, height: 30, boxSizing: "border-box", borderRadius: "50%", border: "1.5px dashed #5f97a1" }} />
              <span style={{ fontStretch: "85%" }}>Open IR spot</span>
            </div>
          ))}
        </section>
      ) : null}
    </Screen>
  );
}
