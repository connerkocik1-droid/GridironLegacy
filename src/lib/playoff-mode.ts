import { isConfigured, serverClient } from "./supabase";

/**
 * Whether the league is in its playoffs, and so in playoff mode: the Playoffs
 * page is open, The League is only the four screens a game day needs, and
 * free agency, trades and Around the League are put away.
 *
 * On from the bracket being drawn, and on through the champion, so the last
 * thing the season shows is who won it and how everybody finished. Rolling
 * into the next season clears the bracket and turns it off.
 *
 * Read off the seeds themselves rather than a flag beside them, so it cannot
 * disagree with the bracket. A database that cannot be reached says no: the
 * ordinary app is the safer of the two to be wrongly in.
 */
export async function playoffModeOn(leagueId: string | null | undefined): Promise<boolean> {
  if (!isConfigured() || !leagueId) return false;
  try {
    const db = await serverClient();
    const { data: league } = await db.from("leagues").select("season").eq("id", leagueId).maybeSingle();
    if (league?.season == null) return false;
    const { count } = await db
      .from("playoff_seeds")
      .select("seed", { count: "exact", head: true })
      .eq("league_id", leagueId)
      .eq("season", league.season);
    return (count ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * Whether trades, or signings and drops, are shut right now, asked of the
 * database that would refuse them: trades until there is a champion, free
 * agency until the cut period. Playoff mode outlasts both, so it is only the
 * answer when the database cannot give one.
 */
export async function movesShut(what: "trades" | "free agency", leagueId: string | null | undefined): Promise<boolean> {
  if (!isConfigured() || !leagueId) return false;
  try {
    const db = await serverClient();
    const { data, error } = await db.rpc(what === "trades" ? "playoffs_running" : "free_agency_paused", { p_league_id: leagueId });
    if (!error && typeof data === "boolean") return data;
  } catch {
    // Fall through to the bracket.
  }
  return playoffModeOn(leagueId);
}
