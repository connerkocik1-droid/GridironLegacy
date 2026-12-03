/**
 * Attributes, overall ratings and archetypes from real season data.
 *
 * ratings.ts gives one production number per position. This goes a level
 * deeper: each position has six or so attributes, each one measured by a
 * stat that stands for it (completion over expected for accuracy, yards
 * over expected for a back's vision, pressures per game for a pass rusher).
 * Every attribute is ranked within its position that season, the ranks are
 * weighted into a composite, playing time is folded in (coaches play the men
 * they trust, which is the best signal there is for linemen), and the
 * composite is ranked again onto the 40-99 overall curve in ratings.ts.
 *
 * Stats that only exist from 2016 (Next Gen) or 2018 (advanced charting)
 * simply count as missing before then: the composite reweights over what
 * each season has, so 2013 and 2023 are rated on the same scale.
 *
 * Inputs are per player-season, already summed by the pipeline
 * (scripts/front-office/build.mts). Nothing here reads a file.
 */
import { clamp } from "./rng";
import { percentileToOvr, ovrFromPick } from "./ratings";
import type { Pos } from "./types";

/** One player's season, as plain numbers. Missing means "not measured". */
export type AttrInputs = Partial<Record<InputKey, number>>;

export type InputKey =
  | "gp" | "snapShare" | "penalties" | "forty"
  // passing
  | "att" | "cmp" | "passYds" | "passTd" | "int" | "sacks" | "sackYds" | "cpoe" | "passAir" | "passEpa"
  | "pass20" | "pressurePct" | "onTgtPct" | "badThrowPct" | "timeToThrow"
  // rushing
  | "carries" | "rushYds" | "rushTd" | "rushFd" | "rush20" | "ryoePerAtt" | "rushBrkTkl" | "yacoPerAtt" | "fumLost"
  // receiving
  | "targets" | "rec" | "recYds" | "recTd" | "recAir" | "recYac" | "rec20" | "targetShare" | "separation"
  | "yacOE" | "dropPct" | "recBrkTkl"
  // team context for linemen
  | "teamSackRate" | "teamRushEpa"
  // defense
  | "tackles" | "tfl" | "defSacks" | "qbHits" | "ints" | "pd" | "ff" | "pressures" | "hurries" | "missTklPct"
  | "tgtAllowed" | "ydsPerTgtAllowed" | "cmpPctAllowed"
  // kicking and punting
  | "fgMade" | "fgAtt" | "fg50Made" | "fg50Att" | "fgLong" | "xpMade" | "xpAtt"
  | "punts" | "puntNet" | "puntIn20" | "puntTb";

type Get = (x: AttrInputs) => number | null;
const n = (v: number | undefined) => (v == null || Number.isNaN(v) ? null : v);
const ratio = (a: number | undefined, b: number | undefined, min = 1) =>
  a == null || b == null || b < min ? null : a / b;
const perGame = (k: InputKey): Get => (x) => ratio(x[k], x.gp);

export interface AttrSpec {
  key: string;
  label: string;
  /** Weight in the overall composite. */
  w: number;
  /** +1 when more is better, -1 when less is better. */
  dir: 1 | -1;
  get: Get;
}

interface PosSpec {
  /** Enough of a season to be ranked. */
  qualifies: (x: AttrInputs) => boolean;
  /** Weight of playing time in the overall, 0 to 1. */
  usage: number;
  attrs: AttrSpec[];
}

/**
 * Whether he played a real part. Snap counts start in 2013; before that a
 * defender counts if he made tackles in most of his games.
 */
const played = (x: AttrInputs, share: number) =>
  x.snapShare != null ? x.snapShare >= share : (x.gp ?? 0) >= 6 && (x.tackles ?? 0) / (x.gp ?? 1) >= 1.5;
const dropbacks = (x: AttrInputs) => (x.att ?? 0) + (x.sacks ?? 0);
const games = (x: AttrInputs, g = 4) => (x.gp ?? 0) >= g;

