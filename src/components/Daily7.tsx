"use client";

import { Fragment, createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  CALENDAR, FIT_POINTS, LABEL, SLOTS, SPOT, SQUARE, PICKS, bestLineup, boardFor, challengeCode, clubColor, dailySeed, dateOf,
  dayNumber, dealFor, defenseName, fieldOf, fitCount, fits, gradesOf, inHall, lastName, nameParts, offenseName, openPositions, plural,
  poolFrom, readChallenge, record, replay, rowsFor, scoreFrom, seasonOf, shareText, slotFor, slotsOf, standing, themeOf,
  totalOf, validPicks, wants, worth,
  type Coach, type Lineup, type Player, type Position, type Run,
} from "@/lib/daily7";
import { faceOf, sized, type Faces } from "@/lib/daily7-faces";
import { readHistory, readQuick, record as remember, saveQuick, streakTo, summarize, withDay } from "@/lib/daily7-history";
import type { CoachRow, PlayerRow } from "@/data/daily7-data";
import type { Refresh } from "@/data/daily7-season";
import { NextGame, Stats } from "./Daily7Extras";
import Headshot from "./Headshot";
import Portrait from "./Daily7Portrait";
import s from "./Daily7.module.css";

/**
 * Daily 7's: a head coach, then six players, one shot a day.
 *
 * The rules are in lib/daily7.ts. This holds the picks and draws whatever they
 * say: a run is only ever a list of which card was taken, so a reload rebuilds
 * the same lineup from the same seven numbers. Nobody signs in to play, so the
 * picks and the streak are kept in this browser and nowhere else. No rating is
 * shown until the last pick is in; the wrap-up reveals them one man at a time.
 *
 * A link can carry somebody else's picks for a day (?c=). That day is dealt
 * again, and once this browser has finished it the two lineups are compared. A
 * day that has gone by can be played this way, but does not count for anything.
 */

type Card = Coach | Player;
interface Game {
  /** "past" is a day gone by, opened from somebody's challenge. */
  mode: "daily" | "practice" | "past";
  day: number;
  seed: string;
  theme: string;
  picks: number[];
  started: boolean;
  seen: boolean;
  /** The challenger's picks for the same day. */
  rival?: number[];
}

const FacesContext = createContext<Faces>({});
const useFace = (x: Card) => faceOf(x, useContext(FacesContext));

/** Numbered, because picks are card positions: a new way of dealing makes old ones mean other men. */
const KEY = "pylon:daily7:2";
const POS_COLOR: Record<Position | "HC", string> = {
  HC: "var(--ap-a300)", QB: "var(--pos-qb)", RB: "var(--pos-rb)", WR: "var(--pos-wr)", TE: "var(--pos-te)",
  FR: "var(--pos-k)", DB: "var(--pos-dst)",
};
const posOf = (x: Card) => (x.kind === "coach" ? "HC" : x.pos);
const ROWS = ["HC", ...SLOTS] as const;
type Row = (typeof ROWS)[number];
const SPOT_COLOR: Record<Row, string> = {
  HC: POS_COLOR.HC, QB: POS_COLOR.QB, RB: POS_COLOR.RB, WT: POS_COLOR.WR, FX: POS_COLOR.TE, FR: POS_COLOR.FR, DB: POS_COLOR.DB,
};
/** The lineup by spot. */
const spotted = (coach: Coach | null, players: Player[]): Partial<Record<Row, Card>> => ({
  ...(coach ? { HC: coach } : {}),
  ...Object.fromEntries(slotsOf(players).map((slot, i) => [slot, players[i]])),
});
const vars = (v: Record<string, string | number>) => v as CSSProperties;
const lit = (x: Card) => ({ "--tc": clubColor(x.team), "--pc": POS_COLOR[posOf(x)] });
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function saved(day: number): Pick<Game, "picks" | "started" | "seen"> {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (was?.day === day && validPicks(was.picks)) {
      return { picks: was.picks, started: Boolean(was.started) || was.picks.length > 0, seen: Boolean(was.seen) };
    }
  } catch {
    // Storage off, or something else's value under the key. Start the day over.
  }
  return { picks: [], started: false, seen: false };
}
const today = (): Game => {
  const day = dayNumber();
  return { mode: "daily", day, seed: dailySeed(day), theme: themeOf(day), ...saved(day) };
};
const practice = (theme: string): Game => ({
  mode: "practice", day: dayNumber(), seed: `p${Math.random()}`, theme, picks: [], started: false, seen: false,
});

