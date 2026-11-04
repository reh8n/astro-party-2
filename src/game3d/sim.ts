import { seededRandom } from "../game/config";
import { POWERUPS } from "../game/powerups";
import type { PowerupKind, WeaponKind } from "../game/types";
import {
  BLADE_BACK, BLADE_FRONT, BLADE_OUT, BLOCK_PROTECTION, BULLET_LIFE, BULLET_SPEED, CANNON_SPREAD, COLORS, CRATE_HP, CRATE_REGEN, DROPPED_LIFE, FIRE_COOLDOWN,
  GLUE_DECEL, GLUE_RADIUS, GLUE_TIME, HOLE_BULLET_PULL, JOUSTER_BOOST, LASER_BEND, LASER_DURATION, LASER_RADIUS, MAX_PICKUPS, MAX_SHOTS, MAX_SPEED,
  MINE_ARM, MINE_BLAST, MINE_DELAY, MINE_LIFE, MINE_TRIGGER, MISSILE_ACCELERATION, MISSILE_BLAST, MISSILE_LAUNCH, MISSILE_LIFE, MISSILE_SPEED, MISSILE_TURN,
  PICKUP_GRAB, PICKUP_INTERVAL, PICKUP_LIFE, PILOT_GRACE, POWERUP_KINDS_3D, PILOT_HIT_RADIUS, PILOT_REBUILD, RELOAD_TIME, REVERSE_DURATION, SCATTER_LIFE, SCATTER_PELLETS, SCATTER_SPEED,
  SHIELD_DURATION, SHIP_HIT_RADIUS, SHIP_RADIUS, SPAWN_PROTECTION, SPEED_DURATION, START_THROTTLE, TELEPORT_PROTECTION, TURRET_RANGE, TURRET_SPEED, WEAPON_AMMO,
} from "./config";
import { holePull, openSpot, radiusFor, solidBoxes } from "./flight";
import { assistedAim, updateLocks } from "./lock";
import { getMap3, type MapDef3, type MapId3 } from "./maps";
import type { Bullet3, Event3, Glob3, Mine3, Missile3, Ship3, World3 } from "./types";
import {
  add, addScaled, axisAngle, distance, forwardOf, length, normalize, pointSegmentDistance, quatFromYawPitch, rightOf, rotate, scale, segmentBox,
  segmentSphere, sphereBox, sub, turnToward, upOf, yawToward, type Quat, type V3,
} from "./vec";

// The Mac's side of a 3D match: devices report where their ships are; this decides shots, hits, pickups and rounds.

export const hitRadius = (s: Ship3) => s.pilot ? PILOT_HIT_RADIUS : SHIP_HIT_RADIUS;
const mapOf = (world: World3) => getMap3(world.map);
const crateAlive = (world: World3) => world.crates.map(c => c.hp > 0);
const cover = (world: World3) => solidBoxes(mapOf(world), crateAlive(world));
const event = (world: World3, e: Event3) => { world.events.push(e); };
const rival = (owner: number, target: Ship3) => target.id !== owner;

// Warp stamps are unique across every world (rounds, lobby rebuilds), so a device always notices a new spawn.
let lastWarp = 0;
const nextWarp = () => ++lastWarp;
// Banner ids work the same way: unique across worlds.
let lastBanner = 0;
export function setBanner(world: World3, text: string, color: string, life: number) { world.banner = { id: ++lastBanner, text, color, life }; }
// A banner's timer. Runs in every phase (also the countdown and the scoreboard, where the world isn't stepped), so a text can never get stuck.
export function tickBanner(world: World3, dt: number) { if (world.banner) { world.banner.life -= dt; if (world.banner.life <= 0) world.banner = null; } }
// Reverse All's timer: the sticks flip back by themselves.
function tickReverse(world: World3, dt: number) {
  if (!world.reversed) return;
  world.reverseTime -= dt;
  if (world.reverseTime > 0) return;
  world.reversed = false; world.reverseTime = 0;
  setBanner(world, "STICKS RESTORED", POWERUPS.reverse.color, 1.8);
}

export type WorldOptions = { practice?: boolean; powerups?: boolean; seed?: number; names?: string[]; lock?: boolean };
export function createWorld3(map: MapId3, options: WorldOptions = {}): World3 {
  const { practice = false, powerups = true, seed = Date.now(), names = [], lock = true } = options;
  return {
    map, names, practice, powerups, lockOn: lock,
    ships: [], bullets: [], missiles: [], mines: [], globs: [], puddles: [], pickups: [], beams: [],
    crates: getMap3(map).crates.map(() => ({ hp: CRATE_HP, regen: 0 })),
    reversed: false, reverseTime: 0, elapsed: 0, nextId: 1, pickupTimer: PICKUP_INTERVAL, random: seededRandom(seed),
    roundOver: false, survivor: null, events: [], banner: null,
  };
}

