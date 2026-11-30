import { MAX_SECONDS, MIN_SECONDS } from "@/lib/draft-clock";
import { bracketShape, roundName } from "@/lib/playoff-picture";
import { playoffPowerOrder } from "@/lib/playoff-power-order";
import { isConfigured, serverClient } from "@/lib/supabase";
import { checkVideoSrc } from "@/lib/video-src";

export const dynamic = "force-dynamic";

const NOT_CONFIGURED = Response.json(
  { error: "The league database is not configured yet." },
  { status: 503 },
);

/** The league as the commissioner sees it: size, settings, and who has signed up. */
export async function GET() {
  if (!isConfigured()) return NOT_CONFIGURED;

  const db = await serverClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { data: me } = await db
    .from("managers")
    .select("id, slot, league_id, is_commissioner")
    .eq("auth_user_id", user.id)
    .single();
  if (!me) return Response.json({ error: "No manager for this account" }, { status: 403 });

  const { data: league } = await db
    .from("leagues")
    .select(
      "id, name, season, settings, draft_state, current_pick, commissioner_slot, draft_at, lottery_order",
    )
    .eq("id", me.league_id)
    .single();

  const { data: managers } = await db
    .from("managers")
    .select("id, slot, name, franchise, pin_hash, is_commissioner, division, dues_paid")
    .eq("league_id", me.league_id)
    .order("slot");

  const { data: picks } = await db
    .from("draft_picks")
    .select("overall, player_name")
    .eq("league_id", me.league_id);

  const made = (picks ?? []).filter((p) => p.player_name).length;

  // What the advance-week switch would act on: the week the league is on, how
  // many of its fixtures are still open, and whether anybody has been scored in
  // it. A button that says "advance" without saying what it would close is a
  // button nobody presses twice.
  const { data: fixtures } = await db
    .from("matchups")
    .select("week, final, playoff")
    .eq("league_id", me.league_id)
    .order("week");

  const open = (fixtures ?? []).filter((f) => !f.final);
  const week = open.length ? Math.min(...open.map((f) => f.week)) : null;

  const { count: scored } =
    week == null
      ? { count: 0 }
      : await db
          .from("player_scores")
          .select("player_name", { count: "exact", head: true })
          .eq("league_id", me.league_id)
          .eq("week", week);

  return Response.json({
    season: {
      /** The week the league is on, or null once every week has settled. */
      week,
      /** Fixtures in it still to be closed. */
      openFixtures: week == null ? 0 : open.filter((f) => f.week === week).length,
      /** Whether there is anything to lock in. */
      scored: Number(scored ?? 0),
      weeks: new Set((fixtures ?? []).map((f) => f.week)).size,
      settled: (fixtures ?? []).length - open.length,
      postseason: await postseasonPhase(db, me.league_id, fixtures ?? [], week),
    },
    isCommissioner: me.is_commissioner,
    league,
    // Never send the hash, only whether the franchise is spoken for.
    managers: (managers ?? []).map((m) => ({
      id: m.id,
      slot: m.slot,
      name: m.name,
      franchise: m.franchise,
      division: m.division,
      duesPaid: m.dues_paid === true,
      claimed: m.pin_hash != null,
      isCommissioner: m.is_commissioner,
    })),
    board: { picks: picks?.length ?? 0, made },
    injuries: await injuryDesk(db, me.league_id),
    // Once a pick is made the league size is fixed, because the board would
    // have to be renumbered under picks that already exist.
    canResize: made === 0,
  });
}

