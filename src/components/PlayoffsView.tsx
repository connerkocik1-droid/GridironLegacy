"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { POOL } from "@/data/league-data";
import { MARKS, type Mark } from "@/lib/big-moments";
import { play } from "@/lib/big-moment-cues";
import { kickoffLabel } from "@/lib/nfl-week";
import { pickRange as range, picksFor } from "@/lib/playoff-places";
import { chanceOf, favorite, modelOf, type Game, type Model, type PlayoffsData, type Team } from "@/lib/playoffs-model";
import { useLogos } from "@/lib/use-logos";
import { useRefreshable } from "@/lib/use-refresh";
import { Holo, HoloDefs } from "./PylonHolo";
import { AppView, GroupSkeleton, Note } from "./RowList";
import TeamCrest from "./TeamCrest";
import css from "./Playoffs.module.css";

const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const n1 = (v: number) => v.toFixed(1).replace("-", "−");
const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const list = (items: string[], word = "and") => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`);
const lastName = (name: string) =>
  name.endsWith(" D/ST") ? name.replace(" D/ST", "").split(" ").slice(-1)[0] : name.replace(/ (Jr\.|Sr\.|II|III|IV|V)$/, "").split(" ").slice(1).join(" ") || name;
/** "DET" → "Lions", off the defences in the pool. */
const CLUB = new Map(POOL.filter((p) => p.p === "D/ST").map((p) => [p.t, lastName(p.n)]));
const club = (abbr: string) => CLUB.get(abbr) ?? abbr;

/** "No. 6", kept on one line. */
const pickRange = (picks: number[]) => range(picks).replace("No. ", "No.\u00a0");

type Crest = (id: string, size: number) => ReactNode;

/**
 * The Playoffs page: the title bracket climbing to the pylon, what your own
 * game is worth, what is still open tonight and what each side needs, the
 * consolation and the toilet bowl, and where everybody finishes and picks.
 *
 * Only in the playoffs — the route sends everybody to Standings otherwise —
 * and live while games are on, off the same lineups Matchup draws.
 */
export default function PlayoffsView() {
  const logos = useLogos();
  const { data, error } = usePlayoffs();
  const model = useMemo(() => (data ? modelOf(data) : null), [data]);
  useTryMoment();

  if (!data || !model) {
    return (
      <AppView>
        {error ? <Note tag="PLAYOFFS" tone="warn">{error}</Note> : data ? <Note tag="PLAYOFFS">The bracket is drawn when the regular season ends.</Note> : <><GroupSkeleton rows={6} label={false} /><GroupSkeleton rows={5} /></>}
      </AppView>
    );
  }

  const crest: Crest = (id, size) => {
    const t = model.teams.get(id);
    return <TeamCrest franchise={t?.franchise ?? ""} logo={logos[id] ?? null} size={size} shape="box" />;
  };
  const props = { model, data, crest };
  const { stage } = model;
  const title = { first: "First round", semis: "Semifinals", final: "Title week", champion: "It’s over" }[stage];
  const lead = {
    first: "The top two rest. Everyone else plays to keep their season going.",
    semis: "Two games for a spot in the final, three more for everything else.",
    final: `Week ${data.now?.week ?? ""}. Every game decides a place, and every place is a draft pick.`,
    champion: `The ${model.season} season, start to finish.`,
  }[stage];
  /** The last round is drawn: every game left has a place on it. */
  const decided = stage === "final" || stage === "champion";
  const nfl = data.now?.nfl ?? [];
  const status =
    stage === "champion"
      ? null
      : data.now?.live
        ? <span className={`${css.tag} ${css.orange}`}>LIVE</span>
        : !data.now?.started && nfl[0]
          ? <span className={css.small}>Kicks off {kickoffLabel(nfl[0].startsAt)}</span>
          : null;

  return (
    <div className={css.page}>
      <HoloDefs />
      <header className={css.top}>
        <div>
          <h1>{title}</h1>
          <p>{lead}</p>
        </div>
        {status}
      </header>
      {/* Two columns on a desk. On a phone they fold into one, in this order:
          the bracket, your game, what is still open, then everybody else's. */}
      <div className={css.grid}>
        <div>
          <div style={{ order: 0 }}>{stage === "champion" ? <Crown {...props} /> : stage === "final" ? <TheFinal {...props} /> : null}</div>
          <div style={{ order: 1 }}><Climb {...props} bracket="title" /></div>
          <div style={{ order: 4 }}>{decided ? <Places {...props} /> : <Climb {...props} bracket="consolation" />}</div>
          <div style={{ order: 5 }}>{decided ? null : <ToiletBowl {...props} />}</div>
        </div>
        <div>
          <div style={{ order: 2 }}><Yours {...props} /></div>
          <div style={{ order: 3 }}><StillOpen {...props} /></div>
          <div style={{ order: 5 }}>{decided ? <ToiletBowl {...props} /> : null}</div>
          <div style={{ order: 6 }}><FinalStandings {...props} /></div>
        </div>
      </div>
    </div>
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
  data: PlayoffsData;
  crest: Crest;
}

const teamOf = (m: Model, id: string) => m.teams.get(id) as Team;
const nameOf = (m: Model, id: string) => teamOf(m, id).name;
const isFor = (g: Game, id: string) => g.home === id || g.away === id;
const other = (g: Game, id: string) => (g.home === id ? g.away : g.home);
const leftFor = (g: Game, id: string) => (g.live ? (g.home === id ? g.live.home : g.live.away).left : []);
/** Better seed first, the way every bracket is read. */
const bySeed = (m: Model, g: Game) => [g.home, g.away].sort((a, b) => teamOf(m, a).seed - teamOf(m, b).seed);
const topSeed = (m: Model, g: Game) => teamOf(m, bySeed(m, g)[0]).seed;
const boardHref = (g: Game, first: string) => `/lineup?home=${encodeURIComponent(first)}&week=${g.week}`;

function Tag({ tone, children }: { tone?: "orange" | "quiet"; children: ReactNode }) {
  return <span className={`${css.tag} ${tone ? css[tone] : ""}`}>{children}</span>;
}

/** The two bars of a live game: the likelier winner's in orange. */
function WinMeter({ model, g }: { model: Model; g: Game }) {
  return (
    <span className={css.meter} aria-hidden>
      {bySeed(model, g).map((id) => (
        <i key={id} className={id === favorite(g) ? css.leading : ""} style={{ flex: Math.min(0.985, Math.max(0.015, chanceOf(g, id).value)) }} />
      ))}
    </span>
  );
}

function GameCard({ model, crest, g, mini }: Props & { g: Game; mini?: boolean }) {
  const [a, b] = bySeed(model, g);
  const say = g.state !== "live" ? null : g.winner ? `${nameOf(model, g.winner)} ${advances(g)}` : `${nameOf(model, favorite(g))} ${chanceOf(g, favorite(g)).text} to win`;
  return (
    <Link href={boardHref(g, a)} className={`${css.game} ${mini ? css.mini : ""} ${g.state === "live" ? css.live : ""}`} aria-label={`${nameOf(model, a)} against ${nameOf(model, b)}, open the matchup`}>
      {[a, b].map((id) => (
        <span key={id} className={`${css.side} ${teamOf(model, id).mine ? css.me : ""} ${g.state === "final" && g.winner !== id ? css.dim : ""}`}>
          {crest(id, mini ? 20 : 24)}
          <b>
            {nameOf(model, id)}
            {mini ? null : <small>{ordinal(teamOf(model, id).seed)}<i> seed</i></small>}
          </b>
          <span className={css.big}>{g.state === "pre" ? "" : n1(g.points[id])}</span>
        </span>
      ))}
      {say ? (
        <span className={css.foot}>
          <WinMeter model={model} g={g} />
          {say}
        </span>
      ) : null}
    </Link>
  );
}

/** What winning this game does: "is through", "wins the title", "takes 3rd". */
function advances(g: Game) {
  if (g.forPlace === 1) return "wins the title";
  if (g.forPlace) return `takes ${ordinal(g.forPlace)}`;
  return "is through";
}

/** A bracket climbing the page: the final's two places at the top, the games that fill them below. */
function Climb({ bracket, ...props }: Props & { bracket: "title" | "consolation" }) {
  const { model, crest } = props;
  const top = bracket === "title";
  const inBracket = model.games.filter((g) => g.bracket === bracket);
  const semis = inBracket.filter((g) => g.round === 2 && g.forPlace == null).sort((a, b) => topSeed(model, a) - topSeed(model, b));
  const last = inBracket.find((g) => g.forPlace === (top ? 1 : 5));
  const opening = model.games.filter((g) => g.round === 1);

  // Before the semi-finals are drawn: this week's games, and who is resting.
  if (semis.length < 2) {
    const resting = [...model.teams.values()].filter((t) => t.inField && !opening.some((g) => isFor(g, t.id)));
    return (
      <section data-panel="card" className={`${top ? css.lit : css.panel} ${css.climb}`}>
        <h2>{top ? "The bracket" : "The consolation"}</h2>
        <div className={css.stack}>
          {opening.filter((g) => g.bracket === bracket).map((g) => <GameCard key={g.id} {...props} g={g} />)}
        </div>
        <p className={css.cap}>
          {top && resting.length ? `${list(resting.map((t) => t.name))} ${resting.length === 1 ? "has" : "have"} the bye. ` : ""}
          {top ? "Winners reach the semifinals, and the losers play on for 5th." : "Winners play on for 5th. The losers meet in the toilet bowl."}
        </p>
      </section>
    );
  }

  const seat = (semi: Game) => {
    const id = semi.leader;
    const sure = semi.winner != null;
    const shown = last && last.state !== "pre";
    const won = shown && last.winner === id;
    return (
      <div className={css.seat}>
        <span className={`${css.halo} ${sure ? css.sure : ""}`}>{crest(id, 44)}</span>
        <b className={sure && !(shown && last.winner && !won) ? "" : css.dim}>{nameOf(model, id)}</b>
        <span>{shown ? n1(last.points[id]) : !sure ? "If it holds" : top ? "In the final" : "Playing for 5th"}</span>
      </div>
    );
  };
  return (
    <section data-panel="card" className={`${top ? css.lit : css.panel} ${css.climb}`} aria-label={top ? "Title bracket" : "Consolation bracket"}>
      <div className={css.peak}>
        {seat(semis[0])}
        {top ? (
          <svg viewBox="0 0 104 168" aria-hidden>
            <ellipse cx="52" cy="146" rx="80" ry="34" fill="url(#po-ember)" />
            <rect x="-70" y="150" width="244" height="2" fill="url(#po-beam)" />
            <Holo x={24} y={138} w={56} h={108} className={css.grow} />
          </svg>
        ) : (
          <div className={css.fifth}>
            5th<small>place game</small>
          </div>
        )}
        {seat(semis[1])}
      </div>
      <div className={css.cols}>
        {semis.map((g) => {
          const came = [g.home, g.away].flatMap((id) => {
            const t = teamOf(model, id);
            const played = opening.some((o) => isFor(o, id));
            if (top && !played) return [`${t.name} had the bye`];
            return !top && t.inField ? [`${t.name} came down from the title bracket`] : [];
          });
          return (
            <div key={g.id} className={css.col}>
              <span className={`${css.wire} ${g.winner ? "" : css.maybe}`} />
              <GameCard {...props} g={g} />
              {opening
                .filter((o) => o.bracket === bracket && o.winner && isFor(g, o.winner))
                .map((o) => (
                  <div key={o.id} className={css.col}>
                    <span className={`${css.wire} ${css.short}`} />
                    <GameCard {...props} g={o} mini />
                  </div>
                ))}
              {came.length ? <span className={css.cap}>{came.join(". ")}</span> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The last game a team has: this week's, or the one before while the next is still to be drawn. */
const latestOf = (m: Model, id: string) => m.games.filter((g) => isFor(g, id)).sort((a, b) => b.round - a.round)[0];

/** "Angus needs 21.9 from Tracy, more if St. Brown or Skattebo score." */
function Need({ model, g }: { model: Model; g: Game }) {
  const [up, down] = [g.leader, g.trailer];
  if (g.winner)
    return (
      <>
        <b>{nameOf(model, up)} {advances(g)}.</b> {nameOf(model, down)} has nobody left to play.
      </>
    );
  const chasing = leftFor(g, down);
  const holding = leftFor(g, up).map((p) => lastName(p.name));
  const more = holding.length ? (holding.length <= 3 ? `, more if ${list(holding, "or")} score${holding.length === 1 ? "s" : ""}` : `, and ${nameOf(model, up)} has ${holding.length} still to play`) : "";
  if (g.live?.need)
    return (
      <>
        {nameOf(model, down)} needs <b>{n1(g.live.need.points)}</b> from {lastName(g.live.need.name)}
        {more}.
      </>
    );
  if (g.points[up] - g.points[down] < 0.05)
    return (
      <>
        {nameOf(model, down)} and {nameOf(model, up)} are level, with {chasing.length} still to play against {holding.length}.
      </>
    );
  return (
    <>
      {nameOf(model, down)} trails by <b>{n1(g.points[up] - g.points[down])}</b> with {chasing.length} still to play
      {holding.length ? ` to ${nameOf(model, up)}’s ${holding.length}` : ""}.
    </>
  );
}

/** Week by week, how these two have gone so far. */
function meetings(model: Model, data: PlayoffsData, a: string, b: string) {
  const met = (data.results ?? []).filter((r) => (r.home === a && r.away === b) || (r.home === b && r.away === a));
  if (!met.length) return "They haven’t met this season.";
  return met
    .map((r) => {
      const home = r.homePoints >= r.awayPoints;
      const winner = home ? r.home : r.away;
      return `${teamOf(model, winner).mine ? "You" : nameOf(model, winner)} won ${n1(home ? r.homePoints : r.awayPoints)} to ${n1(home ? r.awayPoints : r.homePoints)} in Week ${r.week}.`;
    })
    .join(" ");
}

function Yours({ model, data, crest }: Props) {
  const me = model.me;
  if (!me) return null;
  const g = latestOf(model, me);
  const mine = model.places(me);
  const owner = model.firstOwner(me);
  const held = [...model.teams.keys()].filter((id) => id !== me && model.firstOwner(id) === me);
  const done = mine?.length === 1;

  let head: string;
  let body: ReactNode = null;
  const opp = g ? other(g, me) : null;
  const up = g ? g.leader === me : false;
  const gap = g && opp ? Math.abs(g.points[me] - g.points[opp]) : 0;
  if (!g || !opp) {
    head = "You have the bye.";
    body = "You go straight to the semifinals, against the lowest seed left.";
  } else if (done && g.state === "final") {
    head = mine[0] === 1 ? "You won the whole thing." : `You finished ${ordinal(mine[0])}.`;
    body = `${up ? "You beat" : "You lost to"} ${nameOf(model, opp)} in your last game.`;
  } else if (g.bracket === "toilet") {
    head = gap < 0.05 ? "You’re level in the toilet bowl." : `You ${up ? "lead" : "trail"} the toilet bowl by ${n1(gap)}.`;
    body = "It’s the total of both weeks. Lose and you finish last.";
  } else if (g.state === "pre") {
    head = `You play ${nameOf(model, opp)} for ${g.forPlace === 1 ? "the title" : g.forPlace ? `${ordinal(g.forPlace)} place` : "your season"}.`;
    body = meetings(model, data, me, opp);
  } else if (g.winner) {
    const won = g.winner === me;
    head = g.forPlace
      ? won
        ? g.forPlace === 1 ? "You’re the champion." : `You take ${ordinal(g.forPlace)}.`
        : `You finish ${ordinal(g.forPlace + 1)}.`
      : `You’re playing for ${g.bracket === "title" ? (g.round === 1 ? (won ? "a spot in the final" : "5th") : won ? "the title" : "3rd") : g.round === 1 ? (won ? "5th" : "9th") : won ? "5th" : "7th"}.`;
    body = g.state === "final" ? `${won ? "You beat" : "You lost to"} ${nameOf(model, opp)} by ${n1(gap)}.` : won ? `${nameOf(model, opp)} has nobody left to catch you.` : `You have nobody left to catch ${nameOf(model, opp)}.`;
  } else {
    head = gap < 0.05 ? `You’re level with ${nameOf(model, opp)}.` : `You ${up ? "lead" : "trail"} ${nameOf(model, opp)} by ${n1(gap)}.`;
    body = <NeedMine model={model} g={g} me={me} />;
  }

  const branch = (win: boolean) => {
    if (!g || g.winner || !mine || mine.length < 2) return null;
    const half = mine.length / 2;
    const places = win ? mine.slice(0, half) : mine.slice(half);
    const what = places.length === 1 ? (places[0] === 1 ? "Champion" : `Finish ${ordinal(places[0])}`) : places[0] === 1 ? (places.length === 2 ? "Play for the title" : "Reach the semis") : places.length === 2 ? `Play for ${ordinal(places[0])}` : `Finish ${ordinal(places[0])} to ${ordinal(places[places.length - 1])}`;
    const pick = pickRange(picksFor(places, model.total));
    return (
      <div className={win ? css.good : ""}>
        If you {win ? "win" : "lose"}
        <b>{what}</b>
        {owner === me ? `Your first is pick ${pick}` : `${nameOf(model, owner)} gets pick ${pick}`}
      </div>
    );
  };
  const odds = g && g.state === "live" && !g.winner && g.live && g.bracket !== "toilet" ? chanceOf(g, me).text : null;

  return (
    <section data-panel="card" className={`${css.lit} ${css.pad}`}>
      <Tag>YOUR PLAYOFFS</Tag>
      <h2>{head}</h2>
      {body ? <p>{body}</p> : null}
      {g && opp && g.state !== "pre" ? (
        <div className={css.duel}>
          <div>
            {crest(me, 38)}
            <span className={css.big}>{n1(g.points[me])}</span>
          </div>
          <span>{g.bracket === "toilet" ? "total" : odds ? `${odds} to win` : g.state === "final" ? "final" : "v"}</span>
          <div>
            {crest(opp, 38)}
            <span className={`${css.big} ${up ? css.dim : ""}`}>{n1(g.points[opp])}</span>
          </div>
        </div>
      ) : null}
      {g && !g.winner && mine && mine.length > 1 ? (
        <div className={css.stakes}>
          {branch(true)}
          {branch(false)}
        </div>
      ) : null}
      {held.length ? (
        <div className={css.held}>
          <b>Firsts you own from other teams</b>
          <ol className={css.rows}>
            {held
              .map((id) => ({ id, picks: picksFor(model.places(id) ?? [], model.total) }))
              .filter((x) => x.picks.length)
              .sort((a, b) => a.picks[0] - b.picks[0])
              .map(({ id, picks }) => (
                <li key={id}>
                  {crest(id, 26)}
                  <span>
                    {nameOf(model, id)}’s
                    {picks.length === 1 ? <small>{`finished ${ordinal(model.total + 1 - picks[0])}`}</small> : id === opp ? <small>beat him and it gets better</small> : null}
                  </span>
                  <b>{pickRange(picks)}</b>
                </li>
              ))}
          </ol>
        </div>
      ) : owner !== me ? (
        <p className={css.gapTop}>Your own first-rounder belongs to {nameOf(model, owner)}, so {done ? "the pick goes there." : "losing gets you nothing."}</p>
      ) : null}
    </section>
  );
}

function NeedMine({ model, g, me }: { model: Model; g: Game; me: string }) {
  const opp = other(g, me);
  const [ours, theirs] = [leftFor(g, me), leftFor(g, opp)].map((l) => l.map((p) => lastName(p.name)));
  const need = g.live?.need;
  if (g.leader === me) {
    if (need) return <>{nameOf(model, opp)} needs <b>{n1(need.points)}</b> from {lastName(need.name)}, even if you get nothing more.</>;
    return <>{nameOf(model, opp)} has {theirs.length} still to play. You have {ours.length || "nobody"}.</>;
  }
  if (need) return <>You need <b>{n1(need.points)}</b> from {lastName(need.name)}{theirs.length ? `, more if ${theirs.length <= 3 ? list(theirs, "or") : `${nameOf(model, opp)}’s ${theirs.length}`} score${theirs.length === 1 ? "s" : ""}` : ""}.</>;
  return <>You have {ours.length} still to play. {nameOf(model, opp)} has {theirs.length || "nobody"}.</>;
}

/** What tonight still decides: every open game, what it takes, and who is left. */
function StillOpen({ model, data, crest }: Props) {
  const nfl = data.now?.nfl ?? [];
  const games = model.games.filter((g) => g.state === "live" && g.live && g.week === data.now?.week);
  if (!games.length) return null;
  const race = games.filter((g) => g.bracket !== "toilet").sort((a, b) => (a.forPlace ?? 0) - (b.forPlace ?? 0) || Number(b.bracket === "title") - Number(a.bracket === "title"));
  const open = race.filter((g) => !g.winner).length;
  const left = games.flatMap((g) => [g.home, g.away].flatMap((id) => leftFor(g, id).map((p) => ({ p, id }))));
  const next = nfl[0];
  const head =
    nfl.length === 0 ? "Every game is in." : nfl.length === 1 ? `${club(next.away)} at ${club(next.home)} decides the rest.` : `${nfl.length} NFL games left this week.`;
  const when = !next ? "The bracket moves on once the week is closed." : next.state === "pre" ? `Next kickoff is ${kickoffLabel(next.startsAt)}.` : "";
  return (
    <section data-panel="card" className={css.panel}>
      <div className={css.head}>
        <Tag tone="orange">{data.now?.live ? "ON NOW" : `WEEK ${data.now?.week}`}</Tag>
        <h2>{head}</h2>
        <p>
          {!race.length ? "" : open === race.length ? `All ${(WORDS[open] ?? String(open)).toLowerCase()} games are still open. ` : `${WORDS[open] ?? open} of the ${(WORDS[race.length] ?? String(race.length)).toLowerCase()} games ${open === 1 ? "is" : "are"} still open. `}
          {when}
        </p>
      </div>
      <ol className={css.rows}>
        {race.map((g) => (
          <li key={g.id} className={model.me && isFor(g, model.me) ? css.me : ""}>
            {crest(g.winner ? g.leader : g.trailer, 26)}
            <span className={css.need}>
              <Need model={model} g={g} />
            </span>
            {g.winner ? (
              <span />
            ) : (
              <span className={css.right}>
                <span className={css.big}>{chanceOf(g, g.trailer).text}</span>
                <small>chance</small>
              </span>
            )}
          </li>
        ))}
      </ol>
      {left.length ? (
        <details className={css.more}>
          <summary>{left.length === 1 ? "The one player" : `All ${left.length} players`} still to play</summary>
          <ol className={css.rows} style={{ "--g": "46px minmax(0,1fr) auto" } as CSSProperties}>
            {left.map(({ p, id }) => (
              <li key={p.name} className={id === model.me ? css.me : ""}>
                <span className={css.pos}>{p.position}</span>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {club(p.team)}
                    {p.status ? `, ${p.status}` : ""}, {p.state === "in" ? `${n1(p.points)} so far` : `averages ${n1(p.projected)}`}
                  </small>
                </span>
                <span className={css.who}>
                  {crest(id, 22)}
                  {nameOf(model, id)}
                </span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}

/** Title week: the two finalists side by side, then their score once it starts. */
function TheFinal({ model, data, crest }: Props) {
  const g = model.games.find((x) => x.forPlace === 1);
  if (!g) return null;
  const [a, b] = bySeed(model, g);
  const [A, B] = [teamOf(model, a), teamOf(model, b)];
  const scores = (id: string) => (data.results ?? []).flatMap((r) => (r.home === id ? [r.homePoints] : r.away === id ? [r.awayPoints] : []));
  const [sa, sb] = [scores(a), scores(b)];
  const mean = (s: number[]) => (s.length ? n1(s.reduce((x, y) => x + y, 0) / s.length) : "–");
  const semi = (id: string) => {
    const s = model.games.find((x) => x.bracket === "title" && x.round === g.round - 1 && isFor(x, id));
    return s ? `beat ${nameOf(model, other(s, id))} by ${n1(Math.abs(s.points[s.home] - s.points[s.away]))}` : "–";
  };
  const row = (x: ReactNode, label: string, y: ReactNode) => (
    <>
      <span>{x}</span>
      <span>{label}</span>
      <span>{y}</span>
    </>
  );
  return (
    <section data-panel="card" className={`${css.lit} ${css.pad}`}>
      <Tag tone="orange">THE FINAL</Tag>
      <h2>
        {A.name} against {B.name}, Week {g.week}.
      </h2>
      {g.state === "pre" ? (
        <>
          <p>{meetings(model, data, a, b)}</p>
          <div className={css.tape}>
            {row(crest(a, 40), "", crest(b, 40))}
            {row(A.record, "record", B.record)}
            {row(ordinal(A.seed), "seed", ordinal(B.seed))}
            {row(mean(sa), "average", mean(sb))}
            {row(sa.length ? n1(Math.max(...sa)) : "–", "best week", sb.length ? n1(Math.max(...sb)) : "–")}
            {row(semi(a), "semifinal", semi(b))}
          </div>
        </>
      ) : (
        <>
          <div className={css.duel}>
            {[a, b].map((id, i) => [
              i ? <span key="v">{g.winner ? "" : `${nameOf(model, favorite(g))} ${chanceOf(g, favorite(g)).text}`}</span> : null,
              <div key={id}>
                {crest(id, 38)}
                <span className={`${css.big} ${g.leader === id ? "" : css.dim}`}>{n1(g.points[id])}</span>
              </div>,
            ])}
          </div>
          <WinMeter model={model} g={g} />
          <p className={css.gapTop}>
            <Need model={model} g={g} />
          </p>
        </>
      )}
      <Link href={boardHref(g, a)} className={css.link}>
        Open the matchup
      </Link>
    </section>
  );
}

function Crown({ model, crest }: Props) {
  const id = model.champion;
  if (!id || !model.teams.has(id)) return null;
  const g = model.games.find((x) => x.forPlace === 1);
  return (
    <section data-panel="card" className={`${css.lit} ${css.crown}`}>
      <svg viewBox="0 0 220 250" aria-hidden>
        <ellipse cx="110" cy="206" rx="170" ry="70" fill="url(#po-ember)" />
        <rect x="-140" y="224" width="500" height="2" fill="url(#po-beam)" />
        <Holo x={64} y={206} w={92} h={164} className={css.grow} />
        <g fill="none" stroke="#ffb46a" opacity=".6">
          <path d="M64 98 110 123 156 98M64 146 110 171 156 146" />
        </g>
      </svg>
      {crest(id, 72)}
      <span className={css.winner}>{nameOf(model, id)}</span>
      <Tag tone="orange">{model.season} CHAMPION</Tag>
      {g ? (
        <p className={css.gapTop}>
          <b>
            {n1(g.points[id])} to {n1(g.points[other(g, id)])}
          </b>{" "}
          over {nameOf(model, other(g, id))} in the final.
        </p>
      ) : null}
    </section>
  );
}

/** Title week's other games, each with the place it decides. */
function Places(props: Props) {
  const { model } = props;
  const games = model.games.filter((g) => g.bracket !== "toilet" && (g.forPlace ?? 0) > 1).sort((a, b) => a.forPlace! - b.forPlace!);
  if (!games.length) return null;
  return (
    <section data-panel="card" className={`${css.panel} ${css.pad}`}>
      <h2>{model.stage === "champion" ? "How the rest finished" : `Also on the line in Week ${games[0].week}`}</h2>
      <div className={css.stack}>
        {games.map((g) => (
          <div key={g.id}>
            <div className={css.small}>For {ordinal(g.forPlace!)} place</div>
            <GameCard {...props} g={g} />
          </div>
        ))}
      </div>
    </section>
  );
}

function ToiletBowl({ model, data, crest }: Props) {
  const t = data.toilet;
  const g = model.games.find((x) => x.bracket === "toilet");
  if (!t || !g) return null;
  const order = [g.leader, g.trailer];
  const last = g.trailer;
  const week = (i: number, id: string) => {
    const w = t.byWeek?.[i];
    return !w || (!w.final && !w.live) ? <span className={css.dim}>to come</span> : n1(id === t.home.id ? w.home : w.away);
  };
  const left = order.map((id) => ({ id, names: leftFor(g, id).map((p) => lastName(p.name)) })).filter((x) => x.names.length);
  const picker = model.firstOwner(last);
  return (
    <section data-panel="card" className={`${css.panel} ${css.pad} ${css.toilet}`}>
      <h2>Toilet bowl</h2>
      <p>
        {g.state === "final" ? (
          <>
            {nameOf(model, last)} finished last, so pick No. 1 goes to <b>{nameOf(model, picker)}</b>.
          </>
        ) : (
          "Two weeks, one total. The loser finishes last, which is worth the first pick in the rookie draft."
        )}
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Team</th>
            {[0, 1].map((i) => (
              <th key={i} scope="col">Week {(t.weeks[0] ?? 0) + i}</th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {order.map((id) => (
            <tr key={id}>
              <td>
                <span className={css.who}>
                  {crest(id, 26)}
                  <b>{teamOf(model, id).mine ? "You" : nameOf(model, id)}</b>
                </span>
              </td>
              <td>{week(0, id)}</td>
              <td>{week(1, id)}</td>
              <td>
                <span className={css.big}>{n1(g.points[id])}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {left.length ? (
        <p className={css.small}>Still to play this week: {left.map((x) => `${x.names.length > 4 ? x.names.length : list(x.names)} for ${nameOf(model, x.id)}`).join(", ")}.</p>
      ) : null}
    </section>
  );
}

/**
 * Where everybody finishes, and the pick it is worth: settled places as they
 * are, the rest where they land if every score stands. Also on Standings.
 */
export function FinalStandings({ model, crest }: Pick<Props, "model" | "crest">) {
  const router = useRouter();
  const rows = [...model.teams.values()].map((t) => ({ t, places: model.places(t.id, true) }));
  if (rows.some((r) => !r.places?.length)) return null;
  const done = rows.every((r) => r.places!.length === 1);
  const open = model.games.some((g) => g.state === "live" && !g.winner && g.bracket !== "toilet");
  // Inside a pair the leader first, then the better seed.
  const within = (id: string) => {
    const g = latestOf(model, id);
    return !g || g.state === "pre" || (g.bracket !== "toilet" && !g.forPlace) ? teamOf(model, id).seed / 20 : g.leader === id ? 0 : 0.5;
  };
  rows.sort((a, b) => a.places![0] + within(a.t.id) - (b.places![0] + within(b.t.id)));
  const span = (n: number[]) => (n.length === 1 ? `${n[0]}` : `${n[0]}–${n[n.length - 1]}`);
  return (
    <section data-panel="card" className={css.panel}>
      <div className={css.head}>
        <h2>Final Standings and Draft Order</h2>
        <p>
          {done
            ? "Last place picks first."
            : `${open ? "Where everyone lands if this week’s leads hold. " : ""}Week ${model.lastWeek} settles ${model.stage === "final" ? "each pair" : "every place"}, and last place picks first.`}
        </p>
      </div>
      <div className={`${css.finish} ${css.cols3}`} aria-hidden>
        <span>Finish</span>
        <span>Team</span>
        <span>First-round pick</span>
      </div>
      <ol className={css.rows}>
        {rows.map(({ t, places }) => {
          const owner = model.firstOwner(t.id);
          return (
            <li key={t.id} className={`${css.finish} ${t.mine ? css.me : ""}`} onClick={() => router.push(`/team/${t.id}`)}>
              <span className={css.big}>{span(places!)}</span>
              <span className={css.who}>
                {crest(t.id, 26)}
                <span>
                  <Link href={`/team/${t.id}`}>{t.name}</Link>
                  <small>{done && places![0] === 1 ? "Champion" : t.record}</small>
                </span>
              </span>
              <span className={css.right}>
                <b>No. {span(picksFor(places!, model.total))}</b>
                {owner !== t.id ? <small className={owner === model.me ? css.hot : ""}>{owner === model.me ? "yours" : `to ${nameOf(model, owner)}`}</small> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
