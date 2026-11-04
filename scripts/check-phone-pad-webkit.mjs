// The 3D phone-controller flow with Safari's engine on the iPad side: a WebKit iPad host (/3d) and a WebKit iPhone phone (/pad),
// plus an Android-style phone (Chrome, real CDP multi-touch) against the same WebKit iPad. Proves each hop end to end: the phone's
// fingers → game server → host → listGamepads() → the plane (throttle rises with R2, the stick turns the ship, ✕ readies, VIEW
// switches the camera), also when a real controller with a stuck button is connected too, and that the controller tester shows it.
// WebKit can't send CDP touches, so the iPhone is driven with a real touchscreen tap (✕) and touch-type pointer events dispatched on the
// buttons and the stick (pointerType "touch", moving finger), which is what iOS's pointer-event stream looks like to the page.
// Needs the servers on private ports (see check-phone-pad.mjs):
//   PLAYWRIGHT_BROWSERS_PATH=/private/tmp/astro-party-browsers ASTRO_BASE_URL=http://127.0.0.1:3010 ASTRO_WS=3011 node scripts/check-phone-pad-webkit.mjs
// Screenshots land in /private/tmp/astro-party-checks/phone-webkit.
import { chromium, devices, webkit } from "playwright";
import { mkdir } from "node:fs/promises";

const base = process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000";
const wsPort = process.env.ASTRO_WS || "";
const output = `${process.env.ASTRO_SCREENSHOT_DIR || "/private/tmp/astro-party-checks"}/phone-webkit`;
await mkdir(output, { recursive: true });
const safari = await webkit.launch();
const chrome = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const SLOW = 40000, errors = [];
const expect = (condition, message) => { if (!condition) throw new Error(message); };
const watch = (page, label) => {
  page.on("pageerror", error => errors.push(`${label}: ${error.message}`));
  page.on("console", message => { if (message.type() === "error" && !/WebSocket|Failed to load resource/.test(message.text())) errors.push(`${label}: ${message.text()}`); });
};
const spy = () => {
  const Real = window.WebSocket;
  window.WebSocket = class extends Real {
    constructor(...args) {
      super(...args);
      if (String(args[0]).includes("_next")) return;
      this.addEventListener("message", event => { try { const m = JSON.parse(String(event.data)); if (m.t === "snap") window.__snap = m; else if (m.t === "welcome") window.__seat = m.seat; } catch { /* Not ours. */ } });
    }
  };
};
// A real DualShock 4 as Safari reports it (17 buttons, standard mapping), connected but resting; stuck: button 16 (HOME) reads as held.
const ds4 = stuck => {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: stuck && i === 16, touched: false, value: stuck && i === 16 ? 1 : 0 }));
  navigator.getGamepads = () => [{ id: "DUALSHOCK 4 Wireless Controller Extended Gamepad", index: 0, connected: true, mapping: "standard", timestamp: 1, axes: [0, 0, 0, 0], buttons }, null, null, null];
};
const shipQuat = page => page.evaluate(() => { const s = window.__snap?.ships.find(ship => ship.id === window.__seat); return s ? s.q : null; });
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Touch pointer events dispatched like a finger would: down on an element, moves and up go to the element the finger started on.
const finger = page => ({
  async send(selector, type, id, dx = 0, dy = 0, at = [0.5, 0.5]) {
    await page.evaluate(([selector, type, id, dx, dy, at]) => {
      const w = window; w.__fingers ||= {};
      const el = type === "pointerdown" ? document.querySelector(selector) : w.__fingers[id];
      const r = el.getBoundingClientRect(), x = r.left + r.width * at[0], y = r.top + r.height * at[1];
      if (type === "pointerdown") { w.__fingers[id] = el; w.__start = w.__start || {}; w.__start[id] = [x, y]; }
      const [sx, sy] = w.__start[id];
      const px = type === "pointerdown" ? x : sx + dx, py = type === "pointerdown" ? y : sy + dy;
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: "touch", isPrimary: id === 1, clientX: px, clientY: py, buttons: type === "pointerup" ? 0 : 1 }));
    }, [selector, type, id, dx, dy, at]);
  },
  down(selector, id, at) { return this.send(selector, "pointerdown", id, 0, 0, at); },
  move(id, dx, dy) { return this.send(null, "pointermove", id, dx, dy); },
  up(id) { return this.send(null, "pointerup", id); },
});
const centre = async (page, selector) => { const box = await page.locator(selector).boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };

