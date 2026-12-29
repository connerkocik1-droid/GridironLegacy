"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { records, type RecordGame, type Records } from "@/lib/records";
import { useLogos } from "@/lib/use-logos";
import { useRefreshable } from "@/lib/use-refresh";
import { usePlayoffMode } from "./PlayoffMode";
import PlayoffsPanel, { type Playoffs } from "./PlayoffsPanel";
import TeamCrest from "./TeamCrest";
import { AppView } from "./RowList";
import { Message, Ring, Screen, Tabs, YOU } from "./ui";

interface Franchise {
  id: string;
  slot: string;
  name: string;
  franchise: string;
  division: string | null;
  claimed: boolean;
  pointsFor: number;
  record: { wins: number; losses: number; ties: number } | null;
}

interface League {
  meId: string;
  franchises: Franchise[];
}

const pct = (r: Franchise["record"]) => {
  if (!r) return 0;
  const g = r.wins + r.losses + r.ties;
  return g ? (r.wins + r.ties / 2) / g : 0;
};

type View = "standings" | "records" | "playoffs";

/**
 * Home → Standings: both divisions on one screen, record first and points
 * scored to break a tie. The marks beside a team are its season, week by
 * week: up is a win, down is a loss. Then the season's records and, until the
 * bracket is drawn, who would be in the playoffs if it ended today.
 */