const QB: PosSpec = {
  qualifies: (x) => games(x) && (x.att ?? 0) >= 100,
  usage: 0.1,
  attrs: [
    { key: "accuracy", label: "Accuracy", w: 3, dir: 1, get: (x) => n(x.cpoe) ?? (n(x.onTgtPct)) ?? ratio(x.cmp, x.att, 50) },
    { key: "arm", label: "Arm", w: 1.5, dir: 1, get: (x) => {
      const adot = ratio(x.passAir, x.att, 50);
      const deep = ratio(x.pass20, x.att, 50);
      return adot == null ? null : adot + 40 * (deep ?? 0);
    } },
    { key: "decision", label: "Decision", w: 2, dir: -1, get: (x) => ratio(x.int, x.att, 50) },
    { key: "pocket", label: "Pocket", w: 1.5, dir: -1, get: (x) => ratio(x.sacks, dropbacks(x), 50) },
    { key: "processing", label: "Processing", w: 3.5, dir: 1, get: (x) => {
      const db = dropbacks(x);
      if (db < 50) return null;
      if (x.passEpa != null) return x.passEpa / db;
      return ((x.passYds ?? 0) + 20 * (x.passTd ?? 0) - 45 * (x.int ?? 0) - (x.sackYds ?? 0)) / db;
    } },
    { key: "mobility", label: "Mobility", w: 1, dir: 1, get: (x) => ratio((x.rushYds ?? 0) + 6 * (x.rushTd ?? 0), x.gp) },
  ],
};

const RB: PosSpec = {
  qualifies: (x) => games(x) && (x.carries ?? 0) + (x.targets ?? 0) >= 50,
  usage: 0.25,
  attrs: [
    { key: "vision", label: "Vision", w: 2.5, dir: 1, get: (x) => n(x.ryoePerAtt) ?? ratio(x.rushFd, x.carries, 30) },
    { key: "elusiveness", label: "Elusiveness", w: 1.5, dir: 1, get: (x) => ratio(x.rushBrkTkl, x.carries, 30) ?? n(x.yacoPerAtt) },
    { key: "power", label: "Power", w: 1, dir: 1, get: (x) => n(x.yacoPerAtt) ?? ratio(x.rushTd, x.carries, 30) },
    { key: "speed", label: "Speed", w: 1, dir: 1, get: (x) => (x.forty ? 5.2 - x.forty : ratio(x.rush20, x.carries, 30)) },
    { key: "hands", label: "Hands", w: 1, dir: 1, get: (x) => ratio(x.rec, x.targets, 10) },
    { key: "production", label: "Production", w: 2.5, dir: 1, get: (x) => ratio((x.rushYds ?? 0) + (x.recYds ?? 0) + 6 * ((x.rushTd ?? 0) + (x.recTd ?? 0)), x.gp) },
    { key: "security", label: "Ball security", w: 0.5, dir: -1, get: (x) => ratio(x.fumLost, (x.carries ?? 0) + (x.rec ?? 0), 30) },
  ],
};

const receiver = (minTargets: number, usage: number): PosSpec => ({
  qualifies: (x) => games(x) && (x.targets ?? 0) >= minTargets,
  usage,
  attrs: [
    { key: "separation", label: "Separation", w: 1, dir: 1, get: (x) => n(x.separation) },
    { key: "hands", label: "Hands", w: 1.5, dir: 1, get: (x) => {
      const cr = ratio(x.rec, x.targets, 10);
      const adot = ratio(x.recAir, x.targets, 10) ?? 8;
      // A catch rate means more on deep targets: credit depth.
      return cr == null ? null : cr + 0.015 * adot - 0.5 * (x.dropPct ?? 0);
    } },
    { key: "route", label: "Route running", w: 2, dir: 1, get: (x) => n(x.targetShare) },
    { key: "deep", label: "Deep threat", w: 1, dir: 1, get: (x) => ratio(x.rec20, x.gp) ?? ratio(x.recAir, x.targets, 10) },
    { key: "yac", label: "After the catch", w: 1, dir: 1, get: (x) => n(x.yacOE) ?? ratio(x.recYac, x.rec, 8) },
    { key: "production", label: "Production", w: 3, dir: 1, get: (x) => ratio((x.recYds ?? 0) + 6 * (x.recTd ?? 0), x.gp) },
    { key: "speed", label: "Speed", w: 0.5, dir: 1, get: (x) => (x.forty ? 5.2 - x.forty : null) },
  ],
});

