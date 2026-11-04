import test from "node:test";
import assert from "node:assert/strict";
import { ARENAS, CRATE_REGEN, getArena, gridState, PORTAL_RADIUS, portalPosition, solidWalls, spinnerSegment, updateArena } from "../src/game/arena";
import { cameraTarget, fullMapScale, MAX_ZOOM, updateCamera } from "../src/game/camera";
import { BOOST_REFILL, DASH_SPEED, DASH_TIME, emptyInput, FINE_SPEED, FIXED_STEP, FLIGHT_SPEED, MAX_SHOTS, PILOT_REBUILD, RELOAD_TIME, SHIP_CLASSES, SHIP_RADIUS, TURN_RATE, WIN_SCORE, WORLD_H, WORLD_W } from "../src/game/config";
import { BOUNTY_TICK, METEOR_WARNING, ZONE_DELAY, zoneBounds } from "../src/game/chaos";
import { seatsFor, shipCount, shipInputs } from "../src/game/crews";
import { updateHazards } from "../src/game/hazards";
import { updateChaos } from "../src/game/chaos";
import { checkRoundOver, createWorld, isOvertime, matchResult, matchWinner, stepWorld } from "../src/game/engine";
import { circleRect, pointSegmentDistance } from "../src/game/geometry";
import { InputManager, inputPlan } from "../src/game/input";
import { padKind, padLabel, padPair, PadReader, pausePressed } from "../src/game/gamepads";
import { collectPickup, INK_TIME, MAX_PICKUPS, PICKUP_INTERVAL, PICKUP_REACH, POWERUP_KINDS, POWERUPS, powerupLabel, REVERSE_DURATION, SHIELD_DURATION, SPEED_DURATION, SPEED_MULTIPLIER, TELEPORT_PROTECTION, updatePowerups } from "../src/game/powerups";
import { addToTally, losingShips, tallyRows } from "../src/game/punishment";
import { BALL_RADIUS, JUGGERNAUT_ARMOR, JUGGERNAUT_SIZE, SOCCER_REBUILD, teamOf, teamsFor, updateBall } from "../src/game/modes";
import { ejectPilot, hitRadius, hitShip } from "../src/game/scoring";
import { ART_COLORS, POWERUP_ART } from "../src/game/art";
import { Bot, BOT_LEVELS, type BotLevel } from "../src/game/bots";
import { GLUE_SLOW, GLUE_TIME, updateGlue } from "../src/game/glue";
import { GOAL_BOTTOM, GOAL_TOP } from "../src/game/arena";
import { updateProjectiles } from "../src/game/projectiles";
import { destroyShip } from "../src/game/scoring";
import { collideShips, updateShip } from "../src/game/ships";
import type { Input, Ship, World } from "../src/game/types";
import { CANNON_SPREAD, fireWeapon, laserPath, LASER_DURATION, MISSILE_LIFE, updateMissiles, MINE_ARM, MINE_DELAY, MINE_LIFE, SCATTER_PELLETS, updateJousters, updateLaser, updateMines, updateTurret } from "../src/game/weapons";

const input = (value: Partial<Input>): Input => ({ ...emptyInput(), ...value });
const speedOf = (s: { vx: number; vy: number }) => Math.hypot(s.vx, s.vy);
const run = (w: World, s: Ship, value: Input, frames: number) => { for (let i = 0; i < frames; i++) updateShip(w, s, value, FIXED_STEP); };
const doubleTap = (w: World, s: Ship) => { run(w, s, input({ move: true }), 2); run(w, s, emptyInput(), 3); run(w, s, input({ move: true }), 1); run(w, s, emptyInput(), 1); };
const count = (w: World, type: string) => w.events.filter(e => e.type === type).length;
// A ship chasing the nearest living rival: hold MOVE until lined up, SHOOT when aimed.
// Every few seconds each ship flies straight for a moment so two chasers can't circle forever.
const chaseInputs = (w: World) => w.ships.map(ship => {
  const phase = (w.elapsed + ship.id * 0.9) % 3;
  if (phase < 0.35) return { move: phase > 0.05 && phase < 0.1 || phase > 0.2 && phase < 0.25, shoot: true };
  const rivals = w.ships.filter(t => t.alive && t.id !== ship.id);
  const target = rivals.sort((p, q) => Math.hypot(p.x - ship.x, p.y - ship.y) - Math.hypot(q.x - ship.x, q.y - ship.y))[0] ?? ship;
  const angle = Math.atan2(target.y - ship.y, target.x - ship.x);
  const difference = ((angle - ship.angle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  return { move: difference > 0.1 && difference < Math.PI * 2 - 0.1, shoot: difference < 0.14 || difference > Math.PI * 2 - 0.14 };
});

test("independent touches and keyboard sources survive unrelated releases", () => {
  const manager = new InputManager();
  manager.press("finger:1", 0, "move"); manager.press("finger:2", 0, "shoot");
  manager.press("finger:3", 1, "move"); manager.key("KeyW", true);
  manager.release("finger:1");
  assert.equal(manager.snapshot(4)[0].move, true);
  assert.equal(manager.snapshot(4)[0].shoot, true);
  assert.equal(manager.snapshot(4)[1].move, true);
  manager.key("KeyW", false);
  assert.equal(manager.snapshot(4)[0].move, false);
  manager.clear(); assert.deepEqual(manager.snapshot(2), [emptyInput(), emptyInput()]);
});

test("each player has SHOOT, LEFT and RIGHT keys", () => {
  const manager = new InputManager();
  for (const [code, player, action] of [["KeyQ", 0, "shoot"], ["KeyW", 0, "left"], ["KeyE", 0, "move"], ["KeyU", 1, "shoot"], ["KeyI", 1, "left"], ["KeyO", 1, "move"], ["KeyA", 2, "shoot"], ["KeyS", 2, "left"], ["KeyD", 2, "move"], ["KeyJ", 3, "shoot"], ["KeyK", 3, "left"], ["KeyL", 3, "move"]] as const) {
    assert.equal(manager.key(code, true), true);
    assert.equal(manager.snapshot(4)[player][action], true);
    manager.key(code, false);
    assert.deepEqual(manager.snapshot(4)[player], emptyInput());
  }
  for (const other of ["KeyR", "KeyP", "KeyF", "Semicolon"]) assert.equal(manager.key(other, true), false);
});

test("a quick tap between simulation ticks still triggers once", () => {
  const manager = new InputManager();
  manager.press("finger:1", 0, "shoot"); manager.release("finger:1");
  assert.equal(manager.snapshot(2)[0].shoot, true);
  assert.equal(manager.snapshot(2)[0].shoot, false);
  manager.press("finger:2", 0, "move"); manager.clear();
  assert.equal(manager.snapshot(2)[0].move, false);
});

test("ships fly forward on their own and keep a straight line when MOVE is released", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { x: 300, y: 100, angle: 0, vx: 0, vy: 0 });
  for (let i = 0; i < 60; i++) updateShip(w, s, emptyInput(), FIXED_STEP);
  assert.ok(s.x > 450, `ship only reached ${s.x}`);
  assert.ok(Math.abs(s.y - 100) < 0.5); assert.equal(s.angle, 0);
  assert.ok(Math.abs(speedOf(s) - FLIGHT_SPEED) < FLIGHT_SPEED * 0.02);
});

test("holding MOVE turns clockwise; releasing it flies straight on the new heading", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { x: 300, y: 300, angle: 0, vx: FLIGHT_SPEED, vy: 0 });
  // Hold for a quarter turn.
  run(w, s, input({ move: true }), Math.round(Math.PI / 2 / (TURN_RATE * FIXED_STEP)));
  const heading = s.angle;
  assert.ok(heading > 1.4 && heading < 1.6, `heading ${heading}`);
  assert.equal(s.turning, true);
  for (let i = 0; i < 30; i++) updateShip(w, s, emptyInput(), FIXED_STEP);
  assert.equal(s.angle, heading); assert.equal(s.turning, false);
  assert.ok(Math.abs(Math.atan2(s.vy, s.vx) - heading) < 0.05);
  const other = createWorld(2, 1);
  stepWorld(other, [input({ move: true })], FIXED_STEP);
  assert.ok(other.ships[0].angle > createWorld(2, 1).ships[0].angle);
  assert.equal(other.ships[1].angle, createWorld(2, 1).ships[1].angle);
});

test("fast bullets cannot tunnel through a barrier to hit a ship behind it", () => {
  const w = createWorld(2, 1);
  Object.assign(w.ships[1], { x: 600, y: 200, shield: 0 });
  w.bullets.push({ id: 1, owner: 0, x: 300, y: 200, vx: 1500, vy: 0, life: 1 });
  updateProjectiles(w, 0.3);
  assert.equal(w.ships[1].alive, true); assert.equal(w.ships[0].score, 0); assert.equal(w.bullets.length, 0);
});

test("a swept bullet hits the first ship and awards exactly one point", () => {
  const w = createWorld(3, 1);
  Object.assign(w.ships[1], { x: 300, y: 100, shield: 0 });
  Object.assign(w.ships[2], { x: 450, y: 100, shield: 0 });
  w.bullets.push({ id: 1, owner: 0, x: 200, y: 100, vx: 2000, vy: 0, life: 1 });
  updateProjectiles(w, 0.2);
  assert.equal(w.ships[1].alive, false); assert.equal(w.ships[2].alive, true);
  assert.equal(w.ships[0].score, 1); assert.equal(w.bullets.length, 0);
});

