/**
 * Trades: the builder, the block, the finder, the deadline, draft-day deals
 * and the trades computer clubs make with each other.
 *
 * Values come from trade.ts. Each club's GM sees players through his own
 * eyes (skill, greed, taste for picks, sense of the cap) and wants to win a
 * deal by his own margin. One thing keeps the league from being robbed:
 * before a deal goes through, the club's analytics staff checks it with the
 * true ratings, and no club agrees to give up more than a tenth more value
 * than it gets back. A sharp GM gets close to that line; a poor one leaves
 * room on the table for the other side.
 *
 * Picks are named by the season, round and club whose record places them
 * ("pk:2027:2:DAL"). Moves go in `state.pickMoves`, newest last, so a pick
 * that changes hands twice follows the latest move. While a draft is on,
 * that spring's picks are its slots instead ("pk:2027:live:14").
 */
import { capHit, capSheet, lastRealSeason, prorationIn, remainingProration, tradeAway, type Contract } from "../contracts";
import { eraFor } from "../eras";
import { type Rng } from "../rng";
import { seasonAge } from "../ratings";
import { teamName } from "../season/teams";
import { evaluateTrade, pickValue, playerValue, type GmProfile, type TradeContext, type TradeSide, type ValueContext } from "../trade";
import type { Mode, Pick, Player, Pos } from "../types";
import { upcomingClass } from "./draft";
import { hashOf, teamStrength } from "./market";
import { POSITION_MINIMUMS, STARTERS, addEvent, firstToCut, indexByTeam, pastJune1, releasePlayer, rosterOf, type TeamIndex } from "./roster";
import type { LeaguePlayer, LeagueState, TradeRecord } from "./state";

/** How far out picks can be traded: this draft and the next two. */
export const PICK_YEARS = 3;
/** No club gives up more than this share more value than it gets, by the true ratings. */
export const SANITY = 0.1;
const TRADE_LIMIT = 300;

/** The analytics staff: true ratings, no greed, neutral on picks. */
export const SHARP: GmProfile = { name: "sharp", skill: 1, greed: 0, pickLove: 1, capSense: 0.5 };

// ---------------------------------------------------------------- the clubs

/** A club's GM: the same person every time the save loads. */
export function gmOf(state: LeagueState, abbr: string): GmProfile {
  const h = (k: string) => hashOf(`${state.seed}:${abbr}:gm:${k}`);
  return {
    name: `${state.seed}:${abbr}`,
    skill: Math.round((0.3 + 0.6 * h("skill")) * 100) / 100,
    greed: Math.round((0.02 + 0.1 * h("greed")) * 100) / 100,
    pickLove: Math.round((0.8 + 0.5 * h("picks")) * 100) / 100,
    capSense: Math.round((0.3 + 0.5 * h("cap")) * 100) / 100,
  };
}

/** A few words on how a GM deals, for the trade screen. */
export function gmTraits(gm: GmProfile): string[] {
  const out: string[] = [];
  if (gm.skill >= 0.75) out.push("Sharp eye");
  else if (gm.skill <= 0.42) out.push("Misreads players");
  if (gm.greed >= 0.09) out.push("Drives a hard bargain");
  if (gm.pickLove >= 1.15) out.push("Loves picks");
  else if (gm.pickLove <= 0.9) out.push("Win-now");
  if (gm.capSense >= 0.7) out.push("Cap-minded");
  return out.length ? out : ["Even-handed"];
}

/** What every club is trying to do, where its picks will land, read once per call. */
export interface TradeWorld {
  index: TeamIndex;
  modes: Record<string, Mode>;
  /** 1 = picks first. */
  slots: Record<string, number>;
  /** The spring of the next draft (or the one on now). */
  draft: number;
}

function records(state: LeagueState): Record<string, { w: number; g: number }> {
  const out: Record<string, { w: number; g: number }> = {};
  if (state.phase === "offseason") return out;
  for (const g of state.schedule) {
    if (g.type !== "REG" || !g.result) continue;
    const { homeScore: h, awayScore: a } = g.result;
    for (const [t, us, them] of [[g.home, h, a], [g.away, a, h]] as const) {
      const r = (out[t] ??= { w: 0, g: 0 });
      r.g += 1;
      r.w += us > them ? 1 : us === them ? 0.5 : 0;
    }
  }
  return out;
}

export function tradeWorld(state: LeagueState): TradeWorld {
  const index = indexByTeam(state);
  const clubs = Object.keys(state.teams);
  const rec = records(state);
  const strength: Record<string, number> = {};
  for (const t of clubs) strength[t] = teamStrength(state, t, index);
  // Roster strength, then the record once a few games are in: a 6-2 club buys whatever its depth chart says.
  const score = (t: string) => {
    const r = rec[t];
    const pct = r && r.g >= 3 ? r.w / r.g : 0.5;
    const weight = r ? Math.min(1, r.g / 8) : 0;
    return strength[t] + weight * (pct - 0.5) * 16;
  };
  const ranked = [...clubs].sort((a, b) => score(b) - score(a));
  const modes: Record<string, Mode> = {};
  ranked.forEach((t, i) => { modes[t] = i < 10 ? "contend" : i >= clubs.length - 10 ? "rebuild" : "balanced"; });
  const draft = state.draft ? state.draft.season : upcomingClass(state);
  const slots: Record<string, number> = {};
  const order = state.offseason && !state.offseason.drafted && draft === state.season ? state.offseason.draftOrder : null;
  ranked.slice().reverse().forEach((t, i) => { slots[t] = order && order.includes(t) ? order.indexOf(t) + 1 : i + 1; });
  return { index, modes, slots, draft };
}