const LINE: PosSpec = {
  qualifies: (x) => games(x) && (x.snapShare ?? 0) >= 0.25,
  // Box scores barely see a lineman; whether his coaches play him every
  // snap is the strongest signal in free data.
  usage: 0.6,
  attrs: [
    { key: "passBlock", label: "Pass block", w: 1.5, dir: -1, get: (x) => n(x.teamSackRate) },
    { key: "runBlock", label: "Run block", w: 1.5, dir: 1, get: (x) => n(x.teamRushEpa) },
    { key: "discipline", label: "Discipline", w: 1, dir: -1, get: (x) => perGame("penalties")(x) },
    { key: "durability", label: "Durability", w: 1, dir: 1, get: (x) => n(x.gp) },
  ],
};

const RUSHER = (dt: boolean): PosSpec => ({
  qualifies: (x) => games(x) && played(x, 0.2),
  usage: 0.3,
  attrs: [
    { key: "passRush", label: "Pass rush", w: dt ? 2.5 : 4, dir: 1, get: (x) => {
      const p = ratio(x.pressures, x.gp);
      const s = ratio((x.defSacks ?? 0) * 3 + (x.qbHits ?? 0), x.gp);
      return p != null ? p + (s ?? 0) * 0.5 : s;
    } },
    { key: "runStop", label: "Run stop", w: dt ? 2.5 : 1.5, dir: 1, get: (x) => ratio((x.tfl ?? 0) * 3 + (x.tackles ?? 0), x.gp) },
    { key: "playmaking", label: "Playmaking", w: 1, dir: 1, get: (x) => ratio((x.ff ?? 0) + (x.pd ?? 0) + 2 * (x.ints ?? 0), x.gp) },
    { key: "tackling", label: "Tackling", w: 0.5, dir: -1, get: (x) => n(x.missTklPct) },
    { key: "discipline", label: "Discipline", w: 0.5, dir: -1, get: perGame("penalties") },
    { key: "athleticism", label: "Athleticism", w: 0.5, dir: 1, get: (x) => (x.forty ? 5.4 - x.forty : null) },
  ],
});

const LB: PosSpec = {
  qualifies: (x) => games(x) && played(x, 0.2),
  usage: 0.35,
  attrs: [
    { key: "runFit", label: "Run fit", w: 2.5, dir: 1, get: (x) => ratio((x.tackles ?? 0) + 2 * (x.tfl ?? 0), x.gp) },
    { key: "coverage", label: "Coverage", w: 1.5, dir: -1, get: (x) => ((x.tgtAllowed ?? 0) >= 15 ? n(x.ydsPerTgtAllowed) : null) },
    { key: "blitz", label: "Blitz", w: 1, dir: 1, get: (x) => ratio((x.pressures ?? 0) + 2 * (x.defSacks ?? 0), x.gp) },
    { key: "playmaking", label: "Playmaking", w: 1, dir: 1, get: (x) => ratio((x.pd ?? 0) + 3 * (x.ints ?? 0) + 2 * (x.ff ?? 0), x.gp) },
    { key: "tackling", label: "Tackling", w: 1, dir: -1, get: (x) => n(x.missTklPct) },
    { key: "speed", label: "Speed", w: 0.5, dir: 1, get: (x) => (x.forty ? 5.2 - x.forty : null) },
  ],
};

