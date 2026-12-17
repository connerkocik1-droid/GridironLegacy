"use client";

import Headshot from "./Headshot";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Skeleton from "./Skeleton";
import { statLine } from "@/data/league-data";
import PlayerName from "./PlayerName";
import LiveNumber from "./LiveNumber";
import TeamCrest from "./TeamCrest";
import TeamMark from "./TeamMark";
import { useRefreshable } from "@/lib/use-refresh";
import { bestLineup, bubbleGaps, type Score } from "@/lib/matchup";
import { flagColor, flagsFor, player, proj, type LeagueShape } from "@/lib/roster";
import { scoringOf, type ScoringFormat } from "@/lib/scoring-format";
import { useLogos } from "@/lib/use-logos";

/** How often a page left open on a Sunday goes and asks for the numbers. */
const POLL_MS = 60_000;

interface Feed {
  week: number;
  me: { id: string; slot: string; name?: string; franchise: string };
  /** Whether the reader owns this roster. Absent on older responses. */
  mine?: boolean;
  /**
   * Who the injury report says may sit outside the eighteen — IR and
   * suspension, not merely out for the week. Read from the server rather than
   * from the browser's own copy of the report, because since 0046 the
   * database is the one enforcing it and a button the server will refuse is
   * worse than no button.
   */
  irEligible?: Record<string, boolean>;
  settings: LeagueShape | null;
  roster: string[];
  injuredReserve: string[];
  live: boolean;
  started: boolean;
  weekPhase: "upcoming" | "live" | "final";
  final: boolean;
  scores: Record<string, { points: number; statLine: string }>;
  /** Each player's average over his last five starts, his projection here. */
  averages?: Record<string, number>;
}

/**
 * Your team, in a league where you do not pick who plays.
 *
 * This was a lineup editor. Best ball took the editing away — and with it the
 * Sunday morning spent checking who is active, the bench player who went for
 * thirty, and the week somebody lost because they were on a plane at one
 * o'clock. What is left is worth more than what went: the whole roster plays,
 * the slots fill themselves from whoever is actually scoring, and they keep
 * refilling until the last game ends.
 *
 * So the page shows the roster first and the arrangement second, and only
 * claims an arrangement once there is something real to arrange. Before
 * kickoff every score is nought and any lineup drawn from them would be
 * fiction; the projected order is shown, and labelled as a projection.
 *
 * Anybody's team, given a `manager`. A league where you cannot see what the
 * other eleven hold is a league where you cannot make a trade, judge a waiver
 * claim, or work out why you lost on Sunday — and the rosters were never
 * private, they have been readable league-wide since the first migration.
 * There was simply no page that asked. Somebody else's team is read-only:
 * nothing on it can be pressed, which is not a permission check so much as an
 * honest interface, since the database resolves the caller itself and would
 * refuse anyway.
 */
