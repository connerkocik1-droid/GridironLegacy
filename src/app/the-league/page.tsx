import { redirect } from "next/navigation";
import { playoffModeOn } from "@/lib/playoff-mode";
import { currentManager } from "@/lib/session";
import Nav from "@/components/Nav";
import AroundLeagueView from "@/components/AroundLeagueView";

export const metadata = { title: "Around the League · Pylon Fantasy" };

export default async function AroundLeaguePage() {
  // In the playoffs the bracket is the league.
  if (await playoffModeOn((await currentManager())?.league_id)) redirect("/playoffs");

  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/the-league" />
      <AroundLeagueView />
    </div>
  );
}
