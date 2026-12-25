/**
 * The season loop: start a league from a bundle, play it a week at a time,
 * seed and play the playoffs, and hand the offseason to offseason.ts.
 *
 * Each regular-season week: every club dresses its healthy players in depth
 * chart order, the week's games are simmed, stats and injuries are booked,
 * long injuries go to injured reserve with a free agent signed in their
 * place, and players whose injuries heal come back. After the last week the
 * standings seed the playoffs (standings.ts); each round is simmed and the
 * next one set until the Super Bowl.
 *
 * Real results can be replayed instead of simmed (pass `results`), which is
 * how the tests check standings and the bracket against a real season.
 */
import type { SeasonBundle } from "../bundle";
import { eraFor } from "../eras";
import { fromState, type Rng } from "../rng";
import { seasonAge } from "../ratings";
import { champion, nextRound, type Round } from "../season/playoffs";
import { Standings } from "../season/standings";
import { allTeams } from "../season/teams";
import { simGame, type GameResult, type PlayerLine, type TeamStats } from "../sim/game";
import { drawInjuries } from "../sim/injuries";
import { buildLineup, leagueNorms, type Lineup } from "../sim/team";
import { POSITIONS, type Pos } from "../types";
import { ensureClasses, makeScouts, newScouting, scoutingWeek } from "./draft";
import { aiTradesThisWeek } from "./trades";
import {
  addEvent, bestFreeAgent, firstToCut, indexByTeam, releasePlayer, rosterOf, signFreeAgent, streetFreeAgent,
  type TeamIndex,
} from "./roster";
import {
  ENGINE_VERSION, type Difficulty, type GameScore, type LeagueGame, type LeaguePlayer,
  type LeagueState, type SeasonSummary,
} from "./state";

/** Weeks out that send a player to injured reserve (the club signs a replacement). */
export const IR_THRESHOLD = 6;

export interface NewLeagueOptions {
  team: string;
  difficulty: Difficulty;
  seed: number;
}

export function rngOf(state: LeagueState): Rng {
  return fromState(state.rng);
}

/** A new save from a season bundle. */
export function newLeague(bundle: SeasonBundle, o: NewLeagueOptions): LeagueState {
  if (!bundle.teams.some((t) => t.abbr === o.team)) throw new Error(`${o.team} is not a club in ${bundle.season}`);
  const players: Record<string, LeaguePlayer> = {};
  for (const p of bundle.players) {
    const estimated = !p.born;
    players[p.id] = {
      ...p,
      born: p.born ?? `${bundle.season - 22 - p.exp}-06-01`,
      ...(estimated ? { bornEstimated: true } : {}),
      injury: null,
    };
  }
  const teams: LeagueState["teams"] = {};
  for (const t of bundle.teams) teams[t.abbr] = { abbr: t.abbr, headCoach: t.headCoach, depth: {}, dead: [], irReturns: 0 };
  // Only the regular season: the bundle's playoff games would give the future away.
  const schedule: LeagueGame[] = bundle.schedule
    .filter((g) => g.type === "REG")
    .map((g) => ({
      id: g.id, season: bundle.season, week: g.week, type: "REG", home: g.home, away: g.away,
      roof: g.roof, temp: g.temp, wind: g.wind,
      result: g.homeScore != null && g.awayScore != null ? { homeScore: g.homeScore, awayScore: g.awayScore, overtime: false } : null,
    }));
  const state: LeagueState = {
    engineVersion: ENGINE_VERSION,
    seed: o.seed,
    rng: { a: o.seed >>> 0 },
    start: { season: bundle.season, week: Math.max(1, bundle.week) },
    season: bundle.season,
    week: Math.max(1, bundle.week),
    phase: "regular",
    userTeam: o.team,
    difficulty: o.difficulty,
    teams,
    players,
    schedule,
    seeds: null,
    norms: null,
    stats: {},
    teamStats: {},
    history: [],
    careers: {},
    events: [],
    nextId: 1,
    offseason: null,
    compPicks: [],
    pickMoves: [],
    prospects: {},
    futureClasses: (bundle.classes ?? []).filter((c) => c.season > bundle.season),
    scouting: newScouting(),
    draft: null,
    drafts: [],
  };
  makeScouts(state);
  ensureClasses(state);
  const index = indexByTeam(state);
  state.norms = leagueNorms(Object.keys(teams).map((t) => lineupFor(state, t, index)));
  return state;
}

/** Healthy players who dress this week. */
export function availablePlayers(state: LeagueState, abbr: string, index?: TeamIndex): LeaguePlayer[] {
  return rosterOf(state, abbr, "ACT", index).filter((p) => !p.injury);
}

export function lineupFor(state: LeagueState, abbr: string, index?: TeamIndex): Lineup {
  return buildLineup(abbr, availablePlayers(state, abbr, index), state.teams[abbr].depth);
}

