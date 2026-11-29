"use client";

import { useCallback, useEffect, useState } from "react";
import ConfirmDialog from "./ConfirmDialog";
import { Note } from "./RowList";
import ReportDesk from "./ReportDesk";
import InjuryDesk, { type InjuryDeskData } from "./InjuryDesk";
import DraftBoardDesk from "./DraftBoardDesk";
import DraftSettings from "./DraftSettings";
import { readPickClock, type ClockTier } from "@/lib/draft-clock";
import { useNavHeight } from "@/lib/use-nav-height";
import { refreshMe } from "@/lib/use-me";
import NextSeason from "./NextSeason";
import RosterFix from "./RosterFix";
import SeasonRules from "./SeasonRules";
import IntroVideoSlot from "./IntroVideoSlot";

interface Manager {
  id: string;
  slot: string;
  name: string;
  franchise: string;
  division: string | null;
  claimed: boolean;
  isCommissioner: boolean;
  /** Whether their dues are settled. */
  duesPaid?: boolean;
}

interface Admin {
  isCommissioner: boolean;
  league: {
    id: string;
    name: string;
    season: number;
    settings: {
      rounds?: number;
      /** What a league had before the clock was tiered: one number for the draft. */
      pickSeconds?: number;
      pickClock?: unknown;
      cinematicRounds?: number;
      introVideo?: string;
      regularWeeks?: number;
      tradeDeadlineWeek?: number;
      waiverDays?: number;
      /** Whether the bottom bar's fourth tab is Moves rather than the draft room. */
      movesTab?: boolean;
      /** What the league says about dues. Absent means it says nothing. */
      duesNote?: string;
    };
    lottery_order?: string[] | null;
    draft_state: string;
    current_pick: number;
    draft_at: string | null;
  } | null;
  managers: Manager[];
  board: { picks: number; made: number };
  /** The injury card: the commissioner's overrides and the rostered players. */
  injuries?: InjuryDeskData;
  canResize: boolean;
  /** What the advance-week switch would act on. */
  season?: {
    /** The week the league is on, or null once every week has settled. */
    week: number | null;
    openFixtures: number;
    /** How many scoring rows the week has, which is whether it is worth closing. */
    scored: number;
    weeks: number;
    settled: number;
    /** What locking the open week does to the postseason. */
    postseason?: { phase: "regular" | "last-regular" | "playoff" | "final" | "draw" | "over"; round: string | null };
  };
}

const card: React.CSSProperties = {
  border: "1px solid rgb(var(--accent-rgb) / .22)",
  borderRadius: "var(--radius-lg)",
  background: "rgb(var(--surface-rgb) / .55)",
  padding: "16px 18px",
  marginBottom: 16,
};

const numberField: React.CSSProperties = {
  width: 78,
  padding: "8px 10px",
  background: "rgb(var(--sunken-rgb) / .8)",
  border: "1px solid rgb(var(--accent-rgb) / .3)",
  borderRadius: "var(--radius-sm)",
  color: "var(--text)",
  font: "inherit",
  fontSize: 14,
};

const action = (enabled: boolean): React.CSSProperties => ({
  padding: "8px 14px",
  border: "1px solid rgb(var(--accent-bright-rgb) / .6)",
  background: "transparent",
  color: "var(--accent-text)",
  borderRadius: "var(--radius-sm)",
  font: "inherit",
  fontSize: 12,
  letterSpacing: ".1em",
  textTransform: "uppercase",
  cursor: enabled ? "pointer" : "default",
  opacity: enabled ? 1 : 0.45,
});

