"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { cfbSchool } from "@/lib/cfb-logos";
import { CUT_DATES, CUT_LIMIT } from "@/lib/cut-period";
import type { ProspectEntry } from "@/lib/pylon-draft-board";
import { useLogos } from "@/lib/use-logos";
import { useMe } from "@/lib/use-me";
import { useRefreshable } from "@/lib/use-refresh";
import { Message, Pager, Ring, Screen, Tabs, YOU, personOf } from "./ui";

/** The positions a fantasy team can start; the big board also ranks tackles and corners. */
const STARTS = new Set(["QB", "RB", "WR", "TE", "K"]);
const SIZE = 12;

interface Desk {
  me: { id: string };
  managers: { id: string; franchise: string; name?: string }[];
}

/**
 * League → Draft: who will be there. The rookies on the league's own board,
 * in its order, and how many players each team still has to put back into the
 * pool to get down to the limit. No ratings: the order says what it says.
 */
export default function DraftClassView() {
  const logos = useLogos();
  const me = useMe();
  const [tab, setTab] = useState<"rookies" | "cuts">("rookies");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ rookies: ProspectEntry[]; desk: Desk; held: Record<string, string> } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [board, desk, ranks] = await Promise.all(["/api/draft-board", "/api/trades", "/api/rankings"].map((u) => fetch(u, { cache: "no-store" })));
      if (!desk.ok || !ranks.ok) throw new Error();
      const b = board.ok ? await board.json() : null;
      setData({
        rookies: ((b?.board?.ranked ?? []) as ProspectEntry[]).filter((p) => STARTS.has(p.position)),
        desk: await desk.json(),
        held: (await ranks.json()).rostered ?? {},
      });
      setError(null);
    } catch {
      setError("Could not read the draft class. Pull down to try again.");
    }
  }, []);
  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!data) return error ? <Message>{error}</Message> : <Message busy />;

  const size = new Map<string, number>();
  for (const f of Object.values(data.held)) size.set(f, (size.get(f) ?? 0) + 1);
  const teams = data.desk.managers
    .map((m) => ({ ...m, you: m.id === me.manager?.id, has: size.get(m.franchise) ?? 0 }))
    .map((m) => ({ ...m, over: Math.max(0, m.has - CUT_LIMIT) }))
    .sort((a, b) => b.over - a.over || b.has - a.has);
  const coming = teams.reduce((n, t) => n + t.over, 0);
  const rookies = data.rookies;

  return (
    <Screen least={590} label="Next draft">
      <div className="py-head">
        <h1>The next draft class</h1>
        <span>Cuts run {CUT_DATES}</span>
      </div>
      <div style={{ flex: "none", marginTop: 10, display: "flex", alignItems: "flex-end", gap: 12 }}>
        <span style={{ fontSize: 50, lineHeight: "42px", fontWeight: 300, fontStretch: "74%" }}>{rookies.length + coming}</span>
        <span style={{ lineHeight: "19px", fontStretch: "92%" }}>
          <b style={{ fontWeight: 600 }}>players so far</b>
          <br />
          <span style={{ color: "var(--text-3)" }}>{rookies.length} ranked rookies, and {coming} still to be cut</span>
        </span>
      </div>
      <div aria-hidden style={{ flex: "none", marginTop: 10, height: 12, display: "flex", gap: 2 }}>
        {Array.from({ length: rookies.length + coming }, (_, i) => (
          <span key={i} style={{ flex: 1, background: i < rookies.length ? "#8fd0ff" : "#ff8a3d" }} />
        ))}
      </div>
      <Tabs label="Show" options={[["rookies", "Rookies"], ["cuts", "Cuts to come"]] as const} value={tab} onChange={(t) => setTab(t)} />
      {tab === "rookies" ? (
        rookies.length ? (
          <>
            <ol className="py-list" style={{ marginTop: 4, minHeight: SIZE * 28, gridTemplateRows: `repeat(${SIZE}, minmax(0, 1fr))` }}>
              {rookies.slice(page * SIZE, page * SIZE + SIZE).map((p, i) => (
                <li key={p.player} style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 10, whiteSpace: "nowrap", borderBottom: "1px solid #1d4c58" }}>
                  <span style={{ flex: "none", width: 26, fontSize: 18, fontWeight: 300, fontStretch: "70%", color: "var(--text-3)" }}>{page * SIZE + i + 1}</span>
                  <span className="py-cut" style={{ flex: 1 }}>
                    <span style={{ fontSize: 15, fontWeight: 500, fontStretch: "86%" }}>{p.player}</span> <span style={{ fontSize: 13, fontStretch: "84%", color: "var(--text-dim)" }}>{p.position}</span>
                  </span>
                  <span style={{ fontStretch: "86%", color: "var(--accent-link)" }}>{cfbSchool(p.schoolAbbr)?.name ?? p.schoolAbbr}</span>
                </li>
              ))}
            </ol>
            <Pager page={page} size={SIZE} total={rookies.length} onPage={setPage} />
          </>
        ) : (
          <p style={{ margin: "auto", color: "var(--text-3)", textAlign: "center", maxWidth: 260 }}>No rookies are ranked yet. They show here once the commissioner publishes the big board.</p>
        )
      ) : (
        <ol className="py-list" style={{ marginTop: 4, minHeight: teams.length * 38, gridTemplateRows: `repeat(${teams.length}, minmax(0, 1fr))` }}>
          {teams.map((t) => (
            <li key={t.id} style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 10, whiteSpace: "nowrap", borderBottom: "1px solid #1d4c58" }}>
              <Ring franchise={t.franchise} logo={logos[t.id] ?? null} size={32} you={t.you} />
              <span className="py-cut" style={{ flex: 1 }}>
                <b style={{ fontSize: 15, fontWeight: 600, fontStretch: "90%", color: t.you ? YOU : "#fff" }}>{t.you ? "You" : personOf(t)}</b> <span style={{ fontSize: 13, fontStretch: "84%", color: "var(--text-dim)" }}>{t.has} players</span>
              </span>
              <span aria-hidden style={{ display: "flex", gap: 3 }}>
                {Array.from({ length: t.over }, (_, i) => <span key={i} style={{ width: 8, height: 18, background: "#ff8a3d", boxShadow: "0 0 8px rgba(255,138,61,.6)" }} />)}
              </span>
              <b style={{ width: 62, textAlign: "right", fontWeight: 600, fontStretch: "86%", color: t.you ? YOU : "#fff" }}>{t.over ? `${t.over} to cut` : "Set"}</b>
            </li>
          ))}
        </ol>
      )}
      <div style={{ flex: "none", marginTop: 4, display: "flex", justifyContent: "space-between", alignItems: "center", whiteSpace: "nowrap" }}>
        <b className="py-key" style={{ fontSize: 16, fontStretch: "84%" }}>Every team gets down to {CUT_LIMIT}</b>
        <Link href="/draft" className="py-link" style={{ padding: "12px 0 12px 10px" }}>Draft room ›</Link>
      </div>
    </Screen>
  );
}