/** Who dressed at each position, depth order: who the injury draw picks from. */
function dressedByPosition(state: LeagueState, abbr: string, index: TeamIndex): Partial<Record<Pos, string[]>> {
  const depth = state.teams[abbr].depth;
  const out: Partial<Record<Pos, string[]>> = {};
  const healthy = availablePlayers(state, abbr, index);
  for (const pos of POSITIONS) {
    const order = depth[pos] ?? [];
    const rank = (p: LeaguePlayer) => { const i = order.indexOf(p.id); return i < 0 ? Infinity : i; };
    out[pos] = healthy.filter((p) => p.pos === pos).sort((a, b) => rank(a) - rank(b) || b.ovr - a.ovr).map((p) => p.id);
  }
  return out;
}

function addStats(into: TeamStats, s: TeamStats) {
  for (const key of Object.keys(s) as Array<keyof TeamStats>) {
    const v = s[key];
    if (Array.isArray(v)) (v as number[]).forEach((x, i) => { (into[key] as number[])[i] += x; });
    else (into[key] as number) += v as number;
  }
}

function bookGame(state: LeagueState, r: GameResult) {
  [r.home, r.away].forEach((abbr, i) => {
    if (!state.teamStats[abbr]) state.teamStats[abbr] = JSON.parse(JSON.stringify(r.stats[i]));
    else addStats(state.teamStats[abbr], r.stats[i]);
  });
  for (const [id, l] of Object.entries(r.players)) {
    const cur = state.stats[id];
    if (!cur) { state.stats[id] = { ...l, games: 1 }; continue; }
    for (const key of Object.keys(l) as Array<keyof PlayerLine>) {
      if (key !== "team") (cur[key] as number) += l[key] as number;
    }
    cur.team = l.team;
    cur.games++;
  }
}

/** Heal a week, return players from injured reserve, and keep every club able to field a team. */
function weeklyHousekeeping(state: LeagueState) {
  scoutingWeek(state);
  aiTradesThisWeek(state, rngOf(state));
  const era = eraFor(state.season);
  for (const p of Object.values(state.players)) {
    if (!p.injury) continue;
    if (p.injury.season !== state.season || p.injury.week !== state.week) p.injury.weeks--;
    if (p.injury.weeks > 0) continue;
    p.injury = null;
    if (p.status === "RES" && p.team) {
      const team = state.teams[p.team];
      if (team.irReturns < era.irReturns) {
        const cut = firstToCut(state, p.team, new Set([p.id]));
        if (cut) releasePlayer(state, cut.id, "released");
        p.status = "ACT";
        team.irReturns++;
        addEvent(state, { kind: "return", team: p.team, player: p.id, text: `${p.name} returns to ${p.team} from injured reserve.` });
      }
    }
  }
  // Every club needs a healthy quarterback, kicker and punter.
  let index = indexByTeam(state);
  for (const abbr of Object.keys(state.teams)) {
    for (const pos of ["QB", "K", "P"] as Pos[]) {
      if (availablePlayers(state, abbr, index).some((p) => p.pos === pos)) continue;
      const fa = bestFreeAgent(state, pos) ?? streetFreeAgent(state, pos);
      const cut = firstToCut(state, abbr, new Set(), index);
      if (cut) releasePlayer(state, cut.id);
      signFreeAgent(state, abbr, fa.id, "signed (injury cover)");
      index = indexByTeam(state);
    }
  }
}

function applyInjuries(state: LeagueState, abbr: string, dressed: Partial<Record<Pos, string[]>>, rng: Rng) {
  for (const inj of drawInjuries(dressed, rng)) {
    const p = state.players[inj.id];
    p.injury = { weeks: inj.weeks, seasonEnding: inj.seasonEnding, season: state.season, week: state.week };
    const length = inj.seasonEnding ? "for the season" : inj.weeks === 1 ? "for a week" : `for ${inj.weeks} weeks`;
    addEvent(state, { kind: "injury", team: abbr, player: p.id, text: `${abbr} ${p.pos} ${p.name} is out ${length}.` });
    if (inj.weeks < IR_THRESHOLD || state.phase !== "regular") continue;
    p.status = "RES";
    addEvent(state, { kind: "ir", team: abbr, player: p.id, text: `${abbr} place ${p.name} on injured reserve.` });
    const fa = bestFreeAgent(state, p.pos);
    if (fa) signFreeAgent(state, abbr, fa.id, "signed (roster spot)");
  }
}

export type ResultSource = (g: LeagueGame) => GameScore | null;