// ---------------------------------------------------------------- assets

const asPlayer = (p: LeaguePlayer): Player => ({ ...p, contract: p.contract ?? undefined });

/** Everyone on a club who could be traded: under contract for this league year. */
export function tradeable(state: LeagueState, p: LeaguePlayer | undefined, abbr?: string): p is LeaguePlayer {
  return !!p && !!p.team && (!abbr || p.team === abbr) && p.status !== "RET" && p.status !== "FA"
    && !!p.contract && lastRealSeason(p.contract) >= state.season;
}

/** The club that owns a pick now. */
export function pickOwner(state: LeagueState, season: number, round: number, from: string): string {
  for (let i = state.pickMoves.length - 1; i >= 0; i--) {
    const m = state.pickMoves[i];
    if (m.season === season && m.round === round && m.from === from) return m.to;
  }
  return from;
}

const ORD = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th"];

export function pickLabel(k: Pick): string {
  if (k.id.includes(":live:")) return `No. ${k.overall} (round ${k.round})`;
  return `${k.season} ${ORD[k.round]}${k.from === k.owner ? "" : ` (${k.from})`}`;
}

/** The picks a club owns, this draft and the next two. */
export function picksOf(state: LeagueState, abbr: string, w = tradeWorld(state)): Pick[] {
  const out: Pick[] = [];
  const clubs = Object.keys(state.teams);
  for (let s = w.draft; s < w.draft + PICK_YEARS; s++) {
    if (state.draft && s === state.draft.season) {
      for (const slot of state.draft.picks.slice(state.draft.at)) {
        if (slot.team === abbr && !slot.player) {
          out.push({ id: `pk:${s}:live:${slot.pick}`, owner: abbr, from: abbr, season: s, round: slot.round, overall: slot.pick });
        }
      }
      continue;
    }
    for (let r = 1; r <= 7; r++) {
      for (const from of clubs) {
        if (pickOwner(state, s, r, from) !== abbr) continue;
        const known = state.offseason && !state.offseason.drafted && s === state.season;
        out.push({
          id: `pk:${s}:${r}:${from}`, owner: abbr, from, season: s, round: r,
          overall: known ? (r - 1) * 32 + (w.slots[from] ?? 16) : undefined,
        });
      }
    }
  }
  return out;
}

export interface Assets { players: LeaguePlayer[]; picks: Pick[] }

function assetsOf(state: LeagueState, abbr: string, w: TradeWorld): Assets {
  return {
    players: (w.index.get(abbr) ?? []).filter((p) => tradeable(state, p, abbr)),
    picks: picksOf(state, abbr, w),
  };
}

/** Look the ids up on a club; throws on anything that is not theirs to trade. */
function resolve(state: LeagueState, abbr: string, ids: string[], w: TradeWorld, picks = picksOf(state, abbr, w)): { players: LeaguePlayer[]; picks: Pick[] } {
  const out = { players: [] as LeaguePlayer[], picks: [] as Pick[] };
  for (const id of ids) {
    if (id.startsWith("pk:")) {
      const k = picks.find((x) => x.id === id);
      if (!k) throw new Error(`${abbr} do not own that pick`);
      out.picks.push(k);
    } else {
      const p = state.players[id];
      if (!tradeable(state, p, abbr)) throw new Error(`${state.players[id]?.name ?? "That player"} cannot be traded by ${abbr}`);
      out.players.push(p);
    }
  }
  return out;
}

const side = (a: { players: LeaguePlayer[]; picks: Pick[] }): TradeSide => ({ players: a.players.map(asPlayer), picks: a.picks });

// ---------------------------------------------------------------- value

/** Each club's roster as the trade engine reads it, built once per look at the league. */
const ROSTERS = new WeakMap<TradeWorld, Map<string, ReturnType<typeof asPlayer>[]>>();

function rosterFor(w: TradeWorld, abbr: string) {
  let m = ROSTERS.get(w);
  if (!m) { m = new Map(); ROSTERS.set(w, m); }
  let r = m.get(abbr);
  if (!r) { r = (w.index.get(abbr) ?? []).filter((p) => p.team === abbr && p.status !== "RET").map(asPlayer); m.set(abbr, r); }
  return r;
}

function contextFor(state: LeagueState, abbr: string, w: TradeWorld, gm = gmOf(state, abbr)): TradeContext {
  const team = state.teams[abbr];
  const roster = rosterFor(w, abbr);
  return {
    team: { abbr, mode: w.modes[abbr] ?? "balanced", roster, picks: [] },
    gm,
    season: state.season,
    difficulty: state.difficulty,
    dead: team.dead.map((d) => ({ season: d.season, amount: d.amount, label: d.player })),
    rollover: team.rollover?.season === state.season ? team.rollover.amount : 0,
    slotOf: (t) => w.slots[t] ?? 16,
    offseason: state.phase === "offseason",
  };
}

