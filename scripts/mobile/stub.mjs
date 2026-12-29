/**
 * Just enough Supabase for the front door to let the audit in.
 *
 * The audit intercepts every /api/* call in the browser, but the home page
 * decides whether somebody is signed in on the SERVER, and that decision talks
 * to Supabase directly — so a browser interception cannot reach it. This
 * stands in: an auth endpoint that says yes, and the one PostgREST query
 * currentManager() makes.
 *
 * Nothing here is a test of Supabase. It exists so that the pages under
 * measurement render their signed-in layout instead of the sign-in page.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.STUB_PORT ?? 54321);
const LEAGUE_ID = process.env.LEAGUE_ID ?? "league-a";

const USER = {
  id: "auth-user-0",
  aud: "authenticated",
  role: "authenticated",
  email: "t01@pylon.local",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

const MANAGER = {
  id: "m0",
  slot: "T01",
  name: "Conner",
  franchise: "Steel Cartel",
  league_id: LEAGUE_ID,
  is_commissioner: true,
  ready: false,
};

// The audit drives this through /__state to move between signed-in, signed-out
// and signed-in-with-no-franchise without restarting anything.
let state = { authed: true, managerLeague: LEAGUE_ID };

createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  res.setHeader("content-type", "application/json");

  // .single() and .maybeSingle() are not client-side conveniences: supabase-js
  // asks PostgREST for an object with an Accept header, and PostgREST is what
  // unwraps the row. A stub that always answers with an array therefore hands
  // every one of those calls a one-element list, and `me.franchise` is
  // undefined in the fixture while being perfectly fine in production.
  //
  // That is the worst shape a fixture can have — it does not fail, it differs
  // — and it cost two pages: the roster crashed on an undefined franchise and
  // the audit measured the crash as a clean page. So the header is honoured
  // here, in the one place, rather than worked around in the routes.
  //
  // No rows means 406 with PGRST116, which is exactly what PostgREST sends and
  // what supabase-js turns into `data: null` for maybeSingle().
  const wantsObject = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
  const end = res.end.bind(res);
  res.end = (body) => {
    if (!wantsObject || typeof body !== "string") return end(body);
    let rows;
    try {
      rows = JSON.parse(body);
    } catch {
      return end(body);
    }
    if (!Array.isArray(rows)) return end(body);
    if (rows.length === 0) {
      res.statusCode = 406;
      return end(JSON.stringify({
        code: "PGRST116",
        details: "The result contains 0 rows",
        message: "JSON object requested, multiple (or no) rows returned",
      }));
    }
    return end(JSON.stringify(rows[0]));
  };

  if (url.pathname === "/__state") {
    let body = "";
    req.on("data", (c) => (body += c));
    return req.on("end", () => {
      state = { ...state, ...JSON.parse(body || "{}") };
      res.end(JSON.stringify({ ok: true, state }));
    });
  }

  if (url.pathname === "/auth/v1/user") {
    if (!req.headers.authorization || !state.authed) {
      res.statusCode = 401;
      return res.end(JSON.stringify({ message: "no token" }));
    }
    return res.end(JSON.stringify(USER));
  }

  if (url.pathname === "/rest/v1/managers") {
    const byAuth = url.searchParams.get("auth_user_id");
    const wantsLeague = url.searchParams.get("league_id");
    const byId = url.searchParams.get("id");

    // One franchise by id, which is how a page asks for somebody else's team.
    // Without this the two-row list below came back for a single-row query and
    // .maybeSingle() failed it — a 404 that said "no such franchise" about one
    // that was right there.
    if (byId) {
      const id = byId.replace(/^eq\./, "");
      const found = [MANAGER, { ...MANAGER, id: "m1", slot: "T02", name: "Alex",
        franchise: "Bay Area Brawlers" }].find((m) => m.id === id);
      if (!found) return res.end("[]");
      if (wantsLeague && wantsLeague !== `eq.${found.league_id}`) return res.end("[]");
      return res.end(JSON.stringify([found]));
    }

    // The league-wide franchise list the signed-out page asks for.
    if (!byAuth) {
      return res.end(
        JSON.stringify([
          {
            id: "m0", slot: "T01", name: "Open", franchise: "Steel Cartel",
            pin_hash: null, is_commissioner: true, division: "North",
          },
          {
            id: "m1", slot: "T02", name: "Open", franchise: "Bay Area Brawlers",
            pin_hash: null, is_commissioner: false, division: "South",
          },
        ]),
      );
    }

    if (state.managerLeague === null) return res.end("[]");
    // Scoped queries must not return a franchise from another league.
    if (wantsLeague && wantsLeague !== `eq.${state.managerLeague}`) return res.end("[]");
    return res.end(JSON.stringify([{ ...MANAGER, league_id: state.managerLeague }]));
  }

  if (url.pathname === "/rest/v1/leagues") {
    // settings.movesTab matters to the layout now: the bottom bar's fourth tab
    // is the draft room until the commissioner hands the slot over, and the
    // layout reads this row to decide which. The fixture league is mid-season
    // — week three, graded scores, a standings table — so its commissioner
    // gave the word months ago. draft_state says so too, for the routes that
    // read it.
    return res.end(JSON.stringify([{
      id: LEAGUE_ID, name: "Pylon Fantasy", season: 2026,
      draft_state: "complete", settings: { movesTab: true },
    }]));
  }

  // How the server decides it is the playoffs: a count of the seeds drawn.
  // Off unless a check asks for it through /__state.
  if (url.pathname === "/rest/v1/playoff_seeds" && state.playoffs) {
    res.setHeader("content-range", "0-5/6");
    return res.end("[]");
  }

  if (url.pathname === "/rest/v1/pylon_reports") {
    // Two published weeks, so the in-app report has movement to draw: a team
    // that held, one up, one down and a newcomer on each board. The report
    // check turns them off through /__state to see the empty board.
    if (state.noReport) return res.end("[]");
    const board = (teams, before) => ({
      ranked: teams.map((team, i) => ({
        rank: i + 1, team, abbr: team.slice(0, 3).toUpperCase(),
        record: before ? "1-0" : i % 2 ? "1-1" : "2-0", note: "", lastResult: "",
      })),
      honorable: [],
    });
    return res.end(JSON.stringify([
      { week: 2, published_at: new Date().toISOString(),
        college: board(["Georgia", "Miami", "Texas", "Ohio State", "Notre Dame"]),
        nfl: board(["San Francisco 49ers", "Chicago Bears", "Kansas City Chiefs",
          "Jacksonville Jaguars", "Seattle Seahawks"]) },
      { week: 1, published_at: new Date(Date.now() - 7 * 86_400_000).toISOString(),
        college: board(["Georgia", "Texas", "Notre Dame", "Miami"], true),
        nfl: board(["San Francisco 49ers", "Kansas City Chiefs", "Seattle Seahawks", "Chicago Bears"], true) },
    ]));
  }

  res.end("[]");
}).listen(PORT, "127.0.0.1", () => console.log(`supabase stub on ${PORT}`));