function playGames(state: LeagueState, games: LeagueGame[], results?: ResultSource) {
  const rng = rngOf(state);
  const lineups: Record<string, Lineup> = {};
  const dressed: Record<string, Partial<Record<Pos, string[]>>> = {};
  const index = indexByTeam(state);
  for (const g of games) {
    for (const abbr of [g.home, g.away]) {
      lineups[abbr] ??= lineupFor(state, abbr, index);
      dressed[abbr] ??= dressedByPosition(state, abbr, index);
    }
  }
  for (const g of games) {
    const given = results?.(g);
    if (given) { g.result = given; continue; }
    const r = simGame({
      season: state.season, home: lineups[g.home], away: lineups[g.away], norms: state.norms!,
      roof: g.roof, temp: g.temp, wind: g.wind, playoff: g.type !== "REG", neutral: g.neutral,
    }, rng);
    g.result = { homeScore: r.homeScore, awayScore: r.awayScore, overtime: r.overtime };
    bookGame(state, r);
    applyInjuries(state, g.home, dressed[g.home], rng);
    applyInjuries(state, g.away, dressed[g.away], rng);
  }
}

const finals = (state: LeagueState) => state.schedule
  .filter((g) => g.type === "REG" && g.result)
  .map((g) => ({ home: g.home, away: g.away, homeScore: g.result!.homeScore, awayScore: g.result!.awayScore }));

export function standingsOf(state: LeagueState): Standings {
  // Coin tosses draw from their own stream so looking at the standings never moves the save's draws.
  let coin = (state.seed ^ (state.season * 2654435761)) >>> 0;
  const coinRng: Rng = () => { coin = (coin * 1664525 + 1013904223) >>> 0; return coin / 4294967296; };
  return new Standings(allTeamsOf(state), finals(state), coinRng);
}

export const allTeamsOf = (state: LeagueState) => Object.keys(state.teams);

export const lastRegularWeek = (state: LeagueState) =>
  Math.max(...state.schedule.filter((g) => g.type === "REG").map((g) => g.week));

const playoffPlayed = (state: LeagueState) => state.schedule
  .filter((g) => g.type !== "REG" && g.result)
  .map((g) => ({ round: g.type as Round, home: g.home, away: g.away, homeScore: g.result!.homeScore, awayScore: g.result!.awayScore }));

/** Close the season: the record book and the playoff history. */
function closeSeason(state: LeagueState) {
  const st = standingsOf(state);
  const records: SeasonSummary["records"] = {};
  for (const order of Object.values(st.divisions())) {
    order.forEach((t, i) => {
      const r = st.records[t];
      records[t] = { ...r.overall, pf: r.pf, pa: r.pa, place: i + 1 };
    });
  }
  const played = playoffPlayed(state);
  const champ = champion(played);
  const sb = played.find((g) => g.round === "SB");
  state.history.push({
    season: state.season,
    champion: champ,
    runnerUp: sb ? (champ === sb.home ? sb.away : sb.home) : null,
    seeds: state.seeds,
    records,
    playoffs: played,
  });
  if (champ) addEvent(state, { kind: "champion", team: champ, text: `${champ} win the Super Bowl.` });
  state.phase = "offseason";
  state.week = 0;
}

/**
 * Play the next week: a regular-season week, or a playoff round. In the
 * offseason this does nothing; call advanceOffseason (offseason.ts).
 */
export function simWeek(state: LeagueState, results?: ResultSource): void {
  if (state.phase === "offseason") return;
  if (state.phase === "regular") {
    const games = state.schedule.filter((g) => g.week === state.week && g.type === "REG" && !g.result);
    playGames(state, games, results);
    weeklyHousekeeping(state);
    if (state.week >= lastRegularWeek(state)) {
      const st = standingsOf(state);
      const n = eraFor(state.season).playoffTeams;
      state.seeds = { AFC: st.seeds("AFC", n), NFC: st.seeds("NFC", n) };
      state.phase = "playoffs";
      const first = nextRound(state.season, state.seeds, []);
      state.schedule.push(...first!.games.map((g) => ({ ...g, result: null })));
      state.week = first!.games[0].week;
      addEvent(state, { kind: "playoffs", text: `Playoff field set: ${state.seeds.AFC[0]} and ${state.seeds.NFC[0]} are the top seeds.` });
    } else {
      state.week++;
    }
    return;
  }
  const games = state.schedule.filter((g) => g.type !== "REG" && !g.result);
  playGames(state, games, results);
  weeklyHousekeeping(state);
  const next = nextRound(state.season, state.seeds!, playoffPlayed(state));
  if (!next) { closeSeason(state); return; }
  state.schedule.push(...next.games.map((g) => ({ ...g, result: null })));
  state.week = next.games[0].week;
}

/** Sim until the regular season ends (or the season, or a test says stop). */
export function simUntil(state: LeagueState, stop: (s: LeagueState) => boolean, results?: ResultSource, maxWeeks = 60): void {
  for (let i = 0; i < maxWeeks && !stop(state); i++) {
    if (state.phase === "offseason") break;
    simWeek(state, results);
  }
}

export const isRegularSeasonOver = (s: LeagueState) => s.phase !== "regular";
export const isSeasonOver = (s: LeagueState) => s.phase === "offseason";

/** A player's age this season. */
export const ageOf = (state: LeagueState, p: LeaguePlayer) => seasonAge(p.born, state.season);

export { allTeams };
