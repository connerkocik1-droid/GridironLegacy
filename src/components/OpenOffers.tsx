"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { lastName } from "./ui";

interface Offer {
  id: string;
  who: string;
  countered: boolean;
  get: string[];
  give: string[];
}

interface Raw {
  id: string;
  status: string;
  awaitingMe: boolean;
  incoming: boolean;
  from_manager: string;
  to_manager: string;
  offer: { give?: string[]; get?: string[]; givePicks?: string[]; getPicks?: string[] };
}

const picks = (ids?: string[]) => (ids?.length ? [`${ids.length} pick${ids.length === 1 ? "" : "s"}`] : []);

/** The trades it is your turn to answer. */
export function useOpenOffers(on: boolean) {
  const [offers, setOffers] = useState<Offer[]>([]);
  const reload = useCallback(async () => {
    if (!on) return;
    try {
      const res = await fetch("/api/trades", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as { managers?: { id: string; franchise: string }[]; trades?: Raw[] };
      const names = new Map((body.managers ?? []).map((m) => [m.id, m.franchise]));
      setOffers(
        (body.trades ?? [])
          .filter((t) => t.awaitingMe && ["open", "countered"].includes(t.status))
          .map((t) => {
            // The offer is written from the sender's side.
            const theirs = [...(t.offer.give ?? []).map(lastName), ...picks(t.offer.givePicks)];
            const ours = [...(t.offer.get ?? []).map(lastName), ...picks(t.offer.getPicks)];
            return {
              id: t.id,
              who: names.get(t.incoming ? t.from_manager : t.to_manager) ?? "Another team",
              countered: t.status === "countered",
              get: t.incoming ? theirs : ours,
              give: t.incoming ? ours : theirs,
            };
          }),
      );
    } catch {
      // The count comes back on the next read.
    }
  }, [on]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    const t = setInterval(() => void reload(), 60_000);
    return () => clearInterval(t);
  }, [reload]);

  return { offers, reload };
}

const say = (l: string[]) => (l.length ? l.join(", ") : "nothing");

export default function OpenOffers({ offers, onNavigate }: { offers: Offer[]; onNavigate: () => void }) {
  if (!offers.length) return null;
  return (
    <section style={{ padding: "12px 16px 12px" }}>
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Trade offers</h2>
      {offers.map((o) => (
        <Link key={o.id} href="/trade-builder" onClick={onNavigate} style={{ display: "block", marginTop: 8, padding: "9px 12px", borderRadius: 6, background: "rgba(143,208,255,.08)", boxShadow: "inset 0 0 0 1px #3e7483", color: "var(--text)", lineHeight: "20px" }}>
          <span style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
            <b style={{ fontWeight: 600 }}>{o.who}{o.countered ? " countered" : ""}</b>
            <span className="py-link">Answer</span>
          </span>
          <span style={{ display: "block", color: "var(--text-3)" }}>You get {say(o.get)}</span>
          <span style={{ display: "block", color: "var(--text-3)" }}>You give {say(o.give)}</span>
        </Link>
      ))}
    </section>
  );
}
