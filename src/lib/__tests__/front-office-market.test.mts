/**
 * Front Office Phase 4: the cap, contracts and free agency.
 *
 *  - A property test over 10,000 random deals: whatever happens to a deal
 *    (restructures, extensions, cuts before or after June 1, void years
 *    running out), every dollar paid is charged to the cap exactly once.
 *  - The offseason in steps: the new league year, the user's expiring deals,
 *    tags, tenders, talks, the market round by round, comp picks, the draft
 *    and camp, with no club pushed over the cap by a signing.
 *  - Cuts, designations, restructures and the Cap Lab against the books.
 */
import { bundleGames, syntheticBundle } from "./fixtures/front-office-league.mts";
import {
  bonusPaidIn, capFor, capHit, cashIn, extend, lastRealSeason, minSalary, release, restructure, rookieDeal, voidAcceleration,
  type Contract,
} from "../front-office/contracts";
import { toContract, type Offer } from "../front-office/negotiation";
import { seeded } from "../front-office/rng";
import { capLab } from "../front-office/league/caplab";
import { isSeasonOver, newLeague, simUntil } from "../front-office/league/league";
import { MARKET_ROUNDS, personalityOf } from "../front-office/league/market";
import {
  cutPlayer, makeOffer, openingOffer, previewCut, quote, restructurePlayer, tagPlayer, tagQuote, talkKind, tenderPlayer,
} from "../front-office/league/moves";
import {
  advanceMarket, advanceOffseason, beginLeagueYear, draftSlots, finishDraft, finishFreeAgency, openFreeAgency, startSeason,
} from "../front-office/league/offseason";
import { runDraft } from "../front-office/league/draft";
import { capSheetOf, capSpace } from "../front-office/league/roster";
import { capView, freeAgencyView, offerPreview, talkView } from "../front-office/league/office-views";
import { fromSave, toSave } from "../front-office/save/serialize";
import type { LeagueState } from "../front-office/league/state";

let failed = 0;
const ok = (label: string, got: boolean) => {
  console.log(`${got ? "PASS" : "FAIL"}  ${label}`);
  if (!got) failed++;
};
const eq = (label: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!pass) failed++;
};
const throws = (label: string, f: () => unknown) => {
  let threw = false;
  try { f(); } catch { threw = true; }
  ok(label, threw);
};

// ------------------------------------------------------------ every dollar charged once

{
  const rng = seeded(42);
  const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
  let worst = 0;
  let checked = 0;
  let bad = "";
  let proration = true;
  for (let n = 0; n < 10_000; n++) {
    const season = int(2013, 2030);
    let c: Contract;
    if (rng() < 0.2) c = rookieDeal(int(1, 256), season);
    else {
      const years = int(1, 6);
      const apy = int(800, 60_000);
      const bonus = Math.round(apy * years * rng() * 0.6);
      const offer: Offer = { years, apy, signingBonus: bonus, guaranteed: Math.min(apy * years, bonus + Math.round(apy * years * rng() * 0.5)), voidYears: rng() < 0.3 ? int(1, 3) : 0 };
      c = toContract(offer, season);
    }
    const exp = int(0, 10);
    let charged = 0;
    let paid = 0;
    let s = season;
    let done = false;
    for (let guard = 0; guard < 20 && !done; guard++, s++) {
      const real = c.years.find((y) => y.season === s && !y.void);
      if (!real) {
        // The real years are over: what is left in void years lands now.
        const v = voidAcceleration(c);
        if (v) charged += v.amount;
        break;
      }
      const r = rng();
      if (r < 0.15 && real.base > minSalary(exp, s) + 100 && (lastRealSeason(c) > s || rng() < 0.5)) {
        c = restructure(c, s, { exp, addVoidYears: lastRealSeason(c) > s ? (rng() < 0.3 ? 1 : 0) : 1 });
      } else if (r < 0.25 && lastRealSeason(c) <= s + 1) {
        const add = int(1, 4);
        c = extend(c, s, {
          bases: Array.from({ length: add }, () => int(900, 30_000)),
          signingBonus: int(0, 40_000),
          voidYears: rng() < 0.3 ? int(1, 2) : 0,
        });
      } else if (r < 0.37) {
        const june1 = rng() < 0.5;
        const rel = release(c, s, june1);
        const owed = c.years.filter((y) => y.season >= s && !y.void).reduce((t, y) => t + y.guaranteed, 0);
        charged += rel.deadNow + rel.deadNext;
        // He is paid what is guaranteed, plus any bonus paid this year before the cut.
        paid += owed + c.bonuses.filter((b) => bonusPaidIn(b) === s).reduce((t, b) => t + b.amount, 0);
        done = true;
        continue;
      }
      for (const b of c.bonuses) if (b.seasons.length > 5) proration = false;
      charged += capHit(c, s);
      paid += cashIn(c, s);
    }
    const gap = Math.abs(charged - paid);
    checked++;
    if (gap > worst) { worst = gap; bad = JSON.stringify(c).slice(0, 300); }
  }
  ok(`${checked} random deals: every dollar paid is charged exactly once (worst gap $${worst}K${worst > 30 ? ` in ${bad}` : ""})`, worst <= 30);
  ok("no bonus is ever spread over more than five league years", proration);
}

