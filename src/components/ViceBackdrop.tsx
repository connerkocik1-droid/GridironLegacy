/**
 * Vice City Fantasy's scenery: the sunset sky, the striped sun, the horizon,
 * the cyan grid running toward the viewer and two palms either side — and,
 * over everything, the VHS overlay of scanlines, a slow tracking band, a
 * vignette and a thin pink/cyan edge split.
 *
 * Markup with no script. Every piece is display: none until the stylesheet
 * sees data-vice on the root (globals.css, "Vice City Fantasy"), which the
 * pre-paint script sets before the first frame — so the skin arrives with the
 * page rather than a moment after it, and costs nothing once the window has
 * closed. Fixed and pointer-events: none throughout, so it belongs to the
 * screen and never takes a tap.
 */
export default function ViceBackdrop() {
  return (
    <>
      <div aria-hidden className="vc-backdrop">
        <div className="vc-sky" />
        <div className="vc-sunglow" />
        <div className="vc-sun" />
        <div className="vc-horizon" />
        <div className="vc-floor">
          <div className="vc-grid" />
        </div>
        <Palm className="vc-palm vc-palm-l" />
        <Palm className="vc-palm vc-palm-r" />
      </div>
      <div aria-hidden className="vc-vhs" />
      <div aria-hidden className="vc-track" />
      <div aria-hidden className="vc-vignette" />
    </>
  );
}

/** A palm silhouette, from the Vice handoff. Mirrored by the stylesheet for the right-hand one. */
function Palm({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 200 340" aria-hidden>
      <PalmPaths />
    </svg>
  );
}

/** The palm's nine paths, shared with the Vice loading screen. */
export function PalmPaths() {
  return (
    <>
      <path d="M104 340 C 100 270, 92 200, 96 120 L 104 120 C 102 200, 110 270, 118 340 Z" />
      <path d="M100 118 C 70 96, 34 98, 4 124 C 36 110, 70 112, 100 124 Z" />
      <path d="M100 118 C 74 78, 40 62, 12 66 C 44 74, 74 92, 100 124 Z" />
      <path d="M100 118 C 92 86, 72 58, 52 44 C 70 66, 86 92, 98 124 Z" />
      <path d="M100 118 C 104 76, 124 46, 150 34 C 130 56, 114 84, 104 122 Z" />
      <path d="M100 118 C 130 78, 168 70, 192 80 C 160 84, 130 100, 102 124 Z" />
      <path d="M100 118 C 134 92, 172 94, 198 118 C 168 108, 134 110, 102 124 Z" />
      <path d="M100 118 C 80 124, 58 148, 50 178 C 66 152, 84 134, 102 126 Z" />
      <path d="M102 120 C 124 128, 144 152, 150 182 C 134 156, 118 138, 100 128 Z" />
    </>
  );
}