test("kills score during a round, which ends when one ship is left", () => {
  const w = createWorld(3, 1); w.pickups = [];
  const [a, b, c] = w.ships;
  Object.assign(b, { x: 300, y: 100, shield: 0 });
  w.bullets.push({ id: 1, owner: 0, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1); stepWorld(w, [], FIXED_STEP);
  assert.equal(a.score, 1); assert.equal(w.roundOver, false, "two ships are still flying");
  Object.assign(c, { x: 300, y: 100, shield: 0 });
  w.bullets.push({ id: 2, owner: 0, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1); stepWorld(w, [], FIXED_STEP);
  assert.equal(a.score, 2); assert.equal(w.roundOver, true); assert.equal(w.survivor, 0);
  assert.equal(w.banner?.text, "LIME SURVIVES"); assert.equal(count(w, "round"), 1);
  for (let i = 0; i < 300; i++) stepWorld(w, [input({ shoot: true, move: true })], FIXED_STEP);
  assert.equal(b.alive || c.alive, false, "eliminated players stay out for the rest of the round");
  Object.assign(a, { shield: 0 });
  w.bullets.push({ id: 3, owner: 1, x: a.x - 50, y: a.y, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(a.alive, true, "the survivor can't be hit once the round is over");
});

test("the next round keeps scores, brings everyone back, and shuffles the corners", () => {
  const corners = new Set<string>();
  for (let seed = 1; seed <= 12; seed++) {
    const next = createWorld(4, seed, "switchyard", "ship", [2, 0, 1, 3], 4);
    assert.deepEqual(next.ships.map(s => s.score), [2, 0, 1, 3]); assert.equal(next.round, 4);
    assert.ok(next.ships.every(s => s.alive && !s.pilot && s.shield > 1)); assert.equal(next.roundOver, false);
    corners.add(`${next.ships[0].x},${next.ships[0].y}`);
  }
  assert.ok(corners.size > 1, "P1 does not always start in the same corner");
});

test("house rules: powerups off, starting shields, and fixed spawns", () => {
  const plain = createWorld(4, 3, "switchyard", "ship", [], 1, { powerups: false, startShield: true, fixedSpawns: true });
  assert.equal(plain.pickups.length, 0);
  for (let i = 0; i < 10 * 60; i++) stepWorld(plain, [], FIXED_STEP);
  assert.equal(plain.pickups.length, 0, "no pickups ever appear");
  assert.ok(createWorld(4, 3, "switchyard", "ship", [], 1, { startShield: true }).ships.every(s => s.forceField === SHIELD_DURATION));
  for (let seed = 1; seed <= 6; seed++) {
    const fixed = createWorld(4, seed, "orbit", "ship", [], 1, { fixedSpawns: true });
    assert.deepEqual(fixed.ships.map(s => ({ x: s.x, y: s.y })), getArena("orbit").spawns.slice(0, 4));
  }
});

test("a match needs one leader at or past the target; ties at the top go to overtime", () => {
  assert.equal(matchWinner([4, 3]), null); assert.equal(isOvertime([4, 3]), false);
  assert.equal(matchWinner([5, 3]), 0); assert.equal(matchWinner([2, 6, 5]), 1);
  assert.equal(matchWinner([5, 5, 1]), null); assert.equal(isOvertime([5, 5, 1]), true);
  assert.equal(matchWinner([6, 5, 1]), 0);
  assert.equal(matchWinner([3, 1], 3), 0, "the target is configurable");
});
test("ship collisions separate overlapping ships without awarding kills", () => {
  const w = createWorld(2, 1);
  Object.assign(w.ships[0], { x: 400, y: 100, vx: 100, vy: 0 });
  Object.assign(w.ships[1], { x: 420, y: 100, vx: -100, vy: 0 });
  collideShips(w);
  assert.ok(w.ships[1].x - w.ships[0].x >= SHIP_RADIUS * 2);
  assert.ok(w.ships[0].vx < 0); assert.deepEqual(w.ships.map(s => s.score), [0, 0]);
});

test("gate changes warn in advance and wait for ships to clear", () => {
  const w = createWorld(2, 1);
  w.arena.timer = 8; updateArena(w, FIXED_STEP); assert.equal(w.arena.warning, true);
  Object.assign(w.ships[0], { x: 520, y: 360 }); w.arena.timer = 10;
  updateArena(w, FIXED_STEP);
  assert.equal(w.arena.phase, 0); assert.equal(w.arena.waiting, true);
  Object.assign(w.ships[0], { x: 100, y: 100 }); updateArena(w, FIXED_STEP);
  assert.equal(w.arena.phase, 1); assert.equal(w.arena.warning, false); assert.equal(w.arena.waiting, false);
});

test("every map keeps spawns and pickup spots clear through all gate phases", () => {
  assert.deepEqual(ARENAS.map(a => a.id), ["switchyard", "crossfire", "orbit", "horizon", "wraparound", "crates", "turnstile", "warpzone", "lasergrid", "bigbang"]);
  const clearOfHazards = (map: typeof ARENAS[number], point: { x: number; y: number }, margin: number) =>
    (map.bumpers ?? []).every(b => Math.hypot(point.x - b.x, point.y - b.y) > b.radius + margin)
    && (map.spinners ?? []).every(sp => Math.hypot(point.x - sp.x, point.y - sp.y) > sp.length + sp.width + margin)
    && (map.holes ?? []).every(h => Math.hypot(point.x - h.x, point.y - h.y) > h.core + 150)
    && (map.grid?.beams ?? []).every(b => pointSegmentDistance(point, b.a, b.b) > margin);
  // Portals roam, so spawns must sit outside every portal's whole path.
  const clearOfPortals = (map: typeof ARENAS[number], point: { x: number; y: number }) => (map.portals ?? []).flatMap(p => [p.a, p.b])
    .every(path => Math.abs(point.x - path.x) > path.rx + PORTAL_RADIUS + 40 || Math.abs(point.y - path.y) > path.ry + PORTAL_RADIUS + 40);
  for (const map of ARENAS) {
    const w = createWorld(4, 42, map.id);
    assert.equal(w.mapId, map.id);
    const starts = w.ships.map(s => `${s.x},${s.y}`);
    assert.equal(new Set(starts).size, 4); assert.ok(starts.every(p => map.spawns.slice(0, 4).some(q => `${q.x},${q.y}` === p)));
    for (let phase = 0; phase < map.gatePhases.length; phase++) {
      w.arena.phase = phase;
      assert.deepEqual(solidWalls(w), [...map.walls, ...map.gatePhases[phase], ...w.crates]);
      for (const point of map.spawns) {
        assert.ok(!solidWalls(w).some(r => circleRect(point, SHIP_RADIUS + 24, r)), `${map.id} spawn ${point.x},${point.y}`);
        assert.ok(clearOfHazards(map, point, SHIP_RADIUS + 24), `${map.id} spawn ${point.x},${point.y} is in a hazard`);
        assert.ok(clearOfPortals(map, point), `${map.id} spawn ${point.x},${point.y} is on a portal path`);
      }
      for (const point of map.pickupSpots) {
        // A ship must be able to sit directly on every pickup, whichever gates are closed.
        assert.ok(!solidWalls(w).some(r => circleRect(point, SHIP_RADIUS + 4, r)), `${map.id} pickup ${point.x},${point.y} phase ${phase}`);
        assert.ok(clearOfHazards(map, point, SHIP_RADIUS + 4), `${map.id} pickup ${point.x},${point.y} is in a hazard`);
        assert.ok(point.x > 40 && point.x < w.width - 40 && point.y > 40 && point.y < w.height - 40);
      }
    }
  }
});


test("spawn shielding prevents hits, and firing ends the shooter's shield", () => {
  const w = createWorld(2, 1); w.pickups = [];
  Object.assign(w.ships[1], { x: 300, y: 100, shield: 1 });
  w.bullets.push({ id: 1, owner: 0, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1); assert.equal(w.ships[1].alive, true);
  updateShip(w, w.ships[1], input({ shoot: true }), FIXED_STEP);
  assert.equal(w.ships[1].shield, 0); assert.equal(w.bullets.filter(b => b.owner === 1).length, 1);
});


test("double-tapping MOVE snaps 90° toward the turn side and dashes that way", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { x: 900, y: 600, angle: Math.PI / 2, vx: 0, vy: FLIGHT_SPEED, shield: 0 });
  doubleTap(w, s);
  assert.equal(count(w, "dash"), 1);
  assert.ok(Math.abs(s.angle - Math.PI) < 0.07, `heading is ${s.angle}`);
  run(w, s, emptyInput(), 30);
  assert.ok(s.x < 900 - 120, `dash only reached x=${s.x}`);
  assert.ok(Math.abs(s.angle - Math.PI) < 0.07, "keeps flying along the new heading");
});
test("dash needs two quick taps each time, with no cooldown", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  let dashes = 0;
  const track = (fn: () => void) => { const before = count(w, "dash"); fn(); dashes += count(w, "dash") - before; };
  Object.assign(s, { x: 900, y: 600, angle: Math.PI / 2, shield: 0 });
  // A long hold followed by a tap is steering, not a dash.
  track(() => { run(w, s, input({ move: true }), 20); run(w, s, emptyInput(), 3); run(w, s, input({ move: true }), 1); run(w, s, emptyInput(), 1); });
  assert.equal(dashes, 0);
  run(w, s, emptyInput(), 30);
  // Taps too far apart do not dash either.
  track(() => { run(w, s, input({ move: true }), 2); run(w, s, emptyInput(), 25); run(w, s, input({ move: true }), 1); run(w, s, emptyInput(), 1); });
  assert.equal(dashes, 0);
  // Let the last tap's window close (0.33 s) so each step starts fresh.
  run(w, s, emptyInput(), 20);
  Object.assign(s, { x: 900, y: 600, angle: Math.PI / 2 });
  track(() => doubleTap(w, s)); assert.equal(dashes, 1);
  // Another double tap 0.33 s later dashes again: no cooldown.
  run(w, s, emptyInput(), 20);
  Object.assign(s, { x: 900, y: 600 });
  track(() => doubleTap(w, s)); assert.equal(dashes, 2);
  // A tap right after a dash only starts the next double tap.
  Object.assign(s, { x: 900, y: 600 });
  track(() => { run(w, s, input({ move: true }), 1); run(w, s, emptyInput(), 1); }); assert.equal(dashes, 2);
  track(() => { run(w, s, input({ move: true }), 1); run(w, s, emptyInput(), 1); }); assert.equal(dashes, 3);
});

test("Reverse All flips everyone's steering for 5 seconds, then it restores itself", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const [a, b] = w.ships;
  collectPickup(w, a, "reverse");
  assert.equal(w.reversed, true); assert.equal(w.banner?.text, "REVERSE ALL"); assert.equal(count(w, "reverse"), 1); assert.equal(w.reverseTime, REVERSE_DURATION);
  assert.equal(REVERSE_DURATION, 5);
  const angles = [a.angle, b.angle];
  stepWorld(w, [input({ move: true }), input({ move: true })], FIXED_STEP);
  assert.ok(a.angle < angles[0] || a.angle > angles[0] + Math.PI); assert.ok(b.angle < angles[1] || b.angle > angles[1] + Math.PI);
  Object.assign(a, { x: 900, y: 600, angle: Math.PI / 2, vx: 0, vy: FLIGHT_SPEED, shield: 0, heldSide: 0 });
  doubleTap(w, a); run(w, a, emptyInput(), 30);
  assert.ok(Math.abs(a.angle) < 0.07 || Math.abs(a.angle - Math.PI * 2) < 0.07, "reversed dash snaps left");
  assert.ok(a.x > 900 + 120, `reversed dash reached x=${a.x}`);
  // Still reversed just before 5 s (the pickup was grabbed at t = 0; the steps above used about 0.7 s) ...
  const idle = [emptyInput(), emptyInput()];
  while (w.elapsed < 4.9) stepWorld(w, idle, FIXED_STEP);
  assert.equal(w.reversed, true, "still reversed before 5 s");
  // ... and back to normal just after, with a banner like the one that announced Reverse.
  while (w.elapsed < 5.1) stepWorld(w, idle, FIXED_STEP);
  assert.equal(w.reversed, false); assert.equal(w.banner?.text, "STEERING RESTORED");
  const angle = w.ships[0].angle;
  stepWorld(w, [input({ move: true })], FIXED_STEP);
  assert.ok(w.ships[0].angle > angle || w.ships[0].angle < angle - Math.PI, "turning flipped back to the right");
});
test("grabbing another Reverse while it is active restarts the 5 seconds instead of flipping back", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const [a, b] = w.ships;
  collectPickup(w, a, "reverse");
  const idle = [emptyInput(), emptyInput()];
  while (w.elapsed < 3) stepWorld(w, idle, FIXED_STEP);
  assert.ok(w.reverseTime < 2.1 && w.reverseTime > 1.9, `about 2 s were left, got ${w.reverseTime}`);
  collectPickup(w, b, "reverse");
  assert.equal(w.reversed, true); assert.equal(w.reverseTime, REVERSE_DURATION); assert.equal(w.banner?.text, "REVERSE ALL");
  while (w.elapsed < 7.9) stepWorld(w, idle, FIXED_STEP);
  assert.equal(w.reversed, true, "the old 5 s would have ended at 5 s; the restart lasts until 8 s");
  while (w.elapsed < 8.1) stepWorld(w, idle, FIXED_STEP);
  assert.equal(w.reversed, false);
  // The timer is match time, so game speed scales it like every other timer (2× runs two steps per real tick; not tested here).
  assert.match(POWERUPS.reverse.description, /5 seconds/);
});
test("pickups are collected from about 1.7× further away, and only by ships", () => {
  assert.ok(PICKUP_REACH / 21 >= 1.6 && PICKUP_REACH / 21 <= 1.8, `reach ${PICKUP_REACH} is ${PICKUP_REACH / 21}× the old 21`);
  const w = createWorld(2, 1); w.pickups = [];
  const [a, b] = w.ships;
  Object.assign(a, { x: 300, y: 300, shield: 0 }); Object.assign(b, { x: 1000, y: 650, shield: 0 });
  w.pickups.push({ id: 99, kind: "shield", x: 300 + hitRadius(a) + 30, y: 300, life: 20 });
  updatePowerups(w, FIXED_STEP);
  assert.equal(w.pickups.length, 0, "30 past the hull is now inside the reach (it was out of range at 21)");
  assert.ok(a.forceField > 0);
  w.pickups.push({ id: 100, kind: "shield", x: 300 + hitRadius(a) + PICKUP_REACH + 4, y: 300, life: 20 });
  updatePowerups(w, FIXED_STEP);
  assert.equal(w.pickups.length, 1, "just past the reach it stays");
  // A pilot can't collect anything, however close.
  Object.assign(b, { pilot: true, pilotTime: 5 });
  w.pickups.push({ id: 101, kind: "speed", x: b.x, y: b.y, life: 20 });
  updatePowerups(w, FIXED_STEP);
  assert.equal(w.pickups.length, 2);
  // Same count and spawn rate as before.
  assert.equal(MAX_PICKUPS, 3); assert.equal(PICKUP_INTERVAL, 4);
});
test("dash is 25% stronger: faster burst, further reach, same timing and no cooldown", () => {
  assert.equal(DASH_SPEED, 480 * 1.25); assert.equal(DASH_TIME, 0.13);
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { x: 900, y: 600, angle: Math.PI / 2, vx: 0, vy: FLIGHT_SPEED, shield: 0 });
  doubleTap(w, s);
  assert.equal(count(w, "dash"), 1);
  assert.ok(Math.abs(speedOf(s) - DASH_SPEED) < 1, `burst speed is ${speedOf(s)}`);
  const start = s.x;
  run(w, s, emptyInput(), 8);
  assert.ok(start - s.x >= DASH_SPEED * DASH_TIME * 0.9, `burst covered ${start - s.x}, the old dash covered about 62`);
  run(w, s, emptyInput(), 30);
  assert.ok(s.x < 900 - 150, `dash reached x=${s.x}`);
  // No cooldown: another double tap dashes again straight away.
  const before = count(w, "dash"); doubleTap(w, s); assert.equal(count(w, "dash") - before, 1);
});
test("matches open with three different pickups drawn from all thirteen kinds", () => {
  assert.deepEqual([...POWERUP_KINDS].sort(), ["cannons", "glue", "ink", "jouster", "laser", "mine", "missile", "reverse", "scatter", "shield", "speed", "teleport", "turret"]);
  const seen = new Set<string>();
  for (let seed = 1; seed <= 40; seed++) {
    const w = createWorld(4, seed, ARENAS[seed % 3].id);
    const kinds = w.pickups.map(p => p.kind);
    assert.equal(new Set(kinds).size, 3);
    const spots = getArena(w.mapId).pickupSpots;
    assert.ok(w.pickups.every(p => spots.some(s => s.x === p.x && s.y === p.y)));
    kinds.forEach(k => seen.add(k));
  }
  assert.equal(seen.size, POWERUP_KINDS.length);
});

