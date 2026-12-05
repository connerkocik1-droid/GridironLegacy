/**
 * What the Cap and Free agency screens read: the user's books, the expiring
 * deals, the market and one player's talks. Small plain objects, like
 * views.ts, so the worker can send them every time the league moves.
 */
import { capHit, cashIn, lastRealSeason, minSalary, release, type Contract } from "../contracts";
import { eraFor } from "../eras";
import type { Offer } from "../negotiation";
import { seasonAge } from "../ratings";
import type { Pos } from "../types";
import { capLab, type LabYear } from "./caplab";
import { MARKET_ROUNDS, rosterCount, serviceClass, tenderAmount } from "./market";
import { contractFor, openingOffer, quote, talkKind, tagQuote, type Quote, type TalkKind } from "./moves";
import { capSheetOf, indexByTeam, pastJune1 } from "./roster";
import type { LeagueState, OffseasonStage, TenderLevel } from "./state";

export interface CapRow {
  id: string;
  name: string;
  pos: Pos;
  age: number;
  ovr: number;
  capHit: number;
  cash: number;
  /** Last season under contract. */
  through: number;
  /** Guaranteed money still owed. */
  guaranteed: number;
  tag?: "franchise" | "transition";
  rookie: boolean;
  /** Cut now: dead money this year and next, and the room it makes. */
  cut: { deadNow: number; deadNext: number; saves: number };
  /** Cut with a post-June 1 designation (before June only). */
  june1?: { deadNow: number; deadNext: number; saves: number };
  /** Room a full restructure would make this year (0 when it cannot be done). */
  restructure: number;
  extendable: boolean;
}

export interface CapView {
  season: number;
  /** Is the new league year open for moves? */
  open: boolean;
  pastJune1: boolean;
  designationsLeft: number;
  years: LabYear[];
  rows: CapRow[];
  dead: Array<{ player: string; season: number; amount: number; afterJune1?: number }>;
  compPicks: Array<{ season: number; round: number; player: string }>;
  pickMoves: Array<{ season: number; round: number; to: string; from: string; why: string }>;
}

const nameOf = (state: LeagueState, id: string) => state.players[id]?.name ?? id;

export function capView(state: LeagueState): CapView {
  const me = state.userTeam;
  const season = state.season;
  const after = pastJune1(state);
  const open = !(state.phase === "offseason" && !state.offseason);
  const rows: CapRow[] = Object.values(state.players)
    .filter((p) => p.team === me && p.contract && p.status !== "RET")
    .map((p) => {
      const c = p.contract!;
      const now = release(c, season, after);
      const june = after ? undefined : release(c, season, true);
      const year = c.years.find((y) => y.season === season && !y.void);
      const left = year && !c.tag && (lastRealSeason(c) > season) ? Math.max(0, year.base - minSalary(p.exp, season)) : 0;
      let extendable = false;
      try { extendable = open && talkKind(state, p.id) === "extension"; } catch { extendable = false; }
      return {
        id: p.id, name: p.name, pos: p.pos, age: seasonAge(p.born, season), ovr: p.ovr,
        capHit: capHit(c, season), cash: cashIn(c, season), through: lastRealSeason(c),
        guaranteed: c.years.filter((y) => y.season >= season && !y.void).reduce((s, y) => s + y.guaranteed, 0),
        tag: c.tag, rookie: !!c.rookie,
        cut: { deadNow: now.deadNow, deadNext: now.deadNext, saves: now.savingsNow },
        june1: june ? { deadNow: june.deadNow, deadNext: june.deadNext, saves: june.savingsNow } : undefined,
        restructure: Math.round(left * (1 - 1 / Math.max(1, Math.min(5, c.years.filter((y) => y.season >= season).length)))),
        extendable,
      };
    })
    .sort((a, b) => b.capHit - a.capHit);
  const t = state.teams[me];
  const used = t.june1Cuts?.season === season ? t.june1Cuts.count : 0;
  return {
    season, open, pastJune1: after,
    designationsLeft: Math.max(0, eraFor(season).postJuneFirstDesignations - used),
    years: capLab(state, me, []).before,
    rows,
    dead: t.dead.filter((d) => d.season >= season).map((d) => ({ player: nameOf(state, d.player), season: d.season, amount: d.amount, afterJune1: d.afterJune1 }))
      .sort((a, b) => a.season - b.season || b.amount - a.amount),
    compPicks: state.compPicks.filter((c) => c.team === me).map((c) => ({ season: c.season, round: c.round, player: nameOf(state, c.player) })),
    pickMoves: state.pickMoves.filter((m) => m.from === me || m.to === me).map((m) => ({ season: m.season, round: m.round, to: m.to, from: m.from, why: m.why })),
  };
}

export interface ExpiringRow {
  id: string;
  name: string;
  pos: Pos;
  age: number;
  ovr: number;
  pot: number;
  kind: "erfa" | "rfa" | "ufa";
  ask: number;
  years: number;
  lastHit: number;
  tag?: { franchise: number; transition: number };
  tenders: Partial<Record<TenderLevel, number>>;
}

export interface MarketRow {
  id: string;
  name: string;
  pos: Pos;
  age: number;
  ovr: number;
  pot: number;
  ask: number;
  years: number;
  interest: number;
  from: string | null;
  restricted?: { team: string; level: TenderLevel };
  walked: boolean;
}

