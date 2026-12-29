"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import type { MatchupRow, SideEntry } from "@/lib/matchup";
import { useRefreshable } from "@/lib/use-refresh";
import { openPlayer } from "@/lib/player-sheet";
import { gameFor, shortStatus, useNflGames } from "@/lib/use-nfl-games";
import { healthOf, useHealthReport } from "@/lib/use-player-health";
import { fanfare } from "@/lib/retro";
import { biggestJump, fanfareText } from "@/lib/retro-cues";
import { viceBanner } from "@/lib/vice";
import { feedMatchup } from "./BigMomentLayer";
import { usePlayoffMode } from "./PlayoffMode";
import { vicePlay, vicePlayText, type ViceReading as Reading } from "@/lib/vice-cues";
import DuesNotice from "./DuesNotice";
import { Face, Message, Screen, lastName, ordinal, personOf, shortCode } from "./ui";
import { shortLine } from "@/lib/short-line";
import { leadPath } from "@/lib/lead-path";
import type { HomeGame } from "@/lib/home-types";

interface Side {
  id: string;
  name?: string;
  franchise: string;
  total: number;
  projected?: number;
  yetToPlay?: number;
  inPlay?: number;
  record?: { w: number; l: number; t: number };
}

interface Board {
  week: number;
  home: Side;
  away: Side;
  rows: MatchupRow[];
  live: boolean;
  started: boolean;
  final: boolean;
  mine?: boolean;
  winProbability?: number | null;
  stage?: { bracket: string; round: number; forPlace: number | null } | null;
  need?: { name: string; points: number; best: number; side: "home" | "away" } | null;
}

/** How long a scoring play's "+3.1" chip and row glow stay. */
const FLASH_MS = 2_400;

/**
 * Home → Matchup: one game on one screen. The two scores, who is likelier to
 * win, then both best-ball lineups with the lead drawn down the field between
 * them, slot by slot: it leans to whoever has more so far, and ends on the
 * margin. Under it, what is still to be decided, and every other game this week.
 *
 * When a player scores between two readings his row warms and a "+3.1" shows.
 *
 * ?home=, ?week= and ?opponent= name any other pairing.
 */
export default function MatchupView() {
  return (
    <Suspense
      fallback={
        <Message busy />
      }
    >
      <Switch />
    </Suspense>
  );
}

/** This week's head to head. The season has its own sub-tab now; an old ?view=season link goes there. */
function Switch() {
  const season = useSearchParams().get("view") === "season";
  const router = useRouter();
  useEffect(() => {
    if (season) router.replace("/schedule");
  }, [season, router]);
  return season ? null : <View />;
}

