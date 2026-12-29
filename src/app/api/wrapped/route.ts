import { wrappedSeason } from "@/lib/season-wrapped-data";
import { currentManager } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Whether Season Wrapped is open yet, for the menu row that leads to it. */
export async function GET() {
  const manager = await currentManager();
  if (!manager) return Response.json({ error: "Not signed in" }, { status: 401 });
  return Response.json({ season: await wrappedSeason(manager.league_id) });
}
