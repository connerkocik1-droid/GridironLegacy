"use client";

import { useState } from "react";
import { Chips, GroupSkeleton, Note, RowGroup, type RowSpec } from "@/components/RowList";
import type { TenderLevel } from "@/lib/front-office/league/state";
import type { ExpiringRow, MarketRow } from "@/lib/front-office/league/office-views";
import { POSITIONS, type Pos } from "@/lib/front-office/types";
import NegotiationRoom from "./NegotiationRoom";
import { call, money, useFrontOffice, useView } from "./client";

type Filter = "ALL" | Pos;

const CLASS: Record<ExpiringRow["kind"], string> = { ufa: "UFA", rfa: "RFA", erfa: "ERFA" };
const TENDER: Record<TenderLevel, string> = {
  erfa: "Exclusive rights tender",
  rofr: "Right of first refusal tender",
  second: "Second-round tender",
  first: "First-round tender",
  transition: "Transition tender",
};

const STAGE_NOTE: Record<string, string> = {
  closed: "The market opens with the new league year. Start it from the bar below.",
  season: "The season is on. Free agents who are left can still be signed for the minimum or close to it.",
  "re-sign": "Re-signing window. Keep, tag or tender your own players before the market opens; anyone you let go becomes a free agent.",
  "free-agency": "The market is open. Offers are answered at the end of each round, and the best players go early.",
  draft: "The draft is on. Free agents who are left wait until it is over.",
  camp: "Free agency is over. Players still on the market will take less now.",
};

/**
 * Free agency: your expiring deals in the re-signing window, the open market
 * by position, and every signing around the league as it happens. Tapping a
 * player opens the negotiation room at the top of the page.
 */
export default function FreeAgencyTab() {
  const fo = useFrontOffice();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [talk, setTalk] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const { data: v, error } = useView("freeAgency", filter === "ALL" ? {} : { pos: filter });
  if (error) return <Note tag="ERROR" tone="warn">{error}</Note>;
  if (!v) return <><GroupSkeleton rows={4} /><GroupSkeleton rows={10} /></>;

  const busy = !!fo.busy;
  const act = (p: Promise<unknown>) => p.then(() => setFailed(null), (e: Error) => setFailed(e.message));
  const open = (id: string) => { setTalk(id); window.scrollTo({ top: 0, behavior: "smooth" }); };

  const expiringRow = (p: ExpiringRow): RowSpec => {
    const opts: NonNullable<RowSpec["opts"]> = [];
    if (!busy) {
      if (p.kind === "ufa") opts.push({ label: "Negotiate", onClick: () => open(p.id) });
      if (p.tag) {
        opts.push({ label: `Franchise tag, ${money(p.tag.franchise)}`, onClick: () => void act(call("tag", { id: p.id, kind: "franchise" })) });
        opts.push({ label: `Transition tag, ${money(p.tag.transition)}`, onClick: () => void act(call("tag", { id: p.id, kind: "transition" })) });
      }
      for (const [level, amount] of Object.entries(p.tenders) as Array<[TenderLevel, number]>) {
        opts.push({ label: `${TENDER[level]}, ${money(amount)}`, onClick: () => void act(call("tender", { id: p.id, level })) });
      }
      if (p.kind !== "ufa") opts.push({ label: "Negotiate a longer deal", onClick: () => open(p.id) });
    }
    return {
      key: p.id,
      tile: p.pos,
      title: p.name,
      tags: [{ label: CLASS[p.kind], tone: p.kind === "ufa" ? "warn" : "flat" }],
      sub: `${p.age} yrs · last cap hit ${money(p.lastHit)} · asks ${p.years} yr${p.years === 1 ? "" : "s"}`,
      val: p.ovr,
      valSub: p.ask ? `asks ${money(p.ask)}` : undefined,
      bigVal: true,
      hi: talk === p.id,
      opts,
      optNote: p.kind === "ufa"
        ? (v.tagUsed ? `You have tagged ${v.tagUsed} this year.` : "A tag keeps him for one year at the price shown.")
        : "A tender keeps him for a year; another club can sign him to an offer sheet, and you can match it.",
    };
  };

  const marketRow = (p: MarketRow): RowSpec => ({
    key: p.id,
    tile: p.pos,
    title: p.name,
    tags: [
      ...(p.restricted ? [{ label: `RFA · ${p.restricted.team}`, tone: "flat" as const }] : []),
      ...(p.interest ? [{ label: `${p.interest} OFFER${p.interest === 1 ? "" : "S"} IN`, tone: "live" as const }] : []),
      ...(p.walked ? [{ label: "WON'T TALK", tone: "warn" as const }] : []),
    ],
    sub: `${p.age} yrs${p.from ? ` · last with ${p.from}` : ""} · asks ${money(p.ask)} × ${p.years}`,
    val: p.ovr,
    valSub: p.pot > p.ovr ? `pot ${p.pot}` : undefined,
    bigVal: true,
    hi: talk === p.id,
    onClick: p.walked || busy ? undefined : () => open(p.id),
  });

  const marketOpen = v.stage === "free-agency" || v.stage === "camp" || v.stage === "season";

  return (
    <div>
      {failed ? <Note tag="COULDN'T" tone="warn">{failed}</Note> : null}
      <Note tag={v.roundLabel ? v.roundLabel.toUpperCase() : v.stage === "re-sign" ? "RE-SIGN" : "FREE AGENCY"}>
        {STAGE_NOTE[v.stage] ?? ""}
      </Note>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--ap-n300)", margin: "0 2px 12px" }}>
        <span>{v.roster} of {v.rosterLimit} on the roster</span>
        <span style={{ color: v.space < 0 ? "var(--ap-bad-text)" : "var(--ap-a200)" }}>{money(v.space)} of cap room</span>
      </div>
      {v.stage === "free-agency" ? (
        <div style={{ display: "flex", gap: 3, margin: "0 2px 12px" }}>
          {v.rounds.map((r, i) => (
            <div
              key={r}
              title={r}
              style={{ flex: 1, height: 4, borderRadius: 2, background: i <= v.round ? "var(--ap-a400)" : "var(--ap-n800)" }}
            />
          ))}
        </div>
      ) : null}

      {talk ? <NegotiationRoom id={talk} onClose={() => setTalk(null)} /> : null}

      {v.stage === "re-sign" ? (
        <RowGroup
          label="Your expiring deals"
          note={`${v.expiring.length}`}
          rows={v.expiring.map(expiringRow)}
          empty={{ title: "Nobody to re-sign", sub: "Every deal runs past this year." }}
        />
      ) : null}

      {v.stage !== "closed" ? (
        <>
          <Chips<Filter> label="Position" options={["ALL", ...POSITIONS]} value={filter} onChange={setFilter} />
          <RowGroup
            label={marketOpen ? "On the market" : "Who will be on the market"}
            note={`${v.market.length}${v.market.length >= 120 ? "+" : ""}`}
            rows={v.market.map(marketRow)}
            limit={25}
            empty={{ title: "Nobody left at this position" }}
          />
        </>
      ) : null}

      {v.signings.length ? (
        <RowGroup
          label="Around the league"
          rows={v.signings.map((s, i) => ({
            key: `${s.player}-${i}`,
            tile: s.team,
            tileTone: s.team === fo.meta?.team ? "me" : undefined,
            title: s.player,
            sub: `${s.pos}${s.from ? ` · from ${s.from}` : ""} · ${v.rounds[s.round] ?? ""}`,
            val: money(s.apy),
            valSub: `${s.years} yr${s.years === 1 ? "" : "s"}`,
            tight: true,
          }))}
          limit={12}
        />
      ) : null}
    </div>
  );
}
