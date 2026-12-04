/**
 * Turn a roster into what the play sim reads: who starts, and how good each
 * unit is relative to the league.
 *
 * Every unit is on the attribute scale (40 to 99). The sim never uses a raw
 * unit; it uses the difference from the league's average unit, in tens of
 * rating points, so an average matchup reproduces the league baseline and
 * only the gaps between teams move plays.
 */
import type { Pos } from "../types";

/** The slice of a player the sim needs (a BundlePlayer fits). */
export interface SimPlayer {
  id: string;
  name: string;
  pos: Pos;
  ovr: number;
  attrs: Record<string, number>;
}

export interface Receiver {
  id: string;
  /** Base share of targets for his slot in the formation. */
  share: number;
  quality: number;
  hands: number;
  yac: number;
  deep: number;
}

export interface Runner {
  id: string;
  share: number;
  quality: number;
  security: number;
}

export interface Units {
  qbAccuracy: number;
  qbDecision: number;
  qbPocket: number;
  qbArm: number;
  qbMobility: number;
  passPro: number;
  runBlock: number;
  passRush: number;
  runDefense: number;
  coverage: number;
  ballSkills: number;
  tackling: number;
  receiving: number;
  rushing: number;
  kAccuracy: number;
  kLeg: number;
  punting: number;
  discipline: number;
}

export interface Lineup {
  abbr: string;
  qb: string | null;
  receivers: Receiver[];
  runners: Runner[];
  passRushers: Array<{ id: string; w: number }>;
  defenders: Array<{ id: string; w: number }>;
  kicker: string | null;
  punter: string | null;
  units: Units;
}

/** Attribute scale from an overall, when a player has no reading for an attribute. */
export function attrFromOvr(ovr: number): number {
  const pct = Math.pow(Math.max(0, Math.min(1, (ovr - 45) / 54)), 1 / 0.85);
  return 40 + 59 * pct;
}

const REPLACEMENT = 50;

function attr(p: SimPlayer | undefined, key: string): number {
  if (!p) return REPLACEMENT;
  const v = p.attrs?.[key];
  return typeof v === "number" ? v : attrFromOvr(p.ovr);
}

function wavg(pairs: Array<[number, number]>): number {
  let s = 0, w = 0;
  for (const [v, wt] of pairs) { s += v * wt; w += wt; }
  return w ? s / w : REPLACEMENT;
}

/**
 * A club's depth chart: for each position, player ids in the order they
 * play. Players not listed fall in behind, best overall first.
 */
export type DepthOrder = Partial<Record<Pos, string[]>>;

/** The first n at a position: depth chart order, then overall. */
function top(players: SimPlayer[], pos: Pos, n: number, depth?: DepthOrder): SimPlayer[] {
  const order = depth?.[pos] ?? [];
  const rank = (p: SimPlayer) => {
    const i = order.indexOf(p.id);
    return i < 0 ? Infinity : i;
  };
  return players.filter((p) => p.pos === pos)
    .sort((a, b) => rank(a) - rank(b) || b.ovr - a.ovr)
    .slice(0, n);
}

