/**
 * Can a manager see his whole season, and can the commissioner say who is hurt?
 *
 * The Matchup tab used to show this week and nothing else. Its Season view is
 * every week of the year: results and scores behind, the live game, the
 * opponents ahead, and the postseason after — each a tap from its head to head.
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

console.log("--- the whole season ---");
for (const width of [402, 320]) {
  const { ctx, page } = await open(width, "/lineup", /This week|Season/);
  ok(`the Matchup tab offers the season (${width}px)`, (await page.locator('a[href="/lineup?view=season"]').count()) === 1);
  await page.locator('a[href="/lineup?view=season"]').click();
  await page.waitForFunction(() => /REGULAR SEASON/.test(document.body.innerText), undefined, { timeout: 15000 }).catch(() => {});
  ok("and the address says so, so it can be linked", page.url().includes("view=season"));
  const t = await page.locator("body").innerText();
  ok("every week of the regular season is listed", (await page.locator("a[href^='/lineup?week=']").count()) === 14);
  ok("a played week carries the result and score", /W 120\.4–98\.0/.test(t));
  ok("the week in progress is live", /LIVE/.test(t) && /44\.1–30\.0/.test(t));
  ok("weeks to come name the opponent", /Upcoming/.test(t) && /vs Bay Area Brawlers/.test(t));
  ok("the record so far is summed up", /2-0 with 252\.0 points for/.test(t));
  ok("and the postseason is explained before it is drawn", /POSTSEASON/.test(t) && /rookie draft order/.test(t));
  ok(`nothing runs off the side (${await overflow(page)}px)`, (await overflow(page)) <= 0);
  if (width === 402) await shot(page, "season");
  ok("and This week goes back to the board", (await page.getByRole("button", { name: "This week", exact: true }).count()) === 1);
  await page.locator("a[href='/lineup?week=5']").click();
  await page.waitForURL(/week=5/, { timeout: 10000 }).catch(() => {});
  ok("a week opens its head to head", /\/lineup\?week=5/.test(page.url()));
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
