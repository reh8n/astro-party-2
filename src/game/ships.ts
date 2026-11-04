import { BOOST_REFILL, BOOST_SPEED, BOOST_TIME, DASH_SPEED, DASH_TIME, FINE_SPEED, STICK_DEADZONE, DOUBLE_TAP_WINDOW, FLIGHT_SPEED, MAX_SHOTS, PILOT_SPEED, PILOT_THRUST, PILOT_TURN_RATE, PLAYERS, RELOAD_TIME, SHIP_CLASSES, SHIP_RADIUS, STEROID_PILOT_SPEED, STEROID_PILOT_THRUST, TAP_MAX, TURN_RATE, WORLD_H, WORLD_W } from "./config";
import { getArena, solidWalls, wrapCoordinate } from "./arena";
import { burst, ghost, ring } from "./effects";
import { clamp, circleRect, wrapAngle } from "./geometry";
import { glueSlow } from "./glue";
import { JUGGERNAUT_SPEED } from "./modes";
import { SPEED_MULTIPLIER } from "./powerups";
import { hitRadius, hitShip } from "./scoring";
import type { Input, Rect, Ship, ShipClass, Vec, World } from "./types";
import { fireWeapon, updateLaser, updateTurret } from "./weapons";

export function createShip(id: number, x: number, y: number, angle = Math.atan2(WORLD_H / 2 - y, WORLD_W / 2 - x), shipClass: ShipClass = "classic"): Ship {
  return {
    shipClass, armor: SHIP_CLASSES[shipClass].armor, warpCooldown: 0, size: 1,
    id, x, y, vx: Math.cos(angle) * FLIGHT_SPEED, vy: Math.sin(angle) * FLIGHT_SPEED, angle, score: 0, alive: true, shield: 1.4, fireCooldown: 0, turning: false,
    pilot: false, pilotTime: 0, thrusting: false, shots: MAX_SHOTS, reload: 0,
    speedTime: 0, weapon: null, ammo: 0, laserTime: 0, turretAngle: angle,
    jousterLeft: false, jousterRight: false, cannons: false, forceField: 0,
    fuel: 1, fuelLocked: false, dashHeld: false, dashTime: 0, heldSide: 0, moveHoldTime: 0, tapWindow: 0, tapAngle: angle, tapSide: 0,
  };
}
// Ships turn right, or left while Reverse All is active. Dashes snap toward the turning side.
export const turnDirection = (world: World) => world.reversed ? -1 : 1;
// Which way the turn controls ask to turn: 1 = right, -1 = left, 0 = neither (or both at once).
// With one-way steering every turn control turns right.
export function turnSide(world: World, input: Input) {
  const right = input.move || (world.steering === "one" && !!input.left), left = world.steering !== "one" && !!input.left;
  return right === left ? 0 : right ? 1 : -1;
}
const stickStyle = (world: World) => world.steering === "aim" || world.steering === "drive";
// The stick's direction, if it's pushed past the dead zone in a stick style.
function stickAngle(world: World, input: Input) {
  const stick = stickStyle(world) ? input.stick : undefined;
  return stick && Math.hypot(stick.x, stick.y) > STICK_DEADZONE ? Math.atan2(stick.y, stick.x) : null;
}
// Turn toward a stick direction at the normal rate, the short way round (the long way while Reverse All is on).
function turnToward(world: World, s: Ship, angle: number, rate: number, dt: number) {
  const difference = wrapAngle(angle - s.angle + Math.PI) - Math.PI, step = rate * dt;
  s.angle = wrapAngle(s.angle + (world.reversed ? -Math.sign(difference) * step : Math.max(-step, Math.min(step, difference))));
}

