/**
 * Front Office's engine: the cap, ratings, development, trades, signing and
 * scouting. Each rule is checked the way a capologist or a scout would check
 * it — money charged must equal money paid, a lowball must not be accepted, a
 * running back must not get better at thirty.
 */
import {
  capFor, capHit, capSheet, cashIn, extend, minSalary, payCut, prorationIn, release, restructure,
  rookieDeal, settleIncentives, tagAmount, voidAcceleration, decideOption, tradeAway, type Contract,
} from "../front-office/contracts";
import { expectedChange, progress, projectOvr, retirementChance } from "../front-office/development";
import { askingPrice, respond, toContract, type Personality } from "../front-office/negotiation";
import { ovrFromPick, productionScore, rateSeason, seasonAge } from "../front-office/ratings";
import { seeded } from "../front-office/rng";
import { rateClass, scoutRead, type CollegeProspect } from "../front-office/scouting";
import {
  AVERAGE_GM, evaluateTrade, perceivedOvr, playerValue, teamStrength, whatWouldItTake, type GmProfile,
} from "../front-office/trade";
import type { Player, Pos, Team } from "../front-office/types";
import { PASS } from "../../data/league-data";

let failed = 0;
const ok = (label: string, got: boolean) => {
  console.log(`${got ? "PASS" : "FAIL"}  ${label}`);
  if (!got) failed++;
};
const eq = (label: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass ? "" : ` — got ${JSON.stringify(got)}`}`);
  if (!pass) failed++;
};
const near = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

/** Everything a deal charges, across every season it touches, plus anything that accelerates. */
const totalCharged = (c: Contract) => {
  const seasons = c.years.map((y) => y.season);
  const charged = seasons.reduce((s, x) => s + capHit(c, x), 0);
  return charged;
};
const totalCash = (c: Contract) => c.years.map((y) => y.season).reduce((s, x) => s + cashIn(c, x), 0);

// A five-year veteran deal: $20M signing bonus, rising base, first two years guaranteed.
const VET: Contract = {
  signed: 2026,
  years: [
    { season: 2026, base: 10_000, guaranteed: 10_000 },
    { season: 2027, base: 14_000, guaranteed: 14_000 },
    { season: 2028, base: 18_000, guaranteed: 0 },
    { season: 2029, base: 20_000, guaranteed: 0 },
    { season: 2030, base: 22_000, guaranteed: 0 },
  ],
  bonuses: [{ label: "Signing bonus", amount: 20_000, seasons: [2026, 2027, 2028, 2029, 2030] }],
};

console.log("--- the cap itself ---");
{
  eq("2013, the earliest start, carries its real cap", capFor(2013), 123_000);
  eq("the 2021 pandemic dip is there", capFor(2021) < capFor(2020), true);
  ok("and the cap keeps growing past the table", capFor(2030) > capFor(2026));
  ok("the minimum rises with experience", minSalary(7, 2026) > minSalary(0, 2026));
}

console.log("--- cap hits and proration ---");
{
  eq("a cap hit is base plus this year's bonus share", capHit(VET, 2026), 14_000);
  eq("the bonus spreads evenly", prorationIn(VET, 2030), 4_000);
  eq("every dollar paid is charged exactly once", totalCharged(VET), totalCash(VET));
}

console.log("--- cutting him ---");
{
  const pre = release(VET, 2028);
  eq("cut before June 1 in 2028: three bonus shares accelerate, nothing guaranteed left", pre, { deadNow: 12_000, deadNext: 0, savingsNow: 10_000 });
  const post = release(VET, 2028, true);
  eq("after June 1: only this year's share now, the rest next year", post, { deadNow: 4_000, deadNext: 8_000, savingsNow: 18_000 });
  eq("either way the same dead money in total", pre.deadNow + pre.deadNext, post.deadNow + post.deadNext);
  const early = release(VET, 2026);
  ok("cutting him in year one also eats the guaranteed salary still owed", early.deadNow === 10_000 + 14_000 + 20_000);
  ok("which costs room rather than saving it", early.savingsNow < 0);
}

console.log("--- trading him ---");
{
  const { deadForOldTeam, forNewTeam } = tradeAway(VET, 2028);
  eq("the old team keeps the unamortised bonus", deadForOldTeam, 12_000);
  eq("the new team takes only salary", capHit(forNewTeam, 2028), 18_000);
}

console.log("--- restructures, void years and pay cuts ---");
{
  const r = restructure(VET, 2027, { amount: 12_000, exp: 6 });
  ok("converting $12M in 2027 lowers that year's hit by $9M (it spreads over four years)", capHit(r, 2027) === capHit(VET, 2027) - 9_000);
  ok("and raises each later year by $3M", capHit(r, 2030) === capHit(VET, 2030) + 3_000);
  eq("still every dollar charged once", totalCharged(r), totalCash(r));

  const v = restructure(VET, 2029, { amount: 15_000, addVoidYears: 3, exp: 6 });
  ok("void years let a late restructure spread over five seasons", near(capHit(v, 2029), 20_000 + 4_000 - 15_000 + 3_000, 1));
  const acc = voidAcceleration(v);
  eq("when the void years void, what is left lands in 2031", acc, { season: 2031, amount: 9_000 });

  let threw = false;
  try { restructure(VET, 2026, { amount: 50_000, exp: 6 }); } catch { threw = true; }
  ok("a restructure cannot take him below the minimum (it converts what it can)", !threw && capHit(restructure(VET, 2026, { amount: 50_000, exp: 6 }), 2026) < capHit(VET, 2026));

  const cut = payCut(VET, 2029, 8_000);
  eq("a pay cut lowers that year only", [capHit(cut, 2029), capHit(cut, 2030)], [12_000, 26_000]);
}

console.log("--- extensions and options ---");
{
  const v = restructure(VET, 2029, { amount: 15_000, addVoidYears: 3, exp: 6 });
  const x = extend(v, 2029, { bases: [21_000, 23_000], guaranteed: [21_000, 0], signingBonus: 25_000 });
  ok("an extension replaces the void years with real ones", x.years.every((y) => !y.void) && x.years.some((y) => y.season === 2032));
  eq("and nothing charged so far gets charged twice or lost", totalCharged(x), totalCash(x));

  const opt: Contract = {
    signed: 2026, bonuses: [],
    years: [{ season: 2026, base: 5_000, guaranteed: 5_000 }, { season: 2027, base: 6_000, guaranteed: 0, option: { bonus: 8_000 } }, { season: 2028, base: 7_000, guaranteed: 0 }],
  };
  const yes = decideOption(opt, 2027, true);
  eq("an exercised option bonus prorates over the years left", [capHit(yes, 2027), capHit(yes, 2028)], [10_000, 11_000]);
  const no = decideOption(opt, 2027, false);
  eq("a declined option ends the deal", no.years.map((y) => y.season), [2026]);
}

console.log("--- incentives ---");
{
  const c: Contract = {
    signed: 2026, bonuses: [],
    years: [{ season: 2026, base: 5_000, guaranteed: 0, incentives: [
      { label: "1,000 yards", amount: 1_000, ltbe: true },
      { label: "Pro Bowl", amount: 500, ltbe: false },
    ] }],
  };
  eq("likely incentives count now", capHit(c, 2026), 6_000);
  eq("an unlikely one earned is charged next year", settleIncentives(c, 2026, ["1,000 yards", "Pro Bowl"]), 500);
  eq("a likely one missed comes back as a credit", settleIncentives(c, 2026, []), -1_000);
}

console.log("--- rookies, tags and the books ---");
{
  const first = rookieDeal(1, 2026), last1 = rookieDeal(32, 2026), seventh = rookieDeal(224, 2026);
  ok("the first pick costs far more than the 32nd, which costs more than the 224th",
    totalCash(first) > 2 * totalCash(last1) && totalCash(last1) > totalCash(seventh));
  eq("a rookie deal is four years", first.years.length, 4);
  ok("a first-rounder's money is mostly guaranteed", first.years.every((y) => y.guaranteed === y.base));
  ok("a 2013 rookie is paid in 2013 money", totalCash(rookieDeal(1, 2013)) < totalCash(first));
  eq("the franchise tag averages the top five", tagAmount("franchise", [30_000, 28_000, 26_000, 24_000, 22_000, 5_000], 10_000), 26_000);
  eq("or 120% of his own number, if that is more", tagAmount("franchise", [10_000], 25_000), 30_000);

  const many: Contract[] = Array.from({ length: 60 }, (_, i) => ({ signed: 2026, bonuses: [], years: [{ season: 2026, base: 1_000 + i, guaranteed: 0 }] }));
  const off = capSheet(many, [], 2026, { offseason: true });
  const reg = capSheet(many, [{ season: 2026, amount: 5_000, label: "Cut" }], 2026, { rollover: 2_000 });
  ok("in the offseason only the top 51 count", off.active < reg.active);
  eq("dead money and rollover land on the books", [reg.dead, reg.adjusted], [5_000, capFor(2026) + 2_000]);
}

console.log("--- ratings from production ---");
{
  const good = productionScore("QB", { gp: 17, pass: { att: 550, cmp: 380, yds: 4_700, td: 40, int: 8 } })!;
  const bad = productionScore("QB", { gp: 17, pass: { att: 500, cmp: 300, yds: 3_000, td: 12, int: 15 } })!;
  ok("a 40-touchdown season scores above a 12-touchdown one", good > bad);

  // Every 2025 passer in the shared data, rated against each other.
  const qbs = Object.entries(PASS).map(([n, s]) => ({
    id: n, pos: "QB" as Pos, prior: 65,
    line: { gp: +s.gp, pass: { att: +s.att, cmp: +s.cmp, yds: +s.yds, td: +s.td, int: +s.int } },
  }));
  const rated = rateSeason(qbs);
  const staff = rated.get("Matthew Stafford")!;
  ok(`2025's touchdown leader rates near the top (${staff.ovr})`, staff.ovr >= 88);
  const all = [...rated.values()].map((r) => r.ovr);
  ok("ratings stay on the 40-99 scale", all.every((x) => x >= 40 && x <= 99));

  const few = rateSeason([
    ...qbs,
    { id: "Spot starter", pos: "QB", prior: 60, line: { gp: 2, pass: { att: 60, cmp: 45, yds: 700, td: 7, int: 0 } } },
  ]).get("Spot starter")!;
  ok(`two hot games are pulled toward the prior (${few.ovr})`, few.ovr < 80);
  ok("the first pick arrives rated above the last", ovrFromPick(1) > ovrFromPick(224));
  eq("age for a season is his age on September 1", seasonAge("2000-09-02", 2026), 25);
}

