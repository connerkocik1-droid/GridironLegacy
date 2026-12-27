import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Daily7 from "@/components/Daily7";
import { dateOf, readChallenge, themeOf } from "@/lib/daily7";
import { currentManager } from "@/lib/session";

// Who is signed in decides the header, so it cannot be built once for everybody.
export const dynamic = "force-dynamic";

/** What a texted link shows, rather than the league it lives beside. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }): Promise<Metadata> {
  const { c } = await searchParams;
  const sent = readChallenge(typeof c === "string" ? c : null);
  return {
    title: "Daily 7's · Pylon Fantasy",
    description: "A head coach and six players, one shot a day.",
    openGraph: sent
      ? { title: "Can you beat this Daily 7's lineup?", description: `Same cards, ${dateOf(sent.day)}. Theme: ${themeOf(sent.day)}.` }
      : { title: "Daily 7's", description: "Seven spins, one lineup. Same cards for everybody, new ones every day." },
  };
}

/**
 * Served as /Daily7 too — see the rewrite in next.config.mjs.
 *
 * Open to anybody: a score gets texted to people who have no franchise here.
 * They get the game's own name at the top, since every link in the league's
 * header would only ask them to sign in.
 */
export default async function Daily7Page() {
  const manager = await currentManager();
  return (
    <div style={{ minHeight: "var(--screen)", position: "relative" }}>
      {manager ? (
        <Nav current="/minigames" />
      ) : (
        <header style={{ maxWidth: 900, margin: "0 auto", padding: "14px 14px 2px", display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <span style={{ fontSize: 15, fontWeight: 500, letterSpacing: ".16em", textTransform: "uppercase" }}>Daily 7&rsquo;s</span>
          <Link href="/" style={{ fontSize: 12, color: "var(--ap-n400)", textDecoration: "none", padding: "8px 0" }}>Pylon Fantasy</Link>
        </header>
      )}
      <Daily7 />
    </div>
  );
}
