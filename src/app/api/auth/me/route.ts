import { currentManager, leagueFacts } from "@/lib/session";
import { playoffModeOn } from "@/lib/playoff-mode";
import { isConfigured, serverClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * Who is signed in, if anyone. Used by the header and route guards.
 *
 * Goes through currentManager for the same reason the front door does: a
 * session with no franchise in this league is somebody who is not signed in,
 * however valid their cookie, and every guard built on this answer needs to be
 * told so rather than shown a header for a team that is not theirs.
 */
export async function GET() {
  if (!isConfigured()) return Response.json({ manager: null, configured: false, movesTab: false, duesNote: null });

  const manager = await currentManager();
  if (!manager) return Response.json({ manager: null, configured: true, movesTab: false, duesNote: null });

  const db = await serverClient();

  // Being here is itself worth recording. This route already runs on every
  // page load, on coming back to the tab, and on the network returning, which
  // is as good a definition of "using the app" as anything the client could
  // invent — and it is a function rather than a policy, so the only row it
  // can ever touch is this manager's own.
  //
  // Awaited, and that is the whole of it: a PostgREST builder is a lazy
  // thenable, so the request is not made until something subscribes to it.
  // `void db.rpc(...)` builds the call and throws it away — which is what this
  // did, and why every dot in the league was grey. Nothing failed; nothing was
  // ever sent.
  const stamped = await db.rpc("touch_presence");
  if (stamped.error) console.warn("[auth/me] presence not stamped", stamped.error.message);

  // Their own crest comes along, so the button in the corner has something to
  // draw without a second round trip. Everyone else's is fetched only by the
  // pages that draw the whole league.
  const { data: logo } = await db
    .from("team_logos")
    .select("image")
    .eq("manager_id", manager.id)
    .maybeSingle();

  // One read of the league's settings for all three answers below.
  const [{ movesTab, duesNote, scoring }, playoffs] = await Promise.all([
    leagueFacts(manager.league_id),
    playoffModeOn(manager.league_id),
  ]);

  return Response.json({
    manager: { ...manager, logo: logo?.image ?? null },
    configured: true,
    // Whether the league has handed the fourth tab over to the transactions.
    // The layout already answers this from the server so the first frame is
    // right; this is what makes the tab change over for eleven managers who are
    // sitting in the app when the commissioner gives the command, rather than at
    // each of their next reloads.
    movesTab,
    // What the league says about dues, if it says anything. The manager's own
    // dues_paid rides along on the manager itself, so the band on the home
    // page needs nothing else to decide whether it is for this person.
    duesNote,
    // The reception rule, so the screens that project in the browser project
    // in the league's own format.
    scoring,
    // Whether the league is in its playoffs, for the same reason as movesTab:
    // the app changes shape for everybody already in it when the bracket is
    // drawn, not at each of their next reloads.
    playoffs,
  });
}
