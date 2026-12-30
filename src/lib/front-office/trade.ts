/**
 * What a front office thinks a player or a pick is worth, and whether it says
 * yes to a trade.
 *
 * Value has three parts:
 *  - on-field worth over the next four seasons, by projected rating, weighted
 *    by how much the position decides games and by what the team is trying to
 *    do (a contender wants this year, a rebuilder wants the years after);
 *  - contract surplus: what he would cost on the open market minus what he
 *    actually costs, for the years he is signed — a cheap good player is worth
 *    more than an expensive one, and a capologist GM cares more about it;
 *  - fit: a man who starts for them is worth more than one who would sit.
 *
 * The other GMs are people with their own judgement. Each has a skill (how
 * clearly he sees a player's true rating), a greed (how much he must win a
 * deal by), a taste for picks and a sense of the cap. Difficulty raises the
 * league's floor on all of them.
 */
import { capHit, marketValue, prorationIn, remainingProration, rookieDeal, capSheet, type DeadEntry } from "./contracts";
import { projectOvr, type StaffInfluence } from "./development";
import { ovrFromPick } from "./ratings";
import { clamp } from "./rng";
import type { Mode, Pick, Player, Pos, Team } from "./types";

/** How much each position decides games. Quarterbacks first, by a distance. */
export const POS_WEIGHT: Record<Pos, number> = {
  QB: 1.6, EDGE: 1.15, OT: 1.05, WR: 1.0, CB: 1.0, DT: 0.95,
  S: 0.8, IOL: 0.8, LB: 0.75, TE: 0.75, RB: 0.7, K: 0.25, P: 0.2,
};

/** Starters a team fields at each position. */
export const STARTERS: Record<Pos, number> = {
  QB: 1, RB: 1, WR: 3, TE: 1, OT: 2, IOL: 3, EDGE: 2, DT: 2, LB: 2, CB: 3, S: 2, K: 1, P: 1,
};

/** Below this a player is what a team can find on the street for the minimum. */
export const REPLACEMENT = 60;

const HORIZON: Record<Mode, number[]> = {
  contend: [1, 0.6, 0.35, 0.2],
  balanced: [1, 0.8, 0.6, 0.45],
  rebuild: [0.55, 0.85, 0.85, 0.8],
};

export interface GmProfile {
  name: string;
  /** 0-1. How clearly he sees a player's true rating. */
  skill: number;
  /** Share of what he gives up that he must win by to say yes. */
  greed: number;
  /** Multiplier on what he thinks picks are worth. 1 is neutral. */
  pickLove: number;
  /** 0-1. How much contract surplus counts with him. */
  capSense: number;
}

export type Difficulty = "rookie" | "pro" | "all-pro" | "legend";

/** Difficulty lifts the floor under every GM and stiffens what they demand. */
export const DIFFICULTY: Record<Difficulty, { skillFloor: number; greed: number }> = {
  rookie: { skillFloor: 0.15, greed: -0.06 },
  pro: { skillFloor: 0.4, greed: 0 },
  "all-pro": { skillFloor: 0.6, greed: 0.05 },
  legend: { skillFloor: 0.8, greed: 0.1 },
};

export const AVERAGE_GM: GmProfile = { name: "Average", skill: 0.5, greed: 0.05, pickLove: 1, capSense: 0.5 };

/** The same GM always misjudges the same player the same way. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

/** The rating this GM believes a player has. */
export function perceivedOvr(p: Player, gm: GmProfile, difficulty: Difficulty = "pro"): number {
  const skill = Math.max(gm.skill, DIFFICULTY[difficulty].skillFloor);
  const miss = hash(`${gm.name}|${p.id}`) * (1 - skill) * 7;
  return clamp(p.ovr + miss, 40, 99);
}

export const fieldPoints = (pos: Pos, ovr: number) =>
  POS_WEIGHT[pos] * Math.pow(Math.max(0, ovr - REPLACEMENT), 1.5) / 10;

/** Best players at a position on a roster, best first. */
const atPos = (roster: Player[], pos: Pos) =>
  roster.filter((x) => x.pos === pos).sort((a, b) => b.ovr - a.ovr);

/**
 * How much more he matters to this roster than to a generic one: a starter
 * who upgrades the lineup is worth more, a backup much less.
 */
export function fitFactor(p: Player, roster: Player[]): number {
  const others = atPos(roster.filter((x) => x.id !== p.id), p.pos);
  const n = STARTERS[p.pos];
  const rank = others.filter((x) => x.ovr > p.ovr).length;
  if (rank >= n) return p.pos === "QB" ? 0.35 : 0.55;
  const displaced = others[n - 1];
  const gain = displaced ? p.ovr - displaced.ovr : 15;
  return 1 + clamp(gain / 40, 0, 0.35);
}

export interface ValueContext {
  season: number;
  mode: Mode;
  gm: GmProfile;
  difficulty?: Difficulty;
  /** The roster he would be joining, or the one he is on, for fit. */
  roster?: Player[];
  staff?: StaffInfluence;
}

