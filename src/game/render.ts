import { getArena, GOAL_BOTTOM, GOAL_DEPTH, GOAL_TOP, gridState, PORTAL_RADIUS, portalPosition, spinnerSegment } from "./arena";
import { fullMapCamera, type Camera } from "./camera";
import { zoneBounds } from "./chaos";
import { ART_COLORS, POWERUP_ART } from "./art";
import { MAX_SHOTS, PILOT_REBUILD, PLAYERS, seededRandom } from "./config";
import { GLUE_COLOR } from "./glue";
import { SOCCER_REBUILD } from "./modes";
import { POWERUPS } from "./powerups";
import type { Ball, Glob, Ink, Missile, PowerupKind, Puddle, Rect, Ship, ShipClass, Vec, World } from "./types";
import { bladeSegment, LASER_DURATION, laserPath, MINE_ARM, MINE_RADIUS, MINE_TRIGGER } from "./weapons";

// 1 = hull, 2 = cockpit glass, 4 = hull shading. Outlines are added automatically.
export const SHIP_PIXELS = [
  "000010000", "000111000", "000121000", "001222100", "011121110",
  "111111111", "141111141", "110111011", "100101001",
];
// Tank adds armor plates (3); Scout is a slim dart.
export const CLASS_PIXELS: Record<ShipClass, string[]> = {
  classic: SHIP_PIXELS,
  tank: ["000010000", "000111000", "003121300", "033222330", "331121133", "311111113", "314111413", "333101333", "330000033"],
  scout: ["000010000", "000010000", "000111000", "000121000", "000121000", "001111100", "011141110", "110010011", "100000001"],
};
export const GOLD = "#ffd24a";
// 1 = suit, 2 = visor.
export const PILOT_PIXELS = ["0011100", "0122210", "0122210", "0011100", "0111110", "1011101", "0011100", "0010100", "0110110"];
const OUTLINE = "#070a14";
const random = seededRandom(117);
// Stars cover the biggest arena; smaller ones draw the ones that fall inside them.
const stars = Array.from({ length: 380 }, () => ({ x: random() * 1800, y: random() * 1080, size: random() > 0.88 ? 3 : 1.5, alpha: 0.25 + random() * 0.5, phase: random() * 6 }));

type Cell = [number, number, string];
// Precompute each sprite's cells plus a one-pixel dark outline around the silhouette.
function outlined(mask: string[]): { cells: Cell[]; w: number; h: number } {
  const h = mask.length, w = mask[0].length, filled = (x: number, y: number) => y >= 0 && y < h && x >= 0 && x < w && mask[y][x] !== "0";
  const cells: Cell[] = [];
  for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
    if (filled(x, y)) cells.push([x, y, mask[y][x]]);
    else if (filled(x + 1, y) || filled(x - 1, y) || filled(x, y + 1) || filled(x, y - 1)) cells.push([x, y, "o"]);
  }
  return { cells, w, h };
}
// Grow a mask by one cell on every side; new cells get code. Shielded ships wear a thicker silhouette.
function grow(mask: string[], code: string) {
  const h = mask.length, w = mask[0].length, filled = (x: number, y: number) => y >= 0 && y < h && x >= 0 && x < w && mask[y][x] !== "0";
  return Array.from({ length: h + 2 }, (_, y) => Array.from({ length: w + 2 }, (_, x) => {
    if (filled(x - 1, y - 1)) return mask[y - 1][x - 1];
    for (let dy = -2; dy <= 0; dy++) for (let dx = -2; dx <= 0; dx++) if (filled(x + dx, y + dy)) return code;
    return "0";
  }).join(""));
}
const shieldSprite = (mask: string[]) => outlined(grow(grow(mask, "s"), "s"));
const CLASS_SPRITES = { classic: outlined(CLASS_PIXELS.classic), tank: outlined(CLASS_PIXELS.tank), scout: outlined(CLASS_PIXELS.scout) }, PILOT_SPRITE = outlined(PILOT_PIXELS);
const SHIELD_SPRITES = { classic: shieldSprite(CLASS_PIXELS.classic), tank: shieldSprite(CLASS_PIXELS.tank), scout: shieldSprite(CLASS_PIXELS.scout) };

export function mix(hex: string, base: string, amount: number) {
  const a = parseInt(hex.slice(1), 16), b = parseInt(base.slice(1), 16);
  const channel = (shift: number) => Math.round(((a >> shift) & 255) * (1 - amount) + ((b >> shift) & 255) * amount);
  return `rgb(${channel(16)},${channel(8)},${channel(0)})`;
}
function drawSprite(ctx: CanvasRenderingContext2D, sprite: ReturnType<typeof outlined>, x: number, y: number, angle: number, size: number, palette: Record<string, string>) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle + Math.PI / 2);
  for (const [cx, cy, code] of sprite.cells) {
    ctx.fillStyle = palette[code];
    ctx.fillRect((cx - sprite.w / 2) * size, (cy - sprite.h / 2) * size, size + 0.3, size + 0.3);
  }
  ctx.restore();
}
export function drawShip(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, color: string, size = 3.6, shipClass: ShipClass = "classic", armored = true) {
  drawSprite(ctx, CLASS_SPRITES[shipClass], x, y, angle, size, { "1": color, "2": "#e2f9ff", "4": mix(color, "#000000", 0.35), "3": armored ? "#c9d1e8" : mix(color, "#000000", 0.55), o: OUTLINE });
}
function polyline(ctx: CanvasRenderingContext2D, points: Vec[]) { ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y); for (const p of points.slice(1)) ctx.lineTo(p.x, p.y); }
function drawPilot(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, color: string) {
  drawSprite(ctx, PILOT_SPRITE, x, y, angle, 2.5, { "1": mix(color, "#ffffff", 0.45), "2": "#7fe0ff", o: OUTLINE });
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) { ctx.beginPath(); ctx.arc(x, y, Math.max(0, radius), 0, Math.PI * 2); }

