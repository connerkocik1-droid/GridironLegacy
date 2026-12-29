"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { AppTab } from "@/lib/app-tabs";
import { subTabFor } from "@/lib/app-tabs";
import { blip } from "@/lib/retro";

/**
 * The tab's own views, as one segmented control in the header row: Matchup,
 * Roster and Playoffs on Home, and so on. In the header rather than under it,
 * so a screen keeps the height. Styled in globals.css (.py-seg), which also
 * narrows it on the smallest phones.
 */
export default function SubTabBar({ tab }: { tab: AppTab }) {
  const pathname = usePathname() ?? "";
  const active = subTabFor(tab, pathname);
  if (!tab.subtabs.length) return null;

  return (
    <div className="gl-subtabs py-seg" role="tablist" aria-label={tab.label}>
      {tab.subtabs.map((sub) => {
        const on = active?.href === sub.href;
        return (
          <Link key={sub.href} href={sub.href} role="tab" aria-selected={on} onClick={on ? undefined : blip}>
            <span>{sub.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
