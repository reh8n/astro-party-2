import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const output = process.env.ASTRO_SCREENSHOT_DIR || "/private/tmp/astro-party-checks";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const fits = async (locator, width, height, label) => {
  const box = await locator.boundingBox();
  if (!box || box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height) throw new Error(`${label} is outside the ${width}×${height} viewport`);
};
try {
  const context = await browser.newContext({ viewport: { width: 1194, height: 834 }, hasTouch: true, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error("Browser error:", error.message); });
  page.on("console", message => { if (message.type() === "error") console.error("Browser console:", message.text()); });
  page.on("response", response => { if (response.status() >= 400) console.error("Failed response:", response.status(), response.url()); });
  await page.goto(process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const both = async (locator, label) => {
    await fits(locator, 1194, 834, label);
    await page.setViewportSize({ width: 1024, height: 768 }); await page.waitForTimeout(150);
    await fits(locator, 1024, 768, `${label} at 1024×768`);
    await page.setViewportSize({ width: 1194, height: 834 }); await page.waitForTimeout(150);
  };
  await expect(page.getByRole("button", { name: "TAP TO START" })).toBeVisible();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${output}/title.png` });
  await page.getByRole("button", { name: "TAP TO START" }).click();
  await expect(page.getByRole("heading", { name: "How many pilots?" })).toBeVisible();
  await page.getByRole("button", { name: /4.*PLAYERS.*Maximum friendly fire/ }).click();
  await expect(page.locator(".hangar-card")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "P1 ship: CLASSIC" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "P2 ship: TANK" }).click();
  await page.getByRole("button", { name: "P3 ship: SCOUT" }).click();
  await expect(page.getByRole("button", { name: "P2 ship: TANK" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Player 2 name").fill("Rehan");
  await expect(page.getByLabel("Player 2 name")).toHaveValue("Rehan");
  if (!(await page.evaluate(() => localStorage.getItem("astro-party-names")))?.includes("Rehan")) throw new Error("Player names are not saved");
  await both(page.getByRole("button", { name: "NEXT: ARENA" }), "Pilots next button");
  await page.screenshot({ path: `${output}/setup-pilots.png` });
  await page.getByRole("button", { name: "NEXT: ARENA" }).click();
  await expect(page.getByRole("heading", { name: "Pick an arena" })).toBeVisible();
  await expect(page.locator(".arena-card")).toHaveCount(10);
  await expect(page.getByRole("button", { name: /SWITCHYARD/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /ORBIT/ }).click();
  await expect(page.getByRole("button", { name: /ORBIT/ })).toHaveAttribute("aria-pressed", "true");
  await both(page.getByRole("button", { name: "NEXT: GAME MODE" }), "Arena next button");
  await page.screenshot({ path: `${output}/setup-arena.png` });
  await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
  await expect(page.getByRole("heading", { name: "Game mode" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^PILOT HUNTERS/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /^CLASSIC/ })).toHaveAttribute("aria-pressed", "true");
  await both(page.getByRole("button", { name: "NEXT: HOUSE RULES" }), "Game mode next button");
  await page.screenshot({ path: `${output}/setup-mode.png` });
  await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
  await expect(page.getByRole("heading", { name: "House rules" })).toBeVisible();
  await expect(page.getByRole("button", { name: "SHIPS: CREWS" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "POINTS TO WIN: 5" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "CHAOS: OFF" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "GAME SPEED: 1×" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "LOSER’S PUSHUPS: OFF" })).toHaveAttribute("aria-pressed", "true");
  await both(page.getByRole("button", { name: "LAUNCH MATCH" }), "Launch button");
  await page.screenshot({ path: `${output}/setup.png` });
  await page.setViewportSize({ width: 1024, height: 768 }); await page.waitForTimeout(150);
  await page.screenshot({ path: `${output}/setup-small-ipad.png` });
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
  // A new match opens with a practice round: nothing counts, everyone flies; skip it.
  await expect(page.locator(".practice-banner")).toContainText("PRACTICE ROUND");
  await expect(page.locator(".match-clock")).toContainText("PRACTICE");
  await page.screenshot({ path: `${output}/practice.png` });
  await page.getByRole("button", { name: /START MATCH NOW/ }).click();
  await expect(page.locator(".countdown-overlay")).toContainText("ROUND 1");
  await expect(page.locator(".countdown-overlay")).toContainText("ORBIT");
  await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 7000 });
  await expect(page.locator(".deck-caption")).toContainText("ORBIT");
  await expect(page.locator(".control-button")).toHaveCount(8);
  // Safari's edge swipe (history back) pauses the match instead of leaving the page.
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Taking a breather." })).toBeVisible();
  await expect(page.locator(".deck-caption")).toContainText("ORBIT");
  await page.getByRole("button", { name: "RESUME MATCH" }).click();
  await expect(page.locator(".pause-dialog")).toBeHidden();
  // The setup is remembered across launches, like an app.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("astro-party-setup") ?? "{}"));
  if (saved.mapId !== "orbit" || saved.players !== 4 || saved.classes?.[1] !== "tank") throw new Error(`Setup not remembered: ${JSON.stringify(saved)}`);
  for (const cluster of await page.locator(".control-cluster").all()) {
    const labels = await cluster.locator(".control-label").allInnerTexts();
    if (labels.join(",").toUpperCase() !== "SHOOT,MOVE") throw new Error(`Expected SHOOT then MOVE, found ${labels}`);
  }
  for (const control of await page.locator(".control-button").all()) {
    const box = await control.boundingBox();
    if (box.width < 88 || box.height < 44) throw new Error("A touch target is smaller than 88×44px");
    await fits(control, 1194, 834, "Touch control");
  }
  const cdp = await context.newCDPSession(page);
  const fingers = [];
  for (let player = 1; player <= 4; player++) {
    for (const action of ["shoot", "move"]) {
      const box = await page.getByRole("button", { name: `Player ${player} ${action}`, exact: true }).boundingBox();
      fingers.push({ x: box.x + box.width / 2, y: box.y + box.height / 2, id: fingers.length + 1 });
    }
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers });
  await expect(page.locator(".control-button.is-pressed")).toHaveCount(8);
  await page.waitForTimeout(300);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [fingers[0]] });
  await expect(page.locator(".control-button.is-pressed")).toHaveCount(7);
  await expect(page.getByRole("button", { name: "Player 1 move", exact: true })).toHaveClass(/is-pressed/);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  await expect(page.locator(".control-button.is-pressed")).toHaveCount(0);
  await page.screenshot({ path: `${output}/match-four.png` });
  await page.waitForTimeout(2000);
  await page.getByRole("button", { name: "Player 1 shoot", exact: true }).tap();
  await page.keyboard.down("KeyQ"); await page.keyboard.down("KeyW");
  const before = await page.locator("canvas").evaluate(canvas => canvas.toDataURL());
  await page.waitForTimeout(300);
  const after = await page.locator("canvas").evaluate(canvas => canvas.toDataURL());
  if (before === after) throw new Error("Canvas did not update during gameplay");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.getByRole("heading", { name: "Taking a breather." })).toBeVisible();
  await page.keyboard.up("KeyQ"); await page.keyboard.up("KeyW");
  const timer = await page.locator(".match-clock strong").innerText();
  await page.waitForTimeout(1100);
  await expect(page.locator(".match-clock strong")).toHaveText(timer);
  await page.getByRole("button", { name: "RESUME MATCH" }).click();
  await page.setViewportSize({ width: 834, height: 1194 });
  await expect(page.getByText("Rotate your iPad to play.")).toBeVisible();
  await expect(page.locator(".pause-dialog")).toBeAttached();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByRole("heading", { name: "Taking a breather." })).toBeVisible();
  await page.getByRole("button", { name: "RESUME MATCH" }).click();
  await page.screenshot({ path: `${output}/match-small-ipad.png` });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight)) throw new Error("Match page scrolls outside viewport");
  await page.getByRole("button", { name: "How to play and keyboard controls" }).click();
  await expect(page.getByRole("heading", { name: "Space is a contact sport." })).toBeVisible();
  await expect(page.locator(".keyboard-row")).toHaveCount(4);
  await expect(page.locator(".keyboard-row kbd")).toHaveCount(12);
  await expect(page.locator(".keyboard-table-title")).toContainText("SHOOT / TURN / TURN");
  await expect(page.locator(".help-dialog .action-explainer")).toHaveCount(16);
  await expect(page.locator(".keyboard-row")).toHaveCount(4);
  await fits(page.getByRole("button", { name: "GOT IT. LET’S FLY." }), 1024, 768, "Help dialog button");
  await page.screenshot({ path: `${output}/controls.png` });
  await page.getByRole("button", { name: "GOT IT. LET’S FLY." }).click();
  await page.getByRole("button", { name: "HOME", exact: true }).click();
  await page.getByRole("button", { name: "TAP TO START" }).click();
  await expect(page.getByRole("button", { name: /4.*PLAYERS/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /2.*PLAYERS.*A friendly disagreement/ }).click();
  await expect(page.getByRole("button", { name: "P2 ship: TANK" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "P2 ship: CLASSIC" }).click();
  await page.getByRole("button", { name: "NEXT: ARENA" }).click();
  await expect(page.getByRole("button", { name: /ORBIT/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /SWITCHYARD/ }).click();
  await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
  await page.getByRole("button", { name: /^SHIP HUNTERS/ }).click();
  await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
  await expect(page.getByRole("button", { name: "SHIPS: CREWS" })).toBeDisabled();
  // Fixed spawns put the two ships nose to nose, so holding SHOOT is a sure kill.
  await page.getByRole("button", { name: "SPAWNS: FIXED" }).click();
  await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
  // A new match opens with a practice round; skip it.
  await page.getByRole("button", { name: /START MATCH NOW/ }).click();
  await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 7000 });
  await expect(page.locator(".control-button")).toHaveCount(4);
  await expect(page.locator(".deck-caption")).toContainText("SWITCHYARD");
  await expect(page.locator(".corner-0 .ammo-pips i.loaded")).toHaveCount(3);
  await page.keyboard.down("KeyQ"); await page.waitForTimeout(40); await page.keyboard.up("KeyQ");
  await expect(page.locator(".corner-0 .ammo-pips i.loaded")).toHaveCount(2);
  await page.keyboard.down("KeyQ");
  await expect(page.locator(`[aria-label="Player 1 score 1"]`)).toBeVisible({ timeout: 8000 });
  await page.keyboard.up("KeyQ");
  // With one ship left the round ends: spotlight, then the race-to-the-flag scoreboard.
  await expect(page.getByRole("heading", { name: /LIME survived/ })).toBeVisible({ timeout: 6000 });
  await expect(page.locator(".race-lane")).toHaveCount(2);
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${output}/scoreboard.png` });
  await page.getByRole("button", { name: /START ROUND 2/ }).click();
  await expect(page.locator(".countdown-overlay")).toContainText("ROUND 2");
  await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 7000 });
  await expect(page.locator(`[aria-label="Player 1 score 1"]`)).toBeVisible();
  await expect(page.locator(".match-clock")).toContainText("ROUND 2");
  // Double-tap a turn key on the keyboard: dashes have no cooldown, so there's no recharge meter.
  for (let i = 0; i < 2; i++) { await page.keyboard.down("KeyW"); await page.waitForTimeout(60); await page.keyboard.up("KeyW"); await page.waitForTimeout(60); }
  await expect(page.locator(".corner-0 .move .dash-meter")).toHaveCount(0);
  await page.screenshot({ path: `${output}/match-scored.png` });
  // Crews: four players share two ships, one big button each.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "HOME", exact: true }).click();
  await page.getByRole("button", { name: "TAP TO START" }).click();
  await page.getByRole("button", { name: /4.*PLAYERS/ }).click();
  await page.getByRole("button", { name: "NEXT: ARENA" }).click();
  await page.getByRole("button", { name: /TURNSTILE/ }).click();
  await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
  await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
  await page.getByRole("button", { name: "SHIPS: CREWS" }).click();
  await page.getByRole("button", { name: "CHAOS: BOUNTY" }).click();
  await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
  // A new match opens with a practice round; skip it.
  await page.getByRole("button", { name: /START MATCH NOW/ }).click();
  await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 7000 });
  await expect(page.locator(".control-button")).toHaveCount(4);
  await expect(page.locator(".crew-seat")).toHaveCount(4);
  await expect(page.locator(".score-card")).toHaveCount(2);
  await expect(page.locator(".scoreboard")).toContainText("TEAM LIME");
  await expect(page.locator(".arena-status")).toContainText("BOUNTY");
  await expect(page.locator(".score-card.has-bounty")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Player 1 move", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Player 2 shoot", exact: true })).toBeVisible();
  await page.screenshot({ path: `${output}/match-crews.png` });
  if (errors.length) throw new Error(errors.join("\n"));
  console.log("PASS: logo splash, pilots → arena → house rules steps at 1194×834 and 1024×768, two SHOOT/MOVE buttons per player, three-round ammo, keyboard double-tap dash, eight simultaneous touches, independent release, live canvas, keyboard scoring, focus pause, portrait pause, controls panel, round end with survivor scoreboard and round 2, crew/map persistence, mode choice, hangar ship classes, 10 arenas, 4-player crews with Bounty chaos on Turnstile, viewport fit.");
  console.log(`Screenshots: ${output}`);
} finally { await browser.close(); }