function block(ctx: CanvasRenderingContext2D, r: Rect, gate: string | null) {
  ctx.fillStyle = "#05070f"; ctx.fillRect(r.x + 5, r.y + 6, r.w, r.h);
  ctx.fillStyle = gate ? mix(gate, "#34406b", 0.6) : "#34406b"; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = gate ? mix(gate, "#5b6aa3", 0.3) : "#5b6aa3"; ctx.fillRect(r.x, r.y, r.w, 4); ctx.fillRect(r.x, r.y, 3, r.h);
  ctx.fillStyle = "#222a4b"; ctx.fillRect(r.x, r.y + r.h - 5, r.w, 5); ctx.fillRect(r.x + r.w - 3, r.y, 3, r.h);
  ctx.fillStyle = gate ?? "#8d9ad6";
  for (const x of [r.x + 7, r.x + r.w - 10]) for (const y of [r.y + 8, r.y + r.h - 12]) ctx.fillRect(x, y, 3, 3);
  ctx.fillStyle = gate ? mix(gate, "#1a2140", 0.55) : "#28325a";
  if (r.w > r.h) for (let x = r.x + 24; x < r.x + r.w - 15; x += 22) ctx.fillRect(x, r.y + 10, 2, r.h - 19);
  else for (let y = r.y + 24; y < r.y + r.h - 15; y += 22) ctx.fillRect(r.x + 10, y, r.w - 19, 2);
}

function crate(ctx: CanvasRenderingContext2D, r: World["crates"][number]) {
  ctx.fillStyle = "#05070f"; ctx.fillRect(r.x + 4, r.y + 5, r.w, r.h);
  ctx.fillStyle = "#3a2410"; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = "#b77a35"; ctx.fillRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
  ctx.fillStyle = "#e0a75a"; ctx.fillRect(r.x + 3, r.y + 3, r.w - 6, 4);
  ctx.strokeStyle = "#7a4c22"; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(r.x + 6, r.y + 6); ctx.lineTo(r.x + r.w - 6, r.y + r.h - 6); ctx.moveTo(r.x + r.w - 6, r.y + 6); ctx.lineTo(r.x + 6, r.y + r.h - 6); ctx.stroke();
  if (r.hp === 1) {
    ctx.strokeStyle = "#2a1808"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(r.x + 12, r.y + 3); ctx.lineTo(r.x + 20, r.y + 18); ctx.lineTo(r.x + 15, r.y + 28); ctx.lineTo(r.x + 26, r.y + r.h - 3); ctx.stroke();
  }
}

function pickup(ctx: CanvasRenderingContext2D, kind: PowerupKind, x: number, y: number) {
  const color = POWERUPS[kind].color, alpha = ctx.globalAlpha;
  ctx.fillStyle = color; ctx.globalAlpha = alpha * 0.22; circle(ctx, x, y, 31); ctx.fill(); ctx.globalAlpha = alpha;
  ctx.fillStyle = OUTLINE; ctx.fillRect(x - 23, y - 23, 46, 46);
  ctx.fillStyle = "#121731"; ctx.fillRect(x - 20, y - 20, 40, 40);
  ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.strokeRect(x - 20, y - 20, 40, 40);
  const art = POWERUP_ART[kind];
  for (let row = 0; row < art.length; row++) for (let col = 0; col < art[row].length; col++) {
    const code = art[row][col];
    if (code === ".") continue;
    ctx.fillStyle = ART_COLORS[code]; ctx.fillRect(x + (col - 6) * 2.8, y + (row - 6) * 2.8, 3.1, 3.1);
  }
  ctx.font = "bold 10px monospace"; ctx.textAlign = "center";
  ctx.fillStyle = OUTLINE; ctx.fillText(POWERUPS[kind].name, x + 1, y + 37); ctx.fillStyle = color; ctx.fillText(POWERUPS[kind].name, x, y + 36);
}

