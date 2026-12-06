/**
 * What the screens show, read out of the league state.
 *
 * The state lives in the worker; the screens get these small, plain objects
 * instead, so a view crosses postMessage in a few kilobytes and every field
 * here can be checked in a test. Nothing here changes the state or draws
 * from its random stream.
 */
import { capHit, lastRealSeason } from "../contracts";
import { eraFor } from "../eras";
import { codeIn, divisionOf, divKey, nickname, teamName } from "../season/teams";
import { POSITIONS, type Pos } from "../types";
import { ageOf, allTeamsOf, standingsOf } from "./league";
import { MARKET_ROUNDS } from "./market";
import { STARTERS, capSheetOf, indexByTeam } from "./roster";
import type { Difficulty, LeagueGame, LeaguePlayer, LeagueState, OffseasonStage, Phase } from "./state";

/** How many start at each position, for the depth chart's starter line. */
export { STARTERS };

export interface SaveMeta {
  team: string;
  teamName: string;
  season: number;
  week: number;
  phase: Phase;
  /** Where the new league year stands; null in the season and right after the Super Bowl. */
  stage: OffseasonStage | null;
  difficulty: Difficulty;
  /** "Week 7, 2023", "Wild Card round, 2023", "Free agency, Day 2, 2024". */
  label: string;
  /** The draft, while it is on: which pick is up and whether it is the user's. */
  draft?: { at: number; total: number; mine: boolean; done: boolean } | null;
  record: string;
  start: { season: number; week: number };
}

const ROUND_NAMES: Record<string, string> = { WC: "Wild Card round", DIV: "Divisional round", CON: "Conference championships", SB: "Super Bowl" };

export function whenLabel(state: LeagueState): string {
  const off = state.offseason;
  if (off?.stage === "re-sign") return `Re-signing window, ${state.season}`;
  if (off?.stage === "free-agency") return `Free agency, ${MARKET_ROUNDS[off.round]}, ${state.season}`;
  if (off?.stage === "draft") {
    const d = state.draft;
    if (!d || d.at >= d.picks.length) return `The ${state.season} draft is done`;
    const slot = d.picks[d.at];
    return `${state.season} draft, round ${slot.round}, pick ${slot.pick}`;
  }
  if (off?.stage === "camp") return `Training camp, ${state.season}`;
  if (state.phase === "offseason") return `${state.season} offseason`;
  if (state.phase === "playoffs") {
    const open = state.schedule.find((g) => g.type !== "REG" && !g.result);
    return `${open ? ROUND_NAMES[open.type] : "Playoffs"}, ${state.season}`;
  }
  return `Week ${state.week}, ${state.season}`;
}

