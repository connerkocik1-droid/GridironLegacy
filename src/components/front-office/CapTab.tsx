"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { GroupLabel, GroupSkeleton, Note, RowGroup, btnStyle, heroPanel, type RowSpec } from "@/components/RowList";
import type { LabMove, LabResult, LabYear } from "@/lib/front-office/league/caplab";
import type { CapRow } from "@/lib/front-office/league/office-views";
import NegotiationRoom from "./NegotiationRoom";
import { call, money, useFrontOffice, useView } from "./client";

const cell: CSSProperties = { padding: "4px 6px", textAlign: "right", fontVariantNumeric: "tabular-nums" };
const head: CSSProperties = { ...cell, fontSize: 9, letterSpacing: ".14em", color: "var(--ap-n500)", fontWeight: 400 };

const moveLabel = (m: LabMove, name: (id: string) => string) =>
  m.kind === "cut" ? `Cut ${name(m.id)}${m.designate ? " (post-June 1)" : ""}`
    : m.kind === "restructure" ? `Restructure ${name(m.id)}`
      : m.kind === "trade" ? `Trade ${name(m.id)}` : `Sign ${name(m.id)}`;

/** The next five league years as a small table; with `after`, each figure shows what the moves change. */
function Books({ years, after }: { years: LabYear[]; after?: LabYear[] }) {
  const show = (k: keyof LabYear, i: number) => {
    const now = years[i][k];
    const then = after?.[i]?.[k];
    if (then == null || then === now) return money(now);
    const up = then > now;
    const good = k === "space" ? up : !up;
    return (
      <span>
        {money(then)}
        <span style={{ fontSize: 9, marginLeft: 4, color: good ? "var(--ap-a200)" : "var(--ap-bad-text)" }}>
          {up ? "+" : ""}{money(then - now)}
        </span>
      </span>
    );
  };
  return (
    <div style={{ overflowX: "auto", margin: "0 2px 12px" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
        <thead>
          <tr>
            <th style={{ ...head, textAlign: "left" }}>SEASON</th>
            <th style={head}>CAP</th>
            <th style={head}>COMMITTED</th>
            <th style={head}>DEAD</th>
            <th style={head}>ROOM</th>
            <th style={head}>CASH</th>
          </tr>
        </thead>
        <tbody>
          {years.map((y, i) => {
            const space = after?.[i]?.space ?? y.space;
            return (
              <tr key={y.season} style={{ borderTop: "1px solid var(--ap-n800)" }}>
                <td style={{ ...cell, textAlign: "left", color: "var(--ap-n300)" }}>{y.season}</td>
                <td style={cell}>{money(y.cap)}</td>
                <td style={cell}>{show("used", i)}</td>
                <td style={cell}>{show("dead", i)}</td>
                <td style={{ ...cell, color: space < 0 ? "var(--ap-bad-text)" : "var(--ap-a200)" }}>{show("space", i)}</td>
                <td style={cell}>{show("cash", i)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The cap screen: five years of books, every contract with what a cut or a
 * restructure would do, and Cap Lab, which tries moves on paper before any
 * of them is made.
 */
export default function CapTab() {
  const fo = useFrontOffice();
  const { data: v, error } = useView("cap");
  const [moves, setMoves] = useState<LabMove[]>([]);
  const [lab, setLab] = useState<LabResult | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [talk, setTalk] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const movesKey = JSON.stringify(moves);
  useEffect(() => {
    if (!moves.length) return;
    let live = true;
    call("capLab", { moves: JSON.parse(movesKey) as LabMove[] }).then((r) => { if (live) setLab(r); }, () => {});
    return () => { live = false; };
  }, [movesKey, moves.length, fo.version]);

  if (error) return <Note tag="ERROR" tone="warn">{error}</Note>;
  if (!v) return <><GroupSkeleton rows={5} /><GroupSkeleton rows={10} /></>;

  const name = (id: string) => v.rows.find((r) => r.id === id)?.name ?? "a player";
  const tried = (id: string) => moves.some((m) => m.id === id);
  const tryMove = (m: LabMove) => setMoves((ms) => [...ms.filter((x) => x.id !== m.id), m]);
  const busy = !!fo.busy;

  const act = (p: Promise<unknown>) => p.then(() => setFailed(null), (e: Error) => setFailed(e.message));

  /** Make the lab's cuts and restructures for real, one after another. */
  const makeAll = async () => {
    for (const m of moves) {
      try {
        if (m.kind === "cut") await call("cut", { id: m.id, designate: m.designate });
        else if (m.kind === "restructure") await call("restructure", { id: m.id, voidYears: m.voidYears });
      } catch (e) {
        setFailed(`${moveLabel(m, name)}: ${(e as Error).message}`);
        return;
      }
    }
    setMoves([]);
    setLab(null);
    setFailed(null);
  };

  const row = (r: CapRow): RowSpec => {
    const isConfirm = confirm === r.id;
    const opts: RowSpec["opts"] = [];
    if (v.open && !busy) {
      if (!r.tag) {
        opts.push({ label: tried(r.id) ? "Drop from the lab" : "Try a cut", onClick: () => (tried(r.id) ? setMoves((ms) => ms.filter((m) => m.id !== r.id)) : tryMove({ kind: "cut", id: r.id })) });
        if (r.june1 && v.designationsLeft > 0 && !tried(r.id)) opts.push({ label: "Try a post-June 1 cut", onClick: () => tryMove({ kind: "cut", id: r.id, designate: true }) });
        if (r.restructure > 0 && !tried(r.id)) opts.push({ label: "Try a restructure", onClick: () => tryMove({ kind: "restructure", id: r.id }) });
      }
      if (r.restructure > 0) opts.push({ label: `Restructure (+${money(r.restructure)})`, onClick: () => void act(call("restructure", { id: r.id })) });
      if (r.extendable) opts.push({ label: "Extend", onClick: () => { setTalk(r.id); window.scrollTo({ top: 0, behavior: "smooth" }); } });
      opts.push(isConfirm
        ? { label: `Release for ${money(r.cut.deadNow)} dead`, tone: "danger", onClick: () => { setConfirm(null); void act(call("cut", { id: r.id })); } }
        : { label: "Release", tone: "warn", onClick: () => setConfirm(r.id) });
      if (r.june1 && v.designationsLeft > 0) {
        opts.push({ label: "Release, post-June 1", tone: "warn", onClick: () => void act(call("cut", { id: r.id, designate: true })) });
      }
    }
    return {
      key: r.id,
      tile: r.pos,
      title: r.name,
      tags: [
        ...(r.tag ? [{ label: r.tag === "franchise" ? "FRANCHISE TAG" : "TRANSITION TAG", tone: "slot" as const }] : []),
        ...(r.rookie ? [{ label: "ROOKIE DEAL", tone: "flat" as const }] : []),
        ...(tried(r.id) ? [{ label: "IN THE LAB", tone: "live" as const }] : []),
      ],
      sub: `${r.age} yrs · ${r.ovr} ovr · through ${r.through}${r.guaranteed ? ` · ${money(r.guaranteed)} guaranteed left` : ""}`,
      val: money(r.capHit),
      valSub: r.cash !== r.capHit ? `${money(r.cash)} cash` : undefined,
      hi: tried(r.id),
      detail: [
        ["Cut now", `${money(r.cut.deadNow)} dead${r.cut.deadNext ? ` + ${money(r.cut.deadNext)} next year` : ""} · ${r.cut.saves >= 0 ? "saves" : "costs"} ${money(Math.abs(r.cut.saves))}`],
        ...(r.june1 ? [["Post-June 1", `${money(r.june1.deadNow)} dead + ${money(r.june1.deadNext)} next year · saves ${money(r.june1.saves)}`] as [string, string]] : []),
        ["Restructure", r.restructure > 0 ? `makes ${money(r.restructure)} of room this year` : "not possible"],
      ],
      opts,
      optNote: isConfirm ? "Tap again to release him. This cannot be undone." : undefined,
    };
  };

  return (
    <div>
      {failed ? <Note tag="COULDN'T" tone="warn">{failed}</Note> : null}
      {!v.open ? <Note tag="CLOSED">Cuts, restructures and extensions open with the new league year.</Note> : null}
      {talk ? <NegotiationRoom id={talk} onClose={() => setTalk(null)} /> : null}

      {moves.length ? (
        <div style={{ ...heroPanel, padding: "12px 10px", marginBottom: 12 }}>
          <div style={{ fontSize: 10, letterSpacing: ".18em", color: "var(--ap-a300)", margin: "0 2px 6px" }}>CAP LAB · ON PAPER</div>
          <div style={{ fontSize: 12, margin: "0 2px 8px", lineHeight: 1.6 }}>
            {moves.map((m) => (
              <div key={m.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>{moveLabel(m, name)}</span>
                <button type="button" className="gl-press" style={{ all: "unset", cursor: "pointer", fontSize: 10, color: "var(--ap-n500)" }} onClick={() => setMoves((ms) => ms.filter((x) => x !== m))}>remove</button>
              </div>
            ))}
          </div>
          {lab ? <Books years={lab.before} after={lab.after} /> : null}
          {lab?.notes.map((n) => <div key={n} style={{ fontSize: 11, color: "var(--ap-n300)", margin: "0 2px 3px" }}>{n}</div>)}
          {lab?.errors.map((n) => <div key={n} style={{ fontSize: 11, color: "var(--ap-bad-text)", margin: "0 2px 3px" }}>{n}</div>)}
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button type="button" className="gl-press" style={btnStyle(true, undefined, busy || !v.open || !!lab?.errors.length)} disabled={busy || !v.open || !!lab?.errors.length} onClick={() => void makeAll()}>
              MAKE THESE MOVES
            </button>
            <button type="button" className="gl-press" style={btnStyle(false, "quiet")} onClick={() => { setMoves([]); setLab(null); }}>CLEAR</button>
          </div>
        </div>
      ) : null}

      <GroupLabel label={`The books, ${v.season} on`} note={v.pastJune1 ? "after June 1" : `${v.designationsLeft} post-June 1 cut${v.designationsLeft === 1 ? "" : "s"} left`} />
      <Books years={v.years} />

      <RowGroup
        label="Contracts"
        note={`${v.rows.length} · open one to try a move`}
        rows={v.rows.map(row)}
        limit={30}
        empty={{ title: "No contracts on the books" }}
      />
      {v.dead.length ? (
        <RowGroup
          label="Dead money"
          rows={v.dead.map((d, i) => ({
            key: `${d.player}-${d.season}-${i}`,
            title: d.player,
            sub: d.afterJune1 ? `post-June 1: ${money(d.afterJune1)} now, the rest in ${d.season + 1}` : `${d.season}`,
            val: money(d.amount),
            tight: true,
          }))}
        />
      ) : null}
      {v.compPicks.length || v.pickMoves.length ? (
        <RowGroup
          label="Draft picks gained and lost"
          rows={[
            ...v.compPicks.map((c, i) => ({ key: `comp-${i}`, tile: `R${c.round}`, title: `Compensatory pick, ${c.season}`, sub: `for losing ${c.player}`, tight: true })),
            ...v.pickMoves.map((m, i) => ({ key: `move-${i}`, tile: `R${m.round}`, title: `${m.season} pick: ${m.from} to ${m.to}`, sub: m.why, tight: true })),
          ]}
        />
      ) : null}
    </div>
  );
}
