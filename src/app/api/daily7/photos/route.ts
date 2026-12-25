import { FRESH, readSheet } from "@/lib/daily7-sheet";

/**
 * The photos in the Daily 7's sheet, by player id. Open to anybody, as the
 * game is, and the same for everybody.
 *
 * A sheet that cannot be read is not an error to the game, which has photos of
 * its own to fall back on, but the answer is never cached: a bad minute at
 * Google should not outlast itself.
 */
export async function GET() {
  try {
    const photos = await readSheet();
    return Response.json(
      { photos, ok: true },
      { headers: { "cache-control": `public, max-age=60, s-maxage=${FRESH}, stale-while-revalidate=${FRESH}` } },
    );
  } catch {
    return Response.json({ photos: {}, ok: false }, { headers: { "cache-control": "no-store" } });
  }
}
