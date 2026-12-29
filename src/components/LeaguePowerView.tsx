"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { Home, PowerRow } from "@/lib/home-types";
import { RECORD_WEIGHT } from "@/lib/power";
import { useLogos } from "@/lib/use-logos";
import { useRefreshable } from "@/lib/use-refresh";
import { Message, Ring, Screen, THEM, YOU, ordinal, personOf } from "./ui";

/** How many weeks of the climb are drawn. */
const WEEKS = 10;

/**
 * League → Power: every team by power score, with the line each has taken to
 * get there. Tap a team to light its line and see what its rating is made of.
 */
export default function LeaguePowerView() {
  const logos = useLogos();
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/home", { cache: "no-store" });
      if (res.status === 401) return setError("Sign in to see your league.");
      if (!res.ok) throw new Error(String(res.status));
      setHome(await res.json());
      setError(null);
    } catch {
      setError("Could not read the league. Pull down to try again.");
    }
  }, []);
  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!home) return error ? <Message>{error}</Message> : <Message busy />;
  if (!home.played || !home.power.length) return <Message>Power rankings start once a week has been settled.</Message>;

  const teams = home.power;
  const n = teams.length;
  const sel = teams.find((t) => t.id === picked) ?? teams.find((t) => t.mine) ?? teams[0];
  // The last point is where they stand now, so a line always meets its row.
  const weeks = (teams[0].trend ?? []).slice(-WEEKS).map((t) => t.week);
  const ranks = (t: PowerRow) => [...(t.trend ?? []).slice(-WEEKS, -1).map((x) => x.rank), t.rank];
  const x = (i: number) => 4 + (i * 86) / Math.max(1, weeks.length - 1);
  const y = (r: number) => ((r - 0.5) * 100) / n;
  const colour = (t: PowerRow) => (t.mine ? "#ff8a3d" : t.id === sel.id ? THEM : "#3e7483");
  const lines = [...teams].sort((a, b) => Number(a.id === sel.id) - Number(b.id === sel.id) || Number(a.mine) - Number(b.mine));

  const games = sel.wins + sel.losses + sel.ties || 1;
  const record = ((sel.wins + sel.ties / 2) / games) * RECORD_WEIGHT * 100;
  const who = sel.mine ? "You" : personOf(sel);
  const mv = sel.movement ?? 0;

  return (
    <Screen least={600} label="Power rankings">
      <div className="py-head">
        <h1>Power rankings</h1>
        <span>{weeks.length ? `After Week ${weeks[weeks.length - 1]}` : ""}</span>
      </div>
      <div aria-hidden style={{ flex: "none", position: "relative", height: 18, marginTop: 4, fontSize: 12, lineHeight: "18px", color: "var(--text-faint)" }}>
        {weeks.map((w, i) => ((weeks.length - 1 - i) % 3 === 0 ? <span key={w} style={{ position: "absolute", left: x(i) - 14, width: 28, textAlign: "center" }}>{w}</span> : null))}
        <span style={{ position: "absolute", right: 0 }}>Rating</span>
      </div>
      <div style={{ position: "relative", flex: 1, minHeight: n * 38, display: "grid", gridTemplateRows: `repeat(${n}, minmax(0, 1fr))` }}>
        <svg aria-hidden viewBox="0 0 96 100" preserveAspectRatio="none" fill="none" style={{ position: "absolute", left: 0, top: 0, width: 96, height: "100%", overflow: "visible", pointerEvents: "none" }}>
          {weeks.map((w, i) => (
            <path key={w} d={`M${x(i)} 1V99`} stroke="#174955" vectorEffect="non-scaling-stroke" />
          ))}
          {weeks.length > 1
            ? lines.map((t) => {
                const r = ranks(t);
                const d = r.slice(1).reduce((s, v, i) => {
                  const m = (x(i) + x(i + 1)) / 2;
                  return `${s}C${m} ${y(r[i])} ${m} ${y(v)} ${x(i + 1)} ${y(v)}`;
                }, `M${x(0)} ${y(r[0])}`);
                const on = t.id === sel.id;
                return <path key={t.id} d={d} stroke={colour(t)} strokeWidth={on ? 3.5 : t.mine ? 2.2 : 1.6} strokeLinecap="round" vectorEffect="non-scaling-stroke" style={on ? { filter: `drop-shadow(0 0 4px ${colour(t)})` } : undefined} />;
              })
            : null}
        </svg>
        {teams.map((t) => {
          const on = t.id === sel.id;
          const m = t.movement ?? 0;
          return (
            <button
              key={t.id}
              type="button"
              className="py-bare"
              aria-pressed={on}
              onClick={() => setPicked(t.id)}
              style={{ marginLeft: 88, marginRight: -8, padding: "0 8px 0 4px", minWidth: 0, display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap", borderRadius: "24px 4px 4px 24px", background: on ? `linear-gradient(90deg, ${t.mine ? "rgba(255,138,61,.34), rgba(255,138,61,.06)" : "rgba(143,208,255,.3), rgba(143,208,255,.05)"})` : undefined }}
            >
              <Ring franchise={t.franchise} logo={logos[t.id] ?? logos[t.slot] ?? null} size={36} you={t.mine} lit={on} />
              <span style={{ flex: "none", width: 20, textAlign: "center", fontSize: 21, fontWeight: 300, fontStretch: "70%" }}>{t.rank}</span>
              <span className="py-cut" style={{ flex: 1, lineHeight: "17px" }}>
                <b style={{ fontSize: 15, fontWeight: 600, color: t.mine ? YOU : "#fff" }}>{personOf(t)}</b>{" "}
                {m ? <span style={{ fontSize: 13, fontWeight: 600, color: m > 0 ? THEM : "var(--text-dim)" }}>{m > 0 ? "▲" : "▼"}{Math.abs(m)}</span> : null}
                <br />
                <span style={{ fontSize: 12, fontStretch: "72%", color: "var(--text-dim)" }}>{t.franchise}</span>
              </span>
              <span style={{ fontSize: 17, fontWeight: 600, fontStretch: "88%", color: t.mine ? YOU : "#fff" }}>{t.rating.toFixed(1)}</span>
            </button>
          );
        })}
      </div>
      <section aria-live="polite" style={{ flex: "none", marginTop: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", whiteSpace: "nowrap" }}>
          <h2 className="py-key" style={{ fontSize: 18, lineHeight: "24px" }}>
            {who} {mv ? `moved ${mv > 0 ? "up" : "down"} ${Math.abs(mv)} to ${ordinal(sel.rank)}` : `held ${ordinal(sel.rank)}`}
          </h2>
          <Link className="py-link" href={sel.mine ? "/my-team" : `/team/${sel.id}`} style={{ margin: "-10px -8px", padding: "12px 8px" }}>
            {sel.mine ? "Your team ›" : "See team ›"}
          </Link>
        </div>
        <div aria-hidden style={{ marginTop: 6, height: 8, display: "flex", gap: 2, background: "#174651" }}>
          <span style={{ width: `${record}%`, background: sel.mine ? "#ff8a3d" : THEM, boxShadow: `0 0 10px ${sel.mine ? "#ff8a3d" : THEM}` }} />
          <span style={{ width: `${Math.max(0, sel.rating - record)}%`, background: sel.mine ? "#ff8a3d" : THEM, opacity: 0.55 }} />
        </div>
        <div style={{ marginTop: 4, display: "flex", justifyContent: "space-between", gap: 8, whiteSpace: "nowrap", fontSize: 13, lineHeight: "17px", fontStretch: "84%", color: "var(--text-3)" }}>
          <span>{sel.wins}–{sel.losses}{sel.ties ? `–${sel.ties}` : ""} record: {record.toFixed(1)}</span>
          <span>{Math.round(sel.pointsFor).toLocaleString("en-US")} points: {(sel.rating - record).toFixed(1)}</span>
          {sel.avgAge != null ? <span>Average age {sel.avgAge.toFixed(1)}</span> : null}
        </div>
      </section>
    </Screen>
  );
}