export default function StandingsView() {
  const logos = useLogos();
  const playoffMode = usePlayoffMode();
  const [league, setLeague] = useState<League | null>(null);
  const [playoffs, setPlayoffs] = useState<Playoffs | null>(null);
  const [games, setGames] = useState<RecordGame[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("standings");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (new URLSearchParams(window.location.search).get("view") === "playoffs") setView("playoffs");
  }, []);

  const load = useCallback(async () => {
    const [lg, po, sc] = await Promise.all([
      fetch("/api/league", { cache: "no-store" }).then((r) => (r.ok ? r.json() : r.status === 401 ? "signin" : null)).catch(() => null),
      fetch("/api/playoffs", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/schedule", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (lg === "signin") return setError("Sign in to see the standings.");
    if (!lg) return setError("Could not read the league. Pull down to try again.");
    setLeague(lg as League);
    setPlayoffs(po as Playoffs | null);
    setGames((sc as { games?: RecordGame[] } | null)?.games ?? []);
    setError(null);
  }, []);

  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  const divisions = useMemo(() => {
    const groups = new Map<string, Franchise[]>();
    for (const f of league?.franchises ?? []) {
      const key = f.division ?? "League";
      groups.set(key, [...(groups.get(key) ?? []), f]);
    }
    for (const list of groups.values()) list.sort((a, b) => pct(b.record) - pct(a.record) || b.pointsFor - a.pointsFor);
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [league]);

  const season: Records = useMemo(() => records(games), [games]);

  if (!league) return error ? <Message>{error}</Message> : <Message busy />;

  // The regular season only: the playoffs do not count toward the table.
  const played = new Map<string, ("W" | "L" | "T")[]>();
  for (const g of [...games].sort((a, b) => a.week - b.week)) {
    if (!g.final || (g as RecordGame & { playoff?: boolean }).playoff || g.home.points == null || g.away.points == null) continue;
    const by = g.home.points - g.away.points;
    for (const [id, m] of [[g.home.id, by], [g.away.id, -by]] as const) played.set(id, [...(played.get(id) ?? []), m > 0 ? "W" : m < 0 ? "L" : "T"]);
  }
  const weeks = Math.max(0, ...[...played.values()].map((x) => x.length));
  const picture = !playoffMode && !!(playoffs?.seeded || playoffs?.picture);
  const shown = view === "playoffs" && !picture ? "standings" : view;
  const tabs = (
    <Tabs
      label="Standings or records"
      options={[["standings", "Standings"], ["records", "Season records"], ...(picture ? [["playoffs", "Playoff picture"] as const] : [])] as readonly (readonly [View, string])[]}
      value={shown}
      onChange={setView}
    />
  );

  if (shown === "playoffs") {
    return (
      <AppView>
        {tabs}
        <div style={{ height: 10 }} />
        <PlayoffsPanel playoffs={playoffs!} crest={(id, franchise) => <TeamCrest franchise={franchise} logo={logos[id] ?? null} size={26} shape="box" />} />
      </AppView>
    );
  }

  const count = league.franchises.length;
  const rows = count + divisions.length;
  return (
    <Screen least={shown === "standings" ? rows * 38 + 100 : 560} label={shown === "standings" ? "Standings" : "Season records"}>
      {playoffMode ? (
        <div className="py-head">
          <h1>{shown === "standings" ? `After Week ${weeks}` : "Season records"}</h1>
          <Link href="/playoffs" className="py-link" style={{ margin: "-12px -6px", padding: "12px 6px" }}>Back to the bracket ›</Link>
        </div>
      ) : null}
      {tabs}
      {shown === "standings" ? (
        <div style={{ flex: 1, minHeight: 0, marginTop: 6, display: "flex", flexDirection: "column", gap: 8 }}>
          {divisions.map(([division, teams]) => {
            const lead = teams[0]?.record;
            return (
              <section key={division} style={{ flex: teams.length + 0.6, minHeight: 0, display: "flex", flexDirection: "column" }}>
                <div style={{ flex: "none", height: 28, display: "grid", gridTemplateColumns: "minmax(0,1fr) 52px 34px 72px", alignItems: "center", fontSize: 13, color: "var(--text-dim)", borderBottom: "2px solid #3e7483", textAlign: "right" }}>
                  <h2 style={{ textAlign: "left", fontSize: 15, fontWeight: 700, color: "#fff" }}>{division}</h2>
                  <span>W–L</span>
                  <span>GB</span>
                  <span>Points</span>
                </div>
                <ol className="py-list" style={{ gridTemplateRows: `repeat(${teams.length}, minmax(0, 1fr))` }}>
                  {teams.map((t) => {
                    const r = t.record;
                    const gb = lead && r ? (lead.wins - r.wins + (r.losses - lead.losses)) / 2 : 0;
                    const mine = t.id === league.meId;
                    const line = played.get(t.id) ?? [];
                    return (
                      <li key={t.id} style={{ minHeight: 0 }}>
                        <Link href={mine ? "/my-team" : `/team/${t.id}`} style={{ height: "100%", margin: "0 -6px", padding: "0 6px", display: "grid", gridTemplateColumns: "42px minmax(0,1fr) 52px 34px 72px", alignItems: "center", color: "#fff", textAlign: "right", borderBottom: "1px solid #1f4e59", background: mine ? "linear-gradient(90deg, rgba(255,138,61,.28), rgba(255,138,61,.05))" : undefined }}>
                          <Ring franchise={t.franchise} logo={logos[t.id] ?? logos[t.slot] ?? null} size={32} you={mine} />
                          <span style={{ minWidth: 0, textAlign: "left" }}>
                            <span className="py-cut" style={{ display: "block", fontWeight: 500, fontStretch: "82%", lineHeight: "18px", color: mine ? YOU : undefined }}>{t.franchise}</span>
                            {line.length ? (
                              <svg width={line.length * 9} height="12" viewBox={`0 0 ${line.length * 9} 12`} role="img" aria-label={`Week by week: ${line.join("")}`} style={{ display: "block", marginTop: 2 }}>
                                {line.map((x, i) => <rect key={i} x={i * 9 + 1} y={x === "W" ? 0 : x === "L" ? 6 : 5} width="4" height={x === "T" ? 2 : 6} fill={x === "W" ? (mine ? "#ff9a52" : "#8fd0ff") : "#4a7884"} />)}
                              </svg>
                            ) : null}
                          </span>
                          <span>{r ? `${r.wins}–${r.losses}${r.ties ? `–${r.ties}` : ""}` : "0–0"}</span>
                          <span>{gb ? (gb % 1 ? gb.toFixed(1) : gb) : "–"}</span>
                          <span style={{ fontStretch: "88%" }}>{t.pointsFor.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })}
        </div>
      ) : (
        <SeasonRecords season={season} past={(playoffs?.champions ?? []).filter((c) => c.season !== playoffs?.season)} />
      )}
    </Screen>
  );
}

function SeasonRecords({ season, past }: { season: Records; past: { season: number; franchise: string }[] }) {
  if (!season.played) return <p style={{ margin: "auto", color: "var(--text-3)" }}>Records start once a week has been settled.</p>;
  const { highest, biggest, closest, unluckiest, streak } = season;
  const rows: [string, string, string][] = [];
  if (highest) rows.push(["Highest score", highest.points.toFixed(1), `${highest.franchise}, Week ${highest.week}`]);
  if (biggest) rows.push(["Biggest win", `+${biggest.margin.toFixed(1)}`, `${biggest.winner} over ${biggest.loser}, Week ${biggest.week}`]);
  if (closest) rows.push(["Closest game", `+${closest.margin.toFixed(1)}`, `${closest.winner} over ${closest.loser}, Week ${closest.week}`]);
  if (unluckiest) rows.push(["Most points in a loss", unluckiest.points.toFixed(1), `${unluckiest.franchise}, Week ${unluckiest.week}`]);
  if (streak) rows.push([streak.run > 0 ? "Longest run going" : "Longest slump going", `${Math.abs(streak.run)}`, `${streak.franchise}, ${streak.run > 0 ? "won" : "lost"} ${Math.abs(streak.run)} straight`]);
  for (const c of past.slice(0, 3)) rows.push([`${c.season} champion`, "", c.franchise]);
  return (
    <ul className="py-list" style={{ marginTop: 6, maxHeight: rows.length * 86 }}>
      {rows.map(([label, value, who]) => (
        <li key={label} style={{ minWidth: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, borderBottom: "1px solid #1f4e59" }}>
          <span style={{ minWidth: 0, lineHeight: "20px" }}>
            <b style={{ fontSize: 16, fontWeight: 600 }}>{label}</b>
            <span className="py-cut" style={{ display: "block", color: "var(--text-3)", fontStretch: "80%" }}>{who}</span>
          </span>
          <span style={{ fontSize: 34, fontWeight: 300, fontStretch: "76%" }}>{value}</span>
        </li>
      ))}
    </ul>
  );
}
