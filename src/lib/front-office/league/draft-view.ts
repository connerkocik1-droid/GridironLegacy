/**
 * The draft room's view: the class with the user's reads, the scouts and
 * their points, pro days, and the draft itself while it is on. Like the
 * other views it reads the state and changes nothing.
 */
import type { Combine, Level } from "../classes";
import { seasonAge } from "../ratings";
import type { Pos } from "../types";
import {
  PRO_DAY_COST, SCOUT_COST, classOf, onTheClock, pointsOn, upcomingClass, userBoard, weeklyPoints,
} from "./draft";
import type { LeagueState } from "./state";

export interface ProspectRow {
  id: string;
  name: string;
  pos: Pos;
  age: number;
  school: string;
  level: Level;
  region: string;
  /** Where the media has him. */
  media: number;
  /** Where he is on the user's board. */
  board: number;
  /** True when the user has put him in order by hand. */
  ranked: boolean;
  ovr: [number, number];
  pot: [number, number];
  /** The user's own scouting points on him, pro day included. */
  points: number;
  /** The combine numbers, once the combine is held. */
  combine: Combine | null;
}

export interface DraftSlotRow { pick: number; round: number; team: string; mine: boolean }

export interface MadePickRow extends DraftSlotRow {
  name: string;
  pos: Pos;
  school: string;
  /** Where the media had him: below the pick is a reach, above it a steal. */
  media: number;
}

export interface DraftView {
  /** The spring of the class shown. */
  season: number;
  /** "season": scouting in the fall; "spring": combine and pro days; "live": the draft is on; "done": the last pick is in. */
  phase: "season" | "spring" | "live" | "done";
  combineHeld: boolean;
  bank: number;
  weekly: number;
  scoutCost: number;
  proDayCost: number;
  scouts: Array<{ name: string; skill: number; region: string }>;
  prospects: ProspectRow[];
  /** How many prospects are in the class, before the filter and the cut. */
  classSize: number;
  /** Schools with the most prospects near the top of the board, for pro days. */
  schools: Array<{ school: string; prospects: number; visited: boolean }>;
  canProDay: boolean;
  live: {
    onClock: DraftSlotRow | null;
    next: DraftSlotRow[];
    made: MadePickRow[];
    mine: Array<DraftSlotRow & { name: string | null; pos: Pos | null }>;
    at: number;
    total: number;
  } | null;
  /** The last draft: the first round and the user's picks. */
  recap: { season: number; picks: MadePickRow[] } | null;
}

const SHOWN = 150;

export function draftView(state: LeagueState, pos?: Pos): DraftView {
  const me = state.userTeam;
  const d = state.draft;
  const season = d ? d.season : upcomingClass(state);
  const off = state.offseason;
  const phase: DraftView["phase"] = d ? (onTheClock(state) ? "live" : "done")
    : state.phase === "offseason" && off && off.stage !== "camp" ? "spring" : "season";
  const s = state.scouting;
  const combineHeld = s.combineHeld === season;

  const board = userBoard(state, season);
  const hand = new Set(s.board);
  const cls = classOf(state, season);
  const rows: ProspectRow[] = [];
  board.forEach((b, i) => {
    const p = state.prospects[b.id];
    if (!p || (pos && p.pos !== pos)) return;
    if (rows.length >= SHOWN) return;
    rows.push({
      id: p.id, name: p.name, pos: p.pos, age: seasonAge(p.born, season), school: p.school, level: p.level, region: p.region,
      media: p.media, board: i + 1, ranked: hand.has(p.id), ovr: b.read.ovr, pot: b.read.pot,
      points: pointsOn(state, me, p), combine: combineHeld ? p.combine : null,
    });
  });

  // Pro day schools: where the top 200 by the media come from.
  const counts = new Map<string, number>();
  for (const p of cls) if (p.media <= 200) counts.set(p.school, (counts.get(p.school) ?? 0) + 1);
  const schools = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 24)
    .map(([school, prospects]) => ({ school, prospects, visited: s.proDays.includes(school) }));

  const nameOf = (id: string | null) => (id ? state.players[id] : null);
  let live: DraftView["live"] = null;
  if (d) {
    const slot = (x: (typeof d.picks)[number]): DraftSlotRow => ({ pick: x.pick, round: x.round, team: x.team, mine: x.team === me });
    const made = d.picks.slice(0, d.at).reverse().slice(0, 16).map((x) => {
      const pl = nameOf(x.player)!;
      return { ...slot(x), name: pl.name, pos: pl.pos, school: pl.college ?? "", media: x.media ?? 0 };
    });
    live = {
      onClock: d.at < d.picks.length ? slot(d.picks[d.at]) : null,
      next: d.picks.slice(d.at + 1, d.at + 9).map(slot),
      made,
      mine: d.picks.filter((x) => x.team === me).map((x) => {
        const pl = nameOf(x.player);
        return { ...slot(x), name: pl?.name ?? null, pos: pl?.pos ?? null };
      }),
      at: d.at,
      total: d.picks.length,
    };
  }

  const last = state.drafts[state.drafts.length - 1];
  const recap = !d && last
    ? {
      season: last.season,
      picks: last.picks.filter((x) => x.round === 1 || x.team === me)
        .map((x) => ({ pick: x.pick, round: x.round, team: x.team, mine: x.team === me, name: x.name, pos: x.pos, school: x.school, media: x.media })),
    }
    : null;

  return {
    season, phase, combineHeld, bank: s.bank,
    weekly: weeklyPoints(state.teams[me]?.scouts),
    scoutCost: SCOUT_COST, proDayCost: PRO_DAY_COST,
    scouts: (state.teams[me]?.scouts ?? []).map((x) => ({ name: x.name, skill: Math.round(x.skill * 100), region: x.region })),
    prospects: rows,
    classSize: cls.length,
    schools,
    canProDay: phase === "spring",
    live,
    recap,
  };
}