/** Change the league size. Adds open slots, or removes unclaimed empty ones. */
export async function PATCH(req: Request) {
  if (!isConfigured()) return NOT_CONFIGURED;

  const db = await serverClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { data: me } = await db
    .from("managers")
    .select("league_id, is_commissioner")
    .eq("auth_user_id", user.id)
    .single();
  if (!me) return Response.json({ error: "No manager for this account" }, { status: 403 });

  let body: {
    teams?: unknown;
    rounds?: unknown;
    draftAt?: unknown;
    introVideo?: unknown;
    pickSeconds?: unknown;
    pickClock?: unknown;
    cinematicRounds?: unknown;
    tradeDeadlineWeek?: unknown;
    waiverDays?: unknown;
    movesTab?: unknown;
    duesNote?: unknown;
    advanceWeek?: unknown;
    injuryOverride?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Body must be JSON" }, { status: 400 });
  }

  // The commissioner's hand-set injury designation: { player, status, note },
  // a null status clearing it. Answered on its own, like advanceWeek, because
  // the caller needs to know which player it landed on.
  if (body.injuryOverride !== undefined) {
    if (!me.is_commissioner) {
      return Response.json({ error: "Only the commissioner can set a player's injury status" }, { status: 403 });
    }
    const o = (body.injuryOverride ?? {}) as { player?: unknown; status?: unknown; note?: unknown };
    const player = typeof o.player === "string" ? o.player.trim() : "";
    if (!player) return Response.json({ error: "Name the player" }, { status: 400 });
    const status = typeof o.status === "string" ? o.status : null;
    const { data, error } = await db.rpc("set_injury_override", {
      p_league_id: me.league_id,
      p_player: player,
      p_status: status,
      p_note: typeof o.note === "string" ? o.note.slice(0, 200) : "",
    });
    if (error) return Response.json({ error: error.message }, { status: error.code === "42501" ? 403 : 409 });
    const answer = (data ?? {}) as { ok?: boolean; error?: string; player?: string; status?: string | null };
    if (answer.ok !== true) return Response.json({ error: answer.error ?? "Could not set that." }, { status: 409 });
    return Response.json({ ok: true, player: answer.player, status: answer.status ?? null });
  }

  // The date the countdown counts to. Null clears it, which is how a league
  // says "no date yet" rather than counting to the epoch.
  if (body.draftAt !== undefined) {
    if (!me.is_commissioner) {
      return Response.json({ error: "Only the commissioner can change this" }, { status: 403 });
    }

    let draftAt: string | null = null;
    if (typeof body.draftAt === "string" && body.draftAt) {
      const when = new Date(body.draftAt);
      if (Number.isNaN(when.getTime())) {
        return Response.json({ error: "That is not a date" }, { status: 400 });
      }
      draftAt = when.toISOString();
    }

    const { error } = await db
      .from("leagues")
      .update({ draft_at: draftAt })
      .eq("id", me.league_id);

    if (error) return Response.json({ error: "Could not save the draft date" }, { status: 400 });
  }

  // The pick clock, and how many rounds get the full-screen reveal. Both have
  // been read by the draft room since it was built and set by nothing: they
  // were whatever the seed left behind.
  //
  // The two season rules join them for the same reason: the trade deadline and
  // the length of a waiver period are read by the database on every trade and
  // every drop, and until now the only way to change either was a SQL console.
  for (const [key, min, max] of [
    ["pickSeconds", 15, 600],
    ["cinematicRounds", 0, 40],
    // 0 turns the deadline off, which is a league saying so rather than a
    // league that forgot to set one.
    ["tradeDeadlineWeek", 0, 25],
    ["waiverDays", 1, 14],
  ] as const) {
    if (body[key] == null) continue;

    if (!me.is_commissioner) {
      return Response.json({ error: "Only the commissioner can change this" }, { status: 403 });
    }

    const value = Number(body[key]);
    if (!Number.isInteger(value) || value < min || value > max) {
      return Response.json(
        { error: `${key} must be a whole number from ${min} to ${max}` },
        { status: 400 },
      );
    }

    const { data: league } = await db
      .from("leagues")
      .select("settings")
      .eq("id", me.league_id)
      .single();

    const { error } = await db
      .from("leagues")
      .update({ settings: { ...(league?.settings ?? {}), [key]: value } })
      .eq("id", me.league_id);

    if (error) return Response.json({ error: `Could not save ${key}` }, { status: 400 });
  }

  /**
   * What the league says about dues, in the commissioner's own words.
   *
   * Both the message and the switch: an empty note turns the notice off for
   * everybody, which is how a league that does not collect dues — or one that
   * has finished collecting them — says so. Free text on purpose. An amount
   * and a payment app is what people actually need, and no set of fields this
   * app could invent would fit every league's arrangement.
   */
  if (body.duesNote !== undefined) {
    if (!me.is_commissioner) {
      return Response.json({ error: "Only the commissioner can change this" }, { status: 403 });
    }
    if (body.duesNote !== null && typeof body.duesNote !== "string") {
      return Response.json({ error: "duesNote must be text" }, { status: 400 });
    }

    // Long enough for an amount, a deadline and where to send it; short enough
    // that it stays one line at the top of a phone.
    const note = (body.duesNote ?? "").toString().trim().slice(0, 200);

    const { data: league } = await db
      .from("leagues")
      .select("settings")
      .eq("id", me.league_id)
      .single();

    const settings = { ...(league?.settings ?? {}) };
    if (note) settings.duesNote = note;
    else delete settings.duesNote;

    const { error } = await db.from("leagues").update({ settings }).eq("id", me.league_id);
    if (error) return Response.json({ error: "Could not save the dues note" }, { status: 400 });
  }

  /**
   * Handing the bottom bar's fourth tab from the draft room to the moves.
   *
   * A command rather than something read off draft_state, which is the whole
   * point: a draft reads "complete" after a rehearsal and after a reset, and a
   * resize flips it back to pending. None of those is a league saying the
   * offseason is over, and a tab that moves under eleven managers because a
   * state machine did is how somebody loses the draft room on draft night.
   *
   * It can be said back, which matters for next season: the rollover puts a
   * draft in front of the league again, and the room has to come with it.
   */
  if (body.movesTab !== undefined) {
    if (!me.is_commissioner) {
      return Response.json({ error: "Only the commissioner can change this" }, { status: 403 });
    }
    if (typeof body.movesTab !== "boolean") {
      return Response.json({ error: "movesTab must be true or false" }, { status: 400 });
    }

    const { data: league } = await db
      .from("leagues")
      .select("settings")
      .eq("id", me.league_id)
      .single();

    const { error } = await db
      .from("leagues")
      .update({ settings: { ...(league?.settings ?? {}), movesTab: body.movesTab } })
      .eq("id", me.league_id);

    if (error) return Response.json({ error: "Could not change the tab" }, { status: 400 });
  }

  /**
   * The pick clock, as tiers rather than a number.
   *
   * Ninety seconds is right for the first round and absurd for the
   * fourteenth, so the league sets a ladder: each tier says which round it
   * runs through and how long a pick gets, and the last tier — the one with
   * no throughRound — covers everything after. The database reads the same
   * array in pick_seconds_for(), so what the room counts down from is what
   * the autodraft acts on.
   *
   * Checked here rather than trusted: the rounds have to climb, or a tier
   * further down the list would cover rounds an earlier one already claimed
   * and never be reached.
   */
  if (body.pickClock !== undefined) {
    if (!me.is_commissioner) {
      return Response.json({ error: "Only the commissioner can change this" }, { status: 403 });
    }

    if (!Array.isArray(body.pickClock) || body.pickClock.length === 0) {
      return Response.json({ error: "The pick clock needs at least one tier" }, { status: 400 });
    }
    if (body.pickClock.length > 8) {
      return Response.json({ error: "Eight tiers is more clock than any draft needs" }, { status: 400 });
    }

    const tiers: { throughRound: number | null; seconds: number }[] = [];
    let previous = 0;

    for (const [i, entry] of body.pickClock.entries()) {
      const last = i === body.pickClock.length - 1;
      const tier = (entry ?? {}) as { throughRound?: unknown; seconds?: unknown };

      const seconds = Number(tier.seconds);
      if (!Number.isInteger(seconds) || seconds < MIN_SECONDS || seconds > MAX_SECONDS) {
        return Response.json(
          { error: `A pick gets from ${MIN_SECONDS} to ${MAX_SECONDS} seconds` },
          { status: 400 },
        );
      }

      // Only the last tier may be open-ended, and it must be: otherwise a
      // draft that runs past the final stated round has no clock at all.
      if (last) {
        tiers.push({ throughRound: null, seconds });
        continue;
      }

      const through = Number(tier.throughRound);
      if (!Number.isInteger(through) || through <= previous || through > 40) {
        return Response.json(
          { error: "Each tier must end on a later round than the one before it" },
          { status: 400 },
        );
      }
      previous = through;
      tiers.push({ throughRound: through, seconds });
    }

    const { data: league } = await db
      .from("leagues")
      .select("settings")
      .eq("id", me.league_id)
      .single();

    const { error } = await db
      .from("leagues")
      .update({ settings: { ...(league?.settings ?? {}), pickClock: tiers } })
      .eq("id", me.league_id);

    if (error) return Response.json({ error: "Could not save the pick clock" }, { status: 400 });
  }

  // The film that plays when the countdown runs out. Only its address is kept
  // here — the file itself is somewhere the browser can fetch it, which is
  // what stops the league's settings blob growing to the size of a video.
  if (body.introVideo !== undefined) {
    if (!me.is_commissioner) {
      return Response.json({ error: "Only the commissioner can change this" }, { status: 403 });
    }

    let introVideo: string | null = null;
    if (typeof body.introVideo === "string" && body.introVideo.trim()) {
      const checked = checkVideoSrc(body.introVideo);
      if ("error" in checked) return Response.json({ error: checked.error }, { status: 400 });
      introVideo = checked.src;
    }

    const { data: league } = await db
      .from("leagues")
      .select("settings")
      .eq("id", me.league_id)
      .single();

    const settings = { ...(league?.settings ?? {}) };
    if (introVideo) settings.introVideo = introVideo;
    else delete settings.introVideo;

    const { error } = await db.from("leagues").update({ settings }).eq("id", me.league_id);
    if (error) return Response.json({ error: "Could not save the intro video" }, { status: 400 });
  }

  // Rounds change the board's depth, so it is rebuilt afterwards too.
  if (body.rounds != null) {
    const rounds = Number(body.rounds);
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 40) {
      return Response.json({ error: "Rounds must be a whole number from 1 to 40" }, { status: 400 });
    }
    if (!me.is_commissioner) {
      return Response.json({ error: "Only the commissioner can change this" }, { status: 403 });
    }

    const { data: league } = await db
      .from("leagues")
      .select("settings")
      .eq("id", me.league_id)
      .single();

    const { error } = await db
      .from("leagues")
      .update({ settings: { ...(league?.settings ?? {}), rounds } })
      .eq("id", me.league_id);

    if (error) return Response.json({ error: "Could not save the rounds" }, { status: 400 });
  }

  if (body.teams != null) {
    const teams = Number(body.teams);
    if (!Number.isInteger(teams) || teams < 2 || teams > 16) {
      return Response.json({ error: "A league runs from 2 to 16 franchises" }, { status: 400 });
    }

    // set_team_count checks the commissioner itself, so the rule holds even if
    // this route is reached another way.
    const { error } = await db.rpc("set_team_count", {
      p_league_id: me.league_id,
      p_count: teams,
    });

    if (error) {
      return Response.json({ error: error.message }, { status: error.code === "42501" ? 403 : 409 });
    }
  } else if (body.rounds != null) {
    // Rounds alone still need the board regenerated to the new depth.
    const { error } = await db.rpc("commissioner_rebuild_board", { p_league_id: me.league_id });
    if (error) {
      return Response.json({ error: error.message }, { status: error.code === "42501" ? 403 : 409 });
    }
  }

  /**
   * Closing the week the league is on.
   *
   * Answered before the other commands rather than beside them because it is
   * the one that returns something the caller needs: which week was locked and
   * which the league is on now. Everything else here reports ok and lets the
   * page refetch.
   */
  if (body.advanceWeek === true) {
    if (!me.is_commissioner) {
      return Response.json({ error: "Only the commissioner can advance the week" }, { status: 403 });
    }

    const powerOrder = await playoffPowerOrder(db, me.league_id);
    const { data, error } = await db.rpc("advance_week", {
      p_league_id: me.league_id,
      p_power_order: powerOrder,
    });
    if (error) {
      return Response.json(
        {
          error:
            error.code === "42P01" || error.code === "PGRST202"
              ? "The advance-week function is not in the database yet. Run supabase/all-migrations.sql."
              : error.message,
        },
        { status: error.code === "42501" ? 403 : 409 },
      );
    }

    const answer = (data ?? {}) as {
      ok?: boolean;
      error?: string;
      locked?: number;
      week?: number;
      postseason?: { state?: string; round?: number; franchise?: string; field?: number } | null;
    };
    // The function refuses rather than raising for the two ordinary reasons —
    // a season with nothing left to settle, and a week nobody has scored in —
    // so those come back as a message rather than as a failure.
    if (answer.ok !== true) {
      return Response.json({ error: answer.error ?? "The week could not be advanced." }, { status: 409 });
    }

    return Response.json({
      ok: true,
      locked: answer.locked ?? null,
      week: answer.week ?? null,
      // What closing the week did to the postseason: seeded it, drew the next
      // round, or crowned the champion. Null-ish states ("regular season",
      // "playing") mean nothing changed there.
      postseason: answer.postseason ?? null,
    });
  }

  return Response.json({ ok: true });
}