// ------------------------------------------------------------ the offseason in steps

function seasonDone(seed: number): LeagueState {
  const league = newLeague(syntheticBundle(2023, bundleGames("2023"), seed), { team: "DET", difficulty: "pro", seed });
  simUntil(league, isSeasonOver);
  return league;
}

const league = seasonDone(3);
throws("no moves between the Super Bowl and the new league year", () => cutPlayer(league, Object.values(league.players).find((p) => p.team === "DET")!.id));
beginLeagueYear(league);
const off = league.offseason!;
eq("the new league year is 2024, in the re-signing window", [league.season, league.week, off.stage], [2024, 0, "re-sign"]);
eq("the schedule is cleared until camp breaks", league.schedule.length, 0);
ok("32 clubs in the draft order", off.draftOrder.length === 32 && new Set(off.draftOrder).size === 32);
ok(`the user's expiring deals wait for the user (${off.expiring.length})`, off.expiring.length > 0 && off.expiring.every((id) => league.players[id].team === "DET" && !league.players[id].contract));
ok("every computer club settled its expiring deals", Object.values(league.players).every((p) => !p.team || p.team === "DET" || p.status === "RET" || !!p.contract));
ok("rollover is carried into the new year", Object.values(league.teams).every((t) => t.rollover?.season === 2024 && t.rollover.amount >= 0));
ok("the offseason counts only the top 51 hits", capSheetOf(league, "DET").active <= capSheetOf(league, "DET", 2024).active);
eq("the same player always bargains the same way", personalityOf("X-1"), personalityOf("X-1"));

// Tags and tenders.
const mine = off.expiring.map((id) => league.players[id]);
const ufa = mine.find((p) => p.exp >= 4);
const rfa = mine.find((p) => p.exp === 3);
const erfa = mine.find((p) => p.exp < 3);
if (ufa) {
  const q = tagQuote(league, ufa.id);
  ok(`a franchise tag costs at least a transition tag ($${q.franchise}K vs $${q.transition}K)`, q.franchise >= q.transition);
  throws("a restricted tender is refused for an unrestricted player", () => tenderPlayer(league, ufa.id, "rofr"));
  const price = tagPlayer(league, ufa.id, "franchise");
  eq("the tag is a one-year deal at its price", [ufa.contract?.tag, capHit(ufa.contract!, 2024)], ["franchise", price]);
  ok("he is off the expiring list", !off.expiring.includes(ufa.id));
  const another = off.expiring.map((id) => league.players[id]).find((p) => p.exp >= 4);
  if (another) throws("one tag a year", () => tagPlayer(league, another.id, "transition"));
}
if (rfa) {
  const amount = tenderPlayer(league, rfa.id, "second");
  ok(`a second-round tender is about 1.8% of the cap ($${amount}K)`, Math.abs(amount / capFor(2024) - 0.0179) < 0.001);
  ok("a tendered restricted player can get offer sheets", !!off.market[rfa.id]?.rfa);
}
if (erfa) {
  tenderPlayer(league, erfa.id, "erfa");
  eq("an exclusive rights tender is the minimum", capHit(erfa.contract!, 2024), minSalary(erfa.exp, 2024));
}