function clearGear(s: Ship3) {
  Object.assign(s, { speedTime: 0, weapon: null, ammo: 0, laserTime: 0, jousterLeft: false, jousterRight: false, cannons: false, forceField: 0 });
}
// Facing the middle of the room, level.
export function spawnFacing(map: MapDef3, p: V3): Quat {
  return quatFromYawPitch(yawToward(p, scale(map.size, 0.5)));
}
// Put a ship on its spawn point, fully rebuilt, with a moment of protection.
export function spawnShip(world: World3, s: Ship3, slot: number) {
  const map = mapOf(world), p: V3 = [...map.spawns[slot % map.spawns.length]], q = spawnFacing(map, p);
  clearGear(s);
  Object.assign(s, {
    p, q, v: scale(forwardOf(q), MAX_SPEED * START_THROTTLE), throttle: START_THROTTLE, alive: true, pilot: false, pilotTime: 0,
    shield: SPAWN_PROTECTION, shots: MAX_SHOTS, reload: 0, fireCooldown: 0, warp: nextWarp(), shoot: false, shootQueued: false,
  });
}
export function addShip(world: World3, id: number, slot = id, score = 0): Ship3 {
  const s: Ship3 = {
    id, p: [0, 0, 0], v: [0, 0, 0], q: [0, 0, 0, 1], throttle: START_THROTTLE, alive: true, pilot: false, pilotTime: 0, shield: 0, forceField: 0,
    shots: MAX_SHOTS, reload: 0, fireCooldown: 0, weapon: null, ammo: 0, speedTime: 0, jousterLeft: false, jousterRight: false, cannons: false,
    laserTime: 0, warp: 0, score, shoot: false, shootQueued: false,
    lockTarget: null, lock: 0, lockSeen: false, lockManual: false, lockLost: 0,
  };
  spawnShip(world, s, slot);
  world.ships.push(s);
  if (world.powerups && !world.practice && world.pickups.length === 0) for (let i = 0; i < 2; i++) spawnPickup(world, undefined, true);
  return s;
}
export const shipOf = (world: World3, id: number) => world.ships.find(s => s.id === id);

// Where a device says its ship is. Reports made before the server last moved the ship (an older warp) are ignored.
export type Pose3 = { warp: number; p: V3; q: Quat; v: V3; throttle: number; shoot: boolean };
// Reports are checked: the rotation is normalized, throttle and speed kept in range, and a jump no ship could make in
// one report is refused (the ship is warped back to where the Mac has it, so the device snaps back too).
export const MAX_POSE_SPEED = 2000, MAX_POSE_JUMP = 250;
export function applyPose(world: World3, id: number, pose: Pose3) {
  const s = shipOf(world, id);
  if (!s || !s.alive) return;
  s.shoot = pose.shoot;
  if (pose.shoot) s.shootQueued = true;
  if (pose.warp !== s.warp) return;
  const map = mapOf(world), size = Math.hypot(...pose.q);
  const p = pose.p.map((value, i) => Math.max(0, Math.min(map.size[i], value))) as V3;
  if (size < 0.5 || size > 1.5 || distance(p, s.p) > MAX_POSE_JUMP) { s.warp = nextWarp(); return; }
  const speed = length(pose.v);
  s.p = p;
  s.q = pose.q.map(value => value / size) as Quat;
  s.v = speed > MAX_POSE_SPEED ? scale(pose.v, MAX_POSE_SPEED / speed) : [...pose.v];
  s.throttle = Math.max(0, Math.min(1, pose.throttle));
}
// A device that stopped reporting (gone, or its page asleep): its ship stops firing and drifting.
export function idleShip(world: World3, id: number) {
  const s = shipOf(world, id);
  if (s) Object.assign(s, { shoot: false, shootQueued: false, v: [0, 0, 0] });
}
// A device gone for good mid-round: its ship drops out of the round (no point for anyone).
export function retireShip(world: World3, id: number) {
  const s = shipOf(world, id);
  if (s?.alive && !world.roundOver && !world.practice) destroyShip(world, s, s.id);
}

