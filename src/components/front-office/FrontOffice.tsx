"use client";

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { AppView, Note, btnStyle, ink, tint } from "@/components/RowList";
import type { OffseasonStep } from "@/lib/front-office/worker-protocol";
import { call, clearError, useFrontOffice } from "./client";
import CapTab from "./CapTab";
import DraftTab from "./DraftTab";
import FreeAgencyTab from "./FreeAgencyTab";
import HomeTab from "./HomeTab";
import LeagueTab from "./LeagueTab";
import NewGame from "./NewGame";
import RosterTab from "./RosterTab";
import SavesTab from "./SavesTab";
import TradesTab from "./TradesTab";

export type FrontOfficeTab = "home" | "roster" | "cap" | "freeAgency" | "trades" | "draft" | "league" | "saves";

const TABS: Array<{ id: FrontOfficeTab; label: string; href: string }> = [
  { id: "home", label: "Home", href: "/front-office" },
  { id: "roster", label: "Roster", href: "/front-office/roster" },
  { id: "cap", label: "Cap", href: "/front-office/cap" },
  { id: "freeAgency", label: "Free agency", href: "/front-office/free-agency" },
  { id: "trades", label: "Trades", href: "/front-office/trades" },
  { id: "draft", label: "Draft", href: "/front-office/draft" },
  { id: "league", label: "League", href: "/front-office/league" },
  { id: "saves", label: "Saves", href: "/front-office/saves" },
];

const bar: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "8px 9px",
  marginBottom: 10,
  borderRadius: 6,
  background: `linear-gradient(160deg,${tint(10)},${ink(2)})`,
  border: `1px solid ${ink(9)}`,
  flexWrap: "wrap",
};

/**
 * Front Office: the GM game's frame. A strip of its own eight screens, the
 * open save and the sim controls, then the screen itself. With no league
 * open, every screen but Saves shows the new-game setup.
 */
export default function FrontOffice({ tab }: { tab: FrontOfficeTab }) {
  const fo = useFrontOffice();
  const open = !!fo.meta;

  let body: ReactNode;
  if (!fo.ready) body = <div style={{ padding: "18px 4px", color: "var(--ap-n500)", fontSize: 12 }}>Starting the game engine…</div>;
  else if (tab === "saves") body = <SavesTab />;
  else if (!open) body = <NewGame />;
  else if (tab === "roster") body = <RosterTab />;
  else if (tab === "cap") body = <CapTab />;
  else if (tab === "freeAgency") body = <FreeAgencyTab />;
  else if (tab === "trades") body = <TradesTab />;
  else if (tab === "draft") body = <DraftTab />;
  else if (tab === "league") body = <LeagueTab />;
  else body = <HomeTab />;

  return (
    <AppView>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, margin: "4px 2px 8px" }}>
        <div style={{ fontSize: 22, fontWeight: 500, fontStyle: "italic", letterSpacing: "-.03em" }}>Front Office</div>
        <div style={{ fontSize: 10, letterSpacing: ".16em", color: "var(--ap-n500)", textTransform: "uppercase" }}>
          {fo.meta ? `${fo.meta.teamName} · ${fo.meta.label}` : "Run an NFL club"}
        </div>
      </div>

      <nav aria-label="Front Office" style={{ display: "flex", gap: 2, marginBottom: 10, borderBottom: `1px solid ${ink(8)}`, overflowX: "auto", whiteSpace: "nowrap" }}>
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === tab ? "page" : undefined}
            style={{
              fontSize: 12,
              padding: "8px 10px",
              textDecoration: "none",
              color: t.id === tab ? "var(--text)" : "var(--ap-n500)",
              boxShadow: t.id === tab ? "inset 0 -2px 0 var(--ap-accent)" : undefined,
            }}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {fo.error ? (
        <div onClick={clearError} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && clearError()}>
          <Note tag="ERROR" tone="warn">{fo.error} (tap to dismiss)</Note>
        </div>
      ) : null}

      {open && tab !== "saves" ? <SimBar /> : null}
      {body}
    </AppView>
  );
}

function SimBar() {
  const fo = useFrontOffice();
  const m = fo.meta!;
  const busy = !!fo.busy;
  const sim = (to: "week" | "playoffs" | "season") => { void call("sim", { to }).catch(() => {}); };
  const step = (to: OffseasonStep) => { void call("step", { to }).catch(() => {}); };
  const btn = (label: string, onClick: () => void, primary = false, quiet = false) => (
    <button type="button" className="gl-press" disabled={busy} style={btnStyle(primary, quiet ? "quiet" : undefined, busy)} onClick={onClick}>
      {label}
    </button>
  );

  let controls: ReactNode;
  if (m.phase !== "offseason") {
    controls = (
      <>
        {btn(m.phase === "playoffs" ? "PLAY ROUND" : "SIM WEEK", () => sim("week"), true)}
        {m.phase === "regular" ? btn("TO PLAYOFFS", () => sim("playoffs")) : null}
        {btn("TO SEASON END", () => sim("season"), false, true)}
      </>
    );
  } else if (!m.stage) {
    controls = (
      <>
        {btn(`START THE ${m.season + 1} LEAGUE YEAR →`, () => step("league-year"), true)}
        {btn(`SKIP TO ${m.season + 1} WEEK 1`, () => { void call("offseason").catch(() => {}); }, false, true)}
      </>
    );
  } else if (m.stage === "re-sign") {
    controls = (
      <>
        {btn("OPEN FREE AGENCY →", () => step("free-agency"), true)}
        {btn("LET THE STAFF RE-SIGN", () => { void call("staffResign").catch(() => {}); }, false, true)}
      </>
    );
  } else if (m.stage === "free-agency") {
    controls = (
      <>
        {btn("NEXT ROUND →", () => step("next-round"), true)}
        {btn("FINISH AND DRAFT", () => step("draft"), false, true)}
      </>
    );
  } else if (m.stage === "draft") {
    const d = m.draft;
    const simDraft = (until: "user" | "next" | "end") => { void call("simDraft", { until }).catch(() => {}); };
    controls = !d || d.done ? (
      <>
        {btn("TO CAMP →", () => step("camp"), true)}
      </>
    ) : d.mine ? (
      <>
        <Link href="/front-office/draft" style={{ ...btnStyle(true, undefined, busy), textDecoration: "none" }}>YOU&apos;RE ON THE CLOCK →</Link>
        {btn("LET THE STAFF PICK", () => simDraft("next"), false, true)}
      </>
    ) : (
      <>
        {btn("SIM TO MY PICK", () => simDraft("user"), true)}
        {btn("SIM THE DRAFT", () => simDraft("end"), false, true)}
      </>
    );
  } else {
    controls = btn(`START WEEK 1 →`, () => step("week-1"), true);
  }

  return (
    <div style={bar}>
      <div style={{ flex: "1 1 140px", minWidth: 0 }}>
        <div style={{ fontSize: 10, letterSpacing: ".16em", color: "var(--ap-a300)" }}>{m.team} · {m.record}</div>
        <div style={{ fontSize: 13, marginTop: 2 }}>{busy ? fo.busy : m.label}</div>
      </div>
      {controls}
    </div>
  );
}
