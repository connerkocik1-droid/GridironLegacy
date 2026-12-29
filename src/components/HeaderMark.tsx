"use client";

import { useRetro } from "@/lib/retro";
import PylonLogo from "./PylonLogo";

/**
 * The mark at the left of the header. It pulses by itself (PylonLogo). Under
 * the 16-bit skin it squashes and stretches as well, on arrival and on a tap.
 */
export default function HeaderMark() {
  const retro = useRetro();
  return (
    <div
      className="gl-mark"
      onClick={(e) => {
        // Restarting an animation means taking it off and putting it back;
        // the read of offsetWidth is what forces the browser to notice.
        const el = e.currentTarget;
        el.classList.remove("gl-bounce");
        void el.offsetWidth;
        el.classList.add("gl-bounce");
      }}
      style={{ display: "flex", alignItems: "center", flex: "0 0 auto" }}
    >
      <PylonLogo id="hd" />
      {/* Beside the mark, so it can never land on anything else in the header. */}
      {retro ? (
        <span aria-hidden className="gl-px-badge">
          ●16
        </span>
      ) : null}
    </div>
  );
}
