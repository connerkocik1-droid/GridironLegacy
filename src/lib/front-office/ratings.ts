/**
 * Ratings, worked out from what a player actually did.
 *
 * A rating here is not anybody's opinion copied in. Each position has a
 * production score built from its own season line, every qualified player is
 * ranked against his position that season, and the rank becomes a 40-99
 * overall on one curve. A small sample is pulled toward a prior from where he
 * was drafted, so a rookie with three good games is not rated as an All-Pro
 * and a man who missed the year keeps roughly what he had.
 *
 * Positions whose box score says little about them (the offensive line and
 * the punter, in the free data) are rated from availability and draft capital
 * until a better feed arrives; FRONT-OFFICE.md says which.
 */
import { clamp } from "./rng";
import type { Player, Pos } from "./types";

export interface SeasonLine {
  gp: number;
  /** Offensive or defensive snaps played, where known. */
  snaps?: number;
  pass?: { att: number; cmp: number; yds: number; td: number; int: number; sacks?: number; sackYds?: number };
  rush?: { att: number; yds: number; td: number };
  rec?: { tgt: number; rec: number; yds: number; td: number };
  kick?: { fg: number; fga: number; f50?: number; xp?: number; xpa?: number };
  punt?: { punts: number; net: number };
  def?: { tkl: number; sacks: number; int: number; pd: number; ff?: number; qbHits?: number; tfl?: number };
}

/** Age on a given day, from a birthday. */
export function ageOn(born: string, on: string): number {
  const b = new Date(born + "T00:00:00Z");
  const d = new Date(on.length === 10 ? on + "T00:00:00Z" : on);
  let years = d.getUTCFullYear() - b.getUTCFullYear();
  const m = d.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && d.getUTCDate() < b.getUTCDate())) years--;
  return years;
}

/** Age for a season: how old he is on September 1, when it starts. */
export const seasonAge = (born: string, season: number) => ageOn(born, `${season}-09-01`);

const per = (x: number, gp: number) => (gp > 0 ? x / gp : 0);

/**
 * One number per season line, higher is better, comparable only within a
 * position. The weights are this game's own: each says what the position is
 * paid to do, and the volume terms keep a man with ten snaps from leading
 * on efficiency alone.
 */
export function productionScore(pos: Pos, s: SeasonLine): number | null {
  const gp = s.gp;
  if (!gp) return null;
  switch (pos) {
    case "QB": {
      const p = s.pass;
      if (!p || p.att < 1) return null;
      const drops = p.att + (p.sacks ?? 0);
      // Adjusted net yards per dropback: touchdowns and interceptions priced
      // in, sacks counted as the failed dropbacks they are.
      const anya = (p.yds + 20 * p.td - 45 * p.int - (p.sackYds ?? 0)) / drops;
      const rushPg = per(s.rush?.yds ?? 0, gp) + 6 * per(s.rush?.td ?? 0, gp);
      return anya + 0.03 * rushPg + 0.04 * Math.min(35, per(p.att, gp));
    }
    case "RB": {
      const r = s.rush, c = s.rec;
      if (!r && !c) return null;
      const ypc = r && r.att ? r.yds / r.att : 0;
      const scrim = per((r?.yds ?? 0) + (c?.yds ?? 0), gp);
      const td = per((r?.td ?? 0) + (c?.td ?? 0), gp);
      return 0.6 * ypc + 0.035 * scrim + 0.9 * td;
    }
    case "WR":
    case "TE": {
      const c = s.rec;
      if (!c || !c.tgt) return null;
      const ypt = c.yds / c.tgt;
      const catchRate = c.rec / c.tgt;
      // Tight ends block too, which no box score sees; their curve is their own
      // because the percentile below is taken within position.
      return 0.05 * per(c.yds, gp) + 0.35 * ypt + 1.2 * per(c.td, gp) + 1.5 * catchRate;
    }
    case "K": {
      const k = s.kick;
      if (!k || !k.fga) return null;
      const xpPct = k.xpa ? (k.xp ?? 0) / k.xpa : 1;
      return 10 * (k.fg / k.fga) + 2 * xpPct + 0.4 * per(k.f50 ?? 0, gp);
    }
    case "P": {
      const pu = s.punt;
      if (!pu || !pu.punts) return null;
      return pu.net / pu.punts;
    }
    case "EDGE":
    case "DT": {
      const d = s.def;
      if (!d) return null;
      return 6 * per(d.sacks, gp) + 1.5 * per(d.qbHits ?? 0, gp) + 1 * per(d.tfl ?? 0, gp)
        + 0.2 * per(d.tkl, gp) + 3 * per(d.ff ?? 0, gp) + (pos === "DT" ? 0.4 * per(d.tkl, gp) : 0);
    }
    case "LB": {
      const d = s.def;
      if (!d) return null;
      return 0.45 * per(d.tkl, gp) + 3 * per(d.sacks, gp) + 1 * per(d.tfl ?? 0, gp)
        + 1.5 * per(d.pd, gp) + 4 * per(d.int, gp) + 3 * per(d.ff ?? 0, gp);
    }
    case "CB":
    case "S": {
      const d = s.def;
      if (!d) return null;
      return 3 * per(d.pd, gp) + 6 * per(d.int, gp) + (pos === "S" ? 0.25 : 0.12) * per(d.tkl, gp)
        + 3 * per(d.ff ?? 0, gp);
    }
    case "OT":
    case "IOL":
      // No free feed grades blocking. Availability is the honest signal left:
      // a lineman who plays every snap is one his coaches trust.
      return s.snaps != null ? per(s.snaps, gp) : null;
  }
}

