/**
 * Injuries from each game, at the league's real rates.
 *
 * injury-data.json holds, per position, new injuries per team game (an
 * injury that costs at least one week) and the weeks they cost, fit from
 * 2015 to 2024 injury reports and rosters. After every game each club draws
 * its injuries position by position; who gets hurt is weighted by playing
 * time, so starters miss more time than the fifth receiver.
 */
import data from "./injury-data.json";
import { poisson, type Rng } from "../rng";
import type { Pos } from "../types";
import { quantileAt } from "./models";

export interface InjuryModel {
  seasonEndingWeeks: number;
  positions: Record<Pos, { perTeamGame: number; weeks: number[]; seasonEnding: number }>;
}
export const INJURY_MODEL = data as InjuryModel;

/** Share of the snaps each depth slot plays, roughly: starters 1, then down the chart. */
export const SNAP_WEIGHTS: Record<Pos, number[]> = {
  QB: [1, 0.03], RB: [1, 0.45, 0.1], WR: [1, 1, 0.85, 0.35, 0.1], TE: [1, 0.5, 0.15],
  OT: [1, 1, 0.1], IOL: [1, 1, 1, 0.1], EDGE: [1, 1, 0.55, 0.15], DT: [1, 1, 0.5, 0.15],
  LB: [1, 1, 0.4, 0.1], CB: [1, 1, 0.75, 0.2], S: [1, 1, 0.3], K: [1], P: [1],
};

export interface NewInjury { id: string; weeks: number; seasonEnding: boolean }

/**
 * One club's injuries from one game. `byPosition` lists the players who
 * dressed at each position in depth order.
 */
export function drawInjuries(byPosition: Partial<Record<Pos, string[]>>, rng: Rng, scale = 1): NewInjury[] {
  const out: NewInjury[] = [];
  const hurt = new Set<string>();
  for (const pos of Object.keys(INJURY_MODEL.positions) as Pos[]) {
    const ids = byPosition[pos] ?? [];
    if (!ids.length) continue;
    const m = INJURY_MODEL.positions[pos];
    const n = poisson(rng, m.perTeamGame * scale);
    const weights = SNAP_WEIGHTS[pos];
    for (let k = 0; k < n; k++) {
      const w = ids.map((id, i) => (hurt.has(id) ? 0 : weights[i] ?? 0.02));
      const total = w.reduce((s, x) => s + x, 0);
      if (total <= 0) break;
      let u = rng() * total, i = 0;
      while (i < w.length - 1 && u >= w[i]) { u -= w[i]; i++; }
      const weeks = Math.max(1, Math.ceil(quantileAt(m.weeks, rng()) - 1e-9));
      const seasonEnding = weeks >= INJURY_MODEL.seasonEndingWeeks;
      hurt.add(ids[i]);
      out.push({ id: ids[i], weeks, seasonEnding });
    }
  }
  return out;
}