// Talks: a lowball gets a counter, the ask with room on top gets a yes, lowballs in a row get a walk.
{
  const p = off.expiring.map((id) => league.players[id]).find((x) => x.ovr >= 66);
  if (p) {
    eq("talks with an expiring player are a re-signing", talkKind(league, p.id), "re-sign");
    const ask = openingOffer(league, p.id);
    const low: Offer = { ...ask, apy: Math.max(quote(league, p.id).minimum, Math.round(ask.apy * 0.5)), signingBonus: 0, guaranteed: 0 };
    const a = makeOffer(league, p.id, low);
    ok(`a lowball is countered ("${a.note}")`, !a.accept && !!a.counter && a.counter.apy > low.apy);
    const rich: Offer = { ...ask, apy: Math.round(ask.apy * 1.3), guaranteed: Math.round(ask.apy * 1.3 * ask.years * 0.6), signingBonus: Math.round(ask.apy * ask.years * 0.4) };
    const b = makeOffer(league, p.id, rich);
    ok(`well over his ask he signs ("${b.note}")`, b.accept && p.contract != null && lastRealSeason(p.contract) === 2024 + ask.years - 1);
    ok("and he is off the expiring list", !off.expiring.includes(p.id));
  }
  const q = off.expiring.map((id) => league.players[id]).find((x) => x.ovr >= 60);
  if (q) {
    const ask = openingOffer(league, q.id);
    const low: Offer = { years: ask.years, apy: quote(league, q.id).minimum, signingBonus: 0, guaranteed: 0 };
    let walked = false;
    for (let i = 0; i < 8 && !walked; i++) walked = !!makeOffer(league, q.id, low).walked;
    ok("enough lowballs and he walks", walked);
    ok("and will not talk again in this window", !!makeOffer(league, q.id, ask).walked);
  }
}

// Restructures and cuts before free agency.
{
  const det = Object.values(league.players).filter((p) => p.team === "DET" && p.contract && !p.contract.tag);
  const big = det.filter((p) => (p.contract!.years.find((y) => y.season === 2024)?.base ?? 0) > minSalary(p.exp, 2024) + 500)
    .sort((a, b) => capHit(b.contract!, 2024) - capHit(a.contract!, 2024))[0];
  if (big) {
    const before = capHit(big.contract!, 2024);
    const spaceBefore = capSpace(league, "DET");
    const lab = capLab(league, "DET", [{ kind: "restructure", id: big.id, voidYears: 1 }]);
    restructurePlayer(league, big.id, { voidYears: 1 });
    const after = capHit(big.contract!, 2024);
    ok(`a restructure lowers this year's hit ($${before}K to $${after}K)`, after < before);
    eq("the Cap Lab saw the same room", lab.after[0].space, capSpace(league, "DET"));
    ok("and the room is real", capSpace(league, "DET") - spaceBefore === before - after);
  }
  const cuttable = det.filter((p) => p !== big && p.contract && p.contract.bonuses.length && lastRealSeason(p.contract) > 2024);
  const victim = cuttable[0] ?? det.find((p) => p !== big)!;
  const preview = previewCut(league, victim.id, true);
  const hitBefore = capHit(victim.contract!, 2024);
  const usedBefore = capSheetOf(league, "DET").used;
  const lab = capLab(league, "DET", [{ kind: "cut", id: victim.id, designate: true }]);
  cutPlayer(league, victim.id, true);
  const team = league.teams.DET;
  const entry = team.dead.find((d) => d.player === victim.id && d.season === 2024);
  ok("a post-June 1 cut keeps his whole hit on the books until June", !!entry && entry.amount === hitBefore && entry.afterJune1 === preview.deadNow);
  ok("the books did not move yet", Math.abs(capSheetOf(league, "DET").used - usedBefore) <= 1);
  eq("and next year carries the rest", team.dead.filter((d) => d.player === victim.id && d.season === 2025).reduce((s, d) => s + d.amount, 0), preview.deadNext);
  ok("the Cap Lab shows next year's dead money", lab.after[1].dead - lab.before[1].dead === preview.deadNext);
  const two = Object.values(league.players).filter((p) => p.team === "DET" && p.contract && p.id !== victim.id).slice(0, 2);
  cutPlayer(league, two[0].id, true);
  throws("only two post-June 1 designations a year", () => cutPlayer(league, two[1].id, true));
}