// ---------- Hits ----------
// "normal" (bullets, missile blasts): a forcefield absorbs it; a ship ejects its pilot. "pierce" (blades, ramming a pilot):
// ignores forcefields. "lethal" (lasers, mines, black hole): ignores forcefields and takes ship and pilot together.
export type HitKind = "normal" | "pierce" | "lethal";
export function hitShip(world: World3, target: Ship3, attacker: number, kind: HitKind = "normal") {
  if (!target.alive || world.roundOver || target.shield > 0) return false;
  if (world.practice) { event(world, { type: "armor", player: attacker, target: target.id, p: target.p }); target.shield = 0.3; return false; }
  if (!target.pilot && target.forceField > 0 && kind === "normal") {
    target.forceField = 0; target.shield = BLOCK_PROTECTION;
    event(world, { type: "block", player: attacker, target: target.id, p: target.p });
    return false;
  }
  if (!target.pilot && kind !== "lethal") ejectPilot(world, target, attacker);
  else destroyShip(world, target, attacker);
  return true;
}
export function ejectPilot(world: World3, s: Ship3, attacker?: number) {
  // An unused weapon tumbles out of the wreck for anyone to grab.
  if (s.weapon && world.powerups) world.pickups.push({ id: world.nextId++, kind: s.weapon, p: [...s.p], life: DROPPED_LIFE });
  clearGear(s);
  const kick = randomDirection(world);
  Object.assign(s, { pilot: true, pilotTime: PILOT_REBUILD, shield: PILOT_GRACE, v: addScaled(scale(s.v, 0.3), kick, 80), warp: nextWarp(), shoot: false });
  event(world, { type: "eject", player: attacker, target: s.id, p: [...s.p] });
}
export function destroyShip(world: World3, target: Ship3, attacker: number) {
  if (!target.alive || world.roundOver) return;
  clearGear(target);
  Object.assign(target, { alive: false, pilot: false, shoot: false, v: [0, 0, 0] });
  const scorer = shipOf(world, attacker);
  if (scorer && attacker !== target.id) scorer.score++;
  event(world, { type: "hit", player: attacker, target: target.id, p: [...target.p] });
}
// The room itself took them out: no point for anyone.
function hazardKill(world: World3, s: Ship3) {
  if (!s.alive || world.roundOver || world.practice) return;
  event(world, { type: "void", target: s.id, p: [...s.p] });
  destroyShip(world, s, s.id);
}

function randomDirection(world: World3): V3 {
  const y = world.random() * 2 - 1, angle = world.random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
  return [Math.cos(angle) * r, y, Math.sin(angle) * r];
}
// Directions spread evenly over a sphere (for SCATTER).
export function sphereDirections(count: number): V3[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (i + 0.5) * 2 / count, r = Math.sqrt(1 - y * y), angle = i * golden;
    return [Math.cos(angle) * r, y, Math.sin(angle) * r] as V3;
  });
}
function lineOfSight(world: World3, a: V3, b: V3) {
  return !cover(world).some(box => { const t = segmentBox(a, b, box); return t !== null && t < 1; });
}
function nearestRival(world: World3, from: V3, owner: number, range = Infinity, sight = false) {
  let best: Ship3 | null = null, closest = range;
  for (const s of world.ships) {
    if (!s.alive || !rival(owner, s)) continue;
    const d = distance(s.p, from);
    if (d < closest && (!sight || lineOfSight(world, from, s.p))) { best = s; closest = d; }
  }
  return best;
}

