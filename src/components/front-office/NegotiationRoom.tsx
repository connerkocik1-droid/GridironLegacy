"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Chips, Note, btnStyle, heroPanel, ink } from "@/components/RowList";
import type { TalkResult } from "@/lib/front-office/league/moves";
import type { OfferPreview } from "@/lib/front-office/league/office-views";
import type { Offer } from "@/lib/front-office/negotiation";
import { call, money, useFrontOffice, useView } from "./client";

const KIND: Record<string, string> = { "re-sign": "Re-signing", "free-agent": "Free agent", extension: "Extension" };
const CARES: Record<string, string> = {
  money: "the money", winning: "a club that wins", role: "a starting job", loyalty: "staying where he is",
};

const cell: CSSProperties = { padding: "4px 6px", textAlign: "right", fontVariantNumeric: "tabular-nums" };
const round5 = (k: number) => Math.max(0, Math.round(k / 5) * 5);

/** Shares the offer is built from, so the controls stay a few taps. */
interface Shape { years: number; apy: number; bonus: number; guarantee: number; voidYears: number }

const toOffer = (s: Shape): Offer => {
  const total = s.apy * s.years;
  const signingBonus = round5(total * s.bonus);
  return {
    years: s.years,
    apy: round5(s.apy),
    signingBonus,
    guaranteed: Math.max(signingBonus, round5(total * s.guarantee)),
    voidYears: s.voidYears || undefined,
  };
};

const fromOffer = (o: Offer): Shape => {
  const total = Math.max(1, o.apy * o.years);
  const bonus = [0, 0.2, 0.3, 0.4, 0.5].reduce((b, x) => (Math.abs(x - o.signingBonus / total) < Math.abs(b - o.signingBonus / total) ? x : b), 0.3);
  const guarantee = Math.min(1, Math.max(bonus, o.guaranteed / total));
  return { years: o.years, apy: o.apy, bonus, guarantee, voidYears: o.voidYears ?? 0 };
};

/**
 * The negotiation room: build an offer, see what it does to the cap this year
 * and every year of the deal, and hear what he says back. His counter can be
 * taken with one tap; walk away by closing the room.
 */
