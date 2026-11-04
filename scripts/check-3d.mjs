// End-to-end check for 3D Astro Party: a big screen (watching only) and two players with stubbed PS controllers join;
// the first (the admin) sets up and starts the match from their controller; both fly. Needs the web server and the game server running:
//   npm run dev  (or ASTRO_BASE_URL=http://127.0.0.1:3010 for another port)  and  npm run server3d
//   (or WS_PORT=3011 npm run server3d with ASTRO_WS=3011)
// Screenshots land in /private/tmp/astro-party-checks/.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { adminMenu } from "./admin-pad.mjs";

const base = process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000";
// ASTRO_WS points the pages at another game server port (so a check never joins a party people are playing in).
const ws = process.env.ASTRO_WS ? `?ws=${process.env.ASTRO_WS}` : "";
const output = process.env.ASTRO_SCREENSHOT_DIR || "/private/tmp/astro-party-checks";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
// Headless Chrome uses the Mac GPU (Metal); timeouts stay generous in case it falls back to software rendering.
const SLOW = 40000;
const errors = [];
const watch = (page, label) => {
  page.on("pageerror", error => { errors.push(`${label}: ${error.message}`); console.error(label, "error:", error.message); });
  page.on("console", message => { if (message.type() === "error" && !message.text().includes("WebSocket")) { errors.push(`${label}: ${message.text()}`); console.error(label, "console:", message.text()); } });
};
const stubPad = () => {
  const pad = { id: "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)", index: 0, connected: true, mapping: "standard", timestamp: 0,
    axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })) };
  window.__pad = pad;
  navigator.getGamepads = () => [pad, null, null, null];
};
const press = (page, button, down) => page.evaluate(([b, d]) => { window.__pad.buttons[b] = { pressed: d, touched: d, value: d ? 1 : 0 }; }, [button, down]);
const stick = (page, axes) => page.evaluate(a => { window.__pad.axes = a; }, axes);
const tap = async (page, button) => { await press(page, button, true); await page.waitForTimeout(700); await press(page, button, false); await page.waitForTimeout(300); };

try {
  const screenContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const screen = await screenContext.newPage();
  watch(screen, "screen");
  await screen.goto(`${base}/3d/screen${ws}`);
  await screen.locator(".screen-lobby, .end-match, .board").first().waitFor({ timeout: SLOW });

  const players = [];
  for (const [i, name] of ["ROCKET", "COMET"].entries()) {
    const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
    const page = await context.newPage();
    watch(page, name);
    await page.addInitScript(stubPad);
    await page.goto(`${base}/3d${ws}`);
    await page.getByLabel("Your name").waitFor({ timeout: SLOW });
    await page.getByLabel("Your name").fill(name);
    await page.locator(".pad-status.ok").waitFor({ timeout: SLOW });
    if (i === 0) {
      // The first player is the admin. Clean slate: a match left over from an earlier run goes back to the lobby.
      await page.locator(".admin-note, .countdown, .score-chip").first().waitFor({ timeout: SLOW });
      if (!await screen.locator(".screen-lobby").isVisible()) await adminMenu(page, "RETURN TO LOBBY");
      await screen.getByText("OPEN THIS ON YOUR iPAD").waitFor({ timeout: SLOW });
      // People only: no computer planes for this check.
      await adminMenu(page, "COMPUTER PLANES", { value: 0 });
      await screen.getByLabel("Computer planes: 0").waitFor({ timeout: SLOW });
    }
    await tap(page, 0);
    await page.getByText("READY ✓").waitFor({ timeout: SLOW });
    players.push(page);
    console.log(`player ${i + 1} (${name}) joined and is ready`);
  }
  await screen.getByText("ROCKET", { exact: false }).first().waitFor();
  await screen.screenshot({ path: `${output}/3d-screen-lobby.png` });
  await players[0].screenshot({ path: `${output}/3d-player-lobby.png` });

  // Practice flying in the lobby: throttle up and turn.
  await press(players[0], 7, true); await stick(players[0], [0.6, -0.4, 0, 0]);
  await players[0].waitForTimeout(1200);
  await press(players[0], 7, false); await stick(players[0], [0, 0, 0, 0]);

  await screen.getByText("READY · 2 PLANES").waitFor({ timeout: SLOW });
  await adminMenu(players[0], "START MATCH");
  await players[0].locator(".countdown").waitFor({ timeout: SLOW });
  await players[0].screenshot({ path: `${output}/3d-player-countdown.png` });
  await players[0].locator(".countdown").waitFor({ state: "detached", timeout: SLOW });
  console.log("match started");

  // Fly: both players throttle up and shoot while steering a little.
  for (const [i, page] of players.entries()) { await press(page, 7, true); await press(page, 0, true); await stick(page, [i ? -0.3 : 0.3, 0.1, 0.2, 0]); }
  await players[0].waitForTimeout(4000);
  await players[0].screenshot({ path: `${output}/3d-player-flying.png` });
  await players[1].screenshot({ path: `${output}/3d-player2-flying.png` });
  await screen.screenshot({ path: `${output}/3d-screen-match.png` });
  const hud = await players[0].evaluate(() => ({ speed: !!document.querySelector(".speed-box"), minimap: !!document.querySelector(".minimap"), scores: document.querySelectorAll(".score-chip").length }));
  console.log("hud", hud);
  if (!hud.speed || !hud.minimap || hud.scores !== 2) throw new Error("Cockpit HUD is missing pieces");
  const scores = await screen.locator(".screen-score").count();
  if (scores !== 2) throw new Error(`Big screen shows ${scores} score cards`);
  for (const page of players) { await press(page, 7, false); await press(page, 0, false); await stick(page, [0, 0, 0, 0]); }
  // The touchpad steps the view inside → hood → outside → inside; the HUD shows a speed in km/h.
  for (const expected of ["HOOD", "OUTSIDE", "INSIDE"]) {
    await tap(players[0], 17);
    await players[0].locator(".view-chip", { hasText: expected }).waitFor({ timeout: SLOW });
  }
  if (!/\d+\s*km\/h/.test(await players[0].locator(".speed-box").innerText())) throw new Error("No km/h speed on the HUD");
  console.log("views cycle, speed shows km/h");

  // The admin ends the match from their controller and everyone lands back in the lobby.
  await adminMenu(players[0], "RETURN TO LOBBY");
  await screen.getByText("OPEN THIS ON YOUR iPAD").waitFor({ timeout: SLOW });
  await players[0].getByText("PRESS ✕ WHEN READY").waitFor({ timeout: SLOW });
  console.log("back in the lobby");
  if (errors.length) throw new Error(`Browser errors:\n${errors.join("\n")}`);
  console.log(`3D check passed. Screenshots in ${output}`);
} finally {
  await browser.close();
}