// ---------- Weapons ----------
function bullet(world: World3, s: Ship3, direction: V3, speed = BULLET_SPEED, life = BULLET_LIFE) {
  world.bullets.push({ id: world.nextId++, owner: s.id, p: addScaled(s.p, direction, 18), v: addScaled(scale(direction, speed), s.v, 0.2), life });
}
export function fireWeapon(world: World3, s: Ship3) {
  const forward = forwardOf(s.q), weapon = s.weapon;
  // Normal fire needs a loaded round; weapon pickups carry their own charges.
  if (!weapon && s.shots <= 0) return;
  s.shield = 0;
  if (weapon === "laser") {
    s.laserTime = LASER_DURATION; s.fireCooldown = LASER_DURATION + 0.15;
    event(world, { type: "laser", player: s.id, p: [...s.p] });
    updateLaser(world, s, 0);
  } else if (weapon === "mine") {
    let p = addScaled(s.p, forward, -30);
    if (!openSpot(mapOf(world), crateAlive(world), p, 12)) p = [...s.p];
    world.mines.push({ id: world.nextId++, owner: s.id, p, age: 0, fuse: null });
    s.fireCooldown = 0.4;
    event(world, { type: "mine", player: s.id, p });
  } else if (weapon === "missile") {
    world.missiles.push({ id: world.nextId++, owner: s.id, p: addScaled(s.p, forward, 24), d: forward, speed: MISSILE_LAUNCH, life: MISSILE_LIFE, target: nearestRival(world, s.p, s.id)?.id ?? null });
    s.fireCooldown = 0.45;
    event(world, { type: "missile", player: s.id, p: [...s.p] });
  } else if (weapon === "glue") {
    world.globs.push({ id: world.nextId++, owner: s.id, p: addScaled(s.p, forward, SHIP_RADIUS + 14), v: scale(forward, Math.max(length(s.v), 220)) });
    s.fireCooldown = 0.4;
    event(world, { type: "glue", player: s.id, p: [...s.p] });
  } else if (weapon === "scatter") {
    for (const direction of sphereDirections(SCATTER_PELLETS)) bullet(world, s, direction, SCATTER_SPEED, SCATTER_LIFE);
    s.fireCooldown = 0.45;
    event(world, { type: "scatter", player: s.id, p: [...s.p] });
  } else if (weapon === "turret") {
    const target = nearestRival(world, s.p, s.id, TURRET_RANGE, true);
    let direction = forward;
    if (target) { const lead = distance(target.p, s.p) / TURRET_SPEED; direction = normalize(sub(addScaled(target.p, target.v, lead), s.p)); }
    bullet(world, s, direction, TURRET_SPEED);
    s.fireCooldown = 0.3;
    event(world, { type: "fire", player: s.id, p: [...s.p] });
  } else {
    // Normal shots get the target lock's gentle aim help.
    const aim = assistedAim(world, s);
    bullet(world, s, aim);
    if (s.cannons) for (const side of [-1, 1]) bullet(world, s, rotate(axisAngle(upOf(s.q), side * CANNON_SPREAD), aim));
    s.shots--; s.fireCooldown = FIRE_COOLDOWN;
    event(world, { type: "fire", player: s.id, p: [...s.p] });
  }
  if (weapon) { s.ammo--; if (s.ammo <= 0) { s.ammo = 0; s.weapon = null; } }
}

// The beam runs straight from the nose to the glass (through cover), bent and maybe swallowed by a black hole.
export function laserPath(world: World3, s: Ship3): V3[] {
  const map = mapOf(world), points: V3[] = [[...s.p]];
  let p: V3 = [...s.p], d = forwardOf(s.q);
  if (!map.hole) {
    // Straight to the glass.
    let t = Infinity;
    for (let axis = 0; axis < 3; axis++) {
      if (d[axis] > 1e-6) t = Math.min(t, (map.size[axis] - p[axis]) / d[axis]);
      else if (d[axis] < -1e-6) t = Math.min(t, -p[axis] / d[axis]);
    }
    return [...points, addScaled(p, d, Number.isFinite(t) ? t : 0)];
  }
  for (let i = 0; i < 300; i++) {
    p = addScaled(p, d, 20);
    if (p.some((value, axis) => value < 0 || value > map.size[axis])) { points.push(p.map((value, axis) => Math.max(0, Math.min(map.size[axis], value))) as V3); break; }
    const toward = sub(map.hole.c, p), dist = length(toward);
    if (dist < map.hole.core) { points.push(p); break; }
    if (dist < map.hole.reach) d = normalize(addScaled(d, toward, LASER_BEND * (1 - dist / map.hole.reach) / dist));
    if (i % 3 === 2) points.push(p);
  }
  return points;
}
function updateLaser(world: World3, s: Ship3, dt: number) {
  if (s.laserTime <= 0) return;
  s.laserTime = Math.max(0, s.laserTime - dt);
  const path = laserPath(world, s), map = mapOf(world);
  world.beams.push({ owner: s.id, points: path });
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    for (const target of world.ships) if (target.alive && rival(s.id, target) && pointSegmentDistance(target.p, a, b) < hitRadius(target) + LASER_RADIUS) hitShip(world, target, s.id, "lethal");
    map.crates.forEach((box, index) => { if (world.crates[index].hp > 0 && segmentBox(a, b, box) !== null) breakCrate(world, index); });
    for (const mine of world.mines) if (pointSegmentDistance(mine.p, a, b) < 16) triggerMine(world, mine, 0.1);
  }
}

