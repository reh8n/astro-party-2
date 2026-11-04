// Check for 3D controller settings, Xbox pads and the big texts. Two players join: an Xbox pad (stubbed with an Xbox id, so it's
// the admin) and a PS pad. It checks that the TURN/LOOK sliders work from the controller (□, d-pad) and the mouse and are
// still there after a reload; that the Xbox player sees Xbox button names (lobby, help, admin menu, HUD) and switches the view with VIEW;
// and that world banners (REVERSE ALL…) pop in, fade out and never stay, even when the server keeps repeating them (fake snapshots are
// injected into the page). Screenshots go to /private/tmp/astro-party-checks. Needs the web server and a game server nobody is playing on:
//   ASTRO_BASE_URL=http://127.0.0.1:3010 ASTRO_WS=3011 node scripts/check-3d-settings.mjs
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { adminMenu } from "./admin-pad.mjs";

const base = process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000";
const ws = process.env.ASTRO_WS ? `?ws=${process.env.ASTRO_WS}` : "";
const out = process.env.ASTRO_SCREENSHOT_DIR || "/private/tmp/astro-party-checks";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const SLOW = 40000, errors = [];
const fail = message => { throw new Error(message); };
const expect = (condition, message) => { if (!condition) fail(message); };
const watch = (page, label) => {
  page.on("pageerror", e => errors.push(`${label}: ${e.message}`));
  page.on("console", m => { if (m.type() === "error" && !m.text().includes("WebSocket")) errors.push(`${label}: ${m.text()}`); });
};
// A stubbed pad (id decides PlayStation or Xbox) and a spy on the page's WebSocket: it remembers the seat and the latest snapshot,
// and window.__inject(message) feeds the page a made-up message from the server.
const stub = ([id, count]) => {
  const pad = { id, index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: count }, () => ({ pressed: false, touched: false, value: 0 })) };
  window.__pad = pad; navigator.getGamepads = () => [pad, null, null, null];
  const Real = window.WebSocket;
  window.WebSocket = class extends Real {
    constructor(...args) {
      super(...args);
      // Not the dev server's own hot-reload socket.
      if (String(args[0]).includes("_next")) return;
      window.__socket = this;
      this.addEventListener("message", event => { try { const m = JSON.parse(String(event.data)); if (m.t === "snap") window.__snap = m; else if (m.t === "welcome") window.__seat = m.seat; } catch { /* Not ours. */ } });
    }
  };
  window.__inject = message => window.__socket.onmessage({ data: JSON.stringify(message) });
};
const press = (page, button, down) => page.evaluate(([b, d]) => { window.__pad.buttons[b] = { pressed: d, touched: d, value: d ? 1 : 0 }; }, [button, down]);
const tap = async (page, button, hold = 150) => { await press(page, button, true); await page.waitForTimeout(hold); await press(page, button, false); await page.waitForTimeout(200); };
const join = async (name, id, count) => {
  const page = await (await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true })).newPage();
  watch(page, name);
  await page.addInitScript(stub, [id, count]);
  await page.goto(`${base}/3d${ws}`);
  await page.getByLabel("Your name").waitFor({ timeout: SLOW });
  await page.getByLabel("Your name").fill(name);
  await page.locator(".pad-status.ok").waitFor({ timeout: SLOW });
  return page;
};
const sliders = (page, scope = ".lobby-panel") => page.locator(`${scope} .sens-row input[type=range]`).evaluateAll(list => list.map(input => Number(input.value)));
const saved = page => page.evaluate(() => localStorage.getItem("astro3d-sens"));

