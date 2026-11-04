// Check for the 3D target lock: a browser player (stubbed PS controller) and a scripted plane that parks in front of them,
// facing them, in the practice lobby. Both locks should fill (brackets + LOCKED on the player's screen, and the
// "LOCKED ON" warning from the scripted plane's lock), and the D-pad should switch target.
// Run with tsx (it borrows the game's vector maths): node --import tsx scripts/check-3d-lock.mjs
// ASTRO_BASE_URL and ASTRO_WS pick the ports (use a game server nobody is playing on).
import { chromium } from "playwright";
import WebSocket from "ws";
import { mkdir } from "node:fs/promises";
import { addScaled, distance, forwardOf, normalize, quatLook, sub } from "../src/game3d/vec.ts";

const base = process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000", wsPort = process.env.ASTRO_WS || "3001";
const ws = process.env.ASTRO_WS ? `?ws=${wsPort}` : "";
const out = process.env.ASTRO_SCREENSHOT_DIR || "/private/tmp/astro-party-checks";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const errors = [];
const fail = message => { throw new Error(message); };
try {
  const page = await (await browser.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {
    const pad = { id: "DualSense", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })) };
    window.__pad = pad; navigator.getGamepads = () => [pad, null, null, null];
  });
  const press = (b, d) => page.evaluate(([b, d]) => { window.__pad.buttons[b] = { pressed: d, touched: d, value: d ? 1 : 0 }; }, [b, d]);
  await page.goto(`${base}/3d${ws}`);
  await page.getByLabel("Your name").fill("ACE");
  await page.locator(".pad-status.ok").waitFor({ timeout: 30000 });
  // Throttle all the way down so the player sits still.
  await press(6, true); await page.waitForTimeout(2500); await press(6, false);

  // The scripted plane.
  const dummy = new WebSocket(`ws://127.0.0.1:${wsPort}`);
  let seat = null, snap = null;
  dummy.on("message", data => { const m = JSON.parse(String(data)); if (m.t === "welcome") seat = m.seat; if (m.t === "snap") snap = m; });
  await new Promise(resolve => dummy.on("open", resolve));
  dummy.send(JSON.stringify({ t: "hello", role: "player" }));
  dummy.send(JSON.stringify({ t: "name", name: "DUMMY" }));
  const player = () => snap?.ships.find(s => s.id !== seat && s.a);
  const self = () => snap?.ships.find(s => s.id === seat);
  await page.waitForFunction(() => true);
  for (let i = 0; i < 100 && !(player() && self()); i++) await new Promise(r => setTimeout(r, 50));
  if (!player() || !self()) fail("no ships in the lobby");
  // Fly (in steps the server accepts) to a spot 450 ahead of the player's nose, facing them.
  let pose = { p: [...self().p], w: self().wp };
  const timer = setInterval(() => {
    const me = player(), s = self();
    if (!me || !s) return;
    if (s.wp !== pose.w) pose = { p: [...s.p], w: s.wp };
    const goal = addScaled(me.p, forwardOf(me.q), 450), step = sub(goal, pose.p), d = distance(goal, pose.p);
    pose.p = d > 150 ? addScaled(pose.p, normalize(step), 150) : goal;
    const q = quatLook(normalize(sub(me.p, pose.p)), [0, 1, 0]);
    dummy.send(JSON.stringify({ t: "pose", w: pose.w, p: pose.p, q, v: [0, 0, 0], th: 0, s: 0 }));
  }, 33);
  const both = () => { const me = player(), s = self(); return me && s && me.lk === seat && me.lv === 100 && s.lk === me.id && s.lv === 100; };
  for (let i = 0; i < 200 && !both(); i++) await new Promise(r => setTimeout(r, 50));
  if (!both()) fail(`locks didn't fill: player ${JSON.stringify({ lk: player()?.lk, lv: player()?.lv })}, dummy ${JSON.stringify({ lk: self()?.lk, lv: self()?.lv })}`);
  console.log("both locks full");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/3d-lock-full.png` });
  // D-pad right with one rival in view keeps that rival (now picked by hand).
  await press(15, true); await page.waitForTimeout(150); await press(15, false); await page.waitForTimeout(400);
  if (player().lk !== seat) fail("D-pad lost the target");
  console.log("D-pad pick ok");
  // The dummy moves behind cover-free open space out of the player's sights: the lock drains.
  clearInterval(timer);
  const me = player();
  const away = addScaled(me.p, forwardOf(me.q), -300);
  for (let i = 0; i < 20; i++) {
    const step = sub(away, pose.p), d = distance(away, pose.p);
    pose.p = d > 150 ? addScaled(pose.p, normalize(step), 150) : away;
    dummy.send(JSON.stringify({ t: "pose", w: pose.w, p: pose.p, q: quatLook(normalize(sub(me.p, pose.p)), [0, 1, 0]), v: [0, 0, 0], th: 0, s: 0 }));
    await new Promise(r => setTimeout(r, 40));
  }
  await page.waitForTimeout(1500);
  if (player().lv !== 0 && player().lk === seat) fail(`lock didn't drain: ${player().lv}`);
  await page.screenshot({ path: `${out}/3d-lock-warning.png` });
  console.log("lock drains when the rival leaves your sights");
  dummy.close();
} finally { await browser.close(); }
if (errors.length) throw new Error(`Browser errors:\n${errors.join("\n")}`);
console.log("3D target lock check passed.");