/** Trade value of a player to one front office, in points. */
export function playerValue(p: Player, ctx: ValueContext): number {
  const seen = { ...p, ovr: perceivedOvr(p, ctx.gm, ctx.difficulty) };
  const w = HORIZON[ctx.mode];
  let value = 0;
  for (let k = 0; k < w.length; k++) {
    const season = ctx.season + k;
    const ovr = k === 0 ? seen.ovr : projectOvr(seen, ctx.season, k, ctx.staff);
    let year = fieldPoints(p.pos, ovr);
    if (p.contract) {
      const hit = capHit(p.contract, season);
      if (hit > 0) {
        const surplus = (marketValue(p.pos, ovr, season, p.exp + k) - hit) / 1000;
        year += ctx.gm.capSense * 1.2 * surplus;
      } else {
        // Out of contract by then: the team holds only the right to pay him market.
        year *= 0.3;
      }
    }
    value += w[k] * year;
  }
  const fit = ctx.roster ? fitFactor(p, ctx.roster) : 1;
  return Math.round(value * fit * 10) / 10;
}

/** Where a pick will probably land, from how strong the team it comes from is. */
export function estimateOverall(pick: Pick, slotOf?: (team: string) => number): number {
  if (pick.overall) return pick.overall;
  const slot = slotOf ? slotOf(pick.from) : 16;
  return (pick.round - 1) * 32 + clamp(slot, 1, 32);
}

/** A contender wants help this year more than a prospect; a rebuilder the other way round. */
export const MODE_PICK: Record<Mode, number> = { contend: 0.85, balanced: 1, rebuild: 1.12 };

/**
 * What a pick turns into, from the league's own ratings: players drafted at
 * a slot start near `ovrFromPick` and gain about this much by their third
 * season, with a spread of about 11 once they have played (a few hit big,
 * many miss). Measured on the 2018 to 2024 bundles.
 */
export function draftGain(overall: number): number {
  return clamp(12 - Math.log(overall), 6, 12);
}
const GAIN_BY_YEAR = [0, 0.75, 0.9, 1];
const SPREAD_BY_YEAR = [4, 10, 11, 11];
/** Nine equally likely outcomes, from bust to star. A player stays where he lands. */
const OUTCOMES = [-1.59, -1.0, -0.63, -0.3, 0, 0.3, 0.63, 1.0, 1.59];
/** The average position's weight: a pick could become anyone. */
const PICK_POS_WEIGHT = 0.95;

/**
 * A pick is worth the players it might become over his four-year rookie
 * deal, discounted by distance. Valued over the outcomes, not as the average
 * prospect: most picks miss and a few hit big, and the hits are what clubs
 * pay for. A bust is cut, so he is worth nothing, not less.
 */
export function pickValue(pick: Pick, ctx: ValueContext, slotOf?: (team: string) => number): number {
  const own = pickWorth(pick, ctx, slotOf);
  // Even a club going for it now knows what a pick fetches on the market.
  return ctx.mode === "balanced" ? own : Math.max(own, Math.round(PICK_FLOOR * pickWorth(pick, { ...ctx, mode: "balanced" }, slotOf) * 10) / 10);
}

/** Share of the market's price for a pick that any club holds out for. */
export const PICK_FLOOR = 0.75;

/** The same pick, season and staff come up thousands of times a season; work each out once. */
const PICK_SUMS = new Map<string, number>();

function pickWorth(pick: Pick, ctx: ValueContext, slotOf?: (team: string) => number): number {
  const overall = estimateOverall(pick, slotOf);
  // Cap sense read to the nearest twentieth keeps the table small.
  const capSense = Math.round(ctx.gm.capSense * 20) / 20;
  const key = `${overall}:${pick.season}:${ctx.mode}:${capSense}`;
  let sum = PICK_SUMS.get(key);
  if (sum === undefined) {
    const start = ovrFromPick(overall);
    const gain = draftGain(overall);
    const deal = rookieDeal(overall, pick.season);
    const w = HORIZON[ctx.mode];
    sum = 0;
    for (const z of OUTCOMES) {
      for (let k = 0; k < w.length; k++) {
        const season = pick.season + k;
        const ovr = clamp(start + gain * GAIN_BY_YEAR[k] + z * SPREAD_BY_YEAR[k], 40, 99);
        const field = PICK_POS_WEIGHT * Math.pow(Math.max(0, ovr - REPLACEMENT), 1.5) / 10;
        const surplus = (marketValue("WR", ovr, season, k) - capHit(deal, season)) / 1000;
        sum += w[k] * Math.max(0, field + capSense * 1.2 * surplus);
      }
    }
    if (PICK_SUMS.size > 100000) PICK_SUMS.clear();
    PICK_SUMS.set(key, sum);
  }
  const out = Math.max(0, pick.season - ctx.season);
  // A future pick is a lottery ticket; the further out, the more of one.
  return Math.round((sum / OUTCOMES.length) * Math.pow(0.85, out) * ctx.gm.pickLove * MODE_PICK[ctx.mode] * 10) / 10;
}

