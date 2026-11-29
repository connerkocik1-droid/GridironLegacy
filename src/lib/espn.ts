/**
 * ESPN's public site API. These endpoints are undocumented and carry no
 * contract — they can change shape without notice, so everything here parses
 * defensively and a failure degrades to an empty result rather than throwing.
 *
 * Run `node scripts/verify-espn.mjs` against a live game week before trusting
 * the field names below.
 */

import { toHealth, type Health } from "./health";
import { normalizeName } from "./player-names";

// Overridable so the parser can be exercised against a recorded response.
// Unset everywhere except a test harness, which is where it belongs.
const SITE =
  process.env.ESPN_API_BASE ?? "https://site.api.espn.com/apis/site/v2/sports/football/nfl";

export type SeasonType = 1 | 2 | 3; // preseason | regular | postseason

export interface Competitor {
  /** Points in each period, oldest first. Empty before kickoff. */
  linescores?: number[];
  abbrev: string;
  name: string;
  score: number;
  homeAway: "home" | "away";
  winner: boolean;
  logo: string;
}

export interface Game {
  id: string;
  date: string;
  week: number;
  /** 1 preseason, 2 regular, 3 postseason — as ESPN labelled the event. */
  seasonType: SeasonType;
  /** pre | in | post — ESPN's own state, not derived from the clock. */
  state: "pre" | "in" | "post";
  completed: boolean;
  statusDetail: string;
  home: Competitor | null;
  away: Competitor | null;
  /**
   * Where the ball is, while a game is being played. Null before kickoff,
   * after the whistle, and any time ESPN does not send it — every field on it
   * is optional for the same reason, and the gamecast draws its pitch only
   * when there is enough here to draw an honest one.
   */
  situation: Situation | null;
  /**
   * The quarter being played, 5 and up for overtime. Only while the game is
   * in progress; null before kickoff, after the whistle, and whenever ESPN
   * does not say.
   */
  period?: number | null;
  /** Seconds left in that quarter, on the same terms. */
  clock?: number | null;
}

/** The state of the current drive, as ESPN reports it. */
export interface Situation {
  /** Abbreviation of whoever has the ball. */
  possession: string;
  /** "2nd & 6 at NE 34", in ESPN's own words. */
  downDistanceText: string;
  down: number | null;
  distance: number | null;
  /**
   * 0 at the possessing team's own goal line, 100 at the one they are
   * attacking — ESPN's `yardLine` is already in that frame.
   */
  yardLine: number | null;
  /** The first-down marker, in the same frame. Null when there is not one. */
  lineToGain: number | null;
}

export interface PlayerStat {
  name: string;
  team: string;
  /** ESPN's stat group: passing, rushing, receiving, kicking, defensive… */
  group: string;
  /** Column label to value, read off the group's own `labels` array. */
  stats: Record<string, string>;
  /**
   * "QB", "TE" — when ESPN says. It often does not, and nothing that scores
   * points depends on it: a tight end and a receiver are scored identically.
   * It matters only for working out which slot a player could fill.
   */
  position?: string;
}

/**
 * One play that put points on the board.
 *
 * The box score cannot see several things fantasy scoring needs. It gives
 * field goals as "3/4" with a single LONG, so two fifty-yarders look like one.
 * It has no column at all for a two-point conversion or a safety. Those live
 * only in the scoring summary, as prose.
 *
 * So `text` is parsed — carefully, and never as the only source. Everything
 * read out of it is a correction applied on top of a score the box score can
 * already stand up on its own, so a change in ESPN's wording costs accuracy
 * rather than correctness.
 */
export interface ScoringPlay {
  /** ESPN's own abbreviation: TD, FG, SF, EP… */
  type: string;
  /** The abbreviation of the team that scored. */
  team: string;
  /** "Harrison Butker 54 Yd Field Goal" — free text, and treated as such. */
  text: string;
  /**
   * What this play was worth to the team that scored it, measured by how far
   * their running score moved rather than by what the play was called.
   *
   * This is the whole trick for extra points. ESPN folds the conversion into
   * the touchdown's own text, so a touchdown is worth six, seven or eight and
   * only the scoreboard says which. Eight means a two-point conversion was
   * good; prose never has to be trusted for that.
   */
  value: number;
}

/** A game's box score and its scoring summary, from one request. */
export interface GameDetail {
  stats: PlayerStat[];
  plays: ScoringPlay[];
  /**
   * Whole-team totals, by abbreviation: "totalYards", "turnovers" and the
   * rest of the row along the bottom of a box score.
   *
   * A defense is judged partly on what the other side gained, and that number
   * exists nowhere in the per-player lines — a hundred and forty rushing yards
   * spread over four backs has to be added up by somebody, and ESPN has
   * already done it.
   */
  teamTotals: Record<string, Record<string, string>>;
}

