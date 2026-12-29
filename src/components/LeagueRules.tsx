"use client";

import { bracketShape } from "@/lib/playoff-picture";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { DEFENSE_RULES, POINTS_ALLOWED, SCORING_RULES } from "@/lib/scoring";
import { RECEPTION_POINTS, scoringOf } from "@/lib/scoring-format";
import { describeClock, readPickClock } from "@/lib/draft-clock";
import { useNavHeight } from "@/lib/use-nav-height";

/**
 * How this league works, for the eleven people who did not build it.
 *
 * Everything else in the app assumes you already know: what a flex slot
 * takes, how the slots fill themselves, how long a waiver sits, what a defense is worth
 * for a shutout. A manager who knows fantasy football can work most of it out by
 * poking around, and a manager who does not is left guessing on the one night
 * of the year it matters.
 *
 * Every number on this page is read from the league's own settings and from
 * the scoring table the scorer itself uses. That is the whole design: a rules
 * page written by hand is a rules page that is wrong by week four, and wrong
 * in the worst way — confidently, in print, about the thing somebody is about
 * to act on. If the commissioner shortens the waiver period, this page says so
 * the moment they do.
 */

interface Settings {
  starters?: Record<string, number>;
  bench?: number;
  ir?: number;
  rounds?: number;
  scoring?: string;
  regularWeeks?: number;
  playoffTeams?: number;
  waiverDays?: number;
  tradeDeadlineWeek?: number;
  pickClock?: unknown;
  pickSeconds?: unknown;
}

interface Feed {
  league: { name: string; season: number; settings: Settings } | null;
  /** The route calls them franchises, and a league with none is still a page. */
  franchises?: { id: string }[];
}

const card: React.CSSProperties = {
  border: "1px solid rgb(var(--accent-rgb) / .22)",
  borderRadius: "var(--radius-lg)",
  background: "rgb(var(--surface-rgb) / .55)",
  padding: "16px 18px",
  marginBottom: 14,
};

const eyebrow: React.CSSProperties = {
  fontSize: 10,
  letterSpacing: ".2em",
  color: "var(--text-dim)",
  marginBottom: 10,
};

const body: React.CSSProperties = {
  fontSize: 12.5,
  color: "var(--text-muted)",
  lineHeight: 1.7,
  margin: "0 0 10px",
};

/** One rule: what it is on the left, what it is worth on the right. */
function Rule({ what, worth }: { what: string; worth: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 12,
        padding: "6px 0",
        borderTop: "1px solid rgb(var(--accent-rgb) / .12)",
        fontSize: 12.5,
      }}
    >
      <span style={{ color: "var(--text-2)", minWidth: 0 }}>{what}</span>
      <span
        style={{
          color: "var(--text)",
          fontVariantNumeric: "tabular-nums",
          flex: "0 0 auto",
          fontFamily: "var(--font-heading)",
        }}
      >
        {worth}
      </span>
    </div>
  );
}

/** "+4" rather than "4", because a minus needs a plus to be read against. */
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** The plural of a count, without the "1 weeks" that gives a page away. */
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * `embedded` drops the page title and the back link. Under the League screen
 * the sub-tab strip is the way back and already says "Rules".
 */