// A host page (WebKit iPad) with the QR code open; returns its room code.
async function openHost(label, { withPad = null } = {}) {
  const context = await safari.newContext({ ...devices["iPad (gen 7) landscape"] });
  const host = await context.newPage();
  watch(host, label);
  await host.addInitScript(spy);
  if (withPad !== null) await host.addInitScript(ds4, withPad);
  await host.goto(`${base}/3d${wsPort ? `?ws=${wsPort}` : ""}`);
  await host.getByLabel("Your name").waitFor({ timeout: SLOW });
  await host.getByRole("button", { name: /USE PHONE AS CONTROLLER/ }).click();
  await host.locator(".phone-qr svg").waitFor({ timeout: SLOW });
  return { context, host, code: (await host.locator(".phone-code").innerText()).trim() };
}
const throttle = async host => Number.parseInt(await host.locator(".throttle strong").innerText(), 10);
const phoneUrl = code => `${base}/pad?code=${code}${wsPort ? `&ws=${wsPort}` : ""}`;

// The whole flight check, given a way to hold R2, tap ✕ / VIEW, and push the stick (differs per phone type).
async function fly(label, host, phone) {
  await phone.paired();
  await host.locator(".phone-card").waitFor({ state: "detached", timeout: SLOW });
  await host.locator(".pad-status.ok").waitFor({ timeout: SLOW });
  console.log(`[${label}] paired; cockpit says: ${(await host.locator(".pad-status.ok").innerText()).replace(/\n/g, " ")}`);
  // The pad list is what Controls reads: a phone is in it with 18 buttons.
  const listed = await host.evaluate(() => [...navigator.getGamepads()].filter(Boolean).map(p => `${p.index}:${p.id}`));
  console.log(`[${label}] navigator.getGamepads(): ${listed.join(" | ") || "nothing (the page reads phones through listGamepads)"}`);
  await phone.tap("cross");
  await host.getByText("READY ✓").waitFor({ timeout: SLOW });
  console.log(`[${label}] ✕ readied the player`);
  const before = await throttle(host), q0 = await shipQuat(host);
  await phone.hold("r2", 3);
  await phone.stick(70, -45);
  await host.waitForTimeout(1600);
  const after = await throttle(host), q1 = await shipQuat(host);
  await host.screenshot({ path: `${output}/${label}-flying.png` });
  await phone.page.screenshot({ path: `${output}/${label}-phone-holding.png` });
  console.log(`[${label}] throttle ${before}% → ${after}%, ship turned ${dist(q0, q1).toFixed(3)}`);
  expect(after >= before + 20 || after >= 95, `${label}: R2 should raise the throttle (${before}% → ${after}%)`);
  expect(q0 && q1 && dist(q0, q1) > 0.05, `${label}: the stick should move the ship`);
  // The stick keeps following a moving finger: push the other way and the ship's heading keeps changing.
  await phone.moveStick(-70, 45);
  const q2 = await shipQuat(host); await host.waitForTimeout(900); const q3 = await shipQuat(host);
  expect(q2 && q3 && dist(q2, q3) > 0.02, `${label}: the ship should keep turning while the finger moves`);
  await phone.release(3); await phone.liftStick();
  await phone.tap("view");
  await host.locator(".view-chip", { hasText: "HOOD" }).waitFor({ timeout: SLOW });
  console.log(`[${label}] VIEW switched the camera`);
}

