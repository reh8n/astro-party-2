import { damageCrate, getArena, solidWalls, wrapCoordinate } from "./arena";
import { PLAYERS } from "./config";
import { burst } from "./effects";
import { segmentCircle, segmentRect } from "./geometry";
import { isRival, pushBall } from "./modes";
import { hitRadius, hitShip } from "./scoring";
import type { Mine, Missile, Rect, Ship, World } from "./types";
import { triggerMine } from "./weapons";

export function updateProjectiles(world: World, dt: number) {
  const walls = solidWalls(world), wrap = getArena(world.mapId).wrap;
  for (const b of world.bullets) {
    const end = { x: b.x + b.vx * dt, y: b.y + b.vy * dt };
    // The nearest thing along the bullet's path this frame takes the hit.
    let first = Infinity, target: Ship | null = null, mine: Mine | null = null, wall: Rect | null = null, missile: Missile | null = null, ball = false;
    const closer = (t: number | null) => { if (t === null || t >= first) return false; first = t; target = null; mine = null; wall = null; missile = null; ball = false; return true; };
    for (const r of walls) if (closer(segmentRect(b, end, r, 3))) wall = r;
    for (const s of world.ships) {
      if (!s.alive || !isRival(world, b.owner, s.id) || s.shield > 0) continue;
      if (closer(segmentCircle(b, end, s, hitRadius(s) + 3))) target = s;
    }
    // Shooting a mine sets it off after a short delay; bullets also shoot missiles down and knock the ball.
    for (const m of world.mines) if (closer(segmentCircle(b, end, m, 11))) mine = m;
    for (const m of world.missiles) if (m.owner !== b.owner && closer(segmentCircle(b, end, m, 9))) missile = m;
    if (world.ball && closer(segmentCircle(b, end, world.ball, world.ball.radius + 2))) ball = true;
    if (first !== Infinity) {
      const x = b.x + (end.x - b.x) * first, y = b.y + (end.y - b.y) * first;
      const struckMissile = missile as Missile | null;
      if (target) hitShip(world, target, b.owner);
      else if (mine) triggerMine(world, mine, 0.15);
      else if (struckMissile) { struckMissile.life = 0.0001; burst(world, x, y, "#ffd36e", 10, 140); }
      else if (ball) { pushBall(world, b.vx, b.vy, 190); burst(world, x, y, PLAYERS[b.owner].color, 5, 90); }
      else {
        burst(world, x, y, PLAYERS[b.owner].color, 4, 65);
        if (wall?.id.startsWith("crate-")) damageCrate(world, wall.id);
      }
      b.life = 0;
    } else { b.x = end.x; b.y = end.y; b.life -= dt; }
    if (wrap) { b.x = wrapCoordinate(b.x, world.width); b.y = wrapCoordinate(b.y, world.height); }
    else if (b.x < 10 || b.x > world.width - 10 || b.y < 10 || b.y > world.height - 10) b.life = 0;
  }
  world.bullets = world.bullets.filter(b => b.life > 0);
}
