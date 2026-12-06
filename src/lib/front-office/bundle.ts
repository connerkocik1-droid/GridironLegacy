/**
 * A season bundle: everything a new save needs to start at one week.
 *
 * Bundles are built offline by scripts/front-office/build.mts from public
 * data and loaded by the game as static files. This file holds their shape
 * and the checks every bundle must pass before it ships; the checks run in
 * the build and in front-office-bundles.test.mts.
 */
import { capHit, capSheet, type Contract } from "./contracts";
import type { DraftClassData } from "./classes";
import { eraFor } from "./eras";
import { POSITIONS, type Pos } from "./types";

export const BUNDLE_VERSION = 1;

export interface BundlePlayer {
  id: string;
  name: string;
  pos: Pos;
  born: string | null;
  team: string | null;
  /** ACT active, RES reserve lists (IR, PUP, suspended), DEV practice squad, FA free agent. */
  status: "ACT" | "RES" | "DEV" | "FA";
  ovr: number;
  pot: number;
  /** 0 to 1: how much of a record the rating rests on. */
  confidence: number;
  attrs: Record<string, number>;
  archetype: string;
  exp: number;
  pick: number | null;
  draftYear: number | null;
  college: string | null;
  contract: Contract | null;
  /** Cap figure this season as the league recorded it, thousands. */
  capHitActual: number | null;
}

export interface BundleTeam {
  abbr: string;
  headCoach: string | null;
}

export interface BundleGame {
  id: string;
  week: number;
  type: "REG" | "WC" | "DIV" | "CON" | "SB";
  date: string;
  away: string;
  home: string;
  awayScore: number | null;
  homeScore: number | null;
  roof: string | null;
  surface: string | null;
  temp: number | null;
  wind: number | null;
}

export interface SeasonBundle {
  version: number;
  season: number;
  week: number;
  builtAt: string;
  sources: string[];
  teams: BundleTeam[];
  players: BundlePlayer[];
  schedule: BundleGame[];
  /** Notes on anything approximated, for the About screen. */
  notes: string[];
  /** Real draft classes after this season, when the build had them (older bundles have none). */
  classes?: DraftClassData[];
}

export interface BundleIssue { level: "error" | "warn"; message: string }

/**
 * The rules a bundle has to meet. Errors block a build; warnings are
 * printed in the build report.
 */
export function checkBundle(b: SeasonBundle): BundleIssue[] {
  const issues: BundleIssue[] = [];
  const err = (message: string) => issues.push({ level: "error", message });
  const warn = (message: string) => issues.push({ level: "warn", message });
  const era = eraFor(b.season);

  if (b.teams.length !== 32) err(`${b.teams.length} teams, expected 32`);
  const ids = new Set<string>();
  for (const p of b.players) {
    if (ids.has(p.id)) err(`player ${p.id} appears twice`);
    ids.add(p.id);
    if (!POSITIONS.includes(p.pos)) err(`${p.name}: unknown position ${p.pos}`);
    if (!(p.ovr >= 40 && p.ovr <= 99)) err(`${p.name}: overall ${p.ovr} out of range`);
    if (p.pot < p.ovr) err(`${p.name}: potential below overall`);
  }

  for (const t of b.teams) {
    const roster = b.players.filter((p) => p.team === t.abbr);
    const active = roster.filter((p) => p.status === "ACT");
    const lo = b.week === 0 ? 53 : 46;
    // From 2020 a team can elevate two practice-squad players for a game.
    const hi = b.week === 0 ? era.offseasonRoster : era.activeRoster + (b.season >= 2020 ? 2 : 0);
    if (active.length < lo || active.length > hi) {
      (b.week === 0 ? err : warn)(`${t.abbr}: ${active.length} active players, expected ${lo} to ${hi}`);
    }
    const missing = active.filter((p) => !p.born).length;
    if (missing > 2) warn(`${t.abbr}: ${missing} active players without a birthday`);
    const unsigned = active.filter((p) => !p.contract).length;
    if (unsigned > 3) warn(`${t.abbr}: ${unsigned} active players without a contract`);
    const qbs = active.filter((p) => p.pos === "QB").length;
    if (qbs < 1) err(`${t.abbr}: no quarterback`);
    const contracts = roster.map((p) => p.contract).filter((c): c is Contract => !!c);
    const sheet = capSheet(contracts, [], b.season, { offseason: b.week === 0 });
    if (sheet.used + sheet.space !== sheet.adjusted) err(`${t.abbr}: cap used plus space does not equal the adjusted cap`);
    if (sheet.used > era.cap * 1.12) warn(`${t.abbr}: ${Math.round(sheet.used / 1000)}M in cap charges against a ${Math.round(era.cap / 1000)}M cap`);
  }

  for (const p of b.players) {
    if (p.contract && p.capHitActual != null) {
      const hit = capHit(p.contract, b.season);
      if (Math.abs(hit - p.capHitActual) > 50) err(`${p.name}: contract cap hit ${hit} does not match the recorded ${p.capHitActual}`);
    }
  }
  const reg = b.schedule.filter((g) => g.type === "REG");
  const expectedGames = (32 * era.regularSeasonGames) / 2;
  // One cancelled game (2022, Buffalo at Cincinnati) is real; more is a bug.
  if (reg.length !== expectedGames) {
    (Math.abs(reg.length - expectedGames) > 1 ? err : warn)(`${reg.length} regular-season games, expected ${expectedGames}`);
  }
  return issues;
}
