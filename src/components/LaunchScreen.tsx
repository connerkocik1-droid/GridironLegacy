"use client";

import { useEffect } from "react";
import { PalmPaths } from "./ViceBackdrop";

/**
 * What fills the screen between the icon being tapped and the app being there.
 *
 * iOS draws its own launch image first — the apple-touch-startup-image files
 * in public/icons/launch, one per screen because iOS ignores any that is not
 * an exact match. That covers the browser starting up. It stops the moment the
 * page paints, which is before React has hydrated and long before any board
 * has data, and what it hands over to is an empty page.
 *
 * This is the other half. The name lights up as a light runs down the goal line
 * from right to left; when it reaches the pylon, the pylon flares and throws a
 * beam up the screen, and the field goes on moving under it until the screen
 * behind has its first data. Every animation is CSS (the
 * keyframes are in globals.css), started by a few lines of inline script
 * when the page has loaded (see START), so it plays while the JavaScript
 * bundle is still parsing; the bundle only decides when it goes.
 *
 * It goes when the app is ready: hydrated, and no screen still showing its
 * loading skeleton (every board's GroupSkeleton is aria-busy). Never before
 * MINIMUM_MS after it started, so the intro is always seen in full, however
 * quickly the data comes back.
 *
 * Only in standalone. In a browser tab you can watch a page load — that is
 * what a browser looks like — and covering it would be a splash screen on a
 * website, which nobody has ever thanked anybody for.
 *
 * It cannot trap the app. A board that never finishes loading lets it go at
 * MAXIMUM_MS, and the stylesheet fades it out on a timer of its own, so a
 * build where this component never runs at all still ends up at the app.
 */

/**
 * How long the screen is seen for, at least, once it is actually on screen:
 * the light's run and the flare.
 */
const MINIMUM_MS = 2700;
/** However long the first data takes, the app is not hidden past this. */
const MAXIMUM_MS = 6000;

/**
 * Starts the animation once the page has loaded, run inline as the markup
 * arrives so it needs no JavaScript bundle.
 *
 * A home-screen launch on iOS keeps its own static launch image over the page
 * until the page has loaded. Anything that started at first paint — which is
 * what a CSS animation does — played out behind that image, and by the time
 * the image went the intro was over and the app was ready: the screen seemed
 * to skip straight to the fade. So the stylesheet holds every animation on
 * its first frame until this marks the screen as started, and the minimum
 * time above is counted from the same moment. Never later than START_CAP_MS,
 * in case a slow asset holds the load event up.
 */
const START_CAP_MS = 2500;
const START = `(function(){var el=document.getElementById("gl-launch");if(!el)return;function go(){if(el.classList.contains("pl-go"))return;window.__plStart=performance.now();el.classList.add("pl-go");document.dispatchEvent(new Event("pl-go"))}if(document.readyState==="complete")go();else{addEventListener("load",go,{once:true});setTimeout(go,${START_CAP_MS})}})();`;

function busy(): boolean {
  return document.querySelector('[aria-busy="true"]') != null;
}

function startedAt(): number | null {
  return (window as Window & { __plStart?: number }).__plStart ?? null;
}

