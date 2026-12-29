"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { MARKS, type Mark } from "@/lib/big-moments";
import { feedMoments, onMoments, type Cue, type Watched } from "@/lib/big-moment-cues";
import { appTabFor, PLAYOFF_TABS } from "@/lib/app-tabs";
import { useMe } from "@/lib/use-me";
import { usePlayoffMode } from "./PlayoffMode";
import { Holo, HoloDefs } from "./PylonHolo";
import css from "./BigMoments.module.css";

const WORD: Record<Mark, string> = {
  15: "Warming up",
  20: "Heating up",
  25: "Cooking",
  30: "On fire",
  35: "Carrying the team",
  40: "Unstoppable",
  45: "Historic",
  50: "The fifty",
};
const HOW = { pass: "Touchdown pass", defense: "Defensive touchdown", score: "Touchdown" };

/** How long each one is up, before it clears itself. A tap clears it sooner. */
const holdFor = (cue: Cue) =>
  cue.kind === "td" ? 2700 : cue.mark < 30 ? 2300 + (cue.mark - 15) * 40 : cue.mark < 40 ? 2700 : cue.mark < 50 ? 3200 : 4200;
const OUT_MS = 340;
/** How often your own game is read while one of The League's screens is open. */
const POLL_MS = 60_000;

/**
 * Touchdowns and score marks, over whatever is on screen, in playoff mode.
 *
 * Mounted once in the layout, above the router, for the same reasons as
 * RetroLayer. It reads your own matchup itself while any of The League's four
 * screens is open, so a touchdown lands the same on Playoffs, Roster, Matchup
 * or GameCast, and moving between them loses nothing; somebody else's game
 * plays while you have it open on Matchup, which hands its readings over.
 *
 * One at a time, in order. The big ones take the screen and a tap skips them;
 * 15 to 25 are a banner that never gets in the way.
 */