/** Where a draft pick usually lands as a rookie, before he has played. */
export function ovrFromPick(pick: number | null | undefined): number {
  if (!pick) return 52;
  return clamp(Math.round(76 - 4.2 * Math.log(pick)), 50, 78);
}

/**
 * Rank to rating. The median qualified starter lands in the mid-70s, the top
 * of the league in the high 90s and the bottom near 50 — one curve for every
 * position, so a 90 means the same thing at quarterback and at safety.
 */
export function percentileToOvr(pct: number): number {
  return clamp(Math.round(45 + 54 * Math.pow(clamp(pct, 0, 1), 0.85)), 40, 99);
}

/** Games it takes before a season counts for as much as the prior. */
const SHRINK_GAMES = 6;
/** Fewer games than this and a line is not ranked at all. */
const QUALIFY_GAMES = 4;

export interface Rated { ovr: number; observed: number | null; weight: number }

/**
 * Rate everybody in one season at once. Each position is ranked against
 * itself among men with enough games; everyone else is placed by where his
 * score would rank, and every rating is pulled toward the prior by how little
 * he played.
 */
export function rateSeason(
  entries: { id: string; pos: Pos; line?: SeasonLine; prior?: number }[],
): Map<string, Rated> {
  const out = new Map<string, Rated>();
  const byPos = new Map<Pos, number[]>();
  const scored = entries.map((e) => {
    const score = e.line ? productionScore(e.pos, e.line) : null;
    if (score != null && (e.line?.gp ?? 0) >= QUALIFY_GAMES) {
      if (!byPos.has(e.pos)) byPos.set(e.pos, []);
      byPos.get(e.pos)!.push(score);
    }
    return { ...e, score };
  });
  byPos.forEach((list) => list.sort((a, b) => a - b));

  for (const e of scored) {
    const prior = e.prior ?? 60;
    const pool = byPos.get(e.pos);
    if (e.score == null || !pool || pool.length < 2) {
      out.set(e.id, { ovr: Math.round(prior), observed: null, weight: 0 });
      continue;
    }
    // Share of the qualified pool he beat, ties split.
    let below = 0, equal = 0;
    for (const x of pool) { if (x < e.score) below++; else if (x === e.score) equal++; }
    const pct = (below + equal / 2) / pool.length;
    const observed = percentileToOvr(pct);
    const gp = e.line?.gp ?? 0;
    const weight = gp / (gp + SHRINK_GAMES);
    out.set(e.id, { ovr: Math.round(weight * observed + (1 - weight) * prior), observed, weight });
  }
  return out;
}

/** Rating a player carries into a season, before any of it is played. */
export function carryForward(p: Pick<Player, "ovr" | "pick" | "exp">, rated?: Rated): number {
  if (!rated || rated.observed == null) return p.exp > 0 ? p.ovr : ovrFromPick(p.pick);
  return rated.ovr;
}
