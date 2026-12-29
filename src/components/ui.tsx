"use client";

import type { CSSProperties, ReactNode } from "react";
import { player } from "@/lib/roster";
import Headshot from "./Headshot";
import TeamCrest from "./TeamCrest";
import TeamMark from "./TeamMark";

/** The pieces the rebuilt screens share. Their looks are in look.css. */

export const YOU = "#ff9a52";
export const THEM = "#8fd0ff";

const ordinals = ["th", "st", "nd", "rd"];
export const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (ordinals[n % 10] ?? "th")}`;

/** "Jaxon Smith-Njigba" → "Smith-Njigba"; "Minnesota Vikings D/ST" → "Vikings". */
export function lastName(name: string): string {
  if (name.endsWith(" D/ST")) return name.slice(0, -5).split(" ").pop()!;
  const bare = name.replace(/ (Jr\.?|Sr\.?|II|III|IV|V)$/, "");
  return bare.split(" ").slice(1).join(" ") || bare;
}

/** The person's first name, or the franchise when nobody has claimed it. */
export const personOf = (t: { name?: string | null; franchise: string }) => t.name?.trim().split(" ")[0] || t.franchise;

/**
 * Three letters for a team. Two people who start alike are told apart by the
 * first letter where they differ: BRT and BRD, GRF and GRS.
 */
export function shortCode(name: string, everybody: string[]): string {
  const up = name.replace(/\s/g, "").toUpperCase();
  const twin = everybody.map((n) => n.replace(/\s/g, "").toUpperCase()).find((n) => n !== up && n.slice(0, 3) === up.slice(0, 3));
  if (!twin) return up.slice(0, 3);
  const at = [...up].findIndex((c, i) => c !== twin[i]);
  return up.slice(0, 2) + (up[at] ?? up.slice(-1));
}

/** A headshot in a circle, ringed in his club's colour. A defense is its club's mark. */
export function Face({ name, size = 30 }: { name: string; size?: number }) {
  const p = player(name);
  return (
    <span aria-hidden className="py-face" style={{ width: size, height: size }}>
      {p?.p === "D/ST" || name.endsWith(" D/ST") ? (
        p?.t ? <TeamMark team={p.t} size={Math.round(size * 0.68)} opacity={1} /> : null
      ) : (
        <Headshot name={name} width={size} height={size} />
      )}
    </span>
  );
}

/** A team's crest in a ring: orange for yours. */
export function Ring({ franchise, logo, size = 38, you, lit }: { franchise: string; logo: string | null; size?: number; you?: boolean; lit?: boolean }) {
  return (
    <span
      aria-hidden
      className="py-ring"
      style={{
        width: size,
        height: size,
        borderColor: you ? "#ff8a3d" : lit ? THEM : undefined,
        boxShadow: you ? "0 0 13px rgba(255,138,61,.6)" : lit ? "0 0 14px rgba(143,208,255,.7)" : undefined,
      }}
    >
      <TeamCrest franchise={franchise} logo={logo} size={logo ? size - 3 : Math.round(size * 0.63)} />
    </span>
  );
}

export function Tabs<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, ReactNode])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="py-tabs" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

const Chevron = ({ d }: { d: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  const last = Math.max(0, Math.ceil(total / size) - 1);
  return (
    <div className="py-pager">
      <button type="button" aria-label="Previous" disabled={page <= 0} onClick={() => onPage(page - 1)}>
        <Chevron d="M15 5l-7 7 7 7" />
      </button>
      <span aria-live="polite">{total ? `${page * size + 1}–${Math.min(total, (page + 1) * size)} of ${total}` : "Nobody here"}</span>
      <button type="button" aria-label="Next" disabled={page >= last} onClick={() => onPage(page + 1)}>
        <Chevron d="M9 5l7 7-7 7" />
      </button>
    </div>
  );
}

/** The frame. `least` is the shortest this screen can be before it scrolls. */
export function Screen({ least = 560, children, label }: { least?: number; children: ReactNode; label?: string }) {
  return (
    <main className="py-screen" aria-label={label} style={{ "--py-least": `${least}px` } as CSSProperties}>
      {children}
    </main>
  );
}

/** A screen with nothing to draw yet, or a reason it cannot. */
export function Message({ children, busy }: { children?: ReactNode; busy?: boolean }) {
  return (
    <main className="py-screen" aria-busy={busy || undefined}>
      <div role="status" style={{ margin: "auto", maxWidth: 300, textAlign: "center", fontSize: 16, lineHeight: "23px", color: "var(--text-3)" }}>
        {busy ? "Loading" : children}
      </div>
    </main>
  );
}