export default function BigMomentLayer() {
  const playoffs = usePlayoffMode();
  const signedIn = useMe().status === "signed-in";
  const pathname = usePathname() ?? "/";
  const watching = playoffs && signedIn && appTabFor(pathname, PLAYOFF_TABS)?.id === "league";

  const [now, setNow] = useState<{ cue: Cue; key: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const queue = useRef<Cue[]>([]);
  const busy = useRef(false);
  const count = useRef(0);

  const next = useCallback(() => {
    const cue = queue.current.shift();
    busy.current = !!cue;
    setLeaving(false);
    setNow(cue ? { cue, key: ++count.current } : null);
  }, []);

  useEffect(
    () =>
      onMoments((cues) => {
        queue.current.push(...cues);
        if (!busy.current) next();
      }),
    [next],
  );

  useEffect(() => {
    if (!now) return;
    const t = setTimeout(() => setLeaving(true), holdFor(now.cue));
    return () => clearTimeout(t);
  }, [now]);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(next, OUT_MS);
    return () => clearTimeout(t);
  }, [leaving, next]);

  useEffect(() => {
    if (!watching) return;
    let stopped = false;
    const read = async () => {
      if (document.visibilityState !== "visible") return;
      const body = await fetch("/api/matchup", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!stopped) feedMatchup(body);
    };
    void read();
    const t = setInterval(() => void read(), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [watching]);

  if (!now) return null;
  const { cue, key } = now;
  const big = cue.kind === "td" || cue.mark >= 30;
  return (
    <div
      key={key}
      role="status"
      aria-live="assertive"
      className={[css.fx, big ? css.full : "", leaving ? css.out : ""].join(" ")}
      onClick={big ? () => setLeaving(true) : undefined}
    >
      <HoloDefs />
      {cue.kind === "td" ? <Touchdown cue={cue} /> : cue.mark < 30 ? <Banner cue={cue} /> : <Takeover cue={cue} />}
    </div>
  );
}

/** What /api/matchup carries that this needs. */
export interface MatchupReading {
  week: number;
  final?: boolean;
  home?: { id: string; name?: string | null; franchise: string };
  away?: { id: string; name?: string | null; franchise: string };
  mine?: boolean;
  watch?: Watched[];
}

const first = (s: { name?: string | null; franchise: string }) => s.name?.trim().split(/\s+/)[0] || s.franchise;

/** Hands a matchup response over. The same game read by two callers is one game. */
export function feedMatchup(body: MatchupReading | null) {
  if (!body?.home || !body.away || body.final) return;
  feedMoments(`${body.week}:${[body.home.id, body.away.id].sort().join(":")}`, body.watch, {
    home: { name: first(body.home), mine: !!body.mine },
    away: { name: first(body.away), mine: false },
  });
}

const whose = (cue: Cue) => (cue.owner.mine ? "Your player" : `for ${cue.owner.name}`);
const delay = (s: number): CSSProperties => ({ animationDelay: `${s}s` });

function Touchdown({ cue }: { cue: Extract<Cue, { kind: "td" }> }) {
  return (
    <>
      <div className={css.scrim} />
      {[css.left, css.right].map((side) => (
        <svg key={side} className={`${css.post} ${side}`} viewBox="0 0 100 420" preserveAspectRatio="xMidYMax meet" aria-hidden>
          <Holo x={18} y={400} w={64} h={300} className={css.grow} />
        </svg>
      ))}
      <div className={css.middle}>
        <div className={`${css.slab} ${cue.count > 1 ? css.many : ""}`}>
          <i />
          <b>{cue.count > 1 ? `${cue.count} TOUCHDOWNS` : "TOUCHDOWN"}</b>
        </div>
        <div className={css.name} style={{ marginTop: 16 }}>{cue.name}</div>
        <div className={css.note}>
          <b>{whose(cue)}</b>
        </div>
        <div className={css.note} style={delay(0.94)}>
          {HOW[cue.how]} <b>+{cue.gain.toFixed(1)}</b>
        </div>
      </div>
    </>
  );
}

/** The pylon filled to the number: fifty is all the way up. */
function Meter({ mark, w, h }: { mark: Mark; w: number; h: number }) {
  const most = MARKS[MARKS.length - 1];
  const y = h - 12;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <ellipse cx={w / 2} cy={y} rx={w * 0.7} ry={w * 0.2} fill="url(#po-ember)" />
      <g opacity=".4">
        <Holo x={w * 0.24} y={y - 6} w={w * 0.52} h={h - 34} ghost />
      </g>
      <Holo x={w * 0.24} y={y - 6} w={w * 0.52} h={(mark / most) * (h - 34)} className={css.fill} />
    </svg>
  );
}

function Banner({ cue }: { cue: Extract<Cue, { kind: "mark" }> }) {
  return (
    <div className={css.banner}>
      <Meter mark={cue.mark} w={64} h={86} />
      <div>
        <span className={css.word}>{WORD[cue.mark]}</span>
        <b>{cue.name}</b>
        <span>{whose(cue)}</span>
      </div>
      <span className={css.count}>{cue.mark}</span>
    </div>
  );
}

function Takeover({ cue }: { cue: Extract<Cue, { kind: "mark" }> }) {
  const mid = cue.mark < 40;
  return (
    <>
      <div className={css.scrim} />
      {mid ? null : <div className={css.beam} />}
      {cue.mark === 50 ? [0.95, 1.2, 1.45].map((d) => <div key={d} className={css.ring} style={delay(d)} />) : null}
      <div className={`${css.middle} ${css.take} ${mid ? css.mid : ""}`}>
        <Meter mark={cue.mark} w={150} h={260} />
        <div className={css.count}>{cue.mark}</div>
        <div className={css.word}>{WORD[cue.mark]}</div>
        <div className={css.name}>{cue.name}</div>
        <div className={css.note}>
          <b>{whose(cue)}</b>
        </div>
      </div>
      {cue.mark === 50 ? <div className={css.flash} /> : null}
    </>
  );
}
