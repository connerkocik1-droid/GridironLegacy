import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import PlayoffsView from "@/components/PlayoffsView";
import WeekRecap from "@/components/WeekRecap";
import { playoffModeOn } from "@/lib/playoff-mode";
import { currentManager } from "@/lib/session";

export const metadata = { title: "Playoffs · Pylon Fantasy" };

/** The League → Playoffs, there only in the playoffs, and where the app opens while it is. */
export default async function PlayoffsPage() {
  const manager = await currentManager();
  if (manager && !(await playoffModeOn(manager.league_id))) redirect("/standings");

  return (
    <div style={{ minHeight: "var(--screen)" }}>
      {/* Where the app opens, so where the week's recap plays: see /lineup. */}
      <WeekRecap />
      <Nav current="/playoffs" />
      <PlayoffsView />
    </div>
  );
}
