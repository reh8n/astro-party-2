import {
  BANK_TURN, DASH_COOLDOWN, DASH_SPEED, DASH_TIME, HOLE_PILOT_PULL, HOLE_SHIP_PULL, LEVEL_DONE, LEVEL_RATE, MAX_SPEED, PILOT_DRAG, PILOT_RADIUS, PILOT_SPEED,
  PILOT_THRUST, PILOT_TURN, PILOT_YAW_RATE, PITCH_RATE, ROLL_RATE, RUDDER_RATE, SHIP_RADIUS, STICK_DEADZONE, THROTTLE_DOWN, THROTTLE_UP, VELOCITY_FOLLOW, WALL_BOUNCE,
} from "./config";
import type { MapDef3 } from "./maps";
import {
  addScaled, axisAngle, boxMax, boxMin, clamp, distance, dot, forwardOf, headingOf, length, quatAngle, quatFromYawPitch, quatMultiply, quatNormalize, quatSlerp,
  rightOf, scale, sub, type Box, type Quat, type V3,
} from "./vec";

// Each player's own device flies its own ship (so first person feels instant) and reports where it is to the Mac.
// The Mac decides everything else: hits, pickups, scores. This file is the shared flight model.

// Plane-style input, each -1..1 after the dead zone. pitch > 0 noses up (stick pulled down), roll > 0 rolls right,
// yaw > 0 is right rudder (R1). up and down are the R2 and L2 triggers (0..1). dash is ○ and level is △, true only on
// the frame the button went down.
export type FlightInput = { pitch: number; yaw: number; roll: number; up: number; down: number; dash: boolean; level?: boolean };
export const idleInput = (): FlightInput => ({ pitch: 0, yaw: 0, roll: 0, up: 0, down: 0, dash: false, level: false });
// leveling: △ was tapped and the ship is still swinging level (moving the stick takes over again).
export type Body = { p: V3; v: V3; q: Quat; throttle: number; dashTime: number; dashCooldown: number; leveling?: boolean };
// What the Mac says about the world that changes how you fly.
// boost: SPEED pickup multiplier. slow: glue (0.2) or 1. frozen: the countdown (you can look around but not move).
// turnScale: the player's own TURN sensitivity (0.5–2, default 1): how fast stick and rudder input turn the plane.
export type FlightEnv = { map: MapDef3; crates: boolean[]; pilot: boolean; reversed: boolean; boost: number; slow: number; frozen: boolean; turnScale?: number };

// Dead zone plus a gentle curve, so small stick moves aim finely and full tilt still turns fast.
export function shapeStick(value: number) {
  const magnitude = Math.abs(value);
  if (magnitude < STICK_DEADZONE) return 0;
  const t = (Math.min(1, magnitude) - STICK_DEADZONE) / (1 - STICK_DEADZONE);
  return Math.sign(value) * (0.35 * t + 0.65 * t * t);
}

export const radiusFor = (pilot: boolean) => pilot ? PILOT_RADIUS : SHIP_RADIUS;
// Cover a body bumps into: the map's blocks and every crate still standing.
export function solidBoxes(map: MapDef3, crates: boolean[]): Box[] {
  return crates.length ? [...map.blocks, ...map.crates.filter((_, i) => crates[i] !== false)] : [...map.blocks, ...map.crates];
}

// Push a sphere out of a box and bounce its velocity off the face it hit. Returns true on contact.
export function resolveBox(p: V3, v: V3, radius: number, b: Box) {
  const min = boxMin(b), max = boxMax(b);
  const q: V3 = [clamp(p[0], min[0], max[0]), clamp(p[1], min[1], max[1]), clamp(p[2], min[2], max[2])];
  let n = sub(p, q), d = length(n), overlap: number;
  if (d >= radius) return false;
  if (d > 1e-6) { n = scale(n, 1 / d); overlap = radius - d; }
  else {
    // The center is inside the box: leave by the nearest face.
    const faces = [
      { d: p[0] - min[0], n: [-1, 0, 0] }, { d: max[0] - p[0], n: [1, 0, 0] },
      { d: p[1] - min[1], n: [0, -1, 0] }, { d: max[1] - p[1], n: [0, 1, 0] },
      { d: p[2] - min[2], n: [0, 0, -1] }, { d: max[2] - p[2], n: [0, 0, 1] },
    ].sort((a, c) => a.d - c.d);
    n = faces[0].n as V3; overlap = radius + faces[0].d;
  }
  for (let i = 0; i < 3; i++) p[i] += n[i] * (overlap + 0.1);
  const into = dot(v, n);
  if (into < 0) for (let i = 0; i < 3; i++) v[i] -= (1 + WALL_BOUNCE) * into * n[i];
  return true;
}

// Keep a sphere inside the room, bouncing off the deck, glass and ceiling.
export function keepInRoom(p: V3, v: V3, radius: number, size: V3) {
  let bumped = false;
  for (let i = 0; i < 3; i++) {
    if (p[i] < radius) { p[i] = radius; if (v[i] < 0) v[i] = -v[i] * WALL_BOUNCE; bumped = true; }
    else if (p[i] > size[i] - radius) { p[i] = size[i] - radius; if (v[i] > 0) v[i] = -v[i] * WALL_BOUNCE; bumped = true; }
  }
  return bumped;
}

// Black hole pull: stronger the closer you are, nothing outside its reach.
export function holePull(map: MapDef3, p: V3, strength: number): V3 {
  const hole = map.hole;
  if (!hole) return [0, 0, 0];
  const toward = sub(hole.c, p), d = length(toward);
  if (d >= hole.reach || d < 1e-6) return [0, 0, 0];
  return scale(toward, strength * (1 - d / hole.reach) / d);
}