export default function Commissioner() {
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The claim code just issued, shown until it is dismissed. The only time it
  // exists in the clear: the database keeps a keyed hash of it and nothing else.
  const [issued, setIssued] = useState<{ franchise: string; code: string; expiresAt: string | null } | null>(
    null,
  );
  const [teams, setTeams] = useState("");
  const [rounds, setRounds] = useState("");
  const [draftAt, setDraftAt] = useState("");
  const [duesNote, setDuesNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [releasing, setReleasing] = useState<Manager | null>(null);
  const [releaseFranchises, setReleaseFranchises] = useState(false);
  // Kept apart from the rest of the office: whether a season is finished is a
  // different question from how the league is configured, and asking for it
  // separately means the rest of this page still loads if it fails.
  const [season, setSeason] = useState<{ season: number; champion: string | null } | null>(null);

  const loadSeason = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/season", { cache: "no-store" });
      if (!res.ok) return;
      const body = await res.json();
      if (body.season != null) setSeason({ season: body.season, champion: body.champion ?? null });
    } catch {
      // The card simply does not appear. Nothing else on the page needs it.
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/league", { cache: "no-store" });
      if (res.status === 401) return setError("Sign in as the commissioner.");
      if (res.status === 503) {
        const body = await res.json().catch(() => ({}));
        return setError(body.error ?? "The league database is not configured yet.");
      }
      if (!res.ok) throw new Error(String(res.status));

      const data: Admin = await res.json();
      setAdmin(data);
      setTeams(String(data.managers.length));
      setRounds(String(data.league?.settings?.rounds ?? 24));
      // datetime-local wants the browser's own wall clock, not an ISO string
      // in UTC, or the picker shows a time nobody chose.
      setDraftAt(
        data.league?.draft_at
          ? new Date(
              new Date(data.league.draft_at).getTime() -
                new Date().getTimezoneOffset() * 60_000,
            )
              .toISOString()
              .slice(0, 16)
          : "",
      );
      setDuesNote(data.league?.settings?.duesNote ?? "");
      setError(null);
    } catch {
      setError("Could not load the league office.");
    }
  }, []);

  useEffect(() => {
    // Sets state only once the request resolves, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void loadSeason();
  }, [load, loadSeason]);

  async function save() {
    if (busy || !admin) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/admin/league", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ teams: Number(teams), rounds: Number(rounds) }),
      });
      const body = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(body.error ?? "That change did not go through.");
      } else {
        setNotice("Saved. The draft board has been rebuilt to match.");
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function saveDraftDate() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/admin/league", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        // An empty box clears the date rather than saving a blank one.
        body: JSON.stringify({ draftAt: draftAt ? new Date(draftAt).toISOString() : null }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not save the draft date.");
      else setNotice(draftAt ? "Draft date saved. The countdown is live." : "Draft date cleared.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function rollSeason() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/season", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not start the next season.");
      else
        setNotice(
          `The ${body.season} season is open. ${body.playersKept} players kept, ` +
            `${body.weeksRemoved} weeks cleared, ${body.rosterRowsSaved} roster rows photographed first.` +
            // Said only when the database says it happened: a rollover run
            // before migration 0063 clears the season without keeping it.
            (body.archived
              ? ` ${body.from}'s ${body.archived.matchups} results and ${body.archived.scores} player scores are kept in the league history.`
              : ""),
        );
      await load();
      await loadSeason();
    } finally {
      setBusy(false);
    }
  }

  /**
   * Hands the bottom bar's fourth slot between the draft room and the moves.
   *
   * Its own function rather than a line in saveSettings because it is the one
   * office control that changes what eleven other people's phones look like,
   * so it says which way it went rather than "saved".
   */
  async function setMovesTab(on: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/league", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ movesTab: on }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not change the tab.");
      else {
        setNotice(
          on
            ? "The fourth tab is Moves now, for everybody."
            : "The draft room has the fourth tab back.",
        );
        // This manager's own bar, without waiting for the next page load.
        void refreshMe();
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  /**
   * Says what the league is owed, and to whom. An empty box turns the notice
   * off for everybody, which is how a league that is done collecting — or one
   * that never collected — says so.
   */
  async function saveDuesNote() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/league", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ duesNote: duesNote.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not save the dues note.");
      else {
        setNotice(
          duesNote.trim()
            ? "Saved. Everyone who has not paid will see it."
            : "Dues note cleared. Nobody will see a notice.",
        );
        void refreshMe();
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  /** Settles one franchise, or the whole league when managerId is null. */
  async function settleDues(managerId: string | null, paid: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/dues", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ managerId, paid }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not settle that.");
      else if (managerId === null) {
        setNotice(paid ? "Everybody is marked paid. No notices." : "Everybody is marked unpaid.");
      }
      // This manager's own band, if it was their own franchise.
      void refreshMe();
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings(
    changes: Record<string, number | ClockTier[]>,
    what: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/league", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(changes),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? `Could not save the ${what}.`);
      else setNotice(`${what[0].toUpperCase()}${what.slice(1)} saved.`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function saveOrder(slots: string[]) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/draft/order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ order: slots }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not set the draft order.");
      else setNotice(`Order set: ${slots.join(" · ")}. The board has been redrawn.`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function buildSchedule() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/admin/schedule", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not build the schedule.");
      else
        setNotice(
          `Schedule built: ${body.matchups} matchups over ${body.weeks} weeks` +
            (body.byes ? `, with ${body.byes} byes.` : "."),
        );
      await load();
    } finally {
      setBusy(false);
    }
  }

  /**
   * Closing the week the league is on.
   *
   * The one control here that changes what every other screen says. A week
   * only ends when somebody says so — grade_week will not settle one until the
   * fixture mirror reports every NFL game complete, which is right when the
   * mirror is current and leaves a league stranded on week one when it is not.
   */
  /** What closing a week did, in a sentence or two — the postseason included. */
  function advanceNotice(body: {
    locked: number | null;
    week: number | null;
    postseason: { state?: string; round?: number; franchise?: string; field?: number } | null;
  }) {
    const settled = body.locked != null ? `Week ${body.locked} is settled. ` : "";
    const post = body.postseason;
    if (post?.state === "champion") return `${settled}${post.franchise} are the champions — the season is over.`;
    if (post?.state === "started")
      return `${settled}The regular season is over: the ${post.field}-team field is seeded and the first round is drawn for week ${body.week}. The bracket is on the Standings page.`;
    if (post?.state === "drawn") return `${settled}The next playoff round is drawn for week ${body.week}.`;
    return (
      settled +
      (body.week
        ? `The league is on week ${body.week}, and everybody's recap of week ${body.locked} plays the next time they open the app.`
        : "That was the last week on the schedule.")
    );
  }

  async function advanceWeek() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/admin/league", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ advanceWeek: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not advance the week.");
      else setNotice(advanceNotice(body));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function moveDivision(manager: Manager, division: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/admin/divisions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ managerId: manager.id, division }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not move that franchise.");
      else setNotice(`${manager.franchise} is in the ${division}. Rebuild the schedule to apply it.`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function resetLeague() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/admin/league/reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ releaseFranchises }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "The league was not reset.");
      } else {
        setNotice(
          `League reset. ${body.playersReturned} players returned to the pool, ` +
            `${body.weeksRemoved} weeks of fixtures removed` +
            (body.franchisesReleased
              ? `, ${body.franchisesReleased} franchises released`
              : "") +
            (body.rosterRowsSaved
              ? `. The rosters were saved to backups first.`
              : ".") +
            " Build the schedule again when the divisions are settled.",
        );
        setReleaseFranchises(false);
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function release(manager: Manager) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setIssued(null);

    try {
      const res = await fetch("/api/admin/release", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ managerId: manager.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "Could not release that franchise.");
      } else if (body.claimCode) {
        setIssued({ franchise: manager.franchise, code: body.claimCode, expiresAt: body.claimCodeExpiresAt ?? null });
        setNotice(
          `${body.was ?? "That manager"} has been let go. ${manager.franchise} keeps its name, ` +
            `its roster and its fixtures. Whoever takes it over claims it at sign-in with the code below.`,
        );
      } else {
        setNotice(
          `${body.was ?? "That manager"} has been let go. ${manager.franchise} keeps its name, ` +
            `its roster and its fixtures, and is open for somebody to claim at sign-in.`,
        );
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function clearPin(manager: Manager) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setIssued(null);

    try {
      const res = await fetch("/api/admin/reset-pin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ managerId: manager.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not clear that PIN.");
      else if (body.claimCode) {
        setIssued({ franchise: manager.franchise, code: body.claimCode, expiresAt: body.claimCodeExpiresAt ?? null });
        setNotice(`${manager.franchise} can claim a new PIN at sign-in with the code below.`);
      } else setNotice(`${manager.franchise} can claim a new PIN at sign-in.`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  /** A fresh code for an open franchise: lost, run out, or never issued. */
  async function issueCode(manager: Manager) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setIssued(null);

    try {
      const res = await fetch("/api/admin/claim-code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ managerId: manager.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "Could not issue a claim code.");
      else {
        setIssued({ franchise: manager.franchise, code: body.claimCode, expiresAt: body.claimCodeExpiresAt ?? null });
        setNotice(`${manager.franchise} can now only be claimed with the code below.`);
      }
    } finally {
      setBusy(false);
    }
  }

  if (error && !admin) {
    return <div style={{ padding: "24px 26px", color: "var(--warn)" }}>{error}</div>;
  }
  if (!admin) {
    return <div style={{ padding: "24px 26px", color: "var(--text-dim)" }}>Opening the league office…</div>;
  }
  if (!admin.isCommissioner) {
    return (
      <div style={{ padding: "24px 26px", color: "var(--text-muted)" }}>
        The league office is the commissioner&apos;s.
      </div>
    );
  }

  const claimed = admin.managers.filter((m) => m.claimed).length;
  const movesTabOn = admin.league?.settings?.movesTab === true;
  const owing = admin.managers.filter((m) => !m.duesPaid).length;

  // The two divisions actually in use, so a renamed pair still shows.
  const divisions = Array.from(
    new Set(admin.managers.map((m) => m.division).filter(Boolean) as string[]),
  ).sort();
  if (divisions.length < 2) divisions.push(...["North", "South"].filter((d) => !divisions.includes(d)));

  // Everyone once, then the divisional rematches: (n-1) + (largest division - 1).
  const perDivision = divisions.map(
    (d) => admin.managers.filter((m) => m.division === d).length,
  );
  const n = admin.managers.length;
  const seasonWeeks =
    (n % 2 === 1 ? n : n - 1) + Math.max(0, Math.max(...perDivision, 0) - 1);
  const changed =
    Number(teams) !== admin.managers.length ||
    Number(rounds) !== (admin.league?.settings?.rounds ?? 24);

  return (
    <div style={{ padding: "24px 26px 40px", maxWidth: 780 }}>
      <div style={{ fontSize: 10, letterSpacing: ".32em", color: "var(--text-dim)" }}>LEAGUE OFFICE</div>
      <h1
        style={{
          fontFamily: "var(--font-heading)",
          fontSize: 40,
          letterSpacing: "-.035em",
          margin: "8px 0 20px",
          fontWeight: 500,
        }}
      >
        {admin.league?.name ?? "League"}
      </h1>

      <div style={{ marginBottom: 18 }}>
        <a
          href="/commissioner/preseason"
          style={{
            display: "inline-flex",
            alignItems: "center",
            minHeight: 34,
            fontSize: 12,
            color: "var(--accent-link)",
            textDecoration: "none",
          }}
        >
          Check the scoring against preseason box scores →
        </a>
      </div>

      <OfficeMenu />

      {notice ? (
        <div style={{ fontSize: 12, color: "var(--good)", marginBottom: 14 }}>{notice}</div>
      ) : null}
      {issued ? <IssuedCode issued={issued} onDone={() => setIssued(null)} /> : null}
      {error ? (
        <div style={{ fontSize: 12, color: "var(--warn)", marginBottom: 14 }}>{error}</div>
      ) : null}

      <div id="office-size" style={card}>
        <h6 style={{ margin: "0 0 4px", color: "var(--accent-text)" }}>League size</h6>
        <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 14px" }}>
          {claimed} of {admin.managers.length} franchises claimed. Adding creates
          open franchises for people to claim; removing only ever takes away ones
          nobody has claimed and that hold no players. The draft board is rebuilt
          from these numbers, so it always matches the league.
        </p>

        <div style={{ display: "flex", gap: 20, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div>
            <label htmlFor="teams" style={{ display: "block", fontSize: 10, letterSpacing: ".2em", color: "var(--text-dim)", marginBottom: 6 }}>
              FRANCHISES
            </label>
            <input
              id="teams"
              value={teams}
              onChange={(e) => setTeams(e.target.value.replace(/\D/g, "").slice(0, 2))}
              inputMode="numeric"
              disabled={!admin.canResize}
              style={{ ...numberField, opacity: admin.canResize ? 1 : 0.5 }}
            />
          </div>

          <div>
            <label htmlFor="rounds" style={{ display: "block", fontSize: 10, letterSpacing: ".2em", color: "var(--text-dim)", marginBottom: 6 }}>
              ROUNDS
            </label>
            <input
              id="rounds"
              value={rounds}
              onChange={(e) => setRounds(e.target.value.replace(/\D/g, "").slice(0, 2))}
              inputMode="numeric"
              disabled={!admin.canResize}
              style={{ ...numberField, opacity: admin.canResize ? 1 : 0.5 }}
            />
          </div>

          <button onClick={save} disabled={busy || !changed || !admin.canResize} style={action(!busy && changed && admin.canResize)}>
            Save &amp; rebuild board
          </button>
        </div>

        <div style={{ fontSize: 11, color: "var(--text-dim)", marginTop: 12 }}>
          {admin.canResize
            ? `Board: ${admin.board.picks} picks.`
            : `The draft has started — ${admin.board.made} picks are in, so the size is fixed now.`}
        </div>
      </div>

      <div id="office-draft-day" style={card}>
        <h6 style={{ margin: "0 0 4px", color: "var(--accent-text)" }}>Draft day</h6>
        <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 14px" }}>
          What the countdown in the draft room counts to, in your own time zone.
          Reaching it does not open the room — you still do that, so a late
          arrival does not miss their pick.
        </p>
        <div style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div>
            <label
              htmlFor="draftAt"
              style={{ display: "block", fontSize: 10, letterSpacing: ".2em", color: "var(--text-dim)", marginBottom: 6 }}
            >
              DATE AND TIME
            </label>
            <input
              id="draftAt"
              type="datetime-local"
              value={draftAt}
              onChange={(e) => setDraftAt(e.target.value)}
              style={{ ...numberField, width: 232 }}
            />
          </div>
          <button onClick={saveDraftDate} disabled={busy} style={action(!busy)}>
            Save
          </button>
        </div>

        <p style={{ fontSize: 11.5, color: "var(--text-dim)", lineHeight: 1.6, margin: "14px 0 0" }}>
          Before the night itself, walk through the reveal, the chime and the
          countdown at{" "}
          <a href="/draft/rehearsal" style={{ color: "var(--accent-link)" }}>
            /draft/rehearsal
          </a>
          . It drives the same screens without touching the league, and tells
          you whether the browser is blocking the chime — which is the failure
          worth finding early.
        </p>
      </div>

      <div id="office-draft-settings" style={card}>
        <DraftSettings
          pickClock={readPickClock(admin.league?.settings)}
          cinematicRounds={admin.league?.settings?.cinematicRounds ?? 3}
          order={admin.league?.lottery_order ?? null}
          managers={admin.managers}
          canChange={admin.canResize}
          busy={busy}
          onSave={(changes) => void saveSettings(changes, "draft settings")}
          onOrder={(slots) => void saveOrder(slots)}
        />
      </div>

      <div id="office-dues" style={card}>
        <h6 style={{ margin: "0 0 4px", color: "var(--accent-text)" }}>Dues</h6>
        <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 14px" }}>
          A line at the top of the Matchup screen, seen only by the people who have
          not paid. Say the amount and where to send it, in your words.{" "}
          <strong style={{ color: "var(--text-2)" }}>
            An empty box turns it off for everybody.
          </strong>{" "}
          So does marking everyone paid.
        </p>

        <div style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 240px", minWidth: 0 }}>
            <label
              htmlFor="duesNote"
              style={{ display: "block", fontSize: 10, letterSpacing: ".2em", color: "var(--text-dim)", marginBottom: 6 }}
            >
              WHAT TO SAY
            </label>
            <input
              id="duesNote"
              type="text"
              value={duesNote}
              maxLength={200}
              placeholder="$50 to @conner on Venmo by 1 September."
              onChange={(e) => setDuesNote(e.target.value)}
              style={{ ...numberField, width: "100%", boxSizing: "border-box", minHeight: 40 }}
            />
          </div>
          <button onClick={() => void saveDuesNote()} disabled={busy} style={{ ...action(!busy), minHeight: 40 }}>
            Save
          </button>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 10,
            flexWrap: "wrap",
            margin: "16px 0 10px",
          }}
        >
          <span style={{ fontSize: 10, letterSpacing: ".2em", color: "var(--text-dim)" }}>
            WHO HAS PAID
          </span>
          <span style={{ fontSize: 11.5, color: owing === 0 ? "var(--good)" : "var(--warn)" }}>
            {owing === 0
              ? "Everybody is square."
              : owing === 1
                ? "1 franchise still owes."
                : `${owing} franchises still owe.`}
          </span>
        </div>

        {/* minmax(0,1fr) rather than a bare auto column: an implicit grid track
            will not go below its content's min-content width, so at 320px the
            twelve rows pushed the whole page sideways rather than letting the
            franchise name ellipsis do its job. */}
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 6 }}>
          {admin.managers.map((m) => (
            <div
              key={m.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                minWidth: 0,
                padding: "8px 10px",
                border: "1px solid rgb(var(--accent-rgb) / .18)",
                borderRadius: "var(--radius-sm)",
                background: m.duesPaid ? "transparent" : "rgb(var(--warn-rgb) / .08)",
              }}
            >
              <span style={{ fontSize: 10, letterSpacing: ".16em", color: "var(--text-dim)", flex: "0 0 auto" }}>
                {m.slot}
              </span>
              <span
                style={{
                  fontSize: 13,
                  color: "var(--text-2)",
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {m.franchise}
              </span>
              <button
                onClick={() => void settleDues(m.id, !m.duesPaid)}
                disabled={busy}
                aria-label={`${m.franchise}: mark ${m.duesPaid ? "unpaid" : "paid"}`}
                style={{
                  ...action(!busy),
                  minHeight: 34,
                  padding: "6px 10px",
                  flex: "0 0 auto",
                  color: m.duesPaid ? "var(--good)" : "var(--text-dim)",
                  borderColor: m.duesPaid
                    ? "rgb(var(--good-rgb) / .5)"
                    : "rgb(var(--accent-rgb) / .3)",
                }}
              >
                {m.duesPaid ? "Paid" : "Owes"}
              </button>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
          <button
            onClick={() => void settleDues(null, true)}
            disabled={busy || owing === 0}
            style={{ ...action(!busy && owing > 0), minHeight: 40 }}
          >
            Everybody has paid
          </button>
          <button
            onClick={() => void settleDues(null, false)}
            disabled={busy}
            style={{ ...action(!busy), minHeight: 40 }}
          >
            Start again
          </button>
        </div>
      </div>

      <div id="office-tab" style={card}>
        <h6 style={{ margin: "0 0 4px", color: "var(--accent-text)" }}>The fourth tab</h6>
        <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 14px" }}>
          The bottom bar has room for four on a phone, and the fourth is either
          the draft room or Moves.{" "}
          <strong style={{ color: "var(--text-2)" }}>Nothing moves it but this.</strong>{" "}
          Give the word when the draft is over; take it back next season. It
          changes for everybody at once.
        </p>

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button
            onClick={() => void setMovesTab(false)}
            disabled={busy || !movesTabOn}
            style={{ ...action(!busy && movesTabOn), minHeight: 40 }}
          >
            Draft room
          </button>
          <button
            onClick={() => void setMovesTab(true)}
            disabled={busy || movesTabOn}
            style={{ ...action(!busy && !movesTabOn), minHeight: 40 }}
          >
            Moves
          </button>
          <span style={{ fontSize: 11.5, color: "var(--text-dim)" }}>
            {movesTabOn ? "Showing Moves." : "Showing the draft room."}
          </span>
        </div>
      </div>

      <div id="office-rosters" style={card}>
        <RosterFix />
      </div>

      {season ? (
        <div id="office-next-season" style={card}>
          <NextSeason
            season={season.season}
            champion={season.champion}
            busy={busy}
            onRoll={() => void rollSeason()}
          />
        </div>
      ) : null}

      <div id="office-rules" style={card}>
        <SeasonRules
          tradeDeadlineWeek={
            admin.league?.settings?.tradeDeadlineWeek ??
            Math.max(1, (admin.league?.settings?.regularWeeks ?? 13) - 2)
          }
          waiverDays={admin.league?.settings?.waiverDays ?? 1}
          regularWeeks={admin.league?.settings?.regularWeeks ?? 13}
          busy={busy}
          onSave={(changes) => void saveSettings(changes as Record<string, number>, "season rules")}
        />
      </div>

      <div id="office-intro" style={card}>
        <IntroVideoSlot
          introVideo={admin.league?.settings?.introVideo ?? null}
          onSaved={() => void load()}
        />
      </div>

      <div id="office-schedule" style={card}>
        <h6 style={{ margin: "0 0 4px", color: "var(--accent-text)" }}>Season schedule</h6>
        <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 10px" }}>
          Everyone plays everyone once, then divisional rivals meet a second
          time. That decides the season length rather than the other way round:
          {" "}
          <strong style={{ color: "var(--accent-text)", fontWeight: 500 }}>
            {seasonWeeks} weeks
          </strong>{" "}
          for {admin.managers.length} franchises. Build it once the divisions
          are settled — it cannot be rebuilt after a week has been played,
          because that would discard results that already stand.
        </p>
        <p style={{ fontSize: 11.5, color: "var(--text-dim)", lineHeight: 1.6, margin: "0 0 14px" }}>
          {seasonWeeks > 15
            ? "That is longer than an NFL regular season leaves room for once you add playoffs — consider fewer franchises, or divisional rivals once."
            : "That leaves room for playoffs inside an 18-week NFL season."}
        </p>
        <button onClick={buildSchedule} disabled={busy} style={action(!busy)}>
          Build schedule
        </button>
      </div>

      <div id="office-week" style={card}>
        <h6 style={{ margin: "0 0 4px", color: "var(--accent-text)" }}>The week</h6>
        {admin.season?.week == null && admin.season?.postseason?.phase === "draw" ? (
          <>
            <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 14px" }}>
              The regular season is over and the playoff bracket hasn&apos;t been drawn yet.
              Drawing it seeds the field from the final standings and sets the first round.
            </p>
            <button onClick={advanceWeek} disabled={busy} style={action(!busy)}>
              Draw the playoffs
            </button>
          </>
        ) : admin.season?.week == null ? (
          <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: 0 }}>
            Every week on the schedule has been settled. Build a schedule, or roll
            the league into next season below.
          </p>
        ) : (
          <>
            <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 10px" }}>
              The league is on{" "}
              <strong style={{ color: "var(--accent-text)", fontWeight: 500 }}>
                week {admin.season.week}
              </strong>
              {admin.season.settled > 0
                ? `, with ${admin.season.settled} ${admin.season.settled === 1 ? "week" : "weeks"} settled behind it.`
                : ", and nothing settled behind it yet."}{" "}
              Advancing locks it: every fixture takes the score its best-ball
              lineup has right now, the results stand, and the whole app moves
              to the next week — the matchup, the ticker and the gamecast all
              read the week off the fixtures rather than being told.
            </p>
            {admin.season.postseason && admin.season.postseason.phase !== "regular" ? (
              <Note tag="PLAYOFFS">
                {admin.season.postseason.phase === "last-regular"
                  ? "This is the last week of the regular season. Locking it seeds the playoff field from the final standings and draws the first round straight away."
                  : admin.season.postseason.phase === "final"
                    ? "This is the championship. Locking it crowns the champion and ends the season."
                    : `This is the ${admin.season.postseason.round?.toLowerCase()}. Locking it draws the next round straight away, best seed left against the lowest.`}
              </Note>
            ) : null}
            <p style={{ fontSize: 11.5, color: "var(--text-dim)", lineHeight: 1.6, margin: "0 0 14px" }}>
              {admin.season.scored === 0
                ? "Nobody has been scored in this week yet, so there is nothing to lock in. Pull the scores first."
                : `A settled week is never recomputed, so a trade later cannot change who won it. ` +
                  `${admin.season.openFixtures} ${admin.season.openFixtures === 1 ? "fixture" : "fixtures"} would close, ` +
                  `and everybody's recap of week ${admin.season.week} plays the next time they open the app.`}
            </p>
            <button
              onClick={advanceWeek}
              disabled={busy || admin.season.scored === 0}
              style={action(!busy && admin.season.scored > 0)}
            >
              {`Lock week ${admin.season.week} and advance`}
            </button>
          </>
        )}
      </div>

      {admin.injuries ? <InjuryDesk data={admin.injuries} onChanged={load} /> : null}

      <ReportDesk week={admin.season?.week ?? null} onPublished={() => void load()} />
      <DraftBoardDesk week={admin.season?.week ?? null} onPublished={() => void load()} />

      <div id="office-franchises" style={card}>
        <h6 style={{ margin: "0 0 4px", color: "var(--accent-text)" }}>Franchises and divisions</h6>
        <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 10px" }}>
          {divisions.join(" and ")} — {perDivision.join(" and ")} franchises.
          Moving a franchise takes effect when you rebuild the schedule, and is
          refused once a week has been played. Clearing a PIN does not set a new
          one — the manager chooses theirs at sign-in, so nobody can sign in as
          their team. Letting somebody go is the other thing: it hands the
          franchise back without removing it from the league.
        </p>

        {admin.managers.map((m) => (
          <div
            key={m.id}
            role="group"
            // Twelve rows of the same four controls. Without a label on each,
            // neither a screen reader nor anything else driving the page can
            // say which franchise a button belongs to.
            aria-label={m.franchise}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              // Four controls and two labels do not fit a phone on one line,
              // and every one of them is fixed-width, so without this the row
              // simply runs off the side. Only visible for a franchise that
              // has been claimed, which is why it survived the mobile pass.
              flexWrap: "wrap",
              rowGap: 6,
              padding: "9px 0",
              borderTop: "1px solid rgb(var(--accent-rgb) / .12)",
            }}
          >
            <span style={{ fontSize: 10, color: "var(--text-dim)", width: 44, flex: "0 0 auto" }}>
              {m.slot}
            </span>
            {/* A floor, not just a share. The row wraps, and with a bare
                flex: 1 the name took whatever the fixed-width controls left —
                at 320px that was four pixels and a franchise spelled downwards.
                Given a basis, it pushes the division buttons onto the next
                line instead and keeps the name readable. */}
            <span style={{ fontFamily: "var(--font-heading)", fontSize: 14, minWidth: 0, flex: "1 1 140px" }}>
              {m.franchise}
              {m.isCommissioner ? (
                <span style={{ fontSize: 10, letterSpacing: ".14em", color: "var(--accent-link)", marginLeft: 8 }}>
                  COMMISSIONER
                </span>
              ) : null}
            </span>
            <div style={{ display: "flex", gap: 3, flex: "0 0 auto" }}>
              {divisions.map((d) => (
                <button
                  key={d}
                  onClick={() => moveDivision(m, d)}
                  disabled={busy || m.division === d}
                  style={{
                    padding: "3px 8px",
                    fontSize: 10,
                    letterSpacing: ".12em",
                    border: `1px solid ${m.division === d ? "rgb(var(--accent-bright-rgb) / .6)" : "rgb(var(--accent-rgb) / .22)"}`,
                    background: m.division === d ? "rgb(var(--accent-rgb) / .26)" : "transparent",
                    color: m.division === d ? "var(--text)" : "var(--text-dim)",
                    borderRadius: "var(--radius-sm)",
                    fontFamily: "inherit",
                    cursor: busy || m.division === d ? "default" : "pointer",
                  }}
                >
                  {d.toUpperCase()}
                </button>
              ))}
            </div>

            <span
              style={{
                fontSize: 10,
                letterSpacing: ".14em",
                padding: "2px 7px",
                borderRadius: 2,
                flex: "0 0 auto",
                border: `1px solid ${m.claimed ? "rgb(var(--good-rgb) / .5)" : "rgb(var(--accent-rgb) / .35)"}`,
                color: m.claimed ? "var(--good)" : "var(--text-muted)",
              }}
            >
              {m.claimed ? m.name : "OPEN"}
            </span>
            {m.claimed ? (
              <button onClick={() => clearPin(m)} disabled={busy} style={{ ...action(!busy), padding: "5px 10px", fontSize: 10 }}>
                Clear PIN
              </button>
            ) : (
              <button onClick={() => issueCode(m)} disabled={busy} style={{ ...action(!busy), padding: "5px 10px", fontSize: 10 }}>
                Claim code
              </button>
            )}
            {m.claimed && !m.isCommissioner ? (
              <button
                onClick={() => setReleasing(m)}
                disabled={busy}
                style={{
                  ...action(!busy),
                  padding: "5px 10px",
                  fontSize: 10,
                  border: "1px solid rgb(var(--bad-rgb) / .4)",
                  color: "var(--bad)",
                }}
              >
                Let go
              </button>
            ) : null}
          </div>
        ))}
      </div>

      <div
        style={{
          ...card,
          border: "1px solid rgb(var(--bad-rgb) / .26)",
          background: "rgb(var(--danger-ground-rgb) / .3)",
        }}
      >
        <h6 style={{ margin: "0 0 4px", color: "var(--bad-text)" }}>Reset the league</h6>
        <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 10px" }}>
          Puts the league back to the day it was created. Every roster, the
          draft, the schedule and every result, live scores, trades, waiver
          claims, draft queues and pick-&rsquo;em picks are removed, and the
          board is redrawn empty.
        </p>
        <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 10px" }}>
          The league itself stays: the franchises and their names, the
          divisions, these settings, the draft date, and the PINs people have
          already chosen &mdash; so nobody has to sign up again over a mistake
          in week three. The rosters are saved to the league&rsquo;s backups
          first, so they can be read back out with the service key.
        </p>
        <p style={{ fontSize: 11.5, color: "var(--text-dim)", lineHeight: 1.6, margin: "0 0 14px" }}>
          Unlike the draft reset, this is not refused once weeks have been
          played. That is what it is for. You will need to build the schedule
          again afterwards.
        </p>

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 9,
            fontSize: 12,
            color: "var(--text-muted)",
            lineHeight: 1.55,
            margin: "0 0 16px",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={releaseFranchises}
            onChange={(e) => setReleaseFranchises(e.target.checked)}
            style={{ marginTop: 2, accentColor: "var(--bad)" }}
          />
          <span>
            Also release the franchises &mdash; PINs cleared and sign-ins
            broken, so they are open for new managers to claim. Yours is left
            alone; clearing it would lock you out of this page.
          </span>
        </label>

        <button
          onClick={() => setConfirmingReset(true)}
          disabled={busy}
          style={{
            padding: "8px 14px",
            border: "1px solid rgb(var(--bad-rgb) / .5)",
            background: "transparent",
            color: "var(--bad-text)",
            borderRadius: "var(--radius-sm)",
            font: "inherit",
            fontSize: 12,
            letterSpacing: ".1em",
            textTransform: "uppercase",
            cursor: busy ? "default" : "pointer",
            opacity: busy ? 0.45 : 1,
          }}
        >
          Reset the league
        </button>
      </div>

      <ConfirmDialog
        open={releasing != null}
        title={`Let ${releasing?.name ?? "this manager"} go?`}
        eyebrow="THE FRANCHISE STAYS"
        confirmLabel="Let them go"
        busy={busy}
        onCancel={() => setReleasing(null)}
        onConfirm={() => {
          const manager = releasing;
          setReleasing(null);
          if (manager) void release(manager);
        }}
      >
        <p style={{ fontSize: 13, lineHeight: 1.75, color: "var(--text-muted)", margin: "0 0 10px" }}>
          {releasing?.franchise} stays in the league exactly as it is — same
          name, same roster, same fixtures, same place in the draft. Only{" "}
          {releasing?.name ?? "the manager"} goes.
        </p>
        <p style={{ fontSize: 12, lineHeight: 1.7, color: "var(--text-dim)", margin: 0 }}>
          Their PIN and sign-in are cleared, so a browser they left open stops
          being that team at once. The seat is then open for somebody new to
          claim at sign-in, and they inherit the roster.
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmingReset}
        title="Reset the league?"
        confirmLabel="Reset the league"
        confirmWord={admin.league?.name ?? "reset"}
        busy={busy}
        onCancel={() => setConfirmingReset(false)}
        onConfirm={() => {
          setConfirmingReset(false);
          void resetLeague();
        }}
      >
        <p style={{ fontSize: 13, lineHeight: 1.75, color: "var(--text-muted)", margin: "0 0 10px" }}>
          Everything that has happened in {admin.league?.name ?? "the league"} is
          removed: rosters, the draft, the schedule and any results already in
          it, scores, trades, claims and pick-&rsquo;em.
        </p>
        <p style={{ fontSize: 12, lineHeight: 1.7, color: "var(--text-dim)", margin: 0 }}>
          {releaseFranchises
            ? "The franchises are released too — every PIN but yours is cleared, and they are open to claim again."
            : "The franchises, their names and everyone's PIN are kept."}{" "}
          The rosters are saved to backups first.
        </p>
      </ConfirmDialog>
    </div>
  );
}

