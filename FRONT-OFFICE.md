# Front Office: NFL general manager game for pylonn.app

Build plan for Claude Code. Version 1, December 3, 2026.

Front Office is a single-player NFL general manager game inside the Pylon Fantasy app (this repo, GridironLegacy, served at pylonn.app). You run a real NFL team from any week between the 2013 season and this week: real rosters, real contracts and cap, real college prospects feeding the draft, with trades, free agency, scouting, coaching staffs and a play-by-play game sim calibrated against real NFL numbers.

This document is the spec. Build in the phase order in section 14, keep every rule in section 15, and treat each phase's acceptance criteria as the definition of done.

---

## 1. Decisions at a glance

| Question | Decision |
| --- | --- |
| Name | **Front Office**. The app already has a "General Manager" tab for fantasy moves, so "GM Mode" would collide. |
| URL | `/front-office` and everything under it. |
| Where it lives in the menu | Phase 3: a tile on the Minigames page (General Manager → Minigames). Phase 9: promoted to a fourth door in `APP_TABS` once it is fully playable. |
| Separation from the league | Its own route tree, its own engine folder, its own Supabase schema (`front_office`) and storage buckets. It never reads or writes a Pylon Fantasy table, cron job or setting. |
| Where the sim runs | In the browser, in a Web Worker. Fast, works offline on a phone, costs nothing per sim, and cannot load the league's database. |
| Saves | IndexedDB on the device first; optional cloud copy in a private Supabase storage bucket. Several saves per person. |
| Start points | Any week from 2013 week 1 to the current NFL week. Historical starts come from prebuilt season bundles; "this week" comes from a nightly snapshot. |
| Ratings | Derived from real production with stat proxies per position, ranked within position, shrunk toward a draft-capital prior. Our own model, never copied from any game. |
| Historical prospects | Hindsight-free by default: rated from college production, level of competition and combine, not from how their NFL careers turned out. A "history mode" toggle lets real careers shape potential. |
| Difficulty | Rookie, Pro, All-Pro, Legend. Difficulty makes rival GMs smarter and players harder to sign. It never tilts the game sim. |
| Career | You can be fired, and you can take another team's job offer. |
| Names | Real player names, team names and logos. The game stays personal, so there is no fictional-names layer (section 4.3). |

---

## 2. What exists today, and what this builds on

GridironLegacy is the Pylon Fantasy league app, not a football simulator. What matters for Front Office:

