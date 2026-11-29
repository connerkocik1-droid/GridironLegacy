"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Chips } from "./RowList";

/**
 * The Matchup tab's two views: this week's head to head, and the whole season.
 * The choice lives in the address (?view=season) so a link can open either.
 */
export default function MatchupSwitch() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const season = params.get("view") === "season";
  return (
    <Chips
      options={["This week", "Season"] as const}
      value={season ? "Season" : "This week"}
      onChange={(next) => router.replace(next === "Season" ? `${path}?view=season` : path, { scroll: false })}
      label="This week or the whole season"
    />
  );
}
