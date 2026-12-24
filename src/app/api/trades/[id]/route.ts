import { isConfigured, serverClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const NOT_CONFIGURED = Response.json(
  { error: "The league database is not configured yet." },
  { status: 503 },
);

type Action = "accept" | "decline" | "counter" | "rescind";

function names(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v): v is string => typeof v === "string" && v.length > 0))];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pick ids from a request body, deduplicated and shaped like ids. */
function ids(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v): v is string => typeof v === "string" && UUID.test(v)))];
}

/**
 * Respond to a trade. Accepting when the other side has already accepted is
 * the deal: it goes through there and then, or — if somebody in it has
 * already played this week — when the week turns over.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isConfigured()) return NOT_CONFIGURED;

  const { id } = await ctx.params;
  const db = await serverClient();

  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { data: me } = await db
    .from("managers")
    .select("id, slot, league_id")
    .eq("auth_user_id", user.id)
    .single();
  if (!me) return Response.json({ error: "No manager for this account" }, { status: 403 });

  let body: {
    action?: unknown;
    give?: unknown;
    get?: unknown;
    givePicks?: unknown;
    getPicks?: unknown;
    message?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Body must be JSON" }, { status: 400 });
  }

  const action = body.action as Action;
  if (action !== "accept" && action !== "decline" && action !== "counter" && action !== "rescind") {
    return Response.json({ error: "action must be accept, decline, counter or rescind" }, { status: 400 });
  }

  const { data: trade } = await db
    .from("trades")
    .select("id, from_manager, to_manager, offer, status, from_accepted, to_accepted, thread")
    .eq("id", id)
    .single();

  if (!trade) return Response.json({ error: "No such trade" }, { status: 404 });

  const isFrom = trade.from_manager === me.id;
  const isTo = trade.to_manager === me.id;

  if (!isFrom && !isTo) return Response.json({ error: "Not your trade" }, { status: 403 });

  if (trade.status === "executed") {
    return Response.json({ error: "This trade is already done" }, { status: 409 });
  }
  if (trade.status === "declined") {
    return Response.json({ error: "This trade was declined" }, { status: 409 });
  }
  if (trade.status === "rescinded") {
    return Response.json({ error: "This offer was withdrawn" }, { status: 409 });
  }
  // Agreed and waiting for the week to turn. Both sides said yes, so it is a
  // done deal — neither can decline or rewrite it on the way.
  if (trade.status === "scheduled") {
    return Response.json({ error: "This trade is agreed and goes through when the week turns over" }, { status: 409 });
  }

  const thread = Array.isArray(trade.thread) ? trade.thread : [];
  const note = (text: string) => [...thread, { who: me.slot, at: new Date().toISOString(), text }];
  const message = typeof body.message === "string" ? body.message.slice(0, 500) : "";

  if (action === "rescind") {
    // Only your own terms, and only while they are still waiting. Checked here
    // so the manager gets a sentence rather than a constraint violation; the
    // database enforces the same rule for anything that does not come through
    // this route.
    const mineStands = isFrom ? trade.from_accepted : trade.to_accepted;
    const theirsStands = isFrom ? trade.to_accepted : trade.from_accepted;

    if (!mineStands) {
      return Response.json(
        { error: "There is nothing of yours on the table to withdraw" },
        { status: 409 },
      );
    }
    if (theirsStands) {
      return Response.json(
        { error: "They have already accepted. Too late to withdraw." },
        { status: 409 },
      );
    }

    // Only this manager's own flag is written. The other side's is already
    // false, and the database refuses anyone touching a flag that is not
    // theirs even when the value would not change.
    const { error } = await db
      .from("trades")
      .update({
        status: "rescinded",
        ...(isFrom ? { from_accepted: false } : { to_accepted: false }),
        thread: note(message || "Withdrew the offer."),
      })
      .eq("id", id);

    if (error) {
      console.error("[trades] rescind failed", error);
      return Response.json({ error: "Could not withdraw the offer" }, { status: 400 });
    }

    return Response.json({ ok: true, status: "rescinded" });
  }

  if (action === "decline") {
    // Only this manager's own flag. Clearing both was the bug that made
    // Decline do nothing: the database refuses anyone touching the other
    // side's acceptance (guard_trade_acceptance), so declining an offer whose
    // sender had accepted it failed — and the failure was never read, so the
    // page said it worked while the offer stayed on the table.
    const { error } = await db
      .from("trades")
      .update({
        status: "declined",
        ...(isFrom ? { from_accepted: false } : { to_accepted: false }),
        thread: note(message || "Declined."),
      })
      .eq("id", id);

    if (error) {
      console.error("[trades] decline failed", error);
      return Response.json({ error: "Could not decline the offer" }, { status: 400 });
    }

    return Response.json({ ok: true, status: "declined" });
  }

  if (action === "counter") {
    // A counter swaps the direction of the deal: what they wanted from you is
    // now what you are offering, so the offer is always stored from the
    // proposer's point of view.
    const give = names(body.give);
    const want = names(body.get);
    // Picks are property too, and a counter that silently dropped them turned
    // a deal for two firsts into a deal for nothing without saying so.
    const givePicks = ids(body.givePicks);
    const getPicks = ids(body.getPicks);

    if (!give.length && !want.length && !givePicks.length && !getPicks.length) {
      return Response.json({ error: "A counter needs at least one player" }, { status: 400 });
    }

    const offer = isFrom
      ? { give, get: want, givePicks, getPicks }
      : { give: want, get: give, givePicks: getPicks, getPicks: givePicks };

    // The trigger on `trades` voids both acceptances whenever the terms
    // change, so a counter cannot inherit a stale acceptance.
    const { error } = await db
      .from("trades")
      .update({
        offer,
        thread: note(message || "Countered."),
        ...(isFrom ? { from_accepted: true } : { to_accepted: true }),
      })
      .eq("id", id);

    if (error) {
      console.error("[trades] counter failed", error);
      return Response.json({ error: "Counter was not sent" }, { status: 500 });
    }

    return Response.json({ ok: true, status: "countered" });
  }

  // accept — one step in the database, so it is all or nothing. Recording a
  // yes and then failing to apply the deal would leave a trade both sides
  // agreed to that never happens; accept_trade rolls the yes back with it and
  // says why. It also locks the row, so two managers pressing accept in the
  // same second put the deal through once.
  const { data: accepted, error: acceptError } = await db.rpc("accept_trade", {
    p_trade_id: id,
    p_note: message || null,
  });

  if (acceptError) {
    console.error("[trades] accept failed", acceptError);
    return Response.json({ error: acceptError.message, executed: false }, { status: 409 });
  }

  const result = (accepted ?? {}) as { status?: string; effectiveWeek?: number };
  return Response.json({
    ok: true,
    status: result.status ?? "agreed",
    executed: result.status === "executed",
    effectiveWeek: result.effectiveWeek ?? null,
  });
}
