"use client";

import { useState } from "react";
import { Chips, GroupSkeleton, Note, RowGroup, btnStyle, heroPanel, type RowSpec } from "@/components/RowList";
import type { DraftView, MadePickRow, ProspectRow } from "@/lib/front-office/league/draft-view";
import type { FoundDeal } from "@/lib/front-office/league/trades";
import type { DraftUntil } from "@/lib/front-office/worker-protocol";
import { POSITIONS, type Pos } from "@/lib/front-office/types";
import { call, useFrontOffice, useView } from "./client";

type Filter = "ALL" | Pos;

const LEVEL: Record<string, string> = { p4: "Power conference", g5: "Group of Five", fcs: "FCS", other: "Small school" };

const range = (r: [number, number]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);

const PHASE_NOTE: Record<DraftView["phase"], string> = {
  season: "Your scouts earn points every week of the season. Spend them on the prospects you want a sharper read on.",
  spring: "The combine is in and pro days are on. Order your board before the draft; your staff picks off it when you let them.",
  live: "The draft is on. Computer clubs pick off their own boards, which differ from yours.",
  done: "The last pick is in. Undrafted rookies go to free agency when you move on to camp.",
};

/** Reach or steal: how far from the media's rank a pick went. */
function value(p: MadePickRow): { label: string; tone: "warn" | "live" | "flat" } | null {
  const gap = p.media - p.pick;
  if (Math.abs(gap) < Math.max(12, p.pick * 0.35)) return null;
  return gap > 0 ? { label: "STEAL", tone: "live" } : { label: "REACH", tone: "warn" };
}

const pickRow = (p: MadePickRow): RowSpec => {
  const v = value(p);
  return {
    key: `pick-${p.pick}`,
    num: p.pick,
    tile: p.team,
    tileTone: p.mine ? "me" : undefined,
    title: p.name,
    tags: v ? [{ label: v.label, tone: v.tone }] : undefined,
    sub: `${p.pos} · ${p.school} · round ${p.round}`,
    val: `#${p.media}`,
    valSub: "media",
    tight: true,
  };
};

/**
 * The draft room: the class as your scouts see it, your board, pro days and
 * the combine in the spring, and the draft itself, pick by pick.
 */