/**
 * ESPN telling this server to go away, per host.
 *
 * These endpoints owe us nothing, and in week 3 the scoreboard answered 403
 * twenty-three times in a week — each one from a request that had been fired
 * the moment the previous one was refused, by every phone polling a page. A
 * host that refuses (403) or says slow down (429) is left alone for a while:
 * thirty seconds, doubling with each refusal in a row up to ten minutes, or
 * whatever its Retry-After asks for. During that window a call fails at once
 * without going out, which is what gives the block a chance to lift, and a
 * success clears the count.
 *
 * Kept per host because the play-by-play lives on a different one, and a
 * scoreboard block is no reason to stop drawing the gamecast. Kept in memory,
 * per server instance, which is enough: the point is to stop the hammering,
 * not to coordinate it.
 */
const BACKOFF_BASE_MS = 30_000;
const BACKOFF_MAX_MS = 10 * 60_000;
const refusals = new Map<string, { until: number; strikes: number }>();

/** A request not made because ESPN refused this host too recently. */
export class EspnBackoffError extends Error {}

/** When a host may be asked again, or 0 if it may be asked now. For tests. */
export function espnBlockedUntil(url: string): number {
  return refusals.get(hostOf(url))?.until ?? 0;
}

/** Forgets every refusal. For tests. */
export function resetEspnBackoff(): void {
  refusals.clear();
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

async function getJson(url: string): Promise<unknown> {
  const host = hostOf(url);
  const refused = refusals.get(host);
  if (refused && Date.now() < refused.until) {
    throw new EspnBackoffError(
      `ESPN refused ${host} recently; not asking again until ${new Date(refused.until).toISOString()}`,
    );
  }

  const res = await fetch(url, {
    headers: { accept: "application/json" },
    // Live scores must not be served from a stale cache.
    cache: "no-store",
  });

  if (res.status === 403 || res.status === 429) {
    const strikes = Math.min((refused?.strikes ?? 0) + 1, 16);
    const asked = Number(res.headers.get("retry-after"));
    const wait =
      Number.isFinite(asked) && asked > 0 ? asked * 1000 : BACKOFF_BASE_MS * 2 ** (strikes - 1);
    refusals.set(host, { until: Date.now() + Math.min(BACKOFF_MAX_MS, wait), strikes });
  }
  if (!res.ok) throw new Error(`ESPN ${res.status} for ${url}`);

  if (refused) refusals.delete(host);
  return res.json();
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function competitorOf(raw: unknown): Competitor | null {
  const c = asRecord(raw);
  const team = asRecord(c.team);
  const abbrev = typeof team.abbreviation === "string" ? team.abbreviation : "";
  if (!abbrev) return null;

  return {
    abbrev,
    name: typeof team.displayName === "string" ? team.displayName : abbrev,
    score: Number(c.score ?? 0),
    homeAway: c.homeAway === "home" ? "home" : "away",
    winner: c.winner === true,
    logo: typeof team.logo === "string" ? team.logo : "",
    // Each period's points. Read defensively and dropped entirely if any of it
    // is not a number: a partial line score is worse than none, because the
    // header draws it in fixed columns and a gap silently shifts the rest.
    linescores: asArray(c.linescores)
      .map((raw) => Number(asRecord(raw).value))
      .filter((n) => Number.isFinite(n)),
  };
}

/**
 * Where the ball is.
 *
 * Guarded to the point of paranoia because it is the one part of the feed this
 * app has never read before and cannot be checked against a live response from
 * where it was written. Every field is allowed to be missing, and a situation
 * with no possession at all comes back null — so a wrong guess about the shape
 * costs the pitch graphic and nothing else.
 */
function situationOf(raw: unknown): Situation | null {
  const s = asRecord(raw);
  const possession = asRecord(s.possession);
  // ESPN sends possession as a team id on the scoreboard and sometimes as the
  // abbreviation; `possessionText` is the abbreviation either way.
  const abbrev =
    (typeof s.possessionText === "string" && s.possessionText) ||
    (typeof possession.abbreviation === "string" && possession.abbreviation) ||
    "";
  if (!abbrev) return null;

  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : null);

  return {
    possession: abbrev,
    downDistanceText:
      (typeof s.downDistanceText === "string" && s.downDistanceText) ||
      (typeof s.shortDownDistanceText === "string" && s.shortDownDistanceText) ||
      "",
    down: num(s.down),
    distance: num(s.distance),
    yardLine: num(s.yardLine),
    // ESPN sends this on some responses and not others. Where it is absent it
    // is simply the yard line plus what is needed, which is arithmetic rather
    // than a guess.
    lineToGain:
      num(s.lineToGain) ??
      (num(s.yardLine) != null && num(s.distance) != null
        ? Number(s.yardLine) + Number(s.distance)
        : null),
  };
}

/**
 * Every game for a week, with live state and score. Omit `week` for the
 * scoreboard ESPN considers current.
 *
 * `seasonType` null asks ESPN for whatever is on right now rather than naming
 * a part of the season — in August that is the preseason, in January the
 * playoffs. Fantasy scoring must never do that (a preseason box score would
 * award points for a snap nobody's starters took), so it stays pinned to the
 * regular season by default and only the read-only scoreboard passes null.
 */
export async function fetchScoreboard(
  week?: number,
  seasonType: SeasonType | null = 2,
  year?: number,
): Promise<Game[]> {
  const params = new URLSearchParams();
  if (week != null) params.set("week", String(week));
  if (seasonType != null) params.set("seasontype", String(seasonType));
  if (year != null) params.set("dates", String(year));

  const body = asRecord(await getJson(`${SITE}/scoreboard?${params}`));

  return asArray(body.events).flatMap((raw): Game[] => {
    const event = asRecord(raw);
    const comp = asRecord(asArray(event.competitions)[0]);
    const status = asRecord(comp.status ?? event.status);
    const type = asRecord(status.type);
    const competitors = asArray(comp.competitors).map(competitorOf);

    const state = type.state === "in" || type.state === "post" ? type.state : "pre";

    // The quarter and what is left of it, which the scoreboard has always sent
    // and this used to drop. The win probability needs them: without the clock
    // a man on nought with two minutes left looked exactly like a man on nought
    // at kickoff. Kept only for a game being played, and only when numeric.
    const live = state === "in";
    const period = Number(status.period);
    const clock = Number(status.clock);

    // The event says which part of the season it belongs to. Trusting that
    // rather than the request matters when nothing was requested: asking ESPN
    // for "now" has to come back saying what "now" turned out to be.
    const labelled = Number(asRecord(event.season).type);
    const eventSeasonType: SeasonType =
      labelled === 1 || labelled === 2 || labelled === 3
        ? (labelled as SeasonType)
        : (seasonType ?? 2);

    return [
      {
        id: String(event.id ?? ""),
        date: typeof event.date === "string" ? event.date : "",
        week: Number(asRecord(event.week).number ?? week ?? 0),
        seasonType: eventSeasonType,
        state,
        completed: type.completed === true,
        statusDetail: typeof type.shortDetail === "string" ? type.shortDetail : "",
        home: competitors.find((c) => c?.homeAway === "home") ?? null,
        away: competitors.find((c) => c?.homeAway === "away") ?? null,
        // Only while it is being played. A situation left on a finished game
        // would draw a pitch with the ball frozen wherever the last snap died.
        situation: state === "in" ? situationOf(comp.situation) : null,
        period: live && Number.isFinite(period) && period >= 1 ? period : null,
        clock: live && status.clock != null && Number.isFinite(clock) && clock >= 0 ? clock : null,
      },
    ];
  });
}

/**
 * A game's box score and scoring summary, from the one request that carries
 * both. Everything fantasy scoring needs about a game comes from here.
 */
export async function fetchGameDetail(eventId: string): Promise<GameDetail> {
  const body = asRecord(await getJson(`${SITE}/summary?event=${encodeURIComponent(eventId)}`));
  // Positions come from the roster block rather than from the box score,
  // which carries them only sometimes. Read first, so the box score can be
  // filled in from it as it is parsed.
  const positions = readRosterPositions(body);

  return {
    stats: readBoxScore(body, positions),
    plays: readScoringPlays(body),
    teamTotals: readTeamTotals(body),
  };
}

/**
 * Per-player statistics for one game.
 *
 * Kept as its own entry point because the verification script and the tests
 * ask for exactly this and nothing else.
 */
export async function fetchGameStats(eventId: string): Promise<PlayerStat[]> {
  return (await fetchGameDetail(eventId)).stats;
}

/**
 * ESPN returns each stat group as a `labels` array plus a parallel `stats`
 * array per athlete, so the two are zipped by name here rather than read by
 * fixed position.
 */
function readBoxScore(
  body: Record<string, unknown>,
  positions: Map<string, string> = new Map(),
): PlayerStat[] {
  const out: PlayerStat[] = [];

  for (const rawTeam of asArray(asRecord(body.boxscore).players)) {
    const teamBlock = asRecord(rawTeam);
    const team = asRecord(teamBlock.team);
    const abbrev = typeof team.abbreviation === "string" ? team.abbreviation : "";

    for (const rawGroup of asArray(teamBlock.statistics)) {
      const group = asRecord(rawGroup);
      const labels = asArray(group.labels).map(String);
      const groupName = typeof group.name === "string" ? group.name : "";

      for (const rawAthlete of asArray(group.athletes)) {
        const entry = asRecord(rawAthlete);
        const athlete = asRecord(entry.athlete);
        const name = typeof athlete.displayName === "string" ? athlete.displayName : "";
        if (!name) continue;

        const values = asArray(entry.stats).map(String);
        const stats: Record<string, string> = {};
        labels.forEach((label, i) => {
          if (values[i] != null) stats[label] = values[i];
        });

        // The box score's own position when it has one, the team sheet's
        // when it does not. Between them a player should never have to be
        // guessed at from the columns he appears in.
        const stated = asRecord(athlete.position).abbreviation;
        const id = typeof athlete.id === "string" || typeof athlete.id === "number"
          ? String(athlete.id)
          : "";
        const position =
          (typeof stated === "string" && stated ? stated : "") ||
          (id ? positions.get(`#${id}`) : undefined) ||
          positions.get(name.toLowerCase()) ||
          undefined;

        out.push({ name, team: abbrev, group: groupName, stats, position });
      }
    }
  }

  return out;
}

/**
 * Every player named on either team sheet, and what he plays.
 *
 * The box score is a set of stat tables and only sometimes says what position
 * a man plays; the roster block is the team sheet and always does. Keyed twice
 * — by athlete id and by lower-cased name — because the id is exact when it is
 * there and the name is all there is when it is not.
 */
function readRosterPositions(body: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>();

  const note = (key: string, position: string) => {
    if (!key || !position) return;
    if (!out.has(key)) out.set(key, position);
  };

  for (const rawTeam of asArray(body.rosters)) {
    for (const rawEntry of asArray(asRecord(rawTeam).roster)) {
      const entry = asRecord(rawEntry);
      const athlete = asRecord(entry.athlete);

      // The position hangs off the entry on some responses and off the
      // athlete on others.
      const position =
        asRecord(entry.position).abbreviation ?? asRecord(athlete.position).abbreviation;
      if (typeof position !== "string" || !position) continue;

      const id = athlete.id ?? entry.playerId;
      if (typeof id === "string" || typeof id === "number") note(`#${id}`, position);

      const name = athlete.displayName ?? athlete.fullName;
      if (typeof name === "string") note(name.toLowerCase(), position);
    }
  }

  return out;
}

/**
 * The team-total row, keyed by ESPN's own stat names ("totalYards",
 * "netPassingYards", "rushingYards"…).
 */
function readTeamTotals(body: Record<string, unknown>): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};

  for (const raw of asArray(asRecord(body.boxscore).teams)) {
    const block = asRecord(raw);
    const abbrev = asRecord(block.team).abbreviation;
    if (typeof abbrev !== "string" || !abbrev) continue;

    const totals: Record<string, string> = {};
    for (const rawStat of asArray(block.statistics)) {
      const stat = asRecord(rawStat);
      const name = typeof stat.name === "string" ? stat.name : "";
      const value = stat.displayValue;
      if (name && (typeof value === "string" || typeof value === "number")) {
        totals[name] = String(value);
      }
    }

    out[abbrev] = totals;
  }

  return out;
}