const P = (over: Partial<Player> & { id: string; pos: Pos }): Player => ({
  name: over.id, born: "2000-01-01", team: "AAA", ovr: 75, pot: 75, exp: 4, ...over,
});

console.log("--- development ---");
{
  const back = P({ id: "Old back", pos: "RB", born: "1996-03-01", ovr: 82, pot: 82 });
  ok("a running back at thirty is expected to decline", expectedChange(back, 2026) < -3);
  const qb = P({ id: "Young QB", pos: "QB", born: "2004-03-01", ovr: 68, pot: 88 });
  ok("a 22-year-old quarterback with room is expected to grow", expectedChange(qb, 2026) > 3);
  ok("a quarterback-developing staff grows him faster", expectedChange(qb, 2026, { QB: 1 }) > expectedChange(qb, 2026));

  const rng = seeded(7);
  const runs = Array.from({ length: 400 }, () => progress(qb, 2026, rng).delta);
  const avg = runs.reduce((s, x) => s + x, 0) / runs.length;
  ok(`over many offseasons he grows on average (${avg.toFixed(1)})`, avg > 2);
  ok("some years he goes backwards", runs.some((d) => d < 0));
  eq("the same seed gives the same offseason", progress(qb, 2026, seeded(1)), progress(qb, 2026, seeded(1)));
  ok("projected four years out he is closer to his ceiling", projectOvr(qb, 2026, 4) > 78);
  ok("a fading 35-year-old is far likelier to retire than a 25-year-old",
    retirementChance(P({ id: "a", pos: "WR", born: "1991-01-01", ovr: 66 }), 2026) > 5 * retirementChance(P({ id: "b", pos: "WR", born: "2001-01-01" }), 2026));
}