try {
  // ============ WebKit iPhone → WebKit iPad ============
  for (const [label, pad] of [["iphone", null], ["iphone-with-stuck-ds4", true]]) {
    const { context, host, code } = await openHost(`host ${label}`, { withPad: pad });
    const pc = await safari.newContext({ ...devices["iPhone 13 landscape"] });
    const page = await pc.newPage();
    watch(page, `phone ${label}`);
    await page.goto(phoneUrl(code));
    const f = finger(page);
    const phone = {
      page,
      paired: () => page.locator(".pp-status.ok").waitFor({ timeout: SLOW }),
      // A real touchscreen tap (a few ms long: the host must still see it).
      async tap(name) { await page.touchscreen.tap(...await centre(page, `[data-button=${name}]`)); await sleep(250); },
      hold: (name, id) => f.down(`[data-button=${name}]`, id),
      release: id => f.up(id),
      async stick(dx, dy) { await f.down(".pp-stick", 2, [0.4, 0.5]); for (let i = 1; i <= 5; i++) await f.move(2, dx * i / 5, dy * i / 5); },
      moveStick: async (dx, dy) => { for (let i = 1; i <= 5; i++) await f.move(2, dx * i / 5, dy * i / 5); await sleep(100); },
      liftStick: () => f.up(2),
    };
    await page.locator(".pp-status.ok").waitFor({ timeout: SLOW });
    await fly(label, host, phone);
    // The knob followed the finger on the phone.
    await phone.stick(30, 0);
    const knob = await page.locator(".pp-knob").evaluate(el => getComputedStyle(el).transform);
    expect(knob && knob !== "none", "the stick knob should follow the finger");
    await phone.liftStick();
    if (pad === null) {
      // The controller tester lists the phone, with R2 lit while it is held.
      await host.getByRole("button", { name: /PHONE CONNECTED|USE PHONE/ }).waitFor({ timeout: SLOW }).catch(() => {});
      await host.getByRole("button", { name: /CONTROLLER TEST/ }).click();
      await host.locator(".pt-pad").first().waitFor({ timeout: SLOW });
      await phone.hold("r2", 7);
      await host.locator('.pt-btn[data-index="7"].on').waitFor({ timeout: SLOW });
      await f.down(".pp-stick", 8, [0.4, 0.5]); await f.move(8, 60, 0);
      await host.waitForTimeout(300);
      const text = await host.locator(".pt-pad").first().innerText();
      expect(/Phone controller/.test(text) && /18 buttons/.test(text) && /4 axes/.test(text), `tester should describe the phone pad: ${text.slice(0, 120)}`);
      expect(Number(await host.locator('.pt-axis[data-axis="0"] i').innerText()) > 0.5, "tester axis 0 should show the stick");
      await host.screenshot({ path: `${output}/tester-phone-ipad.png` });
      await phone.release(7); await f.up(8);
      console.log("[iphone] controller tester shows the phone: R2 lit, stick axis moving");
    }
    await pc.close(); await context.close();
  }

  // ============ Android phone (Chrome, real CDP touches) → WebKit iPad ============
  {
    const { context, host, code } = await openHost("host android");
    const pc = await chrome.newContext({ ...devices["Pixel 7 landscape"] });
    const page = await pc.newPage();
    watch(page, "android phone");
    await page.goto(phoneUrl(code));
    const cdp = await pc.newCDPSession(page), active = new Map();
    const dispatch = type => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [...active.values()] });
    const down = async (id, x, y) => { active.set(id, { x, y, id }); await dispatch("touchStart"); };
    const move = async (id, x, y) => { active.set(id, { x, y, id }); await dispatch("touchMove"); };
    const up = async id => { const point = active.get(id); active.delete(id); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: point ? [point] : [] }); };
    let stickFrom = null;
    const phone = {
      page,
      paired: () => page.locator(".pp-status.ok").waitFor({ timeout: SLOW }),
      async tap(name) { const [x, y] = await centre(page, `[data-button=${name}]`); await down(9, x, y); await sleep(220); await up(9); await sleep(150); },
      async hold(name, id) { const [x, y] = await centre(page, `[data-button=${name}]`); await down(id, x, y); },
      release: id => up(id),
      async stick(dx, dy) { const box = await page.locator(".pp-stick").boundingBox(); stickFrom = [box.x + box.width * 0.4, box.y + box.height * 0.5]; await down(2, ...stickFrom); await move(2, stickFrom[0] + dx, stickFrom[1] + dy); },
      moveStick: async (dx, dy) => { await move(2, stickFrom[0] + dx, stickFrom[1] + dy); await sleep(100); },
      liftStick: () => up(2),
    };
    await fly("android", host, phone);
    await pc.close(); await context.close();
  }
  expect(!errors.length, `page errors:\n${errors.join("\n")}`);
  console.log("phone controller (WebKit iPad host) check passed");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await safari.close(); await chrome.close();
}