/**
 * The scoring summary: every play that changed the score, in ESPN's own words.
 *
 * `value` is read from ESPN rather than inferred from the type, because a
 * touchdown play's value already folds in whatever followed it — seven with
 * the extra point, eight with a two-point conversion, six when the kick was
 * missed. That arithmetic is what makes the conversion recoverable at all.
 */
function readScoringPlays(body: Record<string, unknown>): ScoringPlay[] {
  const out: ScoringPlay[] = [];

  // The scoreboard after the previous scoring play, which is what makes the
  // next one's value a subtraction.
  let home = 0;
  let away = 0;

  const competitors = asArray(asRecord(asArray(asRecord(body.header).competitions)[0]).competitors);
  const homeAbbrev = abbrevOfSide(competitors, "home");

  for (const raw of asArray(body.scoringPlays)) {
    const play = asRecord(raw);
    const type = asRecord(play.type);
    const team = asRecord(play.team);

    const text = typeof play.text === "string" ? play.text : "";

    const nextHome = Number(play.homeScore ?? home);
    const nextAway = Number(play.awayScore ?? away);
    const abbrev = typeof team.abbreviation === "string" ? team.abbreviation : "";

    // Whichever side's total moved is the side that scored, so the value holds
    // even when the play carries no usable team.
    const homeDelta = nextHome - home;
    const awayDelta = nextAway - away;
    const scored = abbrev && homeAbbrev ? (abbrev === homeAbbrev ? homeDelta : awayDelta)
      : Math.max(homeDelta, awayDelta);

    home = Number.isFinite(nextHome) ? nextHome : home;
    away = Number.isFinite(nextAway) ? nextAway : away;

    if (!text) continue;

    out.push({
      type: typeof type.abbreviation === "string" ? type.abbreviation : "",
      // The summary identifies the scoring team by id on some responses and by
      // abbreviation on others; only the abbreviation is any use downstream.
      team: abbrev,
      text,
      // Falls back to what ESPN called the play when the running score is
      // missing or went backwards, which would otherwise read as a value of 0.
      value: Number.isFinite(scored) && scored > 0 ? scored : Number(play.scoreValue ?? 0),
    });
  }

  return out;
}

