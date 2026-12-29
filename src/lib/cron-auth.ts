import { createHash, timingSafeEqual } from "node:crypto";
import { isConfigured, serviceClient } from "./supabase";

const hash = (s: string) => createHash("sha256").update(s).digest();

/**
 * Turns away anybody who is not one of the league's own schedules. Null when
 * the caller may go on.
 *
 * Two schedulers call these routes and each has its own secret. Vercel's daily
 * runs send CRON_SECRET. The database's frequent ones send a secret the
 * database made and keeps in Vault (migration 0082), so the app asks it
 * whether that was the one rather than holding a second copy somebody has to
 * paste into two places and keep the same.
 */
export async function cronRefused(req: Request): Promise<Response | null> {
  const sent = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (sent) {
    const named = process.env.CRON_SECRET;
    if (named && timingSafeEqual(hash(sent), hash(named))) return null;
    // Only something shaped like the database's secret is worth a query.
    if (/^[0-9a-f]{64}$/.test(sent) && isConfigured()) {
      const { data, error } = await serviceClient().rpc("is_cron_secret", { p_secret: sent });
      if (error) console.error("[cron] could not check the caller", error.message);
      if (data === true) return null;
    }
  }
  return new Response("Unauthorized", { status: 401 });
}