export default function RosterBoard({ manager }: { manager?: string } = {}) {
  const logos = useLogos();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const query = manager ? `?manager=${encodeURIComponent(manager)}` : "";
      const res = await fetch(`/api/lineup${query}`, { cache: "no-store" });
      if (res.status === 401) return setError("Sign in to see this roster.");
      if (res.status === 404) return setError("No such franchise in this league.");
      if (res.status === 503) {
        const body = await res.json().catch(() => ({}));
        return setError(body.error ?? "The league database is not configured yet.");
      }
      if (!res.ok) throw new Error(String(res.status));
      setFeed(await res.json());
      setError(null);
    } catch {
      setError("Could not load this roster.");
    }
  }, [manager]);

  // Answers a pull-to-refresh as well as its own timer.
  useRefreshable(load);

  useEffect(() => {
    // Sets state only once the request resolves, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  // Stashing somebody, or bringing him back. Deliberately a round trip rather
  // than an optimistic move: the reserve has a size and a roster has a
  // capacity, and both are decided in the database.
  const stash = useCallback(
    async (name: string, ir: boolean) => {
      setBusy(name);
      setError(null);
      try {
        const res = await fetch("/api/lineup", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ player: name, ir }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(typeof body.error === "string" ? body.error : "That did not work.");
          return;
        }
        await load();
      } catch {
        setError("That did not work.");
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const scores = useMemo(
    () =>
      new Map<string, Score>(
        Object.entries(feed?.scores ?? {}).map(([name, s]) => [
          name,
          { points: s.points, statLine: s.statLine },
        ]),
      ),
    [feed],
  );

  // The arrangement as it stands this second. Real points once the slate has
  // started — the same rule the matchup page shows and the database grades —
  // and the projected order before that, because there is nothing else.
  // The league's reception rule, which every projection on this page is in.
  const format = scoringOf(feed?.settings);
  // Each player's last-five-starts average, which stands in for his season
  // projection wherever he has one — the number the Matchup shows.
  const averages = useMemo(() => new Map(Object.entries(feed?.averages ?? {})), [feed]);
  const expected = useCallback((name: string) => averages.get(name) ?? proj(name, format), [averages, format]);

  const rows = useMemo(() => {
    if (!feed) return [];
    return bestLineup(
      feed.roster,
      feed.settings,
      scores,
      feed.started ? "points" : "projection",
      averages,
    );
  }, [feed, scores, averages]);

  const starting = useMemo(
    () => new Set(rows.flatMap((r) => (r.entry ? [r.entry.name] : []))),
    [rows],
  );

  const rest = useMemo(() => {
    if (!feed) return [];
    return feed.roster
      .filter((name) => !starting.has(name))
      .sort((a, b) => value(b, scores, feed.started, expected) - value(a, scores, feed.started, expected));
  }, [feed, scores, starting, expected]);

  const total = rows.reduce((sum, r) => sum + (r.entry?.points ?? 0), 0);

  // How close each man out of the slots is to taking one. Best ball takes the
  // decision away, and with it the reason to read the rest of the roster at
  // all — this is what puts it back: on a Sunday afternoon these numbers fall
  // as the games run, and the smallest of them is the one to watch.
  const gaps = useMemo(
    () =>
      feed ? bubbleGaps(rows, rest, scores, feed.started ? "points" : "projection", format, averages) : new Map(),
    [feed, rows, rest, scores, format, averages],
  );
  const closest = useMemo(() => {
    let best: string | null = null;
    for (const [name, gap] of gaps) {
      if (best == null || gap < (gaps.get(best) ?? Infinity)) best = name;
    }
    return best;
  }, [gaps]);

  if (error && !feed) {
    return <div style={{ padding: "24px 26px", color: "var(--warn)" }}>{error}</div>;
  }
  if (!feed) {
    return <Skeleton rows={6} />;
  }

  const stashLimit = Number(feed.settings?.ir ?? 0);
  // Somebody else's team is a thing to read. The database resolves the caller
  // itself and would refuse a write anyway, so this is honesty rather than a
  // permission check — a button that always fails is worse than no button.
  const mine = feed.mine !== false;
  const settled = feed.final || feed.weekPhase === "final";
  const totalLabel = settled ? "FINAL" : feed.started ? "LIVE TOTAL" : "PROJECTED";

  // Nobody owns anybody until the draft has run, so an empty roster is not an
  // empty state to apologise for — it is the state the whole league is in on
  // the day everybody signs up.
  const undrafted = feed.roster.length === 0 && feed.injuredReserve.length === 0;

  return (
    <>
      <div
        style={{
          padding: "24px 26px 12px",
          display: "flex",
          alignItems: "flex-end",
          gap: 14,
          flexWrap: "wrap",
        }}
      >
        {/* Shrinks so the total can share the line. It was a 44px franchise
            name that filled a phone by itself, which pushed the score — the
            one number this page exists for — onto a band of its own below. */}
        <div style={{ flex: "1 1 170px", minWidth: 0 }}>
          <div style={{ fontSize: 10, letterSpacing: ".32em", color: "var(--text-dim)" }}>
            {/* Whose team this is. On your own it is the league's format,
                which is the only thing left to say; on somebody else's it is
                the manager, which is the thing you came to check. */}
            {mine ? "DYNASTY · BEST BALL" : (feed.me.name ?? "THE LEAGUE").toUpperCase()}
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              fontFamily: "var(--font-heading)",
              fontSize: "clamp(27px, 7.4vw, 44px)",
              lineHeight: 1.04,
              letterSpacing: "-.035em",
              margin: "8px 0 0",
              minWidth: 0,
            }}
          >
            <TeamCrest
              franchise={feed.me.franchise}
              logo={logos[feed.me.id] ?? null}
              size={40}
              shape="box"
              fallback="empty"
            />
            <span
              style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {feed.me.franchise}
            </span>
          </div>
        </div>
        <div style={{ marginLeft: "auto", textAlign: "right", flex: "0 0 auto" }}>
          <LiveNumber
            value={total}
            style={{
              display: "block",
              fontFamily: "var(--font-heading)",
              fontSize: 26,
              color: "var(--accent-text)",
            }}
          />
          <div style={{ fontSize: 10, letterSpacing: ".2em", color: "var(--text-dim)" }}>{totalLabel}</div>
        </div>
      </div>

      <div
        style={{
          padding: "0 26px 8px",
          fontSize: 12,
          color: "var(--text-muted)",
          maxWidth: "70ch",
          lineHeight: 1.6,
        }}
      >
        {/* One line each. These were paragraphs, and on a phone they cost a
            third of the screen above the thing they were explaining — every
            week, to a manager who read them the first Sunday and has known it
            ever since. */}
        {undrafted
          ? "Nothing drafted yet. Everyone you take on the night arrives here."
          : settled
            ? "Settled. Your best possible lineup is the one that counted."
            : feed.started
              ? "Everyone is playing; the highest scorers fill the slots and swap as they go."
              : "No lineup to set. Until the games start this is a projection."}
      </div>

      {error ? (
        <div style={{ padding: "0 26px 8px", fontSize: 12, color: "var(--warn)" }}>{error}</div>
      ) : null}

      <div style={{ padding: "12px 26px 40px" }}>
        <div
          style={{
            border: "1px solid rgb(var(--accent-rgb) / .22)",
            borderRadius: "var(--radius-lg)",
            background: "rgb(var(--surface-rgb) / .55)",
            overflow: "hidden",
          }}
        >
          {/* Before the draft this card was ten rows of "Nobody on the roster
              plays here" and a line saying nought players — which is
              accurate, is the first thing every manager in a new league sees
              on this page, and reads as a broken screen rather than as a
              season that has not started. One panel says it once, and points
              at the only thing there is to do about it. */}
          {undrafted ? (
            <div style={{ padding: "22px 18px 24px" }}>
              <div style={{ fontFamily: "var(--font-heading)", fontSize: 19, marginBottom: 7 }}>
                Your roster is empty
              </div>
              <p
                style={{
                  fontSize: 12.5,
                  color: "var(--text-muted)",
                  lineHeight: 1.65,
                  margin: "0 0 16px",
                  maxWidth: "52ch",
                }}
              >
                Draft night fills it. Everybody you take lands on this page, and after that there
                is no lineup to set for the rest of the season — the slots above fill themselves
                from whoever is scoring.
              </p>
              <Link
                href="/draft"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  minHeight: 38,
                  padding: "9px 16px",
                  fontFamily: "var(--font-heading)",
                  fontSize: 13,
                  textDecoration: "none",
                  color: "var(--text)",
                  background: "rgb(var(--accent-rgb) / .26)",
                  border: "1px solid rgb(var(--accent-bright-rgb) / .5)",
                  borderRadius: "var(--radius-sm)",
                }}
              >
                The draft room
              </Link>
            </div>
          ) : (
            <>
          <SectionHeader
            title={settled ? "How it finished" : feed.started ? "Filling the slots" : "Projected to start"}
            note={`WEEK ${feed.week}`}
          />

          {rows.map((row, i) => (
            <PlayerRow
              key={`${row.slot}-${i}`}
              slot={row.slot}
              name={row.entry?.name ?? null}
              score={row.entry?.name ? scores.get(row.entry.name) : undefined}
              format={format}
                  expected={expected}
              starter
            />
          ))}

          <SectionHeader
            title="Also on the roster"
            note={`${rest.length} ${rest.length === 1 ? "PLAYER" : "PLAYERS"}`}
            muted
          />

          {rest.length === 0 ? (
            <div style={{ padding: "14px 18px", fontSize: 12, color: "var(--text-dim)" }}>
              Everybody you own is in a slot.
            </div>
          ) : (
            rest.map((name) => {
              const p = player(name);
              return (
                <PlayerRow
                  key={name}
                  slot={p?.p === "D/ST" ? "DST" : (p?.p ?? "—")}
                  name={name}
                  score={scores.get(name)}
                  format={format}
                  expected={expected}
                  gap={gaps.get(name)}
                  nextIn={name === closest}
                  action={
                    // Offered only where the server will accept it. The
                    // reserve is for IR and suspension, absences measured in
                    // months; out for the week and questionable are not
                    // enough, because a slot that holds those is a nineteenth
                    // roster spot that refreshes every Sunday.
                    mine &&
                    stashLimit > 0 &&
                    feed.injuredReserve.length < stashLimit &&
                    (feed.irEligible?.[name] ?? false)
                      ? { label: "IR", title: `Stash ${name} on injured reserve`,
                          busy: busy === name, onClick: () => void stash(name, true) }
                      : undefined
                  }
                />
              );
            })
          )}
            </>
          )}
        </div>

        {stashLimit > 0 && !undrafted ? (
          <div
            style={{
              border: "1px solid rgb(var(--accent-rgb) / .22)",
              borderRadius: "var(--radius-lg)",
              background: "rgb(var(--surface-rgb) / .55)",
              overflow: "hidden",
              marginTop: 14,
            }}
          >
            <SectionHeader
              title="Injured reserve"
              note={`${feed.injuredReserve.length} OF ${stashLimit}`}
              muted
            />
            {feed.injuredReserve.length === 0 ? (
              <div
                style={{
                  padding: "14px 18px",
                  fontSize: 12,
                  color: "var(--text-dim)",
                  lineHeight: 1.6,
                }}
              >
                {mine
                  ? "Nobody stashed. A player ruled out can sit here without costing a roster spot — he scores nothing while he does."
                  : "Nobody stashed."}
              </div>
            ) : (
              feed.injuredReserve.map((name) => {
                const p = player(name);
                return (
                  <PlayerRow
                    key={name}
                    slot={p?.p === "D/ST" ? "DST" : (p?.p ?? "—")}
                    name={name}
                    // No score beside a man on the reserve. He is out of the
                    // week entirely, so a projection there reads as points
                    // coming — and it is the widest thing in a row that also
                    // has to hold a button.
                    showValue={false}
                    action={
                      mine
                        ? {
                            label: "ACTIVATE",
                            title: `Bring ${name} back onto the roster`,
                            busy: busy === name,
                            onClick: () => void stash(name, false),
                          }
                        : undefined
                    }
                  />
                );
              })
            )}
          </div>
        ) : null}

      </div>
    </>
  );
}

