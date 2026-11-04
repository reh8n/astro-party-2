import { getArena, solidWalls, wrapCoordinate } from "./arena";
import { burst, ring } from "./effects";
import { circleRect, clamp } from "./geometry";
import { isRival } from "./modes";
import { hitRadius } from "./scoring";
import type { Glob, Ship, World } from "./types";

// Glue: the blob leaves the nose at the ship's own speed and slides to a stop, so at cruising speed it splats just ahead;
// dashing (or SPEED) throws it much further. A puddle lasts a few seconds and cuts any rival inside it to a fifth of its speed.
// The thrower's own goo never slows them.
export const GLUE_DECEL = 380, GLUE_RADIUS = 80, GLUE_TIME = 8, GLUE_SLOW = 0.2;
export const GLUE_COLOR = "#ffffff";

export function throwGlue(world: World, ship: Ship) {
  const nx = Math.cos(ship.angle), ny = Math.sin(ship.angle), speed = Math.hypot(ship.vx, ship.vy), reach = hitRadius(ship) + 10;
  world.globs.push({ id: world.nextId++, owner: ship.id, x: ship.x + nx * reach, y: ship.y + ny * reach, vx: nx * speed, vy: ny * speed });
  world.events.push({ type: "glue", player: ship.id });
}

function splat(world: World, glob: Glob) {
  const blobs = Array.from({ length: 6 }, (_, i) => {
    const angle = i / 6 * Math.PI * 2 + world.random() * 0.7, distance = GLUE_RADIUS * (0.45 + world.random() * 0.3);
    return { dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance, r: GLUE_RADIUS * (0.22 + world.random() * 0.14) };
  });
  world.puddles.push({ id: world.nextId++, owner: glob.owner, x: glob.x, y: glob.y, radius: GLUE_RADIUS, life: GLUE_TIME, maxLife: GLUE_TIME, blobs });
  burst(world, glob.x, glob.y, GLUE_COLOR, 14, 160);
  ring(world, glob.x, glob.y, GLUE_COLOR, 12, 140, 0.3, 3);
  world.events.push({ type: "splat", player: glob.owner });
}

// Blobs slide to a stop, or splat early on a wall, the arena edge or a rival.
export function updateGlue(world: World, dt: number) {
  const walls = solidWalls(world), wrap = getArena(world.mapId).wrap, done = new Set<Glob>();
  for (const g of world.globs) {
    const speed = Math.hypot(g.vx, g.vy), slowing = GLUE_DECEL * dt;
    let stop = speed <= slowing;
    if (!stop) { const k = (speed - slowing) / speed; g.vx *= k; g.vy *= k; }
    const next = { x: g.x + g.vx * dt, y: g.y + g.vy * dt };
    if (walls.some(r => circleRect(next, 8, r))) stop = true;
    else { g.x = next.x; g.y = next.y; }
    if (wrap) { g.x = wrapCoordinate(g.x, world.width); g.y = wrapCoordinate(g.y, world.height); }
    else if (g.x < 20 || g.x > world.width - 20 || g.y < 20 || g.y > world.height - 20) {
      g.x = clamp(g.x, 20, world.width - 20); g.y = clamp(g.y, 20, world.height - 20); stop = true;
    }
    if (world.ships.some(s => s.alive && isRival(world, g.owner, s.id) && Math.hypot(s.x - g.x, s.y - g.y) < hitRadius(s) + 10)) stop = true;
    if (stop) { splat(world, g); done.add(g); }
  }
  world.globs = world.globs.filter(g => !done.has(g));
  for (const p of world.puddles) p.life -= dt;
  world.puddles = world.puddles.filter(p => p.life > 0);
}

// Movement multiplier for a ship or pilot: 20% inside a rival's puddle.
export const glueSlow = (world: World, s: Ship) => world.puddles.some(p => isRival(world, p.owner, s.id) && Math.hypot(s.x - p.x, s.y - p.y) < p.radius) ? GLUE_SLOW : 1;
