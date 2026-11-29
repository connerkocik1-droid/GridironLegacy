"use client";

import { useState } from "react";

export interface InjuryDeskData {
  overrides: { player_name: string; status: string; note: string; set_at: string; espn: string | null }[];
  rostered: string[];
}

const STATUSES: { value: string; label: string }[] = [
  { value: "out", label: "Out" },
  { value: "ir", label: "Injured reserve" },
  { value: "questionable", label: "Questionable" },
  { value: "suspended", label: "Suspended" },
  { value: "active", label: "Healthy (overrule ESPN)" },
];
const LABEL = Object.fromEntries(STATUSES.map((s) => [s.value, s.label]));
const ESPN_LABEL: Record<string, string> = { out: "Out", ir: "IR", questionable: "Questionable", suspended: "Suspended" };

const card: React.CSSProperties = {
  border: "1px solid rgb(var(--accent-rgb) / .22)",
  borderRadius: "var(--radius-lg)",
  background: "rgb(var(--surface-rgb) / .55)",
  padding: "16px 18px",
  marginBottom: 16,
};
const field: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "8px 10px",
  minHeight: 36,
  border: "1px solid rgb(var(--accent-rgb) / .3)",
  borderRadius: "var(--radius-sm)",
  background: "rgb(var(--surface-rgb) / .7)",
  color: "var(--text)",
  font: "inherit",
  fontSize: 13,
};
const action = (enabled: boolean): React.CSSProperties => ({
  padding: "8px 14px",
  minHeight: 36,
  border: "1px solid rgb(var(--accent-bright-rgb) / .6)",
  background: "transparent",
  color: "var(--accent-text)",
  borderRadius: "var(--radius-sm)",
  font: "inherit",
  fontSize: 12,
  letterSpacing: ".1em",
  textTransform: "uppercase",
  cursor: enabled ? "pointer" : "default",
  opacity: enabled ? 1 : 0.45,
});

/**
 * The commissioner's injury card: set a player's designation by hand when
 * ESPN is behind, and clear it when ESPN catches up.
 *
 * ESPN's report and the team rosters can miss a hurt player for days — until
 * his club files its practice report — and in that time he cannot go to the
 * reserve. A designation set here counts straight away: the badge, the "Send
 * to IR" button and the database's reserve rules all read it, and the nightly
 * sync leaves it alone. Each one shows what ESPN says now, so the commissioner
 * can see when it is safe to clear.
 */
export default function InjuryDesk({ data, onChanged }: { data: InjuryDeskData; onChanged: () => void | Promise<void> }) {
  const [player, setPlayer] = useState("");
  const [status, setStatus] = useState("out");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  async function send(name: string, next: string | null, why = "") {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/league", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ injuryOverride: { player: name, status: next, note: why } }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ tone: "warn", text: body.error ?? "Could not save that." });
        return;
      }
      setMessage({
        tone: "ok",
        text: body.status
          ? `${body.player} is now ${LABEL[body.status]?.toLowerCase() ?? body.status} across the league.`
          : `${body.player} is back to ESPN's status.`,
      });
      if (next) {
        setPlayer("");
        setNote("");
      }
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  const ready = player.trim().length > 0 && !busy;

  return (
    <div id="office-injuries" style={card}>
      <h6 style={{ margin: "0 0 4px", color: "var(--accent-text)" }}>Injuries</h6>
      <p style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 12px" }}>
        Injury statuses come from ESPN&apos;s injury report and the NFL team rosters, checked nightly and whenever someone
        tries to move a player to IR. ESPN can be days behind, so you can set a player&apos;s status here. It counts straight
        away (the badge, the Send to IR button and the IR rules all use it) and stays until you clear it. Out, injured
        reserve and suspended can go to IR.
      </p>

      <div style={{ display: "grid", gap: 8 }}>
        <input
          list="injury-desk-players"
          value={player}
          onChange={(e) => setPlayer(e.target.value)}
          placeholder="Player name"
          aria-label="Player"
          style={field}
        />
        <datalist id="injury-desk-players">
          {data.rostered.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" style={{ ...field, flex: "1 1 160px", width: "auto" }}>
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional), e.g. Ankle, left Sunday's game"
            aria-label="Note"
            maxLength={200}
            style={{ ...field, flex: "2 1 200px", width: "auto" }}
          />
        </div>
        <div>
          <button onClick={() => void send(player.trim(), status, note)} disabled={!ready} style={action(ready)}>
            Set status
          </button>
        </div>
      </div>

      {message ? (
        <p role="status" style={{ fontSize: 12, margin: "10px 0 0", color: message.tone === "ok" ? "var(--good)" : "var(--ap-warn-text, #e0a040)" }}>
          {message.text}
        </p>
      ) : null}

      {data.overrides.length ? (
        <div style={{ marginTop: 14, borderTop: "1px solid rgb(var(--accent-rgb) / .15)", paddingTop: 10 }}>
          <div style={{ fontSize: 10.5, letterSpacing: ".12em", color: "var(--text-dim)", marginBottom: 6 }}>SET BY YOU</div>
          {data.overrides.map((o) => (
            <div
              key={o.player_name}
              data-injury-override={o.player_name}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid rgb(var(--accent-rgb) / .08)" }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>
                  {o.player_name} · <span style={{ color: "var(--accent-text)" }}>{LABEL[o.status] ?? o.status}</span>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                  ESPN: {o.espn ? ESPN_LABEL[o.espn] ?? o.espn : "healthy"}
                  {o.note ? ` · ${o.note}` : ""}
                </div>
              </div>
              <button onClick={() => void send(o.player_name, null)} disabled={busy} style={action(!busy)} aria-label={`Clear ${o.player_name}'s status`}>
                Clear
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