export default function LaunchScreen() {
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.launched) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let cap: ReturnType<typeof setTimeout> | undefined;
    let observer: MutationObserver | undefined;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      observer?.disconnect();
      if (timer) clearTimeout(timer);
      if (cap) clearTimeout(cap);
      document.removeEventListener("pl-go", onStart);
      root.dataset.launched = "1";
    };

    // Ready and on screen long enough: go. Ready but not yet, or not yet
    // started at all: wait for whichever is still to come.
    const check = () => {
      if (settled || busy()) return;
      const start = startedAt();
      if (start == null) return;
      const left = start + MINIMUM_MS - performance.now();
      if (left <= 0) return finish();
      if (timer) clearTimeout(timer);
      timer = setTimeout(finish, left);
    };

    // Once it has started, the cap runs from then, and readiness is asked again.
    function onStart() {
      const start = startedAt() ?? performance.now();
      if (cap) clearTimeout(cap);
      cap = setTimeout(finish, Math.max(0, start + MAXIMUM_MS - performance.now()));
      check();
    }
    if (startedAt() != null) onStart();
    else document.addEventListener("pl-go", onStart);

    // A frame first, so the screen behind has rendered its first pass.
    const frame = requestAnimationFrame(() => {
      check();
      if (settled) return;
      observer = new MutationObserver(check);
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-busy"] });
    });

    return () => {
      cancelAnimationFrame(frame);
      if (cap) clearTimeout(cap);
      if (timer) clearTimeout(timer);
      observer?.disconnect();
      document.removeEventListener("pl-go", onStart);
    };
  }, []);

  return (
    // The inline START script adds pl-go before React hydrates, on purpose.
    <div id="gl-launch" aria-hidden suppressHydrationWarning>
      {/* Vice City Fantasy's version, while its window is open. Both are in the
          markup and the stylesheet shows one, because this is decided before
          the first frame and has to be right on it. */}
      <ViceLaunch />
      <div className="pl-std">
        <div style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}>
          <div style={{ position: "absolute", top: -170, left: -170, width: 480, height: 440, background: "radial-gradient(circle, #1f6f7e, transparent 66%)", filter: "blur(30px)", opacity: 0.5 }} />
          <div style={{ position: "absolute", top: 270, right: -230, width: 440, height: 440, background: "radial-gradient(circle, #1e5c8c, transparent 64%)", filter: "blur(40px)", opacity: 0.42 }} />
        </div>
        <svg className="py-load" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" fill="none">
          <defs>
            <linearGradient id="ldw" x1="0" y1="6" x2="0" y2="18.5" gradientUnits="userSpaceOnUse"><stop offset=".5" stopColor="#fff" /><stop offset=".5" stopColor="#FFC296" /><stop offset="1" stopColor="#FFE9D6" /></linearGradient>
            <linearGradient id="ldf" x1="0" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#FF8A3D" /><stop offset="1" stopColor="#FFBE8E" /></linearGradient>
            <linearGradient id="lda" x1="0" y1="2" x2="0" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#D26A28" /><stop offset="1" stopColor="#7E3510" /></linearGradient>
            <linearGradient id="ldb" x1="0" y1="2" x2="0" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#FFB277" /><stop offset=".55" stopColor="#FF8A3D" /><stop offset="1" stopColor="#FF6A14" /></linearGradient>
            <linearGradient id="ldbeam" x1="0" y1="0" x2="0" y2="384" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#FF8A3D" stopOpacity="0" /><stop offset=".55" stopColor="#FF9A52" stopOpacity=".55" /><stop offset="1" stopColor="#FFF0DF" /></linearGradient>
            <linearGradient id="ldtail" x1="0" y1="0" x2="24" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#FF8A3D" stopOpacity="0" /></linearGradient>
            <linearGradient id="ldfloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".35" stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#fff" /></linearGradient>
            <radialGradient id="ldburst"><stop offset="0" stopColor="#FFE9D6" /><stop offset=".25" stopColor="#FF9A52" stopOpacity=".75" /><stop offset="1" stopColor="#FF8A3D" stopOpacity="0" /></radialGradient>
            <mask id="ldm"><rect y="440" width="390" height="404" fill="url(#ldfloor)" /></mask>
          </defs>
          {/* The field, its yard lines coming at you. */}
          <g mask="url(#ldm)" stroke="#6DA5B0">
            <path d="M195 300L-330 844M195 300L-60 844M195 300L195 844M195 300L450 844M195 300L720 844" stroke="#4F8794" strokeOpacity=".5" />
            {[0, 1, 2, 3, 4, 5, 6].map((k) => (
              <path key={k} className="py-load-yard" d="M0 440H390" strokeWidth="1.6" style={{ animationDelay: `${-1.1 * k}s` }} />
            ))}
          </g>
          <path className="py-load-beam" d="M58 384L66 384L170 0L132 0Z" fill="url(#ldbeam)" />
          <circle className="py-load-burst" cx="56" cy="430" r="200" fill="url(#ldburst)" />
          <g transform="translate(27.1 363.1) scale(3.095)">
            <g transform="translate(8.3 0) skewX(-13)" strokeLinejoin="miter" strokeMiterlimit="1.5">
              <g opacity=".17"><Letters top="#C2D8DC" bottom="#C2D8DC" /></g>
              <rect x="9.6" y="21.1" width="90.4" height="1.6" fill="#2F6572" />
              <g className="py-load-lit">
                <rect x="9.6" y="21.1" width="90.4" height="1.6" fill="#FFA45F" />
                <Letters top="url(#ldw)" bottom="url(#ldf)" />
              </g>
              <g className="py-load-pyl">
                <polygon points="0,1.9 4.5,3.9 4.5,23 0,21.2" fill="url(#lda)" />
                <polygon points="4.5,3.9 9,1.9 9,21.2 4.5,23" fill="url(#ldb)" />
                <polygon points="4.5,-.2 9,1.9 4.5,3.9 0,1.9" fill="#FFF0DF" />
                <path stroke="#FFF0DF" strokeWidth=".7" d="M4.5 3.9V23" />
              </g>
              <g className="py-load-run" style={{ filter: "drop-shadow(0 0 2.5px #FFB277)" }}>
                <rect y="20.5" width="24" height="2.8" rx="1.4" fill="url(#ldtail)" />
                <circle cx="1.4" cy="21.9" r="2.1" fill="#fff" />
              </g>
            </g>
          </g>
        </svg>
      </div>
      {/* Inline, so it runs as the markup arrives, before hydration. */}
      <script dangerouslySetInnerHTML={{ __html: START }} />
    </div>
  );
}