- **Stack:** Next.js 16 App Router (read `node_modules/next/dist/docs/` before writing Next code, per `AGENTS.md`), React 19, TypeScript strict, Supabase (Postgres, auth, storage), Vercel with crons in `vercel.json`.
- **Navigation:** `src/lib/app-tabs.ts` defines three doors (The League, General Manager, Rankings). Minigames lives under General Manager at `/minigames` and mounts games by `?game=` in `src/components/MiniGames.tsx` (Pick-'Em, 20-0 Mode, Mock Draft).
- **Design system:** Nocturne (`src/app/nocturne.css`, `readme.md`): dark ground, one blurple accent, outlined primary buttons, Phosphor icons, compact spacing. Front Office uses it unchanged.
- **NFL data plumbing:** `scripts/roster-sync.mjs` already reads nflverse rosters; `src/data/nfl-rosters-2026.json` comes from nflverse; `src/lib/espn.ts` and the cron routes pull live scores and injuries for Pylon Fantasy. Front Office has its own readers for the same public sources (`scripts/front-office/`, `src/lib/front-office/college-espn.ts`) and shares no code, tables or cron jobs with Pylon Fantasy, so nothing in Front Office can change fantasy data.
- **Tests:** plain `tsx` scripts in `src/lib/__tests__/`, chained in `npm test`, each printing PASS/FAIL and exiting non-zero on failure. Front Office follows the same style.
- **CI:** `.github/workflows` "Checks" runs lint, typecheck, `npm test` and `next build` (job `app`), plus migration tests (job `database`). The `app` job has failed on `main` since PR #70 at `npm run build`, because `next/font/google` cannot fetch Inter in CI. Fix that first in its own PR (self-host Inter with `next/font/local`) so Front Office PRs get a clean signal.

### 2.1 Already built: the engine core (Phase 0)

Branch `claude/front-office-engine` (draft PR) adds `src/lib/front-office/` and `src/lib/__tests__/front-office.test.mts` (76 checks, all passing, wired into `npm test`). Pure TypeScript, no React, no database.

| File | What it does |
| --- | --- |
| `types.ts` | Player, Pick, Team, Mode, the 13 positions (QB RB WR TE OT IOL EDGE DT LB CB S K P). |
| `rng.ts` | Seeded RNG (mulberry32), normal draws, clamp. |
| `ratings.ts` | Production score per position, percentile-to-overall curve (median starter mid-70s, best high-90s), shrinkage toward a draft-pick prior, ages by September 1. |
| `development.ts` | Position age curves, growth toward potential, decline past the prime, staff influence by position, breakouts and busts, projections, retirement chance. |
| `contracts.ts` | Real cap mechanics: cap history 2013 to 2026, minimums, proration (max five years, void years count), cap hits, cash, releases pre and post June 1, trades, restructures, void-year acceleration, pay cuts, extensions, options, LTBE/NLTBE incentives, rookie scale, fifth-year option, franchise and transition tags, top-51, rollover, cap sheets. |
| `trade.ts` | Player and pick value (four-season projection, contract surplus, fit), GM profiles (skill, greed, pick love, cap sense), difficulty, trade evaluation with cap checks, "what would it take", team strength. |
| `negotiation.ts` | Asking price, how a player feels an offer (guarantees, bonus, years, team, role, fit), counters, walking away, turning an agreed offer into a structured contract. |
| `scouting.ts` | College prospects rated from production and level of competition (a recruiting grade is used when one is supplied); scout reads as ranges that narrow with scouting points, biased by scout skill and region. |

Every later phase extends these modules rather than replacing them. Dollar tables in `contracts.ts` (position markets, minimum table, 2026 cap) are approximations to be replaced by imported figures in Phase 1.

---

## 3. Architecture

```
src/lib/front-office/         engine: pure TS, deterministic, no I/O
  types.ts rng.ts ratings.ts development.ts contracts.ts trade.ts negotiation.ts scouting.ts   (done)
  attributes.ts   archetypes.ts  schemes.ts      ratings detail, archetypes, scheme fit
  sim/            game.ts play.ts playcall.ts clock.ts special.ts injuries.ts weather.ts calibration.ts
  season/         calendar.ts eras.ts schedule.ts standings.ts tiebreakers.ts playoffs.ts
  league/         freeagency.ts draft.ts udfa.ts compensatory.ts tenders.ts cuts.ts depth.ts
  ai/             gm.ts coachai.ts owner.ts difficulty.ts
  staff/          coaches.ts market.ts scouts.ts
  people/         personality.ts morale.ts holdouts.ts mentoring.ts
  world/          finances.ts news.ts awards.ts history.ts hallOfFame.ts evolution.ts
  save/           schema.ts migrate.ts serialize.ts
src/workers/front-office.worker.ts     runs the engine off the main thread
src/app/front-office/                  routes (section 11)
src/components/front-office/           screens and widgets
scripts/front-office/                  data import and bundle builders (section 4)
supabase/migrations/00xx_front_office.sql   schema front_office, never touches public.*
```

**Engine rules:** every function takes state and returns new state or a value; randomness only from a seeded RNG carried in the save; no `Date.now()` inside the engine; no network. That makes every sim reproducible and every rule testable.

**Worker protocol:** the UI posts commands (`loadSave`, `simTo`, `offer`, `trade`, `cut`, `draftPick`, …) and receives state diffs plus events. The worker pauses a sim when an auto-pause event fires (section 11.2). Persist to IndexedDB after each command batch.

**As built in Phase 3:** the worker (`src/workers/front-office.worker.ts`) holds one league and answers small read-only views (`league/views.ts`: home, roster, league) rather than state diffs, a few kilobytes each, so the screens never hold the state. Commands: `status`, `list`, `newGame`, `load`, `delete`, `rename`, `export`, `import`, `sim` (week, to playoffs, to season end), `offseason`, `setDepth`, and the three views. Each command that moves the game on autosaves the gzipped save to IndexedDB (`save/store.ts`: a `meta` store for the saves list and a `data` store for the save itself). Season bundles load from `NEXT_PUBLIC_FRONT_OFFICE_SEASONS_URL`, else the public `front-office-seasons` bucket of `NEXT_PUBLIC_SUPABASE_URL` (`seasons.ts`); when neither answers, the new-game screen opens a bundle file from disk. Saves can be exported to a `.fosave` file and opened again on any device. Phase 3 adds no migration: cloud saves and the `front_office.saves` table move to Phase 9.

**Save format:** one object, versioned (`engineVersion`), gzip-compressed for storage. A league save holds ~2,900 rostered players, ~600 free agents, ~4 college classes (~1,200 prospects tracked), coaches, history. Target under 4 MB compressed after ten seasons; box scores older than two seasons collapse to season totals.

---

## 4. Data

### 4.1 Sources

| Data | Source | Coverage | Notes |
| --- | --- | --- | --- |
| Weekly NFL rosters, birthdays, college, draft slot | nflverse `rosters_weekly`, `players` | 2013 to now | Already used by `roster-sync.mjs`. |
| Box-score stats | nflverse `player_stats` | 1999 to now | Season and weekly. |
| Play-by-play | nflverse / nflfastR `pbp` | 1999 to now | Ratings proxies (EPA, CPOE, air yards, sack and pressure context) and sim calibration. |
| Next Gen Stats | nflverse `nextgen_stats` | 2016 to now | Separation, YAC over expected, rush yards over expected, time to throw. |
| Advanced (pressures, missed tackles, coverage) | nflverse `pfr_advstats` | 2018 to now | Defensive and blocking proxies. |
| Snap counts | nflverse `snap_counts` | 2012 to now | Playing time, linemen. |
| Depth charts | nflverse `depth_charts` | 2001 to now | Starting depth charts at start points. |
| Injuries | nflverse `injuries` | 2009 to now | Injury rates and durations by position. |
| Draft picks, combine | nflverse `draft_picks`, `combine` | 2000 to now | Draft capital prior, measurables. |
| Schedules, results, coaches, weather, roof | nflverse `schedules` | 1999 to now | Real schedules for historical seasons, head coaches per game. |
| Contracts | nflverse `historical_contracts` (OverTheCap) | 2013 to now | Year-by-year base salary, bonuses, guarantees and cap number, so the start season's cap hits are exact. |
| Salary cap by year | Public league figures | 2013 to now | Already in `contracts.ts` as `CAP_HISTORY`. |
| Coordinators | Curated JSON from team staff pages (Wikipedia, CC BY-SA, attributed) | 2013 to now | About 1,400 rows: HC, OC, DC, ST per team per season. Position coaches are generated. |
| College stats and rosters | ESPN's public college JSON: teams and rosters from `site.api.espn.com`, season stats by player from `site.web.api.espn.com` | Stats about 2004+, rosters for recent seasons | No key. Read by `college-espn.ts`, fetched by `college.mts`. |
| Past draft classes | nflverse `draft_picks`, `combine` | 2000 to now | Who went where, school, combine numbers. |
| Awards, Pro Bowls, All-Pro | Curated JSON (public record) | 2013 to now | Seed history and the fifth-year option tiers. |

**ESPN's role:** college data, plus live and current-week NFL data (scores, injuries, depth charts, transactions, news) and a fallback when an nflverse release is late. Front Office reads ESPN's JSON with its own code, separate from Pylon Fantasy's `src/lib/espn.ts` and `src/lib/news.ts`, and writes only to its own storage.

**Why not ESPN for everything:** ESPN has no salary or cap data, no play-by-play history with EPA or air yards, thin advanced stats, and no clean bulk history back to 2013, so building 13 seasons from it would mean thousands of calls. **Fragility:** ESPN's endpoints are undocumented and change without notice. Every ESPN reader is a small parser with a fixture test, returns what it can instead of crashing, and caches every raw response under `.cache/front-office/college/raw/`, so a change costs the next refresh, not the data already pulled. Requests go one at a time, about one a second, with three tries. Read the JSON endpoints, never scrape HTML pages. No API keys are needed anywhere in the pipeline.

**Pick per data type:** nflverse for anything historical (rosters, stats, play-by-play, contracts, draft, combine, schedules), because it is free, versioned, downloadable in bulk and stable. ESPN's college JSON for college stats and rosters, because it needs no key. ESPN for what changes this week. Recruiting stars are left out (no keyless source); the scouting prior falls back to production and level.

### 4.2 Pipeline

`scripts/front-office/` builds static **season bundles**, one per start week:

1. `fetch.mjs` downloads the nflverse releases into `.cache/front-office/` (gitignored). No key.
2. `college.mts` pulls ESPN college teams, rosters and stats by player into `.cache/front-office/college/`, and writes past draft classes from nflverse (`--drafted`). No key.
3. `build.mts` rates every season with `attributes.ts`: per-position attributes ranked within the season, a production-plus-playing-time overall, three-season weighting (0.6/0.3/0.1), a draft or starting-job prior where the record is thin, and archetypes. It turns each player's recorded contract years into a year-by-year contract whose start-season cap hit matches the record.
4. `build.mts` writes `season-YYYY-wWW.json.gz`: teams, rosters, depth charts, contracts, dead money carried in, cap figures, coaches, schedule with results to date, standings, stat lines to date, prospects (current college classes), free agents.
5. Bundles upload to the public storage bucket `front-office-seasons` with a `manifest.json` listing start points.
6. `league-metrics.mts` reads nflverse play-by-play (`fetch.mjs --pbp`) and writes `src/lib/front-office/sim/league-data.json`: for every completed season, the sim's baseline (play-call, fourth-down and kick models fit to real calls; yardage, air-yard, after-the-catch, punt and kickoff tables; completion and interception rates by depth; field goals by distance; penalties by kind) and the real league figures calibration compares against. It holds derived numbers only, so it is committed and the game needs no download to play.

**This week:** a nightly Vercel cron `/api/cron/front-office-snapshot` rebuilds the current-week bundle from nflverse's in-season updates plus ESPN's live endpoints (scores, injuries, depth charts, transactions) and uploads it. It writes only to `front-office-seasons`. Gate it behind `FRONT_OFFICE_SNAPSHOT=on` so it never runs until Conner turns it on.

**Bundle checks** (`bundle.ts`, run by the build and by `front-office-data.test.mts` on a fixture bundle): 32 teams; unique players; ratings in range; 46 to 53 actives in season (55 from 2020, for practice-squad elevations) and 53 to 90 in the offseason; at least one quarterback per team; cap used plus space equals the adjusted cap; every recorded cap hit matches; the right number of games. The build's `report.md` lists the top three at every position and a star check per season.

### 4.3 Personal use

- Front Office is a personal game. Real player names, team names and logos (the ESPN logos the app already shows) are used throughout.
- Credit nflverse and ESPN on an About screen, and never redistribute the raw tables.
- Keep ESPN requests slow and cached under `.cache/front-office/`.

---

## 5. Ratings and attributes

Every player has an **overall** (40 to 99) for the UI and valuation, plus 6 to 9 **attributes** that drive the play sim. Both come from data; no rating is ever typed in by hand.

**Attributes by position** (each 40 to 99, from a within-position percentile of its proxy):

| Pos | Attributes and proxies |
| --- | --- |
| QB | Accuracy short (CPOE on aDOT under 10), Accuracy deep (CPOE aDOT 15+), Arm (aDOT, deep attempt rate), Decision (INT rate, turnover-worthy proxy: INT + dropped INTs where known), Pocket (sack rate vs time to throw), Processing (EPA per dropback vs pressure rate), Mobility (scramble rate and yards) |
| RB | Vision (rush yards over expected, 2018+; else success rate), Elusiveness (yards after contact share), Power (short-yardage conversion), Speed (combine 40, long-run rate), Hands (catch rate), Blocking (pass-block snaps without sack charged) |
| WR/TE | Separation (NGS), Hands (catch rate vs aDOT), Route (target share per route proxy), Deep (yards on 20+ air), YAC (YAC over expected), Blocking (TE: run snap share), Speed |
| OT/IOL | Pass block (team pressure rate allowed split by snaps, sacks charged where known), Run block (team rushing EPA on runs to his gap, where play direction exists), Discipline (holding and false start rate), Durability |
| EDGE/DT | Pass rush (pressures and sacks per pass snap), Run stop (run stuffs, tackles for loss per run snap), Power vs Speed split (sack time, combine), Discipline |
| LB | Run fit (tackles at or behind 3 yards), Coverage (targets and yards allowed per cover snap, 2018+), Blitz, Tackling (missed tackle rate) |
| CB/S | Man, Zone (yards per coverage snap by coverage type where known), Ball skills (PD and INT per target), Tackling, Speed |
| K/P | Accuracy by distance band, Power (long makes, touchback rate), Net average, Hang time proxy (return rate) |

Before 2016 (NGS) and 2018 (advanced stats) the missing proxies fall back to box-score and play-by-play versions, noted per attribute. Overall = position-weighted attributes, then put through `percentileToOvr` within position so the scale means the same everywhere.

**Archetypes:** each player gets one primary archetype from his attribute shape (for example QB: Pocket Passer, Gunslinger, Dual Threat, Game Manager; EDGE: Speed Rusher, Power Rusher, Run-First; CB: Press Man, Zone, Slot). Archetypes drive scheme fit (section 9).

**Development traits:** Normal, Quick, Slow, Late Bloomer, hidden until revealed by two seasons of growth. Work ethic (personality) and coaching (section 10) shift growth; injuries cost physical attributes more as players age.

**Potential:** hidden. The UI shows a scouting-style range that tightens as a player's career builds a record.

---

## 6. Salary cap and contracts

`contracts.ts` already models the core rules. Add:

- **Era rules table** (`season/eras.ts`): cap, minimums by accrued seasons, practice squad size and pay, IR and return rules, rookie scale table, tag rules, roster limits for each season from 2013.
- **RFA and ERFA tenders:** right-of-first-refusal, original-round, second-round and first-round tenders with compensation if the player signs elsewhere and the original team declines to match.
- **Tags:** franchise (exclusive and non-exclusive), transition; consecutive tags at 120% and 144% of the prior tag; deadline to sign a long-term deal or play on the tag.
- **Post-June 1 designations:** at most two per team before June 1.
- **Fifth-year option tiers:** set by playing-time and Pro Bowl thresholds in the player's first three seasons.
- **Veteran minimum benefit:** a qualifying veteran on a one-year minimum deal counts at the lower minimum.
- **Compensatory picks:** each offseason, compare unrestricted free agents lost and gained by contract tier (APY, snaps, postseason honors), award up to four per team in rounds 3 to 7, 32 total league-wide, announced in March.
- **Holdouts:** underpaid stars in the last two years of a deal may hold out (section 12).
- **Cap Lab:** a sandbox screen that previews any combination of cuts, restructures, extensions and trades across five seasons before you commit.

**Acceptance:** every rule in the Phase 0 tests holds; a property test signs, restructures, extends and cuts 10,000 random contracts and confirms total cap charges always equal total cash paid; tag, tender and comp-pick outcomes for five real offseasons (2015, 2018, 2020, 2022, 2024) match the real direction and order of magnitude.

---

## 7. Signing players: negotiation and free agency

### 7.1 The negotiation room

A deal is built, not chosen from a menu. The offer builder edits:

- Years (1 to 7) and void years (0 to 4)
- Base salary per year (with an escalation slider)
- Signing bonus, roster bonuses (per year, with dates), option bonus
- Guarantees per year: full, injury-only, or none, with vesting dates
- Incentives, each marked likely or unlikely by the rules in `contracts.ts`

Live panels show: cap hit by year, cash by year, dead money if cut each year (pre and post June 1), the player's mood toward the offer, and the agent's last counter.

Negotiation is turn-based: the player answers with `respond()` (accept, counter, or walk), remembers rounds, and his stubbornness and priority (money, winning, role, loyalty) shape both. Agents have a reputation that carries across players. A lowball costs morale.

### 7.2 Free agency

- **Phases** by the real calendar: exclusive re-signing, the legal tampering window (two days before the new league year), then the open market.
- **Bidding:** the market runs in rounds (each sim hour on day 1 and 2, then daily). AI teams bid by need, cap room, mode and GM aggression. A player weighs every offer on the table with `offerWorth()` and signs the best one when it clears his bar or time pressure lowers it.
- **Visits:** you can bring in a player for a visit, which raises his read of your team.
- **Market correction:** asking prices fall each week a player goes unsigned.

**Acceptance:** in a simulated 2024 offseason, the top 20 free agents sign within the first week; total spending by all teams lands within 15% of the real 2024 total; nobody signs above the cap.

**As built in Phase 4:** the offseason now runs in steps the user drives from the sim bar: the new league year (rollover, the offseason top-51 cap), a re-signing window, eight market rounds (`league/market.ts`: opening hours, days 2 and 3, end of week 1, weeks 2 to 4, April), then the draft and camp (`league/offseason.ts`). Computer clubs re-sign, tag, tender, restructure and cut to make room, and bid by need and depth with skill and aggression set by difficulty; a player takes the best offer by `offerWorth()` once it clears his bar, and asks fall the longer he waits. The user's moves are in `league/moves.ts`: cuts (two post-June 1 designations), restructures with void years, franchise and transition tags, ERFA and RFA tenders with offer sheets and matching, and talks for re-signing, free agency and extensions, where a player can counter or walk. Comp picks are awarded by the tier of the deals lost and gained (four per team, 32 in all) and drafted with the class. `league/caplab.ts` runs any set of cuts, restructures, trades and signings on copies of the contracts and shows five seasons of cap, dead money and cash. Screens: Cap (books, contracts with what each move does, Cap Lab), Free agency (expiring deals, the market by position, signings around the league) and the negotiation room. Checks: the 10,000-deal property test (every dollar charged once) and a 2024 market check (`scripts/front-office/MARKET.md`), where re-signing, deal sizes and the top of the market land inside tolerance; the sim moves fewer players to new clubs than the real league did (19% against 31%), which is still inside the tolerance but is the first thing to tune. Not built yet: visits, the tampering window, roster bonuses, incentives and per-year guarantee vesting in the room, the fifth-year option and holdouts (Phase 7).

---

## 8. Trades and AI front offices

Built on `trade.ts`:

- **Trade builder:** two columns, value meter (their view of each side), cap impact for both teams, roster count, and the AI's answer before you send. "What would it take?" fills the gap with the cheapest asset that works.
- **Trade block and finder:** put players on the block; the finder searches all 31 teams for deals that work for both sides.
- **Draft-day trades:** trade up and down during the draft, with future picks up to three years out. Pick value comes from the engine (expected prospect at that slot on his rookie deal), not a chart.
- **AI-to-AI trades:** a few per season, mostly at the deadline and in the offseason, between teams with matching needs and modes.
- **Trade deadline:** the real week for each era.
- **GM profiles:** skill, greed, pick love, cap sense, plus draft skill, free-agency aggression, patience and risk. Real GMs from 2013+ get profiles seeded from their record (a "Draft hit rate" proxy from AV of their picks vs slot); generated GMs fill vacancies.

**Acceptance:** across 1,000 random proposals, AI teams accept none that a sharp neutral evaluator rates as losing them more than 10% of value; contenders buy and rebuilders sell at the deadline in at least 70% of AI trades; a season produces 15 to 40 AI trades.

**As built in Phase 6:** trades live in `league/trades.ts` on top of `trade.ts`. A pick's value is now the spread of outcomes for a player taken at that slot (calibrated on 2018 to 2024 bundles: drafted players gain 8 to 12 overall by year three, spread about 11), on his rookie deal, through the club's horizon; no club holds a pick for under 75% of what the market pays (`PICK_FLOOR`). Every club's GM is seeded from the league (skill, greed, pick love, cap sense) and shown as a few words on the trade screen; real GMs' records are not in yet. Clubs are sorted each look into contending (top ten), in the middle and rebuilding (bottom ten) by strength and record. A computer club says yes only when its own GM's read clears his asking margin, the true ratings don't have it losing more than 10%, it stays above its position minimums, and the cap works. The window follows the era's deadline, shuts for the playoffs, and is open through the offseason and the draft, where picks are live slots. Computer clubs deal at about real pace: a contender picks a starter-grade veteran from a rebuilding or middling club and pays in picks first, then young players who don't start for it (never a first- or second-round pick in his first two years); a first only buys a player rated 85 or more and a second 79 or more. Volume on real bundles: 24 to 31 computer trades a league year (5 to 8 in the offseason, 3 to 8 on draft day, the rest in season, rushing at the deadline), and every deadline-week trade in the checks is a contender buying or a rebuilder selling (`scripts/front-office/trade-check.mts`). Draft day: about 6% of picks in rounds 1 to 4, a club 4 to 28 spots back moves up, paying up to 30% over the value of what it gets. Screens: a Trades tab (pick a club, put players and picks on the table, their GM's read fills a meter as you build, your staff's read and both clubs' cap room after; "What would it take?" fills in your side; "Who'd want him?" shops one of yours; the block; a finder for a starter at a position; every trade around the league) and, in the draft room, taking calls on your pick or trading up with the club on the clock. Every trade goes in the league log and the news. Not built yet: real GMs' profiles, computer clubs offering trades to the user unasked, three-team deals and conditional picks.

---

## 9. Schemes and fit

**Offense:** West Coast, Shanahan wide zone and play-action, Spread and Air Raid, Power and gap, Vertical.
**Defense:** 4-3 over, 3-4 two-gap, 3-4 one-gap, two-high quarters, single-high Cover 3, man and pressure.

Each scheme has an **archetype matrix** (0 to 1) per position slot. A player's fit is his archetype's score in his coach's scheme, plus familiarity (seasons in that scheme, up to +0.1).

Fit affects:
- **Sim:** attribute multipliers from −3% to +3%, applied in play resolution.
- **Development:** growth rate ±10%.
- **Value:** AI GMs value fit through `fitFactor` and scheme-aware projections.
- **Free agency:** `TeamPitch.schemeFit` already feeds the player's decision.
- **Play calling:** scheme sets run/pass and concept tendencies.

**Acceptance:** with ratings held equal, a team of good fits outscores a team of poor fits by 1 to 3 points per game over 1,000 sims.

---

## 10. Coaches, scouts and staff

**Staff:** head coach, offensive and defensive coordinators, special teams coordinator, QB coach, OL coach, DL coach, DB coach, strength and conditioning, director of scouting, regional scouts (up to five).

**Coach ratings:** play calling, game management (clock, timeouts, fourth downs), development by position group, discipline (penalties), motivation (morale), scheme.

**Traits:** QB Whisperer, Trench Builder, Secondary Guru, Aggressive on Fourth, Clock Master, Players' Coach, Disciplinarian, Talent Evaluator, and so on. Traits feed `StaffInfluence` for development and the sim's decision models.

**Contracts and the market:** staff have years and salary paid from the owner's staff budget. Firing pays the remaining guaranteed money (buyout). Each January the hiring market opens: candidates interview, have preferences (team quality, a young QB, owner stability, scheme), and choose between competing offers. Successful coordinators get poached for head coaching jobs.

**Growth and trees:** coaches improve with success and age out; each coach records his mentor, and coordinators promoted from a tree inherit some traits. Real head coaches and coordinators are seeded for every season from 2013.

**Scouts:** skill and region (`scouting.ts`); salary from the same budget; a better director raises every scout's skill a little.

**Acceptance:** a QB Whisperer staff raises young QB growth by 10% to 25% over a neutral staff across 1,000 simulated careers; at least three coordinators a season become head coaches somewhere.

**As built in Phase 5:** every league holds the next two draft classes (`league/draft.ts`). A class is real where the build had it: who was really drafted 2013 to 2026 (nflverse, 3,579 picks mapped to the game's positions in `classes.ts`, with combine numbers), padded with generated prospects to 450; ESPN college prospects (`college-espn.ts`) are used in its place when a build has them, ranked by college production. Springs past the data get a generated class whose position mix and rating spread match the real ones (`scripts/front-office/class-check.mts` writes `CLASSES.md`: every round's average and every position's share land within 10% of real rookies, 2014 to 2026). Each prospect carries a hidden rating and potential from his consensus rank, athleticism and, where the stats are in, production; the media's board is the consensus blurred. Every club has three regional scouts (better ones at harder difficulties); the user's earn points each week of the season, spent on single prospects (5) or spring pro days (8, once a school), and the combine at the new league year adds public numbers and sharpens every read. A club's read is a range that narrows with points and a better scout for the region, so clubs read the same player differently. The draft runs live after free agency: every computer club takes the top of its own board (read value, positional value, need, GM taste), the user picks on the clock or lets the staff pick off a hand-ordered board, and the rest of the class go to free agency as undrafted rookies. Screens: a Draft tab with the class by the user's board, scouting, pro days, the scouts, the live draft (on the clock, the user's picks, just picked with reach and steal, coming up) and the last draft's recap; the sim bar runs to the user's pick or through the draft. Saves move to engine version 3 and older saves pick up classes and scouts on load. Not built yet: draft-day trades (Phase 6), hiring and firing scouts and the director of scouting (Phase 7), a history-mode switch that replays the real picks, and the live ESPN pull, which cannot be reached from the build sandbox and is tested on fixtures only.

---

## 11. Screens and playability

### 11.1 Layout

Front Office has its own shell under `/front-office`, with its own bottom tab bar on phones and side nav on desktop, in Nocturne styling:

| Tab | Route | Contents |
| --- | --- | --- |
| Home | `/front-office` | The "needs you" inbox (decisions due this week), cap bar, injuries, next game, news, owner mood. |
| Roster | `/front-office/roster` | Roster table with filters, depth chart (drag to reorder, lock), practice squad, injuries. |
| Moves | `/front-office/moves` | Free agency, trade builder, trade block, negotiation room, Cap Lab. |
| Draft | `/front-office/draft` | College watchlist with each prospect's real college career, school and stats (ESPN), scouting, big board, combine and pro days, war room on draft day. |
| League | `/front-office/league` | Schedule, game center and watch mode, standings, stats, news, history, records, awards. |
| Staff | `/front-office/staff` | Coaches, scouts, owner and finances. |

Player cards open as a sheet from anywhere: ratings and attributes, potential range, archetype and fit chips, contract table with cap and dead money by year, trade value meter, personality and morale, career stats.

A save picker at `/front-office/saves` lists saves, starts new ones (pick season, week, team, difficulty, realism toggles) and imports or exports.

### 11.2 Making depth easy

- **Sim controls**, always visible: Sim a week, Sim to next decision, Sim to the deadline, Sim to the offseason. Auto-pause on: a contract offer to answer, a trade offer, an injury to a starter, a holdout, the deadline, a firing, the draft clock.
- **Delegation:** hand the depth chart, cap housekeeping, scouting assignments or re-signings to your staff per area. Staff act with their own ratings, and report what they did.
- **Side-by-side comparisons** for any two players, with trade value and cap impact before you confirm.
- **Search and filters everywhere** (players, prospects, free agents, coaches) with saved views.
- **Explain every number:** tap a rating, value or cap figure to see what built it.
- **Undo** for the last move until the next sim step (snapshot in the worker).
- **Speed budgets:** a regular-season week sims in under 0.5 s and a full season in under 5 s on a mid-range phone; every screen renders in under 100 ms from worker state.
- **Phone first:** every screen works at 375 px wide; tables collapse to cards.

**Acceptance:** a new save goes from start to first sim in under three taps after choosing a team; Playwright checks in `scripts/mobile/` cover each tab at phone width, following the existing audit scripts.

---

## 12. People: personality, morale and the locker room

- **Personality:** priority (money, winning, role, loyalty), stubbornness, work ethic (development), leadership, temperament (penalties, incidents).
- **Morale** (0 to 100): playing time vs expectations, team success, contract fairness, coach relationship, scheme fit. Low morale lowers performance slightly and raises trade requests and holdout chance.
- **Holdouts:** a star outplaying his deal in its last two years may skip camp; resolved by extension, trade or a fine-and-return timer.
- **Mentoring:** a veteran leader at a position group raises young players' growth there.
- **Wanting to win:** older players on bad teams ask for trades near the deadline.

---

## 13. Game simulation

### 13.1 Model

A play-by-play state machine: quarter, clock, possession, down, distance, yard line, score, timeouts, weather, era rules.

- **Play calling:** run/pass and concept chosen by a model fit to nflfastR play calls (down, distance, field position, score, time, timeouts), shifted by the coordinator's scheme and aggressiveness.
- **Pass plays:** pressure from pass rush vs pass block (by matchup on the line), time to throw, sack or scramble; target choice from receivers' separation vs coverage; completion from QB accuracy at that depth, receiver hands and coverage; air yards and YAC from depth-specific distributions; interceptions from decision and ball skills; drops.
- **Run plays:** gap or zone by scheme; yards from a distribution shaped by run block vs run stop and the back's vision, elusiveness and power; fumbles.
- **Penalties:** per-play rates by type, shifted by coach discipline and player temperament.
- **Special teams:** field goal probability by distance, kicker and weather; punts; kickoffs under each era's rules (including the 2024 dynamic kickoff); returns.
- **Decisions:** fourth downs, two-point tries, timeouts and two-minute drill from a win-probability model, shifted by coach aggressiveness and game-management rating.
- **Situational play:** clock management, hurry-up, kneel-downs, end-of-half sequences, overtime rules by era.
- **Home field and weather:** home field worth about 1.5 points through crowd noise (false starts, communication); wind and cold lower deep passing and kicking; domes and roofs from the schedule.
- **Injuries:** per-snap rates by position and play type, calibrated to the nflverse injury data, with week counts drawn from real distributions. (Arrives with the season loop in Phase 3, which owns depth charts and the injury report.)
- **Fatigue and rotation:** snap shares by depth chart and position rotation norms. (Phase 3, with depth charts.)
- **Coaching leans:** the sim takes each side's aggression, run/pass lean and discipline as offsets (`CoachLean`, neutral until Phase 7 seeds real coaches and schemes).

**How a play resolves (as built in Phase 2):** each unit (QB accuracy, decision, pocket, arm, mobility; pass protection; run blocking; pass rush; run defense; coverage; ball skills; tackling; receivers; backs; kicker; punter) is rated from the starters' attributes, and the sim uses only its difference from the league's average unit. That difference shifts the real league's own tables: sack and scramble odds, the air-yards draw, completion and interception odds by depth, the after-the-catch draw, and the run draw (in logit space, so the long tail survives). An average matchup reproduces the real league; only the gaps between teams move plays.

### 13.2 Calibration

`scripts/front-office/calibrate.mts` sims ten full seasons on the real rosters of each of 2015, 2019 and 2023 and compares to that season's real league:

| Metric | Tolerance |
| --- | --- |
| Points per team per game | ±1.0 |
| Plays per game | ±2 |
| Completion rate | ±1.5 points |
| Yards per pass attempt | ±0.3 |
| Sack rate | ±0.8 points |
| Interception rate | ±0.4 points |
| Rush yards per carry | ±0.2 |
| Fourth-down go rate | ±3 points |
| Field goal rate by 10-yard band | ±4 points |
| Penalties per game | ±1.0 |
| League passing leader yards | between the 10th and 90th percentile of real leaders 2013 to 2025 |
| Team win totals vs real (correlation) | at least 0.5 |

All tuning knobs live in `sim/calibration.ts` per era, and the calibration report (`scripts/front-office/CALIBRATION.md`) is committed as a markdown table so drift shows up in review.

**Which ratings the win check uses:** league metrics run on the week-1 bundles a new save starts from. The win correlation runs on *hindsight* bundles (`build.mts --hindsight`: the same week-1 rosters, rated with that season's own games included), because the question is whether the sim turns how good teams were into wins. A preseason rating can't know about injuries and breakouts, so its correlation is reported alongside but not held to 0.5 (it lands around 0.3 to 0.5, about what preseason betting lines manage).

### 13.3 Watch mode

The same engine steps one play at a time with a field graphic, play cards and the drive chart. You can take over calls in key moments: fourth downs, two-point tries, timeouts, and play type in the two-minute drill. Quick-sim and watch mode share the engine, so results match in distribution.

### 13.4 News feed

Every event writes a news item from templates with the facts filled in: transactions (signings, cuts, trades, tags, extensions), injuries, milestones, records, awards, firings and hires, holdouts. Rumors come from real AI interest: when an AI GM has a player on its target list, a rumor names the team and position, and it is right about 70% of the time. A transaction wire lists every move league-wide, filterable by team.

### 13.5 Stats and history

Box scores per game, season and career stats, league leaders, records (single game, season, career, franchise), awards voting (MVP, OPOY, DPOY, OROY, DROY, Comeback, Coach of the Year, All-Pro, Pro Bowl) from scoring formulas with voter noise, and a Hall of Fame vote five years after retirement. Retired players can come back: a recently retired veteran with rating left may return if a contender offers enough, the way real comebacks happen. Real 2013+ history (results, awards, champions) seeds the record books before your start point.

---

## 14. Build phases

Each phase is one or more draft PRs. Do not start a phase until the one before it passes its acceptance criteria.

| Phase | Scope | Acceptance |
| --- | --- | --- |
| 0 (done) | Engine core in `src/lib/front-office/` | 76 checks pass in `front-office.test.mts`. |
| 1 | Data pipeline (4.2); attributes and archetypes (5); era table; bundles for 2013 to the current season plus the current week; college scraper | Bundle checks pass; every rostered player rated; a known-star sanity list (top QBs, EDGEs, WRs by season) lands in the top 15% of their position. |
| 2 | Game sim (13.1) and calibration harness (13.2); league baselines from play-by-play | Every calibration metric inside tolerance for 2015, 2019 and 2023; a season sims in under 5 s on a phone-class CPU. |
| 3 | Season loop: calendar, schedules (real, then generated by the NFL formula), standings and tiebreakers, playoffs by era, depth charts, injuries, development, retirements; worker and saves; Home, Roster, League tabs; sim controls; Minigames tile | Ten seasons sim without errors; standings and playoffs match real 2023 when real results are replayed; save and load round-trips exactly. |
| 4 | Cap and contracts UI, negotiation room, free agency with bidding, tags, tenders, cuts, Cap Lab, comp picks | Section 6 and 7 acceptance. |
| 5 | College pipeline, scouting staff, combine and pro days, big board, draft with AI drafting, UDFAs, generated future classes | AI teams draft to their own boards; generated classes match real classes' position mix and rating spread within 10%. |
| 6 | Trade builder, finder, block, deadline, draft-day trades, AI-to-AI trades | Section 8 acceptance. |
| 7 | Coaches, schemes and fit, staff market, personality and morale, holdouts, owner, finances and job security | Sections 9, 10 and 12 acceptance; an owner fires a failing GM within three losing seasons in 80% of trials. |
| 8 | Watch mode, news feed, awards, history, records, Hall of Fame | Every award has a winner each season; news covers every transaction. |
| 9 | Custom leagues (edit players, realism toggles), cloud saves, league evolution, promote to fourth app tab, performance and polish | Phone audits pass; a 20-season save stays under the size budget. |

---

## 15. Rules for Claude Code

1. Never read or write Pylon Fantasy tables, cron jobs, settings or env vars. Front Office has its own schema, buckets and routes.
2. Every new migration is `supabase/migrations/00NN_front_office_*.sql`, creates objects only in schema `front_office`, enables RLS (owner-only), and passes `npm run test:db`. Do not apply migrations to the production Supabase project; Conner applies them.
3. Never merge to `main`. Open draft PRs; Conner merges.
4. Keep the engine pure and seeded; add tests in `src/lib/__tests__/front-office*.test.mts` in the existing PASS/FAIL style and chain them into `npm test`.
5. Read the Next.js 16 docs in `node_modules/next/dist/docs/` before writing routes, as `AGENTS.md` asks.
6. Use Nocturne tokens and classes; no hard-coded colors or fonts.
7. Cache all downloaded data under `.cache/front-office/` (gitignored); never commit raw nflverse or ESPN data.
8. Do not copy any commercial game's ratings, names of rating systems, screens or art.
9. Gate the snapshot cron behind `FRONT_OFFICE_SNAPSHOT=on`.

---

## 16. Supabase schema (Phase 3 and 9)

```sql
create schema if not exists front_office;

create table front_office.saves (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  name text not null,
  team text not null,
  season int not null,
  week int not null,
  phase text not null,
  difficulty text not null check (difficulty in ('rookie','pro','all-pro','legend')),
  engine_version int not null,
  storage_path text not null,   -- front-office-saves/<owner>/<id>.json.gz
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table front_office.saves enable row level security;
create policy saves_owner on front_office.saves
  using (owner = auth.uid()) with check (owner = auth.uid());
```

Phase 3 ships without this table: saves stay on the device (IndexedDB) with file export and import, and the table, the `front-office-saves` bucket and cloud sync arrive together in Phase 9. Phase 3 only reads the `front-office-seasons` bucket, which Conner fills by uploading the built bundles (`.cache/front-office/bundles/`, manifest included).

Storage: `front-office-seasons` (public read, written only by the snapshot cron with the service key) and `front-office-saves` (private, path prefixed by the owner's id, policy `owner = auth.uid()`).

---

## 17. Season calendar (by era)

Legal tampering, new league year and free agency, franchise tag window and deadline, fifth-year option deadline, RFA tenders, comp pick announcement, combine, pro days, draft, rookie minicamp, June 1, training camp, preseason (four games until 2020, three since 2021), cuts to 53, practice squad, regular season (16 games through 2020, 17 since 2021), trade deadline, playoffs (12 teams through 2019, 14 since 2020), Super Bowl, coaching carousel (Black Monday), Senior Bowl. All dates come from `season/eras.ts`.

---

## 18. Team finances, owners and league evolution

- **Revenue:** shared national revenue (most of it), tickets, local sponsorship, merchandise. Ticket prices set attendance and fan mood; winning and stars lift merch.
- **Owner:** patience, spending, priority (winning or profit). Sets the staff budget and a job security meter with season goals (playoffs, cap health, development of a young QB). Missing goals lowers security; at zero you are fired and can take an offer from another team with a vacancy.
- **Stadium:** upgrades cost money over seasons and raise revenue and home-field noise slightly.
- **League evolution:** past the last real season, the cap grows by the assumed rate, rules change occasionally (kickoff, overtime, roster sizes) from a weighted list, and an optional toggle allows expansion and relocation in very long saves.

---

## 19. Before you start

- No API keys are needed. Run `npx tsx scripts/front-office/college.mts` once from a machine that can reach ESPN (Claude's cloud sandbox cannot); that first live run is the check that ESPN's field names still match the parsers.
- Self-host the Inter font with `next/font/local`. The build failure on `main` after PR #70 looks like a one-off font download, since PR #71's build passed, but self-hosting removes the risk.