const DB = (safety: boolean): PosSpec => ({
  qualifies: (x) => games(x) && played(x, 0.2),
  usage: 0.35,
  attrs: [
    { key: "coverage", label: "Coverage", w: safety ? 1.5 : 3, dir: -1, get: (x) => ((x.tgtAllowed ?? 0) >= 15 ? n(x.ydsPerTgtAllowed) : null) },
    { key: "tightness", label: "Man coverage", w: safety ? 0.5 : 1.5, dir: -1, get: (x) => ((x.tgtAllowed ?? 0) >= 15 ? n(x.cmpPctAllowed) : null) },
    { key: "ballSkills", label: "Ball skills", w: 2, dir: 1, get: (x) => ratio((x.pd ?? 0) + 2 * (x.ints ?? 0), x.gp) },
    { key: "support", label: "Run support", w: safety ? 1.5 : 0.5, dir: 1, get: (x) => ratio((x.tackles ?? 0) + 2 * (x.tfl ?? 0), x.gp) },
    { key: "tackling", label: "Tackling", w: 1, dir: -1, get: (x) => n(x.missTklPct) },
    { key: "speed", label: "Speed", w: 0.5, dir: 1, get: (x) => (x.forty ? 5.0 - x.forty : null) },
  ],
});

const K: PosSpec = {
  qualifies: (x) => (x.fgAtt ?? 0) >= 8,
  usage: 0,
  attrs: [
    { key: "accuracy", label: "Accuracy", w: 3, dir: 1, get: (x) => ratio(x.fgMade, x.fgAtt, 8) },
    { key: "power", label: "Leg", w: 1.5, dir: 1, get: (x) => ((x.fg50Made ?? 0) + 0.02 * (x.fgLong ?? 0)) },
    { key: "extraPoint", label: "Extra points", w: 1, dir: 1, get: (x) => ratio(x.xpMade, x.xpAtt, 8) },
  ],
};

const P: PosSpec = {
  qualifies: (x) => (x.punts ?? 0) >= 20,
  usage: 0,
  attrs: [
    { key: "net", label: "Net average", w: 3, dir: 1, get: (x) => ratio(x.puntNet, x.punts, 20) },
    { key: "placement", label: "Placement", w: 1.5, dir: 1, get: (x) => ratio((x.puntIn20 ?? 0) - (x.puntTb ?? 0), x.punts, 20) },
  ],
};

export const POSITION_SPECS: Record<Pos, PosSpec> = {
  QB, RB, WR: receiver(25, 0.2), TE: receiver(15, 0.4), OT: LINE, IOL: LINE,
  EDGE: RUSHER(false), DT: RUSHER(true), LB, CB: DB(false), S: DB(true), K, P,
};

export interface SeasonRating {
  /** Overall from this season's play, or null if he did not play enough. */
  observed: number | null;
  gp: number;
  /** Each attribute 40-99, null where unmeasured. */
  attrs: Record<string, number | null>;
}

/** Share of `pool` below `v`, ties split. */
function pctRank(pool: number[], v: number): number {
  let below = 0, equal = 0;
  for (const x of pool) { if (x < v) below++; else if (x === v) equal++; }
  return pool.length ? (below + equal / 2) / pool.length : 0.5;
}

/**
 * Rate one season. `entries` should hold every player who appeared that
 * season, at every position; each position is ranked only against itself.
 */