export default function LeagueRules({ embedded = false }: { embedded?: boolean } = {}) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/league", { cache: "no-store" });
      if (res.status === 401) return setError("Sign in to see the league's rules.");
      if (!res.ok) return setError("Could not read the league.");
      setFeed(await res.json());
      setError(null);
    } catch {
      setError("Could not read the league.");
    }
  }, []);

  useEffect(() => {
    // Sets state only once the request resolves, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (error) {
    return (
      <div style={{ maxWidth: 700, margin: "40px auto", padding: "0 18px", fontSize: 12.5, color: "var(--warn)" }}>
        {error}
      </div>
    );
  }
  if (!feed) {
    return (
      <div style={{ maxWidth: 700, margin: "40px auto", padding: "0 18px", fontSize: 12.5, color: "var(--text-dim)" }}>
        Reading the rules…
      </div>
    );
  }

  const settings = feed.league?.settings ?? {};
  const starters = settings.starters ?? {};
  const teams = feed.franchises?.length ?? 0;

  // The lineup in the order it is fielded, counted rather than listed twice —
  // "2 RB" reads better than "RB, RB" and is what a manager is checking for.
  const ORDER = ["QB", "RB", "WR", "TE", "FLEX", "K", "D/ST"];
  const lineup = ORDER.filter((slot) => (starters[slot] ?? 0) > 0);
  const startersTotal = lineup.reduce((n, slot) => n + (starters[slot] ?? 0), 0);

  // Read the way the scorer reads it, so a league that has never set the
  // format is told the rule it is actually scored on.
  const ppr = RECEPTION_POINTS[scoringOf(settings)];

  const clock = readPickClock(settings);
  const deadline = Number(settings.tradeDeadlineWeek ?? 0);
  const waiverDays = Number(settings.waiverDays ?? 1);
  const regularWeeks = Number(settings.regularWeeks ?? 16);
  const playoffTeams = Number(settings.playoffTeams ?? 6);
  const playoffByes = bracketShape(playoffTeams).byes;

  return (
    <div style={{ maxWidth: 700, margin: "0 auto", padding: embedded ? "0 18px 24px" : "0 18px 44px" }}>
      <div hidden={embedded}>
        <div style={{ ...eyebrow, margin: "26px 0 6px" }}>HOW THIS LEAGUE WORKS</div>
        <h1
          style={{
            fontFamily: "var(--font-heading)",
            fontSize: 28,
            letterSpacing: "-.025em",
            margin: "0 0 10px",
            fontWeight: 500,
            color: "var(--text)",
          }}
        >
          {feed.league?.name ?? "The league"}
        </h1>
      </div>
      <p style={{ ...body, marginBottom: 20 }}>
        {teams > 0 ? `${plural(teams, "manager")}, one franchise each. ` : ""}
        The {feed.league?.season ?? ""} season. Every number on this page is read
        from the league&rsquo;s own settings — if the commissioner changes a rule,
        it changes here too.
      </p>

      <RulesMenu />

      {/* ------------------------------------------------------- the lineup --- */}
      <div id="rule-lineup" style={card}>
        <div style={eyebrow}>WHAT YOU FIELD EACH WEEK</div>
        <p style={body}>
          <strong style={{ color: "var(--accent-text)", fontWeight: 500 }}>
            This is a best-ball league: there is no lineup to set.
          </strong>{" "}
          Everyone you own plays. When the games start, your highest scorers fill
          the {plural(startersTotal, "starting slot")} below by themselves and swap
          as the numbers move; wherever they land when the last game of the week
          ends is what counts.
        </p>
        <p style={body}>
          So there is nothing to forget, nothing to check on a Sunday morning, and
          no week lost because you were on a plane at one o&rsquo;clock — and no
          credit for guessing right either. You still own{" "}
          {plural(Number(settings.bench ?? 0) + startersTotal, "player")}
          {settings.ir
            ? `, plus ${plural(Number(settings.ir), "injured-reserve spot")} for anybody ruled out`
            : ""}
          , and every one of them is eligible every week.
        </p>
        {lineup.map((slot) => (
          <Rule
            key={slot}
            what={
              slot === "FLEX"
                ? "FLEX — a running back, receiver or tight end"
                : slot === "D/ST"
                  ? "D/ST — a whole defense, not a player"
                  : slot
            }
            worth={`×${starters[slot]}`}
          />
        ))}
      </div>

      {/* ------------------------------------------------------ the scoring --- */}
      <div id="rule-scoring" style={card}>
        <div style={eyebrow}>HOW POINTS ARE SCORED</div>
        <p style={body}>
          {ppr === 1
            ? "Full PPR: every catch is a point."
            : ppr === 0
              ? "Standard: catches are worth nothing on their own."
              : "Half PPR: every catch is worth half a point."}{" "}
          Yardage is counted as it falls — no rounding up at the end of a game.
        </p>
        <Rule what="Every 25 passing yards" worth={signed(1)} />
        <Rule what="Passing touchdown" worth={signed(SCORING_RULES.passTd)} />
        <Rule what="Interception thrown" worth={signed(SCORING_RULES.interception)} />
        <Rule what="Every 10 rushing or receiving yards" worth={signed(1)} />
        <Rule what="Rushing or receiving touchdown" worth={signed(SCORING_RULES.rushRecTd)} />
        {ppr > 0 ? <Rule what="Catch" worth={signed(ppr)} /> : null}
        <Rule what="Two-point conversion" worth={signed(SCORING_RULES.twoPoint)} />
        <Rule what="Fumble lost" worth={signed(SCORING_RULES.fumbleLost)} />
      </div>

      {/* ------------------------------------------------------ the kicker --- */}
      <div id="rule-kickers" style={card}>
        <div style={eyebrow}>KICKERS</div>
        <p style={body}>
          A long field goal is worth more than a short one, and a miss costs
          you — which is why a kicker is a real decision rather than a slot you
          fill and forget.
        </p>
        <Rule what="Field goal under 50 yards" worth={signed(SCORING_RULES.fgUnder50)} />
        <Rule what="Field goal of 50 yards or more" worth={signed(SCORING_RULES.fg50Plus)} />
        <Rule what="Field goal missed" worth={signed(SCORING_RULES.fgMissed)} />
        <Rule what="Extra point" worth={signed(SCORING_RULES.xp)} />
        <Rule what="Extra point missed" worth={signed(SCORING_RULES.xpMissed)} />
      </div>

      {/* ----------------------------------------------------- the defense --- */}
      <div id="rule-defense" style={card}>
        <div style={eyebrow}>DEFENSE AND SPECIAL TEAMS</div>
        <p style={body}>
          You start a whole unit, not a player. Most of its score is what it
          gave up: the bands below are the largest single term in a defensive
          week, which is why a defense facing a bad offense is worth reaching
          for.
        </p>
        <Rule what="Sack" worth={signed(DEFENSE_RULES.sack)} />
        <Rule what="Interception" worth={signed(DEFENSE_RULES.interception)} />
        <Rule what="Fumble recovered" worth={signed(DEFENSE_RULES.fumbleRecovery)} />
        <Rule what="Safety" worth={signed(DEFENSE_RULES.safety)} />
        <Rule what="Touchdown, including a return" worth={signed(DEFENSE_RULES.touchdown)} />

        <div style={{ ...eyebrow, margin: "16px 0 0" }}>POINTS ALLOWED</div>
        {POINTS_ALLOWED.map(([max, points], i) => {
          const low = i === 0 ? 0 : POINTS_ALLOWED[i - 1][0] + 1;
          const label =
            max === Infinity ? `${low} or more` : low === max ? `${max}` : `${low}–${max}`;
          return <Rule key={String(max)} what={`${label} allowed`} worth={signed(points)} />;
        })}
      </div>

      {/* ------------------------------------------------------ the season --- */}
      <div id="rule-season" style={card}>
        <div style={eyebrow}>THE SEASON</div>
        <p style={body}>
          {plural(regularWeeks, "regular-season week")}, then the playoffs. Ties
          are broken by total points scored across the year, so a heavy defeat
          costs you twice.
        </p>
        <Rule what="Regular season" worth={`${regularWeeks} weeks`} />
        <Rule
          what="Trade deadline"
          worth={deadline > 0 ? `end of week ${deadline}` : "no deadline"}
        />
        {/* No league vote: the second yes is the trade. The one wait is the
            game-time lock, which keeps an afternoon from landing on two
            rosters. */}
        <Rule what="Trades" worth="go through when both sides accept" />
        <Rule what="With a player who has played" worth="when the week turns over" />
        <Rule
          what="Waivers clear after"
          worth={plural(waiverDays, "day")}
        />
      </div>

      {/* ---------------------------------------------------- the playoffs --- */}
      <div id="rule-playoffs" style={card}>
        <div style={eyebrow}>THE PLAYOFFS</div>
        <p style={body}>
          The top {playoffTeams} make the playoffs. The division winners take the top
          two seeds, ordered by record; the rest of the field goes by power rank.
          {playoffByes > 0 ? ` The top ${plural(playoffByes, "seed")} sit out the first round.` : ""}{" "}
          Each round is one week and reseeds, so the best team left always plays the
          lowest, and a level game goes to the better seed. A tie on record breaks on
          head-to-head, then points for.
        </p>
        <p style={body}>
          Everybody else plays on. The teams that missed the playoffs start a
          consolation bracket, seeded by power rank; in its second week the
          wild-card losers drop in against its first-round winners, and its winner
          finishes 5th. The semi-final losers take 3rd and 4th by seed. The two
          consolation first-round losers play the toilet bowl over the last two
          weeks, on the total: lose it and you finish last.
        </p>
        <p style={{ ...body, margin: 0 }}>
          The rookie draft is the final finish reversed — last place picks first and
          the champion picks last, whatever anybody&apos;s record was.
        </p>
        <Rule what="Playoff teams" worth={String(playoffTeams)} />
        <Rule what="First-round byes" worth={playoffByes > 0 ? `top ${playoffByes}` : "none"} />
      </div>

      {/* ------------------------------------------------------ the waiver --- */}
      <div id="rule-waivers" style={card}>
        <div style={eyebrow}>WAIVERS AND FREE AGENTS</div>
        <p style={body}>
          When the week is closed, every free agent goes on waivers for 24
          hours: claims are collected rather than raced for, and they all settle
          together when the window closes, so there is no advantage in being
          awake at three in the morning. After that, a dropped player sits on
          the wire for {plural(waiverDays, "day")} before anybody can take him,
          and anybody not on the wire is a free agent and yours immediately.
        </p>
        <p style={body}>
          Claim order is the week just closed, lowest score first, and a claim
          of yours going through sends you to the back of the queue.
        </p>
        <p style={{ ...body, margin: 0 }}>
          All of it pauses the moment the playoff bracket is drawn: no pickups,
          drops or claims until the cut period after the season, and no trades
          until there is a champion. Moving your own player on or off injured
          reserve still works.
        </p>
      </div>

      {/* ------------------------------------------------------- the draft --- */}
      <div id="rule-draft" style={card}>
        <div style={eyebrow}>THE DRAFT</div>
        <p style={body}>
          {plural(Number(settings.rounds ?? 0), "round")}, snaking — the manager
          who picks last in one round picks first in the next. The clock
          shortens as the night goes on: {describeClock(clock)}.
        </p>
        <p style={{ ...body, margin: 0 }}>
          Queue the players you want and they are drafted for you in that order
          if your clock runs out. With nothing queued you get the best player
          left for what your roster still needs. If you know you cannot be
          there, switch autodraft on and it picks the moment your turn comes
          round rather than making everybody wait.
        </p>
      </div>

      <div
        hidden={embedded}
        style={{ display: "flex", gap: 18, flexWrap: "wrap", marginTop: 18, fontSize: 11.5 }}
      >
        <Link
          href="/the-league"
          style={{ color: "var(--accent-link)", textDecoration: "none", display: "inline-flex", alignItems: "center", minHeight: 34 }}
        >
          ← The league
        </Link>
        <Link
          href="/lineup"
          style={{ color: "var(--accent-link)", textDecoration: "none", display: "inline-flex", alignItems: "center", minHeight: 34 }}
        >
          Your roster →
        </Link>
      </div>
    </div>
  );
}

