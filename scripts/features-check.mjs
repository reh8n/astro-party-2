// PS and Xbox controllers (stubbed Gamepad API), controllers mixed with keyboard and touch players in one match, Reverse All wearing off, the split MOVE button for both-ways steering, and the match-winner screen.
// Run against a production server: ASTRO_BASE_URL=http://127.0.0.1:3005 node scripts/features-check.mjs
import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const output = process.env.ASTRO_SCREENSHOT_DIR || "/private/tmp/astro-party-checks";
const base = process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const setup = (extra) => ({ players: 2, mapId: "switchyard", mode: "ship", crews: false, target: 5, powerups: false, startShield: false, fixedSpawns: true, chaos: "none", classes: Array(6).fill("classic"), speed: 1, pushups: 0, controls: "touch", steering: "one", steroids: false, ...extra });
// stubPads: true for six DualSense pads, or a list of controller ids (index = position in the list).
const DUALSENSE = "DualSense Wireless Controller", XBOX = "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)";
async function open(extra, stubPads = false) {
  const context = await browser.newContext({ viewport: { width: 1194, height: 834 }, hasTouch: true });
  const page = await context.newPage();
  page.on("pageerror", error => { throw new Error(`Browser error: ${error.message}`); });
  if (stubPads) await page.addInitScript(ids => {
    // Fake controllers (six DualSense by default). window.pad(i, button, down) presses and releases buttons.
    const pads = ids.map((id, index) => ({ index, id, connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }));
    navigator.getGamepads = () => pads;
    window.pad = (i, button, down) => { pads[i].buttons[button].pressed = down; };
    window.padAxes = (i, x, y) => { pads[i].axes[0] = x; pads[i].axes[1] = y; };
  }, stubPads === true ? Array(6).fill(DUALSENSE) : stubPads);
  await page.goto(base, { waitUntil: "networkidle" });
  await page.evaluate(value => localStorage.setItem("astro-party-setup", JSON.stringify(value)), setup(extra));
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "TAP TO START" }).click();
  return { context, page };
}
// The running match, read through React's fiber (the page keeps it in a ref): ships' headings and the owners of live bullets.
const world = page => page.evaluate(() => {
  const main = document.querySelector("main"), key = Object.keys(main).find(k => k.startsWith("__reactFiber$"));
  for (let fiber = main[key]; fiber; fiber = fiber.return) for (let hook = fiber.memoizedState; hook && typeof hook === "object"; hook = hook.next) {
    const w = hook.memoizedState?.current;
    if (w && Array.isArray(w.ships) && w.bullets) return { ships: w.ships.map(s => ({ x: s.x, y: s.y, angle: s.angle })), bullets: [...new Set(w.bullets.map(b => b.owner))], reversed: w.reversed, elapsed: w.elapsed };
  }
  return null;
});
// How far a ship's heading moved between two readings, in radians (0 = flew straight).
const turned = (a, b, i) => Math.abs(Math.atan2(Math.sin(b.ships[i].angle - a.ships[i].angle), Math.cos(b.ships[i].angle - a.ships[i].angle)));
const tap = async (page, i, button) => { await page.evaluate(([i, b]) => window.pad(i, b, true), [i, button]); await page.waitForTimeout(150); await page.evaluate(([i, b]) => window.pad(i, b, false), [i, button]); await page.waitForTimeout(150); };

