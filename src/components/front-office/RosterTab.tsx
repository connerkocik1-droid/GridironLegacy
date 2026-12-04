"use client";

import { useState } from "react";
import { Chips, GroupSkeleton, Note, RowGroup, type RowSpec } from "@/components/RowList";
import type { RosterPlayer, RosterView } from "@/lib/front-office/league/views";
import { POSITIONS, type Pos } from "@/lib/front-office/types";
import { call, money, useFrontOffice, useView } from "./client";

type Filter = "ALL" | Pos | "RES";

function contractLine(p: RosterPlayer): string {
  if (!p.capHit) return "No contract";
  return `${money(p.capHit)}${p.years ? ` · ${p.years} yr${p.years === 1 ? "" : "s"}` : ""}`;
}

/**
 * The roster: the 53 by position in depth-chart order, the reserve lists and
 * the cap. On the user's own club the arrows move a player up or down the
 * chart, which is the order the game dresses and starts players in.
 */
export default function RosterTab() {
  const fo = useFrontOffice();
  const [filter, setFilter] = useState<Filter>("ALL");
  const { data: v, error } = useView("roster");
  if (error) return <Note tag="ERROR" tone="warn">{error}</Note>;
  if (!v) return <><GroupSkeleton rows={3} /><GroupSkeleton rows={8} /></>;

  const move = (p: RosterPlayer, by: -1 | 1) => {
    const order = v.depth[p.pos].slice();
    const i = order.indexOf(p.id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    void call("setDepth", { pos: p.pos, order }).catch(() => {});
  };
  const reset = (pos: Pos) => void call("setDepth", { pos, order: [] }).catch(() => {});

  const row = (p: RosterPlayer): RowSpec => {
    const chart = v.depth[p.pos];
    const at = chart.indexOf(p.id);
    const canMove = v.isUser && p.status === "ACT" && !p.injury && !fo.busy;
    return {
      key: p.id,
      num: p.depth ?? undefined,
      lit: p.starter,
      tile: p.pos,
      title: p.name,
      tags: [
        ...(p.injury ? [{ label: p.injury.seasonEnding ? "OUT FOR SEASON" : `OUT ${p.injury.weeks} WK`, tone: "warn" as const }] : []),
        ...(p.status === "RES" ? [{ label: "IR", tone: "warn" as const }] : []),
        ...(p.status === "DEV" ? [{ label: "PS", tone: "flat" as const }] : []),
        ...(p.exp === 0 ? [{ label: "ROOKIE", tone: "live" as const }] : []),
      ],
      sub: `${p.age} yrs · ${contractLine(p)}${p.line ? ` · ${p.line}` : ""}`,
      val: p.ovr,
      valSub: p.pot > p.ovr ? `pot ${p.pot}` : undefined,
      bigVal: true,
      actions: canMove
        ? [
            { label: "↑", ariaLabel: `Move ${p.name} up`, onClick: () => move(p, -1), disabled: at <= 0, tone: "quiet" as const },
            { label: "↓", ariaLabel: `Move ${p.name} down`, onClick: () => move(p, 1), disabled: at < 0 || at >= chart.length - 1, tone: "quiet" as const },
          ]
        : undefined,
      detail: [
        ["Experience", p.exp ? `${p.exp} seasons` : "Rookie"],
        ["College", p.college ?? "—"],
        ["Cap hit", p.capHit ? money(p.capHit) : "—"],
      ],
    };
  };

  const active = v.players.filter((p) => p.status === "ACT");
  const reserve = v.players.filter((p) => p.status !== "ACT");
  const positions = filter === "ALL" ? POSITIONS : filter === "RES" ? [] : [filter];

  return (
    <div>
      <CapLine v={v} />
      <Chips<Filter>
        label="Position"
        options={["ALL", ...POSITIONS, { value: "RES", label: `IR & PS (${reserve.length})` }]}
        value={filter}
        onChange={setFilter}
      />
      {filter === "RES" ? (
        <RowGroup label="Reserve and practice squad" rows={reserve.map(row)} empty={{ title: "Nobody on reserve" }} />
      ) : (
        positions.map((pos) => {
          const rows = active.filter((p) => p.pos === pos);
          if (!rows.length) return null;
          const custom = v.custom.includes(pos);
          return (
            <RowGroup
              key={pos}
              label={pos}
              note={
                custom && v.isUser ? (
                  <button
                    type="button"
                    onClick={() => reset(pos)}
                    style={{ all: "unset", cursor: "pointer", color: "var(--ap-a300)", fontSize: 10 }}
                  >
                    set by hand · reset
                  </button>
                ) : `${rows.length}`
              }
              rows={rows.map(row)}
            />
          );
        })
      )}
    </div>
  );
}

function CapLine({ v }: { v: RosterView }) {
  const used = Math.min(1, Math.max(0, v.cap.used / v.cap.cap));
  return (
    <div style={{ margin: "0 2px 12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--ap-n300)" }}>
        <span>{v.counts.active} active · {v.counts.reserve} IR · {v.counts.practice} PS</span>
        <span>
          {money(v.cap.used)} of {money(v.cap.cap)} ·{" "}
          <span style={{ color: v.cap.space < 0 ? "var(--ap-bad-text)" : "var(--ap-a200)" }}>{money(v.cap.space)} free</span>
        </span>
      </div>
      <div style={{ height: 4, marginTop: 6, borderRadius: 2, background: "var(--ap-n800)", overflow: "hidden" }}>
        <div style={{ width: `${used * 100}%`, height: "100%", background: v.cap.space < 0 ? "var(--ap-bad-text)" : "var(--ap-a400)" }} />
      </div>
      {v.cap.dead ? (
        <div style={{ fontSize: 10, color: "var(--ap-n500)", marginTop: 5 }}>
          {money(v.cap.dead)} dead money{v.cap.deadLines.length ? ` (${v.cap.deadLines.slice(0, 3).map((d) => d.player).join(", ")}${v.cap.deadLines.length > 3 ? "…" : ""})` : ""}
        </div>
      ) : null}
    </div>
  );
}