/** The abbreviation of the home or away competitor in a summary header. */
function abbrevOfSide(competitors: unknown[], side: "home" | "away"): string {
  for (const raw of competitors) {
    const c = asRecord(raw);
    if (c.homeAway !== side) continue;
    const team = asRecord(c.team);
    if (typeof team.abbreviation === "string") return team.abbreviation;
  }
  return "";
}

/**
 * The league's injury report.
 *
 * A separate endpoint from everything else here, and the only one whose answer
 * is about a player rather than about a game. ESPN groups it by team, each with
 * a list of the men who are on it; anybody not on it is fit, which is why the
 * absence of a name is as meaningful as the presence of one.
 */
export interface InjuryReport {
  /** ESPN's own status word: "Questionable", "Injured Reserve", "Out"… */
  status: string;
  /** The line ESPN prints under it, when it prints one. */
  detail: string;
  name: string;
  team: string;
}

export async function fetchInjuries(): Promise<InjuryReport[]> {
  const body = asRecord(await getJson(`${SITE}/injuries`));
  const out: InjuryReport[] = [];

  for (const rawTeam of asArray(body.injuries)) {
    const block = asRecord(rawTeam);
    const teamName = typeof block.displayName === "string" ? block.displayName : "";

    for (const rawEntry of asArray(block.injuries)) {
      const entry = asRecord(rawEntry);
      const athlete = asRecord(entry.athlete);

      const name = typeof athlete.displayName === "string" ? athlete.displayName : "";
      if (!name) continue;

      // The status hangs off the entry as a string on some responses and as a
      // { name } object on others.
      const type = asRecord(entry.type);
      const status =
        (typeof entry.status === "string" ? entry.status : "") ||
        (typeof type.description === "string" ? type.description : "") ||
        (typeof type.name === "string" ? type.name : "");

      const shortComment = asRecord(entry.details).type;

      out.push({
        name,
        team: teamName,
        status,
        detail:
          (typeof entry.shortComment === "string" ? entry.shortComment : "") ||
          (typeof shortComment === "string" ? shortComment : ""),
      });
    }
  }

  return out;
}

