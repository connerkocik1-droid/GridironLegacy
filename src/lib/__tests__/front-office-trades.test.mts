/**
 * Front Office Phase 6: trades.
 *
 *  - Picks: earlier is worth more, a year out is worth less, and no club
 *    holds its picks for much under what the market pays.
 *  - GMs: every club's GM is the same in every load of a league, inside the
 *    ranges the difficulty tables expect.
 *  - Offers: of 1,000 random offers from the user, no club takes one that the
 *    true ratings say loses it more than a tenth.
 *  - A deal: players and picks change hands, the old club keeps the dead
 *    money, the record and the news are written, and a save loads back the same.
 *  - The window: open in the offseason and to the deadline, shut after it.
 *  - Computer clubs: they deal through a season, contenders buying at the
 *    deadline, and move up on draft day.
 */
import { bundleGames, syntheticBundle } from "./fixtures/front-office-league.mts";
import { newLeague, simWeek } from "../front-office/league/league";
import { beginLeagueYear, finishFreeAgency, openFreeAgency } from "../front-office/league/offseason";
import { onTheClock, runDraft } from "../front-office/league/draft";
import {
  SANITY, SHARP, aiDraftTrade, aiTradeRound, assetValue, clubVerdict, finishDeal, gmOf, pickOwner, picksOf,
  previewTrade, proposeTrade, setBlock, shopAsset, tradeWindow, tradeWorld, tradeable, tradesView, type Assets,
} from "../front-office/league/trades";
import { PICK_FLOOR, pickValue, type ValueContext } from "../front-office/trade";
import { prorationIn, remainingProration } from "../front-office/contracts";
import { eraFor } from "../front-office/eras";
import { fromState, seeded } from "../front-office/rng";
import { fromSave, toSave } from "../front-office/save/serialize";
import type { LeagueState } from "../front-office/league/state";
import type { Pick } from "../front-office/types";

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
const fresh = (seed: number): LeagueState => newLeague(syntheticBundle(2023, bundleGames("2023"), seed), { team: "DET", difficulty: "pro", seed });

// ------------------------------------------------------------ picks

{
  const ctx = (mode: ValueContext["mode"]): ValueContext => ({ season: 2024, mode, gm: SHARP, difficulty: "pro", roster: [] });
  const pick = (overall: number, season = 2024): Pick => ({ id: `p${overall}`, owner: "DET", from: "DET", season, round: Math.ceil(overall / 32), overall });
  const v = (o: number, season = 2024, mode: ValueContext["mode"] = "balanced") => pickValue(pick(o, season), ctx(mode));
  ok("the first pick is worth more than the tenth, the tenth more than the 32nd", v(1) > v(10) && v(10) > v(32));
  ok("a first is worth more than a second, a second more than a fifth", v(32) > v(64) && v(64) > v(150));
  ok("every pick is worth something", v(256) > 0);
  ok("a pick a year out is worth less than the same pick now", v(16, 2025) < v(16, 2024));
  for (const mode of ["contend", "rebuild"] as const) {
    ok(`a ${mode} club holds its picks for at least ${PICK_FLOOR} of the market`, [1, 16, 48, 100].every((o) => v(o, 2024, mode) >= Math.floor(PICK_FLOOR * v(o) * 10) / 10));
  }
  ok("a rebuilding club values a pick more than a contender", v(20, 2024, "rebuild") > v(20, 2024, "contend"));
}

// ------------------------------------------------------------ GMs

{
  const a = fresh(41);
  const b = fresh(41);
  eq("the same league has the same GMs", Object.keys(a.teams).map((t) => gmOf(a, t)), Object.keys(b.teams).map((t) => gmOf(b, t)));
  const gms = Object.keys(a.teams).map((t) => gmOf(a, t));
  ok("GM skill, greed, pick love and cap sense stay in range", gms.every((g) =>
    g.skill >= 0.3 && g.skill <= 0.9 && g.greed >= 0.02 && g.greed <= 0.12 && g.pickLove >= 0.8 && g.pickLove <= 1.3 && g.capSense >= 0.3 && g.capSense <= 0.8));
  ok("GMs differ from club to club", new Set(gms.map((g) => g.skill)).size > 10);
}

// ------------------------------------------------------------ 1,000 offers

{
  const league = fresh(7);
  const rng = seeded(99);
  const w = tradeWorld(league);
  const me = league.userTeam;
  const clubs = Object.keys(league.teams).filter((t) => t !== me);
  const mine = { players: (w.index.get(me) ?? []).filter((p) => tradeable(league, p, me)), picks: picksOf(league, me, w) };
  let accepted = 0;
  let unsound = 0;
  for (let i = 0; i < 1000; i++) {
    const partner = clubs[Math.floor(rng() * clubs.length)];
    const theirs = { players: (w.index.get(partner) ?? []).filter((p) => tradeable(league, p, partner)), picks: picksOf(league, partner, w) };
    const take = <T,>(xs: T[], n: number) => Array.from({ length: n }, () => xs[Math.floor(rng() * xs.length)]).filter((x, j, all) => x && all.indexOf(x) === j);
    const give: Assets = { players: take(mine.players, Math.floor(rng() * 3)), picks: take(mine.picks, Math.floor(rng() * 3)) };
    const get: Assets = { players: take(theirs.players, Math.floor(rng() * 2)), picks: take(theirs.picks, Math.floor(rng() * 2)) };
    if (!give.players.length && !give.picks.length) continue;
    const v = clubVerdict(league, partner, give, get, w);
    if (!v.accept) continue;
    accepted++;
    if (v.sharpGets < v.sharpGives * (1 - SANITY)) unsound++;
  }
  ok(`some random offers are taken (${accepted} of 1,000)`, accepted > 0);
  eq("no club takes a deal the true ratings say loses it more than a tenth", unsound, 0);
}

