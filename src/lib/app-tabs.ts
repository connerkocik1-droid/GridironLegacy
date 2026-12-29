/**
 * The three doors the redesigned app opens through, each with its own
 * sub-tab strip underneath. Shared between the desktop `Nav` and the
 * mobile `TabBar` so there is one map of "where things live" rather than
 * two that can drift apart.
 *
 * Ownership is by path prefix, the same "longest claim wins" rule the old
 * TabBar used for its fourth slot — so a nested route like `/player/x`
 * still lights up the tab that owns it.
 */

export interface SubTab {
  label: string;
  href: string;
  /** Paths this sub-tab answers for, beyond its own href. */
  owns?: string[];
}

export interface AppTab {
  id: "league" | "gm" | "rankings";
  label: string;
  /** The sub-tab a bare tap on the tab bar lands on. */
  href: string;
  subtabs: SubTab[];
}

export const APP_TABS: AppTab[] = [
  {
    id: "league",
    label: "The League",
    // The app opens on Matchup, and so does the tab.
    href: "/lineup",
    subtabs: [
      { label: "Roster", href: "/my-team" },
      { label: "Matchup", href: "/lineup", owns: ["/lineup", "/matchup", "/matchups"] },
      { label: "Schedule", href: "/schedule" },
      { label: "Around the League", href: "/the-league", owns: ["/the-league", "/league", "/team", "/chat", "/news", "/player-news", "/rules"] },
      { label: "Standings", href: "/standings" },
      { label: "GameCast", href: "/games", owns: ["/games", "/game"] },
    ],
  },
  {
    id: "gm",
    label: "General Manager",
    href: "/free-agents",
    subtabs: [
      { label: "Free Agency", href: "/free-agents" },
      { label: "Watchlist", href: "/watchlist" },
      { label: "Trades", href: "/trade-builder", owns: ["/trade-builder", "/trades"] },
      { label: "Transactions", href: "/activity" },
      { label: "Minigames", href: "/minigames", owns: ["/minigames", "/pickem", "/20-0", "/front-office", "/daily7", "/Daily7"] },
    ],
  },
  {
    id: "rankings",
    label: "Rankings",
    href: "/league-power",
    subtabs: [
      { label: "League Power", href: "/league-power" },
      { label: "Players", href: "/rankings", owns: ["/rankings", "/players", "/player"] },
    ],
  },
];

/**
 * The same doors in the playoffs. The League is only what a game day needs —
 * the bracket, your roster, your matchup and the games — and the rest of it
 * moves next door. Free Agency, Trades and Around the League are put away:
 * nobody signs or trades until the cut period, and the bracket is the league.
 */
export const PLAYOFF_TABS: AppTab[] = APP_TABS.map((tab) => {
  const from = (id: AppTab["id"], label: string) =>
    APP_TABS.find((t) => t.id === id)!.subtabs.find((s) => s.label === label)!;
  if (tab.id === "league") {
    return {
      ...tab,
      href: "/playoffs",
      subtabs: [{ label: "Playoffs", href: "/playoffs" }, from("league", "Roster"), from("league", "Matchup"), from("league", "GameCast")],
    };
  }
  if (tab.id === "gm") {
    return {
      ...tab,
      href: "/standings",
      subtabs: [
        { ...from("league", "Standings"), owns: ["/standings", "/team"] },
        from("league", "Schedule"),
        from("gm", "Watchlist"),
        from("gm", "Transactions"),
        from("gm", "Minigames"),
      ],
    };
  }
  return tab;
});

/** The doors as they are now. */
export const tabsFor = (playoffs: boolean): AppTab[] => (playoffs ? PLAYOFF_TABS : APP_TABS);

function owns(pathname: string, owned: string): boolean {
  return owned === "/" ? pathname === "/" : pathname === owned || pathname.startsWith(`${owned}/`);
}

/** Which app tab a path belongs to, by longest matching claim. Null for
 * pages outside the three doors (the draft room, the commissioner's own
 * pages) — those are reachable but light up no tab. */
export function appTabFor(pathname: string, tabs: AppTab[] = APP_TABS): AppTab | null {
  let best: { tab: AppTab; length: number } | null = null;
  for (const tab of tabs) {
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