/* ------------------------------------------------- injuries, second source -
 *
 * The league report above is ESPN's injuries page, and it lags. It is rebuilt
 * from the teams' official practice reports, so a player hurt on a Sunday can
 * be missing from it until his club files on Wednesday — and a club with a
 * late or short week can be missing from it altogether. Each team's roster
 * carries its own injuries and roster status, updated with the depth chart
 * rather than with the report, so it often knows first.
 *
 * Neither is trusted alone: the merged report takes, for every player, the
 * more serious of what the two say. A player either source calls fit, and the
 * other does not mention, stays fit.
 */

/** Every NFL club's abbreviation, as ESPN's roster URLs take them. */
const ESPN_TEAMS = [
  "ARI", "ATL", "BAL", "BUF", "CAR", "CHI", "CIN", "CLE", "DAL", "DEN", "DET", "GB", "HOU", "IND", "JAX", "KC",
  "LV", "LAC", "LAR", "MIA", "MIN", "NE", "NO", "NYG", "NYJ", "PHI", "PIT", "SF", "SEA", "TB", "TEN", "WSH",
];

const SEVERITY: Record<Health, number> = { active: 0, questionable: 1, out: 2, ir: 3, suspended: 4 };
const worse = (a: string, b: string) => (SEVERITY[toHealth(b)] > SEVERITY[toHealth(a)] ? b : a);

/** A word from a field ESPN writes as a string on some responses and an object on others. */
const wordOf = (raw: unknown): string => {
  if (typeof raw === "string") return raw;
  const r = asRecord(raw);
  for (const k of ["description", "name", "type", "abbreviation"]) {
    if (typeof r[k] === "string" && r[k]) return r[k] as string;
  }
  return "";
};

/**
 * One club's injuries, from its roster: each athlete's own injury entries and
 * his roster status ("Injured Reserve", "Suspended", "Out"…). An athlete whose
 * words all read as fit is left out, the same as the league report leaves him.
 */
