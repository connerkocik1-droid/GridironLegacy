import { movesShut } from "@/lib/playoff-mode";
import { currentManager } from "@/lib/session";
import Nav from "@/components/Nav";
import MovesClosed from "@/components/MovesClosed";
import TradesView from "@/components/TradesView";

export const metadata = { title: "Trades · Pylon Fantasy" };

export default async function TradeBuilderPage() {
  const shut = await movesShut("trades", (await currentManager())?.league_id);

  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/trade-builder" />
      {shut ? <MovesClosed what="trades" /> : <TradesView />}
    </div>
  );
}