/** What one asset is worth to a club, through its GM's eyes (or the sharp view). */
export function assetValue(state: LeagueState, abbr: string, asset: LeaguePlayer | Pick, w: TradeWorld, gm?: GmProfile): number {
  const ctx = contextFor(state, abbr, w, gm);
  const base: ValueContext = { season: ctx.season, mode: ctx.team.mode, gm: ctx.gm, difficulty: state.difficulty, roster: ctx.team.roster };
  return "owner" in asset ? pickValue(asset, base, ctx.slotOf) : playerValue(asPlayer(asset), base);
}

export interface ClubVerdict {
  accept: boolean;
  reason?: "value" | "cap" | "roster";
  /** In his eyes. */
  gets: number;
  gives: number;
  /** What he needs to get to say yes. */
  needs: number;
  /** In the analytics staff's eyes. */
  sharpGets: number;
  sharpGives: number;
}

/** Would this club make the deal: getting `gets`, giving `gives`? */
export function clubVerdict(state: LeagueState, abbr: string, gets: Assets, gives: Assets, w: TradeWorld): ClubVerdict {
  const ctx = contextFor(state, abbr, w);
  const v = evaluateTrade(ctx, side(gets), side(gives));
  const s = evaluateTrade({ ...ctx, gm: SHARP }, side(gets), side(gives));
  const margin = Math.max(0, ctx.gm.greed + ({ rookie: -0.06, pro: 0, "all-pro": 0.05, legend: 0.1 }[state.difficulty]));
  const needs = Math.round((v.gives * (1 + margin) + 1) * 10) / 10;
  let accept = v.accept;
  let reason = v.reason;
  if (accept && s.gets < s.gives * (1 - SANITY)) { accept = false; reason = "value"; }
  if (accept && !positionsHold(state, abbr, gets, gives, w)) { accept = false; reason = "roster"; }
  return { accept, reason, gets: v.gets, gives: v.gives, needs, sharpGets: s.gets, sharpGives: s.gives };
}

/** A computer club never trades itself below its minimum at a position. */
function positionsHold(state: LeagueState, abbr: string, gets: Assets, gives: Assets, w: TradeWorld): boolean {
  if (abbr === state.userTeam) return true;
  const count: Partial<Record<Pos, number>> = {};
  for (const p of w.index.get(abbr) ?? []) if (p.team === abbr && p.status === "ACT") count[p.pos] = (count[p.pos] ?? 0) + 1;
  for (const p of gets.players) count[p.pos] = (count[p.pos] ?? 0) + 1;
  for (const p of gives.players) count[p.pos] = (count[p.pos] ?? 0) - 1;
  return gives.players.every((p) => (count[p.pos] ?? 0) >= Math.min(POSITION_MINIMUMS[p.pos], 2));
}

/** A club's cap room this league year after the deal. */
export function capAfter(state: LeagueState, abbr: string, incoming: LeaguePlayer[], outgoing: LeaguePlayer[], w: TradeWorld): number {
  const season = state.season;
  const out = new Set(outgoing.map((p) => p.id));
  const contracts: Contract[] = (w.index.get(abbr) ?? [])
    .filter((p) => p.team === abbr && p.contract && p.status !== "RET" && !out.has(p.id))
    .map((p) => p.contract!);
  for (const p of incoming) if (p.contract) contracts.push(tradeAway(p.contract, season).forNewTeam);
  const team = state.teams[abbr];
  const dead = team.dead.map((d) => ({ season: d.season, amount: d.amount, label: d.player }));
  for (const p of outgoing) {
    if (!p.contract) continue;
    const now = prorationIn(p.contract, season);
    const later = remainingProration(p.contract, season + 1);
    dead.push({ season, amount: Math.round(pastJune1(state) ? now : now + later), label: p.id });
  }
  const rollover = team.rollover?.season === season ? team.rollover.amount : 0;
  return capSheet(contracts, dead, season, { rollover, offseason: state.phase === "offseason" }).space;
}

// ---------------------------------------------------------------- the window

export interface TradeWindow { open: boolean; note: string }

export function tradeWindow(state: LeagueState): TradeWindow {
  const deadline = eraFor(state.season).tradeDeadlineAfterWeek;
  if (state.phase === "regular") {
    if (state.week <= deadline) {
      const left = deadline - state.week;
      return { open: true, note: left === 0 ? `Deadline day: trades close after week ${deadline}.` : `The deadline is after week ${deadline}, ${left + 1} weeks away.` };
    }
    return { open: false, note: `The deadline passed after week ${deadline}. Trades open again with the new league year.` };
  }
  if (state.phase === "playoffs") return { open: false, note: "The deadline has passed. Trades open again with the new league year." };
  if (!state.offseason) return { open: false, note: "Trades open again with the new league year." };
  if (state.draft) return { open: true, note: "Draft day: picks on the board can change hands." };
  return { open: true, note: "The new league year is open for trades." };
}

