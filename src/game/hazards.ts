import { getArena, gridState, PORTAL_RADIUS, portalPosition, spinnerSegment } from "./arena";
import { PLAYERS } from "./config";
import { burst, callout, ring, shake } from "./effects";
import { clamp, pointSegmentDistance } from "./geometry";
import { destroyShip, hitRadius } from "./scoring";
import type { Ship, Vec, World } from "./types";
import { triggerMine } from "./weapons";

export const BUMP_SPEED = 520;
const HOLE_SHIP_PULL = 430, HOLE_PILOT_PULL = 260, HOLE_BULLET_PULL = 1700;

function closestOnSegment(p: Vec, a: Vec, b: Vec): Vec {
  const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy;
  const t = length > 0 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / length, 0, 1) : 0;
  return { x: a.x + dx * t, y: a.y + dy * t };
}

// The arena itself took them out: no point for anyone, and no pilot survives.
export function hazardKill(world: World, s: Ship, text: string, color: string) {
  if (!s.alive || world.roundOver) return;
  burst(world, s.x, s.y, color, 24, 220);
  callout(world, s.x, s.y - 40, text, PLAYERS[s.id].color, 1);
  shake(world, 6); world.events.push({ type: "void", player: s.id });
  destroyShip(world, s, s.id);
}