/** The game a visit starts on: today's, unless the link carries a challenge for a day gone by. */
function opening(): Game {
  const now = today();
  const sent = readChallenge(new URLSearchParams(window.location.search).get("c"));
  if (!sent || sent.day > now.day) return now;
  const mine = sent.day === now.day ? now.picks : (readHistory().results[sent.day]?.picks ?? []);
  // Somebody following their own link has nobody to beat.
  if (mine.join() === sent.picks.join()) return now;
  if (sent.day === now.day) return { ...now, rival: sent.picks };
  const done = mine.length === PICKS && validPicks(mine);
  return {
    mode: "past", day: sent.day, seed: dailySeed(sent.day), theme: themeOf(sent.day),
    picks: done ? mine : [], started: done, seen: done, rival: sent.picks,
  };
}

/** His photograph if there is one that loads, and otherwise a portrait in his number. */
function Photo({ x, plain, small, large }: { x: Card; /** For the wrap-up, where it fills the stage. */ large?: boolean; /** Skip the photograph, for cards rolling past. */ plain?: boolean; /** A round one, for the lineup and the results. */ small?: boolean }) {
  const src = sized(useFace(x), small ? 200 : large ? 1200 : 600);
  const [broken, setBroken] = useState("");
  return (
    <span className={small ? s.face : s.photo} style={small ? vars(lit(x)) : undefined}>
      {src && src !== broken && !plain
        ? <Headshot name={x.name} photo={src} loading="lazy" onError={() => setBroken(src)} />
        : <Portrait coach={x.kind === "coach"} number={x.kind === "player" && !small ? x.jersey : undefined} />}
    </span>
  );
}

function CardButton({ x, coach, flex, picked, onPick, state }: {
  /** He would line up at Flex, his own spot being taken. */
  flex?: boolean; x: Card; coach: Coach | null; picked: boolean; onPick?: () => void; state?: "rolling" | "landed";
}) {
  /** The portrait wears his number, so only a photograph needs it in the corner. */
  const src = useFace(x);
  const [first, last] = nameParts(x.name);
  const match = x.kind === "player" && coach != null && fits(coach, x);
  return (
    <button
      type="button"
      className={[s.card, x.kind === "player" && inHall(x) ? s.hall : "", state ? s[state] : ""].join(" ")}
      style={vars({ ...lit(x), "--w": Math.max(last.length, 5) })}
      aria-pressed={picked}
      disabled={!onPick}
      onClick={onPick}
    >
      <Photo x={x} plain={state === "rolling"} />
      {x.kind === "player" ? (
        <>
          <span className={s.chip}>{LABEL[x.pos]}{flex ? " Flex" : ""}</span>
          <span className={s.jersey}>{inHall(x) ? "HOF" : (src && x.jersey) || ""}</span>
        </>
      ) : null}
      <span className={s.text}>
        <span className={s.first}>{first}</span>
        <span className={s.last}>{last}</span>
        {state === "rolling" ? null : x.kind === "coach" ? (
          <>
            <span>{record(x)}</span>
            <span>{plural(x.playoffWins, "playoff win")}</span>
            <span>{plural(x.titles, "title")}</span>
            <span className={s.hot}>{offenseName(x)}</span>
            <span className={s.hot}>{defenseName(x)}</span>
          </>
        ) : (
          <>
            <span>{seasonOf(x)}</span>
            <span className={match ? s.hot : undefined}>{x.style}{match ? ` +${FIT_POINTS}` : ""}</span>
          </>
        )}
      </span>
    </button>
  );
}