function View() {
  const params = useSearchParams();
  const asHome = params.get("home") ?? "";
  const asWeek = params.get("week") ?? "";
  const opponent = params.get("opponent") ?? "";
  const { games } = useNflGames();

  const [board, setBoard] = useState<Board | null>(null);
  const [bye, setBye] = useState<number | null>(null);
  const [postseason, setPostseason] = useState<{ kind: string; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<Record<string, { d: number; until: number }>>({});
  const last = useRef<{ key: string; pts: Map<string, number> } | null>(null);
  const lastMine = useRef<{ key: string; readings: Reading[] } | null>(null);
  const playoffs = usePlayoffMode();

  // Scoring plays between two readings: every player on either side whose
  // points went up gets a chip, and — for the reader's own players in
  // sixteen-bit mode — a big enough one gets the touchdown fanfare.
  const notice = useCallback((next: Board) => {
    const key = `${next.week}:${next.home.id}:${next.away.id}`;
    const pts = new Map<string, number>();
    for (const r of next.rows) for (const e of [r.home, r.away]) if (e) pts.set(e.name, e.points);
    const before = last.current?.key === key ? last.current.pts : null;
    last.current = { key, pts };
    if (before && next.live) {
      const now = Date.now();
      const gained: Record<string, { d: number; until: number }> = {};
      for (const [name, p] of pts) {
        const was = before.get(name);
        if (was != null && p - was > 0.05) gained[name] = { d: p - was, until: now + FLASH_MS };
      }
      if (Object.keys(gained).length) setFlash((f) => ({ ...f, ...gained }));
    }

    // In the playoffs a touchdown is BigMomentLayer's to play, for either side
    // and in any skin, so the skins' own cues stand down.
    if (playoffs) feedMatchup(next);
    else if (next.mine) {
      const readings: Reading[] = next.rows.flatMap((row) =>
        row.home
          ? [{ name: row.home.name, points: row.home.points, live: row.home.live, statLine: row.home.statLine ?? "" }]
          : [],
      );
      const prior = lastMine.current?.key === key ? lastMine.current.readings : null;
      lastMine.current = { key, readings };
      const jump = next.live ? biggestJump(prior, readings) : null;
      if (jump) fanfare(fanfareText(jump));
      // The Vice skin's TOUCHDOWN or Big Play, read off the stat line so a
      // touchdown pass is a touchdown. Both cues are no-ops when their skin is off.
      const play = next.live ? vicePlay(prior, readings) : null;
      if (play) viceBanner(play.kind, vicePlayText(play));
    }
  }, [playoffs]);

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (asHome) q.set("home", asHome);
      if (asWeek) q.set("week", asWeek);
      if (opponent) q.set("opponent", opponent);
      const res = await fetch(`/api/matchup${q.size ? `?${q}` : ""}`, { cache: "no-store" });
      if (res.status === 401) return setError("Sign in to see your matchup.");
      if (res.status === 503) {
        const body = await res.json().catch(() => ({}));
        return setError(body.error ?? "The league database is not configured yet.");
      }
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      // A bye answers 200 without two sides, because there are not two sides.
      if (!body?.home || !body?.away) {
        setBye(body?.week ?? 0);
        setPostseason(body?.postseason ?? null);
        setBoard(null);
        setError(null);
        return;
      }
      setBye(null);
      // Before the first kickoff the totals are projections. They have a line
      // of their own; a score is only ever what has been scored.
      if (!body.started && !body.final) body.home.total = body.away.total = 0;
      notice(body);
      setBoard(body);
      setError(null);
    } catch {
      setError("Could not load this week's matchup.");
    }
  }, [asHome, asWeek, opponent, notice]);

  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  // Let expired chips go.
  useEffect(() => {
    const live = Object.values(flash).filter((f) => f.until > Date.now());
    if (!live.length) return;
    const next = Math.min(...live.map((f) => f.until)) - Date.now() + 30;
    const t = setTimeout(() => {
      const now = Date.now();
      setFlash((f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v.until > now)));
    }, next);
    return () => clearTimeout(t);
  }, [flash]);

  if (error && !board) return <Message>{error}</Message>;
  if (bye != null) {
    return (
      <Screen>
        <DuesNotice />
        <div role="status" style={{ margin: "auto", maxWidth: 300, textAlign: "center" }}>
          <h1 style={{ fontSize: 26, fontWeight: 600 }}>{postseason?.kind === "champion" ? "You won it all" : `No game in Week ${bye}`}</h1>
          <p style={{ marginTop: 6, fontSize: 16, lineHeight: "23px", color: "var(--text-3)" }}>{postseason?.message ?? "You have a bye this week."}</p>
          <Link href={playoffs || postseason ? "/playoffs" : "/standings"} className="py-link" style={{ display: "inline-block", padding: "14px 10px", fontSize: 16 }}>
            {playoffs || postseason ? "See the bracket" : "See the standings"}
          </Link>
        </div>
        <Picker current={null} week={bye} />
      </Screen>
    );
  }
  if (!board) return <Message busy />;

  const { home, away } = board;
  const lead = home.total - away.total;
  const prob = board.winProbability;
  const chance = prob == null ? null : prob > 0.995 ? "99%+" : prob < 0.005 ? "<1%" : `${Math.round(prob * 100)}%`;
  const big = (on: boolean): React.CSSProperties => ({ fontSize: on ? 64 : 42, lineHeight: "54px", fontWeight: on ? 600 : 400, fontStretch: "78%" });
  const nfl = games.some((g) => g.state === "in");

  return (
    <Screen least={590} label={`Week ${board.week} matchup`}>
      <DuesNotice />
      <div className="py-head" style={{ minHeight: 18 }}>
        <h1 style={{ fontSize: 14, lineHeight: "18px", fontWeight: 400, color: "var(--text-dim)" }}>
          Week {board.week}
          {stageName(board.stage)}
        </h1>
        <Link href="/games" className="py-link" style={{ margin: "-12px -6px", padding: "12px 6px", color: nfl ? "#ffb46a" : undefined }}>
          {nfl ? <><i aria-hidden className="py-live" />GameCast</> : "NFL games ›"}
        </Link>
      </div>
      <div style={{ flex: "none", display: "flex", alignItems: "baseline", justifyContent: "space-between", height: 54 }}>
        <span className="py-score" data-behind={lead < 0 || undefined} style={{ ...big(lead >= 0), color: "#ff9a52", textShadow: lead >= 0 ? "0 0 22px rgba(255,138,61,.42)" : undefined }}>{home.total.toFixed(2)}</span>
        <span className="py-score" data-behind={lead > 0 || undefined} style={{ ...big(lead <= 0), color: "#8fd0ff", textShadow: lead <= 0 ? "0 0 22px rgba(107,190,255,.42)" : undefined }}>{away.total.toFixed(2)}</span>
      </div>
      <div style={{ flex: "none", display: "flex", justifyContent: "space-between", gap: 14, fontWeight: 500, fontStretch: "84%", lineHeight: "17px", whiteSpace: "nowrap" }}>
        {[home, away].map((t, i) => (
          <Link key={t.id} href={i === 0 && board.mine ? "/my-team" : `/team/${t.id}`} className="py-cut" style={{ margin: "-10px 0", padding: "10px 0", color: i ? "var(--text-3)" : "var(--text)" }}>
            {t.franchise}
          </Link>
        ))}
      </div>
      <div style={{ flex: "none", height: 20, marginTop: 2 }}>
        <div style={{ display: "flex", justifyContent: "space-between", lineHeight: "15px", fontSize: 13, fontStretch: "80%", whiteSpace: "nowrap" }}>
          <span style={{ color: "#ff9a52" }}>
            {board.final ? (lead > 0 ? "Won" : lead < 0 ? "Lost" : "Tied") : `${chance ? `${chance} to win, ` : ""}projected ${(home.projected ?? 0).toFixed(1)}`}
          </span>
          <span style={{ color: "#8fd0ff" }}>{board.final ? (lead < 0 ? "Won" : lead > 0 ? "Lost" : "Tied") : `projected ${(away.projected ?? 0).toFixed(1)}`}</span>
        </div>
        <div role="img" aria-label={chance ? `${home.franchise} have a ${chance} chance to win` : "Final"} style={{ marginTop: 2, height: 3, display: "flex", gap: 2 }}>
          <span style={{ width: `${Math.min(98, Math.max(2, (prob ?? (lead >= 0 ? 1 : 0)) * 100))}%`, background: "#ff8a3d", boxShadow: "0 0 7px rgba(255,138,61,.8)", transition: "width .8s ease" }} />
          <span style={{ flex: 1, background: "#6bbeff" }} />
        </div>
      </div>

      <Field board={board} flash={flash} games={games} />
      <Decider board={board} lead={lead} mine={!!board.mine} />
      <Picker current={[home.id, away.id]} week={board.week} />
    </Screen>
  );
}