function hazards(ctx: CanvasRenderingContext2D, world: World, reducedMotion: boolean) {
  const definition = getArena(world.mapId), t = reducedMotion ? 0 : world.elapsed;
  for (const hole of definition.holes ?? []) {
    const glow = ctx.createRadialGradient(hole.x, hole.y, hole.core, hole.x, hole.y, hole.reach);
    glow.addColorStop(0, "rgba(179,136,255,.32)"); glow.addColorStop(0.35, "rgba(117,90,220,.12)"); glow.addColorStop(1, "rgba(60,40,140,0)");
    ctx.fillStyle = glow; circle(ctx, hole.x, hole.y, hole.reach); ctx.fill();
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const radius = hole.core + 14 + i * 18, spin = t * (2.4 - i * 0.35) + i;
      ctx.strokeStyle = i % 2 ? "rgba(117,220,255,.55)" : "rgba(179,136,255,.7)";
      ctx.beginPath(); ctx.arc(hole.x, hole.y, radius, spin, spin + Math.PI * 1.1); ctx.stroke();
    }
    ctx.fillStyle = "#000000"; circle(ctx, hole.x, hole.y, hole.core); ctx.fill();
    ctx.strokeStyle = "#d9c4ff"; ctx.lineWidth = 2; circle(ctx, hole.x, hole.y, hole.core); ctx.stroke();
  }
  (definition.bumpers ?? []).forEach((bumper, i) => {
    const flash = world.bumperFlash[i] > 0;
    ctx.fillStyle = "#05070f"; circle(ctx, bumper.x + 4, bumper.y + 5, bumper.radius); ctx.fill();
    ctx.fillStyle = flash ? "#ffffff" : definition.accent; circle(ctx, bumper.x, bumper.y, bumper.radius); ctx.fill();
    ctx.fillStyle = "#1a1f3d"; circle(ctx, bumper.x, bumper.y, bumper.radius - 8); ctx.fill();
    ctx.fillStyle = flash ? "#ffffff" : mix(definition.accent, "#ffffff", 0.3); circle(ctx, bumper.x, bumper.y, bumper.radius - 18); ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.fillRect(bumper.x - bumper.radius * 0.5, bumper.y - bumper.radius * 0.6, 5, 5);
  });
  for (const spinner of definition.spinners ?? []) {
    const [a, b] = spinnerSegment(spinner, world.elapsed), angle = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.save(); ctx.translate(spinner.x, spinner.y); ctx.rotate(angle);
    ctx.fillStyle = "#05070f"; ctx.fillRect(-spinner.length + 4, -spinner.width + 5, spinner.length * 2, spinner.width * 2);
    ctx.fillStyle = "#1b1f38"; ctx.fillRect(-spinner.length, -spinner.width, spinner.length * 2, spinner.width * 2);
    ctx.fillStyle = definition.accent;
    for (let x = -spinner.length + 6; x < spinner.length - 12; x += 22) { ctx.beginPath(); ctx.moveTo(x, spinner.width - 3); ctx.lineTo(x + 10, -spinner.width + 3); ctx.lineTo(x + 18, -spinner.width + 3); ctx.lineTo(x + 8, spinner.width - 3); ctx.fill(); }
    ctx.restore();
  }
  for (const pair of definition.portals ?? []) {
    for (const [i, end] of [portalPosition(pair.a, world.elapsed), portalPosition(pair.b, world.elapsed)].entries()) {
      const glow = ctx.createRadialGradient(end.x, end.y, 4, end.x, end.y, PORTAL_RADIUS + 16);
      glow.addColorStop(0, "rgba(255,255,255,.35)"); glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow; circle(ctx, end.x, end.y, PORTAL_RADIUS + 16); ctx.fill();
      ctx.fillStyle = "#05070f"; circle(ctx, end.x, end.y, PORTAL_RADIUS - 6); ctx.fill();
      ctx.strokeStyle = pair.color; ctx.lineWidth = 4;
      for (let ring = 0; ring < 3; ring++) {
        const spin = t * (i ? -3 : 3) * (1 + ring * 0.4) + ring * 2;
        ctx.globalAlpha = 1 - ring * 0.25; ctx.beginPath(); ctx.arc(end.x, end.y, PORTAL_RADIUS - ring * 7, spin, spin + Math.PI * 1.3); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }
  if (definition.grid) {
    const state = gridState(definition.grid, world.elapsed), red = definition.accent;
    for (const beam of definition.grid.beams) {
      if (beam.group === state.live) {
        const flicker = reducedMotion ? 1 : 0.85 + Math.sin(world.elapsed * 40 + beam.a.x) * 0.15;
        for (const [width, style, alpha] of [[14, red, 0.22], [5, red, 0.95], [2, "#ffe0e6", 1]] as const) {
          ctx.globalAlpha = alpha * flicker; ctx.strokeStyle = style; ctx.lineWidth = width;
          ctx.beginPath(); ctx.moveTo(beam.a.x, beam.a.y); ctx.lineTo(beam.b.x, beam.b.y); ctx.stroke();
        }
      } else {
        // Idle beams are faint; the next group flickers during its warning.
        const warning = beam.group === state.warning;
        ctx.globalAlpha = warning ? (reducedMotion ? 0.6 : Math.floor(world.elapsed * 10) % 2 ? 0.8 : 0.25) : 0.14;
        ctx.strokeStyle = red; ctx.lineWidth = warning ? 3 : 2; ctx.setLineDash([6, 8]);
        ctx.beginPath(); ctx.moveTo(beam.a.x, beam.a.y); ctx.lineTo(beam.b.x, beam.b.y); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
    }
  }
  for (const spinner of (definition.spinners ?? []).slice(0, 1)) {
    ctx.fillStyle = OUTLINE; circle(ctx, spinner.x, spinner.y, 22); ctx.fill();
    ctx.fillStyle = "#8d9ad6"; circle(ctx, spinner.x, spinner.y, 17); ctx.fill();
    ctx.fillStyle = definition.accent; circle(ctx, spinner.x, spinner.y, 7); ctx.fill();
  }
}

// Weapon gear and effects drawn around a live ship, before the hull itself.
function shipGear(ctx: CanvasRenderingContext2D, world: World, s: Ship, reducedMotion: boolean) {
  const color = PLAYERS[s.id].color;
  for (const side of [-1, 1] as const) {
    if (!(side < 0 ? s.jousterLeft : s.jousterRight)) continue;
    const [a, b] = bladeSegment(s, side), jouster = POWERUPS.jouster.color;
    ctx.lineCap = "butt";
    for (const [width, alpha] of [[11, 0.22], [5, 1]] as const) {
      ctx.globalAlpha = alpha * (reducedMotion ? 1 : 0.85 + Math.sin(world.elapsed * 20 + side) * 0.15);
      ctx.strokeStyle = jouster; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.strokeStyle = "#eaffef"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle); ctx.scale(s.size, s.size);
  if (s.cannons) for (const side of [-1, 1]) { ctx.fillStyle = OUTLINE; ctx.fillRect(-5, side * 15 - 4, 16, 8); ctx.fillStyle = POWERUPS.cannons.color; ctx.fillRect(-4, side * 15 - 3, 14, 6); }
  ctx.restore();
  if (s.speedTime > 0 && (reducedMotion || s.speedTime > 1.5 || Math.floor(s.speedTime * 8) % 2 === 0)) {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
    ctx.fillStyle = s.jousterLeft || s.jousterRight ? "#ffb36b" : POWERUPS.speed.color; ctx.globalAlpha = 0.5;
    for (const [y, length] of [[-11, 34], [0, 52], [11, 34]]) ctx.fillRect(-24 - length, y - 1, length, 2);
    ctx.restore(); ctx.globalAlpha = 1;
  }
  if (s.shield > 0) {
    ctx.strokeStyle = color; ctx.globalAlpha = 0.6; ctx.setLineDash([5, 6]); ctx.lineWidth = 2;
    circle(ctx, s.x, s.y, 27 * s.size); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
}

// The ship's name, trimmed so it stays about as wide as the ship.
const nameTag = (world: World, s: Ship) => { const name = world.names[s.id] ?? `P${s.id + 1}`; return name.length > 9 ? `${name.slice(0, 8)}…` : name; };

function shipOverlay(ctx: CanvasRenderingContext2D, world: World, s: Ship, reducedMotion: boolean) {
  if (s.weapon === "turret") {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.turretAngle);
    ctx.fillStyle = OUTLINE; ctx.fillRect(-7, -7, 14, 14); ctx.fillRect(4, -3, 18, 6);
    ctx.fillStyle = POWERUPS.turret.color; ctx.fillRect(-5, -5, 10, 10); ctx.fillRect(4, -2, 16, 4);
    ctx.fillStyle = OUTLINE; ctx.fillRect(-2, -2, 4, 4); ctx.restore();
  }
  const color = PLAYERS[s.id].color, tag = nameTag(world, s), k = s.size, top = (s.forceField > 0 ? 6 : 0) + (k - 1) * 30;
  ctx.font = "bold 11px monospace"; ctx.textAlign = "center";
  ctx.fillStyle = OUTLINE; ctx.fillText(tag, s.x + 1, s.y - 29 - top); ctx.fillStyle = color; ctx.fillText(tag, s.x, s.y - 30 - top);
  // Loaded rounds sit under the ship; held weapon charges appear beside the player tag.
  const below = s.y + 24 * k;
  for (let i = 0; i < MAX_SHOTS; i++) {
    ctx.fillStyle = OUTLINE; ctx.fillRect(s.x - 12 + i * 8, below, 8, 6);
    ctx.fillStyle = i < s.shots ? color : "#2a3358"; ctx.fillRect(s.x - 11 + i * 8, below + 1, 6, 4);
  }
  // STICK DRIVE boost fuel, shown while it's below full.
  if (world.steering === "drive" && s.fuel < 1) {
    ctx.fillStyle = OUTLINE; ctx.fillRect(s.x - 13, below + 8, 26, 5);
    ctx.fillStyle = s.fuel > 0.25 ? "#ffd36e" : "#ff5f6d"; ctx.fillRect(s.x - 12, below + 9, 24 * s.fuel, 3);
  }
  // The Juggernaut's remaining armor plates.
  if (world.juggernaut === s.id) for (let i = 0; i < s.armor; i++) {
    ctx.fillStyle = OUTLINE; ctx.fillRect(s.x - 16 + i * 11, below + 9, 10, 8);
    ctx.fillStyle = "#c9d1e8"; ctx.fillRect(s.x - 15 + i * 11, below + 10, 8, 6);
  }
  if (s.weapon) {
    ctx.fillStyle = POWERUPS[s.weapon].color;
    for (let i = 0; i < s.ammo; i++) ctx.fillRect(s.x + 13 + i * 6, s.y - 38, 4, 7);
  }
  if (world.reversed) {
    ctx.strokeStyle = POWERUPS.reverse.color; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x - 22, s.y - 34, 5, Math.PI * 0.2, Math.PI * 1.6); ctx.stroke();
    ctx.fillStyle = POWERUPS.reverse.color; ctx.fillRect(s.x - 20, s.y - 42, 4, 4);
  }
}

function pilotBody(ctx: CanvasRenderingContext2D, world: World, s: Ship, reducedMotion: boolean) {
  const color = PLAYERS[s.id].color, progress = 1 - Math.max(0, s.pilotTime) / (world.mode === "soccer" ? SOCCER_REBUILD : PILOT_REBUILD);
  // The ring fills as the pilot's replacement ship is built.
  ctx.strokeStyle = "#1d2547"; ctx.lineWidth = 4; circle(ctx, s.x, s.y, 17); ctx.stroke();
  ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(s.x, s.y, 17, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress); ctx.stroke();
  if (s.thrusting) {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle);
    ctx.fillStyle = "#fff4c2"; ctx.fillRect(-16 - (reducedMotion ? 3 : Math.floor(world.elapsed * 40) % 4), -2, 5, 4); ctx.restore();
  }
  if (s.shield <= 0 || reducedMotion || Math.floor(world.elapsed * 14) % 2 === 0) drawPilot(ctx, s.x, s.y, s.angle, color);
  ctx.font = "bold 10px monospace"; ctx.textAlign = "center";
  const tag = nameTag(world, s);
  ctx.fillStyle = OUTLINE; ctx.fillText(tag, s.x + 1, s.y - 23); ctx.fillStyle = color; ctx.fillText(tag, s.x, s.y - 24);
}

// Glue: a glossy white puddle with a rim in the thrower's color. It shrinks away in its last half second.
function gluePuddle(ctx: CanvasRenderingContext2D, puddle: Puddle, reducedMotion: boolean) {
  const age = puddle.maxLife - puddle.life, grow = reducedMotion ? 1 : Math.min(1, 0.4 + age / 0.15), fade = Math.min(1, puddle.life / 0.5);
  const k = grow * (0.6 + 0.4 * fade);
  const shape = (pad: number) => {
    ctx.beginPath(); ctx.arc(puddle.x, puddle.y, puddle.radius * 0.6 * k + pad, 0, Math.PI * 2);
    for (const b of puddle.blobs) { ctx.moveTo(puddle.x + b.dx * k + b.r * k + pad, puddle.y + b.dy * k); ctx.arc(puddle.x + b.dx * k, puddle.y + b.dy * k, b.r * k + pad, 0, Math.PI * 2); }
  };
  ctx.globalAlpha = fade; ctx.fillStyle = PLAYERS[puddle.owner].color; shape(4); ctx.fill();
  ctx.fillStyle = OUTLINE; shape(2); ctx.fill();
  ctx.fillStyle = "#dfe4f2"; shape(0); ctx.fill();
  ctx.fillStyle = GLUE_COLOR; ctx.beginPath(); ctx.arc(puddle.x - 4 * k, puddle.y - 5 * k, puddle.radius * 0.5 * k, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#c8d0e6"; ctx.fillRect(puddle.x + puddle.radius * 0.25 * k, puddle.y + puddle.radius * 0.2 * k, 7, 4);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(puddle.x - puddle.radius * 0.35 * k, puddle.y - puddle.radius * 0.35 * k, 8, 5);
  ctx.globalAlpha = 1;
}
function glueBlob(ctx: CanvasRenderingContext2D, glob: Glob, world: World, reducedMotion: boolean) {
  const wobble = reducedMotion ? 0 : Math.sin(world.elapsed * 30 + glob.id) * 1.5;
  ctx.fillStyle = OUTLINE; circle(ctx, glob.x, glob.y, 13 + wobble); ctx.fill();
  ctx.fillStyle = GLUE_COLOR; circle(ctx, glob.x, glob.y, 10 + wobble); ctx.fill();
  ctx.fillStyle = "#c8d0e6"; ctx.fillRect(glob.x + 2, glob.y + 2, 4, 4);
  ctx.fillStyle = PLAYERS[glob.owner].color; ctx.fillRect(glob.x - 5, glob.y - 5, 3, 3);
}

function drawBall(ctx: CanvasRenderingContext2D, ball: Ball) {
  ctx.globalAlpha = 0.35; ctx.fillStyle = "#000000"; circle(ctx, ball.x + 4, ball.y + 6, ball.radius); ctx.fill(); ctx.globalAlpha = 1;
  ctx.fillStyle = OUTLINE; circle(ctx, ball.x, ball.y, ball.radius + 3); ctx.fill();
  ctx.fillStyle = "#f4f5ff"; circle(ctx, ball.x, ball.y, ball.radius); ctx.fill();
  // Pixel patches roll with the ball.
  ctx.fillStyle = "#2a3160";
  for (let i = 0; i < 5; i++) {
    const a = ball.spin + i * Math.PI * 2 / 5, r = ball.radius * 0.55;
    ctx.fillRect(Math.round(ball.x + Math.cos(a) * r) - 4, Math.round(ball.y + Math.sin(a) * r * 0.8) - 4, 8, 8);
  }
  ctx.fillRect(Math.round(ball.x) - 4, Math.round(ball.y) - 4, 8, 8);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(ball.x - ball.radius * 0.55, ball.y - ball.radius * 0.65, 5, 4);
}

function drawMissile(ctx: CanvasRenderingContext2D, m: Missile, world: World, reducedMotion: boolean) {
  ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.angle);
  const flame = reducedMotion ? 6 : 4 + Math.floor((Math.sin(world.elapsed * 50 + m.id) + 1) * 3);
  ctx.fillStyle = "#ffd36e"; ctx.fillRect(-10 - flame, -3, flame, 6);
  ctx.fillStyle = OUTLINE; ctx.fillRect(-11, -5, 22, 10);
  ctx.fillStyle = POWERUPS.missile.color; ctx.fillRect(-10, -4, 16, 8);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(6, -3, 4, 6);
  ctx.fillStyle = PLAYERS[m.owner].color; ctx.fillRect(-10, -6, 5, 3); ctx.fillRect(-10, 3, 5, 3);
  ctx.restore();
}

function inkBlot(ctx: CanvasRenderingContext2D, ink: Ink, reducedMotion: boolean) {
  const fade = Math.min(1, ink.life / 0.6), grow = reducedMotion ? 1 : Math.min(1, (ink.maxLife - ink.life) / 0.12 + 0.3);
  const shape = (pad: number) => {
    ctx.beginPath(); ctx.arc(ink.x, ink.y, ink.radius * 0.62 * grow + pad, 0, Math.PI * 2);
    for (const b of ink.blobs) { ctx.moveTo(ink.x + b.dx * grow + b.r * grow + pad, ink.y + b.dy * grow); ctx.arc(ink.x + b.dx * grow, ink.y + b.dy * grow, b.r * grow + pad, 0, Math.PI * 2); }
  };
  ctx.globalAlpha = fade; ctx.fillStyle = "#2a1a45"; shape(3); ctx.fill();
  ctx.fillStyle = "#07040f"; shape(0); ctx.fill();
  ctx.globalAlpha = 0.55 * fade; ctx.fillStyle = "#4a3678";
  circle(ctx, ink.x - ink.radius * 0.22, ink.y - ink.radius * 0.24, ink.radius * 0.09); ctx.fill();
  circle(ctx, ink.x - ink.radius * 0.08, ink.y - ink.radius * 0.33, ink.radius * 0.04); ctx.fill();
  ctx.globalAlpha = 1;
}

// Space Soccer: pitch markings and the two goals, tinted for the team that defends each.
function pitch(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = "#24305e"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(600, 10); ctx.lineTo(600, 710); ctx.stroke();
  ctx.strokeRect(10, 190, 150, 340); ctx.strokeRect(1040, 190, 150, 340);
  ctx.fillStyle = "#24305e"; circle(ctx, 600, 360, 6); ctx.fill();
  for (const [side, color] of [[0, PLAYERS[0].color], [1, PLAYERS[1].color]] as const) {
    const x = side ? 1200 - GOAL_DEPTH : 0;
    ctx.fillStyle = color; ctx.globalAlpha = 0.18; ctx.fillRect(x, GOAL_TOP, GOAL_DEPTH, GOAL_BOTTOM - GOAL_TOP);
    ctx.globalAlpha = 0.45; ctx.strokeStyle = color; ctx.lineWidth = 1;
    for (let y = GOAL_TOP; y <= GOAL_BOTTOM; y += 12) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + GOAL_DEPTH, y); ctx.stroke(); }
    for (let gx = x; gx <= x + GOAL_DEPTH; gx += 12) { ctx.beginPath(); ctx.moveTo(gx, GOAL_TOP); ctx.lineTo(gx, GOAL_BOTTOM); ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(side ? x : x + GOAL_DEPTH, GOAL_TOP); ctx.lineTo(side ? x : x + GOAL_DEPTH, GOAL_BOTTOM); ctx.stroke();
  }
}