export function injuriesFromRoster(body: unknown, team: string): InjuryReport[] {
  const out: InjuryReport[] = [];
  const read = (raw: unknown) => {
    const athlete = asRecord(raw);
    const name = typeof athlete.displayName === "string" ? athlete.displayName : typeof athlete.fullName === "string" ? athlete.fullName : "";
    if (!name) return;
    const words: string[] = [];
    for (const rawInjury of asArray(athlete.injuries)) {
      const injury = asRecord(rawInjury);
      words.push(wordOf(injury.status), wordOf(injury.type), wordOf(asRecord(injury.details).fantasyStatus));
    }
    const status = asRecord(athlete.status);
    const rosterWord = wordOf(status.name) || wordOf(status.type);
    if (rosterWord && toHealth(rosterWord) !== "active") words.push(rosterWord);
    const status_ = words.filter(Boolean).reduce((a, b) => worse(a, b), "");
    if (!status_ || toHealth(status_) === "active") return;
    const first = asRecord(asArray(athlete.injuries)[0]);
    const detail =
      (typeof first.shortComment === "string" ? first.shortComment : "") ||
      (typeof asRecord(first.details).type === "string" ? (asRecord(first.details).type as string) : "");
    out.push({ name, team, status: status_, detail });
  };
  for (const rawGroup of asArray(asRecord(body).athletes)) {
    const group = asRecord(rawGroup);
    const items = asArray(group.items);
    if (items.length) items.forEach(read);
    else read(rawGroup);
  }
  return out;
}

/** Every club's roster injuries. A club that cannot be fetched is skipped, never fatal. */
export async function fetchRosterInjuries(): Promise<InjuryReport[]> {
  const sheets = await Promise.all(
    ESPN_TEAMS.map(async (team) => {
      try {
        return injuriesFromRoster(await getJson(`${SITE}/teams/${team.toLowerCase()}/roster`), team);
      } catch (err) {
        console.warn(`[espn] roster injuries for ${team} failed`, err);
        return [];
      }
    }),
  );
  return sheets.flat();
}

/**
 * Both sources as one report, keyed by player: the more serious designation
 * wins, and the league report's note is kept where it has one, being the
 * fuller of the two. The source each entry came from is kept for the screens
 * that say where a designation came from.
 */
export function mergeInjuryReports(report: readonly InjuryReport[], rosters: readonly InjuryReport[]): (InjuryReport & { source: "report" | "roster" })[] {
  const merged = new Map<string, InjuryReport & { source: "report" | "roster" }>();
  for (const entry of report) {
    const key = normalizeName(entry.name);
    if (key) merged.set(key, { ...entry, source: "report" });
  }
  for (const entry of rosters) {
    const key = normalizeName(entry.name);
    if (!key) continue;
    const have = merged.get(key);
    if (!have) merged.set(key, { ...entry, source: "roster" });
    else if (worse(have.status, entry.status) !== have.status)
      merged.set(key, { ...have, status: entry.status, detail: have.detail || entry.detail, source: "roster" });
  }
  return [...merged.values()];
}

let mergedCache: { at: number; entries: (InjuryReport & { source: "report" | "roster" })[] } | null = null;
const MERGED_TTL_MS = 10 * 60 * 1000;

/**
 * The injury report every caller should read: the league report and the 32
 * rosters, merged. Throws if the league report itself cannot be read — an
 * outage must never look like a healthy league, which is the rule the nightly
 * sync is built on. The rosters only ever add to it. Held for ten minutes per
 * server, because a profile opened in a hurry should not cost 33 requests.
 */
export async function fetchInjuryReport(): Promise<(InjuryReport & { source: "report" | "roster" })[]> {
  if (mergedCache && Date.now() - mergedCache.at < MERGED_TTL_MS) return mergedCache.entries;
  const [report, rosters] = await Promise.all([fetchInjuries(), fetchRosterInjuries()]);
  const entries = mergeInjuryReports(report, rosters);
  mergedCache = { at: Date.now(), entries };
  return entries;
}

/** Empties the merged report's cache. Exported for tests. */
export function forgetInjuryReport(): void {
  mergedCache = null;
}

/* ------------------------------------------------------------------ rosters -
 *
 * Where a position comes from when the game itself will not say.
 *
 * A game summary states a position in two places and neither is reliable: the
 * box score's athlete objects are often trimmed to an id and a name, and the
 * `rosters` block is absent from plenty of preseason responses. What is left
 * is the team sheet — /teams/{abbrev}/roster — which is the one NFL endpoint
 * that always carries `position.abbreviation`, for every player on the club
 * rather than only the ones who recorded a statistic.
 *
 * Fetching it is the difference between knowing a man is a tight end and
 * guessing from the fact that he caught a pass. The guess cannot tell a tight
 * end from a receiver or a fullback from a back, which is exactly the
 * distinction a lineup slot turns on, so guessing is worse than not knowing.
 */

/** A team sheet, keyed by athlete id and by lower-cased name. */
export type PositionIndex = Map<string, string>;

interface CachedRoster {
  positions: PositionIndex;
  at: number;
}

/**
 * Team sheets barely move inside a week and this is read on the path that
 * refreshes live scores every twenty seconds. Six hours means one fetch per
 * club per session rather than one per refresh, and a signing that lands
 * mid-afternoon is picked up by the evening.
 */
const ROSTER_TTL_MS = 6 * 60 * 60 * 1000;

const rosterCache = new Map<string, CachedRoster>();

