"use client";

import { GroupSkeleton, Note, RowGroup, bigItalic, heroPanel, type RowSpec } from "@/components/RowList";
import type { GameLine, HomeView, StandingRow } from "@/lib/front-office/league/views";
import { money, useView } from "./client";

const ROUND: Record<string, string> = { WC: "Wild Card", DIV: "Divisional", CON: "Conference final", SB: "Super Bowl" };
const when = (g: GameLine) => (g.type === "REG" ? `Week ${g.week}` : ROUND[g.type]);
const rec = (r: { w: number; l: number; t: number }) => (r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`);

export function standingRows(rows: StandingRow[], me: string, numbered = true): RowSpec[] {
  return rows.map((r, i) => ({
    key: r.abbr,
    num: numbered ? i + 1 : undefined,
    tile: r.abbr,
    tileTone: r.abbr === me ? ("me" as const) : undefined,
    title: r.name,
    tags: r.seed ? [{ label: `#${r.seed}`, tone: "slot" as const }] : undefined,
    sub: `${r.pf}-${r.pa}${r.streak ? ` · ${r.streak}` : ""}`,
    val: rec(r),
    hi: r.abbr === me,
    tight: true,
  }));
}

function Hero({ v }: { v: HomeView }) {
  const last = v.last;
  const next = v.next;
  const status = v.meta.phase === "offseason"
    ? "Season over"
    : v.eliminated ? "Out of the playoffs" : v.inPlayoffs ? "In the playoffs" : `${ordinal(v.place)} in the ${v.division.name}`;
  return (
    <div style={{ ...heroPanel, padding: "12px 12px 13px", marginBottom: 10 }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 10, letterSpacing: ".18em", color: "var(--ap-a300)" }}>{v.meta.season} · {v.meta.team}</div>
          <div style={{ ...bigItalic(40, true), marginTop: 6 }}>{v.meta.record}</div>
          <div style={{ fontSize: 11, color: "var(--ap-n300)", marginTop: 6 }}>{status}</div>
        </div>
        <div style={{ textAlign: "right", fontSize: 11, color: "var(--ap-n300)", lineHeight: 1.6 }}>
          <div>Cap space <span style={{ color: v.cap.space < 0 ? "var(--ap-bad-text)" : "var(--text)" }}>{money(v.cap.space)}</span></div>
          <div style={{ color: "var(--ap-n500)" }}>of {money(v.cap.cap)}</div>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
        <div>
          <div style={{ fontSize: 10, letterSpacing: ".14em", color: "var(--ap-n500)" }}>LAST</div>
          <div style={{ fontSize: 13, marginTop: 3 }}>
            {last ? `${last.won === null ? "T" : last.won ? "W" : "L"} ${last.us}-${last.them} ${last.atHome ? "vs" : "at"} ${last.opponent}${last.overtime ? " (OT)" : ""}` : "None yet"}
          </div>
          {last ? <div style={{ fontSize: 10, color: "var(--ap-n500)", marginTop: 2 }}>{when(last)}</div> : null}
        </div>
        <div>
          <div style={{ fontSize: 10, letterSpacing: ".14em", color: "var(--ap-n500)" }}>NEXT</div>
          <div style={{ fontSize: 13, marginTop: 3 }}>{next ? `${next.atHome || next.neutral ? "vs" : "at"} ${next.opponent}` : "Nothing scheduled"}</div>
          {next ? <div style={{ fontSize: 10, color: "var(--ap-n500)", marginTop: 2 }}>{when(next)}{next.neutral ? " · neutral site" : ""}</div> : null}
        </div>
      </div>
    </div>
  );
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export default function HomeTab() {
  const { data: v, error } = useView("home");
  if (error) return <Note tag="ERROR" tone="warn">{error}</Note>;
  if (!v) return <><GroupSkeleton rows={2} /><GroupSkeleton rows={4} /></>;

  return (
    <div>
      {v.lastChampion ? (
        <Note tag="CHAMPION">
          The {v.lastChampion.name} won the {v.lastChampion.season} Super Bowl. Start the next season to run the offseason:
          retirements, development, re-signings and the draft.
        </Note>
      ) : null}
      <Hero v={v} />
      <RowGroup label={v.division.name} rows={standingRows(v.division.rows, v.meta.team)} />
      <RowGroup
        label="Team leaders"
        rows={v.leaders.map((l) => ({ key: l.id, tile: l.pos, title: l.name, sub: l.line, tight: true }))}
        empty={{ title: "No games played yet", sub: "Leaders show once the season starts." }}
      />
      {v.injured.length ? (
        <RowGroup
          label="Injuries"
          note={`${v.injured.length}`}
          limit={6}
          rows={v.injured.map((p) => ({
            key: p.id,
            tile: p.pos,
            title: p.name,
            tags: p.ir ? [{ label: "IR", tone: "warn" as const }] : undefined,
            val: p.seasonEnding ? "Season" : `${p.weeks} wk`,
            tight: true,
          }))}
        />
      ) : null}
      <RowGroup
        label="News"
        rows={v.news.map((e, i) => ({
          key: `${e.season}-${e.week}-${i}`,
          title: e.text,
          sub: e.week ? `${e.season} · week ${e.week}` : `${e.season} offseason`,
          tight: true,
        }))}
        empty={{ title: "Quiet so far", sub: "Signings, injuries and results land here." }}
      />
    </div>
  );
}
