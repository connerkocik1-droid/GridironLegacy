"use client";

import { useCallback, useEffect, useState } from "react";
import { useRefreshable } from "@/lib/use-refresh";
import { useLogos } from "@/lib/use-logos";
import { recordText } from "@/lib/record";
import TeamCrest from "./TeamCrest";
import MatchupSwitch from "./MatchupSwitch";
import { AppView, GroupSkeleton, Note, RowGroup, type RowSpec, type RowTag } from "./RowList";

interface Side {
  id: string;
  name: string;
  franchise: string;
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
}

interface Schedule {
  meId: string;
  league: { name: string; season: number } | null;
  weeks: number[];
  liveWeek: number | null;
  regularWeeks?: number;
  games: Game[];
}

const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 >= 11 && n % 100 <= 13 ? 0 : n % 10 < 4 ? n % 10 : 0]}`;

/** What a postseason game was for, as a tag. */
function bracketTag(g: Game): RowTag | null {
  if (!g.playoff) return g.divisional ? { label: "DIV", tone: "flat" } : null;
  if (g.bracket === "consolation") return { label: g.forPlace ? `FOR ${ordinal(g.forPlace).toUpperCase()}` : "CONSOLATION", tone: "flat" };
  if (g.bracket === "place") return { label: `FOR ${ordinal(g.forPlace ?? 0).toUpperCase()}`, tone: "flat" };
  return { label: g.forPlace === 1 ? "CHAMPIONSHIP" : "PLAYOFFS", tone: "live" };
}

/**
 * The League → Matchup → Season: every game a manager plays this year, from
 * week one to the last, each one a tap from its head to head.
 *
 * Played weeks carry the result and the score; the week in progress carries
 * the live score; weeks to come carry the opponent and his record, which is
 * the thing a manager is looking ahead for. A week with no game says why — a
 * bye — and until the bracket is drawn the end of the list says what the
 * postseason will be, so the season reads as a whole rather than stopping at
 * the regular season's last game.
 */
export default function SeasonSchedule() {
  const logos = useLogos();
  const [schedule, setSchedule] = useState<Schedule | null>(null);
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
  }, []);

  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (error && !schedule) {
    return (
      <AppView>
        <MatchupSwitch />
        <Note tag="SCHEDULE" tone="warn">{error}</Note>
      </AppView>
    );
  }
  if (!schedule) {
    return (
      <AppView>
        <MatchupSwitch />
        <GroupSkeleton rows={8} />
      </AppView>
    );
  }

  const me = schedule.meId;
  const mine = schedule.games.filter((g) => g.mine).sort((a, b) => a.week - b.week);
  const byWeek = new Map(mine.map((g) => [g.week, g]));
  const regularWeeks = schedule.regularWeeks ?? Math.max(0, ...schedule.weeks);
  const settled = mine.filter((g) => g.final && !g.playoff);
  const won = (g: Game) => {
    const us = g.home.id === me ? g.home : g.away;
    const them = g.home.id === me ? g.away : g.home;
    return (us.points ?? 0) > (them.points ?? 0) ? "W" : (us.points ?? 0) < (them.points ?? 0) ? "L" : "T";
  };
  const w = settled.filter((g) => won(g) === "W").length;
  const l = settled.filter((g) => won(g) === "L").length;
  const t = settled.length - w - l;
  const pf = settled.reduce((sum, g) => sum + ((g.home.id === me ? g.home : g.away).points ?? 0), 0);

  const row = (week: number): RowSpec => {
    const g = byWeek.get(week);
    if (!g) {
      return {
        key: `w${week}`,
        num: week,
        tight: true,
        title: week > regularWeeks ? "No game" : "Bye",
        titleColor: "var(--ap-n500)",
        sub: week > regularWeeks ? "Your postseason is over" : "No fixture this week",
      };
    }
    const home = g.home.id === me;
    const us = home ? g.home : g.away;
    const them = home ? g.away : g.home;
    const result = g.final ? won(g) : null;
    const tag = bracketTag(g);
    const score = (s: Side) => (s.points ?? 0).toFixed(1);
    return {
      key: `w${week}`,
      num: week,
      lit: g.live,
      hi: g.live,
      tight: true,
      logo: <TeamCrest franchise={them.franchise} logo={logos[them.id] ?? null} size={26} shape="box" />,
      title: `${home ? "vs" : "@"} ${them.franchise}`,
      tags: [...(tag ? [tag] : []), ...(g.live ? [{ label: "LIVE", tone: "live" as const }] : [])],
      sub: [them.name !== "Open" ? them.name.split(" ")[0] : null, recordText(them.record.w, them.record.l, them.record.t)].filter(Boolean).join(" · "),
      val: g.final ? `${result} ${score(us)}–${score(them)}` : g.live ? `${score(us)}–${score(them)}` : "—",
      valColor: result === "W" ? "var(--good)" : result === "L" ? "var(--ap-n500)" : undefined,
      valSub: g.final ? "Final" : g.live ? "In progress" : "Upcoming",
      href: `/lineup?week=${week}`,
    };
  };

  const regular = Array.from({ length: regularWeeks }, (_, i) => i + 1);
  const post = [...new Set(mine.filter((g) => g.week > regularWeeks).map((g) => g.week)), ...schedule.weeks.filter((x) => x > regularWeeks)]
    .filter((x, i, all) => all.indexOf(x) === i)
    .sort((a, b) => a - b);
  const drawn = schedule.weeks.some((x) => x > regularWeeks);

  return (
    <AppView>
      <MatchupSwitch />
      <Note tag={`${schedule.league?.season ?? ""} SEASON`}>
        {settled.length
          ? `${recordText(w, l, t)} with ${pf.toFixed(1)} points for. Tap any week for its head to head.`
          : "Your whole season, week by week. Tap any week for its head to head."}
      </Note>
      <RowGroup label="REGULAR SEASON" note={`${regularWeeks} WEEKS`} rows={regular.map(row)} />
      {drawn ? (
        <RowGroup label="POSTSEASON" rows={post.map(row)} />
      ) : (
        <Note tag="POSTSEASON">
          After week {regularWeeks}: the top teams play for the title, everyone else plays placement and consolation games,
          and the final standings set the rookie draft order. Your games appear here as each round is drawn.
        </Note>
      )}
    </AppView>
  );
}