/** What a player is worth right now, by the same rule the slots are filled on. */
function value(name: string, scores: Map<string, Score>, started: boolean, expected: (name: string) => number): number {
  if (started) return scores.get(name)?.points ?? 0;
  return scores.get(name)?.points ?? expected(name);
}

function SectionHeader({ title, note, muted }: { title: string; note: string; muted?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "14px 18px",
        borderTop: muted ? "1px solid rgb(var(--accent-rgb) / .18)" : undefined,
        background: muted ? "rgb(var(--sunken-rgb) / .5)" : undefined,
      }}
    >
      <h6 style={{ margin: 0, color: muted ? "var(--text-muted)" : "var(--accent-text)" }}>{title}</h6>
      <span style={{ fontSize: 10, letterSpacing: ".16em", color: "var(--text-dim)" }}>{note}</span>
    </div>
  );
}

interface RowAction {
  label: string;
  title: string;
  busy: boolean;
  onClick: () => void;
}

function PlayerRow({
  slot,
  name,
  score,
  starter,
  action,
  showValue = true,
  gap,
  nextIn,
  format,
  expected,
}: {
  slot: string;
  name: string | null;
  score?: { points: number; statLine: string };
  /** The league's reception rule, for the projection shown before kickoff. */
  format?: ScoringFormat;
  /** His last-five-starts average where he has one, else the projection. */
  expected?: (name: string) => number;
  starter?: boolean;
  action?: RowAction;
  showValue?: boolean;
  /** How much more he would have to score to take a slot. Bench rows only. */
  gap?: number;
  /** Whether he is the closest of them, which is the one worth watching. */
  nextIn?: boolean;
}) {
  const p = name ? player(name) : null;
  const flags = name ? flagsFor(name) : [];
  const live = score != null;

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 9,
        padding: starter ? "12px 14px" : "11px 14px",
        borderTop: "1px solid rgb(var(--accent-rgb) / .12)",
      }}
    >
      <span
        style={{
          fontFamily: "var(--font-heading)",
          fontSize: 10,
          letterSpacing: ".14em",
          width: 32,
          flex: "0 0 auto",
          color: starter ? "var(--accent-link)" : "var(--text-dim)",
        }}
      >
        {slot === "D/ST" ? "DST" : slot}
      </span>

      {name ? (
        <>
          <Headshot
            name={name}
            alt=""
            width={starter ? 34 : 30}
            height={starter ? 34 : 30}
            style={{
              borderRadius: "50%",
              objectFit: "contain",
              border: "1px solid rgb(var(--accent-rgb) / .3)",
              background: "rgb(var(--raised-rgb) / .7)",
              flex: "0 0 auto",
            }}
          />

          <div style={{ minWidth: 0, flex: 1 }}>
            {/* The name owns its line. Badges are flex: 0 0 auto, so sharing a
                line with them means the name is the only thing that can
                shrink — and on a 320px screen it shrank to twelve pixels, one
                letter per line, which measures as fitting and reads as broken.
                A player carrying a bye and a suspension is exactly the row
                that does it. */}
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              <PlayerName
                name={name}
                style={{ fontFamily: "var(--font-heading)", fontSize: starter ? 15 : 14 }}
              />
              <TeamMark team={p?.t} size={15} opacity={0.85} />
            </div>

            {flags.length || gap != null ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  rowGap: 4,
                  flexWrap: "wrap",
                  marginTop: 3,
                }}
              >
                {gap != null ? (
                  // The bubble. Said as what he needs rather than as a rank,
                  // because "3.3" is a catchable touchdown and "seventh on the
                  // bench" is nothing anybody can picture.
                  <span
                    title={
                      gap === 0
                        ? "Worth a starting slot"
                        : `${gap.toFixed(1)} more points and he takes a slot`
                    }
                    style={{
                      fontSize: 10,
                      letterSpacing: ".12em",
                      padding: "2px 5px",
                      borderRadius: 2,
                      flex: "0 0 auto",
                      fontVariantNumeric: "tabular-nums",
                      border: `1px solid ${nextIn ? "rgb(var(--accent-bright-rgb) / .55)" : "rgb(var(--accent-rgb) / .24)"}`,
                      color: nextIn ? "var(--accent-link)" : "var(--text-dim)",
                    }}
                  >
                    {nextIn ? `NEXT IN · ${gap.toFixed(1)}` : `${gap.toFixed(1)} OFF`}
                  </span>
                ) : null}
                {flags.map((f) => (
                  <span
                    key={f.label}
                    style={{
                      fontSize: 10,
                      letterSpacing: ".12em",
                      padding: "2px 5px",
                      borderRadius: 2,
                      flex: "0 0 auto",
                      border: `1px solid ${flagColor(f.kind)}66`,
                      color: flagColor(f.kind),
                    }}
                  >
                    {f.label}
                  </span>
                ))}
              </div>
            ) : null}
            <div
              style={{
                fontSize: 11,
                color: live ? "var(--text-muted)" : "var(--text-dim)",
                marginTop: 3,
                lineHeight: 1.45,
                overflowWrap: "anywhere",
              }}
            >
              {live ? score.statLine : p ? statLine(p) : ""}
            </div>
          </div>

          {showValue ? (
            <div style={{ textAlign: "right", flex: "0 0 auto" }}>
              <div
                style={{
                  fontFamily: "var(--font-heading)",
                  fontSize: starter ? 17 : 15,
                  color: live ? "var(--accent-text)" : "var(--text-3)",
                }}
              >
                <LiveNumber key={name} value={live ? score.points : (expected?.(name) ?? proj(name, format))} />
              </div>
              <div style={{ fontSize: 10, letterSpacing: ".16em", color: "var(--text-dim)" }}>
                {live ? "LIVE" : "PROJ"}
              </div>
            </div>
          ) : null}

          {action ? (
            <button
              onClick={action.onClick}
              disabled={action.busy}
              title={action.title}
              aria-label={action.title}
              style={{
                minWidth: 34,
                minHeight: 34,
                padding: "6px 7px",
                border: "1px solid rgb(var(--accent-rgb) / .35)",
                borderRadius: "var(--radius-sm)",
                background: "transparent",
                color: action.busy ? "var(--text-faint)" : "var(--accent-link)",
                font: "inherit",
                fontSize: 10,
                letterSpacing: ".12em",
                cursor: action.busy ? "default" : "pointer",
                flex: "0 0 auto",
              }}
            >
              {action.busy ? "…" : action.label}
            </button>
          ) : null}
        </>
      ) : (
        <div style={{ flex: 1, fontSize: 13, color: "var(--text-faint)" }}>
          Nobody on the roster plays here
        </div>
      )}
    </div>
  );
}
