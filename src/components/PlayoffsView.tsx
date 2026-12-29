"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { MARKS, type Mark } from "@/lib/big-moments";
import { play } from "@/lib/big-moment-cues";
import { kickoffLabel } from "@/lib/nfl-week";
import { pickRange, picksFor } from "@/lib/playoff-places";
import { chanceOf, favorite, modelOf, type Game, type Model, type PlayoffsData } from "@/lib/playoffs-model";
import { useLogos } from "@/lib/use-logos";
import { useRefreshable } from "@/lib/use-refresh";
import { Message, Ring, Screen, Tabs, YOU, ordinal } from "./ui";

const n1 = (v: number) => v.toFixed(1);
const other = (g: Game, id: string) => (g.home === id ? g.away : g.home);
const has = (g: Game, id: string) => g.home === id || g.away === id;
const boardHref = (g: Game, first: string) => `/lineup?home=${encodeURIComponent(first)}&week=${g.week}`;

type Bracket = "title" | "consolation" | "toilet";

/**
 * Home → Playoffs, there only in the playoffs: one bracket at a time, on one
 * screen, with what your own game is worth under it. Every game opens its
 * matchup. Live while games are on, off the same lineups Matchup draws.
 */
export default function PlayoffsView() {
  const logos = useLogos();
  const { data, error } = usePlayoffs();
  const model = useMemo(() => (data ? modelOf(data) : null), [data]);
  const [picked, setPicked] = useState<Bracket | null>(null);
  useTryMoment();

  if (!data) return error ? <Message>{error}</Message> : <Message busy />;
  if (!model) return <Message>The bracket is drawn when the regular season ends.</Message>;

  const mine = model.me ? last(model, model.me) : null;
  const yours: Bracket = !mine ? "title" : mine.bracket === "toilet" ? "toilet" : mine.bracket === "title" || (mine.forPlace ?? 9) <= 4 ? "title" : "consolation";
  const shown = picked ?? (model.stage === "final" || model.stage === "champion" ? "title" : yours);
  const props: Props = { model, crest: (id, size, style) => <Ring franchise={model.teams.get(id)?.franchise ?? ""} logo={logos[id] ?? null} size={size} {...style} /> };
  const next = data.now?.nfl?.[0];
  const status =
    model.stage === "champion" ? `${model.season} is over` : data.now?.live ? "Games are on" : !data.now?.started && next ? `Kicks off ${kickoffLabel(next.startsAt)}` : "Tap a game to open it";
  const name = (b: Bracket, text: string) => (
    <>
      {text}
      {yours === b && model.me ? <i role="img" aria-label=", your bracket" className="py-live" style={{ margin: "0 0 0 6px", verticalAlign: 2 }} /> : null}
    </>
  );

  return (
    <Screen least={610} label="Playoffs">
      <div className="py-head">
        <h1>Playoffs</h1>
        <span className="py-cut" style={{ marginRight: "auto" }}>
          {data.now?.live ? <i aria-hidden className="py-live" /> : null}
          {status}
        </span>
        <Link href="/standings" className="py-link" style={{ margin: "-12px -6px", padding: "12px 6px" }}>Standings ›</Link>
      </div>
      <Tabs label="Pick a bracket" options={[["title", name("title", "Title")], ["consolation", name("consolation", "Consolation")], ["toilet", name("toilet", "Toilet bowl")]] as const} value={shown} onChange={setPicked} />
      {shown === "toilet" ? <Toilet {...props} data={data} /> : <Climb {...props} bracket={shown} data={data} />}
      <Yours {...props} />
    </Screen>
  );
}

/** /api/playoffs, read again every minute and whenever the app comes back. */
export function usePlayoffs() {
  const [data, setData] = useState<PlayoffsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/playoffs", { cache: "no-store" });
      if (res.status === 401) return setError("Sign in to see the playoffs.");
      if (!res.ok) throw new Error(String(res.status));
      setData(await res.json());
      setError(null);
    } catch {
      setError("Could not load the playoffs. Pull down to try again.");
    }
  }, []);
  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);
  return { data, error };
}

