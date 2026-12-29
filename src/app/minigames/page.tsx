import { Suspense } from "react";
import Nav from "@/components/Nav";
import Arcade from "@/components/Arcade";
import MiniGames from "@/components/MiniGames";
import { dailyThemes } from "@/lib/daily7";

export const metadata = { title: "Arcade · Pylon Fantasy" };
// Today's theme changes at midnight, so the page cannot be built once.
export const dynamic = "force-dynamic";

/** The arcade. A link to an older game (?game=pickem) still opens that game. */
export default async function ArcadePage({ searchParams }: { searchParams: Promise<{ game?: string | string[] }> }) {
  const { game } = await searchParams;
  return (
    <div style={{ minHeight: "var(--screen)" }}>
      <Nav current="/minigames" />
      {game ? (
        <Suspense>
          <MiniGames />
        </Suspense>
      ) : (
        <Arcade {...dailyThemes()} />
      )}
    </div>
  );
}
