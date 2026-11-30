import type { SupabaseClient } from "@supabase/supabase-js";
import { rank, type Team } from "./power";
import { seasonPointsFor } from "./points-for";

/**
 * The league's power rank, best team first — what seeding() uses, past the
 * division winners, to fill the field and order everyone outside it.
 *
 * Computed here rather than in SQL, the same way injury-sync.ts hands the
 * database an already-decided report instead of making it recompute one.
 */
export async function playoffPowerOrder(db: SupabaseClient, leagueId: string): Promise<string[]> {
  const [{ data: standings }, scoredFor] = await Promise.all([
    db.rpc("standings", { p_league_id: leagueId }),
    seasonPointsFor(db, leagueId),
  ]);

  interface Row {
    manager_id: string;
    wins: number;
    losses: number;
    ties: number;
    points_for: number;
  }

  const teams: Team[] = ((standings ?? []) as Row[]).map((r) => ({
    id: r.manager_id,
    wins: r.wins,
    losses: r.losses,
    ties: r.ties,
    pointsFor: scoredFor.get(r.manager_id) ?? Number(r.points_for),
  }));

  return rank(teams).map((t) => t.id);
}