/** /playoffs?try=td, or ?try=40: plays one, so it can be seen without waiting for a Sunday. */
function useTryMoment() {
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("try");
    if (!asked) return;
    const owner = { name: "", mine: true };
    const mark = MARKS.find((m) => String(m) === asked) as Mark | undefined;
    const name = "Your running back";
    const cue = asked === "td" ? { kind: "td" as const, name, gain: 6, count: 1, how: "score" as const, owner } : mark ? { kind: "mark" as const, name, mark, points: mark, owner } : null;
    if (!cue) return;
    // Once the page has settled: the layer that plays it mounts after this does.
    const t = setTimeout(() => play([cue]), 600);
    return () => clearTimeout(t);
  }, []);
}

interface Props {
  model: Model;
  crest: (id: string, size: number, style?: { you?: boolean; lit?: boolean }) => ReactNode;
}

const nameOf = (m: Model, id: string) => m.teams.get(id)?.name ?? "";
/** A team's latest game: the one that says where it can finish. */
const last = (m: Model, id: string) => m.games.filter((g) => has(g, id)).sort((a, b) => b.round - a.round)[0] ?? null;

/** How a game stands, in a few words. */
function standing(model: Model, g: Game): string {
  if (g.state === "pre") return "Not started";
  if (g.winner) return g.state === "final" ? `${nameOf(model, g.winner)} won` : `${nameOf(model, g.winner)} can’t be caught`;
  const f = favorite(g);
  return `${nameOf(model, f)} ${chanceOf(g, f).text} to win`;
}

