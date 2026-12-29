import { redirect } from "next/navigation";
import { playoffModeOn } from "@/lib/playoff-mode";
import { currentManager } from "@/lib/session";
import Nav from "@/components/Nav";
import TradesView from "@/components/TradesView";

export const metadata = { title: "Trades · Pylon Fantasy" };

export default async function TradeBuilderPage() {
  // Trades are closed for the playoffs; Standings says so.
  if (await playoffModeOn((await currentManager())?.league_id)) redirect("/standings");

  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/trade-builder" />
      <TradesView />
    </div>
  );
}
