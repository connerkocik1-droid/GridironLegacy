import { pushKeys, sendPush } from "@/lib/push";
import { isConfigured, serverClient, serviceClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * One notification to the phone that asked for it, now.
 *
 * Not through the queue: the point is to find out whether this phone can be
 * reached, and an answer in ten minutes is not an answer. Only ever a device
 * the caller owns — it is read with their own session, whose row policy hides
 * everybody else's.
 */
export async function POST(req: Request) {
  if (!isConfigured()) return Response.json({ error: "The league database is not configured yet." }, { status: 503 });

  const db = await serverClient();
  const { data: who } = await db.auth.getUser();
  if (!who.user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  const { data: device } = await db.from("push_subscriptions").select("endpoint, p256dh, auth").eq("endpoint", endpoint).maybeSingle();
  if (!device) return Response.json({ error: "This phone isn’t signed up. Turn alerts off and on again." }, { status: 404 });

  const keys = await pushKeys(serviceClient());
  if (!keys) return Response.json({ error: "Pylon has no key to send with yet. Try again in a minute." }, { status: 503 });

  const result = await sendPush(
    device,
    { title: "Pylon alerts are on", body: "This is what one looks like.", href: "/", kind: "test", tag: "test", renotify: true },
    keys,
    60,
  );
  if (result.ok) return Response.json({ ok: true });

  console.error("[push] test refused", result.status);
  if (result.gone) {
    await db.rpc("forget_push", { p_endpoint: endpoint });
    return Response.json({ error: "This phone’s sign-up had expired. Turn alerts on again." }, { status: 410 });
  }
  return Response.json({ error: "The phone’s notification service refused it. Try again in a minute." }, { status: 502 });
}