function resolveWall(s: Ship, r: Rect, radius = hitRadius(s)) {
  if (!circleRect(s, radius, r)) return;
  const qx = clamp(s.x, r.x, r.x + r.w), qy = clamp(s.y, r.y, r.y + r.h);
  const dx = s.x - qx, dy = s.y - qy, d = Math.hypot(dx, dy);
  let nx: number, ny: number, overlap: number;
  if (d > 0.0001) { nx = dx / d; ny = dy / d; overlap = radius - d; }
  else {
    const choices = [
      { d: s.x - r.x, nx: -1, ny: 0 }, { d: r.x + r.w - s.x, nx: 1, ny: 0 },
      { d: s.y - r.y, nx: 0, ny: -1 }, { d: r.y + r.h - s.y, nx: 0, ny: 1 },
    ].sort((a, b) => a.d - b.d);
    nx = choices[0].nx; ny = choices[0].ny; overlap = radius + choices[0].d;
  }
  s.x += nx * (overlap + 0.1); s.y += ny * (overlap + 0.1);
  const dot = s.vx * nx + s.vy * ny;
  if (dot < 0) { s.vx -= 1.55 * dot * nx; s.vy -= 1.55 * dot * ny; }
  s.dashTime = 0;
}

// Keep a ship or pilot on the field: wrap maps loop the edges, others bounce off them.
function keepInBounds(world: World, s: Ship) {
  if (getArena(world.mapId).wrap) { s.x = wrapCoordinate(s.x, world.width); s.y = wrapCoordinate(s.y, world.height); return; }
  const margin = hitRadius(s) + 10;
  if (s.x < margin || s.x > world.width - margin) { s.x = clamp(s.x, margin, world.width - margin); s.vx *= -0.65; }
  if (s.y < margin || s.y > world.height - margin) { s.y = clamp(s.y, margin, world.height - margin); s.vy *= -0.65; }
}

// Dash: snap 90° toward the tapped side and burst along the new heading.
function dash(world: World, s: Ship, side: number) { dashTo(world, s, wrapAngle(s.tapAngle + side * turnDirection(world) * Math.PI / 2)); }
function dashTo(world: World, s: Ship, angle: number) {
  s.angle = angle;
  s.vx = Math.cos(s.angle) * DASH_SPEED; s.vy = Math.sin(s.angle) * DASH_SPEED;
  s.dashTime = DASH_TIME;
  ghost(world, s, PLAYERS[s.id].color, 0.35);
  burst(world, s.x - s.vx * 0.03, s.y - s.vy * 0.03, PLAYERS[s.id].color, 10, 120);
  world.events.push({ type: "dash", player: s.id });
}

// Where a pilot's new ship appears: right where the pilot is if a hull fits there, otherwise the nearest spot that does.
// (A pilot squeezed against a wall or between crates used to wait until it drifted clear.)
export function rebuildSpot(world: World, s: Ship): Vec | null {
  const definition = getArena(world.mapId), walls = solidWalls(world), margin = SHIP_RADIUS + 12;
  const open = (p: Vec) => (definition.wrap || (p.x >= margin && p.x <= world.width - margin && p.y >= margin && p.y <= world.height - margin))
    && !walls.some(r => circleRect(p, SHIP_RADIUS + 2, r)) && !(definition.holes ?? []).some(h => Math.hypot(p.x - h.x, p.y - h.y) < h.core + 60);
  if (open(s)) return { x: s.x, y: s.y };
  for (let radius = 6; radius <= 300; radius += 6) for (let i = 0; i < 24; i++) {
    const angle = i / 24 * Math.PI * 2, p = { x: s.x + Math.cos(angle) * radius, y: s.y + Math.sin(angle) * radius };
    if (open(p)) return p;
  }
  return null;
}

