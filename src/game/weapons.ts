import { breakCrate, damageCrate, getArena, solidWalls, wrapCoordinate } from "./arena";
import { PLAYERS, SHIP_CLASSES } from "./config";
import { burst, callout, ring, shake } from "./effects";
import { circleRect, clamp, pointSegmentDistance, segmentCircle, segmentRect, wrapAngle } from "./geometry";
import { throwGlue } from "./glue";
import { isRival, pushBall } from "./modes";
import { POWERUPS } from "./powerups";
import { hitRadius, hitShip } from "./scoring";
import type { Mine, Missile, Ship, Vec, World } from "./types";

// No charge-up: the beam flashes the instant you fire and lingers just long enough to sweep.
export const LASER_DURATION = 0.2;
export const MINE_ARM = 0.6;
export const MINE_TRIGGER = 95;
export const MINE_DELAY = 0.45;
export const MINE_RADIUS = 150;
export const MINE_LIFE = 30;
export const SCATTER_PELLETS = 24;
export const TURRET_RANGE = 700;
export const CANNON_SPREAD = 0.17;
// Homing missiles launch fast, accelerate hard and lead their target, but still turn at a limited rate,
// so a tight turn or a dash can shake one. They burst in a blast that catches rivals nearby (never the shooter).
export const MISSILE_SPEED = 640, MISSILE_LAUNCH = 450, MISSILE_ACCELERATION = 1000, MISSILE_TURN = 4.4, MISSILE_LIFE = 4.5, MISSILE_BLAST = 80;

function bullet(world: World, ship: Ship, angle: number, speed = 740, life = 1.65) {
  const nx = Math.cos(angle), ny = Math.sin(angle);
  world.bullets.push({ id: world.nextId++, owner: ship.id, x: ship.x, y: ship.y, vx: nx * speed + ship.vx * 0.2, vy: ny * speed + ship.vy * 0.2, life });
}

function nearestRival(world: World, from: Vec, owner: number) {
  let best: Ship | null = null, distance = Infinity;
  for (const s of world.ships) {
    if (!s.alive || !isRival(world, owner, s.id)) continue;
    const d = Math.hypot(s.x - from.x, s.y - from.y);
    if (d < distance) { best = s; distance = d; }
  }
  return best;
}

export function fireWeapon(world: World, ship: Ship) {
  const nx = Math.cos(ship.angle), ny = Math.sin(ship.angle), weapon = ship.weapon;
  // Normal fire needs a loaded round; weapon pickups carry their own charges.
  if (!weapon && ship.shots <= 0) return;
  ship.shield = 0;
  if (weapon === "laser") {
    ship.laserTime = LASER_DURATION; ship.fireCooldown = LASER_DURATION + 0.15;
    ring(world, ship.x + nx * 20, ship.y + ny * 20, POWERUPS.laser.color, 6, 160, 0.2, 3);
    shake(world, 4);
    world.events.push({ type: "laser", player: ship.id });
    updateLaser(world, ship, 0);
  } else if (weapon === "mine") {
    // Drop the mine just behind the ship, or under it if that spot is inside cover.
    let point: Vec = { x: clamp(ship.x - nx * 26, 20, world.width - 20), y: clamp(ship.y - ny * 26, 20, world.height - 20) };
    if (solidWalls(world).some(r => circleRect(point, 12, r))) point = { x: ship.x, y: ship.y };
    world.mines.push({ id: world.nextId++, owner: ship.id, ...point, age: 0, fuse: null });
    ring(world, point.x, point.y, POWERUPS.mine.color, 6, 90, 0.35, 2);
    ship.fireCooldown = 0.4;
    world.events.push({ type: "mine", player: ship.id });
  } else if (weapon === "missile") {
    world.missiles.push({ id: world.nextId++, owner: ship.id, x: ship.x + nx * 24, y: ship.y + ny * 24, angle: ship.angle, speed: MISSILE_LAUNCH, life: MISSILE_LIFE, target: nearestRival(world, ship, ship.id)?.id ?? null });
    burst(world, ship.x - nx * 18, ship.y - ny * 18, "#ffd36e", 8, 120);
    ship.fireCooldown = 0.45;
    world.events.push({ type: "missile", player: ship.id });
  } else if (weapon === "glue") {
    throwGlue(world, ship);
    ship.fireCooldown = 0.4;
  } else if (weapon === "scatter") {
    for (let i = 0; i < SCATTER_PELLETS; i++) bullet(world, ship, ship.angle + i * Math.PI * 2 / SCATTER_PELLETS, 560, 0.8);
    ring(world, ship.x, ship.y, POWERUPS.scatter.color, 16, 420, 0.3, 4);
    shake(world, 3);
    ship.fireCooldown = 0.45;
    world.events.push({ type: "scatter", player: ship.id });
  } else if (weapon === "turret") {
    bullet(world, ship, ship.turretAngle, 820);
    ring(world, ship.x + Math.cos(ship.turretAngle) * 22, ship.y + Math.sin(ship.turretAngle) * 22, POWERUPS.turret.color, 3, 60, 0.15, 2);
    ship.fireCooldown = 0.3;
    world.events.push({ type: "fire", player: ship.id });
  } else {
    bullet(world, ship, ship.angle);
    if (ship.cannons) for (const side of [-1, 1]) bullet(world, ship, ship.angle + side * CANNON_SPREAD);
    ship.shots--; ship.fireCooldown = 0.24;
    world.events.push({ type: "fire", player: ship.id });
  }
  ship.fireCooldown *= SHIP_CLASSES[ship.shipClass].cooldown;
  if (weapon) { ship.ammo--; if (ship.ammo <= 0) { ship.ammo = 0; ship.weapon = null; } }
}