// ---------------------------------------------------------------- the user's deals

/** A trade the user puts together: what goes to the other club, and what comes back. */
export interface Deal { partner: string; give: string[]; get: string[] }

export interface TradePreview {
  accept: boolean;
  reason?: "value" | "cap" | "roster" | "my-cap" | "closed" | "empty";
  /** The other GM's answer, in a line. */
  line: string;
  theirGets: number;
  theirGives: number;
  theirNeeds: number;
  /** Their view of the deal: 1 is a yes. */
  meter: number;
  /** Your staff's read (true ratings, your club's plans). */
  myGets: number;
  myGives: number;
  capAfter: { me: number; them: number };
}

export function previewTrade(state: LeagueState, deal: Deal, w = tradeWorld(state)): TradePreview {
  const me = state.userTeam;
  const { partner } = deal;
  if (!state.teams[partner] || partner === me) throw new Error("Pick a club to trade with");
  const give = resolve(state, me, deal.give, w);
  const get = resolve(state, partner, deal.get, w);
  const window = tradeWindow(state);
  const them = clubVerdict(state, partner, give, get, w);
  const mine = clubSharp(state, me, get, give, w);
  const cap = { me: capAfter(state, me, get.players, give.players, w), them: capAfter(state, partner, give.players, get.players, w) };
  const base = {
    theirGets: them.gets, theirGives: them.gives, theirNeeds: them.needs,
    meter: them.needs > 0 ? Math.round((them.gets / them.needs) * 100) / 100 : 1,
    myGets: mine.gets, myGives: mine.gives, capAfter: cap,
  };
  if (!window.open) return { ...base, accept: false, reason: "closed", line: window.note };
  if (!deal.give.length && !deal.get.length) return { ...base, accept: false, reason: "empty", line: "Put something on the table." };
  if (cap.me < 0 && cap.me < capAfter(state, me, [], [], w)) return { ...base, accept: false, reason: "my-cap", line: "That would put you over the cap." };
  if (them.accept) return { ...base, accept: true, line: `${partner} would take that.` };
  if (them.reason === "cap") return { ...base, accept: false, reason: "cap", line: `That puts ${partner} over the cap.` };
  if (them.reason === "roster") return { ...base, accept: false, reason: "roster", line: `${partner} can't make that work on their roster.` };
  const close = base.meter >= 0.85;
  return { ...base, accept: false, reason: "value", line: close ? `Close. ${partner} want a little more.` : `${partner} aren't interested at that price.` };
}

/** The user's staff's view of what comes and goes. */
function clubSharp(state: LeagueState, abbr: string, gets: Assets, gives: Assets, w: TradeWorld) {
  const ctx = contextFor(state, abbr, w, SHARP);
  const v = evaluateTrade(ctx, side(gets), side(gives));
  return { gets: v.gets, gives: v.gives };
}

/** Send the offer. Throws with the GM's answer when he says no. */
export function proposeTrade(state: LeagueState, deal: Deal): string {
  const w = tradeWorld(state);
  const p = previewTrade(state, deal, w);
  if (!p.accept) throw new Error(p.line);
  return executeTrade(state, state.userTeam, deal.partner, deal.give, deal.get, w);
}

export function setBlock(state: LeagueState, ids: string[]): void {
  state.tradeBlock = ids.filter((id) => tradeable(state, state.players[id], state.userTeam));
}

// ---------------------------------------------------------------- doing it

/** Make the trade: `a` sends `aGives` to `b`, `b` sends `bGives` to `a`. Returns the line for the news. */
export function executeTrade(state: LeagueState, a: string, b: string, aGives: string[], bGives: string[], w = tradeWorld(state)): string {
  const fromA = resolve(state, a, aGives, w);
  const fromB = resolve(state, b, bGives, w);
  for (const [assets, from, to] of [[fromA, a, b], [fromB, b, a]] as const) {
    for (const p of assets.players) movePlayer(state, p, from, to);
    for (const k of assets.picks) movePick(state, k, from, to);
  }
  // In the season a club carries 53: whoever came out ahead on bodies cuts the extras.
  if (state.phase !== "offseason") {
    const size = eraFor(state.season).activeRoster;
    for (const [club, incoming] of [[a, fromB.players], [b, fromA.players]] as const) {
      const protect = new Set(incoming.map((p) => p.id));
      for (let guard = 0; guard < 5 && rosterOf(state, club, "ACT").length > size; guard++) {
        const cut = firstToCut(state, club, protect);
        if (!cut) break;
        releasePlayer(state, cut.id, "released");
      }
    }
  }
  const words = (x: Assets) => [...x.players.map((p) => `${p.pos} ${p.name}`), ...x.picks.map(pickLabel)];
  const list = (xs: string[]) => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
  const text = `${a} trade ${list(words(fromA)) || "nothing"} to ${b} for ${list(words(fromB)) || "nothing"}.`;
  const record: TradeRecord = {
    season: state.season, week: state.week,
    when: state.draft ? "draft" : state.phase === "offseason" ? "offseason" : "season",
    teams: [a, b], gets: [words(fromB), words(fromA)],
    user: a === state.userTeam || b === state.userTeam,
    modes: [w.modes[a] ?? "balanced", w.modes[b] ?? "balanced"],
  };
  (state.trades ??= []).push(record);
  if (state.trades.length > TRADE_LIMIT) state.trades.splice(0, state.trades.length - TRADE_LIMIT);
  if (state.tradeBlock) state.tradeBlock = state.tradeBlock.filter((id) => state.players[id]?.team === state.userTeam);
  addEvent(state, { kind: "trade", team: a, text });
  return text;
}