/**
 * A way down the page that is not scrolling.
 *
 * The office is eight phone screens long, because it is nine unrelated jobs
 * that happen to belong to the same person: the league's size, draft night,
 * the rules, next season. Nobody arrives here wanting all nine — they arrive
 * wanting one, and the way to it was a thumb and about four flicks.
 *
 * A row of chips rather than a fold on each card. Folding would hide the one
 * thing a commissioner opened the page for behind a title they have to read
 * first, and it changes what the page looks like for somebody who already
 * knows their way around it. This adds a way in and takes nothing away.
 */
function OfficeMenu() {
  // Where the nav bar ends, so the rail can sit directly under it.
  const top = useNavHeight();

  const places: [string, string][] = [
    ["office-size", "Size"],
    ["office-draft-day", "Draft day"],
    ["office-draft-settings", "Draft settings"],
    ["office-dues", "Dues"],
    ["office-tab", "Fourth tab"],
    ["office-rosters", "Rosters"],
    ["office-schedule", "Schedule"],
    ["office-week", "The week"],
    ["office-report", "The report"],
    ["office-franchises", "Franchises"],
    ["office-rules", "Rules"],
    ["office-intro", "Intro film"],
    ["office-next-season", "Next season"],
  ];

  return (
    <div
      // A rail rather than a wrap: nine chips over three lines is a menu that
      // costs half a screen to save four flicks of a thumb.
      //
      // And it follows. This page is eight screens tall, and a menu that only
      // exists at the top of it is a menu you scroll back up to use — which is
      // most of what it was meant to save.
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

/**
 * The claim code just issued, for the commissioner to pass on.
 *
 * Shown once: the database keeps only a keyed hash, so there is no reading it
 * back later — a lost code is replaced with a new one from the franchise row.
 */
function IssuedCode({
  issued,
  onDone,
}: {
  issued: { franchise: string; code: string; expiresAt: string | null };
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const until = issued.expiresAt
    ? new Date(issued.expiresAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
    : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(issued.code);
      setCopied(true);
    } catch {
      // Some browsers refuse the clipboard; the code is selectable on screen.
      setCopied(false);
    }
  }

  return (
    <div
      role="status"
      style={{
        ...card,
        borderColor: "rgb(var(--good-rgb) / .45)",
        display: "flex",
        gap: 14,
        alignItems: "center",
        flexWrap: "wrap",
      }}
    >
      <div style={{ flex: "1 1 220px", minWidth: 0 }}>
        <div style={{ fontSize: 10, letterSpacing: ".2em", color: "var(--text-dim)", marginBottom: 4 }}>
          CLAIM CODE · {issued.franchise.toUpperCase()}
        </div>
        <div
          style={{
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: 22,
            letterSpacing: ".12em",
            color: "var(--text)",
            userSelect: "all",
          }}
        >
          {issued.code}
        </div>
        <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 4, lineHeight: 1.5 }}>
          Send it to the manager privately. It works once{until ? `, until ${until}` : ""}, and only for{" "}
          {issued.franchise}. It will not be shown again.
        </div>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={copy} style={{ ...action(true), padding: "6px 12px", fontSize: 11 }}>
          {copied ? "Copied" : "Copy"}
        </button>
        <button onClick={onDone} style={{ ...action(true), padding: "6px 12px", fontSize: 11 }}>
          Done
        </button>
      </div>
    </div>
  );
}