// The laser is unaffected by map geometry: it runs from the ship's nose to the arena edge.
export function laserEnd(world: World, ship: Ship): Vec {
  const nx = Math.cos(ship.angle), ny = Math.sin(ship.angle);
  let t = Infinity;
  if (nx > 0.0001) t = Math.min(t, (world.width - 10 - ship.x) / nx);
  if (nx < -0.0001) t = Math.min(t, (10 - ship.x) / nx);
  if (ny > 0.0001) t = Math.min(t, (world.height - 10 - ship.y) / ny);
  if (ny < -0.0001) t = Math.min(t, (10 - ship.y) / ny);
  return { x: ship.x + nx * t, y: ship.y + ny * t };
}

// The beam as a polyline: straight to the edge, or bent (and possibly swallowed) by black holes.
export const LASER_BEND = 0.07;
export function laserPath(world: World, ship: Ship): Vec[] {
  const holes = getArena(world.mapId).holes ?? [], start = { x: ship.x, y: ship.y };
  if (!holes.length) return [start, laserEnd(world, ship)];
  const points = [start];
  let x = ship.x, y = ship.y, dx = Math.cos(ship.angle), dy = Math.sin(ship.angle);
  for (let i = 0; i < 400; i++) {
    x += dx * 10; y += dy * 10;
    if (x < 10 || x > world.width - 10 || y < 10 || y > world.height - 10) { points.push({ x: Math.min(Math.max(x, 10), world.width - 10), y: Math.min(Math.max(y, 10), world.height - 10) }); break; }
    let swallowed = false;
    for (const hole of holes) {
      const hx = hole.x - x, hy = hole.y - y, d = Math.hypot(hx, hy);
      if (d < hole.core) swallowed = true;
      else if (d < hole.reach) { const bend = LASER_BEND * (1 - d / hole.reach); dx += hx / d * bend; dy += hy / d * bend; const n = Math.hypot(dx, dy); dx /= n; dy /= n; }
    }
    points.push({ x, y });
    if (swallowed) break;
  }
  return points;
}

export function updateLaser(world: World, ship: Ship, dt: number) {
  if (ship.laserTime <= 0) return;
  ship.laserTime = Math.max(0, ship.laserTime - dt);
  const path = laserPath(world, ship), end = path[path.length - 1];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    for (const target of world.ships) if (target.alive && isRival(world, ship.id, target.id) && segmentCircle(a, b, target, hitRadius(target) + 4) !== null) hitShip(world, target, ship.id, "lethal");
    if (world.ball && segmentCircle(a, b, world.ball, world.ball.radius + 4) !== null) pushBall(world, b.x - a.x, b.y - a.y, 1500 * dt);
    for (const crate of world.crates) if (crate.hp > 0 && segmentRect(a, b, crate) !== null) breakCrate(world, crate);
    for (const mine of world.mines) if (segmentCircle(a, b, mine, 12) !== null) triggerMine(world, mine, 0.1);
  }
  if (world.random() < 0.5) burst(world, end.x, end.y, POWERUPS.laser.color, 2, 120);
}

// The turret barrel tracks the nearest exposed enemy in sight, or idles in a slow spin.
export function updateTurret(world: World, ship: Ship, dt: number) {
  if (ship.weapon !== "turret") return;
  const walls = solidWalls(world);
  let target: Ship | null = null, best = TURRET_RANGE;
  for (const other of world.ships) {
    if (!other.alive || !isRival(world, ship.id, other.id) || other.shield > 0) continue;
    const distance = Math.hypot(other.x - ship.x, other.y - ship.y);
    if (distance < best && !walls.some(r => segmentRect(ship, other, r) !== null)) { target = other; best = distance; }
  }
  const desired = target ? Math.atan2(target.y - ship.y, target.x - ship.x) : ship.turretAngle + 2.2 * dt;
  const difference = wrapAngle(desired - ship.turretAngle + Math.PI) - Math.PI;
  ship.turretAngle = wrapAngle(ship.turretAngle + clamp(difference, -9 * dt, 9 * dt));
}

