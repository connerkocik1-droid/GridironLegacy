"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRefreshable } from "@/lib/use-refresh";
import { useLogos } from "@/lib/use-logos";
import { recordText } from "@/lib/record";
import TeamCrest from "./TeamCrest";
import { AppView, GroupSkeleton, Note, RowGroup, type RowSpec, type RowTag } from "./RowList";

interface Side {
  id: string;
  name: string;
  franchise: string;
  division?: string | null;
  points: number | null;
  record: { w: number; l: number; t: number };
}

interface Game {
  week: number;
  final: boolean;
  live: boolean;
  divisional: boolean;
  playoff?: boolean;
  bracket?: string;
  forPlace?: number | null;
  mine: boolean;
  home: Side;
  away: Side;
  /** The home side's chance, for the week in progress. */
  winProbability?: number | null;
}

interface Schedule {
  meId: string;
  league: { name: string; season: number } | null;
  weeks: number[];
  liveWeek: number | null;
  regularWeeks?: number;
  playoffTeams?: number;
  games: Game[];
}

/** Where the reader stands for the playoffs: a seed now, or the picture's. */
interface Seed {
  seed: number;
  field: number;
  drawn: boolean;
}

const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 >= 11 && n % 100 <= 13 ? 0 : n % 10 < 4 ? n % 10 : 0]}`;
const signed = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}`;
const first = (name: string) => (name !== "Open" ? name.split(" ")[0] : null);

/** What a postseason game was for, as a tag. */
function bracketTag(g: Game): RowTag | null {
  if (!g.playoff) return null;
  if (g.bracket === "toilet") return { label: "TOILET BOWL", tone: "flat" };
  if (g.bracket === "consolation") return { label: g.forPlace ? `FOR ${ordinal(g.forPlace).toUpperCase()}` : "CONSOLATION", tone: "flat" };
  if (g.bracket === "place") return { label: `FOR ${ordinal(g.forPlace ?? 0).toUpperCase()}`, tone: "flat" };
  return { label: g.forPlace === 1 ? "CHAMPIONSHIP" : "PLAYOFFS", tone: "live" };
}

/**
 * The League → Schedule: every game a manager plays this year.
 *
 * Played weeks carry the result, the score and the margin, and the opponent's
 * record now; tapped, each team's score against its own season average, and
 * any other week the two meet. The week in progress carries the live score
 * and the win probability, and opens the matchup. Weeks ahead carry the
 * opponent's record and how much they score; tapped, the earlier meetings and
 * the edge between the two. DIV marks a division game and REMATCH a repeat
 * opponent. Then where the reader stands for the playoffs, a tap from the
 * playoff picture.
 */