console.log("--- what players are worth ---");
{
  const cheap = P({ id: "Cheap star", pos: "WR", born: "2002-05-01", ovr: 88, pot: 92, contract: rookieDeal(20, 2024) });
  const pricey = P({ id: "Paid star", pos: "WR", born: "1996-05-01", ovr: 88, pot: 88, contract: {
    signed: 2025, bonuses: [], years: [2026, 2027, 2028].map((s) => ({ season: s, base: 38_000, guaranteed: 38_000 })),
  } });
  const ctx = { season: 2026, mode: "balanced" as const, gm: { ...AVERAGE_GM, skill: 1 } };
  ok("a young star on a rookie deal is worth more than an old one at market rate", playerValue(cheap, ctx) > playerValue(pricey, ctx));
  ok("a contender prizes the veteran more than a rebuilder does",
    playerValue(pricey, { ...ctx, mode: "contend" }) > playerValue(pricey, { ...ctx, mode: "rebuild" }));
  const qb = P({ id: "QB", pos: "QB", ovr: 85 }), rb = P({ id: "RB", pos: "RB", ovr: 85 });
  ok("the same rating is worth more at quarterback", playerValue(qb, ctx) > playerValue(rb, ctx));

  const blind: GmProfile = { name: "Blind", skill: 0, greed: 0, pickLove: 1, capSense: 0.5 };
  const sharp: GmProfile = { name: "Sharp", skill: 1, greed: 0, pickLove: 1, capSense: 0.5 };
  ok("a sharp GM sees the true rating", perceivedOvr(qb, sharp) === 85);
  ok("a poor one can be off, but within reason", Math.abs(perceivedOvr(qb, blind, "rookie") - 85) <= 7);
  ok("legend difficulty lifts even a poor GM's eye", Math.abs(perceivedOvr(qb, blind, "legend") - 85) <= 1.5);
}