/** Empties the cache. Exported for tests, which must not inherit each other's. */
export function forgetTeamRosters(): void {
  rosterCache.clear();
}

/**
 * Every player on one club, and what he plays.
 *
 * ESPN groups the squad into offense, defense and special teams on this
 * endpoint, and returns a flat list on some responses, so both shapes are
 * read. A club that cannot be fetched yields an empty sheet rather than
 * throwing: a missing position costs a slot label, and nothing here is worth
 * failing a whole week's scoring over.
 */
export async function fetchTeamRoster(team: string): Promise<PositionIndex> {
  const abbrev = team.trim().toUpperCase();
  const out: PositionIndex = new Map();
  if (!abbrev) return out;

  const cached = rosterCache.get(abbrev);
  if (cached && Date.now() - cached.at < ROSTER_TTL_MS) return cached.positions;

  let body: Record<string, unknown>;
  try {
    body = asRecord(await getJson(`${SITE}/teams/${abbrev.toLowerCase()}/roster`));
  } catch (err) {
    console.error(`[espn] team sheet for ${abbrev} failed`, err);
    return out;
  }

  const note = (key: unknown, position: unknown) => {
    if (typeof position !== "string" || !position) return;
    if (typeof key === "string") {
      if (key && !out.has(key.toLowerCase())) out.set(key.toLowerCase(), position);
    } else if (typeof key === "number") {
      out.set(`#${key}`, position);
    }
  };

  const readAthlete = (raw: unknown) => {
    const athlete = asRecord(raw);
    const position = asRecord(athlete.position).abbreviation;
    if (typeof position !== "string" || !position) return;

    const id = athlete.id;
    if (typeof id === "string" || typeof id === "number") {
      if (!out.has(`#${id}`)) out.set(`#${id}`, position);
    }
    note(athlete.displayName, position);
    note(athlete.fullName, position);
  };

  for (const rawGroup of asArray(body.athletes)) {
    const group = asRecord(rawGroup);
    const items = asArray(group.items);
    // Grouped by unit on most responses, flat on some. A flat entry is an
    // athlete in its own right and has no `items` to walk.
    if (items.length) items.forEach(readAthlete);
    else readAthlete(rawGroup);
  }

  rosterCache.set(abbrev, { positions: out, at: Date.now() });
  return out;
}

/**
 * Fills in the positions a game did not state, from the team sheets.
 *
 * What comes back holds one guarantee the input does not: if a position is
 * known for a player from any source at all — one of his own rows, or his
 * club's sheet — then every row of his carries it. A caller reading a single
 * row therefore never has to go looking through the others.
 *
 * Only the clubs with a man nobody has named are fetched, and a game whose box
 * score labelled everybody costs no requests. The stats come back as a new
 * array; the input is left alone.
 */
export async function withTeamPositions(stats: PlayerStat[]): Promise<PlayerStat[]> {
  // A player appears once per stat group he features in, so a missing position
  // is a property of the man rather than of the row: a back carrying "RB" on
  // his rushing line and nothing on his fumbles line does not need looking up.
  // Deciding this per row instead would fetch a club's sheet for a player it
  // already had, which on a thirteen-game Sunday is a request per club per
  // refresh for no answer that was not already in hand.
  const key = (s: PlayerStat) => `${s.team}|${s.name.toLowerCase()}`;

  const known = new Map<string, string>();
  for (const stat of stats) {
    if (stat.position && !known.has(key(stat))) known.set(key(stat), stat.position);
  }

  // Only the clubs with a man nobody has named are asked, and a game that
  // labelled everybody asks nobody at all — which is most regular-season
  // games, and the case this must not make expensive.
  const gaps = stats.filter((s) => !known.has(key(s)));
  const sheets = new Map<string, PositionIndex>();

  if (gaps.length) {
    const teams = [...new Set(gaps.map((s) => s.team).filter(Boolean))];
    await Promise.all(
      teams.map(async (team) => {
        sheets.set(team, await fetchTeamRoster(team));
      }),
    );
  }

  return stats.map((stat) => {
    if (stat.position) return stat;
    const found =
      known.get(key(stat)) ?? sheets.get(stat.team)?.get(stat.name.toLowerCase());
    return found ? { ...stat, position: found } : stat;
  });
}

/* ------------------------------------------------------------ play by play -
 *
 * The summary endpoint carries `scoringPlays` — every play that changed the
 * score, which is what fantasy scoring needs and all it has ever used. This is
 * the other thing: every play of the game, from ESPN's core API.
 *
 * A different host and a different shape, so it is kept apart from everything
 * above rather than folded in. Two differences matter. The core API names a
 * team by a `$ref` URL rather than an abbreviation, so the id is read out of
 * the URL and mapped by the caller, who already knows which clubs are playing.
 * And it paginates, so a game of a hundred and sixty plays arrives in pages.
 *
 * Nothing that scores points reads this. It is the drive feed — "what just
 * happened" — and a live box score is still the right source for a stat line.
 */