/** Three weeks, left to right: the first round, the semifinals, and the game it was all for. */
function Climb({ model, crest, bracket, data }: Props & { bracket: "title" | "consolation"; data: PlayoffsData }) {
  const title = bracket === "title";
  const games = model.games.filter((g) => g.bracket === bracket);
  const semis = games.filter((g) => g.round === 2).sort((a, b) => seed(model, a) - seed(model, b));
  const first = games.filter((g) => g.round === 1);
  const forPlace = (p: number) => model.games.find((g) => g.forPlace === p && g.bracket !== "toilet") ?? null;
  const main = forPlace(title ? 1 : 5);
  const side = forPlace(title ? 3 : 7);
  const weeks = data.roundWeeks ?? [];
  const now = data.now?.week;
  const heads: [string, number][] = [["First round", 0], ["Semifinals", 37], [title ? "Final" : "5th place", 73]];

  const entrant = (id: string) => {
    const g = first.find((x) => has(x, id));
    const you = model.teams.get(id)?.mine;
    const row = (t: string, won: boolean, pts: string | null) => (
      <span key={t} style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 4, height: 28, color: model.teams.get(t)?.mine ? YOU : won ? "#fff" : "var(--text-dim)", fontWeight: won ? 600 : 400 }}>
        <span style={{ flex: "none", width: 15, textAlign: "center", fontSize: 13, fontWeight: 700, fontStretch: "75%", color: "var(--accent-link)" }}>{model.teams.get(t)?.seed}</span>
        <span className="py-cut" style={{ flex: 1, fontStretch: "76%" }}>{nameOf(model, t)}</span>
        {pts != null ? <span style={{ fontStretch: "78%" }}>{pts}</span> : title ? <span style={{ padding: "0 5px", borderRadius: 3, border: "1px solid #ffe14a", color: "#ffe14a", fontSize: 13, lineHeight: "17px", fontWeight: 600, fontStretch: "80%" }}>Bye</span> : <span style={{ fontSize: 12, fontWeight: 400, fontStretch: "66%", color: "var(--text-dim)" }}>from title</span>}
      </span>
    );
    const line = { borderBottom: `2px solid ${you ? "#ff8a3d" : "#8fd0ff"}`, filter: `drop-shadow(0 0 4px ${you ? "#ff8a3d" : "#8fd0ff"})` };
    if (!g) return <div key={id} style={line}>{row(id, true, null)}</div>;
    const lost = other(g, id);
    return (
      <Link key={id} href={boardHref(g, id)} aria-label={`Week ${g.week}, ${nameOf(model, id)} beat ${nameOf(model, lost)} ${n1(g.points[id])} to ${n1(g.points[lost])}`} style={{ ...line, display: "block", color: "inherit" }}>
        {row(lost, false, n1(g.points[lost]))}
        {row(id, true, n1(g.points[id]))}
      </Link>
    );
  };
  const box = { display: "flex", flexDirection: "column", justifyContent: "center", borderRadius: 6, padding: "7px 8px", color: "var(--text)", background: "linear-gradient(165deg, #1f5c69, #123e49)", boxShadow: "inset 0 0 0 1px #4f8794" } as const;
  const semi = (g: Game) => (
    <Link href={boardHref(g, g.leader)} aria-label={`Week ${g.week}, ${nameOf(model, g.home)} against ${nameOf(model, g.away)}. ${standing(model, g)}`} style={box}>
      {[g.leader, g.trailer].map((id, i) => (
        <span key={id} style={{ minWidth: 0, height: 28, display: "flex", alignItems: "center", gap: 6, fontSize: 15, fontWeight: i ? 400 : 600, color: model.teams.get(id)?.mine ? YOU : i ? "var(--text-dim)" : "#fff" }}>
          {crest(id, 22, { you: model.teams.get(id)?.mine })}
          <span className="py-cut" style={{ flex: 1, fontStretch: "74%" }}>{nameOf(model, id)}</span>
          {g.state === "pre" ? null : <span style={{ fontStretch: "80%" }}>{n1(g.points[id])}</span>}
        </span>
      ))}
      <span className="py-cut" style={{ marginTop: 2, fontSize: 13, lineHeight: "17px", fontStretch: "80%", color: "var(--text-3)" }}>{standing(model, g)}</span>
    </Link>
  );
  const ends = main ? [main.home, main.away].sort((a, b) => half(semis, a) - half(semis, b)) : [];
  const finalist = (i: number) => {
    const id = ends[i] ?? null;
    const g = semis[i];
    const lead = !id && g ? g.leader : null;
    const who = id ?? lead;
    if (!who) return <span style={{ color: "var(--text-dim)" }}>To come</span>;
    const out = main?.state === "final" && main.winner !== id;
    return (
      <span style={{ minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", lineHeight: "17px", fontStretch: "84%", opacity: out ? 0.62 : 1 }}>
        {crest(who, 48, { you: !!id && title, lit: !!id && !title })}
        <b style={{ marginTop: 4, fontWeight: 600, color: model.teams.get(who)?.mine ? YOU : id ? "#fff" : "var(--text-dim)" }}>{nameOf(model, who)}</b>
        {id && main && main.state !== "pre" ? <span style={{ fontSize: 22, lineHeight: "24px", fontWeight: main.leader === id ? 600 : 400, color: main.leader === id ? "#fff" : "var(--text-3)" }}>{n1(main.points[id])}</span> : <span style={{ fontSize: 13, color: "var(--text-3)" }}>{id ? "is in" : "if it holds"}</span>}
      </span>
    );
  };
  // Not a two-semifinal bracket: every game, a round at a time.
  if (semis.length > 2 || (!semis.length && first.length !== 2)) return <Listed model={model} crest={crest} games={games} />;

  const lanes = [0, 1].map((i) => semis[i] ?? null);
  const champion = title ? model.champion : null;
  return (
    <>
      <div style={{ flex: 1, minHeight: 330, maxHeight: 430, marginTop: 12, display: "flex", flexDirection: "column" }}>
        <div style={{ position: "relative", flex: "none", height: 38 }}>
          {heads.map(([t, left], i) => (
            <span key={t} style={{ position: "absolute", left: `${left}%`, lineHeight: "18px", whiteSpace: "nowrap" }}>
              <b style={{ fontWeight: 700, color: weeks[i] === now ? "#fff" : "var(--text-3)" }}>Week {weeks[i] ?? "–"}</b>
              <br />
              <span style={{ fontSize: 13, color: "var(--text-dim)" }}>{t}</span>
            </span>
          ))}
        </div>
        <div style={{ position: "relative", flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "31fr 38fr 31fr", gridTemplateRows: "1fr 1fr", columnGap: 12, alignItems: "center" }}>
          {title ? <Pylon /> : null}
          {lanes.map((g, i) => (
            <Lane key={i}>
              <div style={{ minWidth: 0, display: "grid", gap: 6 }}>{g ? [g.home, g.away].sort((a, b) => (model.teams.get(a)?.seed ?? 0) - (model.teams.get(b)?.seed ?? 0)).map(entrant) : first[i] ? semi(first[i]) : null}</div>
              {g ? semi(g) : <div style={{ ...box, minHeight: 80, color: "var(--text-dim)" }}>To be decided</div>}
              <div style={{ minWidth: 0, justifySelf: title ? "start" : "center", paddingLeft: title ? 2 : 0 }}>
                {main ? <Link href={boardHref(main, ends[i])} aria-label={`Week ${main.week}, ${nameOf(model, main.home)} against ${nameOf(model, main.away)}. ${standing(model, main)}`} style={{ color: "inherit" }}>{finalist(i)}</Link> : finalist(i)}
              </div>
            </Lane>
          ))}
        </div>
      </div>
      {champion ? <p className="py-key" style={{ flex: "none", marginTop: 6, fontSize: 19, lineHeight: "24px" }}>{model.teams.get(champion)?.mine ? "You are" : `${nameOf(model, champion)} is`} the {model.season} champion</p> : main && main.state !== "pre" ? <p style={{ flex: "none", marginTop: 4, color: "var(--text-3)" }}>{standing(model, main)}</p> : null}
      <Placement model={model} crest={crest} g={side} place={title ? 3 : 7} week={weeks[2] ?? null} />
    </>
  );
}

const seed = (m: Model, g: Game) => Math.min(m.teams.get(g.home)?.seed ?? 99, m.teams.get(g.away)?.seed ?? 99);
const half = (semis: Game[], id: string) => Math.max(0, semis.findIndex((g) => has(g, id)));
const Lane = ({ children }: { children: ReactNode }) => <>{children}</>;

/** The pylon the title bracket climbs to, standing at the right of the final. */
function Pylon() {
  return (
    <svg aria-hidden viewBox="303 66 64 240" preserveAspectRatio="xMaxYMid meet" fill="none" style={{ position: "absolute", right: 0, top: 0, width: "17%", height: "100%", overflow: "visible", pointerEvents: "none" }}>
      <defs>
        <radialGradient id="pyE"><stop stopColor="#F58A44" stopOpacity=".5" /><stop offset="1" stopColor="#F58A44" stopOpacity="0" /></radialGradient>
        <linearGradient id="pyL" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#FFB46A" stopOpacity=".62" /><stop offset="1" stopColor="#FFB46A" stopOpacity=".2" /></linearGradient>
        <linearGradient id="pyR" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#F58A44" stopOpacity=".92" /><stop offset="1" stopColor="#F58A44" stopOpacity=".34" /></linearGradient>
      </defs>
      <ellipse cx="335" cy="200" rx="66" ry="130" fill="url(#pyE)" />
      <ellipse cx="335" cy="292" rx="60" ry="17" fill="url(#pyE)" />
      <g stroke="#FFB46A" strokeWidth="1.3" strokeLinejoin="round">
        <polygon points="312,88 335,100.4 335,294.4 312,282" fill="url(#pyL)" />
        <polygon points="335,100.4 358,88 358,282 335,294.4" fill="url(#pyR)" />
        <polygon points="335,75.6 358,88 335,100.4 312,88" fill="#FFD9B3" />
        <path d="M335 100.4V294.4" stroke="#FFE2C4" strokeWidth="2.2" />
      </g>
    </svg>
  );
}

/** The game under the bracket: for 3rd, or for 7th. */
function Placement({ model, crest, g, place, week }: Props & { g: Game | null; place: number; week: number | null }) {
  const body = (
    <>
      <span style={{ lineHeight: "15px", fontSize: 13, color: "var(--text-dim)" }}>
        <span style={{ display: "block", fontSize: 28, lineHeight: "30px", fontWeight: 300, fontStretch: "80%", color: "#fff" }}>{ordinal(place)}</span>
        {week ? `Week ${week}` : ""}
      </span>
      {g ? (
        [g.home, g.away].map((id, i) => [
          i ? <span key="v" style={{ color: "var(--text-dim)" }}>v</span> : null,
          <span key={id} style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 8 }}>
            {crest(id, 36, { you: model.teams.get(id)?.mine, lit: g.winner === id })}
            <span style={{ minWidth: 0, lineHeight: "18px", whiteSpace: "nowrap", fontStretch: "82%" }}>
              <b style={{ fontWeight: 600, color: model.teams.get(id)?.mine ? YOU : "#fff" }}>{nameOf(model, id)}</b>
              {g.state === "pre" ? null : <><br /><span style={{ fontSize: 16, fontWeight: g.leader === id ? 600 : 400, color: g.leader === id ? "#fff" : "var(--text-3)" }}>{n1(g.points[id])}</span></>}
            </span>
          </span>,
        ])
      ) : (
        <span style={{ color: "var(--text-dim)" }}>The semifinal losers play for it</span>
      )}
    </>
  );
  const style = { flex: "none", marginTop: 8, height: 66, boxSizing: "border-box", padding: "0 12px", borderRadius: 6, color: "var(--text)", background: "linear-gradient(165deg, #174955, #0f3742)", boxShadow: "inset 0 0 0 1px #3e7483", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } as const;
  return g ? <Link href={boardHref(g, g.home)} aria-label={`For ${ordinal(place)}, ${nameOf(model, g.home)} against ${nameOf(model, g.away)}. ${standing(model, g)}`} style={style}>{body}</Link> : <div style={style}>{body}</div>;
}