// Lights Out: the arena is dark except around headlights, shots, blasts and the ball. A lightning flash shows everything now and then.
export const LIGHTNING_EVERY = 11;
let fogCanvas: HTMLCanvasElement | null = null;
function lightsOut(ctx: CanvasRenderingContext2D, world: World, reducedMotion: boolean) {
  if (world.chaos !== "dark" || world.roundOver || typeof document === "undefined") return;
  if (!reducedMotion && world.elapsed > 1 && world.elapsed % LIGHTNING_EVERY > LIGHTNING_EVERY - 0.12) return;
  // The fog is drawn at half resolution; its edges are soft anyway.
  const w = Math.ceil(ctx.canvas.width / 2), h = Math.ceil(ctx.canvas.height / 2);
  fogCanvas ??= document.createElement("canvas");
  if (fogCanvas.width !== w || fogCanvas.height !== h) { fogCanvas.width = w; fogCanvas.height = h; }
  const fog = fogCanvas.getContext("2d");
  if (!fog) return;
  fog.setTransform(1, 0, 0, 1, 0, 0); fog.globalCompositeOperation = "source-over";
  fog.clearRect(0, 0, w, h); fog.fillStyle = "rgba(2,3,10,.975)"; fog.fillRect(0, 0, w, h);
  const t = ctx.getTransform();
  fog.setTransform(t.a / 2, t.b / 2, t.c / 2, t.d / 2, t.e / 2, t.f / 2);
  fog.globalCompositeOperation = "destination-out";
  const light = (x: number, y: number, radius: number, strength = 1) => {
    const g = fog.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, `rgba(0,0,0,${strength})`); g.addColorStop(0.55, `rgba(0,0,0,${strength * 0.75})`); g.addColorStop(1, "rgba(0,0,0,0)");
    fog.fillStyle = g; fog.beginPath(); fog.arc(x, y, radius, 0, Math.PI * 2); fog.fill();
  };
  for (const s of world.ships) {
    if (!s.alive) continue;
    if (s.pilot) { light(s.x, s.y, 55, 0.9); continue; }
    light(s.x, s.y, 75 * s.size);
    // Headlight cone.
    const g = fog.createRadialGradient(s.x, s.y, 10, s.x, s.y, 290);
    g.addColorStop(0, "rgba(0,0,0,.95)"); g.addColorStop(1, "rgba(0,0,0,0)");
    fog.fillStyle = g; fog.beginPath(); fog.moveTo(s.x, s.y); fog.arc(s.x, s.y, 290, s.angle - 0.42, s.angle + 0.42); fog.closePath(); fog.fill();
  }
  for (const b of world.bullets) light(b.x, b.y, 46, 0.85);
  for (const m of world.missiles) light(m.x, m.y, 70, 0.9);
  for (const p of world.pickups) light(p.x, p.y, 40, 0.5);
  for (const p of world.puddles) light(p.x, p.y, p.radius * 1.1, 0.45);
  for (const g of world.globs) light(g.x, g.y, 40, 0.7);
  for (const b of world.blasts) light(b.x, b.y, b.radius * 1.3);
  for (const m of world.mines) if (m.fuse !== null) light(m.x, m.y, 60, 0.8);
  if (world.ball) light(world.ball.x, world.ball.y, 80, 0.95);
  for (const s of world.ships) if (s.alive && !s.pilot && s.laserTime > 0) {
    fog.strokeStyle = "rgba(0,0,0,.95)"; fog.lineWidth = 90; fog.lineCap = "round"; polyline(fog, laserPath(world, s)); fog.stroke();
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(fogCanvas, 0, 0, ctx.canvas.width, ctx.canvas.height); ctx.restore();
}