export default function DraftTab() {
  const fo = useFrontOffice();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [failed, setFailed] = useState<string | null>(null);
  const { data: v, error } = useView("draft", filter === "ALL" ? {} : { pos: filter });
  if (error) return <Note tag="ERROR" tone="warn">{error}</Note>;
  if (!v) return <><GroupSkeleton rows={3} /><GroupSkeleton rows={10} /></>;

  const busy = !!fo.busy;
  const act = (p: Promise<unknown>) => p.then(() => setFailed(null), (e: Error) => setFailed(e.message));
  const sim = (until: DraftUntil) => void act(call("simDraft", { until }));
  const live = v.live;
  const mine = !!live?.onClock?.mine;
  const ranked = v.prospects.filter((p) => p.ranked).map((p) => p.id);

  const prospectRow = (p: ProspectRow): RowSpec => {
    const opts: NonNullable<RowSpec["opts"]> = [];
    if (!busy) {
      if (mine) opts.push({ label: `Draft ${p.name}`, onClick: () => void act(call("pick", { id: p.id })) });
      if (!live && v.bank >= v.scoutCost) opts.push({ label: `Scout him, ${v.scoutCost} points`, onClick: () => void act(call("scout", { id: p.id })) });
      if (v.phase !== "done") {
        opts.push({ label: "Top of my board", onClick: () => void act(call("setBoard", { order: [p.id, ...ranked.filter((x) => x !== p.id)] })) });
        if (p.ranked) {
          const i = ranked.indexOf(p.id);
          if (i > 0) {
            const order = [...ranked];
            [order[i - 1], order[i]] = [order[i], order[i - 1]];
            opts.push({ label: "Up one", onClick: () => void act(call("setBoard", { order })) });
          }
          opts.push({ label: "Off my order", tone: "warn", onClick: () => void act(call("setBoard", { order: ranked.filter((x) => x !== p.id) })) });
        }
      }
    }
    const c = p.combine;
    const detail: [string, string][] = [
      ["School", `${p.school} · ${LEVEL[p.level] ?? p.level} · ${p.region}`],
      ["Your points on him", `${p.points}`],
    ];
    if (c) {
      const bits = [
        c.height ? `${Math.floor(c.height / 12)}'${Math.round(c.height % 12)}"` : null,
        c.weight ? `${c.weight} lb` : null,
        c.forty ? `${c.forty.toFixed(2)} forty` : null,
        c.vertical ? `${c.vertical}" vertical` : null,
        c.bench ? `${c.bench} reps` : null,
        c.cone ? `${c.cone.toFixed(2)} cone` : null,
      ].filter(Boolean);
      if (bits.length) detail.push(["Combine", bits.join(" · ")]);
    }
    return {
      key: p.id,
      num: p.board,
      lit: p.ranked,
      tile: p.pos,
      title: p.name,
      tags: [{ label: `MEDIA #${p.media}`, tone: "flat" }],
      sub: `${p.school} · ${p.age} yrs${c?.forty ? ` · ${c.forty.toFixed(2)}` : ""}`,
      val: range(p.ovr),
      valSub: `pot ${range(p.pot)}`,
      bigVal: true,
      detail,
      opts,
      optNote: p.ovr[1] - p.ovr[0] > 6 ? "A wide read. More points narrow it." : undefined,
    };
  };

  return (
    <div>
      {failed ? <Note tag="COULDN'T" tone="warn">{failed}</Note> : null}

      {live ? (
        <div style={{ ...heroPanel, marginBottom: 12 }}>
          <div style={{ fontSize: 10, letterSpacing: ".16em", color: "var(--ap-a300)" }}>
            {live.onClock ? `ROUND ${live.onClock.round} · PICK ${live.onClock.pick} OF ${live.total}` : `THE ${v.season} DRAFT`}
          </div>
          <div style={{ fontSize: 20, fontStyle: "italic", margin: "4px 0 10px" }}>
            {live.onClock ? (mine ? "You're on the clock" : `${live.onClock.team} are on the clock`) : "The last pick is in"}
          </div>
          {live.onClock ? (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {mine ? (
                <button type="button" className="gl-press" disabled={busy} style={btnStyle(true, undefined, busy)} onClick={() => sim("next")}>
                  LET THE STAFF PICK
                </button>
              ) : (
                <>
                  <button type="button" className="gl-press" disabled={busy} style={btnStyle(true, undefined, busy)} onClick={() => sim("user")}>
                    SIM TO MY PICK
                  </button>
                  <button type="button" className="gl-press" disabled={busy} style={btnStyle(false, undefined, busy)} onClick={() => sim("next")}>
                    NEXT PICK
                  </button>
                </>
              )}
              <button type="button" className="gl-press" disabled={busy} style={btnStyle(false, "quiet", busy)} onClick={() => sim("end")}>
                SIM THE DRAFT
              </button>
            </div>
          ) : null}
          {live.onClock ? <DraftDeals season={v.season} slot={live.onClock} mine={mine} busy={busy} /> : null}
        </div>
      ) : (
        <Note tag={v.phase === "spring" ? "SPRING" : "SCOUTING"}>{PHASE_NOTE[v.phase]}</Note>
      )}

      {live ? (
        <>
          <RowGroup
            label="Your picks"
            note={`${live.mine.length}`}
            rows={live.mine.map((p) => ({
              key: `mine-${p.pick}`,
              num: p.pick,
              tile: p.team,
              tileTone: "me",
              title: p.name ?? `Round ${p.round}`,
              sub: p.name ? `${p.pos} · round ${p.round}` : "Still to come",
              lit: !!p.name,
              tight: true,
            }))}
            empty={{ title: "You have no picks in this draft" }}
          />
          {live.made.length ? <RowGroup label="Just picked" rows={live.made.map(pickRow)} limit={6} /> : null}
          {live.next.length ? (
            <RowGroup
              label="Coming up"
              rows={live.next.map((s) => ({ key: `next-${s.pick}`, num: s.pick, tile: s.team, tileTone: s.mine ? "me" : undefined, title: s.team, sub: `Round ${s.round}`, tight: true }))}
              limit={8}
            />
          ) : null}
        </>
      ) : null}

      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--ap-n300)", margin: "0 2px 12px" }}>
        <span>{v.season} class · {v.classSize} prospects{v.combineHeld ? " · combine in" : ""}</span>
        <span style={{ color: "var(--ap-a200)" }}>{v.bank} scouting points · +{v.weekly} a week</span>
      </div>

      {v.phase !== "done" ? (
        <>
          <Chips<Filter> label="Position" options={["ALL", ...POSITIONS]} value={filter} onChange={setFilter} />
          <RowGroup
            label={live ? "Your board" : "The class, by your board"}
            note={`${v.prospects.length}${v.prospects.length >= 150 ? "+" : ""}`}
            rows={v.prospects.map(prospectRow)}
            limit={30}
            empty={{ title: "Nobody left at this position" }}
          />
        </>
      ) : null}

      {v.canProDay ? (
        <RowGroup
          label="Pro days"
          note={`${v.proDayCost} points each`}
          rows={v.schools.map((s) => ({
            key: `pd-${s.school}`,
            title: s.school,
            sub: `${s.prospects} prospect${s.prospects === 1 ? "" : "s"} in the media's top 200`,
            tags: s.visited ? [{ label: "VISITED", tone: "flat" as const }] : undefined,
            tight: true,
            opts: s.visited || busy || v.bank < v.proDayCost ? undefined
              : [{ label: `Send the scouts, ${v.proDayCost} points`, onClick: () => void act(call("proDay", { school: s.school })) }],
          }))}
          limit={8}
        />
      ) : null}

      {!live ? (
        <RowGroup
          label="Your scouts"
          rows={v.scouts.map((s) => ({
            key: `scout-${s.name}`,
            title: s.name,
            sub: `Knows the ${s.region}`,
            val: s.skill,
            valSub: "skill",
            tight: true,
          }))}
        />
      ) : null}

      {v.recap ? (
        <RowGroup
          label={`The ${v.recap.season} draft: the first round and yours`}
          rows={v.recap.picks.map(pickRow)}
          limit={12}
        />
      ) : null}
    </div>
  );
}

