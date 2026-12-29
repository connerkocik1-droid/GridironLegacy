"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { picksFor } from "@/lib/playoff-places";
import { modelOf } from "@/lib/playoffs-model";
import { useLogos } from "@/lib/use-logos";
import { useRefreshable } from "@/lib/use-refresh";
import { usePlayoffs } from "./PlayoffsView";
import { Message, Ring, Screen, Tabs, YOU, ordinal, personOf } from "./ui";

interface Pick {
  season: number;
  round: number;
  slot: number | null;
  manager_id: string;
  origin_manager: string;
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const join = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);

/**
 * League → Order: who picks when in the next rookie draft, one name a pick.
 *
 * Last place goes first. Until the last game is final the order is the one it
 * would be if every score stood, and a pick that can still move says between
 * which two it can land.
 */
export default function DraftOrderView() {
  const logos = useLogos();
  const { data } = usePlayoffs();
  const model = useMemo(() => (data ? modelOf(data) : null), [data]);
  const [desk, setDesk] = useState<{ me: { id: string }; managers: { id: string; franchise: string; name?: string; slot: string }[]; picks: Pick[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState("1");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/trades", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setDesk(await res.json());
      setError(null);
    } catch {
      setError("Could not read the draft picks. Pull down to try again.");
    }
  }, []);
  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!desk || !data) return error ? <Message>{error}</Message> : <Message busy />;

  // The next draft: the one after the season being played.
  const seasons = [...new Set(desk.picks.map((p) => p.season))].sort((a, b) => a - b);
  const season = seasons.find((s) => s > (data.season ?? 0)) ?? seasons[seasons.length - 1];
  const next = desk.picks.filter((p) => p.season === season);
  const rounds = [...new Set(next.map((p) => p.round))].sort((a, b) => a - b);
  const r = Number(round);
  const row = next.filter((p) => p.round === r);
  if (!row.length) return <Message>Nobody holds any picks for the next draft yet.</Message>;

  const team = new Map(desk.managers.map((m) => [m.id, m]));
  const name = (id: string) => model?.teams.get(id)?.name ?? (team.get(id) ? personOf(team.get(id)!) : "–");
  const total = desk.managers.length;
  const spot = (p: Pick) => {
    const held = model?.places(p.origin_manager, true) ?? null;
    const open = model?.places(p.origin_manager) ?? null;
    const at = held ? picksFor(held, total) : p.slot != null ? [p.slot] : [total];
    return { at: at.reduce((a, b) => a + b, 0) / at.length, range: open ? picksFor(open, total) : null };
  };
  const order = row
    .map((p) => ({ p, ...spot(p) }))
    .sort((a, b) => a.at - b.at || (a.p.slot ?? 99) - (b.p.slot ?? 99))
    .map((o, i) => ({ ...o, no: (r - 1) * total + i + 1, you: o.p.manager_id === desk.me.id, moved: o.p.manager_id !== o.p.origin_manager }));
  const settled = order.every((o) => o.range?.length === 1);
  const held = order.filter((o) => o.you);
  const whose = held.map((o) => (o.p.origin_manager === desk.me.id ? "your own" : `${name(o.p.origin_manager)}’s`)).sort((a, b) => Number(b === "your own") - Number(a === "your own"));
  const owner = row.find((p) => p.origin_manager === desk.me.id)?.manager_id;

  return (
    <Screen least={590} label={`${season} draft order`}>
      <div className="py-head">
        <h1>{season} draft order</h1>
        <span>{settled ? "Final" : model ? "If every score stands" : "Set by the playoffs"}</span>
      </div>
      <Tabs label="Round" options={rounds.map((n) => [String(n), ordinal(n)] as const)} value={round} onChange={setRound} />
      <ol className="py-list" style={{ margin: "4px -8px 0", minHeight: total * 38, gridTemplateRows: `repeat(${total}, minmax(0, 1fr))` }}>
        {order.map((o) => (
          <li key={o.p.origin_manager} style={{ minWidth: 0, padding: "0 8px", display: "flex", alignItems: "center", gap: 10, whiteSpace: "nowrap", borderBottom: "1px solid #1d4c58", ...(o.you ? { background: "linear-gradient(90deg, rgba(255,138,61,.3), rgba(255,138,61,.05))", boxShadow: "inset 3px 0 0 #ff8a3d" } : {}) }}>
            <span style={{ flex: "none", width: 36, textAlign: "center", fontSize: 27, fontWeight: 300, fontStretch: "70%", color: o.you ? YOU : "var(--text-3)" }}>{o.no}</span>
            <Ring franchise={team.get(o.p.manager_id)?.franchise ?? ""} logo={logos[o.p.manager_id] ?? null} size={36} you={o.you} />
            <span className="py-cut" style={{ flex: 1, lineHeight: "18px" }}>
              <b style={{ fontSize: 16, fontWeight: 600, fontStretch: "90%", color: o.you ? YOU : "#fff" }}>{o.you ? "You" : name(o.p.manager_id)}</b>
              {o.moved ? (
                <>
                  <br />
                  <span style={{ fontSize: 13, fontStretch: "84%", color: "var(--text-3)" }}>from {o.p.origin_manager === desk.me.id ? "you" : name(o.p.origin_manager)}</span>
                </>
              ) : null}
            </span>
            {o.range && o.range.length > 1 ? (
              <span style={{ fontSize: 13, fontStretch: "84%", color: "var(--text-dim)" }}>
                {(r - 1) * total + o.range[0]} {o.range.length === 2 ? "or" : "to"} {(r - 1) * total + o.range[o.range.length - 1]}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      <section style={{ flex: "none", marginTop: 12 }}>
        <h2 className="py-key" style={{ fontSize: 20, lineHeight: "26px" }}>
          {held.length ? `You hold ${WORDS[held.length] ?? held.length} of the ${WORDS[total] ?? total} ${["", "first", "second", "third", "fourth", "fifth"][r] ?? ordinal(r)}s` : `You have no ${ordinal(r)}-round pick`}
        </h2>
        <p style={{ lineHeight: "20px", fontStretch: "92%" }}>
          {held.length ? `${join(whose).replace(/^./, (c) => c.toUpperCase())}.` : owner ? `${name(owner)} holds yours.` : ""}
        </p>
      </section>
    </Screen>
  );
}
