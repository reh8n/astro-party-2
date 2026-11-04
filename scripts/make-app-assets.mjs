// Renders the home-screen icons and iPad launch screens with Playwright.
// Run: node --import tsx scripts/make-app-assets.mjs
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { CLASS_PIXELS } from "../src/game/render.ts";
import { IPAD_SCREENS } from "../src/app/ipad-screens.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const fonts = `${root}node_modules/@fontsource`;
const tmp = process.env.TMPDIR ?? "/tmp";
const COLORS = ["#c4f56b", "#ff987d", "#baa4ff", "#75dcec"];

// Pixel ship as SVG, with the same one-pixel dark outline the game draws.
function ship(color, size, x = 0, y = 0, angle = 0) {
  const mask = CLASS_PIXELS.classic, filled = (cx, cy) => mask[cy]?.[cx] !== undefined && mask[cy][cx] !== "0";
  const cells = [];
  for (let cy = -1; cy <= 9; cy++) for (let cx = -1; cx <= 9; cx++) {
    if (filled(cx, cy)) { const v = mask[cy][cx]; cells.push(`<rect x="${cx}" y="${cy}" width="1.04" height="1.04" fill="${v === "2" ? "#e2f9ff" : color}" ${v === "4" ? 'opacity=".7"' : ""}/>`); }
    else if (filled(cx + 1, cy) || filled(cx - 1, cy) || filled(cx, cy + 1) || filled(cx, cy - 1)) cells.push(`<rect x="${cx}" y="${cy}" width="1.04" height="1.04" fill="#070a14"/>`);
  }
  return `<svg width="${size}" height="${size}" viewBox="-1 -1 11 11" shape-rendering="crispEdges" style="position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%) rotate(${angle}deg)">${cells.join("")}</svg>`;
}

const page = (body, width, height) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Barlow;font-weight:900;src:url(file://${fonts}/barlow-condensed/files/barlow-condensed-latin-900-normal.woff2)}
@font-face{font-family:Mono;font-weight:500;src:url(file://${fonts}/dm-mono/files/dm-mono-latin-500-normal.woff2)}
html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:#070a14}
.stage{position:relative;width:100%;height:100%;background:#0b0e1d}
.icon{background:radial-gradient(ellipse at 50% 40%,#1c2356 0%,#0c0f1f 70%)}
.star{position:absolute;background:#f4f5ff}
</style></head><body><div class="stage">${body}</div></body></html>`;

// Deterministic sprinkle of pixel stars.
function stars(width, height, count, size) {
  let seed = 7; const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: count }, () => `<i class="star" style="left:${Math.round(random() * width)}px;top:${Math.round(random() * height)}px;width:${size}px;height:${size}px;opacity:${(0.25 + random() * 0.5).toFixed(2)}"></i>`).join("");
}

function icon(px, maskable) {
  const s = px / 100, shipSize = (maskable ? 52 : 70) * s;
  return page(`${stars(px, px, 14, Math.max(2, Math.round(2.2 * s)))}
    <i style="position:absolute;left:${50 * s}px;top:${(maskable ? 72 : 80) * s}px;width:${(maskable ? 6 : 8) * s}px;height:${(maskable ? 9 : 12) * s}px;transform:translateX(-50%);background:#ffd36e;box-shadow:0 0 0 ${2 * s}px #070a14"></i>
    <i style="position:absolute;left:${50 * s}px;top:${(maskable ? 72 : 80) * s}px;width:${(maskable ? 3 : 4) * s}px;height:${(maskable ? 5 : 7) * s}px;transform:translateX(-50%);background:#fff9dc"></i>
    ${ship(COLORS[0], shipSize, 50 * s, 48 * s, 0)}
    ${ship(COLORS[1], (maskable ? 14 : 18) * s, (maskable ? 74 : 82) * s, (maskable ? 30 : 20) * s, 205)}`, px, px);
}

const iconPage = (px, maskable) => icon(px, maskable).replace('class="stage"', 'class="stage icon"');

// Matches the in-app title screen so launching from the home screen flows straight into it.
function splash(width, height) {
  const logo = Math.min(190, Math.max(92, width * 0.13));
  return page(`${stars(width, height, 90, 2)}
    <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${logo * 0.22}px">
      <div style="font:900 ${logo}px/.8 Barlow,Impact,sans-serif;letter-spacing:-2px;color:#f4f5ff;text-align:center;text-shadow:0 8px 0 #1c2356,0 16px 0 #05070f">
        <div>ASTRO</div><div>PARTY<span style="display:inline-block;color:#c4f56b;margin-left:12px;transform:rotate(8deg);text-shadow:0 8px 0 #3d5a17,0 16px 0 #05070f">2</span></div>
      </div>
      <div style="position:relative;width:${4 * 34 + 3 * 26}px;height:40px">${COLORS.map((c, i) => ship(c, 34, 17 + i * 60, 20, 0)).join("")}</div>
      <div style="font:500 10px Mono,monospace;letter-spacing:1.6px;color:#8d93bd">LOADING…</div>
    </div>`, width, height);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
async function shoot(html, width, height, scale, out) {
  const file = `${tmp}/astro-asset.html`;
  await writeFile(file, html);
  const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await tab.goto(`file://${file}`);
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: out, type: "png" });
  await tab.close();
}
try {
  await mkdir(`${root}public/icons`, { recursive: true });
  await mkdir(`${root}public/splash`, { recursive: true });
  await shoot(iconPage(180, false), 180, 180, 1, `${root}src/app/apple-icon.png`);
  for (const px of [192, 512]) await shoot(iconPage(px, false), px, px, 1, `${root}public/icons/icon-${px}.png`);
  await shoot(iconPage(512, true), 512, 512, 1, `${root}public/icons/maskable-512.png`);
  for (const screen of IPAD_SCREENS) for (const landscape of [true, false]) {
    const [w, h] = landscape ? [screen.height, screen.width] : [screen.width, screen.height];
    await shoot(splash(w, h), w, h, 2, `${root}public/splash/ipad-${w}x${h}.png`);
  }
  console.log(`Wrote 4 icons and ${IPAD_SCREENS.length * 2} launch screens.`);
} finally { await browser.close(); }