/**
 * What locking the open week does to the postseason, so the button can say
 * so before it is pressed: the last regular week seeds the field, a playoff
 * round draws the next, and the final crowns the champion. Also whether the
 * regular season is over with no bracket drawn, which the button then fixes.
 */
async function postseasonPhase(
  db: Awaited<ReturnType<typeof serverClient>>,
  leagueId: string,
  fixtures: { week: number; final: boolean; playoff: boolean }[],
  week: number | null,
): Promise<{ phase: "regular" | "last-regular" | "playoff" | "final" | "draw" | "over"; round: string | null }> {
  const regular = fixtures.filter((f) => !f.playoff);
  const lastRegular = regular.length ? Math.max(...regular.map((f) => f.week)) : 0;
  const { data: field } = await db.rpc("playoff_field", { p_league_id: leagueId });
  const shape = bracketShape(Number(field ?? 6));

  if (week == null) {
    // Nothing open: either the bracket is owed, or the season is done.
    const drawn = fixtures.some((f) => f.playoff);
    return { phase: lastRegular > 0 && !drawn ? "draw" : "over", round: null };
  }
  if (week < lastRegular) return { phase: "regular", round: null };
  if (week === lastRegular) return { phase: "last-regular", round: null };
  const round = week - lastRegular;
  return { phase: round >= shape.rounds ? "final" : "playoff", round: roundName(round, shape.rounds) };
}

/**
 * What the office's injury card needs: the commissioner's overrides with what
 * ESPN currently says beside each, and every rostered player to choose from.
 */
async function injuryDesk(db: Awaited<ReturnType<typeof serverClient>>, leagueId: string) {
  const [{ data: overrides }, { data: rostered }] = await Promise.all([
    db.from("injury_overrides").select("player_name, status, note, set_at").eq("league_id", leagueId).order("set_at", { ascending: false }),
    db.from("roster_slots").select("player_name").eq("league_id", leagueId),
  ]);
  const names = [...new Set((rostered ?? []).map((r) => r.player_name as string))].sort();
  const { data: espn } = overrides?.length
    ? await db.from("nfl_players").select("name, injury_status").in("name", overrides.map((o) => o.player_name))
    : { data: [] as { name: string; injury_status: string | null }[] };
  const espnOf = new Map((espn ?? []).map((p) => [p.name, p.injury_status as string | null]));
  return {
    overrides: (overrides ?? []).map((o) => ({ ...o, espn: espnOf.get(o.player_name) ?? null })),
    rostered: names,
  };
}
