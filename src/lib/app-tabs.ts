/**
 * The four doors, each with its own strip underneath. Shared between the
 * header, the desktop links and the phone's bottom bar so there is one map of
 * where things live.
 *
 * Ownership is by path prefix, longest claim wins, so a nested route like
 * `/player/x` still lights up the tab that owns it.
 */

export interface SubTab {
  label: string;
  href: string;
  /** Paths this sub-tab answers for, beyond its own href. */
  owns?: string[];
}

export interface AppTab {
  id: "home" | "league" | "manager" | "arcade";
  label: string;
  /** The sub-tab a bare tap on the tab bar lands on. */
  href: string;
  subtabs: SubTab[];
  /** Pages this tab answers for that hold no slot in its strip. */
  owns?: string[];
}

const HOME_OWNS = ["/games", "/game"];

export const APP_TABS: AppTab[] = [
  {
    id: "home",
    label: "Home",
    href: "/lineup",
    owns: HOME_OWNS,
    subtabs: [
      { label: "Matchup", href: "/lineup", owns: ["/lineup", "/matchup", "/matchups"] },
      { label: "Roster", href: "/my-team" },
      { label: "Standings", href: "/standings" },
    ],
  },
  {
    id: "league",
    label: "League",
    href: "/league-power",
    owns: ["/the-league", "/league", "/team", "/rules", "/pylon-report", "/news", "/player-news", "/chat"],
    subtabs: [
      { label: "Power", href: "/league-power" },
      { label: "Players", href: "/rankings", owns: ["/rankings", "/players", "/player"] },
      { label: "Draft", href: "/draft-class" },
      { label: "Order", href: "/draft-order" },
    ],
  },
  {
    id: "manager",
    label: "Manager",
    href: "/trade-builder",
    owns: ["/watchlist", "/activity"],
    subtabs: [
      { label: "Trades", href: "/trade-builder", owns: ["/trade-builder", "/trades"] },
      { label: "Free agency", href: "/free-agents" },
      { label: "Schedule", href: "/schedule" },
    ],
  },
  {
    id: "arcade",
    label: "Arcade",
    href: "/minigames",
    owns: ["/minigames", "/pickem", "/20-0", "/front-office", "/daily7", "/Daily7"],
    subtabs: [],
  },
];

/**
 * The same doors in the playoffs: the bracket takes the standings' place on
 * Home, and the table stays one tap away from it. Nothing else moves, so a
 * screen is always where it was.
 */
export const PLAYOFF_TABS: AppTab[] = APP_TABS.map((tab) =>
  tab.id === "home"
    ? {
        ...tab,
        href: "/playoffs",
        subtabs: tab.subtabs.map((s) =>
          s.href === "/standings" ? { label: "Playoffs", href: "/playoffs", owns: ["/playoffs", "/standings"] } : s,
        ),
      }
    : tab,
);

/** The doors as they are now. */
export const tabsFor = (playoffs: boolean): AppTab[] => (playoffs ? PLAYOFF_TABS : APP_TABS);

function owns(pathname: string, owned: string): boolean {
  return owned === "/" ? pathname === "/" : pathname === owned || pathname.startsWith(`${owned}/`);
}

/** Which app tab a path belongs to, by longest matching claim. Null for
 * pages outside the four doors (the draft room, the commissioner's own
 * pages) — those are reachable but light up no tab. */
export function appTabFor(pathname: string, tabs: AppTab[] = APP_TABS): AppTab | null {
  let best: { tab: AppTab; length: number } | null = null;
  for (const tab of tabs) {
    for (const claim of tab.owns ?? []) {
      if (owns(pathname, claim) && (!best || claim.length > best.length)) best = { tab, length: claim.length };
    }
    for (const sub of tab.subtabs) {
      const claims = [sub.href, ...(sub.owns ?? [])];
      for (const claim of claims) {
        if (owns(pathname, claim) && (!best || claim.length > best.length)) {
          best = { tab, length: claim.length };
        }
      }
    }
  }
  return best?.tab ?? null;
}

/** Which sub-tab of a tab a path belongs to, by the same longest-claim rule. */
export function subTabFor(tab: AppTab, pathname: string): SubTab | null {
  let best: { sub: SubTab; length: number } | null = null;
  for (const sub of tab.subtabs) {
    const claims = [sub.href, ...(sub.owns ?? [])];
    for (const claim of claims) {
      if (owns(pathname, claim) && (!best || claim.length > best.length)) {
        best = { sub, length: claim.length };
      }
    }
  }
  return best?.sub ?? null;
}
