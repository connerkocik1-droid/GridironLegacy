/**
 * Standings and the league's tie-breaking procedures.
 *
 * Win percentage counts a tie as half a win. Ties in the standings break by
 * the NFL's published order, for a division title and for a wild card:
 *
 *  Division: head-to-head, division record, record in common games,
 *  conference record, strength of victory, strength of schedule, combined
 *  ranking in points scored and allowed (conference, then league), net
 *  points in common games, net points in all games, coin toss.
 *
 *  Wild card: the division tiebreaker first leaves only each division's best
 *  club; then head-to-head (for three or more, only a sweep counts), record
 *  in conference games, common games (at least four), strength of victory,
 *  strength of schedule, combined rankings, net points in conference games,
 *  net points in all games, coin toss.
 *
 * Whenever a step separates the clubs, the procedure starts over with the
 * clubs still tied, the way the rule book says. Net touchdowns (a step the
 * rule book has before the coin toss) is left out: no real tie has ever gone
 * that far. The coin toss uses the save's seeded draws.
 */
import type { Rng } from "../rng";
import { divisionOf, divKey, type Conf } from "./teams";

export interface FinalScore {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
}

export interface Record3 { w: number; l: number; t: number }

export interface TeamRecord {
  abbr: string;
  conf: Conf;
  division: string;
  overall: Record3;
  home: Record3;
  away: Record3;
  div: Record3;
  confRec: Record3;
  pf: number;
  pa: number;
  streak: string;
}

const empty = (): Record3 => ({ w: 0, l: 0, t: 0 });
export const pct = (r: Record3) => {
  const g = r.w + r.l + r.t;
  return g ? (r.w + 0.5 * r.t) / g : 0;
};
const add = (r: Record3, us: number, them: number) => {
  if (us > them) r.w++; else if (us < them) r.l++; else r.t++;
};

/** Everyone's record from the regular-season games played so far. */
export function buildRecords(teams: string[], games: FinalScore[]): Record<string, TeamRecord> {
  const out: Record<string, TeamRecord> = {};
  const results: Record<string, string[]> = {};
  for (const abbr of teams) {
    const d = divisionOf(abbr);
    out[abbr] = {
      abbr, conf: d.conf, division: divKey(d),
      overall: empty(), home: empty(), away: empty(), div: empty(), confRec: empty(),
      pf: 0, pa: 0, streak: "",
    };
    results[abbr] = [];
  }
  for (const g of games) {
    const h = out[g.home], a = out[g.away];
    if (!h || !a) continue;
    add(h.overall, g.homeScore, g.awayScore); add(a.overall, g.awayScore, g.homeScore);
    add(h.home, g.homeScore, g.awayScore); add(a.away, g.awayScore, g.homeScore);
    if (h.division === a.division) { add(h.div, g.homeScore, g.awayScore); add(a.div, g.awayScore, g.homeScore); }
    if (h.conf === a.conf) { add(h.confRec, g.homeScore, g.awayScore); add(a.confRec, g.awayScore, g.homeScore); }
    h.pf += g.homeScore; h.pa += g.awayScore; a.pf += g.awayScore; a.pa += g.homeScore;
    const r = (us: number, them: number) => (us > them ? "W" : us < them ? "L" : "T");
    results[g.home].push(r(g.homeScore, g.awayScore));
    results[g.away].push(r(g.awayScore, g.homeScore));
  }
  for (const abbr of teams) {
    const res = results[abbr];
    if (!res.length) continue;
    const last = res[res.length - 1];
    let n = 0;
    for (let i = res.length - 1; i >= 0 && res[i] === last; i--) n++;
    out[abbr].streak = `${last}${n}`;
  }
  return out;
}

/** What the tiebreakers read: records plus every game, for the head-to-head and schedule steps. */
export class Standings {
  readonly records: Record<string, TeamRecord>;
  private readonly games: FinalScore[];
  private readonly coin: Rng;
  private readonly byTeam = new Map<string, FinalScore[]>();

  constructor(teams: string[], games: FinalScore[], coin: Rng) {
    this.games = games;
    this.records = buildRecords(teams, games);
    this.coin = coin;
    for (const t of teams) this.byTeam.set(t, []);
    for (const g of games) {
      this.byTeam.get(g.home)?.push(g);
      this.byTeam.get(g.away)?.push(g);
    }
  }

