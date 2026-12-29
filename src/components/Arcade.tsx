import Link from "next/link";
import { Screen } from "./ui";

const SPOTS: [string, number, number, number][] = [
  ["F7", 163, 48, 19],
  ["DB", 238, 24, 19],
  ["QB", 163, 104, 19],
  ["RB", 112, 126, 19],
  ["WR/TE", 48, 104, 22],
  ["Flex", 222, 122, 19],
  ["HC", 284, 112, 19],
];

const card: React.CSSProperties = { boxSizing: "border-box", padding: "14px 16px 16px", borderRadius: 8, display: "flex", flexDirection: "column" };
const go: React.CSSProperties = { marginTop: "auto", minHeight: 46, display: "grid", placeItems: "center", fontSize: 16, fontWeight: 700, textDecoration: "none" };

/** The arcade: three games, one screen. */
export default function Arcade({ day, today, tomorrow }: { day: number; today: string; tomorrow: string }) {
  return (
    <Screen least={560} label="Arcade">
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <section style={{ ...card, flex: "1 1 290px", background: "linear-gradient(165deg, #1a5361, #0e3540 70%)", boxShadow: "inset 0 0 0 1px #4f8794, 0 0 26px rgba(255,138,61,.16)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", whiteSpace: "nowrap" }}>
            <h1 style={{ fontSize: 30, lineHeight: "32px", fontWeight: 700, fontStretch: "100%", color: "#ff9a52", textShadow: "0 0 16px rgba(255,138,61,.5)" }}>Daily 7’s</h1>
            <span style={{ fontStretch: "88%", color: "var(--text-3)" }}>Day {day}</span>
          </div>
          <div style={{ flex: 1, minHeight: 110, margin: "8px 0" }}>
            <svg width="100%" height="100%" viewBox="-6 0 338 152" fill="none" role="img" aria-label="Seven open spots: head coach, quarterback, running back, receiver or tight end, flex, front seven and defensive back" style={{ display: "block", overflow: "visible" }}>
              <defs>
                <linearGradient id="arF" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#1F6F7E" stopOpacity=".15" /><stop offset="1" stopColor="#1F6F7E" stopOpacity=".6" /></linearGradient>
                <linearGradient id="arL"><stop stopColor="#FF8A3D" stopOpacity="0" /><stop offset=".5" stopColor="#FFB46A" /><stop offset="1" stopColor="#FF8A3D" stopOpacity="0" /></linearGradient>
              </defs>
              <polygon points="54,0 272,0 326,150 0,150" fill="url(#arF)" />
              <path d="M43.2 30H282.8M32.4 60H293.6M10.8 120H315.2M54 0L0 150M272 0L326 150" stroke="#4F8794" strokeOpacity=".6" />
              <path d="M22 76H304" stroke="url(#arL)" strokeWidth="2.5" style={{ filter: "drop-shadow(0 0 5px #FF8A3D)" }} />
              {SPOTS.map(([t, x, y, r]) => (
                <g key={t}>
                  <circle cx={x} cy={y} r={r} fill="#0E333D" fillOpacity=".9" stroke="#FFB46A" strokeWidth="1.5" strokeDasharray="4 4" />
                  <text x={x} y={y + 4.6} textAnchor="middle" fontSize="13" fontWeight="700" fill="#FFFFFF" style={{ fontStretch: "82%" }}>{t}</text>
                </g>
              ))}
            </svg>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, whiteSpace: "nowrap", marginBottom: 8 }}>
            <b className="py-key" style={{ fontSize: 20, lineHeight: "24px" }}>{today}</b>
            <span className="py-cut" style={{ fontSize: 13, fontStretch: "88%", color: "var(--text-3)" }}>Tomorrow: {tomorrow}</span>
          </div>
          <Link href="/Daily7" style={{ ...go, background: "#ff8a3d", color: "#10252b", boxShadow: "0 0 22px rgba(255,138,61,.45)" }}>Play today’s seven</Link>
        </section>

        <a href="https://qblevel.com/play/qb-sim/#drills/qb/daily" target="_blank" rel="noopener noreferrer" style={{ ...card, flex: "none", height: 76, padding: "0 14px 0 16px", flexDirection: "row", alignItems: "center", justifyContent: "space-between", background: "linear-gradient(165deg, #1a5361, #0e3540 70%)", boxShadow: "inset 0 0 0 1px #4f8794", color: "var(--text)", textDecoration: "none", whiteSpace: "nowrap" }}>
          <span style={{ lineHeight: "19px" }}>
            <b style={{ fontSize: 24, lineHeight: "28px", fontWeight: 700 }}>Daily Drive</b>
            <br />
            <span style={{ fontStretch: "88%", color: "var(--text-3)" }}>Today’s QB drill, on qblevel.com</span>
          </span>
          <b style={{ minWidth: 84, height: 44, boxSizing: "border-box", border: "1px solid #5f97a1", display: "grid", placeItems: "center" }}>Play</b>
        </a>

        <section style={{ ...card, flex: "0 1 170px", minHeight: 140, background: "linear-gradient(165deg, #164754, #0d303b 70%)", boxShadow: "inset 0 0 0 1px #3e7483" }}>
          <h2 style={{ fontSize: 30, lineHeight: "32px", fontWeight: 700, fontStretch: "100%", color: "#8fd0ff", textShadow: "0 0 16px rgba(143,208,255,.45)" }}>The GM</h2>
          <p style={{ marginTop: 4, fontSize: 16, lineHeight: "22px", color: "var(--text-3)" }}>Run a real front office: the cap, the draft and the roster.</p>
          <a href="/TheGM" style={{ ...go, background: "#f2fafa", color: "#0b2a33" }}>Take the job</a>
        </section>
      </div>
    </Screen>
  );
}
