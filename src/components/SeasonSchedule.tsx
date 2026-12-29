"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLogos } from "@/lib/use-logos";
import { useRefreshable } from "@/lib/use-refresh";
import { Message, Ring, Screen, YOU, ordinal, personOf } from "./ui";

interface Side {
  id: string;
  name: string;
  franchise: string;
  points: number | null;
}

interface Game {
  week: number;
  final: boolean;
  live: boolean;
  divisional: boolean;
  playoff?: boolean;
  bracket?: string;
  forPlace?: number | null;
  home: Side;
  away: Side;
}

interface Schedule {
  meId: string;
  weeks: number[];
  liveWeek: number | null;
  regularWeeks?: number;
  games: Game[];
}

/** An unclaimed franchise has no person to name. */
const who = (s: Side) => personOf({ ...s, name: s.name === "Open" ? null : s.name });

function what(g: Game): string {
  if (!g.playoff) return g.divisional ? "div" : "";
  if (g.bracket === "toilet") return "toilet";
  if (g.forPlace) return g.forPlace === 1 ? "title" : `for ${ordinal(g.forPlace)}`;
  return g.bracket === "consolation" ? "cons." : "playoff";
}

/**
 * Manager → Schedule: a team's whole season on one screen. A win runs right of
 * the line and a loss left, as far as it was won or lost by. The crests along
 * the top put any other team's season there instead, and a week opens its game.
 */
