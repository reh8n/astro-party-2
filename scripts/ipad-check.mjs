// Every iPad screen, in a Safari tab and as a home-screen app: menus fit without scrolling,
// buttons stay on screen, and the four corner controls never overlap each other or the HUD.
// Run with the dev server up: PLAYWRIGHT_BROWSERS_PATH=/private/tmp/astro-party-browsers node scripts/ipad-check.mjs (add ASTRO_BROWSER=chrome to use system Chrome)
import { chromium, webkit } from "playwright";
import { mkdir } from "node:fs/promises";

const output = process.env.ASTRO_SCREENSHOT_DIR || "/private/tmp/astro-party-checks/ipad";
await mkdir(output, { recursive: true });
const base = process.env.ASTRO_BASE_URL || "http://127.0.0.1:3000";
// Landscape CSS sizes. Safari's status bar and toolbar take about 78 px; a home-screen app gets it all, minus a 24 px status bar inset.
const SCREENS = [["iPad 9.7", 1024, 768], ["iPad mini", 1133, 744], ["iPad 10.2", 1080, 810], ["iPad Air", 1180, 820], ["iPad Pro 11", 1194, 834], ["iPad Pro 11 M4", 1210, 834], ["iPad Pro 12.9", 1366, 1024], ["iPad Pro 13 M4", 1376, 1032]];
const failures = [];
// WebKit is the Safari engine; ASTRO_BROWSER=chrome runs the same layout matrix in system Chrome when WebKit is not installed.
const browser = process.env.ASTRO_BROWSER === "chrome" ? await chromium.launch({ channel: "chrome" }) : await webkit.launch();

const inside = (box, width, height) => box && box.x >= -0.5 && box.y >= -0.5 && box.x + box.width <= width + 0.5 && box.y + box.height <= height + 0.5;
const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

try {
  for (const [name, width, fullHeight] of SCREENS) for (const mode of ["safari", "app"]) {
    const height = mode === "safari" ? fullHeight - 78 : fullHeight;
    const label = `${name} ${mode} ${width}×${height}`, fail = message => failures.push(`${label}: ${message}`);
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true });
    const page = await context.newPage();
    page.on("pageerror", error => fail(`page error ${error.message}`));
    await page.goto(base, { waitUntil: "networkidle" });
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.reload({ waitUntil: "networkidle" });
    // Stand-in for the home-screen status bar inset, which a desktop browser reports as 0.
    if (mode === "app") await page.addStyleTag({ content: ".app-shell:not(.is-splash){padding-top:24px!important}" });
    await page.evaluate(() => document.fonts.ready);
    const fits = async (step, button) => {
      const overflow = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]);
      if (overflow[0] > 0 || overflow[1] > 0) fail(`${step} overflows by ${overflow.join("×")} px`);
      if (button && !inside(await page.getByRole("button", { name: button }).boundingBox(), width, height)) fail(`${step}: "${button}" is off screen`);
    };
    await fits("title", "TAP TO START");
    await page.getByRole("button", { name: "TAP TO START" }).click();
    await page.getByRole("button", { name: /4.*PLAYERS/ }).click();
    await page.waitForTimeout(400);
    await fits("pilots", "NEXT: ARENA");
    await page.screenshot({ path: `${output}/${width}x${height}-pilots.png` });
    // Controller mode: the ADD PHONE CONTROLLER button sits in the bottom row and the step still fits.
    await page.getByRole("button", { name: "CONTROLLERS", exact: true }).click();
    await page.waitForTimeout(200);
    await fits("pilots (controllers)", "ADD PHONE CONTROLLER");
    await page.getByRole("button", { name: "TOUCH + KEYBOARD" }).click();
    await page.waitForTimeout(200);
    await page.getByRole("button", { name: "NEXT: ARENA" }).click(); await page.waitForTimeout(400);
    await fits("arena", "NEXT: GAME MODE");
    await page.getByRole("button", { name: "NEXT: GAME MODE" }).click(); await page.waitForTimeout(400);
    await fits("mode", "NEXT: HOUSE RULES");
    await page.getByRole("button", { name: "NEXT: HOUSE RULES" }).click(); await page.waitForTimeout(400);
    await fits("rules", "LAUNCH MATCH");
    await page.screenshot({ path: `${output}/${width}x${height}-rules.png` });
    await page.getByRole("button", { name: "LAUNCH MATCH" }).click();
    // A new match opens with a practice round; skip it.
    await page.getByRole("button", { name: /START MATCH NOW/ }).click();
    await page.locator(".countdown-overlay").waitFor({ state: "hidden", timeout: 8000 });
    await fits("match");
    const clusters = await page.locator(".control-cluster").evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }));
    const hud = await page.locator(".match-hud").boundingBox(), status = await page.locator(".arena-status").boundingBox(), caption = await page.locator(".deck-caption").boundingBox();
    clusters.forEach((box, i) => {
      if (!inside(box, width, height)) fail(`P${i + 1} controls off screen`);
      if (overlap(box, hud)) fail(`P${i + 1} controls overlap the HUD`);
      if (overlap(box, status)) fail(`P${i + 1} controls overlap the status pill`);
      if (overlap(box, caption)) fail(`P${i + 1} controls overlap the map caption`);
      clusters.slice(i + 1).forEach((other, j) => { if (overlap(box, other)) fail(`P${i + 1} and P${i + j + 2} controls overlap`); });
    });
    const smallest = Math.min(...(await page.locator(".control-button").evaluateAll(nodes => nodes.map(node => Math.min(node.clientWidth, node.clientHeight)))));
    if (smallest < 64) fail(`control buttons only ${smallest}px`);
    await page.screenshot({ path: `${output}/${width}x${height}-match.png` });
    await page.getByRole("button", { name: "How to play and keyboard controls" }).click();
    const help = await page.locator(".help-dialog").evaluate(node => node.scrollHeight - node.clientHeight);
    if (help > 1) fail(`help dialog scrolls by ${help}px`);
    await context.close();
    console.log(`checked ${label}`);
  }
} finally { await browser.close(); }
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`PASS: ${SCREENS.length} iPads × Safari tab and home-screen app. Screenshots: ${output}`);