function breakCrate(world: World3, index: number) {
  const crate = world.crates[index];
  if (crate.hp <= 0) return;
  crate.hp = 0; crate.regen = CRATE_REGEN;
  event(world, { type: "crate", p: [...mapOf(world).crates[index].c] });
}
function damageCrate(world: World3, index: number) {
  const crate = world.crates[index];
  if (crate.hp <= 1) breakCrate(world, index);
  else crate.hp--;
}

function triggerMine(world: World3, mine: Mine3, delay = MINE_DELAY) {
  if (mine.fuse !== null && mine.fuse <= delay) return;
  if (mine.fuse === null) event(world, { type: "beep", player: mine.owner, p: [...mine.p] });
  mine.fuse = delay;
}
// Blasts hit everything in range that isn't behind cover; mines catch their own layer too, missiles never do.
function blast(world: World3, at: V3, owner: number, radius: number, kind: HitKind, hurtsOwner: boolean) {
  const map = mapOf(world);
  map.crates.forEach((box, index) => { if (world.crates[index].hp > 0 && sphereBox(at, radius * (kind === "lethal" ? 1 : 0.6), box)) kind === "lethal" ? breakCrate(world, index) : damageCrate(world, index); });
  for (const target of world.ships) {
    if (!target.alive || (!hurtsOwner && !rival(owner, target)) || distance(target.p, at) > radius + hitRadius(target)) continue;
    if (!lineOfSight(world, at, target.p)) continue;
    hitShip(world, target, owner, kind);
  }
}
function explodeMine(world: World3, mine: Mine3) {
  event(world, { type: "blast", player: mine.owner, p: [...mine.p], r: MINE_BLAST });
  blast(world, mine.p, mine.owner, MINE_BLAST, "lethal", true);
}
function updateMines(world: World3, dt: number) {
  const queue: Mine3[] = [];
  for (const mine of world.mines) {
    mine.age += dt;
    if (mine.fuse === null) {
      if (mine.age >= MINE_ARM && world.ships.some(s => s.alive && rival(mine.owner, s) && distance(s.p, mine.p) < MINE_TRIGGER)) triggerMine(world, mine);
    } else {
      mine.fuse -= dt;
      if (mine.fuse <= 0) queue.push(mine);
    }
  }
  // An explosion sets off every other mine in range at the same moment.
  const done = new Set<Mine3>();
  while (queue.length) {
    const mine = queue.shift()!;
    if (done.has(mine)) continue;
    done.add(mine); explodeMine(world, mine);
    for (const other of world.mines) if (!done.has(other) && distance(other.p, mine.p) < MINE_BLAST) queue.push(other);
  }
  world.mines = world.mines.filter(mine => !done.has(mine) && !(mine.fuse === null && mine.age >= MINE_LIFE));
}

function explodeMissile(world: World3, m: Missile3) {
  m.life = 0;
  event(world, { type: "blast", player: m.owner, p: [...m.p], r: MISSILE_BLAST });
  blast(world, m.p, m.owner, MISSILE_BLAST, "normal", false);
}
function updateMissiles(world: World3, dt: number) {
  const map = mapOf(world), boxes = cover(world);
  for (const m of world.missiles) {
    m.life -= dt;
    if (m.life <= 0) { explodeMissile(world, m); continue; }
    let target = m.target === null ? null : shipOf(world, m.target) ?? null;
    if (!target?.alive) { target = nearestRival(world, m.p, m.owner); m.target = target?.id ?? null; }
    if (target) {
      const lead = Math.min(distance(target.p, m.p) / m.speed, 0.6);
      m.d = turnToward(m.d, normalize(sub(addScaled(target.p, target.v, lead), m.p)), MISSILE_TURN * dt);
    }
    m.speed = Math.min(MISSILE_SPEED, m.speed + MISSILE_ACCELERATION * dt);
    m.p = addScaled(m.p, m.d, m.speed * dt);
    // Back off the wall before bursting so the blast isn't hidden behind it.
    const outside = m.p.some((value, axis) => value < 6 || value > map.size[axis] - 6);
    if (outside || boxes.some(box => sphereBox(m.p, 6, box))) { m.p = addScaled(m.p, m.d, -10); explodeMissile(world, m); continue; }
    if (world.ships.some(s => s.alive && rival(m.owner, s) && distance(s.p, m.p) < hitRadius(s) + 6)) explodeMissile(world, m);
  }
  world.missiles = world.missiles.filter(m => m.life > 0);
}

