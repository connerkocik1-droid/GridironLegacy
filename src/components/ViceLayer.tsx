"use client";

import { useEffect, useState } from "react";
import { onViceCue } from "@/lib/vice";

/** How long each cue is on screen; matches its keyframes in globals.css. */
const TEAR_MS = 560;
const TD_MS = 2_800;
const BIG_MS = 2_600;

type Banner = { kind: "td" | "big"; at: number; text: string };

/**
 * What the Vice skin draws over the app rather than into it, on cue:
 *
 *   The VHS tear over a bottom-tab change — four colour bands shearing across
 *   in six steps, a noise flash and a "▶ PLAY" readout. Keyed by when it
 *   fired, so a second tap restarts it rather than being swallowed.
 *
 *   TOUCHDOWN, when one of your own players scores one, and the Big Play
 *   banner for a big gain that was not a score. One at a time: a second play
 *   while one is up waits for the next rather than knocking it off.
 *
 * The scenery and the VHS overlay are not here — they are static markup in
 * ViceBackdrop, so they are on screen before this has hydrated. Everything
 * here fires only while data-vice is on the root (vice.ts checks), so after
 * the window closes it never renders anything.
 */
export default function ViceLayer() {
  const [tearAt, setTearAt] = useState(0);
  const [banner, setBanner] = useState<Banner | null>(null);

  useEffect(
    () =>
      onViceCue((cue) => {
        if (cue.kind === "tear") setTearAt(cue.at);
        else
          setBanner((was) =>
            was && cue.at - was.at < (was.kind === "td" ? TD_MS : BIG_MS) ? was : { kind: cue.kind, at: cue.at, text: cue.text },
          );
      }),
    [],
  );

  useEffect(() => {
    if (!tearAt) return;
    const t = setTimeout(() => setTearAt(0), TEAR_MS);
    return () => clearTimeout(t);
  }, [tearAt]);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), banner.kind === "td" ? TD_MS : BIG_MS);
    return () => clearTimeout(t);
  }, [banner]);

  return (
    <>
      {tearAt ? (
        <div key={tearAt} aria-hidden className="vc-tear">
          <div className="vc-tear-band vc-tear-1" />
          <div className="vc-tear-band vc-tear-2" />
          <div className="vc-tear-band vc-tear-3" />
          <div className="vc-tear-band vc-tear-4" />
          <div className="vc-tear-noise" />
          <div className="vc-tear-play">▶ PLAY</div>
        </div>
      ) : null}

      {banner?.kind === "td" ? (
        <div key={banner.at} role="status" className="vc-td">
          <div aria-hidden className="vc-td-flash" />
          <div className="vc-td-band">
            <div className="vc-td-slab">
              <div aria-hidden className="vc-streak vc-streak-1" />
              <div aria-hidden className="vc-streak vc-streak-2" />
              <div className="vc-td-words">
                <span className="vc-td-head">TOUCHDOWN</span>
                <span className="vc-td-text">{banner.text}</span>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {banner?.kind === "big" ? (
        <div key={banner.at} role="status" className="vc-big">
          <div className="vc-big-slab">
            <div className="vc-big-words">
              <span className="vc-big-head">Big Play</span>
              <span className="vc-big-text">{banner.text}</span>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