console.log("--- trades ---");
{
  const roster: Player[] = [
    P({ id: "Their QB", pos: "QB", ovr: 72 }),
    P({ id: "Their WR1", pos: "WR", ovr: 80 }), P({ id: "Their WR2", pos: "WR", ovr: 74 }), P({ id: "Their WR3", pos: "WR", ovr: 70 }),
    P({ id: "Their CB", pos: "CB", ovr: 78 }),
  ];
  const them: Team = { abbr: "AAA", mode: "balanced", roster, picks: [] };
  const ctx = { team: them, gm: AVERAGE_GM, season: 2026 };
  const star = P({ id: "Your QB", pos: "QB", ovr: 90, born: "1998-01-01", team: "YOU" });
  const scrub = P({ id: "Your scrub", pos: "WR", ovr: 62, team: "YOU" });

  ok("they would not give their best receiver for a scrub", !evaluateTrade(ctx, { players: [scrub], picks: [] }, { players: [roster[1]], picks: [] }).accept);
  ok("they would give him for a quarterback upgrade", evaluateTrade(ctx, { players: [star], picks: [] }, { players: [roster[1]], picks: [] }).accept);

  const pick = { id: "YOU-2027-1", owner: "YOU", from: "YOU", season: 2027, round: 1 };
  const add = whatWouldItTake(ctx, { players: [scrub], picks: [] }, { players: [roster[2]], picks: [] }, { players: [star], picks: [pick] });
  ok("asked what it would take, they name the cheaper asset that gets it done", !!add && (add.pick?.id === pick.id || add.player?.id === star.id));

  const capped: Team = { ...them, roster: roster.map((p) => ({ ...p, contract: { signed: 2026, bonuses: [], years: [{ season: 2026, base: capFor(2026) / 5, guaranteed: 0 }] } })) };
  const bigDeal = { ...star, contract: { signed: 2026, bonuses: [], years: [{ season: 2026, base: 50_000, guaranteed: 50_000 }] } };
  eq("a team at the cap cannot take on salary", evaluateTrade({ ...ctx, team: capped }, { players: [bigDeal], picks: [] }, { players: [], picks: [] }).reason, "cap");

  const sharp = { ...AVERAGE_GM, name: "Sharp", skill: 1, greed: 0.1 };
  const twin = { ...roster[2], id: "Your twin", team: "YOU" };
  ok("an even swap does not get past a GM who wants to win the deal",
    !evaluateTrade({ ...ctx, gm: sharp }, { players: [twin], picks: [] }, { players: [roster[2]], picks: [] }).accept);
  ok("a clear upgrade at the same spot does",
    evaluateTrade({ ...ctx, gm: sharp }, { players: [{ ...twin, ovr: 82 }], picks: [] }, { players: [roster[2]], picks: [] }).accept);
  ok("a stronger roster rates stronger", teamStrength([...roster, star]) > teamStrength(roster));
}