// Glue blobs slide to a stop (or splat early on cover, the glass or a rival) into a sticky cloud.
function updateGlue(world: World3, dt: number) {
  const map = mapOf(world), boxes = cover(world), done = new Set<Glob3>();
  for (const g of world.globs) {
    const speed = length(g.v), slowing = GLUE_DECEL * dt;
    let stop = speed <= slowing;
    if (!stop) g.v = scale(g.v, (speed - slowing) / speed);
    const next = addScaled(g.p, g.v, dt);
    if (boxes.some(box => sphereBox(next, 10, box)) || next.some((value, axis) => value < 20 || value > map.size[axis] - 20)) stop = true;
    else g.p = next;
    if (world.ships.some(s => s.alive && rival(g.owner, s) && distance(s.p, g.p) < hitRadius(s) + 10)) stop = true;
    if (stop) {
      world.puddles.push({ id: world.nextId++, owner: g.owner, p: [...g.p], radius: GLUE_RADIUS, life: GLUE_TIME });
      event(world, { type: "splat", player: g.owner, p: [...g.p] });
      done.add(g);
    }
  }
  world.globs = world.globs.filter(g => !done.has(g));
  for (const p of world.puddles) p.life -= dt;
  world.puddles = world.puddles.filter(p => p.life > 0);
}

export function bladeSegment(s: Ship3, side: -1 | 1): [V3, V3] {
  const forward = forwardOf(s.q), out = scale(rightOf(s.q), side * BLADE_OUT);
  return [addScaled(add(s.p, out), forward, -BLADE_BACK), addScaled(add(s.p, out), forward, BLADE_FRONT)];
}
// Each jouster blade wrecks the first ship it touches (forcefields don't help), then shatters.
function updateJousters(world: World3) {
  const map = mapOf(world);
  for (const s of world.ships) {
    if (!s.alive || s.pilot) continue;
    for (const side of [-1, 1] as const) {
      if (!(side < 0 ? s.jousterLeft : s.jousterRight)) continue;
      const [a, b] = bladeSegment(s, side);
      for (const mine of world.mines) if (pointSegmentDistance(mine.p, a, b) < 14) triggerMine(world, mine, 0.1);
      map.crates.forEach((box, index) => { if (world.crates[index].hp > 0 && segmentBox(a, b, box, 3) !== null) breakCrate(world, index); });
      const target = world.ships.find(t => t.alive && rival(s.id, t) && t.shield <= 0 && pointSegmentDistance(t.p, a, b) < hitRadius(t) + 3);
      if (!target || !hitShip(world, target, s.id, "pierce")) continue;
      if (side < 0) s.jousterLeft = false; else s.jousterRight = false;
      event(world, { type: "joust", player: s.id, p: scale(add(a, b), 0.5) });
    }
  }
}
// A ship that flies into a rival's pilot squashes it.
function updateRams(world: World3) {
  for (const s of world.ships) {
    if (!s.alive || s.pilot) continue;
    for (const pilot of world.ships) if (pilot.alive && pilot.pilot && rival(s.id, pilot) && distance(s.p, pilot.p) < SHIP_RADIUS + PILOT_HIT_RADIUS) hitShip(world, pilot, s.id, "pierce");
  }
}

function updateBullets(world: World3, dt: number) {
  const map = mapOf(world), boxes = cover(world);
  for (const b of world.bullets) {
    if (map.hole) {
      if (distance(b.p, map.hole.c) < map.hole.core) { b.life = 0; continue; }
      b.v = addScaled(b.v, holePull(map, b.p, HOLE_BULLET_PULL), dt);
    }
    const end = addScaled(b.p, b.v, dt);
    // The nearest thing along the path this frame takes the hit.
    let first = Infinity, target: Ship3 | null = null, mine: Mine3 | null = null, missile: Missile3 | null = null, crate = -1, wall = false;
    const closer = (t: number | null) => { if (t === null || t >= first) return false; first = t; target = null; mine = null; missile = null; crate = -1; wall = false; return true; };
    map.blocks.forEach(box => { if (closer(segmentBox(b.p, end, box, 3))) wall = true; });
    map.crates.forEach((box, index) => { if (world.crates[index].hp > 0 && closer(segmentBox(b.p, end, box, 3))) crate = index; });
    for (const s of world.ships) if (s.alive && rival(b.owner, s) && s.shield <= 0 && closer(segmentSphere(b.p, end, s.p, hitRadius(s) + 3))) target = s;
    for (const m of world.mines) if (closer(segmentSphere(b.p, end, m.p, 14))) mine = m;
    for (const m of world.missiles) if (m.owner !== b.owner && closer(segmentSphere(b.p, end, m.p, 12))) missile = m;
    if (first !== Infinity) {
      const at = addScaled(b.p, sub(end, b.p), first), struck = target as Ship3 | null, struckMine = mine as Mine3 | null, struckMissile = missile as Missile3 | null;
      if (struck) hitShip(world, struck, b.owner);
      else if (struckMine) triggerMine(world, struckMine, 0.15);
      else if (struckMissile) struckMissile.life = 0.0001;
      else {
        if (crate >= 0) damageCrate(world, crate);
        if (wall || crate >= 0) event(world, { type: "spark", player: b.owner, p: at });
      }
      b.life = 0;
    } else { b.p = end; b.life -= dt; }
    if (b.p.some((value, axis) => value < 0 || value > map.size[axis])) b.life = 0;
  }
  world.bullets = world.bullets.filter((b: Bullet3) => b.life > 0);
}