export function triggerMine(world: World, mine: Mine, delay = MINE_DELAY) {
  if (mine.fuse !== null && mine.fuse <= delay) return;
  if (mine.fuse === null) {
    ring(world, mine.x, mine.y, POWERUPS.mine.color, MINE_TRIGGER, -120, 0.5, 2);
    world.events.push({ type: "beep", player: mine.owner });
  }
  mine.fuse = delay;
}

function explodeMine(world: World, mine: Mine) {
  const color = POWERUPS.mine.color;
  world.blasts.push({ x: mine.x, y: mine.y, owner: mine.owner, radius: MINE_RADIUS, life: 0.45 });
  burst(world, mine.x, mine.y, color, 36, 360);
  burst(world, mine.x, mine.y, PLAYERS[mine.owner].color, 16, 200);
  ring(world, mine.x, mine.y, "#fff4f9", 20, 520, 0.3, 5);
  shake(world, 10);
  world.events.push({ type: "blast", player: mine.owner });
  // Blasts smash nearby crates, can catch their own layer, but never reach through solid cover.
  for (const crate of world.crates) if (crate.hp > 0 && circleRect(mine, MINE_RADIUS, crate)) breakCrate(world, crate);
  const cover = solidWalls(world), ball = world.ball;
  if (ball && Math.hypot(ball.x - mine.x, ball.y - mine.y) < MINE_RADIUS + ball.radius) pushBall(world, ball.x - mine.x, ball.y - mine.y, 650);
  for (const target of world.ships) {
    if (!target.alive || (target.id !== mine.owner && !isRival(world, mine.owner, target.id)) || Math.hypot(target.x - mine.x, target.y - mine.y) > MINE_RADIUS + hitRadius(target)) continue;
    if (cover.some(r => segmentRect(mine, target, r) !== null)) continue;
    hitShip(world, target, mine.owner, "lethal");
  }
}

export function updateMines(world: World, dt: number) {
  const queue: Mine[] = [];
  for (const mine of world.mines) {
    mine.age += dt;
    if (mine.fuse === null) {
      if (mine.age >= MINE_ARM && world.ships.some(s => s.alive && isRival(world, mine.owner, s.id) && Math.hypot(s.x - mine.x, s.y - mine.y) < MINE_TRIGGER)) triggerMine(world, mine);
    } else {
      mine.fuse -= dt;
      if (mine.fuse <= 0) queue.push(mine);
    }
  }
  // Explosions set off every other mine in range at the same moment.
  const done = new Set<Mine>();
  while (queue.length) {
    const mine = queue.shift()!;
    if (done.has(mine)) continue;
    done.add(mine); explodeMine(world, mine);
    for (const other of world.mines) if (!done.has(other) && Math.hypot(other.x - mine.x, other.y - mine.y) < MINE_RADIUS) queue.push(other);
  }
  world.mines = world.mines.filter(mine => {
    if (done.has(mine)) return false;
    if (mine.fuse === null && mine.age >= MINE_LIFE) { burst(world, mine.x, mine.y, "#8b9690", 8, 60); return false; }
    return true;
  });
}

export function bladeSegment(ship: Ship, side: -1 | 1): [Vec, Vec] {
  const k = ship.size, fx = Math.cos(ship.angle) * k, fy = Math.sin(ship.angle) * k, rx = -fy * side, ry = fx * side;
  return [{ x: ship.x - fx * 10 + rx * 21, y: ship.y - fy * 10 + ry * 21 }, { x: ship.x + fx * 30 + rx * 21, y: ship.y + fy * 30 + ry * 21 }];
}

// Each jouster blade destroys the first ship it touches (forcefields don't help), then shatters.
export function updateJousters(world: World) {
  for (const ship of world.ships) {
    if (!ship.alive || ship.pilot) continue;
    for (const side of [-1, 1] as const) {
      if (!(side < 0 ? ship.jousterLeft : ship.jousterRight)) continue;
      const [a, b] = bladeSegment(ship, side);
      for (const mine of world.mines) if (pointSegmentDistance(mine, a, b) < 12) triggerMine(world, mine, 0.1);
      for (const crate of world.crates) if (crate.hp > 0 && segmentRect(a, b, crate, 3) !== null) breakCrate(world, crate);
      const target = world.ships.find(t => t.alive && isRival(world, ship.id, t.id) && t.shield <= 0 && pointSegmentDistance(t, a, b) < hitRadius(t) + 3);
      if (!target) continue;
      hitShip(world, target, ship.id, "pierce");
      if (side < 0) ship.jousterLeft = false; else ship.jousterRight = false;
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      burst(world, middle.x, middle.y, POWERUPS.jouster.color, 18, 220);
      callout(world, middle.x, middle.y - 30, "JOUST!", POWERUPS.jouster.color, 0.8);
      world.events.push({ type: "joust", player: ship.id });
    }
  }
}