// Black holes pull ships, pilots and bullets, and swallow anything that reaches the core.
// Bumpers fling ships and bounce bullets. Spinning bars shove ships and stop bullets.
export function updateHazards(world: World, dt: number) {
  const definition = getArena(world.mapId);
  for (const hole of definition.holes ?? []) {
    for (const s of world.ships) {
      if (!s.alive) continue;
      const dx = hole.x - s.x, dy = hole.y - s.y, d = Math.hypot(dx, dy);
      if (d < hole.core + hitRadius(s) * 0.4) {
        ring(world, hole.x, hole.y, "#b388ff", hole.core, 160, 0.4, 4);
        hazardKill(world, s, "SPAGHETTIFIED!", "#b388ff");
        continue;
      }
      if (d < hole.reach) {
        const pull = (s.pilot ? HOLE_PILOT_PULL : HOLE_SHIP_PULL) * (1 - d / hole.reach);
        s.vx += dx / d * pull * dt; s.vy += dy / d * pull * dt;
      }
    }
    for (const b of world.bullets) {
      const dx = hole.x - b.x, dy = hole.y - b.y, d = Math.hypot(dx, dy);
      if (d < hole.core) { b.life = 0; continue; }
      if (d < hole.reach) { const pull = HOLE_BULLET_PULL * (1 - d / hole.reach); b.vx += dx / d * pull * dt; b.vy += dy / d * pull * dt; }
    }
  }
  (definition.bumpers ?? []).forEach((bumper, i) => {
    world.bumperFlash[i] = Math.max(0, (world.bumperFlash[i] ?? 0) - dt);
    for (const s of world.ships) {
      if (!s.alive) continue;
      const dx = s.x - bumper.x, dy = s.y - bumper.y, d = Math.hypot(dx, dy) || 1, reach = bumper.radius + hitRadius(s);
      if (d >= reach) continue;
      const nx = dx / d, ny = dy / d;
      s.x = bumper.x + nx * (reach + 0.5); s.y = bumper.y + ny * (reach + 0.5);
      s.vx = nx * BUMP_SPEED; s.vy = ny * BUMP_SPEED; s.dashTime = 0.12;
      world.bumperFlash[i] = 0.25;
      ring(world, bumper.x, bumper.y, definition.accent, bumper.radius, 90, 0.25, 3);
      world.events.push({ type: "bump", player: s.id });
    }
    for (const b of world.bullets) {
      const dx = b.x - bumper.x, dy = b.y - bumper.y, d = Math.hypot(dx, dy) || 1;
      if (d >= bumper.radius + 4) continue;
      const nx = dx / d, ny = dy / d, dot = b.vx * nx + b.vy * ny;
      if (dot < 0) { b.vx -= 2 * dot * nx; b.vy -= 2 * dot * ny; }
      b.x = bumper.x + nx * (bumper.radius + 5); b.y = bumper.y + ny * (bumper.radius + 5);
      world.bumperFlash[i] = 0.15;
    }
  });
  for (const spinner of definition.spinners ?? []) {
    const [a, b] = spinnerSegment(spinner, world.elapsed);
    for (const s of world.ships) {
      if (!s.alive) continue;
      const q = closestOnSegment(s, a, b), dx = s.x - q.x, dy = s.y - q.y, d = Math.hypot(dx, dy) || 1, reach = spinner.width + hitRadius(s);
      if (d >= reach) continue;
      const nx = dx / d, ny = dy / d;
      s.x = q.x + nx * (reach + 0.5); s.y = q.y + ny * (reach + 0.5);
      // The bar's own motion at the contact point flings ships along with it.
      const barVx = -(q.y - spinner.y) * spinner.speed, barVy = (q.x - spinner.x) * spinner.speed;
      const dot = s.vx * nx + s.vy * ny;
      if (dot < 0) { s.vx -= 1.6 * dot * nx; s.vy -= 1.6 * dot * ny; }
      s.vx += barVx * 1.2 + nx * 60; s.vy += barVy * 1.2 + ny * 60; s.dashTime = 0.1;
    }
    for (const bullet of world.bullets) {
      const q = closestOnSegment(bullet, a, b);
      if (Math.hypot(bullet.x - q.x, bullet.y - q.y) < spinner.width + 3) { bullet.life = 0; burst(world, bullet.x, bullet.y, PLAYERS[bullet.owner].color, 4, 70); }
    }
    for (const mine of world.mines) {
      const q = closestOnSegment(mine, a, b);
      if (Math.hypot(mine.x - q.x, mine.y - q.y) < spinner.width + 10) triggerMine(world, mine, 0.1);
    }
  }
  // Portals: fly into one end and burst out of the other with the same velocity.
  for (const s of world.ships) s.warpCooldown = Math.max(0, s.warpCooldown - dt);
  for (const b of world.bullets) b.warp = Math.max(0, (b.warp ?? 0) - dt);
  for (const pair of definition.portals ?? []) {
    const ends = [portalPosition(pair.a, world.elapsed), portalPosition(pair.b, world.elapsed)];
    for (const s of world.ships) {
      if (!s.alive || s.warpCooldown > 0) continue;
      const from = ends.findIndex(e => Math.hypot(s.x - e.x, s.y - e.y) < PORTAL_RADIUS);
      if (from < 0) continue;
      const to = ends[1 - from], speed = Math.hypot(s.vx, s.vy) || 1, reach = PORTAL_RADIUS + hitRadius(s) + 2;
      ring(world, ends[from].x, ends[from].y, pair.color, PORTAL_RADIUS, 90, 0.3, 3);
      s.x = to.x + s.vx / speed * reach; s.y = to.y + s.vy / speed * reach; s.warpCooldown = 0.5;
      ring(world, to.x, to.y, pair.color, 8, 140, 0.35, 3); burst(world, s.x, s.y, pair.color, 10, 120);
      world.events.push({ type: "warp", player: s.id });
    }
    for (const b of world.bullets) {
      if ((b.warp ?? 0) > 0) continue;
      const from = ends.findIndex(e => Math.hypot(b.x - e.x, b.y - e.y) < PORTAL_RADIUS);
      if (from < 0) continue;
      const to = ends[1 - from], speed = Math.hypot(b.vx, b.vy) || 1;
      b.x = to.x + b.vx / speed * (PORTAL_RADIUS + 6); b.y = to.y + b.vy / speed * (PORTAL_RADIUS + 6); b.warp = 0.3;
    }
  }
  // Live security beams destroy ships and pilots that touch them and stop bullets.
  if (definition.grid) {
    const { beams } = gridState(definition.grid, world.elapsed);
    for (const beam of beams) {
      for (const s of world.ships) if (s.alive && s.shield <= 0 && pointSegmentDistance(s, beam.a, beam.b) < hitRadius(s) + 3) hazardKill(world, s, "ZAPPED!", definition.accent);
      for (const b of world.bullets) if (pointSegmentDistance(b, beam.a, beam.b) < 4) { b.life = 0; burst(world, b.x, b.y, definition.accent, 3, 60); }
    }
  }
  world.bullets = world.bullets.filter(b => b.life > 0);
}