/** The seven spots. Initials until a rating has been revealed. */
function Slots({ run, shown, fresh }: { run: Run; shown: Row[] | "all"; fresh?: Row | null }) {
  const at = spotted(run.coach, run.players);
  return (
    <ol className={s.slots} aria-label="Your lineup">
      {ROWS.map((p) => {
        const x = at[p] ?? null;
        const match = x?.kind === "player" && run.coach != null && fits(run.coach, x);
        const open = shown === "all" || shown.includes(p);
        return (
          <li key={p} className={[match ? s.fit : "", fresh === p ? s.fresh : ""].join(" ")} style={vars({ "--pc": SPOT_COLOR[p], "--l": x ? lastName(x.name).length : 8 })}>
            <span className={s.key}>{SPOT[p]}</span>
            {x ? (
              <>
                {open ? <span className={s.big}>{x.kind === "coach" ? x.overall : x.rating}</span> : <Photo x={x} small />}
                <span className={s.who}>{lastName(x.name)}</span>
              </>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Read once, before the first spin of a day. */
function HowToPlay() {
  return (
    <div className={`${s.hero} ${s.intro}`}>
      <p>Seven spins. Build the best lineup you can.</p>
      <dl>
        <dt>Coach</dt><dd>Your first spin offers six head coaches. His scheme decides which players fit.</dd>
        <dt>Players</dt><dd>Six more spins, six cards each. Take one a spin to fill QB, RB, WR/TE, Flex, front seven and DB.</dd>
        <dt>Flex</dt><dd>One more RB, WR or TE. He goes here once his own spot is full.</dd>
        <dt>Season</dt><dd>Players are rated on the one season shown, not their career. Watch for stars in a down year.</dd>
        <dt>Fit</dt><dd>A player whose style matches the scheme is worth {FIT_POINTS} extra points.</dd>
        <dt>Score</dt><dd>Ratings stay hidden until your seventh pick. Then you get a score: 0 is today&rsquo;s worst possible lineup, 100 is the best.</dd>
      </dl>
    </div>
  );
}

/** The wrap-up: each rating in turn, then the coach and what his scheme was worth. */
function Reveal({ run, coaches, theme, offerQuick, onDone }: {
  run: Run; coaches: Coach[]; theme: React.ReactNode; onDone: () => void;
  /** Let them shorten it, once they have sat through a few. */
  offerQuick: boolean;
}) {
  const coach = run.coach as Coach;
  const order = useMemo<Card[]>(() => [...run.players, coach], [run, coach]);
  const matched = useMemo(() => run.players.filter((x) => fits(coach, x)), [run, coach]);
  const [at, setAt] = useState(0);
  const [value, setValue] = useState(0);
  const [settled, setSettled] = useState(false);
  const [sum, setSum] = useState(0);
  const [bonus, setBonus] = useState(0);
  const skip = useRef<() => void>(() => {});
  const done = useRef(onDone);
  const [quick, setQuick] = useState(() => offerQuick && readQuick());
  const pace = useRef(quick);
  useEffect(() => { pace.current = quick; }, [quick]);
  useEffect(() => { done.current = onDone; }, [onDone]);

  useEffect(() => {
    let live = true;
    let fast = false;
    const at = (full: number, short: number) => (pace.current ? short : full);
    const pause = (ms: number) => new Promise<void>((go) => {
      const t = setTimeout(go, ms);
      skip.current = () => { clearTimeout(t); fast = true; go(); };
    });
    const climb = (set: (n: number) => void, from: number, to: number, ms: number) => new Promise<void>((go) => {
      const t0 = performance.now();
      skip.current = () => { fast = true; };
      const step = () => {
        if (!live) return go();
        const q = fast ? 1 : Math.min(1, (performance.now() - t0) / ms);
        set(Math.round(from + (to - from) * (1 - (1 - q) ** 3)));
        if (q < 1) setTimeout(step, 16); else go();
      };
      step();
    });
    (async () => {
      let total = 0;
      for (const [i, x] of order.entries()) {
        fast = false;
        const points = x.kind === "coach" ? x.overall : x.rating;
        await pause(at(560, 180));
        if (!live) return;
        await climb(setValue, 0, points, at(620, 260));
        if (!live) return;
        setSettled(true);
        await climb(setSum, total, total + points, at(300, 160));
        total += points;
        if (x.kind === "coach") {
          await pause(fast ? 0 : at(900, 250));
          for (let n = 1; n <= matched.length && live; n++) {
            fast = false;
            setBonus(n);
            await climb(setSum, total, total + FIT_POINTS, at(260, 120));
            total += FIT_POINTS;
            await pause(at(650, 260));
          }
        }
        fast = false;
        // Long enough to read the stat line and the note.
        await pause(at(3000, 1000));
        if (!live) return;
        if (i < order.length - 1) { setSettled(false); setValue(0); setAt(i + 1); }
      }
      done.current();
    })();
    return () => { live = false; };
  }, [order, matched]);

  const x = order[at];
  const [first, last] = nameParts(x.name);
  const board: Card[] = x.kind === "coach" ? coaches : run.boards[at].cards;
  const value0 = (c: Card) => (c.kind === "coach" ? c.overall : worth(c, coach));
  const top = board.reduce((a, b) => (value0(b) > value0(a) ? b : a));
  const isTop = value0(x) === value0(top);
  const rows: Row[] = [...slotsOf(run.players), "HC"];
  const shown = rows.slice(0, settled ? at + 1 : at);
  return (
    <>
      <div className={s.hero}>
        {theme}
        <div className={s.sum}><div><span className={s.big}>{sum}</span>points</div><div>Scheme fits<b>{matched.length} / 6</b></div></div>
        <Slots run={run} shown={shown} fresh={x.kind === "coach" && bonus ? rows[order.indexOf(matched[bonus - 1])] : settled ? rows[at] : null} />
      </div>
      <button type="button" className={`${s.panel} ${s.stage}`} onClick={() => skip.current()} aria-label="Next player">
        <span className={s.segments}>{rows.map((r, i) => <i key={r} className={i <= at ? s.done : undefined} />)}</span>
        <span key={at} className={s.scene} style={vars({ ...lit(x), "--w": Math.max(last.length, 6) })}>
          <Photo x={x} large />
          <span className={s.body} aria-live="polite">
            <span className={s.keys}>
              <b>{x.kind === "coach" ? "Coach" : LABEL[x.pos]}{rows[at] === "FX" ? " Flex" : ""}</b>
              {x.kind === "player" && inHall(x) ? <b style={{ color: "var(--ap-claim-text)" }}>Hall of Fame</b> : null}
              <span>{x.kind === "coach" ? record(x) : seasonOf(x)}</span>
            </span>
            <span className={s.first}>{first}</span>
            <span className={s.last}>{last}</span>
            <span className={s.numbers}>
              <span className={`${s.big} ${settled ? s.hit : ""}`}>{value}</span>
              <span className={s.notes}>
                <span>{x.kind === "coach" ? `${plural(x.playoffWins, "playoff win")}, ${plural(x.titles, "title").toLowerCase()}` : `${x.line}${x.season === 2026 ? " so far" : ""}`}</span>
                <span className={isTop ? s.hot : undefined}>{settled ? (isTop ? "Best pick on the board" : `${top.name} was worth ${value0(top)}`) : ""}</span>
                <span className={x.kind === "player" && x.peak ? s.warn : s.hot}>
                  {!settled ? "" : x.kind === "coach"
                    ? bonus ? `${lastName(matched[bonus - 1].name)} fits, +${FIT_POINTS}` : matched.length ? "" : "No scheme bonus"
                    : x.peak ? `Down year, peak ${x.peak}` : fits(coach, x) ? `Fits ${lastName(coach.name)}'s scheme` : ""}
                </span>
              </span>
            </span>
          </span>
        </span>
      </button>
      <div className={s.under}>
        <span>Tap for the next player</span>
        <span>
          {offerQuick ? <button type="button" className={s.quiet} onClick={() => { saveQuick(!quick); setQuick(!quick); }}>{quick ? "Slow down" : "Speed up"}</button> : null}
          <button type="button" className={s.quiet} onClick={onDone}>Skip to results</button>
        </span>
      </div>
    </>
  );
}

function Side({ x, line, other, right, tag }: { x: Card; line: Pick<Lineup, "coach" | "players">; other: number; right?: boolean; /** Say his position, when the spot takes several. */ tag: boolean }) {
  const points = x.kind === "coach" ? x.overall : worth(x, line.coach);
  const face = <Photo key="f" x={x} small />;
  const who = (
    <span key="w" className={s.who}>
      {x.name}
      <small>{x.kind === "coach" ? `${fitCount(x, line.players)} of 6 fit` : `${seasonOf(x)}${tag ? ` ${x.pos}` : ""}`}{x.kind === "player" && fits(line.coach, x) ? <span className={s.hot}> +{FIT_POINTS} fit</span> : null}</small>
    </span>
  );
  const number = <span key="n" className={`${s.big} ${points < other ? s.low : ""}`}>{points}</span>;
  return <div className={`${s.side} ${right ? s.right : ""}`}>{right ? [number, who, face] : [face, who, number]}</div>;
}

/** Two finished lineups, spot by spot. */
function Versus({ mine, theirs, name }: { mine: Pick<Lineup, "coach" | "players">; theirs: Pick<Lineup, "coach" | "players">; name: string }) {
  const [a, b] = [mine, theirs].map((l) => spotted(l.coach, l.players));
  const points = (x: Card, l: Pick<Lineup, "coach">) => (x.kind === "coach" ? x.overall : worth(x, l.coach));
  return (
    <div className={s.panel}>
      <div className={s.versus}><span>Your seven</span><span /><span>{name}</span></div>
      {ROWS.map((p) => {
        const [x, y] = [a[p] as Card, b[p] as Card];
        const tag = p === "WT" || p === "FX";
        return (
          <div key={p} className={s.versus} style={vars({ "--pc": SPOT_COLOR[p] })}>
            <Side tag={tag} x={x} line={mine} other={points(y, theirs)} />
            <span className={s.key}>{SPOT[p]}</span>
            <Side tag={tag} x={y} line={theirs} other={points(x, mine)} right />
          </div>
        );
      })}
    </div>
  );
}

/** Calls back every 75ms with how many of the six cards have landed, until all have. */
function roll(show: (landed: number) => void) {
  const t0 = performance.now();
  const timer = setInterval(() => {
    const landed = Math.max(0, Math.floor((performance.now() - t0 - 370) / 150));
    if (landed >= 6) clearInterval(timer);
    show(Math.min(6, landed));
  }, 75);
  show(0);
  return timer;
}

export default function Daily7() {
  const [data, setData] = useState<{ players: PlayerRow[]; coaches: CoachRow[]; refreshes: Refresh[] } | null>(null);
  const [faces, setFaces] = useState<Faces>({});
  const [game, setGame] = useState<Game | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState(-1);
  const [fresh, setFresh] = useState<Row | null>(null);
  /** While a board is spinning: how many cards have landed, and what is rolling past the rest. */
  const [reel, setReel] = useState<{ landed: number; passing: Card[] } | null>(null);
  const [copied, setCopied] = useState("");
  /** Which lineup the results are held up against, when there is a challenger. */
  const [against, setAgainst] = useState<"them" | "best">("them");
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  // The cards are most of a megabyte, so they come after the page rather than with it.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [{ PLAYERS, COACHES }, { REFRESHES }, own] = await Promise.all([
          import("@/data/daily7-data"), import("@/data/daily7-season"), import("@/data/daily7-headshots.json"),
        ]);
        const start = opening();
        if (!live) return;
        setFaces((sheet) => ({ ...(own.default as Faces), ...sheet }));
        setData({ players: PLAYERS, coaches: COACHES, refreshes: REFRESHES });
        setGame(start);
      } catch {
        if (live) setFailed(true);
      }
    })();
    // The commissioner's sheet goes over the top whenever it answers. The game
    // does not wait for it.
    fetch("/api/daily7/photos")
      .then((res) => (res.ok ? res.json() : null))
      .then((got: { photos?: Faces } | null) => { if (live && got?.photos) setFaces((had) => ({ ...had, ...got.photos })); })
      .catch(() => {});
    return () => { live = false; clearInterval(timer.current); };
  }, []);

  useEffect(() => {
    if (game?.mode !== "daily") return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ day: game.day, picks: game.picks, started: game.started, seen: game.seen }));
    } catch {
      // Not saved. The run is still on the screen in front of them.
    }
  }, [game]);

  const day = game?.day;
  const pool = useMemo(() => (data && day ? poolFrom(rowsFor(day, data.players, data.refreshes), data.coaches) : null), [data, day]);
  const deal = useMemo(() => (pool && game ? dealFor(pool, game.seed, game.theme, game.mode === "practice" ? undefined : game.day) : null), [pool, game?.seed, game?.theme]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = useMemo(() => (deal && game ? replay(deal, game.picks) : null), [deal, game]);
  const best = useMemo(() => (deal ? bestLineup(deal) : null), [deal]);
  const field = useMemo(() => (deal ? fieldOf(deal) : null), [deal]);

  const finished = game?.picks.length === PICKS;
  const total = finished && run?.coach ? totalOf(run.coach, run.players) : 0;
  const score = finished && field ? scoreFrom(total, field) : 0;
  useEffect(() => {
    if (finished && game?.mode === "daily") remember(game.day, { score, picks: game.picks });
  }, [finished, score, game]);

  if (failed) return <div className={s.wrap}>The player list did not load. Refresh the page to try again.</div>;
  if (!game || !deal || !run || !best || !field) return <div className={s.wrap} style={{ color: "var(--text-dim)" }}>Loading…</div>;

  const daily = game.mode === "daily";
  const { coach, players } = run;
  const filled = slotsOf(players);
  const next = coach && !finished ? boardFor(deal, filled) : null;
  const board: Card[] = finished ? [] : (next?.cards ?? deal.coaches);

  /** Roll the board that these picks lead to. */
  const spin = (picks: number[]) => {
    if (still()) return;
    const at = replay(deal, picks);
    const cards: Card[] = at.coach ? boardFor(deal, slotsOf(at.players)).cards : deal.coaches;
    // Only men who could really be on this board roll past.
    const passers: Card[] = at.coach
      ? Object.values(deal.cards).flat(2).filter((x) => cards.some((c) => posOf(c) === x.pos))
      : deal.coaches;
    clearInterval(timer.current);
    timer.current = roll((landed) => {
      setReel(landed < 6 ? { landed, passing: cards.map(() => passers[Math.floor(Math.random() * passers.length)]) } : null);
    });
  };
  const begin = (to: Game) => { clearInterval(timer.current); setReel(null); setPicked(-1); setFresh(null); setCopied(""); setGame(to); window.scrollTo(0, 0); };
  /** Out of a challenge and into the day's own game, for a reload as well. */
  const playToday = () => { window.history.replaceState(null, "", window.location.pathname); begin(today()); };
  const act = () => {
    if (!game.started) { setGame({ ...game, started: true }); spin([]); return; }
    if (picked < 0) return;
    const picks = [...game.picks, picked];
    const x = board[picked];
    setFresh(x.kind === "coach" ? "HC" : slotFor(x.pos, filled));
    setPicked(-1);
    setGame({ ...game, picks, seen: picks.length === PICKS && still() });
    if (picks.length < PICKS) spin(picks); else window.scrollTo(0, 0);
  };

  const theme = (
    <div className={s.theme}><span>{game.mode === "practice" ? "Practice round" : `Day ${game.day}, ${dateOf(game.day)}`}</span><b>{game.theme}</b></div>
  );
  const before = readHistory();
  if (finished && !game.seen) {
    return (
      <FacesContext.Provider value={faces}><div className={s.wrap}>
        <Reveal run={run} coaches={deal.coaches} theme={theme} offerQuick={before.days.length >= 3} onDone={() => { setGame({ ...game, seen: true }); window.scrollTo(0, 0); }} />
      </div></FacesContext.Provider>
    );
  }

  const open = openPositions(filled);
  const left = SLOTS.length - filled.length;
  const spinNumber = game.picks.length + 1;
  const division = deal.divisions?.[game.picks.length];
  const history = finished && daily ? withDay(before, game.day, { score, picks: game.picks }) : before;
  const place = standing(total, field);
  const text = finished ? shareText({
    score, place, grades: gradesOf(run), theme: game.theme,
    ...(game.mode === "practice" ? {} : { day: game.day, code: challengeCode(game.day, game.picks) }),
    ...(daily ? { streak: streakTo(game.day, history.days) } : {}),
  }) : "";
  const them = game.rival ? replay(deal, game.rival) : null;
  const theirs = them?.coach ? { coach: them.coach, players: them.players, score: scoreFrom(totalOf(them.coach, them.players), field) } : null;
  // A phone has a share sheet with everybody's group chat in it. A laptop's is
  // no better than the clipboard, so it keeps the copy button.
  const sheet = typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;
  const share = async () => {
    try { await navigator.share({ text }); }
    catch (e) { if ((e as Error).name !== "AbortError") await copy(); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied("Copied, ready to paste"); }
    catch { setCopied("Select the text below"); }
  };

  return (
    <FacesContext.Provider value={faces}><div className={s.wrap}>
      <h1 className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}>Daily 7&rsquo;s</h1>
      {finished && coach ? (
        <>
          <div className={s.hero}>
            {theme}
            <div className={s.result}>
              <span className={s.big}>{score}<small>/100</small></span>
              <div>
                <h2>{place}</h2>
                <p>{total} points. {daily ? "Today" : "This pool"} ran from {field.worst} to {field.best}. {fitCount(coach, players)} of 6 players fit {lastName(coach.name)}&rsquo;s scheme.</p>
              </div>
              <div className={s.bar}><i style={{ width: `${score}%` }} /></div>
            </div>
            {theirs ? (
              <div className={s.duel}>
                <b>{score === theirs.score ? "You tied your challenger" : score > theirs.score ? `You won by ${score - theirs.score}` : `They won by ${theirs.score - score}`}</b>
                <span>You <strong>{score}</strong></span><span>Them <strong>{theirs.score}</strong></span>
              </div>
            ) : null}
          </div>
          <div className={s.acts}>
            {sheet ? <button type="button" className={s.go} onClick={share}>{theirs ? "Share your reply" : "Share your score"}</button> : null}
            <button type="button" className={sheet ? s.quiet : s.go} onClick={copy}>{copied || (theirs ? "Copy your reply" : "Copy score to text")}</button>
          </div>
          <div className={`${s.panel} ${s.share}`}>
            <p>{text}</p>
            <small>{SQUARE.both} scheme fit and best pick, {SQUARE.fit} scheme fit, {SQUARE.normal} normal pick</small>
          </div>
          {daily ? <NextGame day={game.day} onPlay={playToday} /> : null}

          <section className={s.section}>
            <h3 className={s.label}>
              <b>{theirs && against === "them" ? "You vs. them" : "You vs. best"}</b>
              {theirs ? (
                <button type="button" className={s.swap} onClick={() => setAgainst(against === "them" ? "best" : "them")}>{against === "them" ? "Show the best" : "Show theirs"}</button>
              ) : <span>{total === best.total ? "" : `${best.total - total} points short`}</span>}
            </h3>
            {theirs && against === "them"
              ? <Versus mine={{ coach, players }} theirs={theirs} name="Theirs" />
              : <Versus mine={{ coach, players }} theirs={best} name="Best" />}
          </section>

          {daily ? (
            <section className={s.section}>
              <h3 className={s.label}><b>Your stats</b></h3>
              <Stats of={summarize(history, game.day)} />
            </section>
          ) : null}
        </>
      ) : (
        <>
        <div className={s.hero}>
          {theme}
          <div className={s.sum}><div><span className={s.big}>{game.picks.length}</span>of 7 picked</div><div>Scheme fits<b>{coach ? fitCount(coach, players) : 0} / 6</b></div></div>
          <Slots run={run} shown={[]} fresh={fresh} />
        </div>
        {theirs && !game.started ? (
          <div className={`${s.panel} ${s.challenge}`}>
            <b>You&rsquo;ve been challenged</b>
            <p>Somebody finished {daily ? "today’s game" : `the ${dateOf(game.day)} game`} and sent you their lineup. You get the same cards. Finish yours to see who won.</p>
          </div>
        ) : null}
        <section className={s.game}>
          <h2 className={s.label}>
            <b>{!game.started ? "How to play" : `${!coach ? "Head coach" : next?.hall ? "Hall of Fame spin" : `Spin ${spinNumber}`}${division ? `, ${division}` : ""}`}</b>
            <span>{!game.started ? "" : !coach ? "Pick one of six" : left === 1 ? "Last spot" : `${left} spots left`}</span>
          </h2>
          <p className={s.sub}>
            {!game.started
              ? daily ? "One shot a day. Everyone gets the same coaches and players."
                : game.mode === "past" ? "This day has passed, so it does not count toward your streak."
                : "Random coaches and players. This one does not count toward your streak."
              : !coach ? "Similar resumes. Choose the scheme you want to build around."
              : <><span>{lastName(coach.name)} wants</span> {open.map((p) => <Fragment key={p}><span style={vars({ "--pc": POS_COLOR[p] })}><i>{LABEL[p]}</i> {wants(coach, p).toLowerCase()}</span> </Fragment>)}</>}
          </p>
          {!game.started ? <HowToPlay /> : (
          <div className={s.board}>
            {board.map((x, i) => {
                  const rolling = reel != null && i >= reel.landed;
                  return (
                    <CardButton
                      key={rolling ? `r${i}` : `${spinNumber}-${i}`}
                      x={rolling ? reel.passing[i] : x}
                      coach={coach}
                      flex={!rolling && x.kind === "player" && slotFor(x.pos, filled) === "FX"}
                      picked={!reel && picked === i}
                      onPick={reel ? undefined : () => setPicked(i)}
                      state={rolling ? "rolling" : reel ? "landed" : undefined}
                    />
                  );
                })}
          </div>
          )}
          <div className={s.act}>
            <button type="button" className={s.go} disabled={reel != null || (game.started && picked < 0)} onClick={act}>
              {!game.started ? "Spin for a coach" : reel ? "Spinning" : picked < 0 ? "Pick a card" : `Lock in ${board[picked].name}`}
            </button>
          </div>
        </section>
        </>
      )}

      <div className={s.meta}>
        {game.mode === "practice" ? (
          <select className={s.quiet} aria-label="Practice theme" value={game.theme} onChange={(e) => begin(practice(e.target.value))}>
            {[...new Set(CALENDAR)].map((t) => <option key={t}>{t}</option>)}
          </select>
        ) : null}
        {finished ? <button type="button" className={s.quiet} onClick={() => begin({ ...game, seen: false })}>Replay the reveal</button> : null}
        {game.mode === "practice" && finished ? <button type="button" className={s.quiet} onClick={() => begin(practice(game.theme))}>New practice round</button> : null}
        <button type="button" className={s.quiet} onClick={() => (daily ? begin(practice(game.theme)) : playToday())}>{daily ? "Practice" : "Today's game"}</button>
      </div>

      {!finished && !game.started && before.days.length ? (
        <details className={s.how}>
          <summary>Your stats</summary>
          <Stats of={summarize(before, dayNumber())} />
        </details>
      ) : null}
      <details className={s.how}>
        <summary>How scoring works</summary>
        <div className={s.panel}>
          <p>Everybody draws from the same pool each day. Which players come up next depends on the spots you still need, so two people who make the same picks see exactly the same cards. New pool at midnight Eastern.</p>
          <p>Your score is where your lineup falls between the worst one that day&rsquo;s cards allow, which is 0, and the best, which is 100. The comparison counts all 279,936 ways the day could be played.</p>
          <p>Each player is worth his rating for the season on the card, 66 to 99. His other years do not count, so a star in a bad year can score low.</p>
          <p>The coach is worth his overall, 66 to 99, from his record, playoff wins and titles. Each player whose style fits his scheme is worth {FIT_POINTS} more.</p>
          <p>Conference and division themes use today&rsquo;s alignment, by franchise. When a theme has enough Hall of Famers, two spins are theirs alone, at two positions at most.</p>
          <p>Ratings come from regular-season stats since 2000 (nflverse), measured against others at the position that year. Hall of Fame seasons before 2000 are set by hand, and schemes are a judgment call. Not affiliated with the NFL or its players.</p>
        </div>
      </details>
    </div></FacesContext.Provider>
  );
}
