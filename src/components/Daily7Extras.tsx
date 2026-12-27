"use client";

import { useEffect, useState } from "react";
import { dateOf, nextGameAt, themeOf } from "@/lib/daily7";
import type { Summary } from "@/lib/daily7-history";
import s from "./Daily7.module.css";

const clock = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(total / 3600)}:${two(Math.floor(total / 60) % 60)}:${two(total % 60)}`;
};

/** How long until the next pool, and then the way into it. */
export function NextGame({ day, onPlay }: { day: number; onPlay: () => void }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const at = nextGameAt();
    const timer = setInterval(() => setLeft(at - Date.now()), 250);
    return () => clearInterval(timer);
  }, [day]);
  return (
    <div className={`${s.panel} ${s.next}`}>
      <div><small>Tomorrow&rsquo;s theme</small><b>{themeOf(day + 1)}</b></div>
      {left != null && left <= 0
        ? <button type="button" className={s.quiet} onClick={onPlay}>Play it now</button>
        : <div><small>Next game in</small><b className={s.clock}>{left == null ? "\u00A0" : clock(left)}</b></div>}
    </div>
  );
}

/** What this browser has played so far. */
export function Stats({ of }: { of: Summary }) {
  const scored = of.recent.filter((r) => r.score != null);
  return (
    <div className={`${s.panel} ${s.stats}`}>
      <dl>
        <div><dt>Played</dt><dd>{of.played}</dd></div>
        <div><dt>Streak</dt><dd>{of.streak}</dd></div>
        <div><dt>Longest</dt><dd>{of.longest}</dd></div>
        <div><dt>Average</dt><dd>{of.average ?? "–"}</dd></div>
        <div><dt>Best</dt><dd>{of.best ?? "–"}</dd></div>
      </dl>
      {scored.length ? (
        <>
          <ol className={s.bars} aria-label="Your scores over the last two weeks">
            {of.recent.map(({ day, score }, i) => (
              <li key={day} style={i ? undefined : { gridColumnStart: 15 - of.recent.length }} aria-label={`${dateOf(day, "short")}: ${score ?? "not played"}`}>
                {score == null ? null : <><span>{score}</span><i style={{ height: `${Math.max(3, score * 0.44)}px` }} /></>}
              </li>
            ))}
          </ol>
          <p><span>Last two weeks</span><span>Today</span></p>
        </>
      ) : null}
    </div>
  );
}
