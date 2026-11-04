// Home-screen app checks against a production build (npm run build, then next start).
// Manifest, icons and launch screens are served; the service worker installs; the game reloads offline.
// Run: ASTRO_BASE_URL=http://localhost:3005 node scripts/pwa-check.mjs
import { chromium } from "playwright";

const base = process.env.ASTRO_BASE_URL || "http://localhost:3005";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const fail = message => { throw new Error(message); };
try {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: "networkidle" });
  const head = await page.evaluate(() => ({
    manifest: document.querySelector('link[rel="manifest"]')?.getAttribute("href"),
    touchIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href"),
    startup: [...document.querySelectorAll('link[rel="apple-touch-startup-image"]')].map(link => link.getAttribute("href")),
    capable: document.querySelector('meta[name="mobile-web-app-capable"], meta[name="apple-mobile-web-app-capable"]')?.getAttribute("content"),
    statusBar: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute("content"),
    viewport: document.querySelector('meta[name="viewport"]')?.getAttribute("content"),
  }));
  if (!head.manifest || !head.touchIcon || head.capable !== "yes" || head.statusBar !== "black-translucent") fail(`missing app meta: ${JSON.stringify(head)}`);
  if (head.startup.length !== 18) fail(`expected 18 launch screens, found ${head.startup.length}`);
  if (!/user-scalable=no/.test(head.viewport ?? "") || !/viewport-fit=cover/.test(head.viewport ?? "")) fail(`viewport meta: ${head.viewport}`);
  const manifest = await (await page.request.get(new URL(head.manifest, base).href)).json();
  if (manifest.display !== "fullscreen" || manifest.orientation !== "landscape") fail(`manifest: ${JSON.stringify(manifest)}`);
  for (const url of [head.touchIcon, ...manifest.icons.map(icon => icon.src), ...head.startup]) {
    const response = await page.request.get(new URL(url, base).href);
    if (!response.ok() || !(response.headers()["content-type"] ?? "").startsWith("image/png")) fail(`${url} → ${response.status()} ${response.headers()["content-type"]}`);
  }
  const sw = await page.request.get(`${base}/sw.js`);
  if (!/no-store/.test(sw.headers()["cache-control"] ?? "")) fail("sw.js must not be cached");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: "networkidle" }); // let the worker see every file once
  await context.setOffline(true);
  await page.reload({ waitUntil: "load" });
  await page.getByRole("button", { name: "TAP TO START" }).click({ timeout: 5000 });
  await page.getByRole("heading", { name: "How many pilots?" }).waitFor({ timeout: 5000 });
  await context.setOffline(false);
  // Visiting 3D must not replace the offline classic page; 3D itself explains it needs the Wi-Fi.
  await page.goto(`${base}/3d`, { waitUntil: "load" });
  await context.setOffline(true);
  await page.goto(base, { waitUntil: "load" });
  await page.getByRole("button", { name: "TAP TO START" }).waitFor({ timeout: 5000 });
  await page.goto(`${base}/3d`, { waitUntil: "load" });
  await page.getByText("3D ASTRO PARTY NEEDS THE WI-FI").waitFor({ timeout: 5000 });
  // The phone controller page is network only too: visiting it online doesn't replace the offline classic page, and offline it explains itself.
  await context.setOffline(false);
  await page.goto(`${base}/pad?code=ABC234`, { waitUntil: "load" });
  await context.setOffline(true);
  await page.goto(base, { waitUntil: "load" });
  await page.getByRole("button", { name: "TAP TO START" }).waitFor({ timeout: 5000 });
  await page.goto(`${base}/pad?code=ABC234`, { waitUntil: "load" });
  await page.getByText("3D ASTRO PARTY NEEDS THE WI-FI").waitFor({ timeout: 5000 });
  await context.setOffline(false);
  console.log(`PASS: manifest (fullscreen, landscape), ${manifest.icons.length} icons + apple-touch-icon, ${head.startup.length} iPad launch screens, no-zoom viewport, service worker, offline reload, classic still offline after visiting 3D.`);
} finally { await browser.close(); }