/** PYLON over FANTASY, the same letters as the header's mark (PylonLogo). */
function Letters({ top, bottom }: { top: string; bottom: string }) {
  return (
    <>
      <path stroke={top} strokeWidth="3" d="M15.5 18.5V7.5H24.6L26.9 9.8V11.4L24.6 13.7H15.5M33.4 6V9.8L35.9 12.3H42.3L44.8 9.8V6M39.1 12.3V18.5M51.3 6V14.7L53.6 17H63M69.3 7.5H76.7L79 9.8V14.7L76.7 17H69.3L67 14.7V9.8Z" />
      <polygon fill={top} points="84,6 87.6,6 97,14.6 97,6 100,6 100,18.5 96.4,18.5 87,9.9 87,18.5 84,18.5" />
      <path stroke={bottom} strokeWidth="1.8" d="M.9 34.5V27.1H11.6M.9 30.8H9.8M15.8 34.5V29.2L17.9 27.1H23.2L25.3 29.2V34.5M15.8 31.7H25.3M44 27.1H55.8M49.9 27.1V34.5M59.9 34.5V29.2L62 27.1H67.3L69.4 29.2V34.5M59.9 31.7H69.4M85.2 27.1H74.6V30.4H84.3V33.6H73.6M89.2 26.2V28.4L91.2 30.4H97.1L99.1 28.4V26.2M94.15 30.4V34.5" />
      <polygon fill={bottom} points="29.4,26.2 31.8,26.2 39.3,32.6 39.3,26.2 41.1,26.2 41.1,34.5 38.7,34.5 31.2,28.1 31.2,34.5 29.4,34.5" />
    </>
  );
}

/**
 * The Vice loading screen, from the handoff's Pylon Loading Vice: the striped
 * sun on a horizon at the pylon's base, the grid floor below and a palm either
 * side; the pylon redrawn in pink neon with a cyan front edge; "Vice City" in
 * tilted chrome script over FANTASY; a pink-to-cyan bar; the VHS overlay.
 * Same timings as the standard screen, and the same pause until START.
 */