export interface TradeSide { players: Player[]; picks: Pick[] }

export interface TradeVerdict {
  accept: boolean;
  gets: number;
  gives: number;
  /** Why not, when not. */
  reason?: "value" | "cap" | "roster";
}

export interface TradeContext {
  team: Team;
  gm: GmProfile;
  season: number;
  difficulty?: Difficulty;
  dead?: DeadEntry[];
  rollover?: number;
  slotOf?: (team: string) => number;
  staff?: StaffInfluence;
  /** Before the season only the 51 largest cap hits count. */
  offseason?: boolean;
}

/**
 * Would this front office make the deal? It values what it gets as it would
 * sit on its roster after the trade, and what it gives as it sits there now,
 * then wants to win by its own margin and stay under the cap.
 */
export function evaluateTrade(ctx: TradeContext, gets: TradeSide, gives: TradeSide): TradeVerdict {
  const { team, season } = ctx;
  const diff = ctx.difficulty ?? "pro";
  const outIds = new Set(gives.players.map((p) => p.id));
  const after = team.roster.filter((p) => !outIds.has(p.id)).concat(gets.players);
  const base = { season, mode: team.mode, gm: ctx.gm, difficulty: diff, staff: ctx.staff };

  const getsValue = gets.players.reduce((s, p) => s + playerValue(p, { ...base, roster: after }), 0)
    + gets.picks.reduce((s, k) => s + pickValue(k, base, ctx.slotOf), 0);
  const givesValue = gives.players.reduce((s, p) => s + playerValue(p, { ...base, roster: team.roster }), 0)
    + gives.picks.reduce((s, k) => s + pickValue(k, base, ctx.slotOf), 0);

  const round = (x: number) => Math.round(x * 10) / 10;
  if (after.length > 90) return { accept: false, gets: round(getsValue), gives: round(givesValue), reason: "roster" };

  // The books after the deal: incoming contracts count, outgoing ones leave
  // their unamortised bonus behind as dead money.
  const dead = (ctx.dead ?? []).slice();
  for (const p of gives.players) {
    if (!p.contract) continue;
    const amount = Math.round(prorationIn(p.contract, season) + remainingProration(p.contract, season + 1));
    if (amount) dead.push({ season, amount, label: `Traded ${p.name}` });
  }
  const contracts = after.filter((p) => p.contract).map((p) => {
    // A player arriving by trade brings his salary but not his bonus.
    if (gets.players.includes(p)) return { ...p.contract!, bonuses: [] };
    return p.contract!;
  });
  const books = capSheet(contracts, dead, season, { rollover: ctx.rollover, offseason: ctx.offseason });
  if (books.space < 0) return { accept: false, gets: round(getsValue), gives: round(givesValue), reason: "cap" };

  const margin = Math.max(0, ctx.gm.greed + DIFFICULTY[diff].greed);
  const accept = getsValue >= givesValue * (1 + margin) + 1;
  return { accept, gets: round(getsValue), gives: round(givesValue), reason: accept ? undefined : "value" };
}

/**
 * The cheapest single extra asset that would get the deal done, if one would.
 * What a GM answers when asked "what would it take?".
 */
export function whatWouldItTake(
  ctx: TradeContext,
  gets: TradeSide,
  gives: TradeSide,
  available: TradeSide,
): { player?: Player; pick?: Pick } | null {
  const base = { season: ctx.season, mode: ctx.team.mode, gm: ctx.gm, difficulty: ctx.difficulty ?? "pro" };
  const options: { cost: number; add: { player?: Player; pick?: Pick } }[] = [];
  for (const p of available.players) {
    if (gets.players.some((x) => x.id === p.id)) continue;
    const v = evaluateTrade(ctx, { ...gets, players: [...gets.players, p] }, gives);
    if (v.accept) options.push({ cost: playerValue(p, base), add: { player: p } });
  }
  for (const k of available.picks) {
    if (gets.picks.some((x) => x.id === k.id)) continue;
    const v = evaluateTrade(ctx, { ...gets, picks: [...gets.picks, k] }, gives);
    if (v.accept) options.push({ cost: pickValue(k, base, ctx.slotOf), add: { pick: k } });
  }
  options.sort((a, b) => a.cost - b.cost);
  return options[0]?.add ?? null;
}

/** One number for how good a roster is: its starters, weighted by position. */
export function teamStrength(roster: Player[]): number {
  let sum = 0, weight = 0;
  (Object.keys(STARTERS) as Pos[]).forEach((pos) => {
    const best = atPos(roster, pos).slice(0, STARTERS[pos]);
    for (let i = 0; i < STARTERS[pos]; i++) {
      sum += POS_WEIGHT[pos] * (best[i]?.ovr ?? 50);
      weight += POS_WEIGHT[pos];
    }
  });
  return Math.round((sum / weight) * 10) / 10;
}