function laserBeam(ctx: CanvasRenderingContext2D, world: World, s: Ship, reducedMotion: boolean) {
  const path = laserPath(world, s), fade = Math.min(1, s.laserTime / (LASER_DURATION * 0.5));
  const jitter = reducedMotion ? 0 : Math.sin(world.elapsed * 60) * 2;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const [width, style, opacity] of [[22 + jitter, PLAYERS[s.id].color, 0.2], [9 + jitter, POWERUPS.laser.color, 0.9], [3, "#ffffff", 1]] as const) {
    ctx.globalAlpha = fade * opacity; ctx.strokeStyle = style; ctx.lineWidth = width;
    polyline(ctx, path); ctx.stroke();
  }
  ctx.lineCap = "butt"; ctx.lineJoin = "miter";
  ctx.globalAlpha = fade; ctx.fillStyle = "#ffffff"; circle(ctx, s.x + Math.cos(s.angle) * 20, s.y + Math.sin(s.angle) * 20, 9); ctx.fill();
  ctx.globalAlpha = 1;
}

// Screen-space overlays: arrows toward off-screen pickups and announcements. Map name and status live in the HUD.
function overlay(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, camera: Camera, reducedMotion: boolean) {
  const toScreen = (x: number, y: number) => ({ x: (x - camera.x) * camera.scale + width / 2, y: (y - camera.y) * camera.scale + height / 2 });
  const topLeft = toScreen(10, 10);
  for (const p of world.pickups) {
    const point = toScreen(p.x, p.y), inset = 16;
    if (point.x > inset && point.x < width - inset && point.y > inset && point.y < height - inset) continue;
    const x = Math.min(Math.max(point.x, inset), width - inset), y = Math.min(Math.max(point.y, inset), height - inset);
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(point.y - y, point.x - x));
    ctx.fillStyle = OUTLINE; ctx.fillRect(-12, -8, 16, 16);
    ctx.fillStyle = POWERUPS[p.kind].color; ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-4, -7); ctx.lineTo(-4, 7); ctx.closePath(); ctx.fill();
    ctx.fillRect(-11, -3, 5, 6); ctx.restore();
  }
  if (world.banner) {
    // A small toast drops in near the top of the arena (below the sector caption), then fades.
    const b = world.banner, t = 1 - b.life / b.maxLife, drop = reducedMotion ? 0 : Math.max(0, 1 - t / 0.12) * -24;
    ctx.font = "bold 15px monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const w = ctx.measureText(b.text).width + 34, h = 32, x = width / 2 - w / 2, y = Math.max(0, topLeft.y) + 56 + drop;
    ctx.globalAlpha = Math.min(1, b.life / 0.3);
    ctx.fillStyle = OUTLINE; ctx.fillRect(x + 3, y + 4, w, h);
    ctx.fillStyle = "#171d3a"; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = b.color; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    ctx.fillStyle = b.color; ctx.fillText(b.text, width / 2, y + h / 2 + 1);
    ctx.textBaseline = "alphabetic"; ctx.globalAlpha = 1;
  }
}