export default function SeasonSchedule() {
  const logos = useLogos();
  const router = useRouter();
  const [data, setData] = useState<Schedule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [team, setTeam] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/schedule", { cache: "no-store" });
      if (res.status === 401) return setError("Sign in to see your schedule.");
      if (!res.ok) throw new Error(String(res.status));
      setData(await res.json());
      setError(null);
    } catch {
      setError("Could not load the schedule. Pull down to try again.");
    }
  }, []);
  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!data) return error ? <Message>{error}</Message> : <Message busy />;
  if (!data.games.length) return <Message>The schedule shows here once the commissioner makes it.</Message>;

  const teams = new Map<string, Side>();
  for (const g of data.games) for (const s of [g.home, g.away]) if (!teams.has(s.id)) teams.set(s.id, s);
  const list = [...teams.values()].sort((a, b) => Number(b.id === data.meId) - Number(a.id === data.meId) || who(a).localeCompare(who(b)));
  const me = team && teams.has(team) ? team : teams.has(data.meId) ? data.meId : list[0].id;
  const you = me === data.meId;
  const lastWeek = Math.max(...data.games.map((g) => g.week), data.regularWeeks ?? 0);
  const weeks = Array.from({ length: lastWeek }, (_, i) => i + 1);

  // The record is the regular season's, as the standings count it; the run is every game.
  let [w, l, t, run] = [0, 0, 0, 0];
  let best: { by: number; over: string; week: number } | null = null;
  const rows = weeks.map((week) => {
    const g = data.games.find((x) => x.week === week && (x.home.id === me || x.away.id === me));
    if (!g) return { week, g: null };
    const [us, them] = g.home.id === me ? [g.home, g.away] : [g.away, g.home];
    const by = us.points != null && them.points != null ? us.points - them.points : null;
    if (g.final && by != null) {
      if (by > 0) { if (!g.playoff) w++; run = run > 0 ? run + 1 : 1; if (!best || by > best.by) best = { by, over: who(them), week }; }
      else if (by < 0) { if (!g.playoff) l++; run = run < 0 ? run - 1 : -1; }
      else { if (!g.playoff) t++; run = 0; }
    }
    return { week, g, us, them, by };
  });
  const most = Math.max(40, ...rows.map((r) => Math.abs(r.by ?? 0)));
  const name = you ? "You" : who(teams.get(me)!);
  const have = you ? "have" : "has";
  const top = best as { by: number; over: string; week: number } | null;

  return (
    <Screen least={weeks.length * 27 + 170} label="Schedule">
      <div className="py-head">
        <h1>Schedule</h1>
        <span>
          {w}–{l}
          {t ? `–${t}` : ""}
          {data.liveWeek ? `, Week ${data.liveWeek} next` : ""}
        </span>
      </div>
      <div role="group" aria-label="Team" style={{ flex: "none", margin: "2px -4px 0", display: "grid", gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}>
        {list.map((m) => {
          const on = m.id === me;
          return (
            <button key={m.id} type="button" className="py-bare" aria-pressed={on} aria-label={m.id === data.meId ? "You" : m.franchise} onClick={() => setTeam(m.id)} style={{ minWidth: 0, height: 56, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, opacity: on ? 1 : 0.75 }}>
              <Ring franchise={m.franchise} logo={logos[m.id] ?? null} size={list.length > 10 ? 27 : 32} you={on && m.id === data.meId} lit={on} />
              <span className="py-cut" style={{ maxWidth: "100%", fontSize: 12, lineHeight: "14px", fontWeight: 600, fontStretch: "60%", color: on ? "#fff" : "var(--text-dim)" }}>{m.id === data.meId ? "You" : who(m)}</span>
            </button>
          );
        })}
      </div>
      <ol className="py-list" style={{ marginTop: 4, gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
        {rows.map(({ week, g, us, them, by }) => {
          const line = { width: "100%", height: "100%", minHeight: 0, boxSizing: "border-box", borderTop: "1px solid #1d4c58", display: "grid", gridTemplateColumns: "24px 26px minmax(0,1.15fr) minmax(0,1fr) 20px 88px", alignItems: "center", whiteSpace: "nowrap" } as const;
          if (!g || !us || !them) {
            return (
              <li key={week} style={line}>
                <span style={{ fontSize: 15, fontWeight: 300, fontStretch: "72%", color: "var(--text-3)" }}>{week}</span>
                <span />
                <span style={{ color: "var(--text-dim)", fontStretch: "84%" }}>{week > (data.regularWeeks ?? 99) && !data.games.some((x) => x.week === week) ? "Not set yet" : "Bye"}</span>
              </li>
            );
          }
          const win = (by ?? 0) > 0;
          const done = g.final && by != null;
          const colour = win ? (you ? "#ff8a3d" : "#8fd0ff") : "#4f8794";
          const wide = done ? (Math.abs(by) / most) * 48 : 0;
          return (
            <li key={week} style={{ minHeight: 0 }}>
              <button type="button" className="py-bare" onClick={() => router.push(`/lineup?home=${me}&week=${week}`)} aria-label={`Week ${week}, ${done ? `${win ? "beat" : by === 0 ? "tied" : "lost to"} ${them.franchise} ${us.points!.toFixed(1)} to ${them.points!.toFixed(1)}` : `against ${them.franchise}`}`} style={{ ...line, background: week === data.liveWeek ? "rgba(143,208,255,.14)" : undefined }}>
                <span style={{ fontSize: 15, fontWeight: 300, fontStretch: "72%", color: "var(--text-3)" }}>{week}</span>
                <Ring franchise={them.franchise} logo={logos[them.id] ?? null} size={22} />
                <span className="py-cut" style={{ fontWeight: 500, fontStretch: "84%", color: them.id === data.meId ? YOU : undefined }}>
                  {them.id === data.meId ? "You" : who(them)}
                  <span style={{ marginLeft: 5, fontSize: 12, fontWeight: 400, fontStretch: "76%", color: "var(--text-faint)" }}>{what(g)}</span>
                </span>
                <span aria-hidden style={{ position: "relative", height: "100%" }}>
                  <span style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: 1, background: "#4f8794" }} />
                  {wide ? <span style={{ position: "absolute", top: "calc(50% - 4px)", height: 8, left: win ? "50%" : `${50 - wide}%`, width: `${wide}%`, background: colour, boxShadow: `0 0 8px ${colour}` }} /> : null}
                </span>
                <b style={{ textAlign: "center", color: win ? (you ? YOU : "#8fd0ff") : "var(--text-dim)" }}>{done ? (win ? "W" : by === 0 ? "T" : "L") : ""}</b>
                <span style={{ textAlign: "right", fontSize: 13, fontStretch: "78%", color: done && win ? "#fff" : "var(--text-3)" }}>
                  {by != null && (done || g.live) ? `${us.points!.toFixed(1)}–${them.points!.toFixed(1)}` : week === data.liveWeek ? "This week" : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div style={{ flex: "none", marginTop: 6, lineHeight: "20px" }}>
        <b className="py-key" style={{ fontSize: 17, fontStretch: "88%" }}>
          {run === 0 ? `${name} ${have} no streak going` : Math.abs(run) === 1 ? `${name} ${run > 0 ? "won" : "lost"} the last one` : `${name} ${have} ${run > 0 ? "won" : "lost"} ${Math.abs(run)} straight`}
        </b>
        {top ? <p className="py-cut" style={{ fontStretch: "88%", color: "var(--text-3)" }}>Biggest win: by {top.by.toFixed(1)} over {top.over} in Week {top.week}.</p> : null}
      </div>
    </Screen>
  );
}