/** A bracket of some other size, as its games. */
function Listed({ model, crest, games }: Props & { games: Game[] }) {
  if (!games.length) return <p style={{ margin: "auto", color: "var(--text-3)" }}>No games drawn yet.</p>;
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", marginTop: 8 }}>
      {games.sort((a, b) => b.week - a.week).map((g) => (
        <Placement key={g.id} model={model} crest={crest} g={g} place={g.forPlace ?? 1} week={g.week} />
      ))}
    </div>
  );
}

/** One game over two weeks, for last. */
function Toilet({ model, crest, data }: Props & { data: PlayoffsData }) {
  const g = model.games.find((x) => x.bracket === "toilet");
  const t = data.toilet;
  if (!g || !t) return <p style={{ margin: "auto", color: "var(--text-3)", textAlign: "center" }}>The bottom two play over the last two weeks. The loser finishes last.</p>;
  const total = (id: string) => g.points[id];
  const gap = Math.abs(total(g.home) - total(g.away));
  const byWeek = t.byWeek ?? [];
  const owner = (id: string) => model.firstOwner(id);
  const yours = [g.home, g.away].filter((id) => model.me && owner(id) === model.me);
  const cell = { textAlign: "right", padding: "10px 0", borderBottom: "1px solid #24525e" } as const;
  return (
    <div style={{ flex: 1, minHeight: 330, marginTop: 18, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center" }}>
        {[g.home, g.away].map((id, i) => {
          const ahead = g.leader === id && gap > 0;
          return [
            i ? <span key="mid" style={{ gridColumn: 2, gridRow: 1, textAlign: "center", lineHeight: 1.3, color: "var(--text-3)" }}>{g.state === "final" ? standing(model, g) : gap ? <>{nameOf(model, g.leader)} leads<br />by {gap.toFixed(2)}</> : "Level"}</span> : null,
            <div key={id} style={{ gridColumn: i ? 3 : 1, gridRow: 1, display: "flex", flexDirection: "column", alignItems: i ? "flex-end" : "flex-start", gap: 4 }}>
              {crest(id, 62, { you: model.teams.get(id)?.mine })}
              <b style={{ fontSize: 16, fontWeight: 600, color: model.teams.get(id)?.mine ? YOU : "#fff" }}>{nameOf(model, id)}</b>
              <span style={{ fontSize: 42, lineHeight: 1, fontWeight: ahead ? 600 : 400, fontStretch: "78%", color: ahead ? "#fff" : "var(--text-dim)" }}>{total(id).toFixed(2)}</span>
            </div>,
          ];
        })}
      </div>
      <table style={{ width: "100%", marginTop: 22, borderCollapse: "collapse", fontSize: 15 }}>
        <thead>
          <tr style={{ fontSize: 13, color: "var(--text-dim)", borderBottom: "2px solid #3e7483" }}>
            <th scope="col" style={{ textAlign: "left", fontWeight: 400, padding: "0 0 6px" }}>Two weeks, one total</th>
            {t.weeks.map((w) => <th key={w} scope="col" style={{ textAlign: "right", fontWeight: 400, padding: "0 0 6px" }}>Week {w}</th>)}
            <th scope="col" style={{ textAlign: "right", fontWeight: 400, padding: "0 0 6px" }}>Total</th>
          </tr>
        </thead>
        <tbody>
          {([["home", g.home], ["away", g.away]] as const).map(([side, id]) => (
            <tr key={id}>
              <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 600 }}>{nameOf(model, id)}</th>
              {t.weeks.map((w) => {
                const x = byWeek.find((b) => b.week === w);
                const on = x && (x.final || x.live);
                return <td key={w} style={{ ...cell, color: on ? "#fff" : "var(--text-dim)" }}>{on ? x[side].toFixed(2) : "To come"}</td>;
              })}
              <td style={{ ...cell, fontWeight: 700 }}>{total(id).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ marginTop: 16, lineHeight: "20px" }}>
        The loser finishes last and picks first in the rookie draft.
        {yours.length === 1 ? ` You own ${yours[0] === model.me ? "your own" : `${nameOf(model, yours[0])}’s`} first, so that pick is yours if ${yours[0] === model.me ? "you lose" : "he loses"}.` : yours.length === 2 ? " You own both their firsts, so the first two picks are yours." : ""}
      </p>
      <Link href={boardHref(g, g.home)} style={{ marginTop: "auto", minHeight: 46, display: "grid", placeItems: "center", border: "1.5px solid #5f97a1", color: "var(--text)", fontWeight: 600, fontStretch: "88%" }}>Open this matchup</Link>
    </div>
  );
}

/** What your own game is worth: the place, and the pick that comes with it. */
function Yours({ model }: Props) {
  const me = model.me;
  if (!me) return null;
  const g = last(model, me);
  const places = model.places(me);
  if (!places) return null;
  const owner = model.firstOwner(me);
  const pick = (p: number[]) => {
    const text = pickRange(picksFor(p, model.total)).replace("No. ", "pick ");
    return owner === me ? `Your ${model.season + 1} first: ${text}` : `${nameOf(model, owner)} gets your first: ${text}`;
  };
  if (!g || g.winner || places.length < 2) {
    return (
      <section style={{ flex: "none", marginTop: 12 }}>
        <h2 className="py-key" style={{ fontSize: 19, lineHeight: "24px" }}>{places.length === 1 ? (places[0] === 1 ? "You won it all" : `You finish ${ordinal(places[0])}`) : "You’re into the next round"}</h2>
        <p style={{ color: "var(--text-3)" }}>{pick(places)}</p>
      </section>
    );
  }
  const cut = places.length / 2;
  const what = (p: number[]) => (p.length === 1 ? (p[0] === 1 ? "You’re the champion" : `You finish ${ordinal(p[0])}`) : p[0] === 1 && p.length === 2 ? "You play for the title" : p.length === 2 ? `You play for ${ordinal(p[0])}` : `You finish ${ordinal(p[0])} to ${ordinal(p[p.length - 1])}`);
  return (
    <section style={{ flex: "none", marginTop: 12 }}>
      <h2 className="py-key" style={{ fontSize: 19, lineHeight: "24px" }}>
        <Link href="/lineup" style={{ color: "inherit" }}>Your game against {nameOf(model, other(g, me))} ›</Link>
      </h2>
      <div style={{ marginTop: 6, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10, lineHeight: "18px" }}>
        {([["If you win", places.slice(0, cut), true], ["If you lose", places.slice(cut), false]] as const).map(([t, p, win]) => (
          <div key={t} style={{ minWidth: 0, padding: "6px 11px 8px", borderRadius: 6, background: win ? "rgba(255,138,61,.13)" : "rgba(143,208,255,.07)", boxShadow: `inset 0 0 0 1px ${win ? "#ff8a3d" : "#3e7483"}` }}>
            <span style={{ fontSize: 13, color: win ? "#ffb78a" : "var(--text-dim)" }}>{t}</span>
            <br />
            <b className="py-cut" style={{ display: "block", fontSize: 16, fontWeight: 600, fontStretch: "88%" }}>{what([...p])}</b>
            <span className="py-cut" style={{ display: "block", color: "var(--text-3)", fontStretch: "74%" }}>{pick([...p])}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
