// End-to-end check for phone controllers (a phone scans a QR on the iPad/laptop and becomes its gamepad). Real touches on a
// mobile-sized phone page (Chrome DevTools touch events, so holds and several fingers work), against the real game server.
//   3D: /3d → "USE PHONE AS CONTROLLER" → QR panel with a code → the phone opens /pad?code=… → the panel closes by itself,
//       ✕ readies the player, R2 raises the throttle, the stick flies the ship, VIEW switches the camera, a second phone is
//       refused, the host disconnects the phone, a host reload brings the phone back by itself.
//   classic: / → CONTROLLERS → ADD PHONE CONTROLLER → two phones join seats with ✕ → a match where each phone turns and shoots its own
//       ship → a phone dropping out pauses it; and without a game server the panel says what to run.
// Needs the web server and a game server nobody is playing on (private ports), e.g.
//   WS_PORT=3011 WEB_PORT=3010 node --import tsx src/server3d/main.ts &  npx next dev --port 3010 &
//   ASTRO_BASE_URL=http://127.0.0.1:3010 ASTRO_WS=3011 node scripts/check-phone-pad.mjs
// Screenshots land in /private/tmp/astro-party-checks/phone.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const base = process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000";
const wsPort = process.env.ASTRO_WS || "";
const ws = wsPort ? `?ws=${wsPort}` : "";
const output = `${process.env.ASTRO_SCREENSHOT_DIR || "/private/tmp/astro-party-checks"}/phone`;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const SLOW = 40000, errors = [];
const fail = message => { throw new Error(message); };
const expect = (condition, message) => { if (!condition) fail(message); };
const watch = (page, label) => {
  page.on("pageerror", error => errors.push(`${label}: ${error.message}`));
  page.on("console", message => { if (message.type() === "error" && !/WebSocket|Failed to load resource/.test(message.text())) errors.push(`${label}: ${message.text()}`); });
};

// A host page: no real controller at all (the phone has to be the only one). It keeps the latest snapshot and the seat.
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
const shipQuat = page => page.evaluate(() => { const s = window.__snap?.ships.find(ship => ship.id === window.__seat); return s ? s.q : null; });
const quatDistance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

// A phone: a mobile-sized landscape context that opens /pad and touches it with real multi-touch events.
async function phone(label, url, { width = 844, height = 390 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  watch(page, label);
  const cdp = await context.newCDPSession(page), active = new Map();
  const dispatch = type => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [...active.values()] });
  const centre = async selector => { const box = await page.locator(selector).boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  const api = {
    page, context,
    async open() { await page.goto(url); },
    async down(id, x, y) { active.set(id, { x, y, id }); await dispatch("touchStart"); },
    async move(id, x, y) { active.set(id, { x, y, id }); await dispatch("touchMove"); },
    // CDP wants only the released finger in a touchEnd.
    async up(id) { const point = active.get(id); active.delete(id); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: point ? [point] : [] }); },
    // Touch a named button (data-button) and keep the finger on it until release().
    async hold(name, id = 1) { const c = await centre(`[data-button=${name}]`); await api.down(id, c.x, c.y); },
    async release(id = 1) { await api.up(id); },
    async tap(name, ms = 220) { await api.hold(name, 9); await page.waitForTimeout(ms); await api.release(9); await page.waitForTimeout(150); },
    // The left stick: put a thumb down and push it (dx, dy pixels).
    async stick(dx, dy, id = 2) { const box = await page.locator(".pp-stick").boundingBox(); const x = box.x + box.width * 0.4, y = box.y + box.height * 0.5; await api.down(id, x, y); await api.move(id, x + dx, y + dy); },
    async paired() { await page.locator(".pp-status.ok").waitFor({ timeout: SLOW }); },
  };
  return api;
}
const codeOf = async page => (await page.locator(".phone-code").innerText()).trim();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