export default function NegotiationRoom({ id, onClose }: { id: string; onClose: () => void }) {
  const fo = useFrontOffice();
  const { data: v, error } = useView("talk", { id });
  const [shape, setShape] = useState<Shape | null>(null);
  const [preview, setPreview] = useState<OfferPreview | null>(null);
  const [answer, setAnswer] = useState<TalkResult | null>(null);
  const [startedFor, setStartedFor] = useState<string | null>(null);

  // Start from his ask whenever a new player sits down.
  if (v && startedFor !== v.id) {
    setStartedFor(v.id);
    setShape(fromOffer(v.opening));
    setAnswer(null);
  }

  const offer = shape ? toOffer(shape) : null;
  const key = offer ? JSON.stringify(offer) : "";
  useEffect(() => {
    if (!key) return;
    let live = true;
    const t = setTimeout(() => {
      call("preview", { id, offer: JSON.parse(key) as Offer }).then((p) => { if (live) setPreview(p); }, () => {});
    }, 120);
    return () => { live = false; clearTimeout(t); };
  }, [id, key]);

  if (error) {
    return (
      <div style={{ ...heroPanel, padding: 12, marginBottom: 10 }}>
        <Note tag="TALKS" tone="warn">{error}</Note>
        <button type="button" className="gl-press" style={btnStyle(false, "quiet")} onClick={onClose}>CLOSE</button>
      </div>
    );
  }
  if (!v || !shape || !offer) return <div style={{ ...heroPanel, padding: 12, marginBottom: 10, fontSize: 12 }}>Getting his agent on the phone…</div>;

  const q = v.quote;
  const step = Math.max(50, round5(q.apy * 0.025));
  const set = (patch: Partial<Shape>) => { setShape({ ...shape, ...patch }); setAnswer(null); };
  const send = () => {
    call("offer", { id, offer }).then((r) => {
      setAnswer(r);
      if (r.counter) setShape(fromOffer(r.counter));
    }, () => {});
  };
  const done = answer?.accept;
  const busy = !!fo.busy;

  return (
    <div style={{ ...heroPanel, padding: "12px 12px 13px", marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 10, letterSpacing: ".18em", color: "var(--ap-a300)" }}>
            {KIND[v.kind].toUpperCase()} · {v.pos} · {v.age} YRS · {v.ovr} OVR{v.pot > v.ovr ? ` · POT ${v.pot}` : ""}
          </div>
          <div style={{ fontSize: 20, fontStyle: "italic", fontWeight: 500, marginTop: 4 }}>{v.name}</div>
          <div style={{ fontSize: 11, color: "var(--ap-n300)", marginTop: 4, lineHeight: 1.5 }}>
            Asks {money(q.apy)} a year for {q.years} year{q.years === 1 ? "" : "s"}, about {Math.round(q.guaranteedShare * 100)}% guaranteed.
            {" "}Cares most about {CARES[q.priority]}.
            {q.interest ? ` ${q.interest} club${q.interest === 1 ? " has" : "s have"} an offer in.` : ""}
            {q.restricted ? ` Restricted: ${q.restricted} can match.` : ""}
            {q.rounds ? ` You have made ${q.rounds} offer${q.rounds === 1 ? "" : "s"}.` : ""}
          </div>
        </div>
        <button type="button" className="gl-press" style={btnStyle(false, "quiet")} onClick={onClose} aria-label="Leave the negotiation">✕</button>
      </div>

      {v.current ? (
        <div style={{ fontSize: 11, color: "var(--ap-n500)", marginTop: 8 }}>
          His deal now: {v.current.filter((y) => y.capHit).map((y) => `${y.season} ${money(y.capHit)}`).join(" · ")}. The new years start after it.
        </div>
      ) : null}

      <div style={{ marginTop: 10 }}>
        <Chips<string>
          label={v.kind === "extension" ? "New years" : "Years"}
          options={["1", "2", "3", "4", "5", "6"]}
          value={String(shape.years)}
          onChange={(x) => set({ years: Number(x) })}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "2px 2px 8px" }}>
          <span style={{ fontSize: 10, letterSpacing: ".14em", color: "var(--ap-n500)", width: 70 }}>PER YEAR</span>
          <button type="button" className="gl-press" style={btnStyle(false)} disabled={done} onClick={() => set({ apy: Math.max(q.minimum, shape.apy - step) })} aria-label="Less per year">−</button>
          <span style={{ fontSize: 18, fontStyle: "italic", minWidth: 76, textAlign: "center" }}>{money(offer.apy)}</span>
          <button type="button" className="gl-press" style={btnStyle(false)} disabled={done} onClick={() => set({ apy: shape.apy + step })} aria-label="More per year">+</button>
          <span style={{ fontSize: 10, color: "var(--ap-n500)" }}>{Math.round((offer.apy / Math.max(1, q.apy)) * 100)}% of his ask</span>
        </div>
        <Chips<string>
          label="Signing bonus"
          options={["0", "0.2", "0.3", "0.4", "0.5"].map((x) => ({ value: x, label: `${Math.round(Number(x) * 100)}%` }))}
          value={String(shape.bonus)}
          onChange={(x) => set({ bonus: Number(x), guarantee: Math.max(shape.guarantee, Number(x)) })}
        />
        <Chips<string>
          label="Guaranteed"
          options={["0.25", "0.4", "0.6", "0.8", "1"].map((x) => ({ value: x, label: `${Math.round(Number(x) * 100)}%` }))}
          value={String([0.25, 0.4, 0.6, 0.8, 1].reduce((b, x) => (Math.abs(x - shape.guarantee) < Math.abs(b - shape.guarantee) ? x : b), 0.4))}
          onChange={(x) => set({ guarantee: Math.max(shape.bonus, Number(x)) })}
        />
        <Chips<string>
          label="Void years"
          options={["0", "1", "2", "3"]}
          value={String(shape.voidYears)}
          onChange={(x) => set({ voidYears: Number(x) })}
        />
      </div>

      {preview ? (
        <div style={{ marginTop: 6, borderTop: `1px solid ${ink(8)}`, paddingTop: 8 }}>
          <div style={{ fontSize: 11, color: "var(--ap-n300)" }}>
            {money(preview.total)} over {offer.years} yr{offer.years === 1 ? "" : "s"}, {money(preview.guaranteed)} guaranteed.
            {" "}This year: {money(preview.firstYear)} on the cap,{" "}
            <span style={{ color: preview.spaceAfter < 0 ? "var(--ap-bad-text)" : "var(--ap-a200)" }}>{money(preview.spaceAfter)} room left</span>.
          </div>
          <table style={{ width: "100%", fontSize: 11, marginTop: 6, borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ color: "var(--ap-n500)", fontSize: 10 }}>
                <th style={{ ...cell, textAlign: "left" }}>Season</th><th style={cell}>Cap hit</th><th style={cell}>Cash</th>
              </tr>
            </thead>
            <tbody>
              {preview.years.map((y) => (
                <tr key={y.season} style={{ borderTop: `1px solid ${ink(6)}` }}>
                  <td style={{ ...cell, textAlign: "left" }}>{y.season}</td>
                  <td style={cell}>{money(y.capHit)}</td>
                  <td style={cell}>{money(y.cash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {answer ? (
        <div style={{ marginTop: 10 }}>
          <Note tag={answer.accept ? "SIGNED" : answer.walked ? "WALKED" : "HIS ANSWER"} tone={answer.accept ? "accent" : "warn"}>
            {answer.note}
            {answer.counter ? ` He would sign for ${money(answer.counter.apy)} a year over ${answer.counter.years}, ${money(answer.counter.guaranteed)} guaranteed. The offer above is now his counter.` : ""}
          </Note>
        </div>
      ) : null}

      <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
        {done ? (
          <button type="button" className="gl-press" style={btnStyle(true)} onClick={onClose}>DONE</button>
        ) : (
          <>
            <button type="button" className="gl-press" disabled={busy || q.walked} style={btnStyle(true, undefined, busy || q.walked)} onClick={send}>
              {answer?.counter ? "ACCEPT HIS COUNTER" : "MAKE THE OFFER"}
            </button>
            <button type="button" className="gl-press" style={btnStyle(false, "quiet")} onClick={onClose}>WALK AWAY</button>
          </>
        )}
      </div>
    </div>
  );
}