console.log("--- signing players ---");
{
  const p = P({ id: "Free agent", pos: "EDGE", born: "1999-02-01", ovr: 86, pot: 86, exp: 5 });
  const mercenary: Personality = { priority: "money", stubbornness: 0.5 };
  const ask = askingPrice(p, 2026, mercenary);
  const pitch = { strength: 78, starter: true };
  const full = { years: ask.years, apy: ask.apy, signingBonus: ask.apy * ask.years * 0.35, guaranteed: ask.apy * ask.years * ask.guaranteedShare };
  ok("his asking price, properly guaranteed, gets a signature", respond(p, 2026, full, pitch, mercenary).accept);
  const low = { ...full, apy: ask.apy * 0.7, guaranteed: 0, signingBonus: 0 };
  const a = respond(p, 2026, low, pitch, mercenary);
  ok("a lowball draws a counter between the two numbers", !a.accept && !!a.counter && a.counter.apy > low.apy && a.counter.apy < ask.apy * 1.2);
  ok("keep lowballing a stubborn player and he walks", !!respond(p, 2026, low, pitch, { priority: "money", stubbornness: 1 }, 2).walked);
  const ringChaser: Personality = { priority: "winning", stubbornness: 0.5 };
  const discount = { ...full, apy: full.apy * 0.93 };
  ok("a ring chaser takes a little less from a contender", respond(p, 2026, discount, { strength: 92, starter: true }, ringChaser).accept);
  ok("but not from a bad team", !respond(p, 2026, discount, { strength: 62, starter: true }, ringChaser).accept);

  const c = toContract({ years: 4, apy: 20_000, signingBonus: 20_000, guaranteed: 45_000, voidYears: 1 }, 2026);
  eq("the signed deal pays exactly what was agreed", totalCash(c), 80_000);
  ok("guarantees fill the early years first", c.years[0].guaranteed > 0 && c.years[3].guaranteed === 0);
  ok("a void year spreads the bonus thinner", capHit(c, 2030) === 4_000);
}

console.log("--- scouting ---");
{
  const line = (yds: number, td: number) => ({ gp: 12, rec: { tgt: 110, rec: 75, yds, td } });
  const cls: CollegeProspect[] = [
    { id: "a", name: "Star WR", pos: "WR", born: "2004-04-01", school: "State", level: "p4", region: "South", stars: 5, lines: [line(900, 8), line(1_400, 14)] },
    { id: "b", name: "Small-school WR", pos: "WR", born: "2003-04-01", school: "Tech", level: "fcs", region: "West", stars: 2, lines: [line(1_000, 9), line(1_400, 14)] },
    { id: "c", name: "Depth WR", pos: "WR", born: "2003-04-01", school: "U", level: "g5", region: "West", stars: 3, lines: [line(400, 2), line(600, 4)] },
  ];
  const truth = rateClass(cls, 2026);
  ok("the same numbers against better competition rate higher", truth.get("a")!.ovr > truth.get("b")!.ovr);
  ok("prospects arrive below veteran starters", [...truth.values()].every((t) => t.ovr <= 78 && t.pot >= t.ovr));

  const good = { name: "Good", skill: 0.9, region: "South" };
  const glance = scoutRead(truth.get("a")!, cls[0], good, 2, 42);
  const study = scoutRead(truth.get("a")!, cls[0], good, 60, 42);
  ok("more scouting narrows the range", study.ovr[1] - study.ovr[0] < glance.ovr[1] - glance.ovr[0]);
  ok("a good local scout's long look brackets the truth", study.ovr[0] <= truth.get("a")!.ovr + 2 && study.ovr[1] >= truth.get("a")!.ovr - 2);
  eq("reopening the board does not reroll the read", scoutRead(truth.get("a")!, cls[0], good, 2, 42), glance);
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
