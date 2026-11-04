import { webkit, devices } from "playwright";
import { expect } from "@playwright/test";

const browser = await webkit.launch({ headless: true });
try {
  const context = await browser.newContext({ ...devices["iPad Pro 11 landscape"] });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "TAP TO START" }).tap();
  await page.getByRole("button", { name: /3.*PLAYERS.*Someone/ }).tap();
  await page.getByRole("button", { name: "NEXT: ARENA" }).tap();
  await page.getByRole("button", { name: /EVENT HORIZON/ }).tap();
  await expect(page.getByRole("button", { name: /EVENT HORIZON/ })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "/private/tmp/astro-party-checks/webkit-setup.png" });
  await page.getByRole("button", { name: "NEXT: GAME MODE" }).tap();
  await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).tap();
  await page.getByRole("button", { name: "LAUNCH MATCH" }).tap();
  // A new match opens with a practice round; skip it.
  await page.getByRole("button", { name: /START MATCH NOW/ }).tap();
  await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 7000 });
  await expect(page.locator(".deck-caption")).toContainText("EVENT HORIZON");
  await expect(page.locator(".control-button")).toHaveCount(6);
  await page.getByRole("button", { name: "Player 1 shoot", exact: true }).tap();
  await page.getByRole("button", { name: "Player 2 move", exact: true }).tap();
  const before = await page.locator("canvas").evaluate(c => c.toDataURL());
  await page.keyboard.down("KeyW"); await page.waitForTimeout(300); await page.keyboard.up("KeyW");
  const after = await page.locator("canvas").evaluate(c => c.toDataURL());
  if (before === after) throw new Error("WebKit canvas failed to update");
  await page.getByRole("button", { name: "Pause match" }).tap();
  await expect(page.getByRole("heading", { name: "Taking a breather." })).toBeVisible();
  await page.getByRole("button", { name: "RESUME MATCH" }).tap();
  await expect(page.locator(".pause-dialog")).toBeHidden();
  await page.screenshot({ path: "/private/tmp/astro-party-checks/webkit-ipad.png" });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight)) throw new Error("WebKit layout overflows");
  if (errors.length) throw new Error(errors.join("\n"));
  console.log("PASS: WebKit with iPad profile — splash and setup steps, 3-player Pilot Hunters launch on Event Horizon, two-button touch taps, moving canvas, pause/resume, viewport fit, and no runtime errors.");
} finally { await browser.close(); }
