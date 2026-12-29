/**
 * The rebuilt screens: each fits one phone, says what it should, and presses.
 *
 *   ./scripts/audit-mobile.sh --look
 *
 * "One phone" is an iPhone 14 from the home screen, less the clock and the home
 * indicator. A shorter phone scrolls, which is why nothing here measures one.
 */
import { chromium } from "playwright";
import { routes } from "./fixture.mjs";
import { sessionCookie } from "./session.mjs";

const BASE = process.env.AUDIT_BASE ?? "http://localhost:3123";
const STUB = process.env.AUDIT_STUB ?? "http://127.0.0.1:54399";
let failed = 0;
const ok = (label, got) => { console.log(`${got ? "PASS" : "FAIL"}  ${label}`); if (!got) failed++; };
const playoffs = (on) => fetch(`${STUB}/__state`, { method: "POST", body: JSON.stringify({ playoffs: on }) });

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});
const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
await ctx.addCookies([sessionCookie()]);
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await routes(page);
const text = () => page.locator("body").innerText();
const tall = () => page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
const open = async (url) => {
  await page.goto(`${BASE}${url}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !document.querySelector('main[aria-busy="true"]'), undefined, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(400);
  return text();
};

console.log("--- the season ---");
await playoffs(false);
let t = await open("/lineup");
ok("the bar has the four doors", (await page.locator(".gl-tabbar a").allInnerTexts()).join() === "Home,League,Manager,Arcade");
ok("Home is Matchup, Roster and Standings", (await page.locator(".py-seg a").allInnerTexts()).join() === "Matchup,Roster,Standings");
ok("the matchup names both sides and both scores", /Steel Cartel/.test(t) && /104\.60/.test(t) && /98\.20/.test(t));
ok("with the chance and what is still to play", /56% to win, projected 125\.1/.test(t) && /still to play/.test(t));
ok("a player yet to kick off says who and when, and what he is expected to get", /@ LV/.test(t) && /projected/.test(t) && /22\.0/.test(t));
ok("a defense and a kicker are in it too", (await page.locator("main button[aria-label*='points'], main button[aria-label*='projected']").count()) >= 18);
await page.locator('[aria-label="Pick a matchup"] button').nth(2).click();
await page.waitForTimeout(900);
t = await text();
ok("another game opens on the same field", /Thunderbolts/.test(t) && !/You have/.test(t));
await page.locator("main button[aria-label*='points']").first().click();
ok("a name opens his card", await page.locator('[role="dialog"][aria-modal="true"]').isVisible());

t = await open("/my-team");
ok("the roster is starters and a bench", /Starters/.test(t) && /Bench/.test(t));
ok("the flexes say so", (t.match(/Flex/g) ?? []).length >= 1);
t = await open("/standings");
ok("both divisions, with games behind", /North/.test(t) && /South/.test(t) && /GB/.test(t));
await page.getByRole("button", { name: "Season records" }).click();
ok("and the season's records", /Highest score|Records start/.test(await text()));

for (const [url, says] of [["/league-power", /Power rankings/], ["/rankings", /Player rankings/], ["/draft-class", /draft class/], ["/draft-order", /draft order|Nobody holds/], ["/schedule", /Schedule/], ["/minigames", /Daily 7/], ["/team/m1", /Starters/]]) {
  t = await open(url);
  ok(`${url} reads`, says.test(t));
}
t = await open("/minigames");
ok("the arcade is three games", /Daily Drive/.test(t) && /The GM/.test(t) && !/Pick-'Em|Mock/.test(t));

console.log("\n--- one phone each ---");
for (const url of ["/league-power", "/rankings", "/draft-class", "/draft-order", "/schedule", "/standings", "/minigames"]) {
  await open(url);
  const over = await tall();
  ok(`${url} fits (${over}px over)`, over <= 0);
}

console.log("\n--- the playoffs ---");
await playoffs(true);
t = await open("/playoffs");
ok("the bracket takes the standings' place", (await page.locator(".py-seg a").allInnerTexts()).join() === "Matchup,Roster,Playoffs");
ok("three brackets", /Title/.test(t) && /Consolation/.test(t) && /Toilet bowl/.test(t));
await page.getByRole("button", { name: "Toilet bowl" }).click();
ok("the toilet bowl is two weeks and one total", /Two weeks, one total/.test(await text()));
const over = await tall();
ok(`and it fits (${over}px over)`, over <= 0);
await playoffs(false);

ok(`nothing threw (${errors[0] ?? "clean"})`, errors.length === 0);
await browser.close();
console.log(failed ? `\n${failed} failed` : "\nall clear");
process.exitCode = failed ? 1 : 0;