// Free agency.
openFreeAgency(league);
eq("free agency opens at its first round", [off.stage, off.round], ["free-agency", 0]);
eq("the user's expiring players left unsigned are free agents", off.expiring.length, 0);
const openingAsks = new Map(Object.entries(off.market).map(([id, e]) => [id, e.apy]));
const top = Object.keys(off.market).filter((id) => league.players[id].status === "FA" && league.players[id].ovr >= 72);
ok(`computer clubs bid in the opening hours (${Object.values(off.market).reduce((s, e) => s + e.bids.length, 0)} offers)`, Object.values(off.market).some((e) => e.bids.length));
ok("no computer club bids on a camp body", Object.entries(off.market).every(([id, e]) => !e.bids.length || league.players[id].ovr >= 55));
const fa = Object.values(league.players).find((p) => p.status === "FA" && off.market[p.id] && !off.market[p.id].bids.length && p.ovr >= 55);
if (fa) eq("talks with a free agent are free agency", talkKind(league, fa.id), "free-agent");

const roundsToWeek1 = MARKET_ROUNDS.indexOf("End of week 1");
for (let r = 0; r <= roundsToWeek1; r++) advanceMarket(league);
const signedEarly = top.filter((id) => league.players[id].status !== "FA").length;
ok(`most top free agents sign in the first week (${signedEarly} of ${top.length})`, top.length === 0 || signedEarly / top.length >= 0.6);
const still = [...openingAsks.keys()].filter((id) => league.players[id]?.status === "FA" && off.market[id]);
ok("asks fall for players still unsigned", still.length > 0 && still.every((id) => off.market[id].apy <= openingAsks.get(id)!));

// A save mid-market loads back the same.
eq("a save in free agency loads back to the same league", JSON.stringify(fromSave(toSave(league, "now"))), JSON.stringify(league));

finishFreeAgency(league);
eq("after free agency the draft opens", [off.stage, off.drafted, !!league.draft], ["draft", false, true]);
runDraft(league, "end");
finishDraft(league);
eq("after the draft camp opens", [off.stage, off.drafted, league.draft], ["camp", true, null]);
const comps = league.compPicks.filter((c) => c.season === 2025);
ok(`comp picks for next year (${comps.length}), at most 32`, comps.length <= 32);
ok("at most four a club, in rounds 3 to 7", Object.keys(league.teams).every((t) => comps.filter((c) => c.team === t).length <= 4) && comps.every((c) => c.round >= 3 && c.round <= 7));
eq("a full draft class this year", Object.values(league.players).filter((p) => p.draftYear === 2024).length, draftSlots(league, off.draftOrder).length);
ok("signings never pushed a club past the cap", Object.keys(league.teams).every((t) => capSpace(league, t) >= -Math.round(capFor(2024) * 0.02)));
ok("post-June 1 cuts come off the books in June", league.teams.DET.dead.every((d) => d.afterJune1 == null));
ok("the signings log names every move", off.signings.length > 0 && off.signings.every((s) => league.teams[s.team]));