const rec = (r: { w: number; l: number; t: number }) => (r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`);

/** A season in the books keeps its record; the season being played reads from its games. */
function recordOf(state: LeagueState, abbr: string): { w: number; l: number; t: number; pf: number; pa: number } {
  const out = { w: 0, l: 0, t: 0, pf: 0, pa: 0 };
  for (const g of state.schedule) {
    if (g.type !== "REG" || !g.result || (g.home !== abbr && g.away !== abbr)) continue;
    const us = g.home === abbr ? g.result.homeScore : g.result.awayScore;
    const them = g.home === abbr ? g.result.awayScore : g.result.homeScore;
    out.pf += us;
    out.pa += them;
    if (us > them) out.w++;
    else if (us < them) out.l++;
    else out.t++;
  }
  return out;
}

export function saveMeta(state: LeagueState): SaveMeta {
  return {
    team: state.userTeam,
    teamName: teamName(state.userTeam, state.season),
    season: state.season,
    week: state.week,
    phase: state.phase,
    stage: state.offseason?.stage ?? null,
    difficulty: state.difficulty,
    label: whenLabel(state),
    draft: state.draft
      ? {
        at: state.draft.at,
        total: state.draft.picks.length,
        mine: state.draft.picks[state.draft.at]?.team === state.userTeam,
        done: state.draft.at >= state.draft.picks.length,
      }
      : null,
    record: rec(recordOf(state, state.userTeam)),
    start: state.start,
  };
}

// ------------------------------------------------------------ games

export interface GameLine {
  id: string;
  week: number;
  type: LeagueGame["type"];
  home: string;
  away: string;
  neutral: boolean;
  homeScore: number | null;
  awayScore: number | null;
  overtime: boolean;
}

const gameLine = (g: LeagueGame): GameLine => ({
  id: g.id, week: g.week, type: g.type, home: g.home, away: g.away, neutral: !!g.neutral,
  homeScore: g.result?.homeScore ?? null, awayScore: g.result?.awayScore ?? null, overtime: !!g.result?.overtime,
});

// ------------------------------------------------------------ home

export interface StandingRow {
  abbr: string;
  name: string;
  w: number;
  l: number;
  t: number;
  pf: number;
  pa: number;
  streak: string;
  /** Playoff seed when the field is set. */
  seed: number | null;
}

export interface Leader {
  id: string;
  name: string;
  pos: Pos;
  team: string;
  value: number;
  line: string;
}

export interface EventLine {
  season: number;
  week: number;
  kind: string;
  team: string | null;
  text: string;
}

export interface HomeView {
  meta: SaveMeta;
  /** The user's club's next game, or null when it has none left this season. */
  next: (GameLine & { opponent: string; atHome: boolean }) | null;
  last: (GameLine & { opponent: string; atHome: boolean; us: number; them: number; won: boolean | null }) | null;
  division: { name: string; rows: StandingRow[] };
  place: number;
  cap: { cap: number; used: number; space: number; dead: number };
  injured: Array<{ id: string; name: string; pos: Pos; weeks: number; seasonEnding: boolean; ir: boolean }>;
  leaders: Leader[];
  news: EventLine[];
  /** Last season's champion, shown in the offseason. */
  lastChampion: { season: number; team: string; name: string; runnerUp: string | null } | null;
  /** Whether the user's club is in the playoff field (null before it is set). */
  inPlayoffs: boolean | null;
  eliminated: boolean;
}

const eventLine = (e: LeagueState["events"][number]): EventLine => ({
  season: e.season, week: e.week, kind: e.kind, team: e.team ?? null, text: e.text,
});

/** One player's season so far, the stat his position is judged by first. */
function statLine(p: LeaguePlayer, s: LeagueState["stats"][string] | undefined): { value: number; line: string } {
  if (!s) return { value: 0, line: "" };
  switch (p.pos) {
    case "QB": return { value: s.passYds, line: `${s.passCmp}/${s.passAtt}, ${s.passYds} yds, ${s.passTd} TD, ${s.passInt} INT` };
    case "RB": return { value: s.rushYds + s.recYds, line: `${s.rushAtt} car, ${s.rushYds} yds, ${s.rushTd} TD` };
    case "WR": case "TE": return { value: s.recYds, line: `${s.rec} rec, ${s.recYds} yds, ${s.recTd} TD` };
    case "EDGE": case "DT": case "LB": return { value: s.sacks * 100, line: `${s.sacks} sacks` };
    case "CB": case "S": return { value: s.ints * 100, line: `${s.ints} INT` };
    case "K": return { value: s.fgMade, line: `${s.fgMade}/${s.fgAtt} FG` };
    case "P": return { value: s.punts, line: `${s.punts} punts` };
    default: return { value: 0, line: "" };
  }
}

export function homeView(state: LeagueState): HomeView {
  const me = state.userTeam;
  const index = indexByTeam(state);
  const mine = state.schedule.filter((g) => g.home === me || g.away === me);
  const nextGame = mine.find((g) => !g.result);
  const played = mine.filter((g) => g.result);
  const lastGame = played[played.length - 1];
  const withSide = (g: LeagueGame) => ({ ...gameLine(g), opponent: g.home === me ? g.away : g.home, atHome: g.home === me && !g.neutral });

  const st = standingsOf(state);
  const myDiv = divKey(divisionOf(me));
  const order = st.divisions()[myDiv] ?? [];
  const seedOf = (t: string) => {
    if (!state.seeds) return null;
    const i = state.seeds[divisionOf(t).conf].indexOf(t);
    return i < 0 ? null : i + 1;
  };
  const rows: StandingRow[] = order.map((t) => {
    const r = st.records[t];
    return { abbr: t, name: nickname(t, state.season), ...r.overall, pf: r.pf, pa: r.pa, streak: r.streak, seed: seedOf(t) };
  });

  const sheet = capSheetOf(state, me, state.season, index);
  const roster = index.get(me) ?? [];
  const injured = roster
    .filter((p) => p.injury && (p.status === "ACT" || p.status === "RES"))
    .sort((a, b) => b.ovr - a.ovr)
    .map((p) => ({ id: p.id, name: p.name, pos: p.pos, weeks: p.injury!.weeks, seasonEnding: p.injury!.seasonEnding, ir: p.status === "RES" }));

  const leaders: Leader[] = [];
  for (const pos of ["QB", "RB", "WR", "TE", "EDGE", "LB", "CB"] as Pos[]) {
    const best = roster
      .filter((p) => p.pos === pos)
      .map((p) => ({ p, ...statLine(p, state.stats[p.id]) }))
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value)[0];
    if (best) leaders.push({ id: best.p.id, name: best.p.name, pos, team: me, value: best.value, line: best.line });
  }

  const news = state.events
    .filter((e) => e.team === me || e.kind === "champion" || e.kind === "playoffs" || e.kind === "relocation")
    .slice(-10)
    .reverse()
    .map(eventLine);

  const prev = state.history[state.history.length - 1];
  const lastChampion = state.phase === "offseason" && prev?.champion
    ? { season: prev.season, team: prev.champion, name: teamName(prev.champion, prev.season), runnerUp: prev.runnerUp }
    : null;

  const inPlayoffs = state.seeds ? [...state.seeds.AFC, ...state.seeds.NFC].includes(me) : null;
  const lostInPlayoffs = state.schedule.some((g) => g.type !== "REG" && g.result && (g.home === me || g.away === me) &&
    ((g.home === me ? g.result.homeScore : g.result.awayScore) < (g.home === me ? g.result.awayScore : g.result.homeScore)));

  return {
    meta: saveMeta(state),
    next: nextGame ? withSide(nextGame) : null,
    last: lastGame ? (() => {
      const l = withSide(lastGame);
      const us = lastGame.home === me ? lastGame.result!.homeScore : lastGame.result!.awayScore;
      const them = lastGame.home === me ? lastGame.result!.awayScore : lastGame.result!.homeScore;
      return { ...l, us, them, won: us === them ? null : us > them };
    })() : null,
    division: { name: myDiv, rows },
    place: order.indexOf(me) + 1,
    cap: { cap: sheet.adjusted, used: sheet.used, space: sheet.space, dead: sheet.dead },
    injured,
    leaders,
    news,
    lastChampion,
    inPlayoffs,
    eliminated: inPlayoffs === false || lostInPlayoffs,
  };
}

// ------------------------------------------------------------ roster

export interface RosterPlayer {
  id: string;
  name: string;
  pos: Pos;
  age: number;
  ovr: number;
  pot: number;
  exp: number;
  status: LeaguePlayer["status"];
  injury: { weeks: number; seasonEnding: boolean } | null;
  /** Cap hit this season, thousands. */
  capHit: number;
  /** Seasons left on the deal, this one included. */
  years: number;
  college: string | null;
  /** 1-based place on the depth chart among those who can dress; null when hurt or on reserve. */
  depth: number | null;
  starter: boolean;
  line: string;
}

export interface RosterView {
  team: string;
  teamName: string;
  season: number;
  isUser: boolean;
  players: RosterPlayer[];
  /** Depth order at each position, ids, healthy players first in chart order. */
  depth: Record<Pos, string[]>;
  /** Positions whose order was set by hand. */
  custom: Pos[];
  cap: { cap: number; used: number; space: number; dead: number; deadLines: Array<{ player: string; amount: number }> };
  counts: { active: number; reserve: number; practice: number };
}

export function rosterView(state: LeagueState, abbr = state.userTeam): RosterView {
  const index = indexByTeam(state);
  const pool = (index.get(abbr) ?? []).filter((p) => p.status !== "RET");
  const team = state.teams[abbr];
  const depth = {} as Record<Pos, string[]>;
  const custom: Pos[] = [];
  for (const pos of POSITIONS) {
    const order = team.depth[pos] ?? [];
    if (order.length) custom.push(pos);
    const rank = (p: LeaguePlayer) => { const i = order.indexOf(p.id); return i < 0 ? Infinity : i; };
    depth[pos] = pool
      .filter((p) => p.pos === pos && p.status === "ACT")
      .sort((a, b) => Number(!!a.injury) - Number(!!b.injury) || rank(a) - rank(b) || b.ovr - a.ovr)
      .map((p) => p.id);
  }
  const players: RosterPlayer[] = pool.map((p) => {
    const chart = depth[p.pos];
    const place = p.status === "ACT" && !p.injury ? chart.indexOf(p.id) + 1 : null;
    return {
      id: p.id, name: p.name, pos: p.pos, age: ageOf(state, p), ovr: p.ovr, pot: p.pot, exp: p.exp,
      status: p.status,
      injury: p.injury ? { weeks: p.injury.weeks, seasonEnding: p.injury.seasonEnding } : null,
      capHit: p.contract ? capHit(p.contract, state.season) : 0,
      years: p.contract ? Math.max(0, lastRealSeason(p.contract) - state.season + 1) : 0,
      college: p.college,
      depth: place,
      starter: place != null && place <= STARTERS[p.pos],
      line: statLine(p, state.stats[p.id]).line,
    };
  });
  players.sort((a, b) => POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) || (a.depth ?? 99) - (b.depth ?? 99) || b.ovr - a.ovr);
  const sheet = capSheetOf(state, abbr, state.season, index);
  return {
    team: abbr,
    teamName: teamName(abbr, state.season),
    season: state.season,
    isUser: abbr === state.userTeam,
    players,
    depth,
    custom,
    cap: {
      cap: sheet.adjusted, used: sheet.used, space: sheet.space, dead: sheet.dead,
      deadLines: team.dead.filter((d) => d.season === state.season)
        .map((d) => ({ player: state.players[d.player]?.name ?? d.player, amount: d.amount }))
        .sort((a, b) => b.amount - a.amount),
    },
    counts: {
      active: pool.filter((p) => p.status === "ACT").length,
      reserve: pool.filter((p) => p.status === "RES").length,
      practice: pool.filter((p) => p.status === "DEV").length,
    },
  };
}

// ------------------------------------------------------------ league

export interface LeagueView {
  meta: SaveMeta;
  conferences: Array<{ conf: "AFC" | "NFC"; divisions: Array<{ name: string; rows: StandingRow[] }> }>;
  /** Clubs in the hunt: seeds when set, otherwise the current order, by conference. */
  race: Record<"AFC" | "NFC", StandingRow[]>;
  playoffTeams: number;
  /** The week being shown: the last one played, or the first if none has been. */
  week: { label: string; games: GameLine[] };
  bracket: GameLine[];
  leaders: Array<{ label: string; rows: Leader[] }>;
  history: Array<{ season: number; champion: string | null; runnerUp: string | null; userRecord: string | null; userPlace: number | null }>;
}

export function leagueView(state: LeagueState): LeagueView {
  const st = standingsOf(state);
  const divs = st.divisions();
  const n = eraFor(state.season).playoffTeams;
  const row = (t: string, seed: number | null): StandingRow => {
    const r = st.records[t];
    return { abbr: t, name: nickname(t, state.season), ...r.overall, pf: r.pf, pa: r.pa, streak: r.streak, seed };
  };
  const seedOf = (t: string) => {
    if (!state.seeds) return null;
    const i = state.seeds[divisionOf(t).conf].indexOf(t);
    return i < 0 ? null : i + 1;
  };
  const conferences = (["AFC", "NFC"] as const).map((conf) => ({
    conf,
    divisions: Object.entries(divs).filter(([d]) => d.startsWith(conf)).map(([name, order]) => ({ name, rows: order.map((t) => row(t, seedOf(t))) })),
  }));
  const anyPlayed = state.schedule.some((g) => g.type === "REG" && g.result);
  const race = {
    AFC: anyPlayed ? st.conferenceOrder("AFC", n).map((t, i) => row(t, i < n / 2 ? i + 1 : null)) : [],
    NFC: anyPlayed ? st.conferenceOrder("NFC", n).map((t, i) => row(t, i < n / 2 ? i + 1 : null)) : [],
  };

  const done = state.schedule.filter((g) => g.result);
  const shownWeek = done.length ? done[done.length - 1].week : (state.schedule[0]?.week ?? 1);
  const weekGames = state.schedule.filter((g) => g.week === shownWeek);
  const type = weekGames[0]?.type ?? "REG";
  const weekLabel = type === "REG" ? `Week ${shownWeek}` : ROUND_NAMES[type];

  // League leaders this season.
  const lines = Object.entries(state.stats).map(([id, s]) => ({ id, s, p: state.players[id] })).filter((x) => x.p);
  const top = (label: string, value: (s: LeagueState["stats"][string]) => number, fmt: (v: number) => string) => ({
    label,
    rows: lines.map((x) => ({ ...x, v: value(x.s) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 5)
      .map((x) => ({ id: x.id, name: x.p.name, pos: x.p.pos, team: x.s.team, value: x.v, line: fmt(x.v) })),
  });
  const leaders = [
    top("Passing yards", (s) => s.passYds, (v) => `${v} yds`),
    top("Passing TD", (s) => s.passTd, (v) => `${v} TD`),
    top("Rushing yards", (s) => s.rushYds, (v) => `${v} yds`),
    top("Receiving yards", (s) => s.recYds, (v) => `${v} yds`),
    top("Sacks", (s) => s.sacks, (v) => `${v}`),
    top("Interceptions", (s) => s.ints, (v) => `${v}`),
  ];

  const history = state.history.slice().reverse().map((h) => {
    // The club may have moved since; its record sits under the code it used that year.
    const r = h.records[codeIn(state.userTeam, h.season)] ?? h.records[state.userTeam];
    return {
      season: h.season, champion: h.champion, runnerUp: h.runnerUp,
      userRecord: r ? rec(r) : null, userPlace: r?.place ?? null,
    };
  });

  return {
    meta: saveMeta(state),
    conferences,
    race,
    playoffTeams: n,
    week: { label: weekLabel, games: weekGames.map(gameLine) },
    bracket: state.schedule.filter((g) => g.type !== "REG").map(gameLine),
    leaders,
    history,
  };
}

/** Every club this season, for pickers. */
export function teamsView(state: LeagueState): Array<{ abbr: string; name: string; division: string }> {
  return allTeamsOf(state).map((t) => ({ abbr: t, name: teamName(t, state.season), division: divKey(divisionOf(t)) }));
}