export interface FreeAgencyView {
  stage: OffseasonStage | "season" | "closed";
  season: number;
  round: number;
  roundLabel: string | null;
  rounds: readonly string[];
  space: number;
  roster: number;
  rosterLimit: number;
  tagUsed: string | null;
  expiring: ExpiringRow[];
  market: MarketRow[];
  signings: Array<{ player: string; pos: Pos; team: string; from: string | null; apy: number; years: number; round: number }>;
}

/** The free agency screen. `pos` narrows the market to one position. */
export function freeAgencyView(state: LeagueState, pos?: Pos): FreeAgencyView {
  const off = state.offseason;
  const me = state.userTeam;
  const season = state.season;
  const index = indexByTeam(state);
  const stage: FreeAgencyView["stage"] = off ? off.stage : state.phase === "offseason" ? "closed" : "season";
  const expiring: ExpiringRow[] = off?.stage === "re-sign"
    ? off.expiring.map((id) => state.players[id]).filter(Boolean).map((p) => {
      const kind = serviceClass(p.exp);
      const e = off.market[p.id];
      return {
        id: p.id, name: p.name, pos: p.pos, age: seasonAge(p.born, season), ovr: p.ovr, pot: p.pot, kind,
        ask: e?.apy ?? 0, years: e?.years ?? 1, lastHit: off.priorHits[p.id] ?? 0,
        tag: kind === "ufa" && !off.tags[me] ? tagQuote(state, p.id) : undefined,
        tenders: kind === "erfa" ? { erfa: tenderAmount("erfa", p, season) }
          : kind === "rfa" ? { rofr: tenderAmount("rofr", p, season), second: tenderAmount("second", p, season), first: tenderAmount("first", p, season) } : {},
      };
    })
    : [];

  const market: MarketRow[] = [];
  if (stage !== "closed") {
    const pool = Object.values(state.players).filter((p) => {
      if (pos && p.pos !== pos) return false;
      if (p.status === "FA") return stage !== "re-sign";
      const e = off?.market[p.id];
      return stage === "free-agency" && !!e?.rfa && p.team === e.rfa.team && p.team !== me;
    }).sort((a, b) => b.ovr - a.ovr).slice(0, pos ? 60 : 120);
    for (const p of pool) {
      let q: Quote | null = null;
      try { q = quote(state, p.id); } catch { q = null; }
      const e = off?.market[p.id];
      market.push({
        id: p.id, name: p.name, pos: p.pos, age: seasonAge(p.born, season), ovr: p.ovr, pot: p.pot,
        ask: q?.apy ?? minSalary(p.exp, season), years: q?.years ?? 1, interest: e?.bids.length ?? 0,
        from: e?.from ?? null, restricted: e?.rfa ? { team: e.rfa.team, level: e.rfa.level } : undefined, walked: q?.walked ?? false,
      });
    }
  }
  return {
    stage, season, round: off?.round ?? 0,
    roundLabel: off?.stage === "free-agency" ? MARKET_ROUNDS[off.round] : null,
    rounds: MARKET_ROUNDS,
    space: capSheetOf(state, me, season, index).space,
    roster: rosterCount(state, me, index),
    rosterLimit: state.phase === "offseason" ? 90 : 53,
    tagUsed: off?.tags[me] ? nameOf(state, off.tags[me]) : null,
    expiring,
    market,
    signings: (off?.signings ?? []).slice(-40).reverse().map((s) => ({
      player: nameOf(state, s.player), pos: state.players[s.player]?.pos ?? "WR", team: s.team, from: s.from, apy: s.apy, years: s.years, round: s.round,
    })),
  };
}

export interface TalkView {
  id: string;
  name: string;
  pos: Pos;
  age: number;
  ovr: number;
  pot: number;
  team: string | null;
  kind: TalkKind;
  quote: Quote;
  opening: Offer;
  /** His deal now, for an extension. */
  current: Array<{ season: number; capHit: number; cash: number }> | null;
  space: number;
}

export function talkView(state: LeagueState, id: string): TalkView {
  const p = state.players[id];
  if (!p) throw new Error("no such player");
  const kind = talkKind(state, id);
  const c = p.contract;
  return {
    id, name: p.name, pos: p.pos, age: seasonAge(p.born, state.season), ovr: p.ovr, pot: p.pot, team: p.team, kind,
    quote: quote(state, id), opening: openingOffer(state, id),
    current: kind === "extension" && c ? seasonsOf(c, state.season) : null,
    space: capSheetOf(state, state.userTeam).space,
  };
}

const seasonsOf = (c: Contract, from: number) =>
  c.years.filter((y) => y.season >= from).map((y) => ({ season: y.season, capHit: capHit(c, y.season), cash: cashIn(c, y.season) }));

export interface OfferPreview {
  years: Array<{ season: number; capHit: number; cash: number }>;
  firstYear: number;
  /** Cap room left this year if he signs. */
  spaceAfter: number;
  total: number;
  guaranteed: number;
}

export function offerPreview(state: LeagueState, id: string, o: Offer): OfferPreview {
  const c = contractFor(state, id, o);
  const p = state.players[id];
  const season = state.season;
  const was = p.team === state.userTeam && p.contract ? capHit(p.contract, season) : 0;
  const first = capHit(c, season);
  return {
    years: seasonsOf(c, season),
    firstYear: first,
    spaceAfter: capSheetOf(state, state.userTeam).space - (first - was),
    total: o.apy * o.years,
    guaranteed: o.guaranteed,
  };
}