export function rateSeasonAttributes(
  entries: { id: string; pos: Pos; x: AttrInputs }[],
): Map<string, SeasonRating> {
  const out = new Map<string, SeasonRating>();
  const byPos = new Map<Pos, typeof entries>();
  for (const e of entries) {
    if (!byPos.has(e.pos)) byPos.set(e.pos, []);
    byPos.get(e.pos)!.push(e);
  }
  for (const [pos, list] of byPos) {
    const spec = POSITION_SPECS[pos];
    const qualified = list.filter((e) => spec.qualifies(e.x));
    // Raw values for each attribute among qualified players, oriented so
    // higher is always better.
    const pools = spec.attrs.map((a) =>
      qualified.map((e) => a.get(e.x)).filter((v): v is number => v != null && Number.isFinite(v)).map((v) => v * a.dir).sort((p, q) => p - q));
    const usagePool = qualified.map((e) => e.x.snapShare ?? 0).sort((p, q) => p - q);

    const composite = new Map<string, number>();
    const attrPct = new Map<string, (number | null)[]>();
    for (const e of list) {
      const pcts = spec.attrs.map((a, i) => {
        const v = a.get(e.x);
        if (v == null || !Number.isFinite(v) || pools[i].length < 5) return null;
        return pctRank(pools[i], v * a.dir);
      });
      attrPct.set(e.id, pcts);
      if (!spec.qualifies(e.x)) continue;
      let sum = 0, wsum = 0;
      pcts.forEach((p, i) => { if (p != null) { sum += p * spec.attrs[i].w; wsum += spec.attrs[i].w; } });
      const skill = wsum ? sum / wsum : 0.5;
      const usage = usagePool.length >= 5 && e.x.snapShare != null ? pctRank(usagePool, e.x.snapShare) : skill;
      composite.set(e.id, (1 - spec.usage) * skill + spec.usage * usage);
    }
    const compPool = [...composite.values()].sort((p, q) => p - q);
    for (const e of list) {
      const c = composite.get(e.id);
      let observed = c == null || compPool.length < 5 ? null : percentileToOvr(pctRank(compPool, c));
      // Nearly every kicker or punter who gets a season's work is a
      // starter, so the bottom of that pool is still a capable player.
      if (observed != null && (pos === "K" || pos === "P")) observed = Math.round(60 + (observed - 45) * (39 / 54));
      const attrs: Record<string, number | null> = {};
      spec.attrs.forEach((a, i) => {
        const p = attrPct.get(e.id)![i];
        attrs[a.key] = p == null ? null : Math.round(40 + 59 * p);
      });
      out.set(e.id, { observed, gp: e.x.gp ?? 0, attrs });
    }
  }
  return out;
}

/** Games before a season counts for as much as the prior. */
const SHRINK_GAMES = 6;
/** How much each of the last three seasons counts, newest first. */
export const SEASON_WEIGHTS = [0.6, 0.3, 0.1];
/**
 * Record weight that needs no prior: one full recent season (0.6 x 17/23)
 * nearly reaches it, so a breakout year is believed.
 */
const FULL_RECORD = 0.45;

export interface PlayerHistory {
  /** Newest first: the last completed seasons before the start point. */
  seasons: (SeasonRating | undefined)[];
  pick?: number | null;
  /** Kickers and punters are rarely drafted, so the draft says little about them. */
  pos?: Pos;
  /** Seasons in the league before the start point. */
  exp: number;
  /**
   * First on the depth chart at the start point. Linemen leave no box
   * score, and before 2013 no snap counts either, so a starting job is
   * often the best evidence there is.
   */
  starter?: boolean;
}

/**
 * The overall a player carries into a start point: his last three seasons,
 * weighted by recency and by how much he played, pulled toward a prior for
 * whatever the record cannot show. A rookie is all prior: where he was drafted.
 */