function movePlayer(state: LeagueState, p: LeaguePlayer, from: string, to: string) {
  const season = state.season;
  if (p.contract) {
    const now = Math.round(prorationIn(p.contract, season));
    const later = Math.round(remainingProration(p.contract, season + 1));
    const team = state.teams[from];
    if (pastJune1(state)) {
      if (now) team.dead.push({ season, amount: now, player: p.id });
      if (later) team.dead.push({ season: season + 1, amount: later, player: p.id });
    } else if (now + later) {
      team.dead.push({ season, amount: now + later, player: p.id });
    }
    p.contract = tradeAway(p.contract, season).forNewTeam;
  }
  const depth = state.teams[from].depth;
  for (const pos of Object.keys(depth) as Pos[]) depth[pos] = depth[pos]!.filter((id) => id !== p.id);
  p.team = to;
  p.capHitActual = null;
}

function movePick(state: LeagueState, k: Pick, from: string, to: string) {
  if (k.id.includes(":live:")) {
    const slot = state.draft?.picks.find((x) => x.pick === k.overall);
    if (!slot || slot.team !== from || slot.player) throw new Error("That pick is gone");
    slot.team = to;
    return;
  }
  state.pickMoves.push({ season: k.season, round: k.round, from: k.from, to, why: `trade with ${from}` });
}

// ---------------------------------------------------------------- the finder

export interface FoundDeal extends Deal {
  /** Your staff's read: what you get less what you give. */
  edge: number;
  /** What they'd take, by the user's labels. */
  giveLabels: string[];
  getLabels: string[];
}

const label = (state: LeagueState, x: LeaguePlayer | Pick) =>
  "owner" in x ? pickLabel(x) : `${x.pos} ${x.name}, ${x.ovr} ovr, ${seasonAge(x.born, state.season)}`;

/**
 * Fill in the user's side until `partner` says yes, spending what the user's
 * staff values least against what the partner values most, then trim
 * anything the deal does not need. Null when nothing gets it done.
 */
export function completeDeal(state: LeagueState, deal: Deal, w = tradeWorld(state), pool?: string[]): Deal | null {
  const me = state.userTeam;
  const mine = assetsOf(state, me, w);
  const get = resolve(state, deal.partner, deal.get, w);
  const taken = new Set(deal.give);
  const candidates = [...mine.players, ...mine.picks]
    .filter((x) => !taken.has(x.id) && (!pool || pool.includes(x.id)))
    .map((x) => ({ x, theirs: assetValue(state, deal.partner, x, w), ours: Math.max(0.5, assetValue(state, me, x, w, SHARP)) }))
    .filter((c) => c.theirs > 0.5)
    .sort((p, q) => q.theirs / q.ours - p.theirs / p.ours)
    .slice(0, 24);
  const check = (ids: string[]) => clubVerdict(state, deal.partner, resolve(state, me, ids, w, mine.picks), get, w).accept
    && capAfter(state, me, get.players, resolve(state, me, ids, w, mine.picks).players, w) >= Math.min(0, capAfter(state, me, [], [], w));
  let give = [...deal.give];
  if (check(give)) return { ...deal, give };
  // One piece that does it alone, the cheapest to us.
  const single = candidates.filter((c) => check([...give, c.x.id])).sort((p, q) => p.ours - q.ours)[0];
  if (single) return { ...deal, give: [...give, single.x.id] };
  // Otherwise add, best ratio first, up to four pieces, then trim.
  let ok = false;
  for (const c of candidates) {
    if (give.length - deal.give.length >= 4) break;
    give.push(c.x.id);
    if (check(give)) { ok = true; break; }
  }
  if (!ok) return null;
  const added = give.filter((id) => !taken.has(id));
  const worth = (id: string) => candidates.find((c) => c.x.id === id)?.ours ?? 0;
  for (const id of added.sort((p, q) => worth(q) - worth(p))) {
    const trial = give.filter((x) => x !== id);
    if (check(trial)) give = trial;
  }
  return { ...deal, give };
}

function found(state: LeagueState, deal: Deal, w: TradeWorld): FoundDeal {
  const me = state.userTeam;
  const give = resolve(state, me, deal.give, w);
  const get = resolve(state, deal.partner, deal.get, w);
  const v = clubSharp(state, me, get, give, w);
  return {
    ...deal,
    edge: Math.round((v.gets - v.gives) * 10) / 10,
    giveLabels: [...give.players, ...give.picks].map((x) => label(state, x)),
    getLabels: [...get.players, ...get.picks].map((x) => label(state, x)),
  };
}

