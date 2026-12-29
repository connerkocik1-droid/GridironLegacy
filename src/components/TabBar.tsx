"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { appTabFor, tabsFor, type AppTab } from "@/lib/app-tabs";
import { useMe } from "@/lib/use-me";
import { usePlayoffMode } from "./PlayoffMode";
import { blip } from "@/lib/retro";
import { viceTear } from "@/lib/vice";

/**
 * The four doors, where a thumb can reach them. Which tab a page belongs to is
 * `appTabFor`, shared with the header, so the two never disagree.
 */
export default function TabBar({ signedIn }: { signedIn: boolean }) {
  const me = useMe();
  const pathname = usePathname() ?? "/";
  const playoffs = usePlayoffMode();

  // Nothing for a signed-out visitor, or a league with no database yet —
  // every destination behind the bar would only ask them to sign in.
  const showing = me.status === "checking" ? signedIn : me.status === "signed-in";

  useEffect(() => {
    if (!showing) return;
    document.documentElement.dataset.tabbar = "1";
    return () => {
      delete document.documentElement.dataset.tabbar;
    };
  }, [showing]);

  if (!showing) return null;

  const tabs = tabsFor(playoffs);
  const active = appTabFor(pathname, tabs);

  return (
    <nav
      className="gl-tabbar"
      aria-label="Main"
      data-panel="tab"
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 40,
        // `display` is set in globals.css, which knows the breakpoint.
        padding: "4px 8px env(safe-area-inset-bottom)",
        background: "linear-gradient(180deg,rgb(var(--bg-rgb) / .72),rgb(var(--bg-rgb) / .97) 40%)",
        backdropFilter: "blur(18px)",
        WebkitBackdropFilter: "blur(18px)",
      }}
    >
      {tabs.map((tab) => (
        <TabLink key={tab.id} tab={tab} active={active?.id === tab.id} />
      ))}
    </nav>
  );
}

const ICON: Record<AppTab["id"], string> = {
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  league: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3.5 5M17 6h3c0 3-1 5-3.5 5M12 14v4M8 20h8",
  manager: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  arcade:
    "M7.5 7h9a5 5 0 0 1 4.9 4l1 5a2.6 2.6 0 0 1-4.6 2.1L15.8 16H8.2l-2 2.1A2.6 2.6 0 0 1 1.6 16l1-5a5 5 0 0 1 4.9-4zM8 9.7v3.6M6.2 11.5h3.6M15.6 10.4h.01M17.6 12.6h.01",
};

function TabLink({ tab, active }: { tab: AppTab; active: boolean }) {
  return (
    <Link
      href={tab.href}
      onClick={
        active
          ? undefined
          : () => {
              blip();
              viceTear();
            }
      }
      aria-current={active ? "page" : undefined}
      className="gl-press"
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 50,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 2,
        textDecoration: "none",
        fontSize: 13,
        lineHeight: "16px",
        fontWeight: active ? 600 : 400,
        color: active ? "var(--ap-a500)" : "var(--ap-n300)",
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width="21"
        height="21"
        aria-hidden
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
        style={{ overflow: "visible", filter: active ? "drop-shadow(0 0 6px var(--ap-accent))" : undefined }}
      >
        <path d={ICON[tab.id]} />
      </svg>
      {tab.label}
    </Link>
  );
}