export function renderWorld(ctx: CanvasRenderingContext2D, world: World, width: number, height: number, reducedMotion = false, camera: Camera = fullMapCamera(world, width, height)) {
  const definition = getArena(world.mapId), reverse = POWERUPS.reverse.color;
  ctx.fillStyle = "#070a14"; ctx.fillRect(0, 0, width, height);
  ctx.save(); ctx.translate(width / 2, height / 2); ctx.scale(camera.scale, camera.scale); ctx.translate(-camera.x, -camera.y);
  if (!reducedMotion && world.shake > 0) ctx.translate(Math.sin(world.elapsed * 97) * world.shake, Math.cos(world.elapsed * 83) * world.shake);
  ctx.imageSmoothingEnabled = false;
  const W = world.width, H = world.height;
  ctx.fillStyle = "#0d1126"; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#151b36"; ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  for (const star of stars) {
    if (star.x > W || star.y > H) continue;
    const twinkle = reducedMotion ? 1 : 0.7 + Math.sin(world.elapsed * 2 + star.phase) * 0.3;
    ctx.fillStyle = `rgba(210,222,255,${star.alpha * twinkle})`; ctx.fillRect(star.x, star.y, star.size, star.size);
  }
  if (definition.wrap) {
    // Wrap edges glow like portals instead of solid borders.
    ctx.strokeStyle = definition.accent; ctx.lineWidth = 3; ctx.globalAlpha = 0.55; ctx.setLineDash([14, 10]);
    ctx.lineDashOffset = reducedMotion ? 0 : -world.elapsed * 30;
    ctx.strokeRect(3, 3, W - 6, H - 6); ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.globalAlpha = 1;
  } else {
    ctx.strokeStyle = world.reversed ? reverse : "#2c3563"; ctx.lineWidth = 2; ctx.strokeRect(10, 10, W - 20, H - 20);
    ctx.strokeStyle = world.reversed ? reverse : "#8d9ad6"; ctx.lineWidth = 4;
    for (const [x, y, dx, dy] of [[10, 10, 1, 1], [W - 10, 10, -1, 1], [10, H - 10, 1, -1], [W - 10, H - 10, -1, -1]]) {
      ctx.beginPath(); ctx.moveTo(x + dx * 28, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * 28); ctx.stroke();
    }
  }
  if (!definition.holes?.length && !definition.spinners?.length) {
    const k = W / 1200;
    ctx.strokeStyle = "#1d2547"; ctx.lineWidth = 2; circle(ctx, W / 2, H / 2, 148 * k); ctx.stroke();
    ctx.lineWidth = 1; ctx.setLineDash([3, 8]); circle(ctx, W / 2, H / 2, 158 * k); ctx.stroke(); ctx.setLineDash([]);
  }
  if (world.mapId === "stadium") pitch(ctx);
  // Glue puddles sit on the floor, under walls and ships.
  for (const puddle of world.puddles) gluePuddle(ctx, puddle, reducedMotion);
  hazards(ctx, world, reducedMotion);
  for (const r of definition.walls) block(ctx, r, null);
  for (const r of definition.gatePhases[world.arena.phase]) block(ctx, r, definition.accent);
  for (const c of world.crates) if (c.hp > 0) crate(ctx, c);
  if (world.chaos === "rain" && world.zone > 0) {
    // Everything outside the closing border glows red.
    const z = zoneBounds(world);
    ctx.fillStyle = "rgba(255,70,50,.16)";
    ctx.fillRect(0, 0, W, z.top); ctx.fillRect(0, z.bottom, W, H - z.bottom);
    ctx.fillRect(0, z.top, z.left, z.bottom - z.top); ctx.fillRect(z.right, z.top, W - z.right, z.bottom - z.top);
    ctx.strokeStyle = "#ff7a59"; ctx.lineWidth = 4; ctx.setLineDash([16, 10]); ctx.lineDashOffset = reducedMotion ? 0 : world.elapsed * 40;
    ctx.strokeRect(z.left, z.top, z.right - z.left, z.bottom - z.top); ctx.setLineDash([]); ctx.lineDashOffset = 0;
  }
  for (const m of world.meteors) {
    const t = 1 - m.fuse / m.maxFuse, pulse = reducedMotion ? 0 : Math.sin(world.elapsed * 20) * 3;
    ctx.globalAlpha = 0.25 + t * 0.4; ctx.fillStyle = "#ff7a59"; circle(ctx, m.x, m.y, m.radius); ctx.fill();
    ctx.globalAlpha = 1; ctx.strokeStyle = "#ffd36e"; ctx.lineWidth = 3; circle(ctx, m.x, m.y, m.radius * (1.6 - t * 0.6) + pulse); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(m.x - 12, m.y); ctx.lineTo(m.x + 12, m.y); ctx.moveTo(m.x, m.y - 12); ctx.lineTo(m.x, m.y + 12); ctx.stroke();
    if (m.fuse < 0.4) {
      // The rock streaks in from above just before impact.
      const k = m.fuse / 0.4, rx = m.x - 140 * k, ry = m.y - 220 * k;
      ctx.strokeStyle = "rgba(255,211,110,.6)"; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(rx - 40, ry - 60); ctx.lineTo(rx, ry); ctx.stroke();
      ctx.fillStyle = OUTLINE; circle(ctx, rx, ry, 16); ctx.fill(); ctx.fillStyle = "#8a6d5a"; circle(ctx, rx, ry, 13); ctx.fill();
      ctx.fillStyle = "#5c4636"; ctx.fillRect(rx - 5, ry - 4, 5, 5); ctx.fillRect(rx + 3, ry + 2, 4, 4);
    }
  }
  if (world.arena.warning) {
    const alpha = reducedMotion ? 0.5 : 0.4 + Math.sin(world.elapsed * 9) * 0.15;
    for (const r of definition.gatePhases[(world.arena.phase + 1) % definition.gatePhases.length]) {
      ctx.fillStyle = `rgba(255,190,107,${alpha * 0.4})`; ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = `rgba(255,190,107,${alpha + 0.3})`; ctx.setLineDash([5, 5]); ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.setLineDash([]);
    }
  }
  for (const p of world.pickups) {
    // Pickups bob gently and blink during their last three seconds.
    if (p.life < 3) ctx.globalAlpha = reducedMotion ? 0.6 : Math.floor(p.life * 6) % 2 === 0 ? 0.35 : 1;
    pickup(ctx, p.kind, p.x, p.y + (reducedMotion ? 0 : Math.round(Math.sin(world.elapsed * 3 + p.id) * 3)));
    ctx.globalAlpha = 1;
  }
  for (const mine of world.mines) {
    const pink = POWERUPS.mine.color, armed = mine.age >= MINE_ARM, triggered = mine.fuse !== null;
    const pop = reducedMotion ? 1 : 1 + Math.max(0, 1 - mine.age / 0.18) * 0.8;
    if (triggered) {
      ctx.globalAlpha = 0.25 + (reducedMotion ? 0.3 : (Math.floor(world.elapsed * 16) % 2) * 0.35);
      ctx.strokeStyle = pink; ctx.lineWidth = 2; ctx.setLineDash([6, 7]); circle(ctx, mine.x, mine.y, MINE_RADIUS); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 0.1; ctx.fillStyle = pink; circle(ctx, mine.x, mine.y, MINE_RADIUS); ctx.fill();
    } else if (armed) {
      ctx.globalAlpha = 0.14; ctx.strokeStyle = pink; ctx.lineWidth = 1; ctx.setLineDash([2, 6]); circle(ctx, mine.x, mine.y, MINE_TRIGGER); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    ctx.save(); ctx.translate(mine.x, mine.y); ctx.scale(pop, pop); ctx.rotate(reducedMotion ? 0 : mine.age * 1.2);
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 6;
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6); ctx.lineTo(Math.cos(a) * 15, Math.sin(a) * 15); ctx.stroke(); }
    ctx.strokeStyle = "#8a6d86"; ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6); ctx.lineTo(Math.cos(a) * 14, Math.sin(a) * 14); ctx.stroke(); }
    ctx.fillStyle = OUTLINE; circle(ctx, 0, 0, 11); ctx.fill();
    ctx.fillStyle = "#3a2238"; circle(ctx, 0, 0, 9); ctx.fill();
    ctx.strokeStyle = PLAYERS[mine.owner].color; ctx.lineWidth = 2; circle(ctx, 0, 0, 9); ctx.stroke();
    const blink = triggered ? reducedMotion || Math.floor(world.elapsed * 16) % 2 === 0 : armed && (reducedMotion || world.elapsed % 1 < 0.2);
    ctx.fillStyle = triggered ? (blink ? "#ffffff" : "#ff3d7f") : blink ? pink : "#5d4452";
    ctx.fillRect(-3, -3, 6, 6); ctx.restore();
  }
  for (const glob of world.globs) glueBlob(ctx, glob, world, reducedMotion);
  for (const b of world.bullets) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(Math.atan2(b.vy, b.vx));
    ctx.fillStyle = PLAYERS[b.owner].color; ctx.globalAlpha = 0.3; ctx.fillRect(-20, -3, 25, 6);
    ctx.globalAlpha = 1; ctx.fillStyle = OUTLINE; ctx.fillRect(-8, -3, 15, 6);
    ctx.fillStyle = PLAYERS[b.owner].color; ctx.fillRect(-7, -2, 13, 4); ctx.fillStyle = "#ffffff"; ctx.fillRect(2, -2, 5, 4); ctx.restore();
  }
  for (const m of world.missiles) drawMissile(ctx, m, world, reducedMotion);
  if (world.ball) drawBall(ctx, world.ball);
  for (const g of world.ghosts) { ctx.globalAlpha = g.life / g.maxLife * 0.45; drawShip(ctx, g.x, g.y, g.angle, g.color); }
  ctx.globalAlpha = 1;
  for (const s of world.ships) {
    if (!s.alive) continue;
    if (s.pilot) { pilotBody(ctx, world, s, reducedMotion); continue; }
    shipGear(ctx, world, s, reducedMotion);
    const boosted = s.speedTime > 0, k = s.size, juggernaut = world.juggernaut === s.id;
    if (juggernaut) {
      // The Juggernaut smoulders red.
      const pulse = reducedMotion ? 0 : Math.sin(world.elapsed * 5) * 6, glow = ctx.createRadialGradient(s.x, s.y, 10, s.x, s.y, 60 + pulse);
      glow.addColorStop(0, "rgba(255,90,90,.5)"); glow.addColorStop(1, "rgba(255,90,90,0)");
      ctx.fillStyle = glow; circle(ctx, s.x, s.y, 60 + pulse); ctx.fill();
    }
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle); ctx.scale(k, k);
    ctx.fillStyle = PLAYERS[s.id].color; ctx.globalAlpha = 0.25; ctx.fillRect(boosted ? -54 : -32, -7, boosted ? 34 : 14, 14);
    ctx.globalAlpha = 1; ctx.fillStyle = boosted ? (s.jousterLeft || s.jousterRight ? "#ffb36b" : POWERUPS.speed.color) : "#ffd36e";
    const flame = (boosted ? 6 : 0) + (reducedMotion ? 8 : 5 + Math.floor((Math.sin(world.elapsed * 43 + s.id) + 1) * 4));
    ctx.fillRect(-19 - flame, -4, flame, 8); ctx.fillStyle = "#fff9dc"; ctx.fillRect(-23, -3, 6, 6); ctx.restore();
    const gold = world.chaos === "bounty" && world.bounty === s.id;
    if (gold) {
      const glow = ctx.createRadialGradient(s.x, s.y, 6, s.x, s.y, 44);
      glow.addColorStop(0, "rgba(255,210,74,.55)"); glow.addColorStop(1, "rgba(255,210,74,0)");
      ctx.fillStyle = glow; circle(ctx, s.x, s.y, 44); ctx.fill();
    }
    // A shield thickens the hull with a blue band; it blinks in its last second.
    if (s.forceField > 0 && (reducedMotion || s.forceField > 1 || Math.floor(s.forceField * 10) % 2 === 0)) {
      drawSprite(ctx, SHIELD_SPRITES[s.shipClass], s.x, s.y, s.angle, 3.6 * k, { s: POWERUPS.shield.color, o: OUTLINE });
    }
    drawShip(ctx, s.x, s.y, s.angle, gold ? GOLD : PLAYERS[s.id].color, 3.6 * k, s.shipClass, s.armor > 0);
    if (gold) {
      // A little pixel crown floats over the bounty.
      const bob = reducedMotion ? 0 : Math.round(Math.sin(world.elapsed * 4) * 2), cx = s.x, cy = s.y - 48 + bob;
      ctx.fillStyle = OUTLINE; ctx.fillRect(cx - 11, cy - 7, 22, 14);
      ctx.fillStyle = GOLD; ctx.fillRect(cx - 9, cy, 18, 5); ctx.fillRect(cx - 9, cy - 5, 4, 5); ctx.fillRect(cx - 2, cy - 5, 4, 5); ctx.fillRect(cx + 5, cy - 5, 4, 5);
      ctx.strokeStyle = PLAYERS[s.id].color; ctx.lineWidth = 2; circle(ctx, s.x, s.y, 25); ctx.stroke();
    }
    shipOverlay(ctx, world, s, reducedMotion);
  }
  for (const s of world.ships) if (s.alive && !s.pilot && s.laserTime > 0) laserBeam(ctx, world, s, reducedMotion);
  for (const blast of world.blasts) {
    const t = 1 - blast.life / 0.45, radius = blast.radius * (reducedMotion ? 1 : 0.35 + 0.65 * (1 - (1 - t) ** 3));
    ctx.globalAlpha = 0.28 * (1 - t); ctx.fillStyle = blast.color ?? POWERUPS.mine.color; circle(ctx, blast.x, blast.y, radius); ctx.fill();
    ctx.globalAlpha = 1 - t; ctx.strokeStyle = PLAYERS[blast.owner].color; ctx.lineWidth = 6 - t * 4; circle(ctx, blast.x, blast.y, radius); ctx.stroke();
    if (t < 0.25) { ctx.globalAlpha = 1 - t * 4; ctx.fillStyle = "#fff4f9"; circle(ctx, blast.x, blast.y, Math.min(44, blast.radius * 0.5)); ctx.fill(); }
  }
  for (const r of world.rings) {
    ctx.globalAlpha = Math.max(0, r.life / r.maxLife); ctx.strokeStyle = r.color; ctx.lineWidth = r.width;
    circle(ctx, r.x, r.y, reducedMotion ? r.radius - r.grow * (r.maxLife - r.life) : r.radius); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Decorative pilots from Ship Hunters wrecks drift away.
  for (const p of world.pilots) { ctx.globalAlpha = Math.min(1, p.life * 2); drawPilot(ctx, p.x, p.y, -Math.PI / 2, p.color); }
  for (const p of world.particles) {
    ctx.globalAlpha = Math.min(1, p.life / p.maxLife * 2); ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
  }
  ctx.globalAlpha = 1;
  for (const ink of world.inks) inkBlot(ctx, ink, reducedMotion);
  lightsOut(ctx, world, reducedMotion);
  ctx.font = "bold 13px monospace"; ctx.textAlign = "center";
  for (const c of world.callouts) {
    ctx.globalAlpha = Math.min(1, c.life / c.maxLife * 2.5);
    ctx.fillStyle = OUTLINE; ctx.fillText(c.text, c.x + 2, c.y + 2); ctx.fillStyle = c.color; ctx.fillText(c.text, c.x, c.y);
  }
  ctx.globalAlpha = 1; ctx.restore();
  overlay(ctx, world, width, height, camera, reducedMotion);
}