/** Starters and unit ratings from the players who dress. */
export function buildLineup(abbr: string, active: SimPlayer[], depth?: DepthOrder): Lineup {
  const [qb] = top(active, "QB", 1, depth);
  const rbs = top(active, "RB", 3, depth);
  const wrs = top(active, "WR", 5, depth);
  const tes = top(active, "TE", 2, depth);
  const ots = top(active, "OT", 2, depth);
  const iol = top(active, "IOL", 3, depth);
  const edges = top(active, "EDGE", 3, depth);
  const dts = top(active, "DT", 3, depth);
  const lbs = top(active, "LB", 3, depth);
  const cbs = top(active, "CB", 4, depth);
  const ss = top(active, "S", 2, depth);
  const [k] = top(active, "K", 1, depth);
  const [pu] = top(active, "P", 1, depth);

  const slots: Array<[SimPlayer | undefined, number]> = [
    [wrs[0], 0.23], [wrs[1], 0.18], [tes[0], 0.17], [wrs[2], 0.12], [rbs[0], 0.12],
    [wrs[3], 0.05], [tes[1], 0.05], [rbs[1], 0.05], [wrs[4], 0.03],
  ];
  const receivers: Receiver[] = slots.filter(([p]) => p).map(([p, share]) => ({
    id: p!.id,
    share,
    quality: 0.4 * attr(p, "route") + 0.3 * attr(p, "separation") + 0.3 * attr(p, "production"),
    hands: attr(p, "hands"),
    yac: attr(p, "yac"),
    deep: attr(p, "deep"),
  }));
  // Backs' receiving keys differ; read them through the same names where they exist.
  for (const r of receivers) {
    const p = active.find((x) => x.id === r.id)!;
    if (p.pos === "RB") {
      r.quality = 0.5 * attr(p, "production") + 0.5 * attr(p, "hands");
      r.yac = 0.5 * attr(p, "elusiveness") + 0.5 * attr(p, "speed");
      r.deep = attr(p, "speed") - 10;
    }
  }

  const mobility = attr(qb, "mobility");
  const qbRunShare = qb ? Math.min(0.15, 0.02 + 0.12 * Math.max(0, (mobility - 50) / 49)) : 0;
  const rbShares = [0.68, 0.24, 0.08];
  const runners: Runner[] = rbs.map((p, i) => ({
    id: p.id,
    share: rbShares[i] * (1 - qbRunShare),
    quality: 0.5 * attr(p, "vision") + 0.3 * attr(p, "elusiveness") + 0.2 * attr(p, "power"),
    security: attr(p, "security"),
  }));
  if (qb && qbRunShare > 0) runners.push({ id: qb.id, share: qbRunShare, quality: mobility, security: 60 });

  const passRushers: Array<{ id: string; w: number }> = [];
  const rushPairs: Array<[number, number]> = [];
  const add = (p: SimPlayer | undefined, key: string, w: number) => {
    if (!p) { rushPairs.push([REPLACEMENT, w]); return; }
    rushPairs.push([attr(p, key), w]);
    passRushers.push({ id: p.id, w: w * Math.exp((attr(p, key) - 60) / 12) });
  };
  add(edges[0], "passRush", 0.3); add(edges[1], "passRush", 0.25);
  add(dts[0], "passRush", 0.2); add(dts[1], "passRush", 0.15); add(lbs[0], "blitz", 0.1);

  const covPairs: Array<[number, number]> = [
    [0.6 * attr(cbs[0], "coverage") + 0.4 * attr(cbs[0], "tightness"), 0.25],
    [0.6 * attr(cbs[1], "coverage") + 0.4 * attr(cbs[1], "tightness"), 0.2],
    [0.6 * attr(cbs[2], "coverage") + 0.4 * attr(cbs[2], "tightness"), 0.15],
    [attr(ss[0], "coverage"), 0.15], [attr(ss[1], "coverage"), 0.1],
    [attr(lbs[0], "coverage"), 0.08], [attr(lbs[1], "coverage"), 0.07],
  ];
  const dbs = [cbs[0], cbs[1], cbs[2], ss[0], ss[1], lbs[0], lbs[1]];
  const defenders = dbs.filter((p): p is SimPlayer => !!p).map((p) => ({ id: p.id, w: Math.exp((attr(p, "ballSkills") - 60) / 15) * (p.pos === "LB" ? 0.4 : 1) }));

  const recQ = wavg(receivers.map((r) => [r.quality, r.share]));
  const runQ = wavg(runners.filter((r) => r.id !== qb?.id).map((r) => [r.quality, r.share]));
  const ol = [...ots.map((p) => [p, 0.22] as const), ...iol.map((p) => [p, 0.18] as const)];
  const olAll = ol.length ? ol : [[undefined, 1] as const];

  const units: Units = {
    qbAccuracy: 0.45 * attr(qb, "accuracy") + 0.55 * attr(qb, "processing"),
    qbDecision: attr(qb, "decision"),
    qbPocket: attr(qb, "pocket"),
    qbArm: attr(qb, "arm"),
    qbMobility: mobility,
    passPro: wavg(olAll.map(([p, w]) => [attr(p, "passBlock"), w])),
    runBlock: wavg(olAll.map(([p, w]) => [attr(p, "runBlock"), w])),
    passRush: wavg(rushPairs),
    runDefense: wavg([
      [attr(dts[0], "runStop"), 0.2], [attr(dts[1], "runStop"), 0.15],
      [attr(edges[0], "runStop"), 0.15], [attr(edges[1], "runStop"), 0.1],
      [attr(lbs[0], "runFit"), 0.2], [attr(lbs[1], "runFit"), 0.1], [attr(ss[0], "support"), 0.1],
    ]),
    coverage: wavg(covPairs),
    ballSkills: wavg(dbs.map((p) => [attr(p, "ballSkills"), 1])),
    tackling: wavg([lbs[0], lbs[1], ss[0], ss[1], cbs[0], cbs[1]].map((p) => [attr(p, "tackling"), 1])),
    receiving: recQ,
    rushing: runQ,
    kAccuracy: attr(k, "accuracy"),
    kLeg: attr(k, "power"),
    punting: attr(pu, "net"),
    discipline: wavg([...olAll.map(([p]) => [attr(p, "discipline"), 1] as [number, number]),
      ...[edges[0], dts[0]].map((p) => [attr(p, "discipline"), 1] as [number, number])]),
  };
  return {
    abbr, qb: qb?.id ?? null, receivers, runners, passRushers, defenders,
    kicker: k?.id ?? null, punter: pu?.id ?? null, units,
  };
}

/** The league's average of every unit, which the sim measures teams against. */
export function leagueNorms(lineups: Lineup[]): Units {
  const keys = Object.keys(lineups[0].units) as Array<keyof Units>;
  const out = {} as Units;
  for (const k of keys) out[k] = lineups.reduce((s, l) => s + l.units[k], 0) / lineups.length;
  return out;
}
