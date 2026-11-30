/**
 * Can a manager see his whole season, and can the commissioner say who is hurt?
 *
 * The League's Schedule sub-tab is every week of the year: results, margins
 * and averages behind, the live game and its win probability, the opponents
 * ahead with their records and the edge between you, and the playoffs after.
 *
 * And the office's Injuries card: a designation set by hand when ESPN is
 * behind, listed with what ESPN says now, and cleared in one press.
 */
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { routes } from "./fixture.mjs";
import { sessionCookie } from "./session.mjs";

const BASE = process.env.AUDIT_BASE ?? "http://localhost:3123";
const SHOTS = process.env.AUDIT_SHOTS ?? "";
let failed = 0;
const ok = (label, got) => { console.log(`${got ? "PASS" : "FAIL"}  ${label}`); if (!got) failed++; };

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});

async function open(width, path, ready) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, isMobile: true, hasTouch: true });
  await ctx.addCookies([sessionCookie()]);
  const page = await ctx.newPage();
  await routes(page, {});
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
  await page.waitForFunction((src) => new RegExp(src).test(document.body.innerText), ready.source, { timeout: 20000 }).catch(() => {});
  return { ctx, page };
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const shot = async (page, name) => {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

console.log("--- the schedule ---");
for (const width of [402, 320]) {
  const { ctx, page } = await open(width, "/schedule", /PLAYED/);
  ok(`The League has a Schedule sub-tab (${width}px)`, (await page.locator('a[role="tab"][href="/schedule"]').count()) === 1);
  const t = await page.locator("body").innerText();
  ok("a played week carries the score and the margin", /120\.4–98\.0/.test(t) && /WON BY 22\.4/.test(t));
  ok("and the opponent's record now", /now 2-1/.test(t));
  ok("the week in progress is live, with the win probability", /LIVE/.test(t) && /44\.1–30\.0/.test(t) && /WIN PROB 44%/.test(t));
  ok("weeks ahead carry the record and points per game", /RECORD/.test(t) && /PPG/.test(t));
  ok("a team already played is a rematch", /REMATCH/.test(t));
  ok("division games say so", /DIV/.test(t));
  ok("what is left is summed up", /11 games left/.test(t) && /combined/.test(t));
  ok(`nothing runs off the side (${await overflow(page)}px)`, (await overflow(page)) <= 0);
  if (width === 402) await shot(page, "schedule");

  await page.getByText("WON BY 22.4").click();
  await page.waitForFunction(() => /vs your average/.test(document.body.innerText), undefined, { timeout: 5000 }).catch(() => {});
  const open1 = await page.locator("body").innerText();
  ok("tapping a played week shows each side against its average", /vs your average/.test(open1) && /vs their average/.test(open1));
  if (width === 402) await shot(page, "schedule-played-open");
  await ctx.close();
}
{
  const { ctx, page } = await open(402, "/lineup?view=season", /PLAYED|Matchup/);
  await page.waitForURL(/\/schedule/, { timeout: 10000 }).catch(() => {});
  ok("an old Season link lands on the Schedule", /\/schedule$/.test(new URL(page.url()).pathname));
  await ctx.close();
}

console.log("\n--- the commissioner says who is hurt ---");
{
  const { ctx, page } = await open(402, "/commissioner", /Injuries/);
  const card = page.locator("#office-injuries");
  ok("the office has an Injuries card", (await card.count()) === 1);
  const t = await card.innerText();
  ok("a status set by hand is listed with what ESPN says", /Puka Nacua · Out/.test(t) && /ESPN: healthy/.test(t));
  await card.getByLabel("Player", { exact: true }).fill("Christian McCaffrey");
  await card.getByLabel("Status", { exact: true }).selectOption("ir");
  await card.getByRole("button", { name: "Set status" }).click();
  await page.waitForFunction(() => /is now injured reserve/.test(document.querySelector("#office-injuries")?.textContent ?? ""), undefined, { timeout: 10000 }).catch(() => {});
  ok("setting one says so", /Christian McCaffrey is now injured reserve across the league/.test(await card.innerText()));
  await card.getByRole("button", { name: "Clear Puka Nacua's status" }).click();
  await page.waitForFunction(() => /back to ESPN/.test(document.querySelector("#office-injuries")?.textContent ?? ""), undefined, { timeout: 10000 }).catch(() => {});
  ok("and clearing one hands him back to ESPN", /Puka Nacua is back to ESPN's status/.test(await card.innerText()));
  ok(`nothing runs off the side (${await overflow(page)}px)`, (await overflow(page)) <= 0);
  if (SHOTS) {
    await card.scrollIntoViewIfNeeded();
    await mkdir(SHOTS, { recursive: true });
    await card.screenshot({ path: `${SHOTS}/injury-desk.png` });
  }
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