/**
 * The way to one rule without reading six.
 *
 * This page is three and a half screens on a phone and it is a reference: the
 * manager who opens it a second time wants the waiver period, not the tour.
 * The same rail the league office has, and sticky for the same reason — a menu
 * that exists only at the top of a long page is a menu you scroll back up to
 * use.
 */
function RulesMenu() {
  const top = useNavHeight();

  const places: [string, string][] = [
    ["rule-lineup", "Lineup"],
    ["rule-scoring", "Scoring"],
    ["rule-kickers", "Kickers"],
    ["rule-defense", "Defense"],
    ["rule-season", "Season"],
    ["rule-waivers", "Waivers"],
    ["rule-draft", "Draft"],
  ];

  return (
    <div
      className="gl-scroll-x"
      style={{
        display: "flex",
        gap: 6,
        margin: "0 0 18px",
        padding: "8px 0 10px",
        position: "sticky",
        top,
        zIndex: 15,
        background: "rgb(var(--bg-rgb) / .94)",
        backdropFilter: "blur(10px)",
        borderBottom: "1px solid rgb(var(--accent-rgb) / .18)",
      }}
    >
      {places.map(([id, label]) => (
        <a
          key={id}
          href={`#${id}`}
          style={{
            flex: "0 0 auto",
            display: "inline-flex",
            alignItems: "center",
            minHeight: 34,
            padding: "0 12px",
            borderRadius: "var(--radius-sm)",
            border: "1px solid rgb(var(--accent-rgb) / .28)",
            fontSize: 11.5,
            color: "var(--accent-link)",
            textDecoration: "none",
            whiteSpace: "nowrap",
          }}
        >
          {label}
        </a>
      ))}
    </div>
  );
}