// ---------- Pickups ----------
function randomKind(world: World3) {
  const onMap = new Set(world.pickups.map(p => p.kind));
  const options = POWERUP_KINDS_3D.filter(kind => !onMap.has(kind));
  return options[Math.floor(world.random() * options.length)];
}
export function spawnPickup(world: World3, kind: PowerupKind = randomKind(world), initial = false) {
  const spots = mapOf(world).pickupSpots, offset = Math.floor(world.random() * spots.length);
  for (let i = 0; i < spots.length; i++) {
    const p = spots[(i + offset) % spots.length];
    if (world.pickups.some(pickup => distance(pickup.p, p) < 120)) continue;
    if (!initial && world.ships.some(s => s.alive && distance(s.p, p) < 150)) continue;
    world.pickups.push({ id: world.nextId++, kind, p: [...p], life: PICKUP_LIFE });
    return true;
  }
  return false;
}
// Teleport: trade places with a random rival still in the round, if both fit where the other was.
function teleport(world: World3, s: Ship3) {
  const map = mapOf(world), crates = crateAlive(world);
  const fits = (who: Ship3, where: V3) => openSpot(map, crates, where, radiusFor(who.pilot) + 2);
  const rivals = world.ships.filter(o => o.alive && o.id !== s.id && fits(s, o.p) && fits(o, s.p));
  const other = rivals[Math.floor(world.random() * rivals.length)];
  if (!other) return;
  [s.p, other.p] = [other.p, s.p];
  for (const ship of [s, other]) Object.assign(ship, { shield: Math.max(ship.shield, TELEPORT_PROTECTION), warp: nextWarp() });
  setBanner(world, `${world.names[s.id] ?? "?"} SWAPPED WITH ${world.names[other.id] ?? "?"}`, POWERUPS.teleport.color, 1.6);
  event(world, { type: "swap", player: s.id, target: other.id, p: [...s.p] });
}
export function collectPickup(world: World3, s: Ship3, kind: PowerupKind) {
  if (kind === "speed") s.speedTime = SPEED_DURATION;
  else if (kind === "jouster") { s.jousterLeft = s.jousterRight = true; s.speedTime = Math.max(s.speedTime, JOUSTER_BOOST); }
  else if (kind === "cannons") s.cannons = true;
  else if (kind === "shield") s.forceField = SHIELD_DURATION;
  else if (kind === "teleport") teleport(world, s);
  else if (kind === "ink") for (const other of world.ships) { if (other.alive && other.id !== s.id) event(world, { type: "ink", player: s.id, target: other.id }); }
  else if (kind === "reverse") {
    // It lasts REVERSE_DURATION seconds. Grabbing another one while it's on just restarts the 5 s (it doesn't flip back).
    world.reversed = true; world.reverseTime = REVERSE_DURATION;
    setBanner(world, "REVERSE ALL", POWERUPS.reverse.color, 1.8);
    event(world, { type: "reverse", player: s.id, p: [...s.p] });
  } else { s.weapon = kind as WeaponKind; s.ammo = WEAPON_AMMO[kind as WeaponKind]; }
  event(world, { type: "pickup", player: s.id, p: [...s.p], kind });
}
function updatePickups(world: World3, dt: number) {
  for (const pickup of world.pickups) {
    pickup.life -= dt;
    if (pickup.life <= 0) continue;
    const s = world.ships.find(ship => ship.alive && !ship.pilot && distance(ship.p, pickup.p) < PICKUP_GRAB);
    if (s) { collectPickup(world, s, pickup.kind); pickup.life = 0; }
  }
  world.pickups = world.pickups.filter(p => p.life > 0);
  world.pickupTimer -= dt;
  if (world.pickupTimer <= 0) {
    if (world.powerups && !world.practice && world.pickups.length < (mapOf(world).maxPickups ?? MAX_PICKUPS)) spawnPickup(world);
    world.pickupTimer = PICKUP_INTERVAL;
  }
}