/** What every other club would give for one of the user's players or picks, best first. */
export function shopAsset(state: LeagueState, id: string, limit = 8): FoundDeal[] {
  const w = tradeWorld(state);
  const me = state.userTeam;
  const out: FoundDeal[] = [];
  for (const partner of Object.keys(state.teams)) {
    if (partner === me) continue;
    const theirs = assetsOf(state, partner, w);
    const ask = resolve(state, me, [id], w);
    const candidates = [...theirs.players, ...theirs.picks]
      .map((x) => ({ x, ours: assetValue(state, me, x, w, SHARP) }))
      .filter((c) => c.ours > 0.5)
      .sort((p, q) => q.ours - p.ours)
      .slice(0, 14);
    const get: string[] = [];
    for (const c of candidates) {
      const trial = [...get, c.x.id];
      const t = resolve(state, partner, trial, w, theirs.picks);
      if (clubVerdict(state, partner, ask, t, w).accept && capAfter(state, me, t.players, ask.players, w) >= Math.min(0, capAfter(state, me, [], [], w))) get.push(c.x.id);
      if (get.length >= 3) break;
    }
    if (get.length) out.push(found(state, { partner, give: [id], get }, w));
  }
  return out.sort((a, b) => b.edge - a.edge).slice(0, limit);
}

/** Fill in the user's side of a deal they started, with the staff's read on it. */
export function finishDeal(state: LeagueState, deal: Deal): FoundDeal | null {
  const w = tradeWorld(state);
  const d = completeDeal(state, deal, w);
  return d ? found(state, d, w) : null;
}

/** The cheapest package of the user's for one player or pick on another club. */
export function targetAsset(state: LeagueState, partner: string, id: string): FoundDeal | null {
  const w = tradeWorld(state);
  const deal = completeDeal(state, { partner, give: [], get: [id] }, w, undefined);
  return deal ? found(state, deal, w) : null;
}

/** Every club's best player at a position who would start for the user, and what each would cost. */
export function findAtPosition(state: LeagueState, pos: Pos, limit = 8): FoundDeal[] {
  const w = tradeWorld(state);
  const me = state.userTeam;
  const ours = (w.index.get(me) ?? []).filter((p) => p.pos === pos && p.status !== "RET").map((p) => p.ovr).sort((a, b) => b - a);
  const bar = ours[STARTERS[pos] - 1] ?? 0;
  const out: FoundDeal[] = [];
  for (const partner of Object.keys(state.teams)) {
    if (partner === me) continue;
    const best = (w.index.get(partner) ?? [])
      .filter((p) => p.pos === pos && tradeable(state, p, partner) && p.ovr > bar)
      .sort((a, b) => b.ovr - a.ovr)[0];
    if (!best) continue;
    const deal = completeDeal(state, { partner, give: [], get: [best.id] }, w);
    if (deal) out.push(found(state, deal, w));
  }
  return out.sort((a, b) => b.edge - a.edge).slice(0, limit);
}

// ---------------------------------------------------------------- computer clubs

const RANK: Record<Mode, number> = { contend: 2, balanced: 1, rebuild: 0 };

/**
 * A buyer looks for a starter the seller would move, and the seller builds a
 * price from the buyer's picks and spare young players. Both GMs have to say
 * yes. Returns the line for the news, or null when nothing came of it.
 */
export function aiTrade(state: LeagueState, rng: Rng, buyer: string, seller: string, w = tradeWorld(state)): string | null {
  if (buyer === seller || buyer === state.userTeam || seller === state.userTeam) return null;
  const bRoster = (w.index.get(buyer) ?? []).filter((p) => p.team === buyer && p.status !== "RET");
  const needs: Array<{ pos: Pos; bar: number }> = [];
  for (const pos of Object.keys(STARTERS) as Pos[]) {
    if (pos === "K" || pos === "P") continue;
    const ovrs = bRoster.filter((p) => p.pos === pos).map((p) => p.ovr).sort((a, b) => b - a);
    needs.push({ pos, bar: ovrs[STARTERS[pos] - 1] ?? 50 });
  }
  const targets = (w.index.get(seller) ?? [])
    .filter((p) => tradeable(state, p, seller) && seasonAge(p.born, state.season) >= 25 && p.status === "ACT")
    .map((p) => ({ p, gain: p.ovr - (needs.find((n) => n.pos === p.pos)?.bar ?? 99) }))
    .filter((t) => t.gain >= 4 && t.p.ovr >= 68)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, 4);
  if (!targets.length) return null;
  // The buyer pays in picks first, then young players who would not start for him.
  const bAssets = assetsOf(state, buyer, w);
  const start = Math.floor(rng() * targets.length);
  for (let t = 0; t < targets.length; t++) {
    const target = targets[(start + t) % targets.length].p;
    const give = priceFor(state, buyer, seller, target, needs, bAssets, w);
    if (give) return executeTrade(state, buyer, seller, give, [target.id], w);
  }
  return null;
}

/** The least a computer club wants back, in overall, for its first- or second-round pick. */
export const FIRST_FOR = 85;
export const SECOND_FOR = 79;

