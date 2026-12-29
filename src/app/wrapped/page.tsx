import { redirect } from "next/navigation";
import SeasonWrapped from "@/components/SeasonWrapped";
import { loadWrapped } from "@/lib/season-wrapped-data";
import { currentManager } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Season Wrapped · Pylon Fantasy" };

/**
 * The manager's own season, told back to them. Shut until the title game is
 * final: before that this address is the front door, whoever types it.
 */
export default async function WrappedPage() {
  const manager = await currentManager();
  if (!manager) redirect("/");
  const wrapped = await loadWrapped(manager.league_id);
  if (!wrapped) redirect("/");

  return <SeasonWrapped season={wrapped.season} year={wrapped.year} people={wrapped.people} meId={manager.id} />;
}