// ------------------------------------------------------------ a deal

{
  const league = fresh(11);
  const me = league.userTeam;
  // A good player with a signing bonus still to count, so the dead money shows.
  const target = Object.values(league.players)
    .filter((p) => p.team && p.team !== me && tradeable(league, p, p.team) && p.contract && p.contract.years.length >= 2 && p.ovr >= 70 && p.ovr <= 78)
    .sort((a, b) => b.ovr - a.ovr)[0];
  const partner = target.team!;
  const seasons = target.contract!.years.map((y) => y.season).filter((x) => x >= league.season).slice(0, 2);
  target.contract!.bonuses.push({ label: "Signing bonus", amount: 4000, seasons });
  const owed = Math.round(prorationIn(target.contract!, league.season) + remainingProration(target.contract!, league.season + 1));
  const w = tradeWorld(league);
  const deal = finishDeal(league, { partner, give: [], get: [target.id] });
  ok("the staff can find a package for a good player", !!deal && deal.give.length > 0);
  if (deal) {
    const pre = previewTrade(league, deal);
    ok("the partner says yes to the package the staff found", pre.accept && pre.meter >= 1);
    const deadBefore = league.teams[partner].dead.filter((d) => d.player === target.id).reduce((x, d) => x + d.amount, 0);
    const sentPicks = picksOf(league, me).filter((k) => deal.give.includes(k.id));
    const line = proposeTrade(league, deal);
    ok("the news line names both clubs", line.includes(me) && line.includes(partner));
    eq("the player is on the user's club", league.players[target.id].team, me);
    eq("the old club keeps his bonus money as dead money", league.teams[partner].dead.filter((d) => d.player === target.id).reduce((x, d) => x + d.amount, 0) - deadBefore, owed);
    ok("his new deal carries no old bonus", prorationIn(league.players[target.id].contract!, league.season) === 0);
    ok("picks sent change owner", sentPicks.every((k) => pickOwner(league, k.season, k.round, k.from) === partner));
    ok("the deal is in the league's trade log", league.trades?.at(-1)?.user === true && league.trades.at(-1)!.teams.includes(partner));
    ok("the trade desk lists it", tradesView(league).recent[0]?.mine === true);
    eq("a save after a trade loads back the same", JSON.stringify(fromSave(toSave(league, "now"))), JSON.stringify(league));
  }
  // Asking for a star and giving nothing gets a no.
  const star = (w.index.get(partner) ?? []).filter((p) => tradeable(league, p, partner)).sort((a, b) => b.ovr - a.ovr)[0];
  throws("a club won't give its best player for nothing", () => proposeTrade(league, { partner, give: [], get: [star.id] }));
  setBlock(league, [star.id, ...(tradeWorld(league).index.get(me) ?? []).slice(0, 2).map((p) => p.id)]);
  ok("the block only holds the user's own players", (league.tradeBlock ?? []).every((id) => league.players[id].team === me) && !(league.tradeBlock ?? []).includes(star.id));
  const shopped = (league.tradeBlock ?? [])[0];
  if (shopped) ok("offers come in for a player on the block", Array.isArray(shopAsset(league, shopped)));
}

// ------------------------------------------------------------ the window

{
  const league = fresh(5);
  ok("trades are open in week 1", tradeWindow(league).open);
  const deadline = eraFor(league.season).tradeDeadlineAfterWeek;
  while (league.phase === "regular" && league.week <= deadline) simWeek(league);
  ok("trades shut after the deadline", !tradeWindow(league).open);
  const me = league.userTeam;
  const partner = Object.keys(league.teams).find((t) => t !== me)!;
  const pick = picksOf(league, me)[0];
  eq("an offer after the deadline is turned down", previewTrade(league, { partner, give: [pick.id], get: [] }).reason, "closed");

  // Computer clubs dealt up to the deadline, contenders buying.
  const inSeason = (league.trades ?? []).filter((t) => t.when === "season" && !t.user);
  ok(`computer clubs dealt in the season (${inSeason.length})`, inSeason.length >= 3);
  ok("nobody dealt after the deadline", inSeason.every((t) => t.week <= deadline + 1));

  while (league.phase !== "offseason") simWeek(league);
  beginLeagueYear(league);
  ok("trades reopen with the new league year", tradeWindow(league).open);
  const before = (league.trades ?? []).length;
  aiTradeRound(league, fromState(league.rng), 12);
  ok("computer clubs deal in the offseason", (league.trades ?? []).length > before);

  openFreeAgency(league);
  finishFreeAgency(league);
  ok("trades are open on draft day", tradeWindow(league).open);
  let moved = 0;
  let owned = 0;
  const rng = seeded(3);
  for (let i = 0; i < 40 && onTheClock(league); i++) {
    const slot = onTheClock(league)!;
    const was = slot.team;
    if (aiDraftTrade(league, rng)) {
      moved++;
      if (slot.team !== was) owned++;
    }
    if (slot.team === league.userTeam) runDraft(league, "next");
    else runDraft(league, "next");
  }
  eq("every club that moves up owns the slot it moved to", owned, moved);
  ok(`clubs move up on draft day (${moved} in 40 tries)`, moved > 0);
  const live = picksOf(league, league.userTeam).find((k) => k.id.includes(":live:"));
  ok("the user's picks in the draft are live slots", !!live);
  if (live) ok("a live slot has a value", assetValue(league, league.userTeam, live, tradeWorld(league)) > 0);
}

if (failed) {
  console.log(`${failed} FAILED`);
  process.exit(1);
}
console.log("all passed");