export default function SeasonSchedule() {
  const logos = useLogos();
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [seed, setSeed] = useState<Seed | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/schedule", { cache: "no-store" });
      if (res.status === 401) return setError("Sign in to see your schedule.");
      if (!res.ok) throw new Error(String(res.status));
      setSchedule(await res.json());
      setError(null);
    } catch {
      setError("Could not load the schedule.");
    }
    // Where the reader stands for the playoffs. Not the page's point, so a
    // failure here only leaves that row off.
    try {
      const res = await fetch("/api/playoffs", { cache: "no-store" });
      if (!res.ok) return;
      const p = await res.json();
      if (p.seeded) {
        const all = [...(p.seeds ?? []), ...(p.consolationSeeds ?? [])] as { seed: number; mine: boolean }[];
        const mine = all.find((s) => s.mine);
        setSeed(mine ? { seed: mine.seed, field: (p.seeds ?? []).length, drawn: true } : null);
      } else if (p.picture) {
        const mine = (p.picture.rows as { seed: number; mine: boolean }[]).find((r) => r.mine);
        setSeed(mine ? { seed: mine.seed, field: p.picture.field, drawn: false } : null);
      }
    } catch {
      // See above.
    }
  }, []);

  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (error && !schedule) {
    return (
      <AppView>
        <Note tag="SCHEDULE" tone="warn">{error}</Note>
      </AppView>
    );
  }
  if (!schedule) {
    return (
      <AppView>
        <GroupSkeleton rows={8} />
      </AppView>
    );
  }

  const me = schedule.meId;
  const regularWeeks = schedule.regularWeeks ?? Math.max(0, ...schedule.weeks);
  const regular = schedule.games.filter((g) => !g.playoff);
  const mine = schedule.games.filter((g) => g.mine).sort((a, b) => a.week - b.week);
  const mineRegular = mine.filter((g) => !g.playoff);
  const byWeek = new Map(mine.map((g) => [g.week, g]));

  const us = (g: Game) => (g.home.id === me ? g.home : g.away);
  const them = (g: Game) => (g.home.id === me ? g.away : g.home);
  const result = (g: Game) => {
    const [a, b] = [us(g).points ?? 0, them(g).points ?? 0];
    return a > b ? "W" : a < b ? "L" : "T";
  };

  // Every franchise's scoring so far: points per settled regular-season game.
  const scored = new Map<string, { pf: number; games: number }>();
  for (const g of regular) {
    if (!g.final) continue;
    for (const s of [g.home, g.away]) {
      const t = scored.get(s.id) ?? { pf: 0, games: 0 };
      scored.set(s.id, { pf: t.pf + (s.points ?? 0), games: t.games + 1 });
    }
  }
  const avg = (id: string) => {
    const t = scored.get(id);
    return t && t.games ? t.pf / t.games : null;
  };

  const myDivision = mine[0] ? us(mine[0]).division ?? null : null;
  const isDiv = (g: Game) => g.divisional || (myDivision != null && them(g).division === myDivision);
  const meetings = (opp: string, week: number) => mineRegular.filter((g) => them(g).id === opp && g.week !== week);

  const settled = mineRegular.filter((g) => g.final);
  const current = mineRegular.find((g) => g.live) ?? null;
  const ahead = mineRegular.filter((g) => !g.final && !g.live);
  const w = settled.filter((g) => result(g) === "W").length;
  const l = settled.filter((g) => result(g) === "L").length;
  const t = settled.length - w - l;
  const pf = settled.reduce((sum, g) => sum + (us(g).points ?? 0), 0);
  const myAvg = avg(me);

  const crest = (s: Side) => <TeamCrest franchise={s.franchise} logo={logos[s.id] ?? null} size={26} shape="box" />;
  const h2h = (week: number) => (
    <Link href={`/lineup?week=${week}`} style={{ color: "var(--ap-a300)" }}>
      Open the head to head →
    </Link>
  );

  const playedRow = (g: Game): RowSpec => {
    const o = them(g);
    const r = result(g);
    const [a, b] = [us(g).points ?? 0, o.points ?? 0];
    const theirAvg = avg(o.id);
    return {
      key: `w${g.week}`,
      num: g.week,
      tight: true,
      logo: crest(o),
      title: `${g.home.id === me ? "vs" : "@"} ${o.franchise}`,
      tags: [
        { label: r, tone: r === "W" ? ("slot" as const) : ("flat" as const) },
        ...(isDiv(g) ? [{ label: "DIV", tone: "flat" as const }] : []),
      ],
      sub: [first(o.name), `now ${recordText(o.record.w, o.record.l, o.record.t)}`].filter(Boolean).join(" · "),
      val: `${a.toFixed(1)}–${b.toFixed(1)}`,
      valSub: r === "T" ? "LEVEL" : `${r === "W" ? "WON" : "LOST"} BY ${Math.abs(a - b).toFixed(1)}`,
      valColor: r === "W" ? "var(--ap-a200)" : "var(--ap-n400)",
      detail: [
        ["YOU", myAvg != null ? `${a.toFixed(1)} · ${signed(a - myAvg)} vs your average` : a.toFixed(1)],
        ["THEM", theirAvg != null ? `${b.toFixed(1)} · ${signed(b - theirAvg)} vs their average` : b.toFixed(1)],
        ...meetings(o.id, g.week).map((m): [string, string] => ["AGAIN", `Week ${m.week}${m.final ? "" : " · still to play"}`]),
        ["", h2h(g.week)],
      ],
    };
  };

  const liveRow = (g: Game): RowSpec => {
    const o = them(g);
    const prob = g.winProbability == null ? null : Math.round(100 * (g.home.id === me ? g.winProbability : 1 - g.winProbability));
    return {
      key: `w${g.week}`,
      num: g.week,
      lit: true,
      hi: true,
      tight: true,
      logo: crest(o),
      title: `${g.home.id === me ? "vs" : "@"} ${o.franchise}`,
      tags: [{ label: "LIVE", tone: "live" as const }, ...(isDiv(g) ? [{ label: "DIV", tone: "flat" as const }] : [])],
      sub: [first(o.name), recordText(o.record.w, o.record.l, o.record.t), "tap for the matchup"].filter(Boolean).join(" · "),
      val: `${(us(g).points ?? 0).toFixed(1)}–${(o.points ?? 0).toFixed(1)}`,
      valSub: prob != null ? `WIN PROB ${prob}%` : "IN PROGRESS",
      valColor: "var(--ap-a200)",
      href: "/lineup",
    };
  };

  const aheadRow = (g: Game): RowSpec => {
    const o = them(g);
    const before = mineRegular.filter((m) => them(m).id === o.id && m.week < g.week && (m.final || m.live));
    const theirs = avg(o.id);
    const edge =
      theirs == null || myAvg == null
        ? null
        : Math.abs(theirs - myAvg) < 3
          ? `Even: both teams average about ${myAvg.toFixed(0)} a week.`
          : `${theirs > myAvg ? "They score" : "You score"} ${Math.abs(theirs - myAvg).toFixed(1)} more per week.`;
    return {
      key: `w${g.week}`,
      num: g.week,
      tight: true,
      logo: crest(o),
      title: `${g.home.id === me ? "vs" : "@"} ${o.franchise}`,
      tags: [
        ...(isDiv(g) ? [{ label: "DIV", tone: "flat" as const }] : []),
        ...(before.length ? [{ label: "REMATCH", tone: "flat" as const }] : []),
      ],
      sub: [first(o.name), theirs != null ? `${theirs.toFixed(1)} PPG` : null].filter(Boolean).join(" · "),
      val: recordText(o.record.w, o.record.l, o.record.t),
      valSub: "RECORD",
      detail: [
        ...before.map((m): [string, string] =>
          m.live
            ? [`WK ${m.week}`, "Playing now"]
            : [`WK ${m.week}`, `${result(m) === "W" ? "Won" : result(m) === "L" ? "Lost" : "Tied"} ${(us(m).points ?? 0).toFixed(1)}–${(them(m).points ?? 0).toFixed(1)}`],
        ),
        ...(edge ? [["EDGE", edge] as [string, string]] : []),
        ["", h2h(g.week)],
      ],
    };
  };

  const byeRow = (week: number): RowSpec => ({
    key: `w${week}`,
    num: week,
    tight: true,
    title: "Bye",
    titleColor: "var(--ap-n500)",
    sub: "No fixture this week",
  });

  // Weeks with no game of mine, placed where they fall.
  const withByes = (games: Game[], from: number, to: number, make: (g: Game) => RowSpec) =>
    Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i).flatMap((week) => {
      const g = byWeek.get(week);
      if (g && games.includes(g)) return [make(g)];
      return g ? [] : [byeRow(week)];
    });

  const lastPlayed = settled.length ? Math.max(...settled.map((g) => g.week)) : 0;
  const playedRows = withByes(settled, 1, lastPlayed, playedRow);
  const aheadFrom = (current?.week ?? lastPlayed) + 1;
  const aheadRows = withByes(ahead, aheadFrom, regularWeeks, aheadRow);

  // The note about what is left: how many, how many in the division, and how
  // good the opposition is between them.
  const aw = ahead.reduce((s, g) => s + them(g).record.w, 0);
  const al = ahead.reduce((s, g) => s + them(g).record.l, 0);
  const aheadNote = ahead.length
    ? `${ahead.length} ${ahead.length === 1 ? "game" : "games"} left, ${ahead.filter(isDiv).length} in the ${myDivision ?? "division"}.${
        aw + al ? ` Opponents are a combined ${aw}-${al} (${(aw / (aw + al)).toFixed(3).replace(/^0/, "")}).` : ""
      }`
    : null;

  // The postseason, once it is drawn: my games in it.
  const post = mine.filter((g) => g.playoff);
  const postRow = (g: Game): RowSpec => {
    const o = them(g);
    const tag = bracketTag(g);
    const r = g.final ? result(g) : null;
    return {
      key: `p${g.week}:${g.bracket}`,
      num: g.week,
      lit: g.live,
      hi: g.live,
      tight: true,
      logo: crest(o),
      title: `${g.home.id === me ? "vs" : "@"} ${o.franchise}`,
      tags: [...(tag ? [tag] : []), ...(g.live ? [{ label: "LIVE", tone: "live" as const }] : [])],
      sub: g.bracket === "toilet" ? "Two-week total · tap for the head to head" : "Tap for the head to head",
      val: g.final || g.live ? `${(us(g).points ?? 0).toFixed(1)}–${(o.points ?? 0).toFixed(1)}` : "—",
      valSub: g.final ? (r === "W" ? "WON THE WEEK" : r === "L" ? "LOST THE WEEK" : "LEVEL") : g.live ? "IN PROGRESS" : "UPCOMING",
      href: `/lineup?week=${g.week}`,
    };
  };

  const playoffWeeks = `weeks ${regularWeeks + 1}–${regularWeeks + 3}`;
  const seedRow: RowSpec | null = seed
    ? {
        key: "seed",
        title: seed.drawn
          ? seed.seed <= seed.field
            ? `The ${ordinal(seed.seed)} seed`
            : `In the consolation as the ${ordinal(seed.seed)} seed`
          : seed.seed <= seed.field
            ? `Seed ${seed.seed} if the season ended today`
            : `Seed ${seed.seed}, outside the top ${seed.field}`,
        titleColor: "var(--ap-a200)",
        sub: "Tap for the playoff picture",
        href: "/standings?view=playoffs",
      }
    : null;

  return (
    <AppView>
      {aheadNote ? <Note tag="AHEAD">{aheadNote}</Note> : null}
      {playedRows.length ? (
        <RowGroup label="PLAYED" note={`${recordText(w, l, t)} · ${pf.toFixed(1)} PF`} rows={playedRows} />
      ) : null}
      {current ? <RowGroup label={`WEEK ${current.week}`} note="IN PROGRESS" rows={[liveRow(current)]} /> : null}
      {aheadRows.length ? (
        <RowGroup label="AHEAD" note={`WEEKS ${aheadFrom}–${regularWeeks}`} rows={aheadRows} />
      ) : null}
      {post.length ? (
        <RowGroup label="POSTSEASON" note={playoffWeeks.toUpperCase()} rows={[...post.map(postRow), ...(seedRow ? [seedRow] : [])]} />
      ) : seedRow ? (
        <RowGroup label="PLAYOFFS" note={playoffWeeks.toUpperCase()} rows={[seedRow]} />
      ) : null}
      <p style={{ fontSize: 11, color: "var(--ap-n500)", lineHeight: 1.6, margin: "-4px 4px 0" }}>
        Tap a week for the details. DIV marks a{myDivision ? ` ${myDivision}` : ""} division game, and REMATCH an
        opponent you have already played.
      </p>
    </AppView>
  );
}
