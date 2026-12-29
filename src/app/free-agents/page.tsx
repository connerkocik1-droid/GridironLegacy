import { movesShut } from "@/lib/playoff-mode";
import { currentManager } from "@/lib/session";
import Nav from "@/components/Nav";
import FreeAgencyView from "@/components/FreeAgencyView";
import MovesClosed from "@/components/MovesClosed";

export const metadata = { title: "Free Agency · Pylon Fantasy" };

export default async function FreeAgentsPage() {
  const shut = await movesShut("free agency", (await currentManager())?.league_id);

  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/free-agents" />
      {shut ? <MovesClosed what="free agency" /> : <FreeAgencyView />}
    </div>
  );
}
