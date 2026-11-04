import { breakCrate } from "./arena";
import { PLAYERS } from "./config";
import { burst, callout, ring, shake } from "./effects";
import { circleRect } from "./geometry";
import { hazardKill } from "./hazards";
import { hitRadius } from "./scoring";
import type { World } from "./types";
import { triggerMine } from "./weapons";

export const BOUNTY_TICK = 4;
export const ZONE_DELAY = 6, ZONE_SPEED = 7, ZONE_MAX = 360;
export const METEOR_WARNING = 1.3, METEOR_RADIUS = 52;

// The Asteroid Rain border closes in from every side, faster horizontally to keep the arena's shape.
export function zoneBounds(world: World) {
  const k = world.height / world.width;
  return { left: 10 + world.zone, right: world.width - 10 - world.zone, top: 10 + world.zone * k, bottom: world.height - 10 - world.zone * k };
}

export function updateChaos(world: World, dt: number) {
  if (world.roundOver || world.practice) return;
  if (world.chaos === "bounty" && world.bounty !== null) {
    // The gold ship earns a point every few seconds it stays in one piece.
    const holder = world.ships[world.bounty];
    if (holder?.alive && !holder.pilot) {
      world.bountyTimer += dt;
      if (world.bountyTimer >= BOUNTY_TICK) {
        world.bountyTimer -= BOUNTY_TICK; holder.score++;
        callout(world, holder.x, holder.y - 44, "+1 BOUNTY", "#ffd24a", 0.9);
        ring(world, holder.x, holder.y, "#ffd24a", 20, 90, 0.35, 3);
        world.events.push({ type: "bounty", player: holder.id });
      }
    }
  }
  if (world.chaos !== "rain") return;
  if (world.elapsed > ZONE_DELAY) world.zone = Math.min(ZONE_MAX, world.zone + ZONE_SPEED * dt);
  const zone = zoneBounds(world);
  const outside = (x: number, y: number, margin = 0) => x < zone.left + margin || x > zone.right - margin || y < zone.top + margin || y > zone.bottom - margin;
  for (const s of world.ships) if (s.alive && outside(s.x, s.y)) hazardKill(world, s, "ZAPPED!", "#ff7a59");
  world.bullets = world.bullets.filter(b => !outside(b.x, b.y));
  world.pickups = world.pickups.filter(p => { const gone = outside(p.x, p.y, 10); if (gone) burst(world, p.x, p.y, "#ff7a59", 8, 80); return !gone; });
  // Meteors land on a warning mark somewhere inside the shrinking zone, more often as time goes on.
  world.meteorTimer -= dt;
  if (world.meteorTimer <= 0) {
    const x = zone.left + 40 + world.random() * Math.max(0, zone.right - zone.left - 80);
    const y = zone.top + 40 + world.random() * Math.max(0, zone.bottom - zone.top - 80);
    world.meteors.push({ id: world.nextId++, x, y, radius: METEOR_RADIUS, fuse: METEOR_WARNING, maxFuse: METEOR_WARNING });
    world.meteorTimer = Math.max(0.7, 2.4 - world.elapsed * 0.03);
  }
  for (const meteor of world.meteors) {
    meteor.fuse -= dt;
    if (meteor.fuse > 0) continue;
    burst(world, meteor.x, meteor.y, "#ff7a59", 26, 280); burst(world, meteor.x, meteor.y, "#8a6d5a", 14, 180);
    ring(world, meteor.x, meteor.y, "#ffd36e", 10, 300, 0.35, 5);
    shake(world, 7); world.events.push({ type: "meteor" });
    for (const s of world.ships) if (s.alive && Math.hypot(s.x - meteor.x, s.y - meteor.y) < meteor.radius + hitRadius(s)) hazardKill(world, s, "CRUSHED!", "#ff7a59");
    for (const crate of world.crates) if (crate.hp > 0 && circleRect(meteor, meteor.radius, crate)) breakCrate(world, crate);
    for (const mine of world.mines) if (Math.hypot(mine.x - meteor.x, mine.y - meteor.y) < meteor.radius) triggerMine(world, mine, 0.1);
  }
  world.meteors = world.meteors.filter(m => m.fuse > 0);
}

// Asteroid Rain rewards the last pilot standing with a bonus point.
export function survivorBonus(world: World) {
  if (world.chaos !== "rain" || world.survivor === null) return;
  const survivor = world.ships[world.survivor];
  survivor.score++;
  callout(world, survivor.x, survivor.y - 44, "SURVIVOR +1", PLAYERS[survivor.id].color, 1.4);
}
