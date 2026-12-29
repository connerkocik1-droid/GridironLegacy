import Link from "next/link";
import { CUT_DATES } from "@/lib/cut-period";
import { Screen } from "./ui";

/** Manager → Trades or Free agency while the playoffs are on: shut, and when it opens. */
export default function MovesClosed({ what }: { what: "trades" | "free agency" }) {
  const trades = what === "trades";
  return (
    <Screen label={trades ? "Trades are closed" : "Free agency is closed"}>
      <div style={{ margin: "auto", maxWidth: 310, textAlign: "center" }}>
        <svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="#8fd0ff" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden style={{ filter: "drop-shadow(0 0 9px rgba(143,208,255,.6))" }}>
          <path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3M12 14.500v2" />
        </svg>
        <h1 style={{ marginTop: 14, fontSize: 28, lineHeight: "32px", fontWeight: 600, fontStretch: "90%" }}>{trades ? "Trades are closed" : "Free agency is closed"}</h1>
        <p style={{ marginTop: 8, fontSize: 16, lineHeight: "23px", color: "var(--text-3)" }}>
          {trades ? "Everyone plays the title game with the team they have. Trades open again once there’s a champion." : `Nobody signs or drops anyone until the season is over and cuts are done. Cuts run ${CUT_DATES}.`}
        </p>
        <div style={{ marginTop: 14, display: "flex", justifyContent: "center", gap: 8 }}>
          <Link href="/activity" className="py-link" style={{ padding: 12 }}>Transactions</Link>
          <Link href="/watchlist" className="py-link" style={{ padding: 12 }}>Watchlist</Link>
        </div>
      </div>
    </Screen>
  );
}