try {
  // ============ 3D ============
  {
    const hostContext = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
    const host = await hostContext.newPage();
    watch(host, "3d host");
    await host.addInitScript(spy);
    await host.goto(`${base}/3d${ws}`);
    await host.getByLabel("Your name").waitFor({ timeout: SLOW });
    await host.getByLabel("Your name").fill("PHONEY");
    expect(await host.locator(".pad-status.ok").count() === 0, "3D host shouldn't have a controller yet");
    // Let the practice room settle (a match left over by an earlier run isn't our business: this is the lobby only).
    await host.getByRole("button", { name: /USE PHONE AS CONTROLLER/ }).click();
    await host.locator(".phone-qr svg").waitFor({ timeout: SLOW });
    const code = await codeOf(host), shownUrl = (await host.locator(".phone-url").innerText()).trim();
    console.log(`3D room code ${code}, QR address ${shownUrl}`);
    expect(/^[A-HJKMNP-Z2-9]{6}$/.test(code), `odd code ${code}`);
    expect(/^http:\/\/[\d.]+:\d+\/pad\?code=/.test(shownUrl) && shownUrl.includes(`code=${code}`), `QR address ${shownUrl}`);
    if (wsPort) expect(shownUrl.endsWith(`&ws=${wsPort}`), `QR address should carry ws=${wsPort}: ${shownUrl}`);
    await host.screenshot({ path: `${output}/3d-host-qr-panel.png` });

    const phone1 = await phone("3d phone", `${base}/pad?code=${code}${wsPort ? `&ws=${wsPort}` : ""}`);
    await phone1.open();
    await phone1.paired();
    await phone1.page.screenshot({ path: `${output}/phone-3d-paired.png` });
    expect((await phone1.page.locator(".pp-cross small").innerText()) === "SHOOT", "3D label on ✕ should be SHOOT");
    // The panel closes by itself and the cockpit sees a controller.
    await host.locator(".phone-card").waitFor({ state: "detached", timeout: SLOW });
    await host.locator(".pad-status.ok").waitFor({ timeout: SLOW });
    expect((await host.locator(".pad-status.ok").innerText()).includes("Phone controller"), "cockpit should name the phone controller");
    expect(await host.getByRole("button", { name: /PHONE CONNECTED/ }).count() === 1, "lobby should show PHONE CONNECTED");
    console.log("phone paired; panel closed itself; cockpit shows the controller");

    // ✕ readies up.
    await phone1.tap("cross");
    await host.getByText("READY ✓").waitFor({ timeout: SLOW });
    console.log("✕ on the phone readied the player");

    // R2 held: the throttle climbs; the stick rolls the ship.
    const throttle = async () => Number.parseInt(await host.locator(".throttle strong").innerText(), 10);
    const before = await throttle(), q0 = await shipQuat(host);
    await phone1.hold("r2", 3);
    await phone1.stick(60, -40);
    await host.waitForTimeout(1600);
    const after = await throttle(), q1 = await shipQuat(host);
    await host.screenshot({ path: `${output}/3d-host-flying-with-phone.png` });
    await phone1.page.screenshot({ path: `${output}/phone-3d-holding.png` });
    await phone1.release(3); await phone1.up(2);
    console.log(`throttle ${before}% → ${after}%, ship turned ${quatDistance(q0, q1).toFixed(3)}`);
    expect(after >= before + 20 || after >= 95, `R2 should raise the throttle (${before}% → ${after}%)`);
    expect(q0 && q1 && quatDistance(q0, q1) > 0.05, "the stick should move the ship");
    // A phone that stops sending counts as buttons let go: let go of everything and the throttle stays (it's a latch), but VIEW works.
    await phone1.tap("view");
    await host.locator(".view-chip", { hasText: "HOOD" }).waitFor({ timeout: SLOW });
    await host.getByText("VIEW · HOOD").waitFor();
    console.log("VIEW switched the camera (and the HUD calls it VIEW)");
    expect((await host.locator(".view-chip small").innerText()).includes("VIEW switches"), "HUD should name the phone's VIEW button");

    // A second phone: already paired.
    const phone2 = await phone("3d phone 2", `${base}/pad?code=${code}${wsPort ? `&ws=${wsPort}` : ""}`);
    await phone2.open();
    await phone2.page.getByRole("heading", { name: "ALREADY PAIRED" }).waitFor({ timeout: SLOW });
    await phone2.page.screenshot({ path: `${output}/phone-already-paired.png` });
    await phone2.context.close();
    // A wrong code, and portrait.
    const wrong = await phone("wrong code", `${base}/pad?code=ZZZZZZ${wsPort ? `&ws=${wsPort}` : ""}`);
    await wrong.open();
    await wrong.page.getByRole("heading", { name: "CODE NOT FOUND" }).waitFor({ timeout: SLOW });
    await wrong.page.screenshot({ path: `${output}/phone-code-not-found.png` });
    await wrong.context.close();
    const upright = await phone("portrait", `${base}/pad?code=${code}${wsPort ? `&ws=${wsPort}` : ""}`, { width: 390, height: 844 });
    await upright.open();
    await upright.page.locator(".pp-rotate").waitFor({ state: "visible", timeout: SLOW });
    expect((await upright.page.locator(".pp-rotate").innerText()).includes("TURN YOUR PHONE SIDEWAYS"), "portrait should ask to turn the phone");
    await upright.page.screenshot({ path: `${output}/phone-portrait.png` });
    await upright.context.close();
    console.log("second phone refused, wrong code and portrait handled");

    // A host reload: the phone comes back by itself (the host keeps its code for this tab).
    await host.reload();
    await host.getByLabel("Your name").waitFor({ timeout: SLOW });
    await phone1.paired();
    await host.locator(".pad-status.ok").waitFor({ timeout: SLOW });
    console.log("after a host reload the phone re-paired by itself");

    // The host disconnects the phone.
    await host.getByRole("button", { name: /PHONE CONNECTED/ }).click();
    await host.getByRole("heading", { name: "PHONE CONNECTED" }).waitFor({ timeout: SLOW });
    await host.screenshot({ path: `${output}/3d-host-phone-connected-panel.png` });
    await host.getByRole("button", { name: "DISCONNECT PHONE" }).click();
    await phone1.page.getByRole("heading", { name: "DISCONNECTED" }).waitFor({ timeout: SLOW });
    await phone1.page.screenshot({ path: `${output}/phone-disconnected.png` });
    await host.getByRole("heading", { name: "SCAN WITH YOUR PHONE" }).waitFor({ timeout: SLOW });
    await host.locator(".pad-status:not(.ok)").waitFor({ timeout: SLOW });
    console.log("host disconnected the phone: phone says so, cockpit lost the controller, QR is back");
    await host.getByRole("button", { name: "CLOSE", exact: true }).click();
    await hostContext.close(); await phone1.context.close();
  }

  // ============ classic ============
  {
    const setup = { players: 2, bots: 0, mapId: "switchyard", mode: "ship", crews: false, target: 5, powerups: false, startShield: false, fixedSpawns: true, chaos: "none", classes: Array(6).fill("classic"), speed: 1, pushups: 0, controls: "pads", keys: 0, steering: "one", steroids: false };
    const openClassic = async (query = "") => {
      const context = await browser.newContext({ viewport: { width: 1194, height: 834 }, hasTouch: true });
      const page = await context.newPage();
      watch(page, "classic host");
      await page.goto(`${base}/${query}`, { waitUntil: "networkidle" });
      await page.evaluate(value => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("astro-party-setup", JSON.stringify(value)); }, setup);
      await page.reload({ waitUntil: "networkidle" });
      await page.getByRole("button", { name: "TAP TO START" }).click();
      return { context, page };
    };

    // No game server (classic opened without npm run party): a plain message, and classic itself still works.
    {
      const { context, page } = await openClassic("?ws=3998");
      await page.getByRole("button", { name: "ADD PHONE CONTROLLER" }).click();
      await page.getByText("NO GAME SERVER").waitFor({ timeout: SLOW });
      expect((await page.locator(".phone-note").innerText()).includes("npm run party"), "should say what to run");
      expect((await page.locator(".phone-note").innerText()).includes("same Wi-Fi"), "should say same Wi-Fi");
      await page.screenshot({ path: `${output}/classic-no-server.png` });
      await page.getByRole("button", { name: "CLOSE" }).click();
      await page.getByRole("button", { name: "Computer pilots: 2" }).click();
      expect(await page.locator(".hangar-card").count() === 2, "offline classic setup should still work");
      await context.close();
      console.log("classic without a game server: plain message, setup still works");
    }

    const { context, page } = await openClassic(ws);
    await page.getByRole("button", { name: "ADD PHONE CONTROLLER" }).click();
    await page.locator(".phone-qr svg").waitFor({ timeout: SLOW });
    const code = await codeOf(page);
    await page.screenshot({ path: `${output}/classic-qr-panel.png` });
    const padUrl = `${base}/pad?code=${code}${wsPort ? `&ws=${wsPort}` : ""}`;
    const phoneA = await phone("classic phone A", padUrl), phoneB = await phone("classic phone B", padUrl);
    await phoneA.open(); await phoneA.paired();
    await phoneB.open(); await phoneB.paired();
    await phoneA.page.screenshot({ path: `${output}/phone-classic-paired.png` });
    expect((await phoneA.page.locator(".pp-cross small").innerText()) === "SHOOT" && (await phoneA.page.locator(".pp-r1 small").innerText()) === "TURN ▶", "classic labels");
    await page.getByRole("heading", { name: "2 PHONES CONNECTED" }).waitFor({ timeout: SLOW });
    await page.screenshot({ path: `${output}/classic-panel-two-phones.png` });
    await page.getByRole("button", { name: "DONE" }).click();
    expect(await page.locator(".pad-slot.joined").count() === 0, "phones shouldn't take seats until ✕");
    await phoneA.tap("cross"); await phoneB.tap("cross");
    await page.waitForFunction(() => document.querySelectorAll(".pad-slot.joined").length === 2, null, { timeout: SLOW });
    expect((await page.locator(".pad-slot.joined").first().innerText()).includes("PHONE"), "seat should say PHONE");
    if (await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)) fail("classic pilots step scrolls with phones");
    await page.screenshot({ path: `${output}/classic-pilots-two-phones.png` });
    console.log("two phones took seats with ✕");

    await page.getByRole("button", { name: "NEXT: ARENA" }).click();
    await page.getByRole("button", { name: "NEXT: GAME MODE" }).click();
    await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click();
    await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
    await page.getByRole("button", { name: /START MATCH NOW/ }).click();
    await page.locator(".countdown-overlay").waitFor({ state: "hidden", timeout: 15000 });
    await page.waitForTimeout(500);
    // The running match, read through React's fiber (the page keeps it in a ref).
    const world = () => page.evaluate(() => {
      const main = document.querySelector("main"), key = Object.keys(main).find(k => k.startsWith("__reactFiber$"));
      for (let fiber = main[key]; fiber; fiber = fiber.return) for (let hook = fiber.memoizedState; hook && typeof hook === "object"; hook = hook.next) {
        const w = hook.memoizedState?.current;
        if (w && Array.isArray(w.ships) && w.bullets) return { ships: w.ships.map(s => ({ angle: s.angle })), bullets: [...new Set(w.bullets.map(b => b.owner))] };
      }
      return null;
    });
    const turned = (a, b, i) => Math.abs(Math.atan2(Math.sin(b.ships[i].angle - a.ships[i].angle), Math.cos(b.ships[i].angle - a.ships[i].angle)));
    const w0 = await world();
    await phoneA.hold("r1"); await sleep(700);
    const w1 = await world();
    await phoneA.release();
    console.log(`phone A held R1: ship 0 turned ${turned(w0, w1, 0).toFixed(2)} rad, ship 1 ${turned(w0, w1, 1).toFixed(2)} rad`);
    expect(turned(w0, w1, 0) > 0.4, "R1 on phone A should turn ship 0");
    expect(turned(w0, w1, 1) < 0.1, "phone A shouldn't turn ship 1");
    await phoneB.hold("cross", 1); await sleep(450);
    const w2 = await world();
    await page.screenshot({ path: `${output}/classic-match-two-phones.png` });
    await phoneB.release(1);
    console.log(`phone B held ✕: bullets from ships ${JSON.stringify(w2.bullets)}`);
    expect(w2.bullets.includes(1) && !w2.bullets.includes(0), "✕ on phone B should shoot ship 1 only");
    await phoneA.hold("cross", 1); await sleep(450);
    const w3 = await world();
    await phoneA.release(1);
    expect(w3.bullets.includes(0), "✕ on phone A should shoot ship 0");

    // A phone dropping out pauses the match, like a controller unplugging.
    await phoneB.context.close();
    await page.locator(".pause-dialog").waitFor({ timeout: SLOW });
    console.log("a phone dropping out paused the match");
    await context.close(); await phoneA.context.close();
  }

  if (errors.length) fail(`Browser errors:\n${errors.join("\n")}`);
  console.log(`PASS: phone controllers in 3D and classic. Screenshots in ${output}`);
} finally {
  await browser.close();
}