// The blast hits every rival in range (not through cover) like a bullet would; the shooter is never caught.
function explodeMissile(world: World, missile: Missile) {
  missile.life = 0;
  world.blasts.push({ x: missile.x, y: missile.y, owner: missile.owner, radius: MISSILE_BLAST, life: 0.45, color: POWERUPS.missile.color });
  burst(world, missile.x, missile.y, POWERUPS.missile.color, 22, 240);
  burst(world, missile.x, missile.y, "#ffd36e", 12, 180);
  ring(world, missile.x, missile.y, "#ffd36e", 8, 200, 0.25, 3);
  shake(world, 5);
  world.events.push({ type: "blast", player: missile.owner });
  const cover = solidWalls(world), ball = world.ball;
  for (const crate of world.crates) if (crate.hp > 0 && circleRect(missile, MISSILE_BLAST * 0.6, crate)) damageCrate(world, crate.id);
  if (ball && Math.hypot(ball.x - missile.x, ball.y - missile.y) < MISSILE_BLAST + ball.radius) pushBall(world, ball.x - missile.x, ball.y - missile.y, 420);
  for (const target of world.ships) {
    if (!target.alive || !isRival(world, missile.owner, target.id) || Math.hypot(target.x - missile.x, target.y - missile.y) > MISSILE_BLAST + hitRadius(target)) continue;
    if (cover.some(r => segmentRect(missile, target, r) !== null)) continue;
    hitShip(world, target, missile.owner);
  }
}

// Missiles chase the nearest rival (re-targeting if theirs is gone), aiming where it's heading,
// and burst on ships, walls, the ball or the arena edge.
export function updateMissiles(world: World, dt: number) {
  const walls = solidWalls(world), wrap = getArena(world.mapId).wrap;
  for (const m of world.missiles) {
    m.life -= dt;
    if (m.life <= 0) { explodeMissile(world, m); continue; }
    let target = m.target === null ? null : world.ships[m.target];
    if (!target?.alive) { target = nearestRival(world, m, m.owner); m.target = target?.id ?? null; }
    if (target) {
      const lead = Math.min(Math.hypot(target.x - m.x, target.y - m.y) / m.speed, 0.6);
      const aim = { x: target.x + target.vx * lead, y: target.y + target.vy * lead };
      const difference = wrapAngle(Math.atan2(aim.y - m.y, aim.x - m.x) - m.angle + Math.PI) - Math.PI;
      m.angle = wrapAngle(m.angle + clamp(difference, -MISSILE_TURN * dt, MISSILE_TURN * dt));
    }
    m.speed = Math.min(MISSILE_SPEED, m.speed + MISSILE_ACCELERATION * dt);
    const nx = Math.cos(m.angle), ny = Math.sin(m.angle);
    m.x += nx * m.speed * dt; m.y += ny * m.speed * dt;
    if (world.random() < 0.7) world.particles.push({ x: m.x - nx * 10, y: m.y - ny * 10, vx: (world.random() - 0.5) * 30, vy: (world.random() - 0.5) * 30, life: 0.45, maxLife: 0.45, size: 3, color: "#8b8fa8" });
    if (wrap) { m.x = wrapCoordinate(m.x, world.width); m.y = wrapCoordinate(m.y, world.height); }
    else if (m.x < 10 || m.x > world.width - 10 || m.y < 10 || m.y > world.height - 10) { explodeMissile(world, m); continue; }
    // Back off a wall before bursting so the blast isn't hidden behind it.
    const wall = walls.find(r => circleRect(m, 6, r));
    if (wall) { m.x -= nx * 8; m.y -= ny * 8; explodeMissile(world, m); continue; }
    const hit = world.ships.find(s => s.alive && isRival(world, m.owner, s.id) && Math.hypot(s.x - m.x, s.y - m.y) < hitRadius(s) + 6);
    if (hit) { explodeMissile(world, m); continue; }
    const ball = world.ball;
    if (ball && Math.hypot(ball.x - m.x, ball.y - m.y) < ball.radius + 6) { pushBall(world, nx, ny, 520); explodeMissile(world, m); }
  }
  world.missiles = world.missiles.filter(m => m.life > 0);
}