// Pilots paddle around: MOVE turns, SHOOT thrusts. They rebuild a ship if they survive long enough.
function updatePilot(world: World, s: Ship, input: Input, dt: number) {
  s.pilotTime -= dt;
  const side = turnSide(world, input), top = world.steroids ? STEROID_PILOT_SPEED : PILOT_SPEED, thrust = world.steroids ? STEROID_PILOT_THRUST : PILOT_THRUST;
  const aim = stickAngle(world, input), stick = input.stick ? Math.hypot(input.stick.x, input.stick.y) : 0;
  // With STICK DRIVE a pilot also paddles by pushing the stick.
  const thrusting = input.shoot || (world.steering === "drive" && aim !== null && stick > 0.5);
  s.turning = side !== 0 || aim !== null; s.thrusting = thrusting;
  if (side) s.angle = wrapAngle(s.angle + side * turnDirection(world) * PILOT_TURN_RATE * dt);
  else if (aim !== null) turnToward(world, s, aim, PILOT_TURN_RATE, dt);
  if (thrusting) { s.vx += Math.cos(s.angle) * thrust * dt; s.vy += Math.sin(s.angle) * thrust * dt; }
  const speed = Math.hypot(s.vx, s.vy);
  if (speed > top) { s.vx *= top / speed; s.vy *= top / speed; }
  const drag = Math.exp(-1.6 * dt);
  s.vx *= drag; s.vy *= drag;
  const slow = glueSlow(world, s);
  s.x += s.vx * dt * slow; s.y += s.vy * dt * slow;
  keepInBounds(world, s);
  for (const wall of solidWalls(world)) resolveWall(s, wall);
  const spot = s.pilotTime <= 0 ? rebuildSpot(world, s) : null;
  if (spot) {
    Object.assign(s, spot, { pilot: false, pilotTime: 0, shield: 1.4, thrusting: false, shots: MAX_SHOTS, reload: 0, armor: SHIP_CLASSES[s.shipClass].armor, vx: Math.cos(s.angle) * FLIGHT_SPEED, vy: Math.sin(s.angle) * FLIGHT_SPEED, heldSide: side, tapWindow: 0 });
    ring(world, s.x, s.y, PLAYERS[s.id].color, 40, -90, 0.35, 3);
    burst(world, s.x, s.y, PLAYERS[s.id].color, 14, 100);
    world.events.push({ type: "rebuild", player: s.id });
  }
}

