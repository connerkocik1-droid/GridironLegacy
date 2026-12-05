/**
 * Cap Lab: try moves on paper and see the books for the next five league
 * years before making any of them. Nothing here changes the save; the moves
 * are applied to copies of the contracts.
 */
import { capHit, capSheet, cashIn, release, restructure, tradeAway, type Contract, type DeadEntry } from "../contracts";
import type { Offer } from "../negotiation";
import { contractFor } from "./moves";
import { pastJune1 } from "./roster";
import type { LeagueState } from "./state";

export type LabMove =
  | { kind: "cut"; id: string; designate?: boolean }
  | { kind: "restructure"; id: string; amount?: number; voidYears?: number }
  | { kind: "trade"; id: string }
  | { kind: "sign"; id: string; offer: Offer };

export interface LabYear {
  season: number;
  cap: number;
  used: number;
  dead: number;
  space: number;
  /** Cash the club pays out that year. */
  cash: number;
}

export interface LabResult {
  before: LabYear[];
  after: LabYear[];
  /** One line per move: what it does to this year. */
  notes: string[];
  /** Moves that could not be applied, and why. */
  errors: string[];
}

const clone = (c: Contract): Contract => JSON.parse(JSON.stringify(c));

function books(state: LeagueState, abbr: string, contracts: Map<string, Contract>, dead: DeadEntry[], years: number): LabYear[] {
  const team = state.teams[abbr];
  const out: LabYear[] = [];
  for (let i = 0; i < years; i++) {
    const season = state.season + i;
    const rollover = team.rollover?.season === season ? team.rollover.amount : 0;
    const offseason = i > 0 || (state.phase === "offseason" && state.offseason != null);
    const sheet = capSheet([...contracts.values()], dead, season, { rollover, offseason });
    const cash = [...contracts.values()].reduce((s, c) => s + cashIn(c, season), 0);
    out.push({ season, cap: sheet.adjusted, used: sheet.used, dead: sheet.dead, space: sheet.space, cash });
  }
  return out;
}

export function capLab(state: LeagueState, abbr: string, moves: LabMove[], years = 5): LabResult {
  const contracts = new Map<string, Contract>();
  for (const p of Object.values(state.players)) {
    if (p.team === abbr && p.contract && p.status !== "RET") contracts.set(p.id, p.contract);
  }
  const dead: DeadEntry[] = state.teams[abbr].dead.map((d) => ({ season: d.season, amount: d.amount, label: d.player }));
  const before = books(state, abbr, contracts, dead, years);
  const season = state.season;
  const notes: string[] = [];
  const errors: string[] = [];
  const money = (k: number) => `$${(k / 1000).toFixed(1)}M`;

  for (const m of moves) {
    const p = state.players[m.id];
    const name = p?.name ?? m.id;
    try {
      if (m.kind === "sign") {
        const c = contractFor(state, m.id, m.offer);
        const was = contracts.get(m.id);
        contracts.set(m.id, c);
        notes.push(`${was ? "Extend" : "Sign"} ${name}: ${money(capHit(c, season) - (was ? capHit(was, season) : 0))} this year.`);
        continue;
      }
      const c = contracts.get(m.id);
      if (!c) throw new Error(`${name} has no deal here`);
      if (m.kind === "cut") {
        const june1 = pastJune1(state) || !!m.designate;
        const r = release(c, season, june1);
        contracts.delete(m.id);
        if (r.deadNow) dead.push({ season, amount: r.deadNow, label: m.id });
        if (r.deadNext) dead.push({ season: season + 1, amount: r.deadNext, label: m.id });
        notes.push(`Cut ${name}${june1 ? " (post-June 1)" : ""}: saves ${money(r.savingsNow)}, ${money(r.deadNow + r.deadNext)} dead.`);
      } else if (m.kind === "restructure") {
        const next = restructure(clone(c), season, { amount: m.amount, addVoidYears: m.voidYears, exp: p.exp });
        contracts.set(m.id, next);
        notes.push(`Restructure ${name}: saves ${money(capHit(c, season) - capHit(next, season))} now.`);
      } else if (m.kind === "trade") {
        const t = tradeAway(c, season);
        contracts.delete(m.id);
        if (t.deadForOldTeam) dead.push({ season, amount: t.deadForOldTeam, label: m.id });
        notes.push(`Trade ${name}: saves ${money(capHit(c, season) - t.deadForOldTeam)}, ${money(t.deadForOldTeam)} dead.`);
      }
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
    }
  }
  return { before, after: books(state, abbr, contracts, dead, years), notes, errors };
}
