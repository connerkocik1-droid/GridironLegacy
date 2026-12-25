"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Chips, GroupSkeleton, Note, RowGroup, btnStyle, ink, tint, type RowSpec } from "@/components/RowList";
import type { AssetRow, Deal, FoundDeal, TradePreview } from "@/lib/front-office/league/trades";
import { POSITIONS, type Pos } from "@/lib/front-office/types";
import type { TradeFinder } from "@/lib/front-office/worker-protocol";
import { call, money, useFrontOffice, useView } from "./client";

type Side = "mine" | "theirs";
type Find = "none" | "position";

const MODE: Record<string, string> = { contend: "Contending", balanced: "In the middle", rebuild: "Rebuilding" };

const panel: CSSProperties = {
  padding: "10px 11px",
  marginBottom: 12,
  borderRadius: 6,
  background: `linear-gradient(160deg,${tint(8)},${ink(2)})`,
  border: `1px solid ${ink(9)}`,
};

/**
 * The trade desk: pick a club, put players and picks from both sides on the
 * table, and the other GM's read fills a meter as you build. "What would it
 * take" fills in your side; the block shows offers for your players; the
 * finder looks across the league for a starter at a position. Every club's
 * deals are listed under it.
 */
export default function TradesTab() {
  const fo = useFrontOffice();
  const [partner, setPartner] = useState<string | undefined>(undefined);
  const [give, setGive] = useState<string[]>([]);
  const [get, setGet] = useState<string[]>([]);
  const [read, setRead] = useState<{ key: string; p: TradePreview } | null>(null);
  const [found, setFound] = useState<{ title: string; deals: FoundDeal[] } | null>(null);
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null);
  const [finding, setFinding] = useState(false);
  const [find, setFind] = useState<Find>("none");
  const { data: v, error } = useView("trades", partner ? { partner } : {});

  const deal: Deal | null = v ? { partner: v.partner, give, get } : null;
  const empty = !give.length && !get.length;
  const dealKey = `${fo.version}:${JSON.stringify(deal)}`;
  useEffect(() => {
    if (!deal || empty) return;
    let live = true;
    call("tradePreview", { deal }).then((p) => { if (live) setRead({ key: dealKey, p }); }, () => {});
    return () => { live = false; };
    // dealKey stands for the deal and the league's version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealKey]);
  const preview = !empty && read?.key === dealKey ? read.p : null;

  if (error) return <Note tag="ERROR" tone="warn">{error}</Note>;
  if (!v) return <><GroupSkeleton rows={3} /><GroupSkeleton rows={10} /></>;

  const busy = !!fo.busy || finding;
  const partnerInfo = v.partners.find((p) => p.abbr === v.partner);
  const toggle = (side: Side, id: string) => {
    setSaid(null);
    const [list, setList] = side === "mine" ? [give, setGive] : [get, setGet];
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };
  const switchPartner = (abbr: string) => {
    setPartner(abbr); setGive([]); setGet([]); setSaid(null); setFound(null);
  };
  const look = (title: string, f: TradeFinder) => {
    setFinding(true); setSaid(null);
    call("tradeFinder", { find: f }).then(
      (deals) => setFound({ title, deals }),
      (e: Error) => setSaid({ text: e.message, ok: false }),
    ).finally(() => setFinding(false));
  };
  const load = (d: Deal) => {
    setPartner(d.partner); setGive(d.give); setGet(d.get); setFound(null); setSaid(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const send = () => {
    if (!deal) return;
    call("proposeTrade", { deal }).then(
      (line) => { setSaid({ text: line, ok: true }); setGive([]); setGet([]); },
      (e: Error) => setSaid({ text: e.message, ok: false }),
    );
  };
  const toggleBlock = (id: string) => {
    const next = v.block.includes(id) ? v.block.filter((x) => x !== id) : [...v.block, id];
    void call("setBlock", { ids: next }).catch(() => {});
  };

  const assetRow = (side: Side) => (a: AssetRow): RowSpec => {
    const on = (side === "mine" ? give : get).includes(a.id);
    const opts: NonNullable<RowSpec["opts"]> = [];
    if (!busy && v.window.open) {
      opts.push({ label: on ? "Take off the table" : "Put on the table", onClick: () => toggle(side, a.id) });
      if (side === "theirs") opts.push({ label: "What would it take?", onClick: () => look(`For ${a.label}`, { kind: "target", partner: v.partner, id: a.id }) });
      if (side === "mine") opts.push({ label: "Who'd want him?", onClick: () => look(`Offers for ${a.label}`, { kind: "shop", id: a.id }) });
    }
    if (side === "mine" && a.kind === "player" && !busy) {
      opts.push({ label: a.onBlock ? "Take off the block" : "Put on the block", onClick: () => toggleBlock(a.id) });
    }
    return {
      key: `${side}-${a.id}`,
      tile: a.kind === "pick" ? "PK" : a.pos,
      title: a.label,
      tags: [
        ...(on ? [{ label: "IN THE DEAL", tone: "live" as const }] : []),
        ...(a.onBlock ? [{ label: "ON THE BLOCK", tone: "flat" as const }] : []),
      ],
      sub: a.capHit ? `${a.sub} · ${money(a.capHit)}` : a.sub,
      val: a.value.toFixed(1),
      valSub: "value",
      hi: on,
      opts,
    };
  };

  const meter = preview ? Math.max(0, Math.min(1.2, preview.meter)) : 0;
  const edge = preview ? preview.myGets - preview.myGives : 0;

  return (
    <div>
      <Note tag={v.window.open ? "TRADES OPEN" : "TRADES CLOSED"} tone={v.window.open ? "accent" : "warn"}>{v.window.note}</Note>
      {said ? <Note tag={said.ok ? "DONE" : "NO DEAL"} tone={said.ok ? "accent" : "warn"}>{said.text}</Note> : null}

      <Chips<string>
        label="Club"
        options={v.partners.map((p) => ({ value: p.abbr, label: p.abbr }))}
        value={v.partner}
        onChange={switchPartner}
      />
      {partnerInfo ? (
        <div style={{ fontSize: 11, color: "var(--ap-n300)", margin: "0 2px 12px" }}>
          {partnerInfo.name} · {MODE[partnerInfo.mode]} · {money(partnerInfo.capSpace)} of cap room
          {partnerInfo.traits.length ? ` · GM: ${partnerInfo.traits.join(", ")}` : ""}
        </div>
      ) : null}

      <div style={panel}>
        <div style={{ fontSize: 10, letterSpacing: ".16em", color: "var(--ap-a300)" }}>ON THE TABLE</div>
        <div style={{ display: "flex", gap: 12, marginTop: 6, fontSize: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ color: "var(--ap-n300)", fontSize: 10, letterSpacing: ".1em" }}>YOU SEND</div>
            {give.length ? give.map((id) => <div key={id}>{v.mine.find((a) => a.id === id)?.label ?? id}</div>) : <div style={{ color: "var(--ap-n500)" }}>Nothing yet</div>}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ color: "var(--ap-n300)", fontSize: 10, letterSpacing: ".1em" }}>{v.partner} SEND</div>
            {get.length ? get.map((id) => <div key={id}>{v.theirs.find((a) => a.id === id)?.label ?? id}</div>) : <div style={{ color: "var(--ap-n500)" }}>Nothing yet</div>}
          </div>
        </div>
        {preview ? (
          <>
            <div aria-label="Their interest" style={{ height: 6, borderRadius: 3, background: "var(--ap-n800)", marginTop: 10, overflow: "hidden" }}>
              <div style={{ width: `${Math.round((meter / 1.2) * 100)}%`, height: "100%", background: preview.accept ? "var(--ap-a400)" : meter >= 0.85 ? "var(--ap-warn-text)" : "var(--ap-n500)" }} />
            </div>
            <div style={{ fontSize: 12, marginTop: 6 }}>{preview.line}</div>
            <div style={{ fontSize: 11, color: "var(--ap-n300)", marginTop: 4 }}>
              Your staff: you get {preview.myGets.toFixed(1)}, you give {preview.myGives.toFixed(1)} ({edge >= 0 ? "+" : ""}{edge.toFixed(1)}).
              {" "}Cap room after: you {money(preview.capAfter.me)}, {v.partner} {money(preview.capAfter.them)}.
            </div>
          </>
        ) : null}
        <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
          <button type="button" className="gl-press" disabled={busy || !preview?.accept} style={btnStyle(true, undefined, busy || !preview?.accept)} onClick={send}>
            SEND THE OFFER
          </button>
          <button
            type="button"
            className="gl-press"
            disabled={busy || !v.window.open || !get.length}
            style={btnStyle(false, undefined, busy || !v.window.open || !get.length)}
            onClick={() => deal && look("Your side, filled in", { kind: "complete", deal })}
          >
            WHAT WOULD IT TAKE?
          </button>
          {give.length || get.length ? (
            <button type="button" className="gl-press" disabled={busy} style={btnStyle(false, "quiet", busy)} onClick={() => { setGive([]); setGet([]); }}>
              CLEAR
            </button>
          ) : null}
        </div>
      </div>

      {finding ? <Note tag="LOOKING">Calling around the league…</Note> : null}
      {found ? (
        <RowGroup
          label={found.title}
          note={`${found.deals.length}`}
          rows={found.deals.map((d, i) => ({
            key: `found-${i}`,
            tile: d.partner,
            title: `You get ${d.getLabels.join(", ")}`,
            sub: `You send ${d.giveLabels.join(", ") || "nothing"}`,
            val: `${d.edge >= 0 ? "+" : ""}${d.edge.toFixed(1)}`,
            valSub: "your staff",
            onClick: busy ? undefined : () => load(d),
          }))}
          empty={{ title: "Nobody bites", sub: "No club would make that deal right now." }}
        />
      ) : null}

      <Chips<Find | Pos>
        label="Find a starter"
        options={[{ value: "none", label: "FIND A STARTER" }, ...POSITIONS.filter((p) => p !== "K" && p !== "P")]}
        value={find}
        onChange={(p) => {
          if (p === "none") { setFind("none"); return; }
          setFind("position");
          look(`Starters at ${p} you could get`, { kind: "position", pos: p as Pos });
        }}
      />

      <RowGroup label={`${v.partner}`} note={`${v.theirs.length}`} rows={v.theirs.map(assetRow("theirs"))} limit={20} />
      <RowGroup label="Yours" note={`${v.mine.length}`} rows={v.mine.map(assetRow("mine"))} limit={20} />

      {v.recent.length ? (
        <RowGroup
          label="Around the league"
          rows={v.recent.map((r, i) => ({
            key: `deal-${i}`,
            tile: r.mine ? fo.meta?.team : "TR",
            tileTone: r.mine ? "me" : undefined,
            title: r.text,
            sub: r.when,
            tight: true,
          }))}
          limit={10}
        />
      ) : null}
    </div>
  );
}