function stageName(stage: Board["stage"]): string {
  if (!stage) return "";
  if (stage.bracket === "toilet") return ", toilet bowl";
  if (stage.forPlace === 1) return ", title game";
  if (stage.forPlace) return `, ${ordinal(stage.forPlace)} place game`;
  if (stage.bracket === "title") return stage.round === 1 ? ", first round" : ", title semi";
  return stage.round === 1 ? ", consolation" : ", consolation semi";
}

type Games = ReturnType<typeof useNflGames>["games"];

/** Both lineups, and the lead running down the field between them. */
function Field({ board, flash, games }: { board: Board; flash: Record<string, { d: number; until: number }>; games: Games }) {
  const report = useHealthReport();
  const rows = board.rows;
  const { line, end } = leadPath(rows.map((r) => [r.home && played(r.home, board) ? r.home.points : 0, r.away && played(r.away, board) ? r.away.points : 0]));
  const lead = board.home.total - board.away.total;
  const n = rows.length || 1;
  return (
    <div style={{ position: "relative", flex: 1, minHeight: n * 32 + 24, marginTop: 4, paddingBottom: 24, boxSizing: "border-box" }}>
      <svg
        role="img"
        aria-label={`Running lead, slot by slot. ${lead === 0 ? "Level" : `${(lead > 0 ? board.home : board.away).franchise} lead by ${Math.abs(lead).toFixed(2)}`}.`}
        viewBox="-36 0 72 100"
        preserveAspectRatio="none"
        style={{ position: "absolute", left: "calc(50% - 36px)", top: 0, width: 72, height: "calc(100% - 24px)", overflow: "visible" }}
      >
        <defs>
          <clipPath id="mu-l"><rect x="-60" y="0" width="60" height="100" /></clipPath>
          <clipPath id="mu-r"><rect x="0" y="0" width="60" height="100" /></clipPath>
        </defs>
        {rows.map((_, i) => {
          const [y, z] = [(i * 100) / n, ((i + 1) * 100) / n];
          const w = (v: number) => 22 + v / 10;
          return <path key={i} d={`M${-w(y)} ${y}H${w(y)}L${w(z)} ${z}H${-w(z)}Z`} fill={i % 2 ? "#124550" : "#16505b"} />;
        })}
        <path d="M-22 0L-32 100H32L22 0Z" fill="none" stroke="#5f97a1" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        <path d={`${line}L0 100L0 0Z`} fill="#ff8a3d" clipPath="url(#mu-l)" style={{ filter: "drop-shadow(0 0 5px rgba(255,138,61,.6))" }} />
        <path d={`${line}L0 100L0 0Z`} fill="#6bbeff" clipPath="url(#mu-r)" style={{ filter: "drop-shadow(0 0 5px rgba(107,190,255,.6))" }} />
        <path d="M0 0V100" stroke="#f2fafa" strokeOpacity=".55" vectorEffect="non-scaling-stroke" />
        <path d={line} fill="none" stroke="#f2fafa" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span aria-hidden style={{ position: "absolute", left: `calc(50% + ${end}px - 7px)`, bottom: 17, width: 14, height: 14, boxSizing: "border-box", borderRadius: "50%", background: "#f2fafa", border: "2px solid var(--bg)", boxShadow: "0 0 7px rgba(255,255,255,.7)" }} />
      <b aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: -3, textAlign: "center", fontSize: 19, lineHeight: "20px" }}>
        {lead === 0 ? "Level" : `+${Math.abs(lead).toFixed(2)}`}
      </b>
      <div style={{ position: "relative", height: "100%", display: "grid", gridTemplateRows: `repeat(${n}, minmax(0, 1fr))` }}>
        {rows.map((r, i) => {
          const [a, b] = [r.home?.points ?? 0, r.away?.points ?? 0];
          const cell = (e: SideEntry | null, other: number, side: "a" | "b") => (
            <Cell entry={e} slot={r.slot} side={side} up={!!e && played(e, board) && e.points >= other} gain={e ? (flash[e.name]?.d ?? null) : null} games={games} board={board} out={e ? ["out", "ir", "suspended"].includes(String(healthOf(report, e.name)?.status ?? "")) : false} />
          );
          return (
            <div key={`${r.slot}:${i}`} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 72px minmax(0,1fr)", alignItems: "center" }}>
              {cell(r.home, b, "a")}
              <span />
              {cell(r.away, a, "b")}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Whether his number is something he has scored, rather than what he might. */
const played = (e: SideEntry, board: Board) => board.final || (e.game ? e.game.state !== "pre" : board.started && (e.live || e.points !== 0));

function Cell({ entry: e, slot, side, up, gain, games, board, out }: { entry: SideEntry | null; slot: string; side: "a" | "b"; up: boolean; gain: number | null; games: Games; board: Board; out: boolean }) {
  const left = side === "a";
  if (!e) {
    return <span style={{ color: "var(--text-off)", textAlign: left ? "left" : "right", fontStretch: "80%", padding: "0 4px" }}>No {slot}</span>;
  }
  const on = played(e, board);
  const g = gameFor(games, e.team);
  const live = e.game?.state === "in";
  const at = e.game ? `${e.game.away ? "@" : "v"} ${e.game.opponent}` : "";
  const when = () => {
    const d = new Date(e.game!.startsAt);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).replace(" AM", "").replace(" PM", "");
  };
  const game = !e.game ? (board.final ? "" : e.team ? "Bye" : "") : live ? `${at} ${g?.state === "in" ? shortStatus(g.statusDetail) : ""}` : e.game.state === "post" ? `${at} F` : `${at} ${when()}`;
  // Before his game, what he is expected to score. Out means nothing at all.
  const pts = on ? e.points.toFixed(1) : out ? "Out" : e.projected > 0 ? e.projected.toFixed(1) : "–";
  const name = (
    <span style={{ display: "flex", alignItems: "baseline", gap: 4, minWidth: 0, flexDirection: left ? "row" : "row-reverse" }}>
      <span className="py-cut" style={{ fontStretch: "66%" }}>{lastName(e.name)}</span>
      <span style={{ fontSize: 12, fontStretch: "72%", fontWeight: 400, color: "var(--text-dim)" }}>{/^FLEX/i.test(slot) ? "Flex" : e.position}</span>
    </span>
  );
  const score = (
    <span style={{ fontStretch: "84%", fontWeight: on ? 600 : 400, color: on ? undefined : "var(--text-dim)" }} title={on ? undefined : "Projected"}>
      {pts}
    </span>
  );
  const status = <span style={{ flex: "none", color: live ? "#ffb46a" : "var(--text-faint)" }}>{live ? <i aria-hidden className="py-live" /> : null}{game}</span>;
  const line = <span className="py-cut py-stat">{on ? shortLine(e.statLine, e.position) : out ? "Projected 0.0" : "projected"}</span>;
  return (
    <button
      type="button"
      className="py-bare"
      onClick={() => openPlayer(e.name)}
      aria-label={`${e.name}, ${on ? `${e.points.toFixed(1)} points` : `projected ${out ? 0 : e.projected.toFixed(1)}`}`}
      style={{ position: "relative", height: "100%", minHeight: 32, width: "100%", display: "flex", flexDirection: left ? "row" : "row-reverse", alignItems: "center", gap: 6, whiteSpace: "nowrap", borderRadius: 4, padding: left ? "0 4px 0 0" : "0 0 0 4px", transition: "background-color .6s ease", background: gain ? (left ? "rgba(255,138,61,.38)" : "rgba(143,208,255,.34)") : undefined }}
    >
      <Face name={e.name} size={27} />
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 4, lineHeight: "17px", fontWeight: 500, color: up ? "#fff" : "var(--text-dim)" }}>
          {left ? <>{name}{score}</> : <>{score}{name}</>}
        </span>
        <span style={{ display: "flex", justifyContent: "space-between", gap: 4, lineHeight: "14px", fontSize: 12, fontStretch: "62%", color: "var(--text-3)" }}>
          {left ? <>{status}{line}</> : <>{line}{status}</>}
        </span>
      </span>
      {gain ? (
        <b className="py-gain" style={{ background: left ? "#ff8a3d" : "#8fd0ff", ...(left ? { right: 2 } : { left: 2 }) }}>
          +{gain.toFixed(1)}
        </b>
      ) : null}
    </button>
  );
}

/** What the game still turns on, in a sentence. */
function Decider({ board, lead, mine }: { board: Board; lead: number; mine: boolean }) {
  const { home, away, need } = board;
  const gap = Math.abs(lead).toFixed(2);
  const [us, them] = [mine ? "You" : personOf(home), personOf(away)];
  const left = (s: Side) => (s.yetToPlay ?? 0) + (s.inPlay ?? 0);
  const count = (k: number) => (k === 0 ? "nobody" : k === 1 ? "one player" : `${k} players`);
  let title: string;
  let note: string;
  if (board.final) {
    title = lead === 0 ? "It ended level" : `${lead > 0 ? us : them} won by ${gap}`;
    note = `Week ${board.week} is final.`;
  } else if (!board.started) {
    const edge = (home.projected ?? 0) - (away.projected ?? 0);
    title = Math.abs(edge) < 0.05 ? "Projected dead level" : `${edge > 0 ? (mine ? "You’re" : `${us} is`) : `${them} is`} projected to win by ${Math.abs(edge).toFixed(1)}`;
    note = "Best ball: your highest scores fill the lineup by themselves.";
  } else if (need) {
    const yours = need.side === "home";
    title = `${lastName(need.name)} needs ${need.points.toFixed(2)} ${mine ? (yours ? "to win it for you" : "to beat you") : `for ${yours ? us : them}`}`;
    const others = left(yours ? away : home);
    note = others ? `${yours ? them : us} still ${yours || !mine ? "has" : "have"} ${count(others)} to play.` : `${yours ? them : us} ${yours || !mine ? "has" : "have"} nobody left.`;
  } else {
    title = lead === 0 ? "Dead level" : `${lead > 0 ? us : them} lead${lead > 0 && mine ? "" : "s"} by ${gap}`;
    note = `${us} ${mine ? "have" : "has"} ${count(left(home))} still to play. ${them} has ${count(left(away))}.`;
  }
  const max = need ? Math.max(need.best, need.points) * 1.15 : 0;
  const x = need ? (need.points / max) * 100 : 0;
  return (
    <section aria-live="polite" style={{ flex: "none", marginTop: 4, minHeight: need ? 84 : 48 }}>
      <h2 className="py-key py-cut" style={{ fontSize: 21, lineHeight: "26px", fontStretch: "88%" }}>{title}</h2>
      <p className="py-cut" style={{ lineHeight: "19px", fontStretch: "92%" }}>{note}</p>
      {need && need.best > 0 ? (
        <div role="img" aria-label={`His best this season is ${need.best.toFixed(1)}. He needs ${need.points.toFixed(2)}.`} style={{ position: "relative", marginTop: 8, height: 6, background: "#1b4a56", fontSize: 13, lineHeight: 1 }}>
          <div style={{ position: "absolute", inset: 0, right: "auto", width: `${(need.best / max) * 100}%`, background: "#8fd0ff" }} />
          <div style={{ position: "absolute", left: `${x}%`, top: -5, width: 3, height: 16, background: "#ffe14a" }} />
          <span style={{ position: "absolute", left: 0, right: 0, top: 13, display: "flex", justifyContent: "space-between", color: "var(--text-3)" }}>
            <span>Season best {need.best.toFixed(1)}</span>
            <span style={{ color: "#ffe14a", fontWeight: 600 }}>Needs {need.points.toFixed(2)}</span>
          </span>
        </div>
      ) : null}
    </section>
  );
}

/** Every game this week along the bottom; a tap puts it on the field. */
function Picker({ current, week }: { current: [string, string] | null; week: number }) {
  const router = useRouter();
  const [all, setAll] = useState<{ week: number | null; games: HomeGame[] }>({ week: null, games: [] });
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/home", { cache: "no-store" });
      if (!res.ok) return;
      const body = await res.json();
      const zero = (g: HomeGame): HomeGame => (body.started || g.final ? g : { ...g, home: { ...g.home, total: 0 }, away: { ...g.away, total: 0 } });
      setAll({ week: body.week ?? null, games: (body.games ?? []).map(zero) });
    } catch {
      // The game on the field is still there.
    }
  }, []);
  useRefreshable(load);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  // Another week's game: the way back is where this week's games would be.
  if (all.week != null && all.week !== week) {
    return (
      <Link href="/lineup" className="py-link" style={{ flex: "none", height: 52, display: "grid", placeItems: "center", borderTop: "1px solid #24525e" }}>
        Back to this week
      </Link>
    );
  }
  if (!all.games.length) return <div style={{ flex: "none", height: 52 }} />;
  const people = all.games.flatMap((g) => [personOf(g.home), personOf(g.away)]);
  const list = [...all.games].sort((x, y) => Number(y.mine) - Number(x.mine));
  return (
    <div role="group" aria-label="Pick a matchup" style={{ flex: "none", marginTop: 4, display: "grid", gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))`, columnGap: list.length > 5 ? 8 : 16 }}>
      {list.map((g) => {
        const on = !!current && current.includes(g.home.id) && current.includes(g.away.id);
        const row = (t: HomeGame["home"], quiet: boolean) => (
          <span style={{ display: "flex", justifyContent: "space-between", gap: 4, fontWeight: quiet ? 400 : 600, color: quiet ? "var(--text-faint)" : undefined }}>
            <span>{shortCode(personOf(t), people)}</span>
            <span>{t.total.toFixed(1)}</span>
          </span>
        );
        return (
          <button
            key={`${g.home.id}:${g.away.id}`}
            type="button"
            className="py-bare"
            aria-pressed={on}
            aria-label={`${g.home.franchise} ${g.home.total.toFixed(1)}, ${g.away.franchise} ${g.away.total.toFixed(1)}`}
            onClick={() => router.replace(g.mine ? "/lineup" : `/lineup?home=${g.home.id}&opponent=${g.away.id}`, { scroll: false })}
            style={{ minHeight: 48, borderTop: `3px solid ${on ? "#ff8a3d" : "#24525e"}`, boxShadow: on ? "0 -9px 9px -8px rgba(255,138,61,.7)" : undefined, color: on ? "#fff" : "var(--text-dim)", fontSize: 13, fontStretch: "62%", lineHeight: "18px", display: "flex", flexDirection: "column", justifyContent: "center" }}
          >
            {row(g.home, g.home.total < g.away.total)}
            {row(g.away, g.away.total <= g.home.total)}
          </button>
        );
      })}
    </div>
  );
}