// Where a pilot's new ship appears: right where the pilot is if a hull fits, otherwise the nearest spot that does.
export function rebuildSpot(world: World3, s: Ship3): V3 | null {
  const map = mapOf(world), crates = crateAlive(world);
  if (openSpot(map, crates, s.p)) return [...s.p];
  const directions = sphereDirections(32);
  for (let radius = 20; radius <= 500; radius += 20) for (const d of directions) {
    const p = addScaled(s.p, d, radius);
    if (openSpot(map, crates, p)) return p;
  }
  return null;
}

function updateShips(world: World3, dt: number) {
  for (const s of world.ships) {
    if (!s.alive) continue;
    s.shield = Math.max(0, s.shield - dt);
    if (s.pilot) {
      s.pilotTime -= dt;
      const spot = s.pilotTime <= 0 ? rebuildSpot(world, s) : null;
      if (spot) {
        Object.assign(s, { p: spot, pilot: false, pilotTime: 0, shield: SPAWN_PROTECTION, shots: MAX_SHOTS, reload: 0, throttle: START_THROTTLE, v: scale(forwardOf(s.q), MAX_SPEED * START_THROTTLE), warp: nextWarp() });
        event(world, { type: "rebuild", target: s.id, p: [...spot] });
      }
      continue;
    }
    s.fireCooldown = Math.max(0, s.fireCooldown - dt);
    s.speedTime = Math.max(0, s.speedTime - dt);
    s.forceField = Math.max(0, s.forceField - dt);
    if (s.shots < MAX_SHOTS) { s.reload += dt; if (s.reload >= RELOAD_TIME) { s.shots++; s.reload -= RELOAD_TIME; } }
    else s.reload = 0;
    updateLaser(world, s, dt);
    if ((s.shoot || s.shootQueued) && s.fireCooldown <= 0 && s.laserTime <= 0) fireWeapon(world, s);
    s.shootQueued = false;
  }
}
function updateHole(world: World3) {
  const hole = mapOf(world).hole;
  if (!hole) return;
  for (const s of world.ships) if (s.alive && distance(s.p, hole.c) < hole.core + hitRadius(s) * 0.4) hazardKill(world, s);
}
function updateCrates(world: World3, dt: number) {
  const map = mapOf(world);
  world.crates.forEach((crate, index) => {
    if (crate.hp > 0) return;
    crate.regen -= dt;
    // Wait until nobody is inside before rebuilding.
    if (crate.regen <= 0 && !world.ships.some(s => s.alive && sphereBox(s.p, radiusFor(s.pilot) + 4, map.crates[index]))) crate.hp = CRATE_HP;
  });
}

// The round ends as soon as one ship (or none) is left. The lobby never ends.
export function checkRoundOver(world: World3) {
  if (world.roundOver || world.practice) return;
  const alive = world.ships.filter(s => s.alive);
  if (alive.length > 1) return;
  world.roundOver = true;
  world.survivor = alive[0]?.id ?? null;
  const survivor = alive[0];
  if (survivor) setBanner(world, `${world.names[survivor.id] ?? "?"} SURVIVES`, COLORS[survivor.id], 2.4);
  else setBanner(world, "NO SURVIVORS", "#ffffff", 2.4);
  event(world, { type: "round", player: world.survivor ?? undefined });
}

// One simulation step. Ship positions come from the devices (applyPose) before each step.
export function stepWorld3(world: World3, dt: number) {
  world.elapsed += dt;
  world.beams = [];
  tickBanner(world, dt);
  tickReverse(world, dt);
  updateShips(world, dt);
  updateLocks(world, dt);
  updateHole(world);
  updateJousters(world);
  updateRams(world);
  updatePickups(world, dt);
  updateBullets(world, dt);
  updateMissiles(world, dt);
  updateMines(world, dt);
  updateGlue(world, dt);
  updateCrates(world, dt);
  checkRoundOver(world);
}
