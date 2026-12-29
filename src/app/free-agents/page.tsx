import { redirect } from "next/navigation";
import { playoffModeOn } from "@/lib/playoff-mode";
import { currentManager } from "@/lib/session";
import Nav from "@/components/Nav";
import FreeAgencyView from "@/components/FreeAgencyView";

export const metadata = { title: "Free Agency · Pylon Fantasy" };

export default async function FreeAgentsPage() {
  // Nobody signs or drops anyone from the bracket being drawn until the cut
  // period; Standings, which says so, is where that tab opens instead.
  if (await playoffModeOn((await currentManager())?.league_id)) redirect("/standings");

  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/free-agents" />
      <FreeAgencyView />
    </div>
  );
}
