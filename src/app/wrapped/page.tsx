import { Saira } from "next/font/google";
import { redirect } from "next/navigation";
import SeasonWrapped from "@/components/SeasonWrapped";
import { loadWrapped } from "@/lib/season-wrapped-data";
import { currentManager } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Season Wrapped · Pylon Fantasy" };

const saira = Saira({ subsets: ["latin"], axes: ["wdth"], display: "swap", variable: "--font-saira" });

/**
 * The manager's own season, told back to them. Shut until the title game is
 * final: before that this address is the front door, whoever types it.
 */
export default async function WrappedPage() {
  const manager = await currentManager();
  if (!manager) redirect("/");
  const wrapped = await loadWrapped(manager.league_id);
  if (!wrapped) redirect("/");

  return (
    <div className={saira.variable}>
      <SeasonWrapped season={wrapped.season} year={wrapped.year} people={wrapped.people} meId={manager.id} />
    </div>
  );
}