  private opp(g: FinalScore, t: string) { return g.home === t ? g.away : g.home; }
  private margin(g: FinalScore, t: string) {
    return g.home === t ? g.homeScore - g.awayScore : g.awayScore - g.homeScore;
  }

  /** Record in games among a set of clubs. */
  private recordAmong(t: string, set: Set<string>): Record3 {
    const r = empty();
    for (const g of this.byTeam.get(t) ?? []) {
      if (!set.has(this.opp(g, t))) continue;
      add(r, g.home === t ? g.homeScore : g.awayScore, g.home === t ? g.awayScore : g.homeScore);
    }
    return r;
  }

  private commonOpponents(tied: string[]): Set<string> {
    const sets = tied.map((t) => new Set((this.byTeam.get(t) ?? []).map((g) => this.opp(g, t))));
    const out = new Set<string>([...sets[0]].filter((x) => sets.every((s) => s.has(x))));
    for (const t of tied) out.delete(t);
    return out;
  }

  private strength(t: string, beatenOnly: boolean): number {
    let w = 0, n = 0;
    for (const g of this.byTeam.get(t) ?? []) {
      const m = this.margin(g, t);
      if (beatenOnly && m <= 0) {
        // A tie counts as half a win for strength of victory.
        if (m < 0) continue;
      }
      const o = this.records[this.opp(g, t)].overall;
      const weight = beatenOnly && m === 0 ? 0.5 : 1;
      w += weight * (o.w + 0.5 * o.t);
      n += weight * (o.w + o.l + o.t);
    }
    return n ? w / n : 0;
  }

  /** Rank (1 best) of a club in points scored plus its rank in points allowed, among `pool`. */
  private combinedRank(t: string, pool: string[]): number {
    const rank = (key: (x: TeamRecord) => number) => {
      const me = key(this.records[t]);
      return 1 + pool.filter((x) => key(this.records[x]) > me).length;
    };
    return rank((x) => x.pf) + rank((x) => -x.pa);
  }

  private netPoints(t: string, filter?: (opp: string) => boolean): number {
    let n = 0;
    for (const g of this.byTeam.get(t) ?? []) {
      if (filter && !filter(this.opp(g, t))) continue;
      n += this.margin(g, t);
    }
    return n;
  }

  /**
   * One step: a score per club (higher is better). Returns the clubs with the
   * best score, or null when the step does not separate them.
   */
  private step(tied: string[], score: (t: string) => number): string[] | null {
    const scores = tied.map((t) => score(t));
    const best = Math.max(...scores);
    const top = tied.filter((_, i) => Math.abs(scores[i] - best) < 1e-9);
    return top.length < tied.length ? top : null;
  }

  /** The club that wins a tie for a division. */
  private divisionWinner(tied: string[]): string {
    if (tied.length === 1) return tied[0];
    const set = new Set(tied);
    const conf = this.records[tied[0]].conf;
    const confTeams = Object.values(this.records).filter((r) => r.conf === conf).map((r) => r.abbr);
    const all = Object.keys(this.records);
    const common = this.commonOpponents(tied);
    const steps: Array<(t: string) => number> = [
      (t) => pct(this.recordAmong(t, set)),
      (t) => pct(this.records[t].div),
      (t) => pct(this.recordAmong(t, common)),
      (t) => pct(this.records[t].confRec),
      (t) => this.strength(t, true),
      (t) => this.strength(t, false),
      (t) => -this.combinedRank(t, confTeams),
      (t) => -this.combinedRank(t, all),
      (t) => this.netPoints(t, (o) => common.has(o)),
      (t) => this.netPoints(t),
    ];
    for (const s of steps) {
      const top = this.step(tied, s);
      if (top) return this.divisionWinner(top);
    }
    return tied[Math.floor(this.coin() * tied.length)];
  }