export function updateShip(world: World, s: Ship, input: Input, dt: number) {
  if (!s.alive) return;
  s.shield = Math.max(0, s.shield - dt);
  if (s.pilot) { updatePilot(world, s, input, dt); return; }
  s.fireCooldown = Math.max(0, s.fireCooldown - dt);
  s.speedTime = Math.max(0, s.speedTime - dt);
  s.forceField = Math.max(0, s.forceField - dt);
  s.dashTime = Math.max(0, s.dashTime - dt);
  // Double-tap timing follows real time, so dashing feels the same at any game speed.
  const realDt = dt / world.timeScale;
  s.tapWindow = Math.max(0, s.tapWindow - realDt);
  if (s.shots < MAX_SHOTS) { s.reload += dt; if (s.reload >= RELOAD_TIME) { s.shots++; s.reload -= RELOAD_TIME; } }
  else s.reload = 0;
  const side = turnSide(world, input);
  if (side !== s.heldSide) {
    // Letting go of a short tap opens a window; tapping the same side again inside it dashes that way.
    if (s.heldSide !== 0 && s.moveHoldTime <= TAP_MAX) { s.tapWindow = DOUBLE_TAP_WINDOW; s.tapSide = s.heldSide; }
    if (side !== 0) {
      // No cooldown, but the press that dashes can't also start the next double tap.
      if (s.tapWindow > 0 && s.tapSide === side) { dash(world, s, side); s.moveHoldTime = Infinity; }
      else { s.tapAngle = s.angle; s.moveHoldTime = 0; }
      s.tapWindow = 0;
    }
  }
  s.heldSide = side;
  if (side) s.moveHoldTime += realDt;
  // Stick styles: ○ dashes toward the stick (straight ahead if it's centred), once per press.
  const aim = stickAngle(world, input);
  if (stickStyle(world)) { if (input.dash && !s.dashHeld) dashTo(world, s, aim ?? s.angle); s.dashHeld = !!input.dash; }
  // Classic controls: ships always fly forward; holding a turn control turns. Otherwise the stick turns the ship to face it.
  s.turning = side !== 0 || aim !== null;
  if (side && s.dashTime <= 0) s.angle = wrapAngle(s.angle + side * turnDirection(world) * TURN_RATE * dt);
  else if (aim !== null && s.dashTime <= 0) turnToward(world, s, aim, TURN_RATE, dt);
  const nx = Math.cos(s.angle), ny = Math.sin(s.angle);
  let speed = FLIGHT_SPEED * SHIP_CLASSES[s.shipClass].speed * (s.speedTime > 0 ? SPEED_MULTIPLIER : 1) * (s.size > 1 ? JUGGERNAUT_SPEED : 1);
  // STICK DRIVE (controllers only): how far the stick is pushed sets the speed; let go and the ship stops.
  let boosting = false;
  if (world.steering === "drive" && input.stick) {
    const push = Math.min(1, Math.hypot(input.stick.x, input.stick.y));
    let throttle = push > STICK_DEADZONE ? (push - STICK_DEADZONE) / (1 - STICK_DEADZONE) : 0;
    if (input.fine) throttle *= FINE_SPEED;
    boosting = !!input.boost && !s.fuelLocked && throttle > 0;
    if (boosting) { throttle *= BOOST_SPEED; s.fuel = Math.max(0, s.fuel - dt / BOOST_TIME); if (s.fuel <= 0) s.fuelLocked = true; }
    speed *= throttle;
  }
  if (!boosting) { s.fuel = Math.min(1, s.fuel + dt / BOOST_REFILL); if (s.fuel >= 0.25) s.fuelLocked = false; }
  if (s.dashTime > 0) { if (Math.round(s.dashTime * 60) % 2 === 0) ghost(world, s, PLAYERS[s.id].color); }
  else {
    // Ease velocity toward the heading so turns drift slightly and bounces settle quickly (fast enough that steering feels instant).
    const blend = 1 - Math.exp(-12 * dt);
    s.vx += (nx * speed - s.vx) * blend; s.vy += (ny * speed - s.vy) * blend;
  }
  // Glue puddles cut a rival's movement to 20% while it's inside one.
  const slow = glueSlow(world, s);
  s.x += s.vx * dt * slow; s.y += s.vy * dt * slow;
  keepInBounds(world, s);
  for (const wall of solidWalls(world)) resolveWall(s, wall);
  updateTurret(world, s, dt);
  updateLaser(world, s, dt);
  if (input.shoot && s.fireCooldown <= 0 && s.laserTime <= 0) fireWeapon(world, s);
}

export function collideShips(world: World) {
  for (let i = 0; i < world.ships.length; i++) for (let j = i + 1; j < world.ships.length; j++) {
    const a = world.ships[i], b = world.ships[j];
    if (!a.alive || !b.alive || (a.pilot && b.pilot)) continue;
    const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy), reach = hitRadius(a) + hitRadius(b);
    if (dist >= reach) continue;
    // A ship that touches a pilot squashes it.
    if (a.pilot !== b.pilot) {
      const [ship, pilot] = a.pilot ? [b, a] : [a, b];
      if (hitShip(world, pilot, ship.id, "pierce")) continue;
    }
    const nx = dist > 0 ? dx / dist : 1, ny = dist > 0 ? dy / dist : 0;
    const overlap = (reach - dist) * 0.5 + 0.1;
    a.x -= nx * overlap; a.y -= ny * overlap; b.x += nx * overlap; b.y += ny * overlap;
    const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (relative < 0) { const impulse = relative * 0.85; a.vx += impulse * nx; a.vy += impulse * ny; b.vx -= impulse * nx; b.vy -= impulse * ny; }
  }
  const wrap = getArena(world.mapId).wrap;
  for (const s of world.ships) if (s.alive) {
    for (const wall of solidWalls(world)) resolveWall(s, wall);
    if (wrap) { s.x = wrapCoordinate(s.x, world.width); s.y = wrapCoordinate(s.y, world.height); continue; }
    const margin = hitRadius(s) + 10;
    s.x = clamp(s.x, margin, world.width - margin);
    s.y = clamp(s.y, margin, world.height - margin);
  }
}