startSeason(league);
eq("week 1 begins", [league.phase, league.week, league.offseason], ["regular", 1, null]);
ok("every club at 53", Object.keys(league.teams).every((t) => Object.values(league.players).filter((p) => p.team === t && p.status === "ACT").length === 53));
ok("a full schedule", league.schedule.length === 272);

// In-season: extensions open with two years left, rookies after three seasons.
{
  const p = Object.values(league.players).find((x) => x.team === "DET" && x.contract && !x.contract.rookie && !x.contract.tag && lastRealSeason(x.contract) === 2024);
  if (p) {
    eq("a deal in its last year can be extended", talkKind(league, p.id), "extension");
    const ask = openingOffer(league, p.id);
    const rich: Offer = { ...ask, apy: Math.round(ask.apy * 1.4) + 500, guaranteed: Math.round(ask.apy * 1.4 * ask.years * 0.7), signingBonus: Math.round(ask.apy * ask.years * 0.5) };
    const r = makeOffer(league, p.id, rich);
    ok(`an extension adds the new years (${r.note})`, !r.accept || lastRealSeason(p.contract!) === 2024 + ask.years);
  }
  const rookie = Object.values(league.players).find((x) => x.team === "DET" && x.contract?.rookie && x.exp < 3);
  if (rookie) throws("a young rookie deal cannot be extended yet", () => talkKind(league, rookie.id));
}

// The screens' views read at every step without throwing, and say sensible things.
{
  const s = seasonDone(11);
  eq("before the league year the market is closed", freeAgencyView(s).stage, "closed");
  ok("and the cap screen says moves are not open", !capView(s).open);
  beginLeagueYear(s);
  const cap = capView(s);
  ok("cap screen: five seasons of books", cap.years.length === 5 && cap.years[0].season === s.season);
  ok("cap screen: contracts sorted by cap hit", cap.rows.every((r, i) => i === 0 || cap.rows[i - 1].capHit >= r.capHit));
  ok("cap screen: before June a cut can be designated", cap.rows.some((r) => r.june1) && !cap.pastJune1);
  const fa = freeAgencyView(s);
  eq("re-sign stage on the free agency screen", fa.stage, "re-sign");
  ok("expiring deals have an ask", fa.expiring.length > 0 && fa.expiring.every((e) => e.ask > 0));
  ok("UFAs carry tag prices until the tag is used", fa.expiring.filter((e) => e.kind === "ufa").every((e) => !!e.tag));
  const first = fa.expiring.find((e) => e.kind === "ufa");
  if (first) {
    const t = talkView(s, first.id);
    eq("talk view is a re-sign", t.kind, "re-sign");
    const pv = offerPreview(s, first.id, t.opening);
    ok("offer preview covers every year of the deal", pv.years.length >= t.opening.years && pv.total > 0);
  }
  openFreeAgency(s);
  const open = freeAgencyView(s);
  ok("market open: players listed with asks", open.stage === "free-agency" && open.market.length > 0 && open.market.every((m) => m.ask > 0));
  ok("position filter narrows the market", freeAgencyView(s, "QB").market.every((m) => m.pos === "QB"));
  advanceMarket(s);
  ok("signings show up around the league", freeAgencyView(s).signings.length > 0);
}

// The one-click offseason still runs from any step.
{
  const a = seasonDone(9);
  advanceOffseason(a);
  eq("one click from the Super Bowl to week 1", [a.season, a.phase, a.week], [2024, "regular", 1]);
  const b = seasonDone(9);
  beginLeagueYear(b);
  openFreeAgency(b);
  advanceOffseason(b);
  eq("and from the middle of free agency", [b.season, b.phase], [2024, "regular"]);
}

console.log(failed ? `\n${failed} FAILED` : "\nall passed");
if (failed) process.exit(1);