/** Is he among the club's starters at his position? */
function starts(state: LeagueState, abbr: string, p: LeaguePlayer, w: TradeWorld): boolean {
  const better = (w.index.get(abbr) ?? []).filter((q) => q.id !== p.id && q.team === abbr && q.pos === p.pos && q.status === "ACT" && q.ovr > p.ovr).length;
  return better < STARTERS[p.pos];
}

/** A first- or second-round pick in his first two years: clubs hang on to those. */
function freshPick(state: LeagueState, p: LeaguePlayer): boolean {
  return p.pick != null && p.pick <= 64 && p.draftYear != null && state.season - p.draftYear < 2;
}

function priceFor(
  state: LeagueState, buyer: string, seller: string, target: LeaguePlayer,
  needs: Array<{ pos: Pos; bar: number }>, bAssets: ReturnType<typeof assetsOf>, w: TradeWorld,
): string[] | null {
  const ask = resolve(state, seller, [target.id], w);
  // Young players who would not start for the buyer, and never a fresh high pick.
  const spare = bAssets.players.filter((p) => seasonAge(p.born, state.season) <= 26 && !freshPick(state, p) && p.pos !== target.pos && !starts(state, buyer, p, w));
  // No club spends a first on a role player, or a second on a depth piece.
  const roundOk = (k: Pick) => k.round > 2 || target.ovr >= (k.round === 1 ? FIRST_FOR : SECOND_FOR);
  const rate = (xs: Array<LeaguePlayer | Pick>) => xs
    .map((x) => ({ x, sellerV: assetValue(state, seller, x, w), buyerV: Math.max(0.5, assetValue(state, buyer, x, w)) }))
    .filter((c) => c.sellerV > 0.5)
    .sort((p, q) => q.sellerV / q.buyerV - p.sellerV / p.buyerV);
  const candidates = [...rate(bAssets.picks.filter(roundOk)).slice(0, 10), ...rate(spare).slice(0, 6)];
  const sells = (ids: string[]) => clubVerdict(state, seller, resolve(state, buyer, ids, w, bAssets.picks), ask, w).accept;
  // One piece that does it alone, the cheapest to the buyer; otherwise build it up.
  // Only a piece worth near the player to the seller could do it alone.
  const worthIt = assetValue(state, seller, target, w) * 0.8;
  const single = candidates.filter((c) => c.sellerV >= worthIt).sort((p, q) => p.buyerV - q.buyerV).find((c) => sells([c.x.id]));
  let give: string[] = single ? [single.x.id] : [];
  if (!single) {
    let done = false;
    for (const c of candidates) {
      give.push(c.x.id);
      if (sells(give)) { done = true; break; }
      if (give.length >= 4) break;
    }
    if (!done) return null;
    const worth = (id: string) => candidates.find((c) => c.x.id === id)?.buyerV ?? 0;
    for (const id of [...give].sort((p, q) => worth(q) - worth(p))) {
      const trial = give.filter((x) => x !== id);
      if (trial.length && sells(trial)) give = trial;
    }
  }
  const pay = resolve(state, buyer, give, w, bAssets.picks);
  return clubVerdict(state, buyer, ask, pay, w).accept ? give : null;
}

/**
 * A few chances for computer clubs to deal: buyers from the top of the
 * league, sellers from the bottom, now and then two clubs in the middle.
 */
export function aiTradeRound(state: LeagueState, rng: Rng, attempts: number): number {
  let made = 0;
  let w = tradeWorld(state);
  for (let i = 0; i < attempts; i++) {
    const clubs = Object.keys(w.modes).filter((t) => t !== state.userTeam);
    const by = (m: Mode) => clubs.filter((t) => w.modes[t] === m);
    const strict = rng() < 0.8;
    const buyers = strict ? by("contend") : [...by("contend"), ...by("balanced")];
    const sellers = strict ? by("rebuild") : [...by("rebuild"), ...by("balanced")];
    if (!buyers.length || !sellers.length) continue;
    const buyer = buyers[Math.floor(rng() * buyers.length)];
    const first = Math.floor(rng() * sellers.length);
    for (let k = 0; k < Math.min(3, sellers.length); k++) {
      const seller = sellers[(first + k) % sellers.length];
      if (seller === buyer || RANK[w.modes[buyer]] < RANK[w.modes[seller]]) continue;
      if (aiTrade(state, rng, buyer, seller, w)) { made++; w = tradeWorld(state); break; }
    }
  }
  return made;
}

/** In-season: a trickle of deals each week, a rush on deadline day. */
export function aiTradesThisWeek(state: LeagueState, rng: Rng): number {
  if (state.phase !== "regular") return 0;
  const deadline = eraFor(state.season).tradeDeadlineAfterWeek;
  if (state.week > deadline) return 0;
  return aiTradeRound(state, rng, state.week === deadline ? 10 : state.week >= deadline - 2 ? 3 : 1);
}

/**
 * Draft day: a club behind the one on the clock moves up, paying with its
 * own later pick and whatever more the club on the clock wants. Both say yes
 * or nothing happens.
 */