  /** The club that wins a tie for a wild card (or for seeding among division winners). */
  private wildCardWinner(tied: string[]): string {
    if (tied.length === 1) return tied[0];
    // Only the best club of each division stays in.
    const byDiv = new Map<string, string[]>();
    for (const t of tied) {
      const d = this.records[t].division;
      byDiv.set(d, [...(byDiv.get(d) ?? []), t]);
    }
    if ([...byDiv.values()].some((v) => v.length > 1)) {
      const survivors = [...byDiv.values()].map((v) => this.rankWithin(v, "division")[0]);
      if (survivors.length < tied.length) return this.wildCardWinner(survivors);
    }
    const set = new Set(tied);
    const conf = this.records[tied[0]].conf;
    const confTeams = Object.values(this.records).filter((r) => r.conf === conf).map((r) => r.abbr);
    const all = Object.keys(this.records);

    // Head-to-head: two clubs that met, or for more, a club that beat or lost to every other.
    if (tied.length === 2) {
      const a = this.recordAmong(tied[0], set);
      if (a.w + a.l + a.t > 0 && a.w !== a.l) return a.w > a.l ? tied[0] : tied[1];
    } else {
      for (const t of tied) {
        const others = tied.filter((x) => x !== t);
        const sweep = others.every((o) => {
          const r = this.recordAmong(t, new Set([o]));
          return r.w > 0 && r.l === 0 && r.t === 0;
        });
        if (sweep) return t;
      }
      for (const t of tied) {
        const others = tied.filter((x) => x !== t);
        const swept = others.every((o) => {
          const r = this.recordAmong(t, new Set([o]));
          return r.l > 0 && r.w === 0 && r.t === 0;
        });
        if (swept) return this.wildCardWinner(others);
      }
    }
    const common = this.commonOpponents(tied);
    const commonGames = (t: string) => {
      const r = this.recordAmong(t, common);
      return r.w + r.l + r.t;
    };
    const commonOk = tied.every((t) => commonGames(t) >= 4);
    const steps: Array<((t: string) => number) | null> = [
      (t) => pct(this.records[t].confRec),
      commonOk ? (t) => pct(this.recordAmong(t, common)) : null,
      (t) => this.strength(t, true),
      (t) => this.strength(t, false),
      (t) => -this.combinedRank(t, confTeams),
      (t) => -this.combinedRank(t, all),
      (t) => this.netPoints(t, (o) => this.records[o].conf === conf),
      (t) => this.netPoints(t),
    ];
    for (const s of steps) {
      if (!s) continue;
      const top = this.step(tied, s);
      if (top) return this.wildCardWinner(top);
    }
    return tied[Math.floor(this.coin() * tied.length)];
  }

  /** Order clubs best first: by win percentage, ties broken by the procedure. */
  rankWithin(teams: string[], mode: "division" | "wildcard"): string[] {
    const groups = new Map<number, string[]>();
    for (const t of teams) {
      const p = Math.round(pct(this.records[t].overall) * 1e6);
      groups.set(p, [...(groups.get(p) ?? []), t]);
    }
    const out: string[] = [];
    for (const p of [...groups.keys()].sort((a, b) => b - a)) {
      let left = groups.get(p)!.slice();
      while (left.length) {
        const win = mode === "division" ? this.divisionWinner(left) : this.wildCardWinner(left);
        out.push(win);
        left = left.filter((x) => x !== win);
      }
    }
    return out;
  }

  /** Each division, first place first. */
  divisions(): Record<string, string[]> {
    const byDiv = new Map<string, string[]>();
    for (const r of Object.values(this.records)) byDiv.set(r.division, [...(byDiv.get(r.division) ?? []), r.abbr]);
    const out: Record<string, string[]> = {};
    for (const [d, teams] of [...byDiv.entries()].sort()) out[d] = this.rankWithin(teams, "division");
    return out;
  }

  /** Playoff seeds for a conference: division winners first, then wild cards. */
  seeds(conf: Conf, playoffTeams: number): string[] {
    const divs = this.divisions();
    const winners: string[] = [];
    const rest: string[] = [];
    for (const [d, order] of Object.entries(divs)) {
      if (!d.startsWith(conf)) continue;
      winners.push(order[0]);
      rest.push(...order.slice(1));
    }
    const perConf = playoffTeams / 2;
    const seededWinners = this.rankWithin(winners, "wildcard");
    // Wild cards one at a time: after each pick the rest start over, since a
    // division's next club may now be its best remaining one.
    const wild: string[] = [];
    let pool = rest.slice();
    while (wild.length < perConf - 4 && pool.length) {
      const best = this.rankWithin(pool, "wildcard")[0];
      wild.push(best);
      pool = pool.filter((x) => x !== best);
    }
    return [...seededWinners, ...wild];
  }

  /** Every club best to worst within its conference, playoff clubs first. */
  conferenceOrder(conf: Conf, playoffTeams: number): string[] {
    const seeds = this.seeds(conf, playoffTeams);
    const rest = Object.values(this.records).filter((r) => r.conf === conf && !seeds.includes(r.abbr)).map((r) => r.abbr);
    return [...seeds, ...this.rankWithin(rest, "wildcard")];
  }
}
