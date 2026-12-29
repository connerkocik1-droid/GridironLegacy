"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { headshot, logo } from "@/data/league-data";
import { deck, chapterOf, wrappedView, type Playing } from "@/lib/season-wrapped-view";
import type { WrapSeason } from "@/lib/season-wrapped";
import { useLogos } from "@/lib/use-logos";
import TeamCrest from "./TeamCrest";
import s from "./SeasonWrapped.module.css";

/** The stage the slides are drawn on. It is scaled to the phone, and grows down a taller one. */
const W = 390;
const H = 844;
const HOLD = 8000;
const STING = 1150;

function Crest({ of, size }: { of: { id: string; fr: string }; size: number }) {
  const logos = useLogos();
  return <TeamCrest franchise={of.fr} logo={logos[of.id] ?? null} size={size} />;
}

/** A player's headshot in a circle rimmed in his club's colour. A defense is its club. */
function Face({ of, size }: { of: { name: string; pos: string; team: string | null; c1: string }; size: number }) {
  const club = of.pos === "D/ST";
  const src = club ? logo(of.team ?? "") : headshot(of.name);
  return (
    <span
      aria-hidden
      style={{
        flex: "none",
        width: size,
        height: size,
        borderRadius: "50%",
        overflow: "hidden",
        display: "grid",
        placeItems: "center",
        background: "#0E333D",
        boxShadow: `0 0 0 1.5px ${of.c1}`,
        fontSize: size * 0.3,
        fontWeight: 600,
      }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          style={
            club
              ? { width: "66%", height: "66%", objectFit: "contain" }
              : { width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }
          }
        />
      ) : of.pos === "D/ST" ? (
        (of.team ?? "")
      ) : (
        of.pos
      )}
    </span>
  );
}

function Logo({ id = "one" }: { id?: string }) {
  return (
    <svg
      role="img"
      aria-label="Pylon Fantasy"
      width={101}
      height={34}
      viewBox="-1 -1 110.5 37"
      fill="none"
      strokeLinejoin="miter"
      strokeMiterlimit="1.5"
    >
      <defs>
        <linearGradient id={id + "w"} x1="0" y1="6" x2="0" y2="18.5" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.5" stopColor="#FFFFFF" />
          <stop offset="0.5" stopColor="#FFC296" />
          <stop offset="1" stopColor="#FFE9D6" />
        </linearGradient>
        <linearGradient id={id + "c"} x1="12" y1="0" x2="48" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF7A26" stopOpacity="0.6" />
          <stop offset="1" stopColor="#FF7A26" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id + "l"} x1="9" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFF3E2" />
          <stop offset="0.22" stopColor="#FFA45F" />
          <stop offset="1" stopColor="#FF8A3D" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id={id + "a"} x1="0" y1="2" x2="0" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#D26A28" />
          <stop offset="1" stopColor="#7E3510" />
        </linearGradient>
        <linearGradient id={id + "b"} x1="0" y1="2" x2="0" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFB277" />
          <stop offset="0.55" stopColor="#FF8A3D" />
          <stop offset="1" stopColor="#FF6A14" />
        </linearGradient>
        <linearGradient id={id + "f"} x1="0" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF8A3D" />
          <stop offset="1" stopColor="#FFBE8E" />
        </linearGradient>
        <radialGradient
          id={id + "g"}
          cx="8"
          cy="21.8"
          r="21"
          gradientUnits="userSpaceOnUse"
          gradientTransform="matrix(1 0 0 .24 0 16.57)"
        >
          <stop offset="0" stopColor="#FF9A52" stopOpacity="0.7" />
          <stop offset="0.5" stopColor="#FF9A52" stopOpacity="0.2" />
          <stop offset="1" stopColor="#FF9A52" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform="translate(8.3 0) skewX(-13)">
        <ellipse cx="8" cy="21.8" rx="21" ry="5" fill={`url(#${id}g)`} />
        <rect x="9.6" y="21.1" width="90.4" height="1.6" fill={`url(#${id}l)`} />
        <rect x="9.6" y="20.7" width="14" height="2.4" rx="1.2" fill="#FFFFFF" />
        <polygon points="0,1.9 4.5,3.9 4.5,23 0,21.2" fill={`url(#${id}a)`} />
        <polygon points="4.5,3.9 9,1.9 9,21.2 4.5,23" fill={`url(#${id}b)`} />
        <polygon points="4.5,-.2 9,1.9 4.5,3.9 0,1.9" fill="#FFF0DF" />
        <path stroke="#FFF0DF" strokeWidth=".7" d="M4.5 3.9V23" />
        <path
          stroke={`url(#${id}w)`}
          strokeWidth="3"
          d="M15.5 18.5V7.5H24.6L26.9 9.8V11.4L24.6 13.7H15.5M33.4 6V9.8L35.9 12.3H42.3L44.8 9.8V6M39.1 12.3V18.5M51.3 6V14.7L53.6 17H63M69.3 7.5H76.7L79 9.8V14.7L76.7 17H69.3L67 14.7V9.8Z"
        />
        <polygon fill={`url(#${id}w)`} points="84,6 87.6,6 97,14.6 97,6 100,6 100,18.5 96.4,18.5 87,9.9 87,18.5 84,18.5" />
        <path
          stroke={`url(#${id}c)`}
          strokeWidth="3"
          d="M15.5 18.5V7.5H24.6L26.9 9.8V11.4L24.6 13.7H15.5M33.4 6V9.8L35.9 12.3H42.3L44.8 9.8V6M39.1 12.3V18.5M51.3 6V14.7L53.6 17H63M69.3 7.5H76.7L79 9.8V14.7L76.7 17H69.3L67 14.7V9.8Z"
        />
        <path
          stroke={`url(#${id}f)`}
          strokeWidth="1.8"
          d="M.9 34.5V27.1H11.6M.9 30.8H9.8M15.8 34.5V29.2L17.9 27.1H23.2L25.3 29.2V34.5M15.8 31.7H25.3M44 27.1H55.8M49.9 27.1V34.5M59.9 34.5V29.2L62 27.1H67.3L69.4 29.2V34.5M59.9 31.7H69.4M85.2 27.1H74.6V30.4H84.3V33.6H73.6M89.2 26.2V28.4L91.2 30.4H97.1L99.1 28.4V26.2M94.15 30.4V34.5"
        />
        <polygon
          fill={`url(#${id}f)`}
          points="29.4,26.2 31.8,26.2 39.3,32.6 39.3,26.2 41.1,26.2 41.1,34.5 38.7,34.5 31.2,28.1 31.2,34.5 29.4,34.5"
        />
      </g>
    </svg>
  );
}

/** What the share button sends: the card, in words. */
function shareText(v: ReturnType<typeof wrappedView>) {
  const facts = [...v.sh.big.map((b) => `${b.v} ${b.k}`), ...v.sh.l.map((l) => `${l.k}: ${l.v}`)];
  return [`${v.me.fr}, ${v.season} Season Wrapped`, v.sh.t, ...facts, "pylonn.app"].join("\n");
}

