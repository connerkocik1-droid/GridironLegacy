import { normalizeName } from "./player-names";

/**
 * The commissioner's hand-set designations, laid over ESPN's report.
 *
 * ESPN's report and rosters lag a hurt player by days. The commissioner can
 * set a designation in the office (injury_overrides, migration 0074), and it
 * stands until cleared. The database's reserve rules already read it through
 * ir_eligible(); this is the same rule for the app, which reads the live
 * report to draw badges and decide whether "Send to IR" is offered — so the
 * button and the database agree.
 *
 * An override of "active" removes the player from the report: fit, whatever
 * ESPN says.
 */

export type OverrideStatus = "active" | "questionable" | "out" | "ir" | "suspended";

export interface InjuryOverride {
  player_name: string;
  status: OverrideStatus;
  note: string;
  set_at: string;
}

/** The word each override is written as, so it reads through toHealth like ESPN's own. */
const WORD: Record<Exclude<OverrideStatus, "active">, string> = {
  questionable: "Questionable",
  out: "Out",
  ir: "Injured Reserve",
  suspended: "Suspended",
};

/**
 * Just enough of the Supabase client for this. PromiseLike, because a query
 * builder is thenable without being a Promise.
 */
interface Db {
  from(table: string): {
    select(cols: string): {
      eq(col: string, value: string): PromiseLike<{ data: InjuryOverride[] | null; error: unknown }>;
    };
  };
}

/** Every override in the league. A failure reads as none: ESPN's word then stands, as it did before. */
export async function loadOverrides(client: unknown, leagueId: string | null | undefined): Promise<InjuryOverride[]> {
  if (!leagueId) return [];
  // Typed loosely on the way in: the Supabase client's own types are too deep
  // to check against a structural one, and this is all of it that is used.
  const db = client as Db;
  const { data, error } = await db.from("injury_overrides").select("player_name, status, note, set_at").eq("league_id", leagueId);
  return error ? [] : (data ?? []);
}

/** The report with the overrides laid over it, each marked as the commissioner's. */
export function applyOverrides<T extends { name: string; status: string; detail?: string }>(
  report: readonly T[],
  overrides: readonly InjuryOverride[],
): (T | { name: string; status: string; detail: string; team: string; source: "commissioner" })[] {
  if (!overrides.length) return [...report];
  const byKey = new Map(overrides.map((o) => [normalizeName(o.player_name), o]));
  const out: (T | { name: string; status: string; detail: string; team: string; source: "commissioner" })[] = report.filter(
    (entry) => !byKey.has(normalizeName(entry.name)),
  );
  for (const o of overrides) {
    if (o.status === "active") continue;
    out.push({ name: o.player_name, status: WORD[o.status], detail: o.note || "Set by the commissioner", team: "", source: "commissioner" });
  }
  return out;
}
