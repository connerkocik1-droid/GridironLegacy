/**
 * The hologram pylon, drawn to any height: the mark from the launch screen and
 * the header as a solid a page can build with. `x` and `y` are its bottom left
 * corner; the tone is filled by the stylesheet (Playoffs.module.css), so light
 * and sixteen-bit follow the theme.
 */
export function Holo({ x, y, w, h, ghost, className }: { x: number; y: number; w: number; h: number; ghost?: boolean; className?: string }) {
  const d = w * 0.27;
  const m = x + w / 2;
  const t = y - h;
  return (
    <g data-holo={ghost ? "ghost" : "hot"}>
      <g className={className}>
        <polygon data-f="l" points={`${x},${t} ${m},${t + d} ${m},${y + d} ${x},${y}`} />
        <polygon data-f="r" points={`${m},${t + d} ${x + w},${t} ${x + w},${y} ${m},${y + d}`} />
        <polygon data-f="t" points={`${m},${t - d} ${x + w},${t} ${m},${t + d} ${x},${t}`} />
        <line x1={m} y1={t + d} x2={m} y2={y + d} />
      </g>
    </g>
  );
}

/** The light it stands in. One of these on the page wherever a Holo is drawn. */
export function HoloDefs() {
  return (
    <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
      <defs>
        <linearGradient id="po-hl" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#ffb46a" stopOpacity=".62" />
          <stop offset="1" stopColor="#ffb46a" stopOpacity=".16" />
        </linearGradient>
        <linearGradient id="po-hr" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#f58a44" stopOpacity=".9" />
          <stop offset="1" stopColor="#f58a44" stopOpacity=".3" />
        </linearGradient>
        <linearGradient id="po-beam">
          <stop stopColor="var(--ap-accent)" stopOpacity="0" />
          <stop offset=".5" stopColor="var(--ap-a400)" />
          <stop offset="1" stopColor="var(--ap-accent)" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="po-ember">
          <stop stopColor="#f58a44" stopOpacity=".34" />
          <stop offset="1" stopColor="#f58a44" stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  );
}