/** How far over the chart a club moving up on draft day will pay. */
export const DRAFT_LOVE = 0.3;

export function aiDraftTrade(state: LeagueState, rng: Rng): string | null {
  const d = state.draft;
  if (!d) return null;
  const slot = d.picks[d.at];
  if (!slot || slot.team === state.userTeam || slot.round > 4) return null;
  const w = tradeWorld(state);
  const behind = d.picks.slice(d.at + 4, d.at + 28).filter((x) => x.team !== slot.team && x.team !== state.userTeam && !x.player);
  if (!behind.length) return null;
  const mover = behind[Math.floor(rng() * behind.length)];
  const up = `pk:${d.season}:live:${slot.pick}`;
  const theirs = picksOf(state, mover.team, w);
  const ask = resolve(state, slot.team, [up], w);
  const give = [`pk:${d.season}:live:${mover.pick}`];
  const extras = theirs
    .filter((k) => !give.includes(k.id) && !(k.season === d.season && k.overall != null && k.overall < slot.pick))
    .map((k) => ({ k, v: assetValue(state, slot.team, k, w) }))
    .sort((a, b) => a.v - b.v);
  const pay = (ids: string[]) => resolve(state, mover.team, ids, w, theirs);
  const sells = (ids: string[]) => clubVerdict(state, slot.team, pay(ids), ask, w).accept;
  if (!sells(give)) {
    // The one extra pick that gets it done, the cheapest; else build it up.
    const one = extras.find((e) => sells([...give, e.k.id]));
    if (one) give.push(one.k.id);
    else {
      for (const e of [...extras].reverse()) {
        give.push(e.k.id);
        if (sells(give) || give.length >= 3) break;
      }
      if (!sells(give)) return null;
    }
  }
  // The club moving up has a player in mind, so it pays over the chart, within reason.
  const mine = clubVerdict(state, mover.team, ask, pay(give), w);
  if (mine.gives > mine.gets * (1 + DRAFT_LOVE) || mine.sharpGives > mine.sharpGets * (1 + DRAFT_LOVE)) return null;
  return executeTrade(state, mover.team, slot.team, give, [up], w);
}

// ---------------------------------------------------------------- the screen

export interface AssetRow {
  id: string;
  kind: "player" | "pick";
  label: string;
  sub: string;
  pos?: Pos;
  ovr?: number;
  /** Your staff's read. */
  value: number;
  capHit?: number;
  onBlock?: boolean;
}

export interface TradesView {
  window: TradeWindow;
  me: string;
  partner: string;
  partners: Array<{ abbr: string; name: string; mode: Mode; traits: string[]; capSpace: number }>;
  myMode: Mode;
  mine: AssetRow[];
  theirs: AssetRow[];
  block: string[];
  recent: Array<{ text: string; when: string; mine: boolean }>;
}

const WHEN: Record<TradeRecord["when"], string> = { season: "In season", offseason: "Offseason", draft: "Draft day" };

export function tradesView(state: LeagueState, partner?: string): TradesView {
  const w = tradeWorld(state);
  const me = state.userTeam;
  const others = Object.keys(state.teams).filter((t) => t !== me).sort();
  const pick = partner && others.includes(partner) ? partner : others[0];
  const block = new Set(state.tradeBlock ?? []);
  const rows = (abbr: string): AssetRow[] => {
    const a = assetsOf(state, abbr, w);
    const players: AssetRow[] = a.players.map((p) => ({
      id: p.id, kind: "player", label: p.name, pos: p.pos, ovr: p.ovr,
      sub: `${p.pos} · ${seasonAge(p.born, state.season)} yrs · ${p.ovr} ovr / ${p.pot} pot`,
      value: assetValue(state, me, p, w, SHARP),
      capHit: p.contract ? capHit(p.contract, state.season) : 0,
      onBlock: block.has(p.id),
    }));
    const picks: AssetRow[] = a.picks.map((k) => ({
      id: k.id, kind: "pick", label: pickLabel(k),
      sub: k.overall ? `Overall ${k.overall}` : `Projected ${ORD[k.round]} round, from ${k.from}`,
      value: assetValue(state, me, k, w, SHARP),
    }));
    return [...players.sort((x, y) => y.value - x.value), ...picks];
  };
  const clubs = state.trades ?? [];
  return {
    window: tradeWindow(state),
    me,
    partner: pick,
    myMode: w.modes[me],
    partners: others.map((t) => ({
      abbr: t, name: teamName(t, state.season), mode: w.modes[t], traits: gmTraits(gmOf(state, t)),
      capSpace: capAfter(state, t, [], [], w),
    })),
    mine: rows(me),
    theirs: rows(pick),
    block: [...block],
    recent: clubs.slice(-20).reverse().map((r) => ({
      text: `${r.teams[0]} get ${r.gets[0].join(", ") || "nothing"}; ${r.teams[1]} get ${r.gets[1].join(", ") || "nothing"}.`,
      when: `${WHEN[r.when]} ${r.season}${r.when === "season" ? `, week ${r.week}` : ""}`,
      mine: r.user,
    })),
  };
}