try {
  // Controllers: six players join with ✕, the big map is forced, touch buttons disappear, OPTIONS pauses and resumes.
  {
    const { context, page } = await open({ controls: "pads", steering: "both" }, true);
    await expect(page.getByRole("button", { name: "CONTROLLERS", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /PRESS ✕ \/ A TO JOIN/ })).toBeDisabled();
    await expect(page.locator(".pad-slot.joined")).toHaveCount(0);
    for (let i = 0; i < 6; i++) await tap(page, i, 0);
    await expect(page.locator(".pad-slot.joined")).toHaveCount(6);
    await expect(page.locator(".hangar-card")).toHaveCount(6);
    await tap(page, 5, 1);
    await expect(page.locator(".pad-slot.joined")).toHaveCount(5);
    await tap(page, 5, 0);
    await expect(page.locator(".pad-slot.joined")).toHaveCount(6);
    if (await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)) throw new Error("Six-player pilots step scrolls");
    await page.screenshot({ path: `${output}/pads-pilots.png` });
    await page.getByRole("button", { name: "NEXT: ARENA" }).click();
    await expect(page.getByRole("button", { name: /BIG BANG/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /SWITCHYARD/ })).toBeDisabled();
    await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
    await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
    await expect(page.getByRole("button", { name: "SHIPS: CREWS" })).toBeDisabled();
    await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
    // A new match opens with a practice round; skip it.
    await page.getByRole("button", { name: /START MATCH NOW/ }).click();
    await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 8000 });
    await expect(page.locator(".deck-caption")).toContainText("BIG BANG");
    await expect(page.locator(".control-cluster")).toHaveCount(0);
    await expect(page.locator(".score-card")).toHaveCount(6);
    for (let i = 0; i < 6; i++) await page.evaluate(i => { window.pad(i, 0, true); window.pad(i, i % 2 ? 4 : 5, true); }, i);
    const before = await page.locator("canvas").evaluate(canvas => canvas.toDataURL());
    await page.waitForTimeout(400);
    if (before === await page.locator("canvas").evaluate(canvas => canvas.toDataURL())) throw new Error("Canvas did not update");
    await page.screenshot({ path: `${output}/pads-match.png` });
    for (let i = 0; i < 6; i++) await page.evaluate(i => { window.pad(i, 0, false); window.pad(i, 4, false); window.pad(i, 5, false); }, i);
    await tap(page, 2, 9);
    await expect(page.getByRole("heading", { name: "Taking a breather." })).toBeVisible();
    await expect(page.locator(".pad-hint")).toBeVisible();
    await tap(page, 2, 9);
    await expect(page.locator(".pause-dialog")).toBeHidden();
    await context.close();
  }
  // Xbox pads: the same standard buttons, shown with Xbox names (A, B, RB, LB, MENU), and View pauses.
  {
    const { context, page } = await open({ controls: "pads" }, [XBOX, XBOX]);
    await expect(page.locator(".pad-slot.next")).toContainText("PRESS ✕ / A TO JOIN");
    await tap(page, 0, 0); await tap(page, 1, 0);
    await expect(page.locator(".pad-slot.joined")).toHaveCount(2);
    await expect(page.locator(".pad-slot.joined").first()).toContainText("XBOX · B TO LEAVE");
    await expect(page.locator(".seat-input").first()).toHaveText("XBOX CONTROLLER");
    await expect(page.locator(".pad-slot.next")).toContainText("PRESS A TO JOIN");
    await expect(page.locator(".setup-tip")).toContainText("A shoot");
    await expect(page.locator(".setup-tip")).toContainText("LB / RB");
    await expect(page.locator(".setup-tip")).not.toContainText("✕");
    await tap(page, 1, 1);
    await expect(page.locator(".pad-slot.joined")).toHaveCount(1);
    await tap(page, 1, 0);
    await page.screenshot({ path: `${output}/xbox-pilots.png` });
    await page.getByRole("button", { name: "NEXT: ARENA" }).click();
    await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
    await expect(page.getByRole("button", { name: /^CLASSIC/ })).toContainText("LB / RB turn right");
    await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
    await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
    // A new match opens with a practice round; skip it.
    await page.getByRole("button", { name: /START MATCH NOW/ }).click();
    await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 8000 });
    await tap(page, 0, 8);
    await expect(page.getByRole("heading", { name: "Taking a breather." })).toBeVisible();
    await expect(page.locator(".pad-hint")).toContainText("MENU continues");
    await tap(page, 1, 9);
    await expect(page.locator(".pause-dialog")).toBeHidden();
    await page.getByRole("button", { name: "How to play and keyboard controls" }).click();
    await expect(page.locator(".help-dialog")).toContainText("✕ / A shoots, R1 / RB turns right, L1 / LB left");
    await context.close();
  }
  // A mixed match: P1 and P2 on keyboard + touch, P3 and P4 on Xbox controllers. Every ship answers its own input, and only its own.
  {
    const { context, page } = await open({ controls: "pads", keys: 2, powerups: false, mode: "ship", steering: "one" }, [XBOX, XBOX, XBOX]);
    await expect(page.locator(".pad-slot.keys")).toHaveCount(2);
    await expect(page.locator(".pad-slot.keys").first()).toContainText("KEYS Q W E");
    await expect(page.locator(".hangar-card")).toHaveCount(2);
    await tap(page, 0, 0); await tap(page, 1, 0);
    await expect(page.locator(".pad-slot.joined")).toHaveCount(2);
    await expect(page.locator(".hangar-card")).toHaveCount(4);
    await expect(page.locator(".seat-input")).toHaveText(["TOUCH + KEYS Q W E", "TOUCH + KEYS U I O", "XBOX CONTROLLER", "XBOX CONTROLLER"]);
    await page.screenshot({ path: `${output}/mixed-pilots.png` });
    await page.getByRole("button", { name: "NEXT: ARENA" }).click();
    await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
    await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
    await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
    // A new match opens with a practice round; skip it.
    await page.getByRole("button", { name: /START MATCH NOW/ }).click();
    await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 8000 });
    // Touch seats keep their corner buttons; the controller seats have none.
    await expect(page.locator(".control-cluster")).toHaveCount(2);
    await expect(page.locator(".corner-0, .corner-1")).toHaveCount(2);
    await expect(page.locator(".score-card")).toHaveCount(4);
    const at = async (ms = 0) => { await page.waitForTimeout(ms); return world(page); };
    // P1 by touch: hold their MOVE button.
    let a = await at(), box = await page.locator(".corner-0 .control-button.move").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    let b = await at(350); await page.mouse.up();
    if (turned(a, b, 0) < 0.3 || turned(a, b, 1) > 0.01 || turned(a, b, 2) > 0.01 || turned(a, b, 3) > 0.01) throw new Error(`Touch: only P1 should turn (${[0, 1, 2, 3].map(i => turned(a, b, i).toFixed(2))})`);
    // P2 by keyboard: O turns, and A / D / L (P3's and P4's keys) must not move the controller seats.
    a = await at(100);
    await page.keyboard.down("KeyO"); await page.keyboard.down("KeyD"); await page.keyboard.down("KeyL");
    b = await at(350);
    await page.keyboard.up("KeyO"); await page.keyboard.up("KeyD"); await page.keyboard.up("KeyL");
    if (turned(a, b, 1) < 0.3 || turned(a, b, 0) > 0.01 || turned(a, b, 2) > 0.01 || turned(a, b, 3) > 0.01) throw new Error(`Keyboard: only P2 should turn (${[0, 1, 2, 3].map(i => turned(a, b, i).toFixed(2))})`);
    // P3 and P4 on the controllers: RB turns pad 1's seat (P4), A fires pad 0's seat (P3); pad 1 is P4.
    a = await at(100);
    await page.evaluate(() => { window.pad(1, 5, true); window.pad(0, 0, true); });
    b = await at(350);
    await page.evaluate(() => { window.pad(1, 5, false); window.pad(0, 0, false); });
    if (turned(a, b, 3) < 0.3 || turned(a, b, 0) > 0.01 || turned(a, b, 1) > 0.01 || turned(a, b, 2) > 0.01) throw new Error(`Controllers: only P4 should turn (${[0, 1, 2, 3].map(i => turned(a, b, i).toFixed(2))})`);
    if (!b.bullets.includes(2)) throw new Error("P3's controller (A) did not fire its ship");
    // P1 fires with Q while a controller fires too: both ships' bullets exist.
    await page.keyboard.down("KeyQ"); await page.evaluate(() => window.pad(0, 0, true));
    b = await at(200);
    await page.keyboard.up("KeyQ"); await page.evaluate(() => window.pad(0, 0, false));
    if (!b.bullets.includes(0) || !b.bullets.includes(2)) throw new Error(`Keyboard P1 and controller P3 should both fire (owners ${b.bullets})`);
    await page.screenshot({ path: `${output}/mixed-match.png` });
    // Reverse All: a Reverse pickup flips turning (banner + status), and 5 seconds later it flips back by itself with a banner.
    await page.evaluate(() => {
      const main = document.querySelector("main"), key = Object.keys(main).find(k => k.startsWith("__reactFiber$"));
      for (let fiber = main[key]; fiber; fiber = fiber.return) for (let hook = fiber.memoizedState; hook && typeof hook === "object"; hook = hook.next) {
        const w = hook.memoizedState?.current;
        if (w && Array.isArray(w.ships) && w.bullets) { const s = w.ships.find(s => s.alive); w.pickups.push({ id: 9999, kind: "reverse", x: s.x, y: s.y, life: 20 }); return; }
      }
    });
    await expect(page.locator(".arena-status.reversed")).toBeVisible({ timeout: 3000 });
    await expect(page.locator(".arena-status.reversed")).toContainText("flips back in");
    await page.screenshot({ path: `${output}/reverse-on.png` });
    const flippedAt = Date.now();
    await expect(page.locator(".arena-status.reversed")).toBeHidden({ timeout: 8000 });
    const lasted = (Date.now() - flippedAt) / 1000;
    if (lasted < 3 || lasted > 6.2) throw new Error(`Reverse lasted ${lasted.toFixed(1)} s more after the first check, expected the rest of 5 s`);
    if ((await at()).reversed) throw new Error("world.reversed still set");
    // The controller seats can be paused and resumed while keyboard players are in the game.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: "Taking a breather." })).toBeVisible();
    await tap(page, 0, 9);
    await expect(page.locator(".pause-dialog")).toBeHidden();
    await context.close();
  }
  // STICK DRIVE with controllers: the left stick drives, so a centred stick parks the ship and pushing it moves it.
  {
    const { context, page } = await open({ controls: "pads", steering: "drive", powerups: false }, true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (let i = 0; i < 2; i++) await tap(page, i, 0);
    await page.getByRole("button", { name: "NEXT: ARENA" }).click();
    await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
    await expect(page.getByRole("button", { name: /^STICK DRIVE/ })).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: `${output}/mode-step.png` });
    await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
    await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
    // A new match opens with a practice round; skip it.
    await page.getByRole("button", { name: /START MATCH NOW/ }).click();
    await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 8000 });
    await page.waitForTimeout(800);
    const frame = () => page.locator("canvas").evaluate(canvas => canvas.toDataURL());
    // How many pixels differ between two frames (sprites drawn at fractional angles shimmer a little even when still).
    const changed = (a, b) => page.evaluate(async ([a, b]) => {
      const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = src; });
      const [x, y] = await Promise.all([load(a), load(b)]);
      const c = document.createElement("canvas"); c.width = x.width; c.height = x.height; const g = c.getContext("2d");
      g.drawImage(x, 0, 0); const d1 = g.getImageData(0, 0, c.width, c.height).data; g.drawImage(y, 0, 0); const d2 = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0; for (let i = 0; i < d1.length; i += 4) if (Math.abs(d1[i] - d2[i]) + Math.abs(d1[i + 1] - d2[i + 1]) + Math.abs(d1[i + 2] - d2[i + 2]) > 60) n++;
      return n;
    }, [a, b]);
    const parked = await frame(); await page.waitForTimeout(1000);
    const still = await changed(parked, await frame());
    await page.evaluate(() => { window.padAxes(0, 0.9, -0.3); });
    await page.waitForTimeout(600);
    const moved = await changed(parked, await frame());
    if (still > 1500 || moved < Math.max(800, still * 3)) throw new Error(`Stick drive: ${still} px changed while parked, ${moved} after pushing the stick`);
    await page.evaluate(() => { window.pad(0, 7, true); window.pad(0, 1, true); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${output}/stick-drive.png` });
    await context.close();
  }
  // Both-ways steering on touch: three buttons per corner, LEFT · SHOOT · RIGHT, and the keyboard puts SHOOT in the middle too.
  {
    const { context, page } = await open({ steering: "both" });
    await page.getByRole("button", { name: "NEXT: ARENA" }).click();
    await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
    await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
    await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
    // Practice first: everyone flies, then Enter starts the real match.
    await expect(page.locator(".practice-banner")).toBeVisible();
    await expect(page.locator(".corner-0 .control-button")).toHaveCount(3);
    const labels = await page.locator(".corner-0 .control-label").allInnerTexts();
    if (labels.join(",").toUpperCase() !== "LEFT,SHOOT,RIGHT") throw new Error(`Expected LEFT, SHOOT, RIGHT; found ${labels}`);
    await expect(page.locator(".corner-0 kbd")).toHaveText(["Q", "W", "E"]);
    for (const control of await page.locator(".control-button").all()) {
      const box = await control.boundingBox();
      if (box.x < 0 || box.x + box.width > 1194 || box.y + box.height > 834) throw new Error("A touch button is off screen");
    }
    await page.getByRole("button", { name: "Player 1 shoot", exact: true }).tap();
    await page.screenshot({ path: `${output}/three-buttons.png` });
    await page.keyboard.press("Enter");
    await expect(page.locator(".practice-banner")).toHaveCount(0);
    await expect(page.locator(".countdown-overlay")).toContainText("ROUND 1");
    await context.close();
  }
  // Reaching the line: the winner's ship sits on the flag with a WINNER badge, and the only way on is a rematch.
  {
    const { context, page } = await open({ target: 3 });
    await page.getByRole("button", { name: "NEXT: ARENA" }).click();
    await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
    await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
    await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
    // A new match opens with a practice round; skip it.
    await page.getByRole("button", { name: /START MATCH NOW/ }).click();
    for (let round = 0; round < 6; round++) {
      await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 8000 });
      await page.keyboard.down("KeyQ");
      await expect(page.locator(".scoreboard-dialog")).toBeVisible({ timeout: 15000 });
      await page.keyboard.up("KeyQ");
      if (await page.locator(".scoreboard-dialog.match-over").count()) break;
      await page.getByRole("button", { name: /START ROUND/ }).click();
    }
    await expect(page.getByRole("heading", { name: "LIME wins!" })).toBeVisible();
    await expect(page.locator(".scoreboard-dialog .eyebrow")).toContainText("MATCH OVER");
    await expect(page.locator(".race-lane.winner .lane-badge")).toHaveText("WINNER");
    await expect(page.getByRole("button", { name: "REMATCH" })).toBeVisible();
    await expect(page.getByRole("button", { name: /START ROUND/ })).toHaveCount(0);
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${output}/winner.png` });
    await context.close();
  }
  // Computer pilots: one human plus three CPUs. Only the human gets corner buttons; the bots fly and fight on their own.
  {
    const { context, page } = await open({ players: 1, bots: 3, botLevel: "hard", mode: "ship", fixedSpawns: false });
    await expect(page.getByRole("button", { name: /1.*PLAYER.*versus the bots/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Computer pilots: 3" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".cpu-card")).toHaveCount(3);
    await page.waitForTimeout(500);
    if (await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)) throw new Error("Pilots step with CPUs scrolls");
    await page.screenshot({ path: `${output}/cpu-pilots.png` });
    await page.getByRole("button", { name: "NEXT: ARENA" }).click();
    await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
    await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
    await expect(page.getByRole("button", { name: "CPU DIFFICULTY: HARD" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "SHIPS: CREWS" })).toBeDisabled();
    await page.waitForTimeout(500);
    if (await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)) throw new Error("House rules scroll");
    await page.screenshot({ path: `${output}/cpu-rules.png` });
    await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
    // A new match opens with a practice round; skip it.
    await page.getByRole("button", { name: /START MATCH NOW/ }).click();
    await expect(page.locator(".countdown-overlay")).toBeHidden({ timeout: 8000 });
    await expect(page.locator(".control-cluster")).toHaveCount(1);
    await expect(page.locator(".score-card")).toContainText(["LIME", "CPU CORAL", "CPU LILAC", "CPU SKY"]);
    // The bots finish the round among themselves (the human just sits there).
    await expect(page.locator(".scoreboard-dialog")).toBeVisible({ timeout: 60000 });
    const scored = await page.locator(".score-number").evaluateAll(nodes => nodes.reduce((sum, n) => sum + Number(n.textContent), 0));
    if (scored < 1) throw new Error("Bots didn't score");
    await page.screenshot({ path: `${output}/cpu-round.png` });
    await context.close();
  }
  console.log("PASS: Xbox names and View/Menu pause, controllers mixed with keyboard and touch in one match (every ship answers only its own input), Reverse All wearing off after 5 s, STICK DRIVE (centred stick parks, push moves, R2 + ○), computer pilots (one human, three hard CPUs),  controllers join/leave, six on the big map, OPTIONS pause/resume, three-button LEFT · SHOOT · RIGHT corners, match-winner screen with rematch.");
} finally {
  await browser.close();
}