test("gear stacks while a new weapon replaces the old one", () => {
  const w = createWorld(2, 3), s = w.ships[0];
  assert.equal(powerupLabel(s), "READY");
  collectPickup(w, s, "laser"); assert.equal(s.weapon, "laser"); assert.equal(s.ammo, 1);
  collectPickup(w, s, "turret"); assert.equal(s.weapon, "turret"); assert.equal(s.ammo, 6);
  for (const kind of ["shield", "cannons", "jouster", "speed"] as const) collectPickup(w, s, kind);
  assert.equal(s.forceField, SHIELD_DURATION); assert.equal(s.cannons, true); assert.equal(s.jousterLeft && s.jousterRight, true);
  assert.equal(s.speedTime, SPEED_DURATION); assert.equal(s.weapon, "turret");
  assert.equal(powerupLabel(s), "TURRET ×6 · SHIELD 3s · JOUSTER · CANNONS · SPEED 6s");
  assert.equal(count(w, "pickup"), 6); assert.ok(w.callouts.some(c => c.text === "TURRET!"));
  destroyShip(w, s, 1);
  assert.equal(s.weapon, null); assert.equal(s.forceField, 0); assert.equal(s.cannons, false); assert.equal(s.jousterLeft || s.jousterRight, false);
});

test("game speed: the match clock scales, but double-tap timing stays in real time", () => {
  const tap = (speed: number) => {
    const w = createWorld(2, 1, "switchyard", "ship", [], 1, { speed }); w.pickups = [];
    const s = w.ships[0];
    Object.assign(s, { x: 600, y: 620, angle: 0, vx: FLIGHT_SPEED, vy: 0, shield: 0 });
    // 12 frames held, 20 released: 0.1 s / 0.17 s of real time at 2×, but 0.2 s / 0.33 s at 1×.
    run(w, s, input({ move: true }), 12); run(w, s, emptyInput(), 20); run(w, s, input({ move: true }), 1);
    return { world: w, dashed: count(w, "dash") === 1 };
  };
  assert.equal(tap(2).world.timeScale, 2);
  assert.equal(tap(2).dashed, true, "a quick double tap dashes at 2×");
  assert.equal(tap(1).dashed, false, "the same frames are too slow a double tap at 1×");
  assert.equal(createWorld(2, 1).timeScale, 1);
});