const CORE =
  process.env.ESPN_CORE_API_BASE ??
  "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl";

export interface Play {
  id: string;
  /** ESPN's ordering within the game; lexicographically sortable as it comes. */
  sequence: string;
  /** "Rush", "Pass Reception", "Field Goal Good"… */
  type: string;
  text: string;
  /** Quarter, from 1. Overtime is 5. */
  period: number;
  /** "12:04" — the game clock when the play began. */
  clock: string;
  /** The club that had the ball, by ESPN team id. Empty when it said nothing. */
  teamId: string;
  scoring: boolean;
  homeScore: number;
  awayScore: number;
}

/**
 * How many pages to walk before giving up.
 *
 * A game is about two at the limit this asks for, and the loop stops itself on
 * ESPN's own pageCount long before this — so the only job left is to stop an
 * undocumented API from paging for ever. Twelve rather than six because the
 * cost of being wrong is asymmetric: an extra page is one request, and a page
 * short is the end of the game missing.
 */
const MAX_PAGES = 12;

/**
 * Every play of one game, oldest first.
 *
 * Returns what it managed to read rather than throwing: a drive feed that is
 * one page short is still a drive feed, and nothing downstream of this scores
 * points. A game that has not kicked off yields an empty list.
 */
export async function fetchPlayByPlay(eventId: string, competitionId = eventId): Promise<Play[]> {
  const out: Play[] = [];

  for (let page = 1; page <= MAX_PAGES; page++) {
    let body: Record<string, unknown>;
    try {
      body = asRecord(
        await getJson(
          `${CORE}/events/${eventId}/competitions/${competitionId}/plays?limit=300&page=${page}`,
        ),
      );
    } catch (err) {
      console.error(`[espn] play-by-play page ${page} of ${eventId} failed`, err);
      break;
    }

    const items = asArray(body.items);
    for (const raw of items) out.push(readPlay(raw));

    const pageCount = Number(body.pageCount ?? 1);
    if (!items.length || !Number.isFinite(pageCount) || page >= pageCount) break;

    // The cap is a safety stop, not a budget, and hitting it drops the NEWEST
    // plays — the pages arrive oldest first. Silently that looks exactly like
    // a game that stopped, so it says so.
    if (page === MAX_PAGES) {
      console.error(
        `[espn] play feed for ${eventId} truncated at ${MAX_PAGES} pages of ${pageCount}`,
      );
    }
  }

  return out.sort(bySequence);
}

/**
 * Play order, from sequence strings of any width.
 *
 * These were believed to be zero-padded to a fixed width, and a plain string
 * compare is right exactly while that holds. Unpadded, it is not merely
 * imprecise — it is wrong at the end, which is the end anybody looks at:
 * "9" sorts above "160", so the last play of the sorted feed becomes play
 * nine and stays there. A gamecast whose LAST PLAY card stops updating a few
 * minutes into the first quarter is this line.
 *
 * Leading zeros come off and the shorter number is the smaller one, which is
 * numeric order for non-negative integers however they are written — and it
 * gets there without parsing, because some of these are longer than a safe
 * integer. For the padded feed the comparison is unchanged: equal widths fall
 * straight through to the same string compare as before.
 */
export function bySequence(a: { sequence: string }, b: { sequence: string }): number {
  const x = a.sequence.replace(/^0+(?=.)/, "");
  const y = b.sequence.replace(/^0+(?=.)/, "");
  if (x.length !== y.length) return x.length - y.length;
  return x < y ? -1 : x > y ? 1 : 0;
}

function readPlay(raw: unknown): Play {
  const play = asRecord(raw);
  const type = asRecord(play.type);

  return {
    id: String(play.id ?? ""),
    sequence: String(play.sequenceNumber ?? play.id ?? ""),
    type: typeof type.text === "string" ? type.text : "",
    text: typeof play.text === "string" ? play.text : "",
    period: Number(asRecord(play.period).number ?? 0) || 0,
    clock: (() => {
      const value = asRecord(play.clock).displayValue;
      return typeof value === "string" ? value : "";
    })(),
    teamId: teamIdFromRef(asRecord(play.team).$ref),
    scoring: play.scoringPlay === true,
    homeScore: Number(play.homeScore ?? 0) || 0,
    awayScore: Number(play.awayScore ?? 0) || 0,
  };
}

/**
 * The team id out of a core-API reference URL.
 *
 * The core API hands back `.../teams/12?lang=en&region=us` where the site API
 * would simply have said "KC". Following the reference would be a request per
 * play; the id is in the URL, and the caller already knows which two clubs are
 * on the field.
 */
export function teamIdFromRef(ref: unknown): string {
  if (typeof ref !== "string") return "";
  const match = /\/teams\/(\d+)/.exec(ref);
  return match ? match[1] : "";
}