export default function SeasonWrapped({
  season,
  year,
  meId,
  people,
}: {
  season: WrapSeason;
  year: number;
  meId: string;
  people: Record<string, [string, string | null]>;
}) {
  const [all, setAll] = useState(false);
  const [i, setI] = useState(0);
  const [st, setSt] = useState<Playing>({ sting: false, on: false, said: null });
  const [box, setBox] = useState<{ k: number; h: number } | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cut = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const fit = () => {
      const k = Math.min(window.innerWidth / W, window.innerHeight / H);
      setBox({ k, h: window.innerHeight / k });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      if (hold.current) clearTimeout(hold.current);
      if (cut.current) clearTimeout(cut.current);
    };
  }, []);

  const slides = useMemo(() => deck(all), [all]);
  const move = useCallback(
    (to: number, play: boolean) => {
      const n = Math.max(0, Math.min(slides.length - 1, to));
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const sting = !still && n > i && (i === 0 || chapterOf(all, slides[n]) !== chapterOf(all, slides[i]));
      if (cut.current) clearTimeout(cut.current);
      setI(n);
      setSt({ sting, on: play && n > 0 && n < slides.length - 1, said: null });
      if (sting) cut.current = setTimeout(() => setSt((was) => ({ ...was, sting: false })), STING);
    },
    [all, i, slides],
  );

  // Playing: each slide holds, then hands over to the next.
  useEffect(() => {
    if (!st.on) return;
    const t = setTimeout(() => move(i + 1, true), HOLD + (st.sting ? STING : 0));
    hold.current = t;
    return () => clearTimeout(t);
    // The stinger ending is not a new slide, so it does not restart the hold.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.on, i, move]);

  const v = useMemo(
    () => wrappedView(season, year, meId, all, i, st, (n) => people[n] ?? ["", null]),
    [season, year, meId, all, i, st, people],
  );

  async function share() {
    const text = shareText(v);
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setSt((was) => ({ ...was, said: "Copied" }));
    } catch {
      // Closing the share sheet lands here too, and is not a failure to report.
    }
  }

  const act = {
    next: () => move(i + 1, i === 0 || st.on),
    prev: () => move(i - 1, st.on),
    again: () => move(0, false),
    flip: () => setSt((was) => ({ ...was, on: !was.on })),
    share: () => void share(),
    other: () => {
      setAll((was) => !was);
      move(0, false);
    },
  };

  return (
    <div className={s.page} role="region" aria-label="Season Wrapped">
      <div aria-hidden className={s.glow}>
        <span />
        <span />
        <span />
      </div>
      <div className={s.stage} style={box ? { height: box.h, zoom: box.k } : { visibility: "hidden" }}>
        {v.is.cover ? (
          <section style={{ position: "relative", flex: 1, display: "flex", flexDirection: "column" }}>
            <svg
              aria-hidden
              width="390"
              height="844"
              viewBox="0 0 390 844"
              fill="none"
              style={{ position: "absolute", left: -16, top: -44 }}
            >
              <defs>
                <linearGradient id="wba" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#D26A28" />
                  <stop offset="1" stopColor="#7E3510" />
                </linearGradient>
                <linearGradient id="wbb" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#FFB277" />
                  <stop offset=".55" stopColor="#FF8A3D" />
                  <stop offset="1" stopColor="#FF6A14" />
                </linearGradient>
                <linearGradient id="wbs" x1="0" y1="1" x2="0" y2="0">
                  <stop offset="0" stopColor="#FFB277" stopOpacity=".75" />
                  <stop offset="1" stopColor="#FF8A3D" stopOpacity="0" />
                </linearGradient>
                <radialGradient id="wbg">
                  <stop offset="0" stopColor="#FF9A52" stopOpacity=".6" />
                  <stop offset="1" stopColor="#FF9A52" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="wbf" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#6DA5B0" stopOpacity="0" />
                  <stop offset=".25" stopColor="#6DA5B0" stopOpacity=".55" />
                  <stop offset=".5" stopColor="#6DA5B0" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d="M195 330L-420 844M195 330L-110 844M195 330L195 844M195 330L500 844M195 330L810 844" stroke="url(#wbf)" />
              <path d="M0 398H390" stroke="#6DA5B0" strokeOpacity=".3" />
              <path d="M0 436H390" stroke="#6DA5B0" strokeOpacity=".45" strokeWidth="1.4" />
              <path className={s.shaft} d="M160 200L230 200L330 0L60 0Z" fill="url(#wbs)" />
              <ellipse className={s.pulse} cx="195" cy="486" rx="210" ry="46" fill="url(#wbg)" />
              <path d="M0 490H390" stroke="#FFB277" strokeWidth="4" style={{ filter: "drop-shadow(0 0 8px #FF8A3D)" }} />
              <rect
                className={s.run}
                x="390"
                y="487"
                width="90"
                height="6"
                rx="3"
                fill="#FFFFFF"
                style={{ filter: "drop-shadow(0 0 8px #FFB277)" }}
              />
              <g className={s.pulse} style={{ filter: "drop-shadow(0 0 16px rgba(255,138,61,.8))" }}>
                <path d="M160 190L195 208V498L160 480Z" fill="url(#wba)" />
                <path d="M195 208L230 190V480L195 498Z" fill="url(#wbb)" />
                <path d="M195 172L230 190L195 208L160 190Z" fill="#FFF0DF" />
                <path d="M195 208V498" stroke="#FFF0DF" strokeWidth="2" />
              </g>
            </svg>
            <div
              style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", height: 44 }}
            >
              <Logo />
              <Link
                href="/"
                aria-label="Close"
                style={{
                  pointerEvents: "auto",
                  width: 44,
                  height: 44,
                  marginRight: -12,
                  display: "grid",
                  placeItems: "center",
                  color: "#F2FAFA",
                }}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden
                >
                  <path d="M5 5l14 14M19 5L5 19" />
                </svg>
              </Link>
            </div>
            <div style={{ position: "relative", marginTop: "auto" }}>
              <h1 style={{ margin: 0, fontWeight: 600 }}>
                <span
                  className={s.w1}
                  style={{
                    display: "block",
                    fontSize: 148,
                    lineHeight: "118px",
                    fontStretch: "74%",
                    letterSpacing: -3,
                    marginLeft: -6,
                    color: "#FFFFFF",
                    textShadow: "0 0 44px rgba(255,138,61,.75)",
                  }}
                >
                  {v.season}
                </span>
                <span
                  className={s.w2}
                  style={{ display: "block", fontSize: 42, lineHeight: "50px", fontStretch: "100%", color: "#FF9A52" }}
                >
                  {"Season Wrapped"}
                </span>
              </h1>
              <div className={s.w3} style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 11 }}>
                {v.me.solo ? (
                  <span
                    style={{
                      flex: "none",
                      width: 44,
                      height: 44,
                      boxSizing: "border-box",
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "#0E333D",
                      border: `2px solid ${v.me.c}`,
                      boxShadow: `0 0 18px ${v.me.c}77`,
                    }}
                  >
                    <Crest of={v.me} size={27} />
                  </span>
                ) : null}
                <span style={{ fontSize: 18, lineHeight: "22px", fontWeight: 600, fontStretch: "90%" }}>
                  {v.me.fr}
                  <br />
                  <span style={{ fontSize: 14, fontWeight: 400, color: "#C2D8DC" }}>{v.me.sub}</span>
                </span>
              </div>
              {v.open ? (
                <div style={{ pointerEvents: "auto", marginTop: 18 }}>
                  <button
                    type="button"
                    onClick={act.next}
                    style={{
                      display: "grid",
                      placeItems: "center",
                      boxSizing: "border-box",
                      fontWeight: 700,
                      fontStretch: "88%",
                      textDecoration: "none",
                      padding: 0,
                      width: "100%",
                      minHeight: 54,
                      border: 0,
                      background: "#FF8A3D",
                      color: "#10252B",
                      fontSize: 18,
                      boxShadow: "0 0 28px rgba(255,138,61,.55)",
                    }}
                  >
                    {v.playT}
                  </button>
                  <button
                    type="button"
                    onClick={act.other}
                    style={{
                      minHeight: 46,
                      display: "grid",
                      placeItems: "center",
                      boxSizing: "border-box",
                      fontWeight: 700,
                      fontStretch: "88%",
                      textDecoration: "none",
                      padding: 0,
                      width: "100%",
                      border: 0,
                      background: "transparent",
                      color: "#F2FAFA",
                      fontSize: 16,
                    }}
                  >
                    {v.otherT}
                  </button>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
        {v.playing ? (
          <>
            <div
              style={{ position: "relative", flex: "none", height: 26 }}
              role="progressbar"
              aria-label="Season Wrapped"
              aria-valuemin={1}
              aria-valuemax={v.of}
              aria-valuenow={v.at}
            >
              <svg
                aria-hidden
                width="358"
                height="26"
                viewBox="0 0 358 26"
                fill="none"
                style={{ display: "block", overflow: "visible" }}
              >
                <path d="M0 18H346" stroke="#2F6572" strokeWidth="3" />
                {v.tick.map((k, kK) => (
                  <path key={kK} d={k.d} strokeWidth="1.5" style={{ stroke: k.c }} />
                ))}
                <path d={v.ball.d} stroke="#FF8A3D" strokeWidth="3" style={{ filter: "drop-shadow(0 0 5px #FF8A3D)" }} />
                <g style={{ filter: "drop-shadow(0 0 5px rgba(255,138,61,.9))" }}>
                  <path d="M344 3L350 6V24L344 21Z" fill="#A6501C" />
                  <path d="M350 6L356 3V21L350 24Z" fill="#FF8A3D" />
                  <path d="M350 0L356 3L350 6L344 3Z" fill="#FFF0DF" />
                </g>
                <g transform={v.ball.at}>
                  <ellipse cx="0" cy="0" rx="8.5" ry="5.4" fill="#FFFFFF" stroke="#0B2A33" strokeWidth="1.5" />
                  <path d="M-3.500 0H3.500M-1.500 -1.600V1.600M1.500 -1.600V1.600" stroke="#0B2A33" strokeWidth="1.200" />
                </g>
              </svg>
            </div>
            <div
              style={{
                position: "relative",
                zIndex: 4,
                flex: "none",
                height: 44,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                pointerEvents: "auto",
              }}
            >
              <span style={{ fontSize: 16, fontWeight: 600, fontStretch: "92%", color: "#FFB277" }}>{v.chap}</span>
              <span style={{ display: "flex", marginRight: -12 }}>
                <button
                  type="button"
                  aria-label={v.playSays}
                  onClick={act.flip}
                  style={{
                    width: 44,
                    height: 44,
                    border: 0,
                    padding: 0,
                    background: "transparent",
                    color: "#F2FAFA",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                    <path d={v.playD} />
                  </svg>
                </button>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={act.again}
                  style={{
                    width: 44,
                    height: 44,
                    border: 0,
                    padding: 0,
                    background: "transparent",
                    color: "#F2FAFA",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    aria-hidden
                  >
                    <path d="M5 5l14 14M19 5L5 19" />
                  </svg>
                </button>
              </span>
            </div>
          </>
        ) : null}
        {v.is.points ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 30,
                lineHeight: "34px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {"You scored"}
            </h2>
            <div
              className={s.w2}
              style={{
                fontSize: `${v.pts.z}px`,
                lineHeight: 0.9,
                fontWeight: 600,
                fontStretch: "74%",
                color: "#FF9A52",
                whiteSpace: "nowrap",
                textShadow: "0 0 40px rgba(255,138,61,.6)",
              }}
            >
              {v.pts.n}
            </div>
            <h2
              className={s.w1}
              style={{
                margin: "14px 0 0",
                fontSize: 24,
                lineHeight: "27px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {"points, "}
              <span style={{ color: "#FFE14A" }}>{v.pts.rank}</span>
            </h2>
            <div
              style={{
                flex: 1,
                minHeight: 0,
                margin: "20px -4px 0",
                display: "grid",
                gridTemplateColumns: "repeat(14, minmax(0, 1fr))",
                gap: 5,
              }}
            >
              {v.pts.weeks.map((k, kK) => (
                <span key={kK} style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ position: "relative", flex: 1 }}>
                    <span
                      className={s.up}
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: k.h,
                        background: k.bg,
                        boxShadow: k.g,
                        animationDelay: k.d,
                      }}
                    />
                    <span style={{ position: "absolute", left: -2, right: -2, bottom: k.o, height: 3, background: "#FFFFFF" }} />
                  </span>
                  <span
                    style={{
                      height: 24,
                      lineHeight: "26px",
                      textAlign: "center",
                      fontSize: 13,
                      fontStretch: "80%",
                      color: k.ink,
                    }}
                  >
                    {k.w}
                  </span>
                </span>
              ))}
            </div>
            <div style={{ marginTop: 16 }}>
              <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
                {"You went "}
                <b style={{ fontWeight: 600 }}>{v.me.rec}</b>
                {" in the regular season. The white line is what your opponent scored, so orange weeks are wins."}
              </p>
            </div>
          </section>
        ) : null}
        {v.is.seed ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {v.seed.t}
            </h2>
            <div style={{ flex: 1, minHeight: 0, margin: "24px -16px 18px", position: "relative" }}>
              <svg
                width="390"
                height="450"
                viewBox="0 0 390 450"
                fill="none"
                role="img"
                aria-label={v.seed.alt}
                style={{ display: "block" }}
              >
                <rect x="0" y="0" width="390" height={v.seed.cut} fill="#8FD0FF" fillOpacity=".09" />
                <path
                  d={`M0 ${v.seed.cut}H390`}
                  stroke="#8FD0FF"
                  strokeWidth="2"
                  style={{ filter: "drop-shadow(0 0 6px #8FD0FF)" }}
                />
                <text x="374" y="24" textAnchor="end" fontSize="16" fontWeight="600" fill="#8FD0FF">
                  {"In the playoffs"}
                </text>
                <text x="16" y="418" fontSize="16" fill="#A9C6CC">
                  {"Out"}
                </text>
                <path
                  className={s.draw}
                  pathLength="1"
                  d={v.seed.d}
                  stroke="#FF8A3D"
                  strokeWidth="5"
                  strokeLinejoin="round"
                  style={{ filter: "drop-shadow(0 0 9px rgba(255,138,61,.9))" }}
                />
                {v.seed.dots.map((q, qK) => (
                  <g key={qK}>
                    <circle cx={q.x} cy={q.y} r={q.r} stroke="#FF8A3D" strokeWidth="2.5" style={{ fill: q.f }} />
                    <text x={q.x} y="444" fontSize="13" textAnchor="middle" fill="#A9C6CC">
                      {q.w}
                    </text>
                  </g>
                ))}
                <text x={v.seed.lx} y={v.seed.ly} fontSize="34" fontWeight="600" textAnchor="middle" fill="#FFFFFF">
                  {v.seed.n}
                </text>
              </svg>
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {v.seed.foot}
            </p>
          </section>
        ) : null}
        {v.is.best ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {"Your best week was "}
              <span style={{ color: "#FFE14A" }}>
                {"Week "}
                {v.best.w}
              </span>
            </h2>
            <div
              className={s.slab}
              style={{
                margin: "30px -16px 0",
                padding: "22px 16px 20px",
                background: `linear-gradient(90deg, ${v.best.a}, ${v.best.b})`,
                color: v.best.ink,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                <span style={{ fontSize: 88, lineHeight: "72px", fontWeight: 700, fontStretch: "74%" }}>{v.best.s}</span>
                <span style={{ textAlign: "right", fontSize: 17, lineHeight: "22px" }}>
                  <b style={{ fontSize: 26, fontWeight: 700 }}>{v.best.r}</b>
                  <br />
                  {v.best.opp} {v.best.o}
                </span>
              </div>
            </div>
            <div style={{ marginTop: 34, flex: 1, minHeight: 0 }}>
              {v.best.top.map((p, pK) => (
                <div
                  key={pK}
                  className={s.w2}
                  style={{
                    height: 74,
                    display: "flex",
                    alignItems: "center",
                    gap: 13,
                    borderTop: "1px solid #2F6572",
                    whiteSpace: "nowrap",
                  }}
                >
                  <Face of={p} size={50} />
                  <span style={{ flex: 1, minWidth: 0, fontSize: 19, fontWeight: 600, fontStretch: "88%" }}>
                    {p.n}
                    <span
                      aria-hidden
                      style={{
                        display: "block",
                        marginTop: 6,
                        height: 7,
                        width: p.w,
                        background: "#FF8A3D",
                        boxShadow: "0 0 10px rgba(255,138,61,.7)",
                      }}
                    />
                  </span>
                  <b style={{ fontSize: 30, fontWeight: 600, fontStretch: "76%" }}>{p.v}</b>
                </div>
              ))}
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {v.best.says}
            </p>
          </section>
        ) : null}
        {v.is.away ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {"The one that got away"}
            </h2>
            <div style={{ marginTop: 34, display: "flex", alignItems: "flex-end", gap: 14 }}>
              <div
                className={s.w2}
                style={{
                  fontSize: 136,
                  lineHeight: 0.9,
                  fontWeight: 600,
                  fontStretch: "74%",
                  color: "#FF9A52",
                  whiteSpace: "nowrap",
                  textShadow: "0 0 40px rgba(255,138,61,.6)",
                }}
              >
                {v.away.gap}
              </div>
              <span style={{ fontSize: 20, lineHeight: "25px", paddingBottom: 2 }}>
                {"points short of"}
                <br />
                <b style={{ fontWeight: 600 }}>
                  {v.away.who}
                  {" in Week "}
                  {v.away.w}
                </b>
              </span>
            </div>
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 30 }}>
              {v.away.bars.map((b, bK) => (
                <div key={bK}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                    <span style={{ fontSize: 18, fontWeight: 600 }}>{b.k}</span>
                    <span style={{ fontSize: 32, fontStretch: "76%", fontWeight: b.fw }}>{b.v}</span>
                  </div>
                  <div style={{ margin: "9px -16px 0 0", height: 30, position: "relative" }}>
                    <span
                      className={s.grow}
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        bottom: 0,
                        width: b.w,
                        background: b.c,
                        boxShadow: `0 0 20px ${b.g}`,
                      }}
                    />
                    <span
                      style={{ position: "absolute", left: v.away.line, top: -8, bottom: -8, width: 3, background: "#FFFFFF" }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              <b style={{ fontWeight: 600, color: "#FFE14A" }}>{v.away.need}</b>
              {" would have won it."}
            </p>
          </section>
        ) : null}
        {v.is.rivals ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <div style={{ position: "absolute", inset: "0 -16px -24px", display: "flex", flexDirection: "column" }}>
              {v.riv.map((r, rK) => (
                <div
                  key={rK}
                  style={{
                    flex: 1,
                    minHeight: 0,
                    padding: "20px 16px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    background: r.bg,
                  }}
                >
                  <div className={s.w1} style={{ fontSize: 26, fontWeight: 600, fontStretch: "90%" }}>
                    {r.t}
                  </div>
                  <div style={{ marginTop: 12, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span
                      className={s.w2}
                      style={{
                        fontSize: 126,
                        lineHeight: "112px",
                        fontWeight: 600,
                        fontStretch: "74%",
                        color: r.c,
                        textShadow: `0 0 36px ${r.c}88`,
                      }}
                    >
                      {r.rec}
                    </span>
                    <span
                      style={{
                        flex: "none",
                        width: 104,
                        height: 104,
                        boxSizing: "border-box",
                        borderRadius: "50%",
                        display: "grid",
                        placeItems: "center",
                        background: "#0E333D",
                        border: `2px solid ${r.c}`,
                        boxShadow: `0 0 18px ${r.c}77`,
                      }}
                    >
                      <Crest of={r} size={64} />
                    </span>
                  </div>
                  <div className={s.w3} style={{ marginTop: 14, fontSize: 19, lineHeight: "26px" }}>
                    {r.x}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {v.is.mvp ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <div
              aria-hidden
              style={{
                position: "absolute",
                left: -16,
                right: -16,
                top: 0,
                height: 470,
                background: `radial-gradient(300px 260px at 50% 52%, ${v.mvp.c1}88, transparent 72%)`,
              }}
            />
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 26,
                lineHeight: "29px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {"Your MVP"}
            </h2>
            <div
              className={s.w1}
              style={{
                position: "relative",
                margin: "26px auto 0",
                width: 262,
                height: 262,
                borderRadius: "50%",
                overflow: "hidden",
                boxShadow: `0 0 60px ${v.mvp.c1}aa, inset 0 0 0 3px #FF8A3D`,
                background: "#0E333D",
              }}
            >
              <Face of={v.mvp} size={262} />
            </div>
            <div className={s.w2} style={{ position: "relative", marginTop: 26, fontSize: 23, lineHeight: "27px" }}>
              {v.mvp.first}
            </div>
            <div
              className={s.w2}
              style={{
                position: "relative",
                fontSize: v.mvp.z,
                lineHeight: 1,
                fontWeight: 700,
                fontStretch: "78%",
                whiteSpace: "nowrap",
                color: "#FFE14A",
              }}
            >
              {v.mvp.last}
            </div>
            <div
              className={s.w3}
              style={{ position: "relative", marginTop: 14, display: "flex", alignItems: "baseline", gap: 12 }}
            >
              <b
                style={{
                  fontSize: 62,
                  lineHeight: "56px",
                  fontWeight: 600,
                  fontStretch: "74%",
                  color: "#FF9A52",
                  textShadow: "0 0 30px rgba(255,138,61,.6)",
                }}
              >
                {v.mvp.v}
              </b>
              <span style={{ fontSize: 18 }}>{"points in your lineup"}</span>
            </div>
            <div
              style={{ position: "relative", marginTop: "auto", display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 22 }}
            >
              {v.mvp.rest.map((p, pK) => (
                <div
                  key={pK}
                  style={{
                    height: 46,
                    borderTop: "1px solid #4F8794",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: 16,
                    fontStretch: "84%",
                    whiteSpace: "nowrap",
                  }}
                >
                  <span>{p.n}</span>
                  <b style={{ fontWeight: 600 }}>{p.v}</b>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {v.is.games ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {"Your three biggest games"}
            </h2>
            <div style={{ flex: 1, minHeight: 0, margin: "20px -16px 20px" }}>
              <svg
                width="390"
                height="520"
                viewBox="0 0 390 520"
                fill="none"
                role="img"
                aria-label={v.gm.alt}
                style={{ display: "block", overflow: "visible" }}
              >
                <path d="M0 424H390" stroke="#FFB277" strokeWidth="3" style={{ filter: "drop-shadow(0 0 7px #FF8A3D)" }} />
                {v.gm.l.map((g, gK) => (
                  <g key={gK}>
                    <g className={s.up2} style={{ animationDelay: g.dl }}>
                      <polygon points={g.p.l} style={{ fill: g.a }} />
                      <polygon points={g.p.r} style={{ fill: g.b }} />
                      <polygon points={g.p.t} style={{ fill: g.t }} />
                    </g>
                    <text
                      x={g.x}
                      y={g.y}
                      textAnchor="middle"
                      fontSize="46"
                      fontWeight="600"
                      fontStretch="75%"
                      style={{ fill: g.ink }}
                    >
                      {g.v}
                    </text>
                    <text x={g.x} y="472" textAnchor="middle" fontSize="18" fontWeight="600" fill="#FFFFFF">
                      {g.n}
                    </text>
                    <text x={g.x} y="496" textAnchor="middle" fontSize="16" fill="#A9C6CC">
                      {"Week "}
                      {g.w}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {v.gm.says}
            </p>
          </section>
        ) : null}
        {v.is.rooms ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {v.rm.t}
            </h2>
            <div style={{ flex: 1, minHeight: 0, margin: "14px -16px" }}>
              <svg
                width="390"
                height="470"
                viewBox="0 0 390 470"
                fill="none"
                role="img"
                aria-label={v.rm.alt}
                style={{ display: "block" }}
              >
                <path d={v.rm.g1} stroke="#4F8794" />
                <path d={v.rm.g2} stroke="#2F6572" />
                <path d={v.rm.g3} stroke="#2F6572" />
                <path d={v.rm.sp} stroke="#2F6572" />
                <path
                  className={s.pop}
                  d={v.rm.d}
                  fill="#FF8A3D"
                  fillOpacity=".34"
                  stroke="#FF8A3D"
                  strokeWidth="3.5"
                  strokeLinejoin="round"
                  style={{ filter: "drop-shadow(0 0 12px rgba(255,138,61,.8))" }}
                />
                {v.rm.l.map((r, rK) => (
                  <g key={rK}>
                    <text
                      x={r.x}
                      y={r.y}
                      textAnchor={r.an as "start" | "middle" | "end"}
                      fontSize="28"
                      fontWeight="600"
                      style={{ fill: r.c }}
                    >
                      {r.rk}
                    </text>
                    <text x={r.x} y={r.y2} textAnchor={r.an as "start" | "middle" | "end"} fontSize="15" fill="#C2D8DC">
                      {r.k}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {"Regular season points. The outer edge is the best team at that position."}
            </p>
          </section>
        ) : null}
        {v.is.club ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <div
              aria-hidden
              style={{
                position: "absolute",
                inset: "-44px -16px -24px",
                background: `linear-gradient(180deg, transparent 6%, ${v.club.c1} 60%, ${v.club.c1})`,
                opacity: 0.5,
              }}
            />
            <div style={{ position: "relative" }}>
              <h2
                className={s.w1}
                style={{
                  margin: "20px 0 0",
                  fontSize: 34,
                  lineHeight: "38px",
                  fontWeight: 600,
                  fontStretch: "88%",
                  textWrap: "balance",
                }}
              >
                {"You’re basically "}
                {v.club.an}
                <br />
                <span style={{ color: "#FFE14A" }}>{v.club.name}</span>
                {" fan"}
              </h2>
            </div>
            <div
              className={s.w2}
              style={{
                position: "relative",
                margin: "34px 0 0 -8px",
                fontSize: 226,
                lineHeight: "178px",
                fontWeight: 800,
                fontStretch: "68%",
                letterSpacing: -6,
                color: "#FFFFFF",
                textShadow: `0 0 60px ${v.club.c1}`,
              }}
            >
              {v.club.k}
            </div>
            <div style={{ position: "relative", marginTop: 30, fontSize: 21 }}>
              <b style={{ fontWeight: 600, fontSize: 34, fontStretch: "78%" }}>{v.club.v}</b>
              {" points for your lineup"}
            </div>
            <div style={{ position: "relative", marginTop: 18 }}>
              {v.club.l.map((p, pK) => (
                <div
                  key={pK}
                  style={{
                    height: 58,
                    borderTop: "1px solid rgba(255,255,255,.35)",
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    fontSize: 18,
                  }}
                >
                  <Face of={p} size={40} />
                  <span style={{ flex: 1, fontWeight: 600, fontStretch: "88%", whiteSpace: "nowrap" }}>{p.n}</span>
                  <b style={{ fontWeight: 600 }}>{p.v}</b>
                </div>
              ))}
            </div>
            <div style={{ position: "relative", marginTop: "auto" }}>
              <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
                {"Players from "}
                {v.club.c}
                {" different NFL teams scored for you."}
              </p>
            </div>
          </section>
        ) : null}
        {v.is.draft ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {"Your 18 picks scored "}
              <span style={{ color: "#FFE14A" }}>{v.dr.sum}</span>
            </h2>
            <div
              style={{
                flex: 1,
                minHeight: 0,
                margin: "20px -8px 18px",
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gridAutoRows: "minmax(0, 1fr)",
                gap: 5,
              }}
            >
              {v.dr.l.map((p, pK) => (
                <div
                  key={pK}
                  className={s.tile}
                  style={{
                    animationDelay: p.dl,
                    padding: "0 9px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    background: p.bg,
                    boxShadow: p.g,
                    color: p.ink,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                  }}
                >
                  <span
                    style={{ display: "flex", justifyContent: "space-between", fontSize: 13, lineHeight: "17px", color: p.sub }}
                  >
                    <span>
                      {"Rd "}
                      {p.r}
                    </span>
                    <span>{p.pos}</span>
                  </span>
                  <b style={{ fontSize: 16, lineHeight: "20px", fontWeight: 600, fontStretch: "78%" }}>{p.n}</b>
                  <span style={{ fontSize: 20, lineHeight: "23px", fontWeight: 600, fontStretch: "76%" }}>{p.v}</span>
                </div>
              ))}
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {"The brighter the tile, the more he scored this season, for you or anyone else."}
            </p>
          </section>
        ) : null}
        {v.is.steal ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              <span style={{ color: "#FFE14A" }}>{v.st.n}</span>
              {" was the steal of your draft"}
            </h2>
            <div style={{ flex: 1, minHeight: 0, margin: "18px -16px" }}>
              <svg
                width="390"
                height="480"
                viewBox="0 0 390 480"
                fill="none"
                role="img"
                aria-label={v.st.alt}
                style={{ display: "block" }}
              >
                <text x="16" y="18" fontSize="16" fill="#C2D8DC">
                  {"Drafted"}
                </text>
                <text x="374" y="18" fontSize="16" textAnchor="end" fill="#C2D8DC">
                  {"Finished"}
                </text>
                <path d="M104 36V470M286 36V470" stroke="#4F8794" />
                <path className={s.draw} pathLength="1" d={v.st.m} stroke="#8FD0FF" strokeWidth="4" strokeLinecap="round" />
                <path
                  className={s.draw}
                  pathLength="1"
                  d={v.st.d}
                  stroke="#FF8A3D"
                  strokeWidth="12"
                  strokeLinecap="round"
                  style={{ filter: "drop-shadow(0 0 12px rgba(255,138,61,.9))" }}
                />
                {v.st.l.map((t, tK) => (
                  <text
                    key={tK}
                    x={t.x}
                    y={t.y}
                    textAnchor={t.an as "start" | "middle" | "end"}
                    fontWeight="600"
                    fontStretch="80%"
                    style={{ fontSize: t.z, fill: t.c }}
                  >
                    {t.t}
                  </text>
                ))}
              </svg>
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {"Round "}
              {v.st.rd}
              {", pick "}
              {v.st.pk}
              {", "}
              {v.st.pts}
              {" points. "}
              {v.st.miss}
            </p>
          </section>
        ) : null}
        {v.is.source ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {v.src.t}
            </h2>
            <div style={{ flex: 1, minHeight: 0, margin: "10px -16px" }}>
              <svg
                width="390"
                height="510"
                viewBox="0 0 390 510"
                fill="none"
                role="img"
                aria-label={v.src.alt}
                style={{ display: "block", overflow: "visible" }}
              >
                <path d="M0 486H390" stroke="#FFB277" strokeWidth="3" style={{ filter: "drop-shadow(0 0 7px #FF8A3D)" }} />
                {v.src.l.map((g, gK) => (
                  <g key={gK}>
                    <g className={s.up2} style={{ animationDelay: g.dl }}>
                      <polygon points={g.p.l} style={{ fill: g.a }} />
                      <polygon points={g.p.r} style={{ fill: g.b }} />
                      <polygon points={g.p.t} style={{ fill: g.t }} />
                    </g>
                    <text x="214" y={g.y} fontSize={g.z} fontWeight="600" fontStretch="76%" style={{ fill: g.b }}>
                      {g.v}
                    </text>
                    <text x="214" y={g.y2} fontSize="18" fill="#FFFFFF">
                      {g.n}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {v.src.says}
            </p>
          </section>
        ) : null}
        {v.is.picks ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {v.pk.t}
            </h2>
            <div style={{ flex: 1, minHeight: 0, margin: "22px 0 18px", display: "grid", gridAutoRows: "minmax(0, 1fr)" }}>
              {v.pk.l.map((r, rK) => (
                <div
                  key={rK}
                  className={s.w2}
                  style={{ borderTop: "1px solid #2F6572", display: "flex", alignItems: "center", gap: 16 }}
                >
                  <span style={{ width: 74, lineHeight: 1, whiteSpace: "nowrap" }}>
                    <b style={{ fontSize: 44, fontWeight: 600, fontStretch: "74%", color: r.c }}>{r.n}</b>{" "}
                    <span style={{ fontSize: 14, color: "#A9C6CC" }}>{"round"}</span>
                  </span>
                  <span style={{ flex: 1, display: "flex", flexWrap: "wrap", gap: "8px 10px" }}>
                    {r.p.map((q, qK) => (
                      <span
                        key={qK}
                        style={{ display: "grid", justifyItems: "center", gap: 3, width: 56, fontSize: 13, fontStretch: "86%" }}
                      >
                        <span
                          style={{
                            flex: "none",
                            width: 38,
                            height: 38,
                            boxSizing: "border-box",
                            borderRadius: "50%",
                            display: "grid",
                            placeItems: "center",
                            background: "#0E333D",
                            border: `2px solid ${q.c}`,
                            boxShadow: `0 0 18px ${q.c}77`,
                          }}
                        >
                          <Crest of={q} size={23} />
                        </span>
                        {q.k}
                      </span>
                    ))}
                    {r.none ? <span style={{ fontSize: 17, color: "#A9C6CC" }}>{"Traded away"}</span> : null}
                  </span>
                </div>
              ))}
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {v.pk.says}
            </p>
          </section>
        ) : null}
        {v.is.luck ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {v.lk.t}
            </h2>
            <div style={{ marginTop: 14, fontSize: 18, lineHeight: "25px", color: "#C2D8DC" }}>{v.lk.x}</div>
            <div style={{ flex: 1, minHeight: 0, margin: "18px 0", display: "grid", gridAutoRows: "minmax(0, 1fr)" }}>
              {v.lk.l.map((r, rK) => (
                <div
                  key={rK}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "34px 70px minmax(0, 1fr) 46px",
                    alignItems: "center",
                    gap: 8,
                    color: r.ink,
                  }}
                >
                  <span
                    style={{
                      flex: "none",
                      width: 30,
                      height: 30,
                      boxSizing: "border-box",
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "#0E333D",
                      border: `2px solid ${r.c}`,
                      boxShadow: `0 0 18px ${r.c}77`,
                    }}
                  >
                    <Crest of={r} size={18} />
                  </span>
                  <span style={{ fontSize: 16, fontWeight: 600, fontStretch: "88%" }}>{r.k}</span>
                  <span style={{ position: "relative", height: 16 }}>
                    <span style={{ position: "absolute", left: "50%", top: -14, bottom: -14, width: 1, background: "#6DA5B0" }} />
                    <span
                      className={s.grow}
                      style={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        left: r.x,
                        width: r.w,
                        background: r.c,
                        boxShadow: `0 0 12px ${r.c}aa`,
                      }}
                    />
                  </span>
                  <b style={{ textAlign: "right", fontSize: 18, fontWeight: 600, fontStretch: "80%" }}>{r.v}</b>
                </div>
              ))}
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {"Wins above or below what each team’s scores should have earned."}
            </p>
          </section>
        ) : null}
        {v.is.trades ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {v.tr.n} <span style={{ color: "#FFE14A" }}>{v.tr.t}</span>
            </h2>
            <div style={{ flex: 1, minHeight: 0, margin: "14px -16px", position: "relative" }}>
              <svg
                width="390"
                height="450"
                viewBox="0 0 390 450"
                fill="none"
                role="img"
                aria-label={v.tr.x}
                style={{ display: "block" }}
              >
                {v.tr.ln.map((l, lK) => (
                  <path
                    key={lK}
                    className={s.draw}
                    pathLength="1"
                    d={l.d}
                    strokeLinecap="round"
                    style={{ stroke: l.c, strokeWidth: l.w, filter: `drop-shadow(0 0 8px ${l.c})` }}
                  />
                ))}
                {v.tr.ln.map((l, lK) => (
                  <g key={lK}>
                    <circle cx={l.x} cy={l.y} r="17" fill="#0B2A33" style={{ stroke: l.c }} />
                    <text x={l.x} y={l.ty} textAnchor="middle" fontSize="18" fontWeight="600" fill="#FFFFFF">
                      {l.n}
                    </text>
                  </g>
                ))}
              </svg>
              {v.tr.l.map((r, rK) => (
                <span
                  key={rK}
                  style={{
                    position: "absolute",
                    left: r.x,
                    top: r.y,
                    width: 64,
                    display: "grid",
                    justifyItems: "center",
                    gap: 3,
                    fontSize: 14,
                    fontWeight: 600,
                    fontStretch: "86%",
                    opacity: r.o,
                    color: r.ink,
                  }}
                >
                  <span
                    style={{
                      flex: "none",
                      width: 48,
                      height: 48,
                      boxSizing: "border-box",
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "#0E333D",
                      border: `2px solid ${r.c}`,
                      boxShadow: `0 0 18px ${r.c}77`,
                    }}
                  >
                    <Crest of={r} size={29} />
                  </span>
                  <span style={{ padding: "0 5px", lineHeight: "17px", background: "#0B2A33" }}>{r.k}</span>
                </span>
              ))}
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {v.tr.x}
            </p>
          </section>
        ) : null}
        {v.is.allteam ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {"The all-league team"}
            </h2>
            <div
              style={{
                flex: 1,
                minHeight: 0,
                margin: "16px -16px 12px",
                position: "relative",
                display: "grid",
                gridAutoRows: "minmax(0, 1fr)",
                background: "repeating-linear-gradient(180deg, rgba(109,165,176,.35) 0 1px, transparent 1px 56px)",
              }}
            >
              <div
                aria-hidden
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: 0,
                  height: 3,
                  background: "#FFB277",
                  boxShadow: "0 0 12px #FF8A3D",
                }}
              />
              {v.al.map((r, rK) => (
                <div
                  key={rK}
                  style={{ position: "relative", display: "flex", justifyContent: "space-evenly", alignItems: "center" }}
                >
                  {r.p.map((p, pK) => (
                    <span
                      key={pK}
                      className={s.pop}
                      style={{ width: 112, display: "grid", justifyItems: "center", lineHeight: "18px", whiteSpace: "nowrap" }}
                    >
                      <Face of={p} size={58} />
                      <b style={{ marginTop: 5, fontSize: 16, fontWeight: 600, fontStretch: "84%", color: p.ink }}>{p.n}</b>
                      <span style={{ fontSize: 14, color: "#C2D8DC" }}>
                        {p.pos}
                        {", "}
                        {p.v}
                      </span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {"The best lineup anyone could have started. Orange names played for you."}
            </p>
          </section>
        ) : null}
        {v.is.records ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >{`The ${v.season} record book`}</h2>
            <div style={{ flex: 1, minHeight: 0, margin: "18px 0 0", display: "grid", gridAutoRows: "minmax(0, 1fr)" }}>
              {v.rec.map((r, rK) => (
                <div
                  key={rK}
                  className={s.w2}
                  style={{ borderTop: "1px solid #2F6572", display: "flex", alignItems: "center", gap: 13, whiteSpace: "nowrap" }}
                >
                  <span
                    style={{
                      flex: "none",
                      width: 42,
                      height: 42,
                      boxSizing: "border-box",
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "#0E333D",
                      border: `2px solid ${r.c}`,
                      boxShadow: `0 0 18px ${r.c}77`,
                    }}
                  >
                    <Crest of={r} size={26} />
                  </span>
                  <span style={{ flex: 1, minWidth: 0, lineHeight: "21px" }}>
                    <b style={{ fontSize: 18, fontWeight: 600, fontStretch: "88%" }}>{r.t}</b>
                    <br />
                    <span style={{ fontSize: 15, color: "#C2D8DC" }}>
                      <span style={{ color: r.ink }}>{r.k}</span>
                      {", "}
                      {r.x}
                    </span>
                  </span>
                  <b style={{ fontSize: 36, fontWeight: 600, fontStretch: "74%", color: r.vc }}>{r.v}</b>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {v.is.class ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {"Ten managers, ten types"}
            </h2>
            <div style={{ flex: 1, minHeight: 0, margin: "18px -16px 0", display: "grid", gridAutoRows: "minmax(0, 1fr)" }}>
              {v.cls.map((r, rK) => (
                <div
                  key={rK}
                  style={{
                    padding: "0 16px",
                    borderTop: "1px solid #1D4C58",
                    background: r.bg,
                    display: "grid",
                    gridTemplateColumns: "22px 38px minmax(0, 1fr) auto",
                    gap: 10,
                    alignItems: "center",
                    whiteSpace: "nowrap",
                  }}
                >
                  <span style={{ fontSize: 22, fontWeight: 300, fontStretch: "76%", color: "#C2D8DC" }}>{r.n}</span>
                  <span
                    style={{
                      flex: "none",
                      width: 36,
                      height: 36,
                      boxSizing: "border-box",
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "#0E333D",
                      border: `2px solid ${r.c}`,
                      boxShadow: `0 0 18px ${r.c}77`,
                    }}
                  >
                    <Crest of={r} size={22} />
                  </span>
                  <span style={{ lineHeight: "20px" }}>
                    <b style={{ fontSize: 18, fontWeight: 600, fontStretch: "86%", color: r.ink }}>{r.t}</b>
                    <br />
                    <span style={{ fontSize: 14, color: "#C2D8DC" }}>{r.k}</span>
                  </span>
                  <span style={{ fontSize: 17, fontStretch: "86%" }}>{r.rec}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {v.is.finish ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 30,
                lineHeight: "34px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {v.fi.t}
            </h2>
            <div style={{ marginTop: 14, display: "flex", alignItems: "flex-end", gap: 16 }}>
              <div
                className={s.w2}
                style={{
                  fontSize: 168,
                  lineHeight: 0.9,
                  fontWeight: 600,
                  fontStretch: "74%",
                  color: "#FF9A52",
                  whiteSpace: "nowrap",
                  textShadow: "0 0 40px rgba(255,138,61,.6)",
                }}
              >
                {v.fi.n}
              </div>
              <span style={{ paddingBottom: 8, fontSize: 19, lineHeight: "26px" }}>{v.fi.of}</span>
            </div>
            <div
              style={{
                flex: 1,
                minHeight: 0,
                margin: "26px -16px 20px",
                display: "grid",
                gridAutoRows: "minmax(0, 1fr)",
                gap: 6,
              }}
            >
              {v.fi.l.map((g, gK) => (
                <div
                  key={gK}
                  className={s.w2}
                  style={{
                    padding: "0 16px",
                    display: "flex",
                    alignItems: "center",
                    gap: 14,
                    background: g.bg,
                    boxShadow: `inset 4px 0 0 ${g.e}`,
                  }}
                >
                  <span
                    style={{
                      flex: "none",
                      width: 52,
                      height: 52,
                      boxSizing: "border-box",
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "#0E333D",
                      border: `2px solid ${g.c}`,
                      boxShadow: `0 0 18px ${g.c}77`,
                    }}
                  >
                    <Crest of={g} size={32} />
                  </span>
                  <span style={{ flex: 1, minWidth: 0, lineHeight: "23px" }}>
                    <b style={{ fontSize: 19, fontWeight: 600, fontStretch: "88%" }}>{g.t}</b>
                    <br />
                    <span style={{ fontSize: 15, color: "#C2D8DC" }}>{g.x}</span>
                  </span>
                  <span style={{ textAlign: "right", lineHeight: "26px", whiteSpace: "nowrap", fontStretch: "78%" }}>
                    <b style={{ fontSize: 30, fontWeight: 600, color: g.ink }}>{g.s}</b>
                    <br />
                    <span style={{ fontSize: 20, color: "#A9C6CC" }}>{g.o}</span>
                  </span>
                </div>
              ))}
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {v.fi.says}
            </p>
          </section>
        ) : null}
        {v.is.sign ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <h2
              className={s.w1}
              style={{
                margin: "20px 0 0",
                fontSize: 34,
                lineHeight: "38px",
                fontWeight: 600,
                fontStretch: "88%",
                textWrap: "balance",
              }}
            >
              {v.sg.k}
            </h2>
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center" }}>
              <div
                className={s.w2}
                style={{
                  fontSize: v.sg.z,
                  lineHeight: 0.86,
                  fontWeight: 700,
                  fontStretch: "74%",
                  whiteSpace: "nowrap",
                  color: "#FF9A52",
                  textShadow: "0 0 60px rgba(255,138,61,.8)",
                }}
              >
                {v.sg.big}
              </div>
              <div
                className={s.w2}
                style={{
                  marginTop: 24,
                  fontSize: 32,
                  lineHeight: "37px",
                  fontWeight: 600,
                  fontStretch: "88%",
                  textWrap: "balance",
                }}
              >
                {v.sg.sub}
              </div>
            </div>
            <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
              {v.sg.p}
            </p>
          </section>
        ) : null}
        {v.is.type ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <div
              aria-hidden
              className={s.shaft}
              style={{
                position: "absolute",
                left: "50%",
                top: -126,
                width: 420,
                height: 306,
                marginLeft: -210,
                background: "linear-gradient(0deg, rgba(255,178,119,.75), transparent)",
                clipPath: "polygon(30% 100%, 70% 100%, 100% 0, 0 0)",
              }}
            />
            <div className={s.pop} style={{ position: "relative", margin: "96px auto 0" }}>
              <span
                style={{
                  flex: "none",
                  width: 168,
                  height: 168,
                  boxSizing: "border-box",
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  background: "#0E333D",
                  border: `2px solid ${v.me.c}`,
                  boxShadow: `0 0 18px ${v.me.c}77`,
                }}
              >
                <Crest of={v.me} size={104} />
              </span>
            </div>
            <div className={s.w1} style={{ position: "relative", marginTop: 44, fontSize: 20, color: "#C2D8DC" }}>
              {"Your manager type"}
            </div>
            <h2
              className={s.w2}
              style={{
                position: "relative",
                margin: "6px 0 0",
                fontSize: 60,
                lineHeight: "58px",
                fontWeight: 700,
                fontStretch: "78%",
                color: "#FFE14A",
                textShadow: "0 0 40px rgba(255,225,74,.35)",
                textWrap: "balance",
              }}
            >
              {v.ty.t}
            </h2>
            <div style={{ position: "relative", marginTop: 18 }}>
              <p className={s.w3} style={{ margin: 0, fontSize: 19, lineHeight: "27px", textWrap: "pretty" }}>
                {v.ty.x}
              </p>
            </div>
            <dl style={{ position: "relative", margin: "auto 0 0" }}>
              {v.ty.f.map((f, fK) => (
                <div
                  key={fK}
                  style={{
                    height: 47,
                    borderTop: "1px solid #2F6572",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    fontSize: 17,
                    whiteSpace: "nowrap",
                  }}
                >
                  <dt style={{ color: "#C2D8DC" }}>{f.k}</dt>
                  <dd style={{ margin: 0, fontWeight: 600, fontStretch: "88%" }}>{f.v}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
        {v.is.champ ? (
          <section
            style={{
              position: "relative",
              zIndex: 1,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            }}
          >
            <svg
              aria-hidden
              width="390"
              height="844"
              viewBox="0 0 390 844"
              style={{ position: "absolute", left: -16, top: -126, overflow: "hidden" }}
            >
              <rect
                className={s.conf}
                x="13"
                y="-20"
                width="5"
                height="10"
                fill="#FF8A3D"
                style={{ animationDelay: "0.00s", animationDuration: "3.20s" }}
              />
              <rect
                className={s.conf}
                x="80"
                y="-20"
                width="6"
                height="11"
                fill="#FFE14A"
                style={{ animationDelay: "3.63s", animationDuration: "4.08s" }}
              />
              <rect
                className={s.conf}
                x="147"
                y="-20"
                width="7"
                height="12"
                fill="#FFFFFF"
                style={{ animationDelay: "3.26s", animationDuration: "3.33s" }}
              />
              <rect
                className={s.conf}
                x="214"
                y="-20"
                width="8"
                height="13"
                fill="#8FD0FF"
                style={{ animationDelay: "2.89s", animationDuration: "4.20s" }}
              />
              <rect
                className={s.conf}
                x="281"
                y="-20"
                width="5"
                height="14"
                fill="#FF8A3D"
                style={{ animationDelay: "2.52s", animationDuration: "3.45s" }}
              />
              <rect
                className={s.conf}
                x="348"
                y="-20"
                width="6"
                height="15"
                fill="#FFE14A"
                style={{ animationDelay: "2.15s", animationDuration: "4.33s" }}
              />
              <rect
                className={s.conf}
                x="29"
                y="-20"
                width="7"
                height="16"
                fill="#FFFFFF"
                style={{ animationDelay: "1.78s", animationDuration: "3.58s" }}
              />
              <rect
                className={s.conf}
                x="96"
                y="-20"
                width="8"
                height="10"
                fill="#8FD0FF"
                style={{ animationDelay: "1.41s", animationDuration: "4.45s" }}
              />
              <rect
                className={s.conf}
                x="163"
                y="-20"
                width="5"
                height="11"
                fill="#FF8A3D"
                style={{ animationDelay: "1.04s", animationDuration: "3.70s" }}
              />
              <rect
                className={s.conf}
                x="230"
                y="-20"
                width="6"
                height="12"
                fill="#FFE14A"
                style={{ animationDelay: "0.67s", animationDuration: "4.58s" }}
              />
              <rect
                className={s.conf}
                x="297"
                y="-20"
                width="7"
                height="13"
                fill="#FFFFFF"
                style={{ animationDelay: "0.30s", animationDuration: "3.83s" }}
              />
              <rect
                className={s.conf}
                x="364"
                y="-20"
                width="8"
                height="14"
                fill="#8FD0FF"
                style={{ animationDelay: "3.93s", animationDuration: "4.70s" }}
              />
              <rect
                className={s.conf}
                x="45"
                y="-20"
                width="5"
                height="15"
                fill="#FF8A3D"
                style={{ animationDelay: "3.56s", animationDuration: "3.95s" }}
              />
              <rect
                className={s.conf}
                x="112"
                y="-20"
                width="6"
                height="16"
                fill="#FFE14A"
                style={{ animationDelay: "3.19s", animationDuration: "3.20s" }}
              />
              <rect
                className={s.conf}
                x="179"
                y="-20"
                width="7"
                height="10"
                fill="#FFFFFF"
                style={{ animationDelay: "2.82s", animationDuration: "4.08s" }}
              />
              <rect
                className={s.conf}
                x="246"
                y="-20"
                width="8"
                height="11"
                fill="#8FD0FF"
                style={{ animationDelay: "2.45s", animationDuration: "3.33s" }}
              />
              <rect
                className={s.conf}
                x="313"
                y="-20"
                width="5"
                height="12"
                fill="#FF8A3D"
                style={{ animationDelay: "2.08s", animationDuration: "4.20s" }}
              />
              <rect
                className={s.conf}
                x="380"
                y="-20"
                width="6"
                height="13"
                fill="#FFE14A"
                style={{ animationDelay: "1.71s", animationDuration: "3.45s" }}
              />
              <rect
                className={s.conf}
                x="61"
                y="-20"
                width="7"
                height="14"
                fill="#FFFFFF"
                style={{ animationDelay: "1.34s", animationDuration: "4.33s" }}
              />
              <rect
                className={s.conf}
                x="128"
                y="-20"
                width="8"
                height="15"
                fill="#8FD0FF"
                style={{ animationDelay: "0.97s", animationDuration: "3.58s" }}
              />
              <rect
                className={s.conf}
                x="195"
                y="-20"
                width="5"
                height="16"
                fill="#FF8A3D"
                style={{ animationDelay: "0.60s", animationDuration: "4.45s" }}
              />
              <rect
                className={s.conf}
                x="262"
                y="-20"
                width="6"
                height="10"
                fill="#FFE14A"
                style={{ animationDelay: "0.23s", animationDuration: "3.70s" }}
              />
              <rect
                className={s.conf}
                x="329"
                y="-20"
                width="7"
                height="11"
                fill="#FFFFFF"
                style={{ animationDelay: "3.86s", animationDuration: "4.58s" }}
              />
              <rect
                className={s.conf}
                x="10"
                y="-20"
                width="8"
                height="12"
                fill="#8FD0FF"
                style={{ animationDelay: "3.49s", animationDuration: "3.83s" }}
              />
              <rect
                className={s.conf}
                x="77"
                y="-20"
                width="5"
                height="13"
                fill="#FF8A3D"
                style={{ animationDelay: "3.12s", animationDuration: "4.70s" }}
              />
              <rect
                className={s.conf}
                x="144"
                y="-20"
                width="6"
                height="14"
                fill="#FFE14A"
                style={{ animationDelay: "2.75s", animationDuration: "3.95s" }}
              />
              <rect
                className={s.conf}
                x="211"
                y="-20"
                width="7"
                height="15"
                fill="#FFFFFF"
                style={{ animationDelay: "2.38s", animationDuration: "3.20s" }}
              />
              <rect
                className={s.conf}
                x="278"
                y="-20"
                width="8"
                height="16"
                fill="#8FD0FF"
                style={{ animationDelay: "2.01s", animationDuration: "4.08s" }}
              />
              <rect
                className={s.conf}
                x="345"
                y="-20"
                width="5"
                height="10"
                fill="#FF8A3D"
                style={{ animationDelay: "1.64s", animationDuration: "3.33s" }}
              />
              <rect
                className={s.conf}
                x="26"
                y="-20"
                width="6"
                height="11"
                fill="#FFE14A"
                style={{ animationDelay: "1.27s", animationDuration: "4.20s" }}
              />
              <rect
                className={s.conf}
                x="93"
                y="-20"
                width="7"
                height="12"
                fill="#FFFFFF"
                style={{ animationDelay: "0.90s", animationDuration: "3.45s" }}
              />
              <rect
                className={s.conf}
                x="160"
                y="-20"
                width="8"
                height="13"
                fill="#8FD0FF"
                style={{ animationDelay: "0.53s", animationDuration: "4.33s" }}
              />
              <rect
                className={s.conf}
                x="227"
                y="-20"
                width="5"
                height="14"
                fill="#FF8A3D"
                style={{ animationDelay: "0.16s", animationDuration: "3.58s" }}
              />
              <rect
                className={s.conf}
                x="294"
                y="-20"
                width="6"
                height="15"
                fill="#FFE14A"
                style={{ animationDelay: "3.79s", animationDuration: "4.45s" }}
              />
              <rect
                className={s.conf}
                x="361"
                y="-20"
                width="7"
                height="16"
                fill="#FFFFFF"
                style={{ animationDelay: "3.42s", animationDuration: "3.70s" }}
              />
              <rect
                className={s.conf}
                x="42"
                y="-20"
                width="8"
                height="10"
                fill="#8FD0FF"
                style={{ animationDelay: "3.05s", animationDuration: "4.58s" }}
              />
              <rect
                className={s.conf}
                x="109"
                y="-20"
                width="5"
                height="11"
                fill="#FF8A3D"
                style={{ animationDelay: "2.68s", animationDuration: "3.83s" }}
              />
              <rect
                className={s.conf}
                x="176"
                y="-20"
                width="6"
                height="12"
                fill="#FFE14A"
                style={{ animationDelay: "2.31s", animationDuration: "4.70s" }}
              />
              <rect
                className={s.conf}
                x="243"
                y="-20"
                width="7"
                height="13"
                fill="#FFFFFF"
                style={{ animationDelay: "1.94s", animationDuration: "3.95s" }}
              />
              <rect
                className={s.conf}
                x="310"
                y="-20"
                width="8"
                height="14"
                fill="#8FD0FF"
                style={{ animationDelay: "1.57s", animationDuration: "3.20s" }}
              />
              <rect
                className={s.conf}
                x="377"
                y="-20"
                width="5"
                height="15"
                fill="#FF8A3D"
                style={{ animationDelay: "1.20s", animationDuration: "4.08s" }}
              />
              <rect
                className={s.conf}
                x="58"
                y="-20"
                width="6"
                height="16"
                fill="#FFE14A"
                style={{ animationDelay: "0.83s", animationDuration: "3.33s" }}
              />
              <rect
                className={s.conf}
                x="125"
                y="-20"
                width="7"
                height="10"
                fill="#FFFFFF"
                style={{ animationDelay: "0.46s", animationDuration: "4.20s" }}
              />
              <rect
                className={s.conf}
                x="192"
                y="-20"
                width="8"
                height="11"
                fill="#8FD0FF"
                style={{ animationDelay: "0.09s", animationDuration: "3.45s" }}
              />
            </svg>
            <div
              aria-hidden
              className={s.pulse}
              style={{
                position: "absolute",
                left: "50%",
                top: 60,
                width: 460,
                height: 460,
                marginLeft: -230,
                background: "radial-gradient(closest-side, rgba(255,138,61,.65), transparent)",
              }}
            />
            <h2
              className={s.w1}
              style={{ position: "relative", margin: "26px 0 0", textAlign: "center", fontSize: 26, fontWeight: 600 }}
            >
              {v.ch.t}
            </h2>
            <div className={s.pop} style={{ position: "relative", margin: "44px auto 0" }}>
              <span
                style={{
                  flex: "none",
                  width: 204,
                  height: 204,
                  boxSizing: "border-box",
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  background: "#0E333D",
                  border: `2px solid ${v.ch.c}`,
                  boxShadow: `0 0 18px ${v.ch.c}77`,
                }}
              >
                <Crest of={v.ch} size={126} />
              </span>
            </div>
            <div
              className={s.w2}
              style={{
                position: "relative",
                marginTop: 34,
                textAlign: "center",
                fontSize: 104,
                lineHeight: "92px",
                fontWeight: 700,
                fontStretch: "76%",
                color: "#FFFFFF",
                textShadow: "0 0 50px rgba(255,138,61,.95)",
              }}
            >
              {v.ch.k}
            </div>
            <div style={{ position: "relative", marginTop: 6, textAlign: "center", fontSize: 21 }}>{v.ch.fr}</div>
            <div
              className={s.w3}
              style={{
                position: "relative",
                marginTop: "auto",
                display: "grid",
                gridTemplateColumns: "54px minmax(0, 1fr) minmax(0, 1fr) 54px",
                alignItems: "center",
                gap: 12,
                borderTop: "1px solid #4F8794",
                paddingTop: 18,
              }}
            >
              <span
                style={{
                  flex: "none",
                  width: 54,
                  height: 54,
                  boxSizing: "border-box",
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  background: "#0E333D",
                  border: `2px solid ${v.ch.c}`,
                  boxShadow: `0 0 18px ${v.ch.c}77`,
                }}
              >
                <Crest of={v.ch} size={33} />
              </span>
              <span style={{ lineHeight: "26px", fontSize: 16 }}>
                {v.ch.k}
                <br />
                <b style={{ fontSize: 36, lineHeight: "36px", fontWeight: 700, fontStretch: "76%", color: "#FFE14A" }}>
                  {v.ch.a}
                </b>
              </span>
              <span style={{ lineHeight: "26px", fontSize: 16, textAlign: "right", color: "#C2D8DC" }}>
                {v.ch2.k}
                <br />
                <span style={{ fontSize: 36, lineHeight: "36px", fontWeight: 300, fontStretch: "76%" }}>{v.ch.b}</span>
              </span>
              <span
                style={{
                  flex: "none",
                  width: 54,
                  height: 54,
                  boxSizing: "border-box",
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  background: "#0E333D",
                  border: `2px solid ${v.ch2.c}`,
                  boxShadow: `0 0 18px ${v.ch2.c}77`,
                }}
              >
                <Crest of={v.ch2} size={33} />
              </span>
            </div>
          </section>
        ) : null}
        {v.is.share ? (
          <section style={{ position: "relative", zIndex: 4, flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div
              style={{
                flex: 1,
                minHeight: 0,
                marginTop: 18,
                borderRadius: 10,
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
                background: "linear-gradient(165deg, #1F6070, #0F3742 60%)",
                boxShadow: "0 0 44px rgba(255,138,61,.4), inset 0 0 0 1.5px #FF8A3D",
              }}
            >
              <div style={{ padding: "16px 18px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Logo id="two" />
                <b style={{ fontSize: 17, fontWeight: 600 }}>{`${v.season} Wrapped`}</b>
              </div>
              <div style={{ padding: "8px 18px 0", display: "flex", alignItems: "center", gap: 14 }}>
                {v.me.solo ? (
                  <span
                    style={{
                      flex: "none",
                      width: 72,
                      height: 72,
                      boxSizing: "border-box",
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      background: "#0E333D",
                      border: `2px solid ${v.me.c}`,
                      boxShadow: `0 0 18px ${v.me.c}77`,
                    }}
                  >
                    <Crest of={v.me} size={44} />
                  </span>
                ) : null}
                <span style={{ lineHeight: "23px", fontSize: 18, fontWeight: 600, fontStretch: "88%" }}>
                  {v.me.fr}
                  <br />
                  <span style={{ fontSize: 15, fontWeight: 400, color: "#C2D8DC" }}>{v.me.name}</span>
                </span>
              </div>
              <div
                style={{
                  padding: "18px 18px 0",
                  fontSize: 44,
                  lineHeight: "44px",
                  fontWeight: 700,
                  fontStretch: "78%",
                  color: "#FFE14A",
                }}
              >
                {v.sh.t}
              </div>
              <div style={{ padding: "16px 18px 0", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                {v.sh.big.map((b, bK) => (
                  <span key={bK} style={{ lineHeight: "20px", fontSize: 15, color: "#C2D8DC" }}>
                    <b
                      style={{
                        display: "block",
                        fontSize: 46,
                        lineHeight: "44px",
                        fontWeight: 600,
                        fontStretch: "74%",
                        color: "#FF9A52",
                      }}
                    >
                      {b.v}
                    </b>
                    {b.k}
                  </span>
                ))}
              </div>
              {v.me.solo ? (
                <div
                  aria-hidden
                  style={{
                    flex: 1,
                    minHeight: 0,
                    margin: "20px 18px 16px",
                    display: "grid",
                    gridTemplateColumns: "repeat(14, minmax(0, 1fr))",
                    gap: 4,
                    alignItems: "end",
                  }}
                >
                  {v.pts.weeks.map((k, kK) => (
                    <span key={kK} className={s.up} style={{ height: k.h, background: k.bg, boxShadow: k.g }} />
                  ))}
                </div>
              ) : null}
              <dl style={{ margin: "auto 0 0", padding: "0 18px 10px" }}>
                {v.sh.l.map((f, fK) => (
                  <div
                    key={fK}
                    style={{
                      height: 45,
                      borderTop: "1px solid #3E7483",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      fontSize: 17,
                      whiteSpace: "nowrap",
                    }}
                  >
                    <dt style={{ color: "#C2D8DC" }}>{f.k}</dt>
                    <dd style={{ margin: 0, fontWeight: 600, fontStretch: "86%" }}>{f.v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div style={{ pointerEvents: "auto", marginTop: 16, display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 8 }}>
              <button
                type="button"
                onClick={act.share}
                style={{
                  display: "grid",
                  placeItems: "center",
                  boxSizing: "border-box",
                  fontWeight: 700,
                  fontStretch: "88%",
                  textDecoration: "none",
                  padding: 0,
                  minHeight: 52,
                  border: 0,
                  background: "#FF8A3D",
                  color: "#10252B",
                  fontSize: 17,
                }}
              >
                {v.shareT}
              </button>
              <button
                type="button"
                onClick={act.again}
                style={{
                  display: "grid",
                  placeItems: "center",
                  boxSizing: "border-box",
                  fontWeight: 700,
                  fontStretch: "88%",
                  textDecoration: "none",
                  padding: 0,
                  minHeight: 52,
                  border: "1px solid #5F97A1",
                  background: "transparent",
                  color: "#F2FAFA",
                  fontSize: 16,
                }}
              >
                {"Watch again"}
              </button>
            </div>
          </section>
        ) : null}
        {v.taps ? (
          <>
            <button
              type="button"
              aria-label="Back"
              onClick={act.prev}
              style={{
                position: "absolute",
                zIndex: 3,
                top: 120,
                bottom: 0,
                left: 0,
                width: "32%",
                border: 0,
                padding: 0,
                background: "transparent",
              }}
            />
            <button
              type="button"
              aria-label="Next"
              onClick={act.next}
              style={{
                position: "absolute",
                zIndex: 3,
                top: 120,
                bottom: 0,
                right: 0,
                width: "68%",
                border: 0,
                padding: 0,
                background: "transparent",
              }}
            />
          </>
        ) : null}
        {v.stung ? (
          <div
            className={s.sting}
            style={{
              position: "absolute",
              zIndex: 8,
              inset: 0,
              background: "#0B2A33",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
            }}
          >
            <div
              className={s.sweep}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: "50%",
                height: 6,
                background: "linear-gradient(90deg, #FFFFFF, #FF8A3D 30%, rgba(255,138,61,.1))",
                boxShadow: "0 0 34px 6px rgba(255,138,61,.7)",
              }}
            />
            <div
              className={s.w1}
              style={{
                position: "absolute",
                left: 16,
                right: 16,
                bottom: "calc(50% + 12px)",
                fontSize: 62,
                lineHeight: "62px",
                fontWeight: 700,
                fontStretch: "82%",
                textShadow: "0 0 40px rgba(255,138,61,.6)",
              }}
            >
              {v.chap}
            </div>
            <div
              className={s.w2}
              style={{ position: "absolute", left: 16, top: "calc(50% + 22px)", fontSize: 20, color: "#C2D8DC" }}
            >
              {v.part}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