try {
  const xbox = await join("XBOXER", "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)", 17);
  const ps = await join("PLAYSTATION", "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)", 18);
  await xbox.locator(".admin-note").waitFor({ timeout: SLOW });

  // ---- Xbox labels in the lobby ----
  const lobbyText = await xbox.locator("main").innerText();
  const help = await xbox.locator(".controls-card").innerText();
  expect(/PRESS A WHEN READY/.test(lobbyText), "Xbox lobby should say PRESS A WHEN READY");
  expect(/Hold MENU/.test(lobbyText), "Xbox lobby should say Hold MENU");
  expect(/LB \/ RB/.test(help) && /RT \/ LT/.test(help) && /VIEW/.test(help) && !/TOUCHPAD|L1|R2|✕|△/.test(help), `Xbox help should use Xbox names:\n${help}`);
  const psText = await ps.locator(".controls-card").innerText();
  expect(/L1 \/ R1/.test(psText) && /TOUCHPAD/.test(psText) && /✕/.test(psText) && !/\bLB\b|\bVIEW\b/.test(psText), "PS help should keep PlayStation names");
  console.log("Xbox and PS labels in the lobby are right");

  // ---- Sliders: controller (□, d-pad) ----
  expect((await sliders(ps)).join() === "100,100", "sliders start at 100%");
  await tap(ps, 2);                              // □ opens the settings
  await ps.locator(".sens-row.on", { hasText: "TURN" }).waitFor();
  await tap(ps, 13);                             // d-pad down: LOOK
  await ps.locator(".sens-row.on", { hasText: "LOOK" }).waitFor();
  for (let i = 0; i < 3; i++) await tap(ps, 15); // right x3: 130%
  await tap(ps, 12);                             // up: TURN
  for (let i = 0; i < 2; i++) await tap(ps, 14); // left x2: 80%
  expect((await sliders(ps)).join() === "80,130", `sliders after the controller: ${await sliders(ps)}`);
  expect(JSON.parse(await saved(ps)).turn === 0.8, "saved in localStorage");
  await ps.screenshot({ path: `${out}/3d-settings-lobby.png` });
  // ---- Mouse / touch ----
  await ps.getByLabel("TURN higher").click();
  await ps.getByLabel("LOOK lower").click();
  expect((await sliders(ps)).join() === "90,120", `sliders after the mouse: ${await sliders(ps)}`);
  await ps.reload();
  await ps.locator(".pad-status.ok").waitFor({ timeout: SLOW });
  await ps.waitForFunction(() => document.querySelector(".sens-row input")?.value === "90");
  expect((await sliders(ps)).join() === "90,120", "sliders keep their values after a reload");
  console.log("sensitivity: controller, mouse and reload OK");

  // ---- Start a match (the Xbox player is the admin; both ready with the A / ✕ buttons) ----
  await tap(xbox, 0); await xbox.getByText("READY ✓").waitFor({ timeout: SLOW });
  await tap(ps, 0); await ps.getByText("READY ✓").waitFor({ timeout: SLOW });
  expect(/MENU = not ready/.test(await xbox.locator(".ready-state").innerText()), "Xbox ready text mentions MENU");
  await xbox.evaluate(() => { window.__menuText = ""; });
  await press(xbox, 9, true); await xbox.waitForTimeout(800);
  await xbox.locator(".admin-menu").waitFor();
  const menuText = await xbox.locator(".admin-menu").innerText();
  await press(xbox, 9, false);
  expect(/A pick · B close/.test(menuText), `Xbox admin menu uses A / B:\n${menuText}`);
  await xbox.screenshot({ path: `${out}/3d-xbox-admin-menu.png` });
  await tap(xbox, 1);                            // B closes
  await adminMenu(xbox, "START MATCH");
  await xbox.locator(".countdown").waitFor({ timeout: SLOW });
  await xbox.locator(".countdown").waitFor({ state: "detached", timeout: SLOW });
  console.log("match started");

  // ---- Xbox HUD names and the VIEW button ----
  const view = await xbox.locator(".view-chip").innerText();
  expect(/VIEW switches/.test(view), `Xbox HUD: ${view}`);
  expect(/Y LEVEL/.test(await xbox.locator(".level-chip").first().innerText()), "Xbox HUD says Y LEVEL");
  expect(/RT ▲ · LT ▼/.test(await xbox.locator(".throttle .hint").innerText()), "Xbox HUD throttle hint uses RT/LT");
  await tap(xbox, 8);
  await xbox.locator(".view-chip", { hasText: "HOOD" }).waitFor({ timeout: SLOW });
  await tap(xbox, 11);                           // R3 must not change the view on Xbox
  await xbox.waitForTimeout(200);
  expect(/HOOD/.test(await xbox.locator(".view-chip").innerText()), "R3 doesn't switch the view on Xbox");
  await tap(xbox, 8); await xbox.locator(".view-chip", { hasText: "OUTSIDE" }).waitFor();
  await tap(xbox, 8); await xbox.locator(".view-chip", { hasText: "INSIDE" }).waitFor();
  const psView = await ps.locator(".view-chip").innerText();
  expect(/TOUCHPAD switches/.test(psView), `PS HUD: ${psView}`);
  console.log("Xbox HUD names and the VIEW button OK");

  // ---- Settings while flying: □ opens the panel, the d-pad changes, the target-lock switch stays quiet ----
  await tap(ps, 2);
  await ps.locator(".sens-overlay").waitFor();
  await tap(ps, 13); await tap(ps, 15);
  expect((await sliders(ps, ".sens-overlay")).join() === "90,130", `in-flight sliders: ${await sliders(ps, ".sens-overlay")}`);
  await ps.screenshot({ path: `${out}/3d-settings-flight.png` });
  await tap(ps, 2);
  await ps.locator(".sens-overlay").waitFor({ state: "detached" });
  await ps.getByRole("button", { name: "Open settings" }).click();   // the on-screen button opens it too
  await ps.locator(".sens-overlay").waitFor();
  await ps.getByRole("button", { name: "CLOSE" }).click();
  await ps.locator(".sens-overlay").waitFor({ state: "detached" });
  console.log("settings while flying OK");

  // ---- Big texts: pop in, fade out, never stick ----
  const inject = (page, banner, events = []) => page.evaluate(([b, e]) => window.__inject({ ...window.__snap, banner: b, events: e }), [banner, events]);
  const present = page => page.locator(".world-banner").count();
  const reverse = id => ({ id, text: "REVERSE ALL", color: "#d68cff" });
  // The server keeps repeating one banner (as it used to during a scoreboard): it must still go away.
  const start = Date.now(), repeat = setInterval(() => inject(xbox, reverse(9001)).catch(() => {}), 100);
  await xbox.locator(".world-banner").waitFor({ timeout: 2000 });
  await xbox.waitForTimeout(500);
  await xbox.screenshot({ path: `${out}/3d-banner-world.png` });
  await xbox.waitForFunction(() => !document.querySelector(".world-banner"), null, { timeout: 5000 });
  const shownFor = Date.now() - start;
  clearInterval(repeat);
  expect(shownFor > 1800 && shownFor < 3600, `banner stayed ${shownFor} ms (wanted about 2400)`);
  // Same words, new id: it shows again.
  await inject(xbox, reverse(9002));
  await xbox.locator(".world-banner").waitFor({ timeout: 2000 });
  // A null banner from the server doesn't snap it away mid-animation; it still ends by itself.
  await inject(xbox, null);
  await xbox.waitForTimeout(600);
  expect(await present(xbox) === 1, "a null banner doesn't cut the animation short");
  await xbox.waitForFunction(() => !document.querySelector(".world-banner"), null, { timeout: 5000 });
  // Event banners and the kill feed run out too, and stack under the world banner without covering the middle.
  const seat = await xbox.evaluate(() => window.__seat);
  await inject(xbox, { id: 9003, text: "STICKS RESTORED", color: "#d68cff" }, [
    { type: "eject", target: seat, p: [100, 100, 100] }, { type: "hit", player: 1 - seat, target: 1 - seat, p: [100, 100, 100] },
  ]);
  await xbox.locator(".banner").waitFor({ timeout: 2000 });
  await xbox.waitForTimeout(500);
  await xbox.screenshot({ path: `${out}/3d-banner-stack.png` });
  const boxes = await xbox.evaluate(() => [...document.querySelectorAll(".banner-stack > *")].map(el => { const r = el.getBoundingClientRect(); return [r.top, r.bottom]; }));
  const middle = 820 / 2;
  expect(boxes.length >= 2 && boxes.every(([, bottom]) => bottom < middle - 20), `banners cover the middle of the view: ${JSON.stringify(boxes)}`);
  await xbox.waitForFunction(() => !document.querySelector(".banner") && !document.querySelector(".world-banner") && !document.querySelector(".feed span"), null, { timeout: 9000 });
  console.log(`banners pop in and always go away (world banner shown ${shownFor} ms even while repeated)`);

  await adminMenu(xbox, "RETURN TO LOBBY");
  if (errors.length) fail(`Browser errors:\n${errors.join("\n")}`);
  console.log(`3D settings, Xbox and banner check passed. Screenshots in ${out}`);
} finally {
  await browser.close();
}
