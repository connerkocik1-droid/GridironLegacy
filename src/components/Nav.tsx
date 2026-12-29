"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import CommissionerOnly from "./CommissionerOnly";
import NoticeBell from "./NoticeBell";
import ProfileMenu from "./ProfileMenu";
import HeaderMark from "./HeaderMark";
import { appTabFor, tabsFor } from "@/lib/app-tabs";
import { blip } from "@/lib/retro";
import { usePlayoffMode } from "./PlayoffMode";
import SubTabBar from "./SubTabBar";

// The four doors across the top on a desktop, and in the phone's bottom bar.
// The draft room and the commissioner's own pages hold no permanent slot: a few
// days a year, and one manager's. Active state comes from the URL (appTabFor).

const draftIcon = (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M4 9.5h16M9.5 9.5V20" />
  </svg>
);
const officeIcon = (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
  </svg>
);

// One row: the mark, the bell, this tab's views, and your crest.
const strip: React.CSSProperties = {
  position: "sticky",
  top: 0,
  zIndex: 20,
  background: "linear-gradient(180deg,rgb(var(--bg-rgb) / .94),rgb(var(--bg-rgb) / .82))",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
};

const card: React.CSSProperties = {
  maxWidth: 1100,
  margin: "0 auto",
  display: "flex",
  alignItems: "center",
  minHeight: 44,
};

const primaryLink = (active: boolean): React.CSSProperties => ({
  color: active ? "var(--text)" : "var(--ap-n500)",
  boxShadow: active ? "inset 0 -2px 0 var(--ap-accent), 0 9px 9px -8px rgba(255,138,61,.7)" : undefined,
  fontSize: 14,
  padding: "8px 8px",
  whiteSpace: "nowrap",
  flex: "0 0 auto",
  textDecoration: "none",
});

const quietLink: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 5,
  color: "var(--text-dim)",
  fontSize: 12,
  textDecoration: "none",
  whiteSpace: "nowrap",
  flex: "0 0 auto",
};

/** @deprecated Active state is read from the URL now (see `appTabFor`);
 * kept so none of this app's ~25 page-level `<Nav current="..." />` calls
 * need to change. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function Nav({ current }: { current?: string }) {
  const pathname = usePathname() ?? "/";
  const tabs = tabsFor(usePlayoffMode());
  const active = appTabFor(pathname, tabs);

  return (
    <div className="gl-nav" style={strip}>
     <div className="gl-navcard" style={card}>
      <HeaderMark />

      {/* Hidden on a phone, where the same four sit in a bar at the bottom
          within a thumb's reach. */}
      <div
        className="gl-navlinks"
        style={{ display: "flex", gap: 2, marginLeft: 10, flexWrap: "wrap", rowGap: 4 }}
      >
        {tabs.map((tab) => (
          <Link
            key={tab.id}
            href={tab.href}
            className="gl-navlink"
            aria-current={active?.id === tab.id ? "page" : undefined}
            onClick={active?.id === tab.id ? undefined : blip}
            style={primaryLink(active?.id === tab.id)}
          >
            {tab.label}
          </Link>
        ))}
        {/* The draft room and the commissioner's own pages, reachable but
            holding no slot of their own — a few days a year and one
            manager's, not a permanent destination. */}
        <Link href="/draft" className="gl-navlink" style={quietLink}>
          {draftIcon} Draft
        </Link>
        <CommissionerOnly>
          <Link href="/commissioner" className="gl-navlink" style={quietLink}>
            {officeIcon} Commissioner
          </Link>
        </CommissionerOnly>
      </div>

      <NoticeBell />
      {active ? <SubTabBar tab={active} /> : null}
      <ProfileMenu />
     </div>
    </div>
  );
}