function ViceLaunch() {
  return (
    <div className="pl-vice">
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg,#12061f 0%,#1f0c38 34%,#4a1460 50%,#a12b6c 56.5%,#1a0b2e 56.6%,#140823 100%)" }} />
        <div style={{ position: "absolute", left: "50%", top: "calc(56.5% - 300px)", width: 460, height: 340, marginLeft: -230, borderRadius: "50%", background: "radial-gradient(circle, rgba(255,62,165,.5), transparent 66%)", filter: "blur(24px)", animation: "pl-in .8s ease both" }} />
        <div className="vc-launch-sun" style={{ position: "absolute", left: "50%", top: "calc(56.5% - 270px)", width: 270, height: 270, marginLeft: -135, borderRadius: "50%", animation: "vc-sun .9s cubic-bezier(.2,.7,.2,1) .05s both" }} />
        <div style={{ position: "absolute", left: 0, right: 0, top: "56.5%", height: 2, background: "linear-gradient(90deg,transparent,#ff3ea5 18%,#ffa8d6 50%,#ff3ea5 82%,transparent)", boxShadow: "0 0 14px #ff3ea5" }} />
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, top: "56.5%", overflow: "hidden", perspective: 420 }}>
          <div className="pl-vice-grid" style={{ position: "absolute", left: "-80%", right: "-80%", top: 0, bottom: -80, transformOrigin: "50% 0", transform: "rotateX(62deg)", backgroundImage: "linear-gradient(rgba(45,226,230,.65) 1.5px,transparent 1.5px),linear-gradient(90deg,rgba(45,226,230,.65) 1.5px,transparent 1.5px)", backgroundSize: "40px 40px", animation: "vc-grid-40 1.4s linear infinite", WebkitMaskImage: "linear-gradient(180deg,transparent,#000 30%)", maskImage: "linear-gradient(180deg,transparent,#000 30%)" }} />
        </div>
        <svg viewBox="0 0 200 340" style={{ position: "absolute", left: -58, top: "calc(56.5% - 290px)", width: 200, height: 340, fill: "#0c0416", transform: "rotate(-5deg)" }}>
          <PalmPaths />
        </svg>
        <svg viewBox="0 0 200 340" style={{ position: "absolute", right: -36, top: "calc(56.5% - 233px)", width: 150, height: 255, fill: "#0c0416", transform: "scaleX(-1) rotate(-4deg)" }}>
          <PalmPaths />
        </svg>
      </div>

      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, paddingBottom: 40 }}>
        <div style={{ position: "relative", width: 150, height: 198 }}>
          <svg width="150" height="198" viewBox="0 0 100 132" style={{ overflow: "visible", display: "block" }}>
            <defs>
              <linearGradient id="vld-r" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#ff3ea5" stopOpacity=".5" />
                <stop offset="1" stopColor="#ff3ea5" stopOpacity=".06" />
              </linearGradient>
              <linearGradient id="vld-l" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#ff79c0" stopOpacity=".18" />
                <stop offset="1" stopColor="#ff79c0" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="vld-g" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#2de2e6" stopOpacity="0" />
                <stop offset=".5" stopColor="#bff8fa" />
                <stop offset="1" stopColor="#2de2e6" stopOpacity="0" />
              </linearGradient>
              <clipPath id="vld-clip">
                <polygon points="32,20 50,30 68,20 68,100 50,110 32,100" />
              </clipPath>
            </defs>

            <rect x="2" y="113" width="96" height="1.6" style={{ fill: "url(#vld-g)", filter: "drop-shadow(0 0 5px #2de2e6)", transformOrigin: "50px 113px", animation: "pl-line .5s cubic-bezier(.2,.7,.2,1) .05s both" }} />

            <g style={{ animation: "pl-fill .5s ease .75s both" }}>
              <polygon points="32,20 50,30 50,110 32,100" style={{ fill: "url(#vld-l)" }} />
              <polygon points="50,30 68,20 68,100 50,110" style={{ fill: "url(#vld-r)" }} />
              <polygon points="50,10 68,20 50,30 32,20" style={{ fill: "rgba(255,121,192,.35)" }} />
            </g>

            <g style={{ fill: "none", stroke: "#ff79c0", strokeWidth: 1.2, strokeLinejoin: "round", filter: "drop-shadow(0 0 4px #ff3ea5) drop-shadow(0 0 10px rgba(255,62,165,.6))" }}>
              <polygon pathLength={1} points="32,20 50,30 50,110 32,100" style={{ strokeDasharray: 1, animation: "pl-draw .7s cubic-bezier(.4,0,.2,1) .2s both" }} />
              <polygon pathLength={1} points="50,30 68,20 68,100 50,110" style={{ strokeDasharray: 1, animation: "pl-draw .7s cubic-bezier(.4,0,.2,1) .3s both" }} />
              <polygon pathLength={1} points="50,10 68,20 50,30 32,20" style={{ strokeDasharray: 1, animation: "pl-draw .45s cubic-bezier(.4,0,.2,1) .55s both" }} />
            </g>

            <g style={{ stroke: "#ff79c0", strokeWidth: 0.5, opacity: 0.55, animation: "pl-in .4s ease .95s both" }}>
              <line x1="32" y1="44" x2="50" y2="54" />
              <line x1="50" y1="54" x2="68" y2="44" />
              <line x1="32" y1="64" x2="50" y2="74" />
              <line x1="50" y1="74" x2="68" y2="64" />
              <line x1="32" y1="84" x2="50" y2="94" />
              <line x1="50" y1="94" x2="68" y2="84" />
            </g>

            <line x1="50" y1="30" x2="50" y2="110" style={{ stroke: "#d9fdff", strokeWidth: 1.6, filter: "drop-shadow(0 0 5px #2de2e6) drop-shadow(0 0 12px #2de2e6)", animation: "pl-in .3s ease 1s both, pl-edge 1.6s ease-in-out 1.3s infinite" }} />

            <g style={{ clipPath: "url(#vld-clip)" }}>
              <rect className="pl-scanline" x="30" y="20" width="40" height="3" style={{ fill: "#d9fdff", opacity: 0, filter: "blur(1px)", animation: "pl-scan 1.8s ease-in-out 1.3s infinite" }} />
            </g>
          </svg>
        </div>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, animation: "pl-in .5s ease 1.05s both" }}>
          <span className="pl-vice-script" style={{ fontFamily: "'Mr Dafoe', cursive", fontSize: 58, lineHeight: 1, padding: "0 8px 6px", whiteSpace: "nowrap", background: "linear-gradient(180deg,#ffffff 0%,#ffd0ea 38%,#ff3ea5 58%,#9b2fd6 100%)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", filter: "drop-shadow(0 0 8px rgba(255,62,165,.8))", transform: "rotate(-6deg)", animation: "vc-flicker 5s linear 2s infinite" }}>
            Vice City
          </span>
          <span style={{ fontFamily: "'Kanit', var(--font-body)", fontStyle: "italic", fontWeight: 500, fontSize: 15, letterSpacing: ".42em", paddingLeft: ".42em", color: "#2de2e6", textShadow: "0 0 6px rgba(45,226,230,.95), 0 0 18px rgba(45,226,230,.5)", animation: "pl-word .6s cubic-bezier(.2,.7,.2,1) 1.2s both" }}>
            FANTASY
          </span>
        </div>
      </div>

      <div style={{ position: "absolute", left: 0, right: 0, bottom: "calc(92px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", alignItems: "center", gap: 12, animation: "pl-in .4s ease 1.4s both" }}>
        <div style={{ position: "relative", width: 120, height: 2, borderRadius: 1, overflow: "hidden", background: "rgba(45,226,230,.18)" }}>
          <div className="pl-sweep" style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: "40%", background: "linear-gradient(90deg,transparent,#ff79c0,#2de2e6,transparent)", boxShadow: "0 0 10px #ff3ea5", animation: "pl-bar 1.3s cubic-bezier(.5,0,.5,1) 1.4s infinite" }} />
        </div>
        <div style={{ position: "relative", height: 14, width: 220, fontSize: 10, letterSpacing: ".2em", color: "#ffd0ea", textShadow: "0 0 6px rgba(255,62,165,.8)", textAlign: "center" }}>
          <span className="pl-status-line" style={{ position: "absolute", inset: 0, opacity: 0, animation: "pl-status 3.6s ease 1.4s infinite" }}>SYNCING ROSTERS</span>
          <span className="pl-status-line" style={{ position: "absolute", inset: 0, opacity: 0, animation: "pl-status 3.6s ease 2.6s infinite" }}>PULLING LIVE SCORES</span>
          <span className="pl-status-line" style={{ position: "absolute", inset: 0, opacity: 0, animation: "pl-status 3.6s ease 3.8s infinite" }}>GRADING BEST BALL</span>
        </div>
      </div>

      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "repeating-linear-gradient(180deg, rgba(10,0,20,.22) 0 1px, transparent 1px 3px)" }} />
      <div className="pl-vice-track" style={{ position: "absolute", left: 0, right: 0, top: 0, height: 60, pointerEvents: "none", background: "linear-gradient(180deg,transparent,rgba(255,255,255,.06) 40%,rgba(45,226,230,.08) 56%,transparent)", animation: "vc-track 6s linear infinite" }} />
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "radial-gradient(ellipse at center, transparent 60%, rgba(20,0,30,.55) 100%)", boxShadow: "inset 2px 0 0 rgba(255,62,165,.22), inset -2px 0 0 rgba(45,226,230,.22)" }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: "calc(56px + env(safe-area-inset-bottom))", textAlign: "center", fontFamily: "'Kanit', var(--font-body)", fontStyle: "italic", fontWeight: 500, fontSize: 10, letterSpacing: ".3em", color: "#ff79c0", textShadow: "0 0 6px rgba(255,62,165,.8)", animation: "pl-in .4s ease 1.6s both" }}>
        THROUGH DEC 15
      </div>
    </div>
  );
}

