/**
 * The Pylon Report is no longer part of the app. What is left is the
 * standalone web page, shared by link, the same for everybody.
 *
 * So this checks two things: that the page still reads on a phone, signed in
 * or not, and that the app has let go of it — no Rankings sub-tab, and no
 * desk in the commissioner's office publishing it.
 */
import { chromium } from "playwright";
import { routes } from "./fixture.mjs";
import { sessionCookie } from "./session.mjs";

const BASE = process.env.AUDIT_BASE ?? "http://localhost:3123";
const SHOTS = process.env.AUDIT_SHOTS ?? "";
let failed = 0;
const ok = (label, got) => { console.log(`${got ? "PASS" : "FAIL"}  ${label}`); if (!got) failed++; };

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});

const STUB = process.env.AUDIT_STUB ?? "http://127.0.0.1:54321";
const stub = (state) => fetch(`${STUB}/__state`, { method: "POST", body: JSON.stringify(state) });

async function open(width = 402, { signedIn = true, query = "" } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height: 900 }, isMobile: width < 720, hasTouch: width < 720,
  });
  if (signedIn) await ctx.addCookies([sessionCookie()]);
  const page = await ctx.newPage();
  await routes(page);
  await page.goto(`${BASE}/pylon-report${query}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => /PYLON ORDER|Nothing published/.test(document.body.innerText),
    undefined, { timeout: 20000 }).catch(() => {});
  return { page, ctx };
}

console.log("--- the standalone page, on a phone ---");
for (const signedIn of [false, true]) {
  for (const width of [402, 320]) {
    const out = await open(width, { signedIn });
    const shown = await out.page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      table: document.querySelector(".pr-table")?.scrollWidth ?? 0,
      text: document.body.innerText,
    }));
    const who = signedIn ? "signed in" : "signed out";
    ok(`${who} at ${width}px gets the standalone page`, /College football Top 25/.test(shown.text));
    ok(`nothing runs off the side at ${width}px (${shown.over}px)`, shown.over <= 0);
    ok(`the board fits the screen rather than scrolling sideways (${shown.table}px)`, shown.table <= width);
    ok("and each row still carries its record", /Georgia[\s\S]{0,40}2-0/.test(shown.text));
    const tile = await out.page.evaluate(() =>
      [...document.querySelectorAll(".pr-cfb div")].map((el) => getComputedStyle(el).backgroundImage).find((b) => /cfb\/uga/.test(b)) ?? "");
    ok(`and its logo (${tile.slice(0, 40)})`, !!tile);
    const tabs = await out.page.locator(".pr-boards button").evaluateAll((els) =>
      els.map((el) => el.scrollWidth <= el.clientWidth + 1));
    ok(`the board tabs keep inside their own boxes at ${width}px`, tabs.length === 3 && tabs.every(Boolean));
    if (SHOTS && width === 402 && !signedIn) await out.page.screenshot({ path: `${SHOTS}/pylon-report-standalone.png`, fullPage: true });
    await out.ctx.close();
  }
}

console.log("\n--- nothing published ---");
{
  await stub({ noReport: true });
  const bare = await open();
  ok("the page says so rather than drawing an empty list",
    /Nothing published yet/.test(await bare.page.locator("body").innerText()));
  await bare.ctx.close();
  await stub({ noReport: false });
}

console.log("\n--- and the app has let go of it ---");
{
  const { page, ctx } = await open();
  await page.goto(`${BASE}/league-power`, { waitUntil: "networkidle" });
  ok("Rankings has no Pylon Report sub-tab", (await page.locator('a[role="tab"][href="/pylon-report"]').count()) === 0);
  ok("just League Power and Players",
    (await page.locator('a[role="tab"][href="/league-power"]').count()) === 1 && (await page.locator('a[role="tab"][href="/rankings"]').count()) === 1);
  await page.goto(`${BASE}/commissioner`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => /Franchises and divisions/.test(document.body.innerText), undefined, { timeout: 20000 }).catch(() => {});
  ok("the office has no desk publishing it", (await page.locator("#office-report").count()) === 0 && !/The Pylon Report/.test(await page.locator("body").innerText()));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