// Advance one body by dt. Returns "dash" on the frame a dash starts and "bump" when it hits something.
export function stepFlight(b: Body, input: FlightInput, env: FlightEnv, dt: number): { dashed: boolean; bumped: boolean } {
  steer(b, input, env, dt);
  return moveBody(b, input, env, dt);
}
// Everything but turning: throttle, dash, speed, the black hole's pull, and bouncing off cover. Computer pilots turn
// their own way and then call this.
export function moveBody(b: Body, input: FlightInput, env: FlightEnv, dt: number): { dashed: boolean; bumped: boolean } {
  b.dashCooldown = Math.max(0, b.dashCooldown - dt);
  b.dashTime = Math.max(0, b.dashTime - dt);
  const forward = forwardOf(b.q);
  let dashed = false;
  if (env.frozen) { b.v = [0, 0, 0]; b.throttle = clamp(b.throttle + (input.up * THROTTLE_UP - input.down * THROTTLE_DOWN) * dt, 0, 1); return { dashed, bumped: false }; }
  if (env.pilot) {
    // Pilots paddle: R2 pushes along the facing, L2 brakes, and they drift to a stop.
    b.v = addScaled(b.v, forward, input.up * PILOT_THRUST * dt);
    b.v = scale(b.v, Math.exp(-(PILOT_DRAG + input.down * 3) * dt));
    const speed = length(b.v);
    if (speed > PILOT_SPEED) b.v = scale(b.v, PILOT_SPEED / speed);
    b.v = addScaled(b.v, holePull(env.map, b.p, HOLE_PILOT_PULL), dt);
  } else {
    b.throttle = clamp(b.throttle + (input.up * THROTTLE_UP - input.down * THROTTLE_DOWN) * dt, 0, 1);
    if (input.dash && b.dashCooldown <= 0) {
      b.v = scale(forward, DASH_SPEED); b.dashTime = DASH_TIME; b.dashCooldown = DASH_COOLDOWN; dashed = true;
    } else if (b.dashTime <= 0) {
      // Velocity swings round toward the nose, so turns drift a little and bounces settle quickly.
      const target = scale(forward, MAX_SPEED * b.throttle * env.boost), blend = 1 - Math.exp(-VELOCITY_FOLLOW * dt);
      b.v = addScaled(b.v, sub(target, b.v), blend);
    }
    b.v = addScaled(b.v, holePull(env.map, b.p, HOLE_SHIP_PULL), dt);
  }
  b.p = addScaled(b.p, b.v, dt * env.slow);
  const radius = radiusFor(env.pilot);
  let bumped = keepInRoom(b.p, b.v, radius, env.map.size);
  for (const box of solidBoxes(env.map, env.crates)) if (resolveBox(b.p, b.v, radius, box)) { bumped = true; b.dashTime = 0; }
  return { dashed, bumped };
}

// The level pose for △: same heading, wings flat, nose on the horizon.
export const levelPose = (q: Quat) => quatFromYawPitch(headingOf(q));
// How far the wings are banked: +1 right wing straight down, -1 left wing down, 0 flat.
export const bankOf = (q: Quat) => -rightOf(q)[1];

// Turning. Ships: pitch about the right wing, roll about the nose, rudder about the belly, and a banked ship turns
// toward its low wing like a plane. Pilots turn with the stick instead of rolling. △ swings the ship level.
function steer(b: Body, input: FlightInput, env: FlightEnv, dt: number) {
  const flip = env.reversed ? -1 : 1, turn = env.pilot ? PILOT_TURN : 1, feel = env.turnScale ?? 1;
  const stick = Math.max(Math.abs(input.pitch), Math.abs(input.roll), Math.abs(input.yaw));
  if (input.level) b.leveling = true;
  if (b.leveling && stick > 0.3 && !input.level) b.leveling = false;
  if (b.leveling) {
    const target = levelPose(b.q);
    b.q = quatSlerp(b.q, target, 1 - Math.exp(-LEVEL_RATE * dt));
    if (quatAngle(b.q, target) < LEVEL_DONE) { b.q = target; b.leveling = false; }
    return;
  }
  const pitch = axisAngle([1, 0, 0], input.pitch * flip * PITCH_RATE * turn * feel * dt);
  const sideways = env.pilot
    ? axisAngle([0, 1, 0], -input.roll * flip * PILOT_YAW_RATE * feel * dt)
    : axisAngle([0, 0, 1], -input.roll * flip * ROLL_RATE * feel * dt);
  const rudder = axisAngle([0, 1, 0], -input.yaw * flip * RUDDER_RATE * turn * feel * dt);
  b.q = quatNormalize(quatMultiply(quatMultiply(quatMultiply(b.q, pitch), sideways), rudder));
  if (!env.pilot && !env.frozen) {
    // Banked flight turns toward the low wing (about the room's up axis), less so with the nose pointing up or down.
    const forward = forwardOf(b.q), level = Math.hypot(forward[0], forward[2]);
    b.q = quatNormalize(quatMultiply(axisAngle([0, 1, 0], -bankOf(b.q) * BANK_TURN * level * dt), b.q));
  }
}

// Is a spot clear for a hull: inside the room, out of every box, and away from a black hole's core?
export function openSpot(map: MapDef3, crates: boolean[], p: V3, radius = SHIP_RADIUS + 4) {
  for (let i = 0; i < 3; i++) if (p[i] < radius || p[i] > map.size[i] - radius) return false;
  if (map.hole && distance(p, map.hole.c) < map.hole.core + 90) return false;
  return !solidBoxes(map, crates).some(b => {
    const min = boxMin(b), max = boxMax(b);
    const q: V3 = [clamp(p[0], min[0], max[0]), clamp(p[1], min[1], max[1]), clamp(p[2], min[2], max[2])];
    return distance(p, q) < radius;
  });
}
