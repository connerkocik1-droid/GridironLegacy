import { isConfigured, serverClient } from "@/lib/supabase";
import { bracketShape, firstRound, playoffPicture, type PictureTeam } from "@/lib/playoff-picture";
import { playoffPowerOrder } from "@/lib/playoff-power-order";
import { freshenWeek } from "@/lib/live-refresh";
import { liveGames, type LiveGame } from "@/lib/live-playoffs";
import { teamGames } from "@/lib/nfl-week";
import { currentWeek } from "@/lib/week";

export const dynamic = "force-dynamic";

/**
 * The bracket, once there is one.
 *
 * Returns `seeded: false` for the whole of the regular season, which is most
 * of the year — the page that asks for this draws nothing at all until the
 * postseason exists rather than an empty bracket implying one is coming.
 */
export async function GET() {
  if (!isConfigured()) {
    return Response.json({ error: "The league database is not configured yet." }, { status: 503 });
  }

  const db = await serverClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { data: me } = await db
    .from("managers")
    .select("id, league_id")
    .eq("auth_user_id", user.id)
    .single();
  if (!me) return Response.json({ error: "No manager for this account" }, { status: 403 });

  const { data: league } = await db
    .from("leagues")
    .select("season, settings")
    .eq("id", me.league_id)
    .single();
  const season = league?.season ?? null;

  const [{ data: seeds }, { data: allGames }, { data: managers }, { data: champions }, { data: consolationSeeds }, { data: finish }] =
    await Promise.all([
      db
        .from("playoff_seeds")
        .select("seed, manager_id")
        .eq("league_id", me.league_id)
        .eq("season", season)
        .order("seed"),
      db
        .from("matchups")
        .select(
          "id, week, playoff_round, bracket, for_place, home_manager, away_manager, home_points, away_points, winner, is_tie, final",
        )
        .eq("league_id", me.league_id)
        .eq("playoff", true)
        .order("playoff_round")
        .order("week"),
      db.from("managers").select("id, name, franchise, slot, division").eq("league_id", me.league_id),
      db
        .from("league_champions")
        .select("season, manager_id, franchise, decided_at")
        .eq("league_id", me.league_id)
        .order("season", { ascending: false }),
      db.from("consolation_seeds").select("seed, manager_id").eq("league_id", me.league_id).eq("season", season).order("seed"),
      db.from("season_finish").select("place, manager_id, franchise").eq("league_id", me.league_id).eq("season", season).order("place"),
    ]);

  // The title bracket is what the rounds are; placement and consolation games
  // are listed beside it.
  const games = (allGames ?? []).filter((g) => (g.bracket ?? "title") === "title");

  const by = new Map((managers ?? []).map((m) => [m.id, m]));
  const seedOf = new Map([...(seeds ?? []), ...(consolationSeeds ?? [])].map((s) => [s.manager_id, s.seed]));

  const side = (id: string | null) =>
    id
      ? {
          id,
          franchise: by.get(id)?.franchise ?? "Unknown",
          slot: by.get(id)?.slot ?? null,
          who: by.get(id)?.name ?? null,
          seed: seedOf.get(id) ?? null,
          mine: id === me.id,
        }
      : null;

  if (!seeds || seeds.length === 0) {
    // Before the bracket: the playoff picture, if the season ended today. The
    // order is the database's own seeding(), fed the same power rank
    // start_playoffs will be, so the seeds shown here are the ones it will
    // actually write down when the last regular week closes.
    const powerOrder = await playoffPowerOrder(db, me.league_id);
    const [{ data: order }, { data: table }, { data: field }, { data: regular }] = await Promise.all([
      db.rpc("seeding", { p_league_id: me.league_id, p_power_order: powerOrder }),
      db.rpc("standings", { p_league_id: me.league_id }),
      db.rpc("playoff_field", { p_league_id: me.league_id }),
      db
        .from("matchups")
        .select("week, home_manager, away_manager, final")
        .eq("league_id", me.league_id)
        .eq("playoff", false),
    ]);

    const fixtures = regular ?? [];
    const seeding = ((order ?? []) as { seed: number; manager_id: string }[]).sort((a, b) => a.seed - b.seed);
    if (!seeding.length || !fixtures.length) {
      // No schedule yet: there is no picture to draw, only the record book.
      return Response.json({ seeded: false, season, champions: champions ?? [], me });
    }

    const records = new Map(
      ((table ?? []) as { manager_id: string; wins: number; losses: number; ties: number }[]).map((r) => [r.manager_id, r]),
    );
    const teams: PictureTeam[] = (managers ?? []).map((m) => {
      const r = records.get(m.id);
      return {
        id: m.id,
        division: (m as { division?: string | null }).division ?? null,
        wins: r?.wins ?? 0,
        losses: r?.losses ?? 0,
        ties: r?.ties ?? 0,
        remaining: fixtures.filter((f) => !f.final && (f.home_manager === m.id || f.away_manager === m.id)).length,
      };
    });

    const { shape, rows } = playoffPicture(teams, seeding.map((s) => s.manager_id), Number(field ?? 6));
    const bySeed = new Map(rows.map((r) => [r.seed, r.id]));
    const regularWeeks = Math.max(...fixtures.map((f) => f.week));

    return Response.json({
      seeded: false,
      season,
      champions: champions ?? [],
      me,
      picture: {
        ...shape,
        regularWeeks,
        weeksLeft: new Set(fixtures.filter((f) => !f.final).map((f) => f.week)).size,
        rows: rows.map((r) => {
          const t = teams.find((x) => x.id === r.id)!;
          return { ...r, ...side(r.id), seed: r.seed, record: { wins: t.wins, losses: t.losses, ties: t.ties }, division: t.division };
        }),
        // Who would play whom in the first round, if the season ended today.
        firstRound: firstRound(shape).map(([hi, lo]) => ({ week: regularWeeks + 1, home: { ...side(bySeed.get(hi) ?? null), seed: hi }, away: { ...side(bySeed.get(lo) ?? null), seed: lo } })),
        // And the consolation for everybody outside the field: best against
        // worst, the losers playing on for last place.
        consolation: (() => {
          const games: { home: unknown; away: unknown }[] = [];
          for (let hi = shape.field + 1, lo = rows.length; hi < lo; hi++, lo--) {
            games.push({ home: { ...side(bySeed.get(hi) ?? null), seed: hi }, away: { ...side(bySeed.get(lo) ?? null), seed: lo } });
          }
          return games;
        })(),
      },
    });
  }

  // The week being played, as it stands this minute. The fixtures only carry
  // what the last grading wrote, which on a Sunday is this morning's; a page
  // about tonight has to work the lineups out again, the way /api/matchup does.
  const week = await currentWeek(db, me.league_id);
  const state = await freshenWeek(db, me.league_id, season, week);
  const { data: nfl } = await db.from("nfl_games").select("*").eq("season", season ?? 0).eq("week", week).eq("season_type", 2);
  const open = state.started ? (allGames ?? []).filter((g) => !g.final && g.week === week) : [];
  const live = await liveGames(
    db,
    me.league_id,
    week,
    open.map((g) => ({ id: g.id, home: g.home_manager, away: g.away_manager })),
    league?.settings ?? null,
    teamGames(nfl ?? []),
  );
  const pointsOf = (g: NonNullable<typeof allGames>[number], which: "home" | "away") =>
    live.get(g.id)?.[which].points ?? Number(which === "home" ? g.home_points : g.away_points);
  /** Null before a game starts and once it is graded; its live state in between. */
  const liveOf = (g: { id: string }): LiveGame | null => live.get(g.id) ?? null;

  const rounds = new Map<number, unknown[]>();
  for (const g of games ?? []) {
    const round = g.playoff_round ?? 1;
    if (!rounds.has(round)) rounds.set(round, []);
    rounds.get(round)!.push({
      id: g.id,
      week: g.week,
      final: g.final,
      // A drawn playoff game is not a draw: the better seed goes through, the
      // same rule the database applies when it draws the next round.
      winner:
        g.winner ??
        (g.final && g.is_tie
          ? ((seedOf.get(g.home_manager) ?? 99) < (seedOf.get(g.away_manager) ?? 99)
              ? g.home_manager
              : g.away_manager)
          : null),
      onSeed: g.final && g.is_tie,
      live: liveOf(g),
      home: { ...side(g.home_manager), points: pointsOf(g, "home") },
      away: { ...side(g.away_manager), points: pointsOf(g, "away") },
    });
  }

  // Who is out, and in which round: the loser of every settled game, with a
  // level game going to the better seed, as above.
  const outIn = new Map<string, number>();
  for (const g of games ?? []) {
    if (!g.final) continue;
    const winner =
      g.winner ??
      ((seedOf.get(g.home_manager) ?? 99) < (seedOf.get(g.away_manager) ?? 99) ? g.home_manager : g.away_manager);
    outIn.set(winner === g.home_manager ? g.away_manager : g.home_manager, g.playoff_round ?? 1);
  }
  const shape = bracketShape(seeds.length);
  // Placement and consolation games, each with the place it decides.
  const sideGame = (g: NonNullable<typeof allGames>[number]) => ({
    id: g.id,
    week: g.week,
    round: g.playoff_round ?? 1,
    forPlace: g.for_place ?? null,
    final: g.final,
    winner:
      g.winner ??
      (g.final ? ((seedOf.get(g.home_manager) ?? 99) < (seedOf.get(g.away_manager) ?? 99) ? g.home_manager : g.away_manager) : null),
    live: liveOf(g),
    home: { ...side(g.home_manager), points: pointsOf(g, "home") },
    away: { ...side(g.away_manager), points: pointsOf(g, "away") },
  });
  const firstWeek = Math.min(...(games ?? []).map((g) => g.week));

  // The toilet bowl: one game played over two weeks and decided on the total,
  // so it is sent as one, each side carrying its points across both. A level
  // total goes to the better seed, the rule every other postseason game uses.
  const toiletWeeks = (allGames ?? []).filter((g) => g.bracket === "toilet").sort((a, b) => a.week - b.week);
  const toilet = toiletWeeks.length
    ? (() => {
        const a = toiletWeeks[0].home_manager as string;
        const b = toiletWeeks[0].away_manager as string;
        const total = (id: string) =>
          toiletWeeks.reduce((sum, g) => sum + pointsOf(g, g.home_manager === id ? "home" : "away"), 0);
        const [ta, tb] = [total(a), total(b)];
        const final = toiletWeeks.length === 2 && toiletWeeks.every((g) => g.final);
        return {
          id: toiletWeeks[0].id,
          weeks: toiletWeeks.map((g) => g.week),
          week: toiletWeeks[toiletWeeks.length - 1].week,
          final,
          forPlace: toiletWeeks.find((g) => g.for_place != null)?.for_place ?? null,
          winner: final ? (ta > tb ? a : tb > ta ? b : (seedOf.get(a) ?? 99) <= (seedOf.get(b) ?? 99) ? a : b) : null,
          // Each week on its own, for the table that adds them up.
          byWeek: toiletWeeks.map((g) => ({
            week: g.week,
            final: g.final,
            live: liveOf(g),
            home: pointsOf(g, g.home_manager === a ? "home" : "away"),
            away: pointsOf(g, g.home_manager === b ? "home" : "away"),
          })),
          home: { ...side(a), points: ta },
          away: { ...side(b), points: tb },
        };
      })()
    : null;
  const champion = (champions ?? []).find((c) => c.season === season);

  // What the page says around the bracket: every team's record and results,
  // and who holds each first-round pick the finish is worth.
  const [{ data: table }, { data: played }, { data: firsts }] = await Promise.all([
    db.rpc("standings", { p_league_id: me.league_id }),
    db
      .from("matchups")
      .select("week, home_manager, away_manager, home_points, away_points")
      .eq("league_id", me.league_id)
      .eq("playoff", false)
      .eq("final", true)
      .order("week"),
    db
      .from("draft_pick_assets")
      .select("origin_manager, manager_id")
      .eq("league_id", me.league_id)
      .eq("season", (season ?? 0) + 1)
      .eq("round", 1),
  ]);
  const records = new Map(
    ((table ?? []) as { manager_id: string; wins: number; losses: number; ties: number }[]).map((r) => [r.manager_id, r]),
  );
  const nflLeft = (nfl ?? [])
    .filter((g) => g.state !== "post")
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());

  return Response.json({
    seeded: true,
    season,
    me,
    champions: champions ?? [],
    ...shape,
    // The week each round is played in, drawn or not: one round a week from
    // the week after the regular season.
    roundWeeks: Array.from({ length: shape.rounds }, (_, i) => (Number.isFinite(firstWeek) ? firstWeek + i : null)),
    // How many rounds the bracket will take, from the size of the field —
    // NOT from how many have been drawn so far. Counting the drawn ones would
    // rename this week's quarter-final into a semi-final and then into the
    // final as the weeks went by, which is the one thing a round name must
    // never do.
    totalRounds: Math.max(1, Math.ceil(Math.log2(Math.max(seeds.length, 2)))),
    seeds: seeds.map((s) => ({
      seed: s.seed,
      ...side(s.manager_id),
      status: champion?.manager_id === s.manager_id ? "champion" : outIn.has(s.manager_id) ? "out" : "alive",
      outIn: outIn.get(s.manager_id) ?? null,
      // Nobody drew a fixture in the first round: they had a bye.
      bye: !(games ?? []).some(
        (g) =>
          g.playoff_round === 1 && (g.home_manager === s.manager_id || g.away_manager === s.manager_id),
      ),
    })),
    placement: (allGames ?? []).filter((g) => g.bracket === "place").map(sideGame),
    consolation: (allGames ?? []).filter((g) => g.bracket === "consolation").map(sideGame),
    toilet,
    consolationSeeds: (consolationSeeds ?? []).map((s) => ({ seed: s.seed, ...side(s.manager_id) })),
    // The week on now, and the football left in it.
    now: {
      week,
      started: state.started,
      live: state.live,
      phase: state.phase,
      nfl: nflLeft.map((g) => ({ home: g.home_team, away: g.away_team, startsAt: g.starts_at, state: g.state })),
    },
    teams: (managers ?? []).map((m) => {
      const r = records.get(m.id);
      return { ...side(m.id), record: { wins: r?.wins ?? 0, losses: r?.losses ?? 0, ties: r?.ties ?? 0 } };
    }),
    results: (played ?? []).map((g) => ({
      week: g.week,
      home: g.home_manager,
      away: g.away_manager,
      homePoints: Number(g.home_points),
      awayPoints: Number(g.away_points),
    })),
    draft: { season: (season ?? 0) + 1, firsts: (firsts ?? []).map((f) => ({ from: f.origin_manager, owner: f.manager_id })) },
    // The final order, once the last game is done: last place picks first.
    finish: (finish ?? []).map((f) => ({ place: f.place, ...side(f.manager_id), franchise: f.franchise })),
    drawn: [...rounds.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([round, games]) => ({ round, games })),
  });
}
