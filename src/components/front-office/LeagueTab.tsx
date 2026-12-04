"use client";

import { useState } from "react";
import { Chips, GroupSkeleton, Note, RowGroup, type RowSpec } from "@/components/RowList";
import type { GameLine } from "@/lib/front-office/league/views";
import { useView } from "./client";
import { standingRows } from "./HomeTab";

type Section = "standings" | "race" | "scores" | "leaders" | "history";

const ROUND: Record<string, string> = { WC: "Wild Card", DIV: "Divisional", CON: "Conference finals", SB: "Super Bowl" };

function gameRow(g: GameLine, me: string): RowSpec {
  const done = g.homeScore != null;
  const homeWon = done && g.homeScore! > g.awayScore!;
  const awayWon = done && g.awayScore! > g.homeScore!;
  const mine = g.home === me || g.away === me;
  return {
    key: g.id,
    title: (
      <span>
        <span style={{ color: awayWon ? "var(--text)" : "var(--ap-n400)" }}>{g.away}</span>
        <span style={{ color: "var(--ap-n500)" }}>{g.neutral ? " vs " : " at "}</span>
        <span style={{ color: homeWon ? "var(--text)" : "var(--ap-n400)" }}>{g.home}</span>
      </span>
    ),
    val: done ? `${g.awayScore}-${g.homeScore}` : "—",
    valSub: g.overtime ? "OT" : undefined,
    hi: mine,
    tight: true,
  };
}

/**
 * The league around the user: standings, the playoff race, the week's
 * scores and the bracket, the stat leaders, and every past season.
 */
export default function LeagueTab() {
  const [section, setSection] = useState<Section>("standings");
  const { data: v, error } = useView("league");
  if (error) return <Note tag="ERROR" tone="warn">{error}</Note>;
  if (!v) return <><GroupSkeleton rows={4} /><GroupSkeleton rows={4} /></>;
  const me = v.meta.team;

  return (
    <div>
      <Chips<Section>
        label="Section"
        options={[
          { value: "standings", label: "Standings" },
          { value: "race", label: "Playoff race" },
          { value: "scores", label: v.bracket.length ? "Playoffs" : "Scores" },
          { value: "leaders", label: "Leaders" },
          { value: "history", label: `History (${v.history.length})` },
        ]}
        value={section}
        onChange={setSection}
      />

      {section === "standings"
        ? v.conferences.flatMap((c) => c.divisions.map((d) => (
            <RowGroup key={d.name} label={d.name} rows={standingRows(d.rows, me)} />
          )))
        : null}

      {section === "race"
        ? (["AFC", "NFC"] as const).map((conf) => (
            <RowGroup
              key={conf}
              label={conf}
              note={`top ${v.playoffTeams / 2} make it`}
              rows={standingRows(v.race[conf], me)}
              limit={v.playoffTeams / 2 + 3}
              empty={{ title: "No games played yet" }}
            />
          ))
        : null}

      {section === "scores" ? (
        <>
          {v.bracket.length
            ? (["WC", "DIV", "CON", "SB"] as const).map((round) => {
                const games = v.bracket.filter((g) => g.type === round);
                return games.length ? <RowGroup key={round} label={ROUND[round]} rows={games.map((g) => gameRow(g, me))} /> : null;
              })
            : null}
          {!v.bracket.length || v.week.games.some((g) => g.type === "REG") ? (
            <RowGroup label={v.week.label} rows={v.week.games.filter((g) => g.type === "REG").map((g) => gameRow(g, me))} />
          ) : null}
        </>
      ) : null}

      {section === "leaders"
        ? v.leaders.map((l) => (
            <RowGroup
              key={l.label}
              label={l.label}
              rows={l.rows.map((r, i) => ({
                key: r.id,
                num: i + 1,
                tile: r.team,
                tileTone: r.team === me ? ("me" as const) : undefined,
                title: r.name,
                sub: r.pos,
                val: r.line,
                tight: true,
              }))}
              empty={{ title: "No games played yet" }}
            />
          ))
        : null}

      {section === "history" ? (
        <RowGroup
          label="Champions"
          rows={v.history.map((h) => ({
            key: String(h.season),
            tile: h.champion ?? "—",
            tileTone: h.champion === me ? ("me" as const) : undefined,
            title: `${h.season}: ${h.champion ?? "no champion"}`,
            sub: h.runnerUp ? `beat ${h.runnerUp}` : undefined,
            val: h.userRecord ?? "",
            valSub: h.userPlace ? `${me} · ${h.userPlace}${["th", "st", "nd", "rd"][h.userPlace] ?? "th"} in div` : undefined,
            tight: true,
          }))}
          empty={{ title: "No seasons finished yet", sub: "Each finished season is kept here." }}
        />
      ) : null}
    </div>
  );
}