export function startingOverall(h: PlayerHistory): { ovr: number; confidence: number } {
  const draftPrior = ovrFromPick(h.pick);
  // A veteran nobody has played for three years is a backup; one with a
  // record gets that record's own level as his prior.
  let total = 0, wsum = 0;
  h.seasons.slice(0, 3).forEach((s, i) => {
    if (!s || s.observed == null) return;
    const w = SEASON_WEIGHTS[i] * (s.gp / (s.gp + SHRINK_GAMES));
    total += s.observed * w;
    wsum += w;
  });
  const specialist = h.pos === "K" || h.pos === "P";
  const basePrior = specialist ? 66 : h.exp <= 1 ? draftPrior : Math.min(draftPrior, 62);
  const starterPrior = clamp(66 + 0.5 * (draftPrior - 52) + 0.8 * Math.min(h.exp, 6), 60, 80);
  const prior = h.starter && !specialist ? Math.max(basePrior, starterPrior) : basePrior;
  const confidence = clamp(wsum / FULL_RECORD, 0, 1);
  const ovr = wsum ? (total + prior * Math.max(0, FULL_RECORD - wsum)) / Math.max(wsum, FULL_RECORD) : prior;
  return { ovr: Math.round(clamp(ovr, 40, 99)), confidence };
}

/** Attributes carried into a start point: the same recency weighting, filled from the overall. */
export function startingAttributes(pos: Pos, h: PlayerHistory, ovr: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of POSITION_SPECS[pos].attrs) {
    let total = 0, wsum = 0;
    h.seasons.slice(0, 3).forEach((s, i) => {
      const v = s?.attrs[a.key];
      if (v == null || !s) return;
      const w = SEASON_WEIGHTS[i] * (s.gp / (s.gp + SHRINK_GAMES));
      total += v * w;
      wsum += w;
    });
    // Unmeasured attributes sit at his overall, so they neither help nor hurt.
    out[a.key] = Math.round(wsum ? (total + ovr * Math.max(0, 0.6 - wsum)) / Math.max(wsum, 0.6) : ovr);
  }
  return out;
}

/** Archetypes: what kind of player he is, from the shape of his attributes. */
export function archetype(pos: Pos, a: Record<string, number>): string {
  const hi = (k: string, t = 70) => (a[k] ?? 0) >= t;
  switch (pos) {
    case "QB":
      if (hi("mobility", 82)) return "Dual Threat";
      if (hi("arm", 72) && (a.decision ?? 99) < 60) return "Gunslinger";
      if (hi("accuracy") && hi("pocket", 60)) return "Pocket Passer";
      return "Game Manager";
    case "RB":
      if (hi("hands", 75) && (a.production ?? 0) >= 60) return "Receiving Back";
      if (hi("power", 72)) return "Power Back";
      if (hi("elusiveness", 72) || hi("speed", 75)) return "Elusive Back";
      return "Committee Back";
    case "WR":
      if (hi("deep", 75)) return "Deep Threat";
      if (hi("yac", 75)) return "YAC Weapon";
      if (hi("route", 70) && hi("hands", 65)) return "Possession";
      return "Rotational";
    case "TE":
      if (hi("route", 65) || hi("production", 70)) return "Receiving TE";
      return "Blocking TE";
    case "OT":
    case "IOL":
      if (hi("passBlock", 65) && !hi("runBlock", 65)) return "Pass Protector";
      if (hi("runBlock", 65) && !hi("passBlock", 65)) return "Road Grader";
      return "Balanced";
    case "EDGE":
      if (hi("passRush", 75) && hi("athleticism", 65)) return "Speed Rusher";
      if (hi("passRush", 70)) return "Power Rusher";
      return "Run-First";
    case "DT":
      if (hi("passRush", 70)) return "Interior Rusher";
      return "Run Stuffer";
    case "LB":
      if (hi("coverage", 70)) return "Coverage LB";
      if (hi("blitz", 72)) return "Blitzer";
      return "Run Stopper";
    case "CB":
      if (hi("tightness", 70)) return "Press Man";
      if (hi("ballSkills", 70)) return "Zone Hawk";
      return "Slot";
    case "S":
      if (hi("support", 70) && !hi("coverage", 65)) return "Box Safety";
      return "Free Safety";
    case "K":
      return hi("power", 70) ? "Big Leg" : "Accurate";
    case "P":
      return hi("placement", 70) ? "Directional" : "Big Leg";
  }
}
