"use client";

import { useEffect, useState } from "react";
import { GroupLabel, Note, RowGroup, optStyle, wideBtnStyle } from "@/components/RowList";
import type { SlotMeta } from "@/lib/front-office/save/store";
import { call, useFrontOffice } from "./client";

/**
 * Saved leagues on this device. Each sim autosaves to its slot; a league can
 * also be exported to a file and opened again here or on another device.
 */
export default function SavesTab() {
  const fo = useFrontOffice();
  const [slots, setSlots] = useState<SlotMeta[] | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    call("list").then((l) => { if (live) setSlots(l); }).catch(() => { if (live) setSlots([]); });
    return () => { live = false; };
  }, [fo.version]);

  async function exportSave() {
    const { bytes, name } = await call("export");
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/gzip" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importSave(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await call("import", { bytes }, [bytes.buffer]).catch(() => {});
  }

  return (
    <div>
      <RowGroup
        label="Saved leagues"
        note={slots ? `${slots.length}` : undefined}
        rows={(slots ?? []).map((s) => ({
          key: s.id,
          tile: s.team,
          tileTone: s.id === fo.slot ? ("me" as const) : undefined,
          title: s.name,
          tags: s.id === fo.slot ? [{ label: "OPEN", tone: "live" as const }] : undefined,
          sub: `${s.label} · ${s.record} · ${s.difficulty} · started ${s.start.season}`,
          val: new Date(s.savedAt).toLocaleDateString(),
          valSub: `${Math.max(1, Math.round(s.bytes / 1024))} KB`,
          detail: [["Saved", new Date(s.savedAt).toLocaleString()]],
          opts: confirm === s.id
            ? [
                { label: "DELETE FOR GOOD", tone: "danger" as const, onClick: () => { setConfirm(null); void call("delete", { slot: s.id }).catch(() => {}); } },
                { label: "KEEP IT", onClick: () => setConfirm(null) },
              ]
            : [
                { label: s.id === fo.slot ? "OPEN NOW" : "OPEN", onClick: () => void call("load", { slot: s.id }).catch(() => {}) },
                {
                  label: "RENAME",
                  onClick: () => {
                    const name = window.prompt("Name this league", s.name);
                    if (name) void call("rename", { slot: s.id, name }).then(() => call("list").then(setSlots)).catch(() => {});
                  },
                },
                { label: "DELETE", tone: "warn" as const, onClick: () => setConfirm(s.id) },
              ],
          optNote: confirm === s.id ? "Deleting a save cannot be undone. Export it first to keep a copy." : undefined,
        }))}
        empty={{ title: slots ? "No saved leagues yet" : "Reading saves…", sub: slots ? "Start a league from Home." : undefined }}
      />

      <GroupLabel label="Files" />
      <Note tag="DEVICE">Saves live in this browser. Export one to keep a copy or move it to another device.</Note>
      <div style={{ display: "grid", gap: 8 }}>
        <button type="button" className="gl-press" disabled={!fo.meta || !!fo.busy} onClick={() => void exportSave().catch(() => {})} style={wideBtnStyle(!!fo.meta && !fo.busy)}>
          EXPORT THE OPEN LEAGUE
        </button>
        <label style={{ ...optStyle("quiet"), display: "block", textAlign: "center" }}>
          OPEN A SAVE FILE
          <input
            type="file"
            accept=".fosave,.gz,.json"
            style={{ display: "none" }}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void importSave(f); e.target.value = ""; }}
          />
        </label>
      </div>
    </div>
  );
}