test("a shield lasts three seconds, then fades", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const [a, b] = w.ships;
  collectPickup(w, b, "shield");
  assert.equal(b.forceField, SHIELD_DURATION); assert.equal(powerupLabel(b), "SHIELD 3s");
  run(w, b, emptyInput(), Math.round((SHIELD_DURATION - 0.5) * 60));
  assert.ok(b.forceField > 0 && b.forceField <= 0.5 + 1e-9);
  run(w, b, emptyInput(), 31);
  assert.equal(b.forceField, 0); assert.equal(powerupLabel(b), "READY");
  Object.assign(b, { x: 300, y: 100, shield: 0 });
  w.bullets.push({ id: 1, owner: a.id, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(b.alive, false, "an expired shield no longer blocks");
});

test("teleport swaps places with a random rival and protects both for a moment", () => {
  const w = createWorld(3, 2, "switchyard", "pilot", [], 1, { names: ["ANISA", "REHAN", "SAM"] }); w.pickups = [];
  const [a, b, c] = w.ships;
  Object.assign(a, { x: 300, y: 600, shield: 0 }); Object.assign(b, { x: 900, y: 120, shield: 0 }); Object.assign(c, { x: 900, y: 600, shield: 0, alive: false });
  collectPickup(w, a, "teleport");
  assert.deepEqual([a.x, a.y, b.x, b.y], [900, 120, 300, 600], "the only living rival trades places");
  assert.equal(a.shield, TELEPORT_PROTECTION); assert.equal(b.shield, TELEPORT_PROTECTION);
  assert.equal(w.banner?.text, "ANISA SWAPPED WITH REHAN"); assert.equal(count(w, "swap"), 1);
  // Pilots can be swapped with too, unless they sit somewhere a ship won't fit.
  Object.assign(b, { pilot: true, x: 150, y: 360, shield: 0 });
  collectPickup(w, a, "teleport");
  assert.deepEqual([a.x, a.y, b.x, b.y], [150, 360, 900, 120]);
  const wall = solidWalls(w)[0];
  Object.assign(b, { x: wall.x + wall.w + 10, y: wall.y + wall.h / 2 });
  const [ax, ay] = [a.x, a.y];
  collectPickup(w, a, "teleport");
  assert.deepEqual([a.x, a.y], [ax, ay], "no swap into a wall");
});

test("player names label the ships in banners", () => {
  const w = createWorld(2, 1, "switchyard", "ship", [], 1, { names: ["ANISA", "REHAN"] });
  assert.deepEqual(w.names, ["ANISA", "REHAN"]);
  destroyShip(w, w.ships[1], 0); stepWorld(w, [], FIXED_STEP);
  assert.equal(w.banner?.text, "ANISA SURVIVES");
  assert.deepEqual(createWorld(3, 1).names, ["LIME", "CORAL", "LILAC"], "unnamed ships use their color");
});

test("the loser's pushups: last place owes them and the session tally keeps count", () => {
  assert.deepEqual(losingShips([5, 2, 3, 2], 0), [1, 3], "a tie for last means both owe");
  assert.deepEqual(losingShips([1, 5], 1), [0]);
  assert.deepEqual(losingShips([0, 0, 5], 2), [0, 1]);
  let tally = addToTally({}, "ANISA", { owed: 10 });
  tally = addToTally(tally, "REHAN", { owed: 10 });
  for (let i = 0; i < 10; i++) tally = addToTally(tally, "ANISA", { done: 1 });
  tally = addToTally(tally, "REHAN", { done: 1 }); tally = addToTally(tally, "REHAN", { done: -1 }); tally = addToTally(tally, "REHAN", { done: -1 });
  assert.deepEqual(tally, { ANISA: { done: 10, owed: 10 }, REHAN: { done: 0, owed: 10 } }, "undo never goes below zero");
  tally = addToTally(tally, "ANISA", { owed: 5 });
  assert.deepEqual(tallyRows(tally).map(([name, entry]) => [name, entry.done, entry.owed]), [["ANISA", 10, 15], ["REHAN", 0, 10]]);
});

test("homing missiles chase the nearest rival, and can be shot down or stopped by walls", () => {
  const w = createWorld(3, 1); w.pickups = [];
  const [a, b, c] = w.ships;
  Object.assign(a, { x: 150, y: 640, angle: 0, vx: 0, vy: 0, shield: 0, weapon: "missile", ammo: 2 });
  Object.assign(b, { x: 700, y: 640, shield: 0 });
  Object.assign(c, { x: 1100, y: 100, shield: 0 });
  fireWeapon(w, a);
  assert.equal(w.missiles.length, 1); assert.equal(w.missiles[0].target, b.id); assert.equal(a.ammo, 1); assert.equal(count(w, "missile"), 1);
  // The target slips sideways; the missile follows.
  for (let i = 0; i < 120 && b.alive; i++) { b.y = 640 - i * 0.8; updateMissiles(w, FIXED_STEP); }
  assert.equal(b.alive, false, "the missile caught its target"); assert.equal(a.score, 1); assert.equal(w.missiles.length, 0);
  // A bullet shoots the second one down.
  a.fireCooldown = 0; fireWeapon(w, a); assert.equal(a.weapon, null);
  const missile = w.missiles[0];
  w.bullets.push({ id: 900, owner: c.id, x: missile.x + 60, y: missile.y, vx: -1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1); updateMissiles(w, FIXED_STEP);
  assert.equal(w.missiles.length, 0); assert.equal(c.alive, true);
  // Walls stop missiles, and they burn out on their own.
  const wall = solidWalls(w)[0];
  w.missiles.push({ id: 901, owner: 0, x: wall.x - 8, y: wall.y + wall.h / 2, angle: 0, speed: 470, life: MISSILE_LIFE, target: null });
  updateMissiles(w, FIXED_STEP); assert.equal(w.missiles.length, 0);
});

test("glue splats just ahead at cruising speed, further after a dash, and slows rivals to 20% for eight seconds", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const [a, b] = w.ships;
  Object.assign(a, { x: 200, y: 600, angle: 0, vx: FLIGHT_SPEED, vy: 0, shield: 0, weapon: "glue", ammo: 1 });
  Object.assign(b, { x: 1000, y: 120, shield: 0 });
  fireWeapon(w, a);
  assert.equal(a.weapon, null); assert.equal(w.globs.length, 1); assert.equal(count(w, "glue"), 1);
  for (let i = 0; i < 120 && w.globs.length; i++) updateGlue(w, FIXED_STEP);
  assert.equal(w.puddles.length, 1);
  const near = w.puddles[0].x - 200;
  assert.ok(near > 40 && near < 140, `a cruising throw landed ${near} ahead`);
  // A throw at dash speed lands much further away.
  const v = createWorld(2, 1); v.pickups = [];
  Object.assign(v.ships[0], { x: 200, y: 600, angle: 0, vx: DASH_SPEED, vy: 0, weapon: "glue", ammo: 1 });
  fireWeapon(v, v.ships[0]);
  for (let i = 0; i < 120 && v.globs.length; i++) updateGlue(v, FIXED_STEP);
  assert.ok(v.puddles[0].x - 200 > near * 2.5, "dashing throws the glue further");
  // A rival inside the puddle crawls at a fifth of its speed; the thrower doesn't.
  const puddle = w.puddles[0];
  Object.assign(b, { x: puddle.x, y: puddle.y, angle: 0, vx: FLIGHT_SPEED, vy: 0 });
  let x = b.x; updateShip(w, b, emptyInput(), FIXED_STEP);
  assert.ok(Math.abs(b.x - x - FLIGHT_SPEED * FIXED_STEP * GLUE_SLOW) < 0.5, "a rival crawls at 20%");
  Object.assign(a, { x: puddle.x, y: puddle.y - 10, angle: 0, vx: FLIGHT_SPEED, vy: 0 });
  x = a.x; updateShip(w, a, emptyInput(), FIXED_STEP);
  assert.ok(Math.abs(a.x - x - FLIGHT_SPEED * FIXED_STEP) < 0.5, "your own glue never slows you");
  for (let t = 0; t < GLUE_TIME + 0.05; t += FIXED_STEP) updateGlue(w, FIXED_STEP);
  assert.equal(w.puddles.length, 0, "the puddle dries up after eight seconds");
});

test("missiles come three to a pickup and burst in a blast that catches nearby rivals, never the shooter", () => {
  const w = createWorld(3, 1); w.pickups = [];
  const [a, b, c] = w.ships;
  collectPickup(w, a, "missile"); assert.equal(a.ammo, 3);
  Object.assign(a, { x: 640, y: 640, shield: 0 }); Object.assign(b, { x: 700, y: 640, shield: 0 }); Object.assign(c, { x: 760, y: 600, shield: 0 });
  w.missiles.push({ id: 950, owner: a.id, x: 700, y: 620, angle: 0, speed: 0, life: 0.001, target: null });
  updateMissiles(w, FIXED_STEP);
  assert.equal(b.alive, false); assert.equal(c.alive, false, "the blast reaches a rival nearby");
  assert.equal(a.alive, true, "the shooter is never caught"); assert.equal(a.score, 2);
});

test("Steroid Pilots outrun every ship", () => {
  const top = (steroids: boolean) => {
    const w = createWorld(2, 1, "switchyard", "pilot", [], 1, { steroids }); w.pickups = [];
    const s = w.ships[0];
    ejectPilot(w, s); Object.assign(s, { x: 150, y: 640, angle: 0, vx: 0, vy: 0 });
    run(w, s, input({ shoot: true }), 60);
    return speedOf(s);
  };
  assert.ok(top(false) < 120);
  assert.ok(top(true) > FLIGHT_SPEED * SHIP_CLASSES.scout.speed, `steroid pilot only reached ${top(true)}`);
});

test("a pilot squeezed between crates still rebuilds on time, at the nearest open spot", () => {
  const w = createWorld(2, 1, "crates", "pilot"); w.pickups = [];
  const s = w.ships[0];
  ejectPilot(w, s);
  // The gap between these two crates fits a pilot but not a ship.
  Object.assign(s, { x: 340, y: 180, vx: 0, vy: 0, pilotTime: 0.05, shield: 0 });
  run(w, s, emptyInput(), 6);
  assert.equal(s.pilot, false, "rebuilt on time");
  assert.ok(!solidWalls(w).some(r => circleRect(s, SHIP_RADIUS, r)), "the new ship isn't inside a crate");
  assert.ok(Math.hypot(s.x - 340, s.y - 180) < 70, "right next to where the pilot was");
});

test("steering both ways: LEFT turns left and double-tapping it dashes left; one-way steering turns LEFT into a right turn", () => {
  const both = createWorld(2, 1, "switchyard", "ship", [], 1, { steering: "both" }); both.pickups = [];
  const s = both.ships[0];
  Object.assign(s, { x: 600, y: 620, angle: 0, vx: FLIGHT_SPEED, vy: 0, shield: 0 });
  run(both, s, input({ left: true }), 10);
  assert.ok(s.angle > Math.PI, `turned left to ${s.angle}`);
  run(both, s, emptyInput(), 30);
  Object.assign(s, { x: 600, y: 620, angle: 0, vx: FLIGHT_SPEED, vy: 0 });
  const tap = (value: Input) => { run(both, s, value, 2); run(both, s, emptyInput(), 3); run(both, s, value, 1); run(both, s, emptyInput(), 1); };
  tap(input({ left: true }));
  assert.equal(count(both, "dash"), 1);
  assert.ok(Math.abs(s.angle - Math.PI * 1.5) < 0.07, `dashed left to ${s.angle}`);
  // A right tap then a left tap is two turns, not a dash.
  run(both, s, input({ move: true }), 2); run(both, s, emptyInput(), 3); run(both, s, input({ left: true }), 1); run(both, s, emptyInput(), 1);
  assert.equal(count(both, "dash"), 1);
  const one = createWorld(2, 1); one.pickups = [];
  const t = one.ships[0];
  Object.assign(t, { x: 600, y: 620, angle: 0, vx: FLIGHT_SPEED, vy: 0 });
  run(one, t, input({ left: true }), 10);
  assert.ok(t.angle > 0 && t.angle < Math.PI, "one-way steering: LEFT turns right too");
});

test("sudden death: only the tied ships fly, and the last one flying wins unless someone pulls ahead", () => {
  const w = createWorld(4, 1, "switchyard", "pilot", [5, 5, 3, 1], 6, { contenders: [0, 1] });
  assert.deepEqual(w.ships.map(s => s.alive), [true, true, false, false]);
  destroyShip(w, w.ships[1], 0); checkRoundOver(w);
  assert.equal(w.roundOver, true); assert.equal(w.survivor, 0);
  const j = createWorld(4, 1, "switchyard", "juggernaut", [5, 5, 0, 0], 6, { contenders: [0, 1] });
  assert.ok(j.juggernaut === 0 || j.juggernaut === 1, "the Juggernaut is one of the contenders");
  assert.deepEqual(matchResult([5, 5, 3], 5, undefined, null, 0), { winner: null, suddenDeath: [0, 1] });
  assert.deepEqual(matchResult([5, 5, 3], 5, undefined, [0, 1], 1), { winner: 1, suddenDeath: null });
  assert.deepEqual(matchResult([6, 5, 3], 5, undefined, [0, 1], 1), { winner: 0, suddenDeath: null });
  assert.deepEqual(matchResult([5, 5, 3], 5, undefined, [0, 1], null), { winner: null, suddenDeath: [0, 1] });
  assert.deepEqual(matchResult([6, 4], 5, undefined, null, 1), { winner: 0, suddenDeath: null });
  assert.deepEqual(matchResult([4, 2], 5, undefined, null, 0), { winner: null, suddenDeath: null });
});

test("five or six pilots: the big map gives every ship its own spawn, and Soccer lines up three a side", () => {
  const w = createWorld(6, 3, "bigbang", "pilot");
  assert.equal(w.ships.length, 6); assert.equal(w.width, 1800); assert.equal(w.height, 1080);
  assert.equal(new Set(w.ships.map(s => `${s.x},${s.y}`)).size, 6);
  assert.equal(w.pickups.length, 5);
  const soccer = createWorld(6, 3, "switchyard", "soccer");
  assert.ok(soccer.ships.every(s => teamOf(s.id) === 0 ? s.x < 600 : s.x > 600));
  assert.equal(new Set(soccer.ships.map(s => `${s.x},${s.y}`)).size, 6);
});

test("every powerup has 12×12 pixel art in known colors", () => {
  for (const kind of POWERUP_KINDS) {
    const art = POWERUP_ART[kind];
    assert.equal(art.length, 12, kind);
    for (const row of art) {
      assert.equal(row.length, 12, `${kind}: ${row}`);
      for (const code of row) assert.ok(code === "." || code in ART_COLORS, `${kind}: ${code}`);
    }
  }
});

test("ink splats over every rival and fades after four seconds", () => {
  const w = createWorld(4, 1); w.pickups = [];
  collectPickup(w, w.ships[0], "ink");
  assert.equal(w.inks.length, 3); assert.equal(count(w, "ink"), 1);
  assert.ok(w.inks.every(ink => w.ships.slice(1).some(s => s.x === ink.x && s.y === ink.y)));
  for (let t = 0; t < INK_TIME + 0.1; t += FIXED_STEP) stepWorld(w, [], FIXED_STEP);
  assert.equal(w.inks.length, 0);
});

test("juggernaut: last place starts as a giant armored ship; wrecking it scores +2 and takes the crown", () => {
  const w = createWorld(3, 4, "switchyard", "juggernaut", [2, 0, 1]); w.pickups = [];
  const [a, b, c] = w.ships;
  assert.equal(w.juggernaut, b.id, "the player in last place starts as the Juggernaut");
  assert.equal(b.size, JUGGERNAUT_SIZE); assert.equal(b.armor, JUGGERNAUT_ARMOR); assert.equal(b.cannons, true);
  assert.ok(hitRadius(b) > hitRadius(a));
  Object.assign(b, { x: 600, y: 640, shield: 0 });
  for (let i = 0; i < JUGGERNAUT_ARMOR; i++) { assert.equal(hitShip(w, b, c.id), false); b.shield = 0; }
  assert.equal(b.armor, 0); assert.equal(b.alive, true);
  assert.equal(hitShip(w, b, c.id), true);
  assert.equal(b.alive, false, "no pilot ejects in Juggernaut"); assert.equal(c.score, 1 + 2, "a kill plus the takedown bonus");
  assert.equal(w.juggernaut, c.id); assert.equal(c.size, JUGGERNAUT_SIZE); assert.equal(count(w, "juggernaut"), 2, "crowned at the start, then handed over");
  // The Juggernaut flies slower.
  Object.assign(c, { x: 600, y: 300, angle: 0, vx: 0, vy: 0 }); Object.assign(a, { x: 600, y: 500, angle: 0, vx: 0, vy: 0 });
  run(w, c, emptyInput(), 60); run(w, a, emptyInput(), 60);
  assert.ok(speedOf(c) < speedOf(a));
});

test("space soccer: teams by side, goals score the whole team, hits only knock ships out", () => {
  const w = createWorld(4, 7, "crossfire", "soccer", [], 1, { chaos: "rain" }); w.pickups = [];
  assert.equal(w.mapId, "stadium", "Soccer always plays in the Stadium"); assert.equal(w.chaos, "none", "Asteroid Rain is switched off");
  assert.ok(w.ball); assert.deepEqual(teamsFor("soccer", 4), [0, 1, 0, 1]);
  for (const ship of w.ships) assert.equal(ship.x < 600, teamOf(ship.id) === 0, "each team starts on its own half");
  const [a, b, c] = w.ships;
  // Teammates can't hurt each other.
  Object.assign(c, { x: 300, y: 100, shield: 0 });
  w.bullets.push({ id: 1, owner: a.id, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1); assert.equal(c.pilot, false);
  // Rivals are knocked out, never eliminated, and their pilots can't be touched while the ship rebuilds.
  Object.assign(b, { x: 300, y: 100, shield: 0 });
  w.bullets.push({ id: 2, owner: a.id, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(b.alive, true); assert.equal(b.pilot, true); assert.equal(b.pilotTime, SOCCER_REBUILD); assert.equal(a.score, 0);
  b.shield = 0; assert.equal(hitShip(w, b, a.id), false);
  // Everyone else knocked out still doesn't end the round.
  stepWorld(w, [], FIXED_STEP); assert.equal(w.roundOver, false);
  // Both goals stay in view: the camera never zooms in during Soccer.
  assert.equal(cameraTarget(w, 1100, 660).scale, fullMapScale(w, 1100, 660));
  // Bullets push the ball; a ball over the right goal line scores for the left team.
  const ball = w.ball!;
  Object.assign(ball, { x: 600, y: 360, vx: 0, vy: 0 });
  w.bullets.push({ id: 3, owner: a.id, x: 540, y: 360, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1); assert.ok(ball.vx > 0);
  Object.assign(ball, { x: 1150, y: (GOAL_TOP + GOAL_BOTTOM) / 2, vx: 600, vy: 0 });
  for (let i = 0; i < 20 && !w.roundOver; i++) updateBall(w, FIXED_STEP);
  assert.equal(w.roundOver, true); assert.equal(w.goal, 0); assert.equal(count(w, "goal"), 1);
  assert.deepEqual(w.ships.map(s => s.score), [1, 0, 1, 0], "both left-side ships score");
  // The edges bounce the ball outside the goal mouth.
  const w2 = createWorld(2, 1, "switchyard", "soccer");
  Object.assign(w2.ball!, { x: 1170, y: 120, vx: 500, vy: 0 });
  updateBall(w2, FIXED_STEP); assert.ok(w2.ball!.vx < 0); assert.equal(w2.roundOver, false); assert.ok(w2.ball!.radius === BALL_RADIUS);
  // Team scores decide the match.
  assert.equal(matchWinner([5, 3, 5, 3], 5, teamsFor("soccer", 4)), 0);
  assert.equal(matchWinner([2, 5, 2, 5], 5, teamsFor("soccer", 4)), 1);
  assert.equal(matchWinner([5, 3, 5, 3], 5), null, "without teams, the tied teammates would be overtime");
  assert.deepEqual(losingShips([5, 3, 5, 3], 0), [1, 3], "the whole losing team owes pushups");
});

test("a full Space Soccer match is won by goals", () => {
  // Each ship lines up behind the ball (relative to the goal it attacks), with a little wobble, and charges or shoots it.
  const soccerInputs = (w: World) => w.ships.map(ship => {
    const ball = w.ball!, goalX = teamOf(ship.id) === 0 ? WORLD_W : 0;
    const behind = Math.atan2(ball.y - 360, ball.x - goalX), spot = { x: ball.x + Math.cos(behind) * 50, y: ball.y + Math.sin(behind) * 50 };
    const aim = Math.hypot(ship.x - spot.x, ship.y - spot.y) > 80 ? spot : ball;
    const wobble = Math.sin(w.elapsed * (1.3 + ship.id * 0.4) + ship.id) * 0.5;
    const difference = ((Math.atan2(aim.y - ship.y, aim.x - ship.x) + wobble - ship.angle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    return { move: difference > 0.2 && difference < Math.PI * 2 - 0.2, shoot: aim === ball && (difference < 0.2 || difference > Math.PI * 2 - 0.2) };
  });
  let scores = [0, 0, 0, 0], winner: number | null = null, round = 1;
  for (; round <= 40 && winner === null; round++) {
    const w = createWorld(4, 300 + round, "stadium", "soccer", scores, round, { powerups: false });
    for (let tick = 0; tick < 60 * 120 && !w.roundOver; tick++) stepWorld(w, soccerInputs(w), FIXED_STEP);
    assert.ok(w.ships.every(s => s.alive), "nobody is ever eliminated in Soccer");
    scores = w.ships.map(s => s.score);
    winner = matchWinner(scores, WIN_SCORE, teamsFor("soccer", 4));
  }
  assert.notEqual(winner, null, "the soccer match never finished");
  assert.equal(scores[winner!], WIN_SCORE); assert.equal(scores[winner! + 2], WIN_SCORE, "teammates share the score");
});

test("lights out is a presentation twist: the match plays exactly the same", () => {
  const dark = createWorld(4, 9, "switchyard", "ship", [], 1, { chaos: "dark" }), light = createWorld(4, 9, "switchyard", "ship");
  assert.equal(dark.chaos, "dark");
  for (let i = 0; i < 600; i++) { stepWorld(dark, chaseInputs(dark), FIXED_STEP); stepWorld(light, chaseInputs(light), FIXED_STEP); }
  assert.deepEqual(dark.ships.map(s => [Math.round(s.x), Math.round(s.y), s.alive]), light.ships.map(s => [Math.round(s.x), Math.round(s.y), s.alive]));
});

test("flying through a pickup collects it; dead ships cannot collect", () => {
  const w = createWorld(2, 1), s = w.ships[0];
  w.pickups = [{ id: 50, kind: "mine", x: 320, y: 100, life: 10 }];
  Object.assign(w.ships[1], { alive: false, x: 320, y: 100 });
  updatePowerups(w, FIXED_STEP);
  assert.equal(w.pickups.length, 1);
  Object.assign(s, { x: 290, y: 100, angle: 0, vx: FLIGHT_SPEED, vy: 0 });
  for (let i = 0; i < 10; i++) { updateShip(w, s, emptyInput(), FIXED_STEP); updatePowerups(w, FIXED_STEP); }
  assert.equal(w.pickups.length, 0); assert.equal(s.weapon, "mine");
});

test("pickups expire, refill one at a time up to three, and never refill under a ship", () => {
  const w = createWorld(4, 8), spots = getArena(w.mapId).pickupSpots;
  w.ships.forEach((s, i) => Object.assign(s, { x: spots[i].x, y: spots[i].y, vx: 0, vy: 0 }));
  w.pickups.forEach(p => { p.x = 60; p.y = 60 + p.id; });
  updatePowerups(w, 24.1);
  assert.equal(w.pickups.length, 1);
  for (let i = 0; i < 4; i++) { w.pickupTimer = 0; updatePowerups(w, 0.001); }
  assert.equal(w.pickups.length, 2);
  for (const p of w.pickups) assert.ok(w.ships.every(s => Math.hypot(s.x - p.x, s.y - p.y) >= 65));
  w.ships.forEach((s, i) => Object.assign(s, { x: 60 + i * 40, y: 60 }));
  for (let i = 0; i < 5; i++) { w.pickupTimer = 0; updatePowerups(w, 0.001); }
  assert.equal(w.pickups.length, 3);
});

test("speed boost makes auto-flight faster and wears off after six seconds", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  collectPickup(w, s, "speed");
  Object.assign(s, { x: 150, y: 100, angle: 0, vx: FLIGHT_SPEED, vy: 0 });
  for (let i = 0; i < 40; i++) updateShip(w, s, emptyInput(), FIXED_STEP);
  assert.ok(speedOf(s) > FLIGHT_SPEED * SPEED_MULTIPLIER * 0.95, `boosted speed ${speedOf(s)}`);
  for (let i = 0; i < SPEED_DURATION * 60; i++) { Object.assign(s, { x: 150, y: 100 }); updateShip(w, s, emptyInput(), FIXED_STEP); }
  assert.equal(s.speedTime, 0);
  for (let i = 0; i < 60; i++) { Object.assign(s, { x: 150, y: 100 }); updateShip(w, s, emptyInput(), FIXED_STEP); }
  assert.ok(Math.abs(speedOf(s) - FLIGHT_SPEED) < FLIGHT_SPEED * 0.03);
});


test("the laser charges, then sweeps a beam that cuts through walls", () => {
  const w = createWorld(3, 1); w.pickups = [];
  const [a, b, c] = w.ships;
  Object.assign(a, { x: 100, y: 200, angle: 0, vx: 0, vy: 0, shield: 1, weapon: "laser", ammo: 1 });
  Object.assign(b, { x: 560, y: 200, shield: 0 });
  Object.assign(c, { x: 1000, y: 650, shield: 0 });
  fireWeapon(w, a);
  assert.equal(a.shield, 0); assert.equal(a.weapon, null); assert.equal(a.laserTime, LASER_DURATION); assert.equal(count(w, "laser"), 1);
  assert.equal(b.alive, false, "the beam hits the instant it fires, straight through the wall"); assert.equal(a.score, 1);
  a.angle = Math.atan2(c.y - a.y, c.x - a.x);
  updateLaser(w, a, FIXED_STEP);
  assert.equal(c.alive, false, "turning sweeps the beam"); assert.equal(a.score, 2);
  for (let t = 0; t < LASER_DURATION; t += FIXED_STEP) updateLaser(w, a, FIXED_STEP);
  assert.equal(a.laserTime, 0);
  fireWeapon(w, a); assert.equal(w.bullets.length, 1);
});

test("SHOOT does nothing while a laser is firing", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { weapon: "laser", ammo: 1 });
  run(w, s, input({ shoot: true }), Math.round(LASER_DURATION * 60));
  assert.equal(w.bullets.length, 0);
});

test("forcefields block one hit, then protect briefly", () => {
  const w = createWorld(3, 1); w.pickups = [];
  const [, b, c] = w.ships;
  Object.assign(b, { x: 300, y: 100, shield: 0, forceField: SHIELD_DURATION });
  w.bullets.push({ id: 1, owner: 0, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(b.alive, true); assert.equal(b.forceField, 0); assert.equal(b.shield, 1);
  assert.equal(w.bullets.length, 0); assert.equal(count(w, "block"), 1);
  b.shield = 0;
  w.bullets.push({ id: 2, owner: 0, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(b.alive, false);
  // Lasers burn straight through a forcefield.
  const a = w.ships[0];
  Object.assign(a, { x: 100, y: 650, angle: 0, laserTime: LASER_DURATION });
  Object.assign(c, { x: 600, y: 650, shield: 0, forceField: SHIELD_DURATION });
  updateLaser(w, a, FIXED_STEP);
  assert.equal(c.alive, false);
});

test("mines drop behind the ship, arm, and only enemies set them off", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const [a, b] = w.ships;
  Object.assign(a, { x: 600, y: 640, angle: 0, weapon: "mine", ammo: 1 });
  Object.assign(b, { x: 1100, y: 100 });
  fireWeapon(w, a);
  assert.equal(w.mines.length, 1); assert.equal(a.weapon, null); assert.equal(count(w, "mine"), 1);
  const mine = w.mines[0];
  assert.ok(Math.abs(mine.x - 574) < 0.5 && Math.abs(mine.y - 640) < 0.5);
  Object.assign(b, { x: mine.x + 40, y: mine.y, shield: 0 });
  updateMines(w, FIXED_STEP);
  assert.equal(mine.fuse, null, "unarmed mines ignore enemies");
  Object.assign(b, { x: 1100, y: 100 }); Object.assign(a, { x: mine.x, y: mine.y });
  updateMines(w, MINE_ARM);
  assert.equal(mine.fuse, null, "the owner never sets off their own mine");
  Object.assign(a, { x: 1100, y: 600 }); Object.assign(b, { x: mine.x + 80, y: mine.y, shield: 0 });
  updateMines(w, FIXED_STEP);
  assert.equal(mine.fuse, MINE_DELAY); assert.equal(count(w, "beep"), 1);
  for (let i = 0; i < 30; i++) updateMines(w, FIXED_STEP);
  assert.equal(w.mines.length, 0); assert.equal(b.alive, false); assert.equal(a.score, 1);
  assert.equal(w.blasts.length, 1); assert.ok(w.events.some(e => e.type === "blast"));
});

test("mine blasts chain, can catch their owner, and stop at cover", () => {
  const w = createWorld(4, 1); w.pickups = [];
  const [owner, otherOwner, exposed, covered] = w.ships;
  w.mines.push({ id: 90, owner: 0, x: 425, y: 600, age: 5, fuse: 0.01 }, { id: 91, owner: 1, x: 540, y: 640, age: 0, fuse: null });
  Object.assign(owner, { x: 430, y: 650, shield: 0 });
  Object.assign(otherOwner, { x: 1100, y: 100, shield: 0 });
  Object.assign(exposed, { x: 660, y: 660, shield: 0 });
  Object.assign(covered, { x: 425, y: 470, shield: 0 });
  updateMines(w, FIXED_STEP);
  assert.equal(w.mines.length, 0); assert.equal(w.blasts.length, 2);
  assert.equal(owner.alive, false, "own blast"); assert.equal(exposed.alive, false, "chained blast");
  assert.equal(covered.alive, true, "cover blocks the blast");
  assert.deepEqual(w.ships.map(s => s.score), [0, 1, 0, 0]);
});

test("shooting a mine sets it off, gates crush mines, and old mines fizzle", () => {
  const w = createWorld(2, 1); w.pickups = [];
  w.mines.push({ id: 80, owner: 1, x: 400, y: 100, age: 0, fuse: null });
  w.bullets.push({ id: 81, owner: 0, x: 300, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.2);
  assert.equal(w.bullets.length, 0); assert.equal(w.mines[0].fuse, 0.15);
  for (let i = 0; i < 20; i++) updateMines(w, FIXED_STEP);
  assert.equal(w.mines.length, 0); assert.equal(w.blasts.length, 1);
  w.mines.push({ id: 82, owner: 0, x: 520, y: 360, age: 5, fuse: null }, { id: 83, owner: 0, x: 100, y: 600, age: 0, fuse: null });
  w.arena.timer = 10; updateArena(w, FIXED_STEP);
  assert.equal(w.arena.phase, 1); assert.deepEqual(w.mines.map(m => m.id), [83]);
  updateMines(w, MINE_LIFE);
  assert.equal(w.mines.length, 0); assert.equal(w.blasts.length, 1);
});

test("scatter shot fires 24 evenly spaced pellets", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { vx: 0, vy: 0, weapon: "scatter", ammo: 1 });
  fireWeapon(w, s);
  assert.equal(w.bullets.length, SCATTER_PELLETS); assert.equal(s.weapon, null); assert.equal(count(w, "scatter"), 1);
  const angles = w.bullets.map(b => Math.atan2(b.vy, b.vx)).sort((x, y) => x - y);
  for (let i = 1; i < angles.length; i++) assert.ok(Math.abs(angles[i] - angles[i - 1] - Math.PI * 2 / SCATTER_PELLETS) < 1e-6);
});

test("the auto-turret aims at the nearest enemy in sight for six shots", () => {
  const w = createWorld(3, 1); w.pickups = [];
  const [a, b, c] = w.ships;
  Object.assign(a, { x: 425, y: 600, angle: 0, vx: 0, vy: 0, weapon: "turret", ammo: 6, turretAngle: 0 });
  Object.assign(b, { x: 600, y: 640, shield: 0 });
  Object.assign(c, { x: 425, y: 470, shield: 0 });
  for (let i = 0; i < 60; i++) updateTurret(w, a, FIXED_STEP);
  const aim = Math.atan2(b.y - a.y, b.x - a.x);
  assert.ok(Math.abs(a.turretAngle - aim) < 0.01, "ignores the closer ship behind cover");
  fireWeapon(w, a);
  assert.ok(Math.abs(Math.atan2(w.bullets[0].vy, w.bullets[0].vx) - aim) < 0.01); assert.equal(a.ammo, 5);
  for (let i = 0; i < 5; i++) fireWeapon(w, a);
  assert.equal(a.weapon, null);
});

test("normal fire holds three rounds that reload one at a time", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { x: 600, y: 640, angle: Math.PI, shield: 0 });
  const shoot = (frames: number) => { for (let i = 0; i < frames; i++) { Object.assign(s, { x: 600, y: 640 }); updateShip(w, s, input({ shoot: true }), FIXED_STEP); } };
  shoot(40);
  assert.equal(w.bullets.length, MAX_SHOTS, "three quick rounds, then the gun is empty"); assert.equal(s.shots, 0);
  shoot(30);
  assert.equal(w.bullets.length, MAX_SHOTS + 1, "one more round after a reload");
  w.bullets = [];
  run(w, s, emptyInput(), Math.ceil(RELOAD_TIME * MAX_SHOTS * 60) + 2);
  assert.equal(s.shots, MAX_SHOTS);
  Object.assign(s, { cannons: true }); fireWeapon(w, s);
  assert.equal(w.bullets.length, 3); assert.equal(s.shots, MAX_SHOTS - 1, "cannons spend one round for three bullets");
  Object.assign(s, { shots: 0, weapon: "scatter", ammo: 1 }); fireWeapon(w, s);
  assert.equal(w.bullets.length, 3 + 24, "weapons do not need rounds");
  const before = w.bullets.length; fireWeapon(w, s);
  assert.equal(w.bullets.length, before, "an empty gun does not fire");
});

test("the camera frames every ship, zooms in when they bunch up, and never leaves the arena", () => {
  const w = createWorld(4, 1);
  const width = 1000, height = 600, base = fullMapScale(w, width, height);
  const spread = cameraTarget(w, width, height);
  assert.equal(spread.scale, base); assert.equal(spread.x, WORLD_W / 2); assert.equal(spread.y, WORLD_H / 2);
  w.ships.forEach((s, i) => Object.assign(s, { x: 100 + i * 20, y: 100 + i * 10 }));
  const close = cameraTarget(w, width, height);
  assert.equal(close.scale, base * MAX_ZOOM);
  const halfW = width / close.scale / 2, halfH = height / close.scale / 2;
  assert.ok(close.x - halfW >= 0 && close.y - halfH >= 0, "view is clamped inside the arena");
  for (const s of w.ships) assert.ok(Math.abs(s.x - close.x) < halfW && Math.abs(s.y - close.y) < halfH, "every ship is in view");
  w.ships.forEach((s, i) => Object.assign(s, { x: 500 + i * 60, y: 300 + i * 40 }));
  const middle = cameraTarget(w, width, height);
  assert.ok(middle.scale > base && middle.scale < base * MAX_ZOOM);
  const camera = { ...spread };
  for (let i = 0; i < 240; i++) updateCamera(camera, w, width, height, FIXED_STEP);
  assert.ok(Math.abs(camera.scale - middle.scale) < 0.01 && Math.abs(camera.x - middle.x) < 1 && Math.abs(camera.y - middle.y) < 1);
});

test("side cannons add two angled bullets to every normal shot", () => {
  const w = createWorld(2, 1); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { angle: 0, vx: 0, vy: 0, cannons: true });
  fireWeapon(w, s);
  const angles = w.bullets.map(b => Math.atan2(b.vy, b.vx)).sort((x, y) => x - y);
  assert.equal(angles.length, 3);
  assert.ok(Math.abs(angles[0] + CANNON_SPREAD) < 1e-6 && Math.abs(angles[1]) < 1e-6 && Math.abs(angles[2] - CANNON_SPREAD) < 1e-6);
});

test("jouster blades wreck ships they touch, pierce forcefields, and break after one kill", () => {
  const w = createWorld(3, 1); w.pickups = [];
  const [a, b, c] = w.ships;
  Object.assign(a, { x: 600, y: 640, angle: 0 });
  collectPickup(w, a, "jouster");
  assert.equal(a.jousterLeft && a.jousterRight, true); assert.ok(a.speedTime >= 3);
  Object.assign(b, { x: 610, y: 661, shield: 0, forceField: SHIELD_DURATION });
  Object.assign(c, { x: 610, y: 619, shield: 1 });
  updateJousters(w);
  assert.equal(b.alive, false); assert.equal(a.score, 1); assert.equal(count(w, "joust"), 1);
  assert.equal(a.jousterRight, false); assert.equal(a.jousterLeft, true, "spawn protection is respected");
  assert.equal(c.alive, true);
});

test("Pilot Hunters: a wreck ejects a pilot, and only hitting the pilot scores", () => {
  const w = createWorld(2, 1, "switchyard", "pilot"); w.pickups = [];
  const [a, b] = w.ships;
  Object.assign(b, { x: 300, y: 100, shield: 0, weapon: "mine", ammo: 1, cannons: true });
  w.bullets.push({ id: 1, owner: 0, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(b.alive, true); assert.equal(b.pilot, true); assert.equal(a.score, 0, "wrecking a ship does not score");
  assert.equal(b.pilotTime, PILOT_REBUILD); assert.equal(b.cannons, false); assert.equal(count(w, "eject"), 1);
  assert.deepEqual(w.pickups.map(p => p.kind), ["mine"], "the unused weapon drops out");
  w.bullets.push({ id: 2, owner: 0, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(b.alive, true, "a fresh pilot has a moment of grace"); assert.equal(w.bullets.length, 1);
  w.bullets = []; b.shield = 0;
  w.bullets.push({ id: 3, owner: 0, x: 250, y: b.y, vx: 1000, vy: 0, life: 1 }); b.x = 300;
  updateProjectiles(w, 0.1);
  assert.equal(b.alive, false); assert.equal(b.pilot, false); assert.equal(a.score, 1);
});

test("lasers and mine blasts kill in one go: no pilot ejects and shields don't help", () => {
  const w = createWorld(3, 1, "switchyard", "pilot"); w.pickups = [];
  const [a, b, c] = w.ships;
  assert.ok(LASER_DURATION <= 0.2, "the laser is instant");
  Object.assign(a, { x: 100, y: 100, angle: 0, vx: 0, vy: 0, weapon: "laser", ammo: 1 });
  Object.assign(b, { x: 700, y: 100, shield: 0, forceField: SHIELD_DURATION });
  fireWeapon(w, a);
  updateLaser(w, a, FIXED_STEP);
  assert.equal(b.alive, false, "one laser hit ends the ship and its pilot"); assert.equal(b.pilot, false); assert.equal(a.score, 1);
  assert.equal(count(w, "eject"), 0);
  Object.assign(c, { x: 600, y: 640, shield: 0, forceField: SHIELD_DURATION });
  w.mines.push({ id: 60, owner: 0, x: 620, y: 600, age: 5, fuse: 0.01 });
  updateMines(w, FIXED_STEP);
  assert.equal(c.alive, false, "one blast ends the ship and its pilot"); assert.equal(c.pilot, false); assert.equal(a.score, 2);
});

test("pilots paddle with MOVE and SHOOT, can't grab pickups, and rebuild their ship", () => {
  const w = createWorld(2, 1, "switchyard", "pilot"); w.pickups = [];
  const s = w.ships[1];
  Object.assign(s, { x: 600, y: 620, angle: 0, vx: 0, vy: 0, pilot: true, pilotTime: PILOT_REBUILD, shield: 0 });
  run(w, s, input({ shoot: true }), 30);
  assert.ok(s.x > 620 && s.x < 680, `pilots are slow: x=${s.x}`); assert.equal(s.thrusting, true);
  const angle = s.angle; run(w, s, input({ move: true }), 10); assert.ok(s.angle > angle);
  w.pickups = [{ id: 9, kind: "laser", x: s.x, y: s.y, life: 10 }];
  updatePowerups(w, FIXED_STEP);
  assert.equal(w.pickups.length, 1); assert.equal(s.weapon, null);
  run(w, s, emptyInput(), Math.ceil(PILOT_REBUILD * 60));
  assert.equal(s.pilot, false); assert.ok(s.shield > 0, "a rebuilt ship starts protected"); assert.equal(s.shots, MAX_SHOTS);
});

test("ramming a pilot with a ship scores; pilots don't collide with each other", () => {
  const w = createWorld(3, 1, "switchyard", "pilot"); w.pickups = [];
  const [a, b, c] = w.ships;
  Object.assign(a, { x: 600, y: 620, shield: 0 });
  Object.assign(b, { x: 612, y: 620, pilot: true, pilotTime: 3, shield: 0 });
  collideShips(w);
  assert.equal(b.alive, false); assert.equal(a.score, 1);
  Object.assign(b, { alive: true, pilot: true, pilotTime: 3, shield: 0, x: 400, y: 620 });
  Object.assign(c, { pilot: true, pilotTime: 3, shield: 0, x: 405, y: 620 });
  collideShips(w);
  assert.equal(b.alive && c.alive, true);
});

test("crews share one ship: one player steers, the other shoots", () => {
  assert.deepEqual(seatsFor(2, true), [{ ship: 0, role: "both" }, { ship: 1, role: "both" }], "two players never share");
  const four = seatsFor(4, true), three = seatsFor(3, true);
  assert.equal(shipCount(four), 2); assert.equal(shipCount(three), 2);
  assert.deepEqual(three.map(s => s.role), ["move", "shoot", "both"]);
  const pressed = shipInputs(four, [input({ shoot: true }), input({ move: true }), emptyInput(), input({ move: true })]);
  assert.deepEqual(pressed, [{ move: true, left: false, shoot: true }, { move: false, left: false, shoot: true }], "either key works your role only");
  const steer = shipInputs(four, [input({ left: true }), input({ left: true }), emptyInput(), emptyInput()]);
  assert.deepEqual(steer[0], { move: false, left: true, shoot: true }, "the steerer's LEFT turns left; the gunner's fires");
  assert.deepEqual(shipInputs(seatsFor(3, false), [input({ move: true }), input({ shoot: true }), emptyInput()]).length, 3);
});

test("black holes bend bullets, drag ships in, and swallow them without scoring", () => {
  const w = createWorld(2, 1, "horizon"); w.pickups = [];
  const [a, b] = w.ships;
  Object.assign(a, { x: 600, y: 230, vx: 0, vy: 0, shield: 0 });
  w.bullets.push({ id: 1, owner: 1, x: 400, y: 250, vx: 740, vy: 0, life: 1 });
  updateHazards(w, 0.1);
  assert.ok(a.vy > 0, "ship pulled toward the core"); assert.ok(w.bullets[0].vy > 0, "bullet bends toward the core");
  Object.assign(b, { x: 605, y: 360, shield: 1 });
  updateHazards(w, FIXED_STEP);
  assert.equal(b.alive, false); assert.equal(count(w, "void"), 1); assert.deepEqual(w.ships.map(s => s.score), [0, 0]);
});

test("bumpers fling ships and bounce bullets; spinners shove ships and stop bullets", () => {
  const w = createWorld(2, 1, "turnstile"); w.pickups = [];
  const s = w.ships[0], bumper = getArena("turnstile").bumpers![0];
  Object.assign(s, { x: bumper.x + bumper.radius + 5, y: bumper.y, vx: -FLIGHT_SPEED, vy: 0, shield: 0 });
  w.bullets.push({ id: 1, owner: 1, x: bumper.x - bumper.radius - 2, y: bumper.y, vx: 740, vy: 0, life: 1 });
  updateHazards(w, FIXED_STEP);
  assert.ok(s.vx > 400, "flung away"); assert.ok(w.bullets[0].vx < 0, "bullet bounced back"); assert.equal(count(w, "bump"), 1);
  const spinner = getArena("turnstile").spinners![0], [, tip] = spinnerSegment(spinner, w.elapsed);
  Object.assign(s, { x: tip.x - 20, y: tip.y, vx: 0, vy: 0 });
  w.bullets = [{ id: 2, owner: 1, x: spinner.x + 60, y: spinner.y, vx: 0, vy: 740, life: 1 }];
  updateHazards(w, FIXED_STEP);
  assert.ok(Math.hypot(s.vx, s.vy) > 50, "shoved by the bar"); assert.equal(w.bullets.length, 0, "bar stops bullets");
});

test("on Wraparound, ships and bullets leave one edge and come back on the other", () => {
  const w = createWorld(2, 1, "wraparound"); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { x: 5, y: 100, angle: Math.PI, vx: -FLIGHT_SPEED, vy: 0, shield: 0 });
  run(w, s, emptyInput(), 3);
  assert.ok(s.x > WORLD_W - 20, `wrapped to x=${s.x}`);
  w.bullets.push({ id: 1, owner: 0, x: 600, y: 5, vx: 0, vy: -740, life: 1 });
  updateProjectiles(w, 0.02);
  assert.ok(w.bullets[0].y > WORLD_H - 20);
});

test("crates take two bullets, shatter under lasers and blasts, then rebuild when clear", () => {
  const w = createWorld(2, 1, "crates"); w.pickups = [];
  const crate = w.crates.find(c => c.id === "crate-300-180")!;
  const shoot = () => { w.bullets.push({ id: w.nextId++, owner: 0, x: 200, y: 180, vx: 1000, vy: 0, life: 1 }); updateProjectiles(w, 0.2); };
  shoot(); assert.equal(crate.hp, 1); shoot(); assert.equal(crate.hp, 0); assert.equal(count(w, "crate"), 1);
  assert.ok(!solidWalls(w).includes(crate));
  Object.assign(w.ships[0], { x: 300, y: 180 });
  updateArena(w, CRATE_REGEN + 1); assert.equal(crate.hp, 0, "waits while a ship is inside");
  Object.assign(w.ships[0], { x: 145, y: 600 }); updateArena(w, FIXED_STEP); assert.equal(crate.hp, 2);
  Object.assign(w.ships[0], { x: 200, y: 260, angle: 0, laserTime: 0.5 });
  updateLaser(w, w.ships[0], FIXED_STEP);
  assert.ok(w.crates.filter(c => c.y === 235 && c.x < 600).every(c => c.hp === 0), "laser smashes the whole row");
});

test("portals send ships and bullets out of the linked portal with the same velocity", () => {
  const w = createWorld(2, 1, "warpzone"); w.pickups = [];
  const s = w.ships[0], pair = getArena("warpzone").portals![0];
  const a = portalPosition(pair.a, w.elapsed), b = portalPosition(pair.b, w.elapsed);
  Object.assign(s, { x: a.x - 5, y: a.y, vx: FLIGHT_SPEED, vy: 0, shield: 0 });
  updateHazards(w, FIXED_STEP);
  assert.ok(Math.hypot(s.x - b.x, s.y - b.y) < 60, "came out of the twin portal"); assert.ok(s.vx > 0); assert.equal(count(w, "warp"), 1);
  w.events = []; updateHazards(w, FIXED_STEP);
  assert.equal(count(w, "warp"), 0, "no instant bounce back");
  w.bullets.push({ id: 1, owner: 1, x: b.x, y: b.y + 5, vx: 0, vy: 740, life: 1 });
  updateHazards(w, FIXED_STEP);
  assert.ok(Math.hypot(w.bullets[0].x - a.x, w.bullets[0].y - a.y) < 40, "bullets warp too");
});

test("laser grid beams take turns, warn before switching, zap ships and stop bullets", () => {
  const grid = getArena("lasergrid").grid!;
  assert.equal(gridState(grid, 0.5).live, 0); assert.equal(gridState(grid, 0.5).warning, null);
  assert.equal(gridState(grid, grid.period - 0.5).warning, 1); assert.equal(gridState(grid, grid.period + 0.5).live, 1);
  const w = createWorld(2, 1, "lasergrid"); w.pickups = [];
  const [a, b] = w.ships, beam = gridState(grid, w.elapsed).beams[0];
  Object.assign(a, { x: beam.a.x, y: (beam.a.y + beam.b.y) / 2, shield: 0 });
  w.bullets.push({ id: 1, owner: 1, x: beam.a.x - 2, y: beam.a.y + 40, vx: 740, vy: 0, life: 1 });
  updateHazards(w, FIXED_STEP);
  assert.equal(a.alive, false); assert.deepEqual(w.ships.map(s => s.score), [0, 0], "beams don't score for anyone");
  assert.equal(w.bullets.length, 0);
  w.elapsed = grid.period + 0.1;
  Object.assign(b, { x: beam.a.x, y: (beam.a.y + beam.b.y) / 2, shield: 0 });
  updateHazards(w, FIXED_STEP);
  assert.equal(b.alive, true, "that beam is off in the next phase");
});

test("black holes bend lasers and can swallow the beam", () => {
  const w = createWorld(2, 1, "horizon"); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { x: 100, y: 250, angle: 0 });
  const bent = laserPath(w, s), end = bent[bent.length - 1];
  assert.ok(bent.length > 3); assert.ok(end.y > 260, `beam bends toward the hole, ends at y=${end.y}`);
  Object.assign(s, { x: 100, y: 360, angle: 0 });
  const straightIn = laserPath(w, s), last = straightIn[straightIn.length - 1];
  assert.ok(Math.hypot(last.x - 600, last.y - 360) < 45, "aimed dead center, the hole eats the beam");
  const plain = createWorld(2, 1, "switchyard");
  assert.equal(laserPath(plain, plain.ships[0]).length, 2, "straight everywhere else");
});

test("Tank armor soaks one hit but not lasers; Scouts fly faster and fire slower", () => {
  const w = createWorld(3, 1, "switchyard", "ship", [], 1, { classes: ["tank", "scout", "tank"] });
  w.pickups = [];
  const [tank, scout, tank2] = w.ships;
  assert.equal(tank.armor, 1); assert.equal(scout.armor, 0);
  Object.assign(tank, { x: 300, y: 100, shield: 0 });
  w.bullets.push({ id: 1, owner: 1, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(tank.alive, true); assert.equal(tank.armor, 0); assert.equal(count(w, "armor"), 1);
  tank.shield = 0;
  w.bullets.push({ id: 2, owner: 1, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(tank.alive, false, "second hit lands");
  Object.assign(scout, { x: 100, y: 640, angle: 0, laserTime: LASER_DURATION });
  Object.assign(tank2, { x: 500, y: 640, shield: 0 });
  updateLaser(w, scout, FIXED_STEP);
  assert.equal(tank2.alive, false, "lasers ignore armor");
  const speeds = createWorld(2, 1, "switchyard", "ship", [], 1, { classes: ["tank", "scout"] });
  speeds.pickups = [];
  for (const ship of speeds.ships) { Object.assign(ship, { x: 150, y: 100, angle: 0 }); run(speeds, ship, emptyInput(), 60); }
  assert.ok(Math.abs(speedOf(speeds.ships[0]) - FLIGHT_SPEED * SHIP_CLASSES.tank.speed) < 5);
  assert.ok(Math.abs(speedOf(speeds.ships[1]) - FLIGHT_SPEED * SHIP_CLASSES.scout.speed) < 5);
  fireWeapon(speeds, speeds.ships[1]);
  assert.ok(Math.abs(speeds.ships[1].fireCooldown - 0.24 * SHIP_CLASSES.scout.cooldown) < 1e-9);
});

test("Bounty Hunter: the gold ship earns points over time and wrecking it steals the bounty", () => {
  const w = createWorld(3, 7, "switchyard", "ship", [], 1, { chaos: "bounty" });
  w.pickups = [];
  assert.notEqual(w.bounty, null);
  const holder = w.ships[w.bounty!], thief = w.ships.find(s => s.id !== holder.id)!;
  Object.assign(holder, { x: 600, y: 640 });
  for (let t = 0; t < BOUNTY_TICK * 2 + 0.1; t += FIXED_STEP) { updateChaos(w, FIXED_STEP); }
  assert.equal(holder.score, 2); assert.equal(count(w, "bounty") >= 0, true);
  Object.assign(holder, { x: 300, y: 100, shield: 0 });
  w.bullets.push({ id: 1, owner: thief.id, x: 250, y: 100, vx: 1000, vy: 0, life: 1 });
  updateProjectiles(w, 0.1);
  assert.equal(w.bounty, thief.id); assert.equal(thief.score, 1); assert.equal(w.banner?.text.endsWith("HAS THE BOUNTY"), true);
});

test("Asteroid Rain: the border closes in, meteors crush, and the survivor earns a bonus", () => {
  const w = createWorld(3, 2, "switchyard", "ship", [], 1, { chaos: "rain" });
  w.pickups = [];
  const [a, b, c] = w.ships;
  w.elapsed = ZONE_DELAY + 10; updateChaos(w, 1);
  const zone = zoneBounds(w);
  assert.ok(zone.left > 10 && zone.top > 10);
  Object.assign(a, { x: zone.left - 5, y: 360 });
  updateChaos(w, FIXED_STEP);
  assert.equal(a.alive, false, "outside the border is deadly");
  Object.assign(b, { x: 600, y: 360, shield: 0 });
  w.meteors = [{ id: 99, x: 610, y: 360, radius: 52, fuse: 0.01, maxFuse: METEOR_WARNING }];
  updateChaos(w, FIXED_STEP);
  assert.equal(b.alive, false); assert.equal(count(w, "meteor"), 1);
  Object.assign(c, { x: 600, y: 500 });
  stepWorld(w, [], FIXED_STEP);
  assert.equal(w.roundOver, true); assert.equal(w.survivor, c.id); assert.equal(c.score, 1, "survivor bonus");
});

test("a laser can take out several ships at once, scoring for each", () => {
  const w = createWorld(4, 1); w.pickups = [];
  const [a, b, c] = w.ships;
  Object.assign(a, { x: 100, y: 100, angle: 0, laserTime: LASER_DURATION, score: WIN_SCORE - 1 });
  Object.assign(b, { x: 300, y: 100, shield: 0 });
  Object.assign(c, { x: 450, y: 100, shield: 0 });
  updateLaser(w, a, FIXED_STEP);
  assert.equal(a.score, WIN_SCORE + 1); assert.equal(b.alive || c.alive, false);
  assert.equal(matchWinner(w.ships.map(s => s.score)), 0);
});
// Play whole matches round by round with the chasing AI until someone wins. The AI flies straight into hazards
// (Laser Grid beams score nobody a point), so a hazard-heavy match can take dozens of rounds.
for (const [map, mode] of ARENAS.flatMap(m => [[m, "ship"], [m, "pilot"]] as const)) test(`a full four-player ${mode === "pilot" ? "Pilot Hunters" : "Ship Hunters"} match on ${map.name} is won over several rounds`, () => {
  let scores = [0, 0, 0, 0], round = 1, winner: number | null = null;
  for (; round <= 80 && winner === null; round++) {
    const w = createWorld(4, 100 + round, map.id, mode, scores, round);
    for (let tick = 0; tick < 60 * 120 && !w.roundOver; tick++) {
      stepWorld(w, chaseInputs(w), FIXED_STEP);
      for (const ship of w.ships) assert.ok(Number.isFinite(ship.x) && Number.isFinite(ship.y));
      for (const ship of w.ships) if (ship.alive && !ship.pilot) assert.ok(!solidWalls(w).some(r => circleRect(ship, SHIP_RADIUS - 2, r)), "ship inside a wall");
    }
    assert.ok(w.roundOver, `${map.name} round ${round} never ended`);
    assert.ok(w.ships.filter(s => s.alive).length <= 1);
    scores = w.ships.map(s => s.score);
    winner = matchWinner(scores);
  }
  assert.notEqual(winner, null, `${map.name} match did not finish in 80 rounds`);
  assert.ok(scores[winner!] >= WIN_SCORE);
});

// Six ships on the big map, with both-ways steering, Steroid Pilots and sudden death deciding ties at the line.
for (const mode of ["ship", "pilot"] as const) test(`a full six-player ${mode === "pilot" ? "Pilot Hunters" : "Ship Hunters"} match on BIG BANG is won, with sudden death on a tie`, () => {
  let scores = [0, 0, 0, 0, 0, 0], contenders: number[] | null = null, winner: number | null = null;
  for (let round = 1; round <= 80 && winner === null; round++) {
    const w = createWorld(6, 200 + round, "bigbang", mode, scores, round, { steering: "both", steroids: true, contenders: contenders ?? undefined });
    for (let tick = 0; tick < 60 * 120 && !w.roundOver; tick++) stepWorld(w, chaseInputs(w), FIXED_STEP);
    assert.ok(w.roundOver, `round ${round} never ended`);
    if (contenders) assert.ok(w.ships.every(s => contenders!.includes(s.id) || s.score === scores[s.id]), "watchers never score in sudden death");
    scores = w.ships.map(s => s.score);
    ({ winner, suddenDeath: contenders } = matchResult(scores, WIN_SCORE, undefined, w.contenders, w.survivor));
  }
  assert.notEqual(winner, null, "the six-player match did not finish in 80 rounds");
});

test("bots at every difficulty fly whole matches without getting stuck", () => {
  for (const level of BOT_LEVELS) for (const steering of ["one", "both"] as const) {
    let scores = [0, 0, 0, 0], winner: number | null = null, round = 1;
    for (; round <= 60 && winner === null; round++) {
      const w = createWorld(4, 300 + round, "switchyard", "pilot", scores, round, { steering });
      const bots = w.ships.map(s => new Bot(level, 50 + s.id + round * 7));
      for (let tick = 0; tick < 60 * 240 && !w.roundOver; tick++) stepWorld(w, w.ships.map(s => bots[s.id].think(w, s, FIXED_STEP)), FIXED_STEP);
      assert.ok(w.roundOver, `${level} ${steering} round ${round} never ended`);
      scores = w.ships.map(s => s.score);
      winner = matchWinner(scores);
    }
    assert.notEqual(winner, null, `${level} bots (${steering} steering) never finished a match`);
  }
});

test("harder bots beat easier ones", () => {
  const duel = (strong: BotLevel, weak: BotLevel) => {
    let wins = 0;
    for (let round = 0; round < 24; round++) {
      const w = createWorld(2, 900 + round, "switchyard", "ship");
      // Swap sides every round so spawn luck evens out.
      const levels = round % 2 ? [weak, strong] : [strong, weak], bots = levels.map((level, i) => new Bot(level, round * 13 + i));
      for (let tick = 0; tick < 60 * 60 && !w.roundOver; tick++) stepWorld(w, w.ships.map(s => bots[s.id].think(w, s, FIXED_STEP)), FIXED_STEP);
      if (w.survivor !== null && levels[w.survivor] === strong) wins++;
    }
    return wins;
  };
  const hard = duel("hard", "easy"), insane = duel("insane", "medium");
  assert.ok(hard >= 15, `hard beat easy only ${hard}/24 times`);
  assert.ok(insane >= 13, `insane beat medium only ${insane}/24 times`);
});

test("STICK AIM: a controller's stick turns the ship to face it, the short way, and ○ dashes toward it", () => {
  const w = createWorld(2, 1, "switchyard", "ship", [], 1, { steering: "aim" }); w.pickups = [];
  const s = w.ships[0];
  Object.assign(s, { x: 600, y: 620, angle: 0, vx: FLIGHT_SPEED, vy: 0, shield: 0 });
  run(w, s, input({ stick: { x: 0, y: -1 } }), 30);
  assert.ok(Math.abs(s.angle - Math.PI * 1.5) < 0.01, `turned left to face up: ${s.angle}`);
  run(w, s, input({ stick: { x: 0, y: -1 } }), 20);
  assert.ok(Math.abs(speedOf(s) - FLIGHT_SPEED) < 5, "still at full speed");
  Object.assign(s, { angle: 0 });
  run(w, s, input({ stick: { x: -1, y: 0.05 }, dash: true }), 1);
  assert.equal(count(w, "dash"), 1); assert.ok(Math.abs(s.angle - Math.atan2(0.05, -1)) < 0.01, "dashed toward the stick");
  run(w, s, input({ dash: true }), 5);
  assert.equal(count(w, "dash"), 1, "holding ○ dashes once");
  // In the classic style the stick does nothing.
  const classic = createWorld(2, 1); classic.pickups = [];
  Object.assign(classic.ships[0], { angle: 0 });
  run(classic, classic.ships[0], input({ stick: { x: 0, y: -1 }, dash: true }), 10);
  assert.equal(classic.ships[0].angle, 0); assert.equal(count(classic, "dash"), 0);
});

test("STICK DRIVE: the stick sets speed, letting go stops, R2 boosts on fuel and L2 creeps; touch players fly normally", () => {
  const w = createWorld(2, 1, "switchyard", "ship", [], 1, { steering: "drive" }); w.pickups = [];
  const s = w.ships[0];
  const settle = (value: Input) => { Object.assign(s, { x: 600, y: 620, angle: 0 }); run(w, s, value, 40); return speedOf(s); };
  assert.ok(settle(input({ stick: { x: 0, y: 0 } })) < 5, "centred stick: the ship stops");
  const half = settle(input({ stick: { x: 0.625, y: 0 } })), full = settle(input({ stick: { x: 1, y: 0 } }));
  assert.ok(Math.abs(half / full - 0.5) < 0.05, `half push, half speed (${half} vs ${full})`);
  assert.ok(Math.abs(settle(input({ stick: { x: 1, y: 0 }, fine: true })) / full - FINE_SPEED) < 0.05, "L2 close control");
  s.fuel = 1;
  const boosted = settle(input({ stick: { x: 1, y: 0 }, boost: true }));
  assert.ok(boosted > full * 1.6, "R2 boost"); assert.ok(s.fuel < 1 && s.fuel > 0, "boost burns fuel");
  s.fuel = 0.01;
  const dry = settle(input({ stick: { x: 1, y: 0 }, boost: true }));
  assert.ok(s.fuelLocked && s.fuel < 0.25, "the tank ran dry"); assert.ok(Math.abs(dry - full) < 8, "no fuel, no boost until it refills a bit");
  run(w, s, input({ stick: { x: 1, y: 0 } }), 60 * BOOST_REFILL + 5);
  assert.equal(s.fuel, 1, "fuel refills");
  // A touch or keyboard player (no stick) keeps the normal always-forward flight, turning both ways.
  const t = w.ships[1];
  Object.assign(t, { x: 600, y: 300, angle: 0, vx: FLIGHT_SPEED, vy: 0, shield: 0 });
  run(w, t, input({ left: true }), 30);
  assert.ok(t.angle > Math.PI, "touch players turn both ways");
  run(w, t, emptyInput(), 20);
  assert.ok(Math.abs(speedOf(t) - FLIGHT_SPEED) < 10, "touch players always fly at full speed");
});

// Controllers and keyboard players in one match: the first seats are keyboard / touch, controllers fill the rest.
test("input plan: keyboard and touch seats first, controllers after, up to six players", () => {
  assert.deepEqual(inputPlan(2, [5, 7]), [null, null, 5, 7]);
  assert.deepEqual(inputPlan(4, [3, 4, 9]), [null, null, null, null, 3, 4], "six seats at most");
  assert.deepEqual(inputPlan(0, [0, 1, 2, 3, 4, 5]), [0, 1, 2, 3, 4, 5], "controllers only");
  assert.deepEqual(inputPlan(3, []), [null, null, null], "touch and keyboard only");
  assert.deepEqual(inputPlan(9, []), [null, null, null, null], "only four seats have corners and keys");
});
test("a seat held by a controller ignores its keys, while keyboard seats keep flying", () => {
  const plan = inputPlan(2, [5, 7]), manager = new InputManager(), flies = (p: number) => plan[p] === null;
  assert.equal(manager.key("KeyQ", true, flies), true, "P1 (keyboard) shoots");
  assert.equal(manager.key("KeyO", true, flies), true, "P2 (keyboard) turns");
  assert.equal(manager.key("KeyA", true, flies), false, "P3 holds a controller: A is ignored");
  assert.equal(manager.key("KeyL", true, flies), false, "P4 holds a controller: L is ignored");
  const [p1, p2, p3, p4] = manager.snapshot(4);
  assert.equal(p1.shoot, true); assert.equal(p2.move, true); assert.deepEqual(p3, emptyInput()); assert.deepEqual(p4, emptyInput());
  // Letting go always works.
  manager.key("KeyQ", false, flies); assert.equal(manager.snapshot(4)[0].shoot, false);
});
test("2 controller players and 2 keyboard players fly one match, each with their own ship", () => {
  const w = createWorld(4, 3, "switchyard", "ship", [], 1, { powerups: false, fixedSpawns: true });
  const seats = seatsFor(4, false), plan = inputPlan(2, [5, 7]), manager = new InputManager();
  w.ships.forEach(s => { s.shield = 0; s.shots = 3; });
  const angles = w.ships.map(s => s.angle);
  // P1 and P2 on the keyboard (Q shoots; O turns), P3 and P4 on controllers (✕ shoots on pad 5; R1 turns on pad 7), fed the way the game loop does.
  manager.key("KeyQ", true, p => plan[p] === null); manager.key("KeyO", true, p => plan[p] === null);
  manager.press("pad:5:shoot", 2, "shoot"); manager.press("pad:7:move", 3, "move");
  for (let i = 0; i < 20; i++) stepWorld(w, shipInputs(seats, manager.snapshot(seats.length)), FIXED_STEP);
  const turned = (i: number) => Math.abs(Math.atan2(Math.sin(w.ships[i].angle - angles[i]), Math.cos(w.ships[i].angle - angles[i]))) > 0.2;
  assert.ok(!turned(0) && turned(1) && !turned(2) && turned(3), "P2 (keys) and P4 (controller) turn; P1 and P3 fly straight");
  const shooters = new Set(w.bullets.map(b => b.owner));
  assert.deepEqual([...shooters].sort(), [0, 2], "P1 (keys) and P3 (controller) fired from their own ships");
});
test("Xbox controllers are recognised and use the same standard buttons as PlayStation ones", () => {
  for (const id of ["Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)", "Microsoft X-Box 360 pad", "Xbox 360 Controller (XInput STANDARD GAMEPAD)", "Controller (045e-0b13)"]) assert.equal(padKind(id), "xbox", id);
  for (const id of ["Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)", "DualSense Wireless Controller", "8BitDo Pro 2"]) assert.equal(padKind(id), "ps", id);
  assert.equal(padLabel("cross", ["xbox"]), "A"); assert.equal(padLabel("circle", ["xbox"]), "B"); assert.equal(padLabel("options", ["xbox"]), "MENU");
  assert.equal(padLabel("cross", ["ps"]), "✕"); assert.equal(padLabel("cross", ["ps", "xbox", "xbox"]), "✕ / A"); assert.equal(padLabel("options"), "OPTIONS / MENU");
  assert.equal(padPair("l1", "r1", ["xbox"]), "LB / RB"); assert.equal(padPair("l1", "r1", ["ps", "xbox"]), "L1 / R1 · LB / RB");
  // A stubbed Xbox pad: A = 0, B = 1, LB = 4, RB = 5, LT = 6, RT = 7 (analog), View = 8, Menu = 9.
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const pad = { index: 0, id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)", connected: true, mapping: "standard", axes: [0.5, -0.5, 0, 0], buttons };
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => [pad] }, configurable: true });
  try {
    const reader = new PadReader();
    assert.equal(reader.poll()[0].kind, "xbox");
    buttons[0].pressed = true; buttons[5].pressed = true; buttons[7].value = 0.9; buttons[8].pressed = true;
    const [state] = reader.poll();
    assert.deepEqual([state.held.cross, state.held.r1, state.held.r2, state.held.l1, state.pressed.view, state.stick], [true, true, true, false, true, { x: 0.5, y: -0.5 }]);
    assert.equal(pausePressed(state), true, "VIEW pauses on an Xbox pad");
    assert.equal(pausePressed({ kind: "ps", pressed: { ...state.pressed, options: false } }), true, "SHARE also pauses on a PlayStation pad (in case OPTIONS isn't reported)");
    buttons[9].pressed = true;
    assert.equal(pausePressed({ kind: "ps", pressed: reader.poll()[0].pressed }), true, "MENU / OPTIONS pause");
  } finally { if (original) Object.defineProperty(globalThis, "navigator", original); else delete (globalThis as { navigator?: unknown }).navigator; }
});

test("practice: hits only flash, hazards respawn you, nobody scores and the round never ends", () => {
  const w = createWorld(2, 1, "switchyard", "pilot", [], 0, { practice: true }); w.pickups = [];
  const [a, b] = w.ships;
  Object.assign(b, { shield: 0 });
  assert.equal(hitShip(w, b, a.id, "lethal"), false);
  assert.equal(b.alive, true); assert.equal(b.pilot, false); assert.equal(a.score, 0);
  assert.ok(w.callouts.some(c => c.text === "HIT!"));
  destroyShip(w, b, b.id);
  assert.equal(b.alive, true, "a hazard bounces you back to a spawn");
  for (const s of w.ships) Object.assign(s, { alive: s.id === 0 });
  checkRoundOver(w);
  assert.equal(w.roundOver, false);
  const soccer = createWorld(2, 1, "switchyard", "soccer", [], 0, { practice: true });
  Object.assign(soccer.ball!, { x: 20, y: 360, vx: -300, vy: 0 });
  updateBall(soccer, FIXED_STEP);
  assert.equal(soccer.roundOver, false); assert.equal(soccer.ships[1].score, 0); assert.equal(soccer.ball!.x, soccer.width / 2);
});

test("keyboard: Classic is Q shoot, W/E turn; every other style puts SHOOT in the middle (Q left, W shoot, E right)", () => {
  const manager = new InputManager();
  const pressed = (code: string) => { manager.key(code, true); const value = manager.snapshot(4)[0]; manager.key(code, false); manager.snapshot(4); return value; };
  assert.equal(pressed("KeyQ").shoot, true); assert.equal(pressed("KeyE").move, true); assert.equal(pressed("KeyW").left, true);
  manager.layout = "middle";
  assert.equal(pressed("KeyQ").left, true); assert.equal(pressed("KeyW").shoot, true); assert.equal(pressed("KeyE").move, true);
  manager.key("KeyJ", true); assert.equal(manager.snapshot(4)[3].left, true, "P4 J turns left");
});
