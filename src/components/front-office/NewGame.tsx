"use client";

import { useEffect, useMemo, useState } from "react";
import { Chips, GroupLabel, Note, RowGroup, wideBtnStyle, type RowSpec } from "@/components/RowList";
import type { Difficulty } from "@/lib/front-office/league/state";
import { allTeams, DIV_NAMES, divisionTeams, nickname, teamName } from "@/lib/front-office/season/teams";
import { fetchManifest, seasonsBase, type StartPoint } from "@/lib/front-office/seasons";
import { call, useFrontOffice } from "./client";

const DIFFICULTIES: Array<{ value: Difficulty; label: string; line: string }> = [
  { value: "rookie", label: "Rookie", line: "Rival GMs make plenty of mistakes." },
  { value: "pro", label: "Pro", line: "A fair league. Most GMs know what they are doing." },
  { value: "all-pro", label: "All-Pro", line: "Sharp rivals who rarely overpay." },
  { value: "legend", label: "Legend", line: "Every rival is among the league's best." },
];

/**
 * The new-game setup: when to start, which club, how hard. Start points come
 * from the season list; when it cannot be reached, a bundle file can be
 * opened from disk instead.
 */
export default function NewGame() {
  const fo = useFrontOffice();
  const base = useMemo(() => seasonsBase(), []);
  const [starts, setStarts] = useState<StartPoint[] | null>(null);
  const [listError, setListError] = useState<string | null>(base ? null : "No season source is set up for this site.");
  const [file, setFile] = useState<File | null>(null);
  const [pick, setPick] = useState<string>("");
  const [team, setTeam] = useState<string>("");
  const [difficulty, setDifficulty] = useState<Difficulty>("pro");
  const [hasSaves, setHasSaves] = useState(false);

  useEffect(() => {
    void call("list").then((l) => setHasSaves(l.length > 0)).catch(() => {});
    if (!base) return;
    fetchManifest(base).then(
      (m) => {
        const sorted = m.starts.slice().sort((a, b) => b.season - a.season || b.week - a.week);
        setStarts(sorted);
        if (sorted[0]) setPick(sorted[0].file);
      },
      (e: Error) => setListError(e.message),
    );
  }, [base]);

  const chosen = starts?.find((s) => s.file === pick) ?? null;
  // A file from disk is named season-YYYY-wNN.json.gz; read the year from it for the club list.
  const fileSeason = file ? Number(/(\d{4})/.exec(file.name)?.[1]) || null : null;
  const season = chosen?.season ?? fileSeason;
  const teams = season ? allTeams(season) : [];
  const ready = !!season && teams.includes(team) && (!!chosen || !!file) && !fo.busy;

  async function start() {
    if (!ready) return;
    if (file) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await call("newGame", { source: { bytes }, team, difficulty }, [bytes.buffer]).catch(() => {});
    } else if (chosen && base) {
      await call("newGame", { source: { base, file: chosen.file }, team, difficulty }).catch(() => {});
    }
  }

  const teamRows = (conf: "AFC" | "NFC"): RowSpec[] =>
    DIV_NAMES.flatMap((div) => divisionTeams(conf, div, season!).map((t) => ({
      key: t,
      tile: t,
      tileTone: t === team ? ("me" as const) : undefined,
      title: teamName(t, season!),
      sub: `${conf} ${div}`,
      check: t === team,
      hi: t === team,
      onClick: () => setTeam(t),
    })));

  return (
    <div>
      {hasSaves ? (
        <Note tag="SAVES">You have saved leagues. Open one from Saves, or start a new league here.</Note>
      ) : null}

      <GroupLabel label="When" note={chosen ? `${chosen.players.toLocaleString()} players` : undefined} />
      {starts && starts.length ? (
        <Chips
          label="Start point"
          options={starts.map((s) => ({ value: s.file, label: s.week > 1 ? `${s.season} wk ${s.week}` : `${s.season}` }))}
          value={pick}
          onChange={(v) => { setPick(v); setFile(null); }}
        />
      ) : (
        <div style={{ marginBottom: 10 }}>
          <Note tag="SEASONS" tone="warn">
            {listError ?? "Loading the season list…"} You can open a season file you have on this device instead.
          </Note>
          <label style={{ display: "block", fontSize: 11, color: "var(--ap-n300)" }}>
            Season file{" "}
            <input
              type="file"
              accept=".gz,.json,application/gzip,application/json"
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setTeam(""); }}
              style={{ fontSize: 11, color: "var(--ap-n300)" }}
            />
          </label>
          {file && !fileSeason ? <div style={{ fontSize: 10.5, color: "var(--ap-warn-text)", marginTop: 6 }}>That file name has no season year in it.</div> : null}
        </div>
      )}

      <GroupLabel label="Difficulty" />
      <Chips label="Difficulty" options={DIFFICULTIES.map((d) => ({ value: d.value, label: d.label }))} value={difficulty} onChange={setDifficulty} />
      <div style={{ fontSize: 10.5, color: "var(--ap-n400)", margin: "-2px 2px 12px" }}>
        {DIFFICULTIES.find((d) => d.value === difficulty)!.line}
      </div>

      {season ? (
        <>
          <RowGroup label={`AFC · ${season}`} rows={teamRows("AFC")} />
          <RowGroup label={`NFC · ${season}`} rows={teamRows("NFC")} />
        </>
      ) : null}

      <button type="button" className="gl-press" disabled={!ready} onClick={() => void start()} style={wideBtnStyle(ready)}>
        {fo.busy ? fo.busy.toUpperCase() : team ? `TAKE OVER ${nickname(team, season ?? 2024).toUpperCase()} →` : "PICK A CLUB"}
      </button>
    </div>
  );
}
