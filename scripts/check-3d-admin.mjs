// Check for 3D computer planes and the admin controller: the first player (admin) holds OPTIONS for the menu, picks
// 3 super easy CPUs, adds one more (5 planes → Tower City), readies, starts, skips the countdown, flies, moves the match
// to the next map and sends everyone back to the lobby. The big screen only watches. Needs the web server and a game server running;
// ASTRO_BASE_URL and ASTRO_WS pick their ports (e.g. ASTRO_BASE_URL=http://127.0.0.1:3010 ASTRO_WS=3011).
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { adminMenu } from "./admin-pad.mjs";
const out = process.env.ASTRO_SCREENSHOT_DIR || "/private/tmp/astro-party-checks", base = process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000";
const ws = process.env.ASTRO_WS ? `?ws=${process.env.ASTRO_WS}` : "";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const errors = [];
const watch = (page, label) => { page.on("pageerror", e => errors.push(`${label}: ${e.message}`)); page.on("console", m => { if (m.type() === "error" && !m.text().includes("WebSocket")) errors.push(`${label}: ${m.text()}`); }); };
const screen = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); watch(screen, "screen");
await screen.goto(`${base}/3d/screen${ws}`);
await screen.locator(".screen-lobby, .end-match, .board").first().waitFor({ timeout: 30000 });
const page = await (await browser.newContext({ viewport: { width: 1180, height: 820 } })).newPage(); watch(page, "player");
await page.addInitScript(() => {
  const pad = { id: "DualSense", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })) };
  window.__pad = pad; navigator.getGamepads = () => [pad, null, null, null];
});
const press = (b, d) => page.evaluate(([b, d]) => { window.__pad.buttons[b] = { pressed: d, touched: d, value: d ? 1 : 0 }; }, [b, d]);
const tap = async (b, hold = 120) => { await press(b, true); await page.waitForTimeout(hold); await press(b, false); await page.waitForTimeout(200); };
await page.goto(`${base}/3d${ws}`);
await page.getByLabel("Your name").fill("BOSS");
await page.locator(".admin-note, .countdown, .score-chip").first().waitFor();
if (!await screen.locator(".screen-lobby").isVisible()) await adminMenu(page, "RETURN TO LOBBY");
await page.locator(".admin-note").waitFor();
await adminMenu(page, "COMPUTER PLANES", { value: 3 });
await adminMenu(page, "CPU LEVEL", { value: "SUPER EASY" });
await screen.getByText("COMPUTER · SUPER EASY").first().waitFor();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/3d-cpu-lobby-player.png` });
// Hold OPTIONS: admin menu.
await tap(9, 800);
await page.locator(".admin-menu").waitFor();
await page.screenshot({ path: `${out}/3d-admin-menu.png` });
// Down to COMPUTER PLANES (row 5) and add one: 5 planes → Tower City.
for (let i = 0; i < 4; i++) await tap(13);
await tap(15);
await screen.getByText("TOWER CITY", { exact: false }).first().waitFor();
await page.waitForFunction(() => document.querySelector(".admin-item.on b")?.textContent === "COMPUTER PLANES");
console.log("menu row:", await page.locator(".admin-item.on").innerText());
await tap(1); // ○ closes
await page.locator(".admin-menu").waitFor({ state: "detached" });
await tap(0); // ✕ ready
await page.getByText("READY ✓").waitFor();
await page.waitForTimeout(500);
await screen.screenshot({ path: `${out}/3d-cpu-lobby-screen.png` });
// Admin starts from the controller.
await tap(9, 800); await page.locator(".admin-menu").waitFor(); await tap(0);
await page.locator(".countdown").waitFor();
console.log("map:", await screen.evaluate(() => document.querySelector(".screen-round")?.textContent));
// Skip the countdown.
await tap(9, 800); await page.locator(".admin-menu").waitFor(); await tap(0);
await page.locator(".countdown").waitFor({ state: "detached", timeout: 3000 });
console.log("countdown skipped");
await press(7, true); await page.waitForTimeout(3500); await press(7, false);
await page.screenshot({ path: `${out}/3d-cpu-flying.png` });
await screen.screenshot({ path: `${out}/3d-cpu-screen-match.png` });
// Next map: down once to NEXT MAP.
await tap(9, 800); await page.locator(".admin-menu").waitFor(); await tap(13); await tap(0);
await page.locator(".countdown").waitFor();
console.log("after next map:", await page.locator(".admin-menu").count(), "menus open");
await page.waitForTimeout(3500);
await page.screenshot({ path: `${out}/3d-cpu-nextmap.png` });
// Return to lobby.
await tap(9, 800); await page.locator(".admin-menu").waitFor(); await tap(13); await tap(13); await tap(0);
await screen.getByText("OPEN THIS ON YOUR iPAD").waitFor({ timeout: 10000 });
await browser.close();
if (errors.length) throw new Error(`Browser errors:\n${errors.join("\n")}`);
console.log("3D CPU + admin check passed.");