/**
 * Draft-day dealing from the clock: offers to move down when you're up, or
 * the price of jumping the club that is. Taking one sends it to the other GM.
 */
function DraftDeals({ season, slot, mine, busy }: { season: number; slot: NonNullable<NonNullable<DraftView["live"]>["onClock"]>; mine: boolean; busy: boolean }) {
  const [deals, setDeals] = useState<{ pick: number; list: FoundDeal[] } | null>(null);
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null);
  const id = `pk:${season}:live:${slot.pick}`;
  const shown = deals?.pick === slot.pick ? deals.list : null;
  const look = () => {
    setSaid(null);
    const find = mine ? { kind: "shop" as const, id } : { kind: "target" as const, partner: slot.team, id };
    call("tradeFinder", { find }).then((list) => setDeals({ pick: slot.pick, list }), (e: Error) => setSaid({ text: e.message, ok: false }));
  };
  const take = (d: FoundDeal) => {
    call("proposeTrade", { deal: { partner: d.partner, give: d.give, get: d.get } }).then(
      (line) => { setSaid({ text: line, ok: true }); setDeals(null); },
      (e: Error) => setSaid({ text: e.message, ok: false }),
    );
  };
  return (
    <div style={{ marginTop: 10 }}>
      <button type="button" className="gl-press" disabled={busy} style={btnStyle(false, undefined, busy)} onClick={look}>
        {mine ? "TAKE CALLS ON THIS PICK" : `TRADE UP WITH ${slot.team}`}
      </button>
      {said ? <div style={{ fontSize: 12, marginTop: 8, color: said.ok ? "var(--ap-a200)" : "var(--ap-warn-text)" }}>{said.text}</div> : null}
      {shown ? (
        <div style={{ marginTop: 8 }}>
          <RowGroup
            label={mine ? "Offers for the pick" : `What ${slot.team} would take`}
            note={`${shown.length}`}
            rows={shown.map((d, i) => ({
              key: `dd-${i}`,
              tile: d.partner,
              title: `You get ${d.getLabels.join(", ")}`,
              sub: `You send ${d.giveLabels.join(", ")}`,
              val: `${d.edge >= 0 ? "+" : ""}${d.edge.toFixed(1)}`,
              valSub: "your staff",
              opts: busy ? [] : [{ label: "Make the deal", onClick: () => take(d) }],
            }))}
            empty={{ title: "No takers", sub: "Nobody will deal for this pick right now." }}
          />
        </div>
      ) : null}
    </div>
  );
}
