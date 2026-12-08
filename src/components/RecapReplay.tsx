"use client";

import { useEffect, useState } from "react";
import type { RecapData } from "@/lib/recap";
import { markRecapSeen, onReplay } from "@/lib/recap-replay";
import RecapBroadcast from "./RecapBroadcast";

/**
 * The week recap, played again when the avatar menu asks for it. Mounted once
 * above the router, so it plays over whichever page the manager is on and does
 * not stop when the menu that asked for it closes.
 */
export default function RecapReplay() {
  const [playing, setPlaying] = useState<{ data: RecapData; n: number } | null>(null);

  useEffect(() => onReplay((data) => setPlaying((was) => ({ data, n: (was?.n ?? 0) + 1 }))), []);

  if (!playing) return null;
  const { data, n } = playing;
  return (
    <RecapBroadcast
      // A new request is a new playback, from the top.
      key={n}
      data={data}
      onDismiss={() => {
        // Watched now, so it should not also pop up on its own later.
        markRecapSeen(data.week);
        setPlaying(null);
      }}
    />
  );
}
