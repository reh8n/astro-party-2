import test from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../src/game/config";
import { BULLET_LIFE, COUNTDOWN, DASH_COOLDOWN, DASH_SPEED, MAX_SHOTS, MAX_SPEED, MINE_ARM, MISSILE_LIFE, PILOT_REBUILD, PICKUP_GRAB, PICKUP_INTERVAL, REVERSE_DURATION, ROUND_END, SCOREBOARD, SHIELD_DURATION, START_THROTTLE } from "../src/game3d/config";
import { bankOf, idleInput, levelPose, openSpot, shapeStick, stepFlight, type Body, type FlightEnv } from "../src/game3d/flight";
import { getMap3, MAPS_3D, type MapId3 } from "../src/game3d/maps";
import { Bot3, BOT_LEVELS_3D, type BotLevel3 } from "../src/game3d/bots";
import { ABANDON_TIMEOUT, botName, MATCH_GRACE, Party } from "../src/game3d/party";
import { encodeSnap } from "../src/game3d/protocol";
import { cycleLock, LOCK_TIME } from "../src/game3d/lock";
import { addShip, applyPose, collectPickup, fireWeapon, MAX_POSE_SPEED, createWorld3, hitShip, laserPath, rebuildSpot, setBanner, sphereDirections, spawnFacing, spawnPickup, stepWorld3, tickBanner } from "../src/game3d/sim";
import { bannerFromSnap, bannerPhaseChange, EVENT_BANNER_MS, noBanner, stillShown, WORLD_BANNER_MS, worldBannerOn } from "../src/components3d/banners";
import { buttonNames, padKindOf } from "../src/components3d/buttonNames";
import { clampSens, DEFAULT_SENS, parseSens, stepSens } from "../src/components3d/sensitivity";
import type { World3 } from "../src/game3d/types";
import { axisAngle, distance, forwardOf, headingOf, length, normalize, quatAngle, quatFromYawPitch, quatMultiply, rotate, sub, yawToward, type V3 } from "../src/game3d/vec";
void BOT_LEVELS_3D;

const STEP = 1 / 60;
const run = (world: World3, seconds: number) => { for (let t = 0; t < seconds; t += STEP) stepWorld3(world, STEP); };
// Point a ship's nose at a spot (as a device would report it).
function aim(world: World3, id: number, at: V3, shoot = false) {
  const s = world.ships.find(ship => ship.id === id)!;
  const d = normalize(sub(at, s.p)), pitch = Math.asin(d[1]);
  applyPose(world, id, { warp: s.warp, p: s.p, q: quatFromYawPitch(yawToward(s.p, at), pitch), v: [0, 0, 0], throttle: 0, shoot });
}
const place = (world: World3, id: number, p: V3) => { const s = world.ships.find(ship => ship.id === id)!; s.p = p; s.v = [0, 0, 0]; s.shield = 0; };
const env = (map = getMap3("hangar"), extra: Partial<FlightEnv> = {}): FlightEnv => ({ map, crates: [], pilot: false, reversed: false, boost: 1, slow: 1, frozen: false, ...extra });

test("3D maps: spawns and pickup spots are open, spawns face the middle", () => {
  for (const map of MAPS_3D) {
    assert.equal(map.spawns.length, 6, map.id);
    for (const p of [...map.spawns, ...map.pickupSpots]) assert.ok(openSpot(map, [], p, 20), `${map.id} ${p}`);
    for (const p of map.spawns) {
      const f = forwardOf(spawnFacing(map, p)), toMiddle = normalize(sub([map.size[0] / 2, p[1], map.size[2] / 2], p));
      assert.ok(f[0] * toMiddle[0] + f[2] * toMiddle[2] > 0.99, `${map.id} spawn faces the middle`);
    }
  }
});

test("vector helpers: yaw/pitch quaternions point the nose where asked", () => {
  const q = quatFromYawPitch(yawToward([0, 0, 0], [10, 0, 0]));
  assert.ok(distance(forwardOf(q), [1, 0, 0]) < 1e-6);
  const up = quatFromYawPitch(0, Math.PI / 2);
  assert.ok(distance(forwardOf(up), [0, 1, 0]) < 1e-6);
  assert.ok(Math.abs(length(rotate(q, [3, 4, 0])) - 5) < 1e-9);
  for (const d of sphereDirections(36)) assert.ok(Math.abs(length(d) - 1) < 1e-9);
});

test("free flight: R2 speeds up, L2 slows to a stop, throttle stays put, stick up noses up", () => {
  const map = getMap3("hangar");
  const body: Body = { p: [100, 700, 1500], v: [0, 0, 0], q: quatFromYawPitch(0), throttle: START_THROTTLE, dashTime: 0, dashCooldown: 0 };
  for (let i = 0; i < 120; i++) stepFlight(body, { ...idleInput(), up: 1 }, env(map), STEP);
  assert.equal(body.throttle, 1);
  for (let i = 0; i < 60; i++) stepFlight(body, idleInput(), env(map), STEP);
  assert.equal(body.throttle, 1);
  assert.ok(length(body.v) > MAX_SPEED * 0.9);
  for (let i = 0; i < 120; i++) stepFlight(body, { ...idleInput(), down: 1 }, env(map), STEP);
  assert.equal(body.throttle, 0);
  for (let i = 0; i < 120; i++) stepFlight(body, idleInput(), env(map), STEP);
  assert.ok(length(body.v) < 5, "stopped");
  const before = forwardOf(body.q)[1];
  for (let i = 0; i < 20; i++) stepFlight(body, { ...idleInput(), pitch: 1 }, env(map), STEP);
  assert.ok(forwardOf(body.q)[1] > before + 0.3, "nose went up");
  // Reverse All flips the stick.
  const flipped: Body = { ...body, q: quatFromYawPitch(0) };
  for (let i = 0; i < 20; i++) stepFlight(flipped, { ...idleInput(), pitch: 1 }, env(map, { reversed: true }), STEP);
  assert.ok(forwardOf(flipped.q)[1] < -0.3, "reversed: nose went down");
  assert.equal(shapeStick(0.05), 0);
  assert.equal(shapeStick(1), 1);
  assert.ok(shapeStick(0.5) < 0.5);
});

test("plane style: rolling banks the wings and a banked ship turns toward its low wing", () => {
  const map = getMap3("hangar");
  const body: Body = { p: [800, 700, 1400], v: [0, 0, 0], q: quatFromYawPitch(0), throttle: 0.5, dashTime: 0, dashCooldown: 0 };
  for (let i = 0; i < 15; i++) stepFlight(body, { ...idleInput(), roll: 1 }, env(map), STEP);
  assert.ok(bankOf(body.q) > 0.4, "rolled right");
  const heading = headingOf(body.q);
  for (let i = 0; i < 60; i++) stepFlight(body, idleInput(), env(map), STEP);
  // Heading turned right (negative yaw) while banked, without touching the stick.
  assert.ok(headingOf(body.q) < heading - 0.2, `turned right: ${heading} -> ${headingOf(body.q)}`);
  // Rudder alone turns a little without banking.
  const rudder: Body = { p: [800, 700, 1400], v: [0, 0, 0], q: quatFromYawPitch(0), throttle: 0.5, dashTime: 0, dashCooldown: 0 };
  for (let i = 0; i < 30; i++) stepFlight(rudder, { ...idleInput(), yaw: 1 }, env(map), STEP);
  assert.ok(headingOf(rudder.q) < -0.2 && Math.abs(bankOf(rudder.q)) < 0.05);
});

test("△ levels the ship smoothly, keeps the heading, and the stick can take over", () => {
  const map = getMap3("hangar");
  const tilted = quatMultiply(quatFromYawPitch(1.1, 0.6), axisAngle([0, 0, 1], 0.9));
  const body: Body = { p: [800, 700, 1400], v: [0, 0, 0], q: tilted, throttle: 0.3, dashTime: 0, dashCooldown: 0 };
  const target = levelPose(tilted);
  assert.ok(Math.abs(headingOf(target) - headingOf(tilted)) < 1e-6);
  stepFlight(body, { ...idleInput(), level: true }, env(map), STEP);
  assert.equal(body.leveling, true);
  assert.ok(quatAngle(body.q, target) > 0.1, "not a snap");
  for (let i = 0; i < 60 && body.leveling; i++) stepFlight(body, idleInput(), env(map), STEP);
  assert.equal(body.leveling, false);
  assert.ok(Math.abs(forwardOf(body.q)[1]) < 0.02 && Math.abs(bankOf(body.q)) < 0.02, "wings flat, nose level");
  // Pushing the stick mid-way cancels levelling.
  const again: Body = { ...body, q: tilted, leveling: false };
  stepFlight(again, { ...idleInput(), level: true }, env(map), STEP);
  stepFlight(again, { ...idleInput(), pitch: 1 }, env(map), STEP);
  assert.equal(again.leveling, false);
});

test("pilots turn with the stick instead of rolling", () => {
  const map = getMap3("hangar");
  const body: Body = { p: [800, 700, 1400], v: [0, 0, 0], q: quatFromYawPitch(0), throttle: 0, dashTime: 0, dashCooldown: 0 };
  for (let i = 0; i < 30; i++) stepFlight(body, { ...idleInput(), roll: 1 }, env(map, { pilot: true }), STEP);
  assert.ok(headingOf(body.q) < -0.3 && Math.abs(bankOf(body.q)) < 0.02);
});

test("free flight: walls, blocks and the room bounce you and keep you out", () => {
  const map = getMap3("hangar");
  const body: Body = { p: [800, 400, 1300], v: [0, 0, 0], q: quatFromYawPitch(0), throttle: 1, dashTime: 0, dashCooldown: 0 };
  // Fly straight at the center block for a while: never inside it.
  for (let i = 0; i < 300; i++) {
    stepFlight(body, idleInput(), env(map), STEP);
    assert.ok(openSpot(map, [], body.p, 15.5), `inside cover at ${body.p}`);
  }
  // Fly into the deck and the glass: stays in the room.
  const down: Body = { p: [200, 100, 200], v: [0, -500, 0], q: quatFromYawPitch(0, -Math.PI / 2), throttle: 1, dashTime: 0, dashCooldown: 0 };
  for (let i = 0; i < 120; i++) { stepFlight(down, idleInput(), env(map), STEP); assert.ok(down.p[1] >= 15.9); }
  // ○ dashes, then has to cool down.
  const dash: Body = { p: [800, 700, 1400], v: [0, 0, 0], q: quatFromYawPitch(0), throttle: 0.5, dashTime: 0, dashCooldown: 0 };
  assert.equal(stepFlight(dash, { ...idleInput(), dash: true }, env(map), STEP).dashed, true);
  assert.equal(stepFlight(dash, { ...idleInput(), dash: true }, env(map), STEP).dashed, false);
  // Frozen (countdown): can look around, can't move.
  const frozen: Body = { p: [800, 700, 1400], v: [0, 0, -100], q: quatFromYawPitch(0), throttle: 0.5, dashTime: 0, dashCooldown: 0 };
  stepFlight(frozen, { ...idleInput(), yaw: 1 }, env(map, { frozen: true }), STEP);
  assert.deepEqual(frozen.p, [800, 700, 1400]);
  assert.notDeepEqual(frozen.q, quatFromYawPitch(0));
});

test("black hole pulls ships in and the core takes them out with no point", () => {
  const world = createWorld3("horizon", { powerups: false });
  addShip(world, 0); addShip(world, 1); addShip(world, 2);
  const map = getMap3("horizon");
  const body: Body = { p: [800, 450, 1250], v: [0, 0, 0], q: quatFromYawPitch(Math.PI), throttle: 0, dashTime: 0, dashCooldown: 0 };
  for (let i = 0; i < 60; i++) stepFlight(body, idleInput(), env(map), STEP);
  assert.ok(body.p[2] < 1250, "pulled toward the hole");
  place(world, 0, [800, 450, 800 + 50]);
  stepWorld3(world, STEP);
  const s = world.ships[0];
  assert.equal(s.alive, false);
  assert.equal(world.ships.reduce((sum, ship) => sum + ship.score, 0), 0);
});

test("bullets: a hit ejects the pilot, a hit on the pilot scores, then the round ends", () => {
  const world = createWorld3("hangar", { powerups: false, names: ["A", "B"] });
  addShip(world, 0); addShip(world, 1);
  place(world, 0, [200, 400, 800]); place(world, 1, [200, 400, 400]);
  aim(world, 0, [200, 400, 400], true);
  run(world, 0.6);
  const target = world.ships[1];
  assert.equal(target.pilot, true, "ejected");
  assert.equal(target.alive, true);
  run(world, 0.8);
  assert.equal(target.alive, false, "pilot hit");
  assert.equal(world.ships[0].score, 1);
  assert.equal(world.roundOver, true);
  assert.equal(world.survivor, 0);
  assert.equal(world.ships[0].shots < MAX_SHOTS || world.ships[0].shots === MAX_SHOTS, true);
});

test("bullets stop at blocks and crates; two hits break a crate, which rebuilds later", () => {
  const world = createWorld3("hangar", { powerups: false });
  addShip(world, 0); addShip(world, 1);
  // The center block sits between them.
  place(world, 0, [800, 400, 1100]); place(world, 1, [800, 400, 500]);
  aim(world, 0, [800, 400, 500], true);
  run(world, 1.2);
  assert.equal(world.ships[1].pilot, false);
  const crates = createWorld3("crates", { powerups: false });
  addShip(crates, 0); addShip(crates, 1);
  const crate = getMap3("crates").crates[0];
  place(crates, 0, [crate.c[0], crate.c[1], crate.c[2] + 200]); place(crates, 1, [1500, 700, 100]);
  aim(crates, 0, crate.c, true);
  run(crates, 1.5);
  assert.equal(crates.crates[0].hp, 0, "broken");
  aim(crates, 0, crate.c, false);
  place(crates, 0, [crate.c[0], crate.c[1], crate.c[2] + 300]);
  run(crates, 16);
  assert.equal(crates.crates[0].hp, 2, "rebuilt");
});

test("pilots rebuild their ship after a while, at an open spot", () => {
  const world = createWorld3("hangar", { powerups: false });
  addShip(world, 0); addShip(world, 1);
  const s = world.ships[1], warp = s.warp;
  s.shield = 0;
  hitShip(world, s, 0);
  assert.equal(s.pilot, true);
  assert.ok(s.warp > warp, "device is told to switch to the pilot");
  // Squeezed against the center block: rebuilds next to it.
  s.p = [800, 400, 800 + 115 + 10];
  run(world, PILOT_REBUILD + 0.1);
  assert.equal(s.pilot, false);
  assert.ok(openSpot(getMap3("hangar"), [], s.p));
  assert.ok(rebuildSpot(world, s));
});

test("forcefield blocks a bullet; lasers go through it, through cover, and kill outright", () => {
  const world = createWorld3("hangar", { powerups: false });
  addShip(world, 0); addShip(world, 1); addShip(world, 2);
  const target = world.ships[1];
  target.shield = 0;
  collectPickup(world, target, "shield");
  assert.equal(target.forceField, SHIELD_DURATION);
  assert.equal(hitShip(world, target, 0), false);
  assert.equal(target.pilot, false);
  // Laser from behind the center block.
  place(world, 0, [800, 400, 1100]); place(world, 1, [800, 400, 400]);
  collectPickup(world, world.ships[0], "laser");
  aim(world, 0, [800, 400, 400], true);
  run(world, 0.1);
  assert.equal(target.alive, false);
  assert.equal(world.ships[0].score, 1);
  assert.ok(laserPath(world, world.ships[0]).length >= 2);
});

test("every pickup can be collected and used without breaking the match", () => {
  for (const kind of ["laser", "mine", "scatter", "turret", "missile", "glue", "speed", "jouster", "cannons", "reverse", "shield", "teleport", "ink"] as const) {
    const world = createWorld3("crates", { names: ["A", "B", "C"] });
    addShip(world, 0); addShip(world, 1); addShip(world, 2);
    place(world, 0, [120, 160, 120]); place(world, 1, [300, 160, 120]); place(world, 2, [1480, 640, 1480]);
    collectPickup(world, world.ships[0], kind);
    aim(world, 0, [300, 160, 120], true);
    run(world, Math.max(MISSILE_LIFE, MINE_ARM + 1));
    assert.ok(world.ships.every(s => s.p.every(Number.isFinite)), kind);
    if (kind === "reverse") assert.equal(world.reversed, true);
    if (kind === "ink") assert.ok(true);
  }
});

test("missiles home in and blast; mines arm and blow when a rival comes close", () => {
  const world = createWorld3("hangar", { powerups: false });
  addShip(world, 0); addShip(world, 1);
  place(world, 0, [200, 400, 1400]); place(world, 1, [1300, 300, 900]);
  collectPickup(world, world.ships[0], "missile");
  aim(world, 0, [200, 400, 200], true);
  run(world, 0.05);
  aim(world, 0, [200, 400, 200], false);
  run(world, 3);
  assert.equal(world.ships[1].pilot || !world.ships[1].alive, true, "missile found the target around the corner");
  const mines = createWorld3("hangar", { powerups: false });
  addShip(mines, 0); addShip(mines, 1);
  place(mines, 0, [200, 400, 1400]); place(mines, 1, [1400, 700, 200]);
  collectPickup(mines, mines.ships[0], "mine");
  aim(mines, 0, [200, 400, 1200], true);
  run(mines, 0.05);
  aim(mines, 0, [200, 400, 1200], false);
  place(mines, 0, [1400, 100, 1400]);
  run(mines, MINE_ARM + 0.2);
  assert.equal(mines.mines.length, 1);
  place(mines, 1, [200, 400, 1500]);
  run(mines, 1);
  assert.equal(mines.mines.length, 0);
  assert.equal(mines.ships[1].alive, false, "mines kill outright");
});

test("practice (lobby) room: shots land but hurt nobody, and no pickups spawn", () => {
  const world = createWorld3("hangar", { practice: true, powerups: false });
  addShip(world, 0); addShip(world, 1);
  place(world, 0, [200, 400, 800]); place(world, 1, [200, 400, 400]);
  aim(world, 0, [200, 400, 400], true);
  run(world, 3 + PICKUP_INTERVAL);
  assert.equal(world.ships[1].pilot, false);
  assert.equal(world.ships[1].alive, true);
  assert.equal(world.pickups.length, 0);
  assert.equal(world.roundOver, false);
  assert.ok(world.events.some(e => e.type === "armor"));
});

test("every spawn gets a new warp stamp, even in a brand-new world", () => {
  const first = addShip(createWorld3("hangar"), 0), second = addShip(createWorld3("crates"), 0);
  assert.notEqual(first.warp, second.warp);
});

test("poses from before a server move (older warp) are ignored", () => {
  const world = createWorld3("hangar");
  const s = addShip(world, 0);
  const spawn = [...s.p];
  applyPose(world, 0, { warp: s.warp - 1, p: [1, 2, 3], q: s.q, v: [0, 0, 0], throttle: 0, shoot: true });
  assert.deepEqual(s.p, spawn);
  assert.equal(s.shoot, true);
  const near: V3 = [spawn[0] + 40, spawn[1], spawn[2]];
  applyPose(world, 0, { warp: s.warp, p: near, q: s.q, v: [0, 0, 0], throttle: 0.5, shoot: false });
  assert.deepEqual(s.p, near);
});

test("impossible poses are refused or tamed, and the device is warped back", () => {
  const world = createWorld3("hangar");
  const s = addShip(world, 0);
  const spawn = [...s.p], warp = s.warp;
  // A teleport across the room: refused, and a new warp makes the device snap back.
  applyPose(world, 0, { warp, p: [spawn[0] + 900, spawn[1], spawn[2]], q: s.q, v: [0, 0, 0], throttle: 0.5, shoot: false });
  assert.deepEqual(s.p, spawn);
  assert.notEqual(s.warp, warp);
  // A broken rotation: refused too.
  applyPose(world, 0, { warp: s.warp, p: spawn as V3, q: [0, 0, 0, 7], v: [0, 0, 0], throttle: 0.5, shoot: false });
  assert.deepEqual(s.q, world.ships[0].q);
  // Wild speed and throttle: kept in range, rotation normalized.
  applyPose(world, 0, { warp: s.warp, p: spawn as V3, q: [0, 0, 0, 1.2], v: [999999, 0, 0], throttle: 50, shoot: false });
  assert.ok(length(s.v) <= MAX_POSE_SPEED + 1e-6);
  assert.equal(s.throttle, 1);
  assert.ok(Math.abs(Math.hypot(...s.q) - 1) < 1e-9);
});

test("party: a device that drops mid-match stops firing, leaves the round, and an empty match ends", () => {
  const party = new Party([], { random: seededRandom(21) });
  const a = party.join().seat!, b = party.join().seat!;
  party.setReady(a, true); party.setReady(b, true);
  assert.ok(party.start());
  for (let t = 0; t < COUNTDOWN + 0.1; t += STEP) { for (const id of [a, b]) { const s = party.ship(id)!; party.pose(id, { warp: s.warp, p: s.p, q: s.q, v: s.v, throttle: s.throttle, shoot: false }); } party.tick(STEP); }
  assert.equal(party.phase, "playing");
  // A holds the trigger, then their device goes quiet (page asleep): firing stops within moments.
  const sa = party.ship(a)!;
  party.pose(a, { warp: sa.warp, p: sa.p, q: sa.q, v: [0, 0, -200], throttle: 1, shoot: true });
  for (let t = 0; t < 1; t += STEP) { const s = party.ship(b)!; party.pose(b, { warp: s.warp, p: s.p, q: s.q, v: s.v, throttle: s.throttle, shoot: false }); party.tick(STEP); }
  assert.equal(party.ship(a)!.shoot, false);
  assert.deepEqual(party.ship(a)!.v, [0, 0, 0]);
  // Still quiet after the grace period: A drops out and B survives the round.
  for (let t = 0; t < MATCH_GRACE; t += STEP) { const s = party.ship(b)!; if (s.alive) party.pose(b, { warp: s.warp, p: s.p, q: s.q, v: s.v, throttle: s.throttle, shoot: false }); party.tick(STEP); }
  assert.equal(party.ship(a)!.alive, false);
  assert.equal(party.world.survivor, b);
  // Both disconnect: the match goes back to the lobby instead of running forever.
  party.disconnect(a); party.disconnect(b);
  for (let t = 0; t < ABANDON_TIMEOUT + 1; t += STEP) party.tick(STEP);
  assert.equal(party.phase, "lobby");
});

test("party: a disconnected player's ship stops firing at once", () => {
  const party = new Party([], { random: seededRandom(22) });
  const a = party.join().seat!;
  const s = party.ship(a)!;
  party.pose(a, { warp: s.warp, p: s.p, q: s.q, v: [0, 0, -100], throttle: 1, shoot: true });
  party.disconnect(a);
  assert.equal(party.ship(a)!.shoot, false);
  assert.equal(party.ship(a)!.shootQueued, false);
});

test("party: seats, names, ready, start needs two, reconnect by token, kick", () => {
  let n = 0;
  const party = new Party(["http://x/3d"], { random: seededRandom(1), token: () => `t${n++}` });
  const a = party.join(), b = party.join();
  assert.equal(a.seat, 0); assert.equal(b.seat, 1);
  party.setName(0, "  Rehan the great pilot!!  ");
  assert.equal(party.nameOf(0), "REHAN THE GR");
  assert.equal(party.nameOf(1), "CORAL");
  party.setReady(0, true);
  assert.equal(party.start(), false);
  party.setReady(1, true);
  party.disconnect(1);
  assert.equal(party.start(), false, "disconnected players don't count");
  assert.equal(party.join(b.token).seat, 1, "token gets the seat back");
  for (let i = 2; i < 6; i++) assert.equal(party.join().seat, i);
  assert.equal(party.join().seat, null, "seventh player: full");
  party.kick(5);
  assert.equal(party.join().seat, 5);
  assert.equal(party.world.practice, true);
  assert.equal(party.world.ships.length, 6, "everyone flies in the lobby");
  party.updateSettings({ map: "crates", target: 3, powerups: false });
  assert.equal(party.world.map, "crates");
  assert.equal(party.start(), true);
  assert.equal(party.phase, "countdown");
  assert.deepEqual(party.contenders, [0, 1]);
  assert.equal(party.world.ships.length, 2, "only ready players fly");
  assert.equal(party.meta().seats.find(s => s.id === 2)?.inMatch, false);
});

test("party: a whole match runs to a winner, with rematch and back to the lobby", () => {
  const party = new Party([], { random: seededRandom(7) });
  for (let i = 0; i < 3; i++) { party.join(); party.setReady(i, true); }
  party.updateSettings({ target: 3, powerups: false });
  party.start();
  for (let t = 0; t < COUNTDOWN + 0.1; t += STEP) party.tick(STEP);
  assert.equal(party.phase, "playing");
  let rounds = 0;
  for (let guard = 0; guard < 20 && (party.phase as string) !== "over"; guard++) {
    assert.equal(party.phase as string, "playing");
    // Seat 0 wipes out everyone flying, pilots and all.
    for (const s of party.world.ships) if (s.id !== 0) { s.shield = 0; hitShip(party.world, s, 0); s.shield = 0; hitShip(party.world, s, 0); }
    for (let t = 0; t < ROUND_END + 0.1; t += STEP) party.tick(STEP);
    rounds++;
    if (party.phase as string === "scoreboard") for (let t = 0; t < SCOREBOARD + COUNTDOWN + 0.2; t += STEP) party.tick(STEP);
  }
  assert.equal(party.phase, "over");
  assert.equal(party.winner, 0);
  assert.equal(rounds, 2, "two kills a round: 3 points takes two rounds");
  const snap = encodeSnap(party.world, []);
  assert.equal(snap.ships.length, 3);
  assert.ok(JSON.stringify(snap).length < 20000);
  party.rematch();
  assert.equal(party.phase, "countdown");
  assert.deepEqual(party.scores.slice(0, 3), [0, 0, 0]);
  party.toLobby();
  assert.equal(party.phase, "lobby");
  assert.equal(party.readySeats().length, 0, "everyone readies up again");
});

test("party: a tie at the target goes to sudden death between the tied players", () => {
  const party = new Party([], { random: seededRandom(3) });
  for (let i = 0; i < 3; i++) { party.join(); party.setReady(i, true); }
  party.updateSettings({ target: 3 });
  party.start();
  party.scores = [2, 2, 0, 0, 0, 0];
  for (let t = 0; t < COUNTDOWN + 0.1; t += STEP) party.tick(STEP);
  // Both leaders reach 3 in the same round; seat 2 survives.
  const [a, b] = [party.world.ships[0], party.world.ships[1]];
  a.score = 3; b.score = 3;
  a.shield = b.shield = 0;
  hitShip(party.world, a, 2, "lethal"); hitShip(party.world, b, 2, "lethal");
  party.world.ships[2].score = 0;
  for (let t = 0; t < ROUND_END + 0.1; t += STEP) party.tick(STEP);
  assert.equal(party.phase, "scoreboard");
  assert.deepEqual(party.suddenDeath, [0, 1]);
  for (let t = 0; t < SCOREBOARD + 0.1; t += STEP) party.tick(STEP);
  assert.deepEqual(party.world.ships.map(s => s.id), [0, 1], "only the tied players fly");
  assert.ok(BULLET_LIFE > 0);
});

// Computer planes fight each other until the round ends (or the time runs out).
function botRound(map: MapId3, levels: BotLevel3[], seed: number, limit: number) {
  const world = createWorld3(map, { seed });
  const bots = levels.map((level, id) => { addShip(world, id, id); return new Bot3(id, level, seed * 31 + id); });
  let t = 0, shots = 0, weaponShots = 0, stuck = 0;
  const crates = () => world.crates.map(c => c.hp > 0);
  while (t < limit && !world.roundOver) {
    for (const bot of bots) bot.update(world, STEP, false);
    stepWorld3(world, STEP);
    for (const e of world.events) { if (e.type === "fire") shots++; if (["laser", "mine", "missile", "glue", "scatter"].includes(e.type)) weaponShots++; }
    world.events = [];
    for (const s of world.ships) if (s.alive && !openSpot(getMap3(map), crates(), s.p, (s.pilot ? 9 : 16) - 2) && !getMap3(map).hole) stuck++;
    t += STEP;
  }
  return { world, t, shots, weaponShots, stuck, bots };
}

test("computer planes: every level finishes duels on every map and never flies inside cover", () => {
  for (const map of MAPS_3D.map(m => m.id)) for (const level of ["hard", "medium", "easy"] as BotLevel3[]) {
    const results = [1, 2].map(seed => botRound(map, [level, level], seed, 150));
    for (const r of results) assert.equal(r.stuck, 0, `${map} ${level}: inside cover`);
    assert.ok(results.some(r => r.world.roundOver), `${map} ${level}: a round should finish within 150 s`);
  }
});

test("computer planes: harder levels beat easier ones", () => {
  let hard = 0, medium = 0;
  for (let seed = 1; seed <= 8; seed++) {
    if (botRound("hangar", ["hard", "supereasy"], seed, 120).world.survivor === 0) hard++;
    if (botRound("crates", ["medium", "easy"], seed, 150).world.survivor === 0) medium++;
  }
  assert.ok(hard >= 7, `hard beat super easy ${hard}/8`);
  assert.ok(medium >= 5, `medium beat easy ${medium}/8`);
});

test("super easy planes are target practice: slow, rare shots, no pickup weapons", () => {
  const r = botRound("hangar", ["supereasy", "supereasy", "supereasy"], 5, 90);
  const perMinute = r.shots / (r.t / 60) / 3;
  assert.ok(perMinute < 30, `shots per minute each: ${perMinute}`);
  assert.equal(r.weaponShots, 0);
  for (const s of r.world.ships) if (s.alive && !s.pilot) assert.ok(length(s.v) < 160, "cruises slowly");
});

test("computer planes in the lobby fly around but never shoot", () => {
  const world = createWorld3("hangar", { practice: true, powerups: false });
  addShip(world, 0); addShip(world, 1);
  const bot = new Bot3(1, "hard");
  const start = [...world.ships[1].p];
  let shots = 0;
  for (let t = 0; t < 10; t += STEP) { bot.update(world, STEP, true); stepWorld3(world, STEP); shots += world.events.filter(e => e.type === "fire" && e.player === 1).length; world.events = []; }
  assert.equal(shots, 0);
  assert.ok(distance(start as V3, world.ships[1].p) > 200, "moved");
});

test("party: computer planes fill free seats, make room for players, and play the match", () => {
  const party = new Party([], { random: seededRandom(4) });
  party.join();
  party.updateSettings({ bots: 2, botLevel: "supereasy" });
  assert.deepEqual(party.lobbyBotSeats(), [1, 2]);
  assert.deepEqual(party.world.ships.map(s => s.id).sort(), [0, 1, 2]);
  assert.equal(party.meta().seats.find(s => s.id === 1)?.name, botName(1));
  assert.equal(party.meta().seats.find(s => s.id === 1)?.bot, true);
  // A second player takes seat 1; the CPU moves over.
  assert.equal(party.join().seat, 1);
  assert.deepEqual(party.lobbyBotSeats(), [2, 3]);
  assert.deepEqual(party.world.ships.map(s => s.id).sort(), [0, 1, 2, 3]);
  // One ready player plus CPUs can start.
  assert.equal(party.canStart(), false);
  party.setReady(0, true);
  assert.equal(party.canStart(), true);
  party.start();
  assert.deepEqual(party.contenders, [0, 2, 3]);
  assert.deepEqual(party.matchBots, [2, 3]);
  // Someone joining mid-match doesn't take a CPU's seat.
  assert.equal(party.join().seat, 4);
  for (let t = 0; t < COUNTDOWN + 5; t += STEP) party.tick(STEP);
  assert.equal(party.phase, "playing");
  const cpu = party.world.ships.find(s => s.id === 2)!;
  assert.ok(distance(cpu.p, getMap3(party.matchMap).spawns[0]) > 0, "CPU flies");
  party.toLobby();
  assert.deepEqual(party.lobbyBotSeats(), [2, 3]);
  party.updateSettings({ bots: 0 });
  assert.deepEqual(party.world.ships.map(s => s.id).sort(), [0, 1, 4]);
});

test("party: 5+ planes move the lobby to Tower City, and back when it shrinks", () => {
  const party = new Party([], { random: seededRandom(2) });
  party.join(); party.join();
  party.updateSettings({ map: "crates" });
  party.updateSettings({ bots: 3 });
  assert.equal(party.settings.map, "towers");
  assert.equal(party.world.map, "towers");
  party.updateSettings({ bots: 1 });
  assert.equal(party.settings.map, "crates");
  // Picking a map yourself sticks.
  party.updateSettings({ bots: 4 });
  party.updateSettings({ map: "hangar" });
  party.updateSettings({ bots: 3 });
  assert.equal(party.settings.map, "hangar");
});

test("party: the first player in is admin; skip, next map and back to lobby", () => {
  const party = new Party([], { random: seededRandom(9) });
  party.join(); party.join();
  assert.equal(party.admin(), 0);
  party.disconnect(0);
  assert.equal(party.admin(), 1, "admin passes on");
  party.join(party.seats[0]!.token);
  assert.equal(party.admin(), 0, "back to the first player");
  party.nextMap();
  assert.equal(party.settings.map, "horizon");
  party.updateSettings({ bots: 1, botLevel: "hard" });
  party.setReady(0, true);
  party.start();
  assert.equal(party.phase, "countdown");
  party.skip();
  assert.equal(party.phase, "playing");
  party.nextMap();
  assert.equal(party.matchMap, "crates");
  assert.equal(party.world.map, "crates");
  assert.equal(party.phase, "countdown", "round restarts on the new map");
  party.toLobby();
  assert.equal(party.phase, "lobby");
  assert.equal(party.bots.size, 1, "the CPU is back in the lobby");
});

test("party: a whole match with computer planes plays out to a winner", () => {
  const party = new Party([], { random: seededRandom(12) });
  party.join(); party.setReady(0, true);
  party.updateSettings({ bots: 3, botLevel: "medium", target: 3, map: "crates" });
  party.start();
  // The player never moves (an idle device); the CPUs fight it out.
  let t = 0;
  while (party.phase !== "over" && t < 20 * 60) { party.tick(STEP); t += STEP; }
  assert.equal(party.phase, "over", `match finished in ${Math.round(t)} s`);
  assert.ok(party.winner !== null && party.scores[party.winner] >= 3);
});

// ---------- Target lock ----------
// Open sky near the hangar ceiling, clear of every block.
function lockWorld() {
  const world = createWorld3("hangar", { seed: 5 });
  const a = addShip(world, 0), b = addShip(world, 1);
  place(world, 0, [300, 750, 1400]); place(world, 1, [800, 750, 1400]);
  aim(world, 0, b.p);
  return { world, a, b };
}
const angleBetween = (u: V3, v: V3) => Math.acos(Math.max(-1, Math.min(1, dot3(normalize(u), normalize(v)))));
const dot3 = (u: V3, v: V3) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

test("target lock: picks the rival in your sights and fills while you hold aim", () => {
  const { world, a } = lockWorld();
  run(world, 0.5);
  assert.equal(a.lockTarget, 1);
  assert.ok(a.lock > 0.2 && a.lock < 0.5, `lock after 0.5 s: ${a.lock}`);
  run(world, LOCK_TIME);
  assert.equal(a.lock, 1);
  const snap = encodeSnap(world, []).ships.find(s => s.id === 0)!;
  assert.deepEqual([snap.lk, snap.lv], [1, 100]);
  // Looking away drains it and drops the pick.
  aim(world, 0, [300, 750, 200]);
  run(world, 1.5);
  assert.equal(a.lock, 0);
  assert.equal(a.lockTarget, null);
});

test("target lock: gentle aim help only when nearly on target, stronger with a full lock", () => {
  const { world, a, b } = lockWorld();
  const shotAt = (offset: number) => {
    // Aim a little to the side of the rival and fire one normal shot.
    aim(world, 0, [b.p[0], b.p[1], b.p[2] + Math.tan(offset) * 500]);
    world.bullets = []; a.fireCooldown = 0; a.shots = 3; a.shield = 0;
    fireWeapon(world, a);
    return angleBetween(world.bullets[0].v, sub(b.p, a.p));
  };
  run(world, LOCK_TIME + 0.2);
  assert.equal(a.lock, 1);
  // 3° off: most of the miss is taken out.
  const near = shotAt(0.052);
  assert.ok(near < 0.052 * 0.35, `3° off → ${near}`);
  // 9° off: outside the help cone, the shot goes where you point.
  const far = shotAt(0.157);
  assert.ok(Math.abs(far - 0.157) < 0.005, `9° off → ${far}`);
  // With a fresh lock the help is smaller.
  a.lock = 0;
  const fresh = shotAt(0.052);
  assert.ok(fresh > near && fresh < 0.052, `fresh lock → ${fresh}`);
});

test("target lock: no lock through cover, the D-pad switches sides, and it can be turned off", () => {
  // Behind the big middle block.
  const world = createWorld3("hangar", { seed: 6 });
  const a = addShip(world, 0), b = addShip(world, 1);
  place(world, 0, [200, 400, 800]); place(world, 1, [1400, 400, 800]);
  aim(world, 0, b.p);
  run(world, 1);
  assert.equal(a.lockTarget, null);

  // Two rivals ahead: one to the left, one to the right (facing +x, right is +z).
  const open = createWorld3("hangar", { seed: 7 });
  const s = addShip(open, 0); addShip(open, 1); addShip(open, 2);
  place(open, 0, [300, 750, 1400]); place(open, 1, [800, 750, 1250]); place(open, 2, [800, 750, 1550]);
  aim(open, 0, [800, 750, 1400]);
  cycleLock(open, 0, 1);
  assert.equal(s.lockTarget, 2);
  cycleLock(open, 0, 1);
  assert.equal(s.lockTarget, 1);
  // A D-pad pick sticks even when the other rival is closer to the crosshair.
  aim(open, 0, [800, 750, 1560]);
  run(open, 0.5);
  assert.equal(s.lockTarget, 1);

  open.lockOn = false;
  run(open, 0.1);
  assert.equal(s.lockTarget, null);
  cycleLock(open, 0, 1);
  assert.equal(s.lockTarget, null);
});

test("party: TARGET LOCK setting, and computer planes don't lock", () => {
  const party = new Party([], { random: seededRandom(31) });
  const id = party.join().seat!;
  party.updateSettings({ bots: 2 });
  for (let t = 0; t < 0.2; t += STEP) party.tick(STEP);
  assert.ok(party.world.ships.filter(s => s.id !== id).every(s => s.noLock));
  assert.equal(party.ship(id)!.noLock, false);
  assert.equal(party.world.lockOn, true);
  party.updateSettings({ lock: false });
  assert.equal(party.world.lockOn, false);
  assert.equal(party.settings.lock, false);
});

// ---------- 6 October 2026: text fix, reverse 5 s, pickups, dash, sensitivity, Xbox ----------
test("Reverse All lasts 5 seconds, then the sticks flip back and say so; grabbing another restarts the 5 s", () => {
  const world = createWorld3("crates", { names: ["A", "B"] });
  addShip(world, 0); addShip(world, 1);
  place(world, 0, [120, 160, 120]); place(world, 1, [1480, 640, 1480]);
  assert.equal(REVERSE_DURATION, 5);
  collectPickup(world, world.ships[0], "reverse");
  assert.equal(world.reversed, true);
  assert.equal(world.banner?.text, "REVERSE ALL");
  assert.equal(encodeSnap(world, []).rev, 1);
  run(world, 4.5);
  assert.equal(world.reversed, true, "still flipped at 4.5 s");
  // A second Reverse in the middle restarts the clock (it does not flip back).
  collectPickup(world, world.ships[0], "reverse");
  assert.equal(world.reversed, true);
  run(world, 4.5);
  assert.equal(world.reversed, true, "9 s after the first grab, but only 4.5 s after the second");
  run(world, 0.7);
  assert.equal(world.reversed, false, "5 s after the second grab it flips back");
  assert.equal(world.banner?.text, "STICKS RESTORED");
  assert.equal(encodeSnap(world, []).rev, 0);
  run(world, 2);
  assert.equal(world.banner, null, "and the banner goes away");
});

test("pickups are grabbed from a bigger distance than before (about 1.7x) without any new pickups", () => {
  const near = 16 + 26 + 6;
  assert.ok(PICKUP_GRAB >= near * 1.6 && PICKUP_GRAB <= near * 1.8, `grab range ${PICKUP_GRAB} vs old ${near}`);
  const world = createWorld3("hangar", { names: ["A", "B"] });
  addShip(world, 0); addShip(world, 1);
  world.pickups = [];
  spawnPickup(world, "speed", true);
  const pickup = world.pickups[0];
  // 70 away: out of reach before (48), in reach now.
  place(world, 0, [pickup.p[0] + 70, pickup.p[1], pickup.p[2]]); place(world, 1, [0, 0, 0]);
  world.ships[1].alive = false;
  const count = world.pickups.length;
  stepWorld3(world, STEP);
  assert.equal(world.ships[0].speedTime > 0, true, "grabbed from 70 away");
  assert.equal(world.pickups.length, count - 1);
  // 100 away is still too far.
  spawnPickup(world, "shield", true);
  const far = world.pickups.find(p => p.kind === "shield")!;
  place(world, 0, [far.p[0] + PICKUP_GRAB + 18, far.p[1], far.p[2]]);
  stepWorld3(world, STEP);
  assert.ok(world.pickups.some(p => p.kind === "shield"), "just outside the range: not grabbed");
});

test("dash is 25% stronger (1075, was 860) with the same cooldown", () => {
  assert.equal(DASH_SPEED, 860 * 1.25);
  assert.equal(DASH_COOLDOWN, 1);
  const body: Body = { p: [800, 700, 1400], v: [0, 0, 0], q: quatFromYawPitch(0), throttle: 0.5, dashTime: 0, dashCooldown: 0 };
  assert.equal(stepFlight(body, { ...idleInput(), dash: true }, env(), STEP).dashed, true);
  assert.ok(Math.abs(length(body.v) - DASH_SPEED) < 1, `dash speed ${length(body.v)}`);
  assert.ok(body.dashCooldown > 0.95, "cooldown starts at once");
});

test("TURN sensitivity scales how fast the stick turns; look range and limits hold", () => {
  const turned = (turnScale?: number) => {
    const b: Body = { p: [800, 700, 1400], v: [0, 0, 0], q: quatFromYawPitch(0), throttle: 0, dashTime: 0, dashCooldown: 0 };
    for (let i = 0; i < 30; i++) stepFlight(b, { ...idleInput(), pitch: 0.5, yaw: 0.5 }, env(getMap3("hangar"), { turnScale }), STEP);
    return quatAngle(b.q, quatFromYawPitch(0));
  };
  const base = turned(), slow = turned(0.5), fast = turned(2);
  assert.ok(Math.abs(turned(1) - base) < 1e-9, "1 = no change");
  assert.ok(slow < base * 0.6 && slow > base * 0.4, "50% turns about half as fast");
  assert.ok(fast > base * 1.6, "200% turns about twice as fast");
  // Settings: 50%–200% in 10% steps, saved as JSON, bad data falls back to 100%.
  assert.deepEqual(DEFAULT_SENS, { turn: 1, look: 1 });
  assert.equal(clampSens(0.1), 0.5); assert.equal(clampSens(9), 2); assert.equal(clampSens("x"), 1); assert.equal(clampSens(1.04), 1);
  assert.deepEqual(stepSens({ turn: 1, look: 1 }, "turn", 1), { turn: 1.1, look: 1 });
  let sens = DEFAULT_SENS;
  for (let i = 0; i < 20; i++) sens = stepSens(sens, "look", 1);
  assert.equal(sens.look, 2, "tops out at 200%");
  for (let i = 0; i < 30; i++) sens = stepSens(sens, "look", -1);
  assert.equal(sens.look, 0.5, "bottoms out at 50%");
  assert.deepEqual(parseSens(JSON.stringify({ turn: 1.5, look: 0.7 })), { turn: 1.5, look: 0.7 });
  assert.deepEqual(parseSens("not json"), DEFAULT_SENS);
  assert.deepEqual(parseSens(null), DEFAULT_SENS);
});

test("Xbox pads are spotted by id and get Xbox button names; PlayStation names stay the default", () => {
  for (const id of ["Xbox 360 Controller (XInput STANDARD GAMEPAD)", "Microsoft Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)", "Xbox Wireless Controller Extended Gamepad"]) assert.equal(padKindOf(id), "xbox", id);
  for (const id of ["Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)", "DualSense Wireless Controller", ""]) assert.equal(padKindOf(id), "ps", id);
  const ps = buttonNames(), xbox = buttonNames("xbox");
  assert.deepEqual([ps.cross, ps.circle, ps.square, ps.triangle, ps.l1, ps.r2, ps.options, ps.view], ["✕", "○", "□", "△", "L1", "R2", "OPTIONS", "TOUCHPAD"]);
  assert.deepEqual([xbox.cross, xbox.circle, xbox.square, xbox.triangle, xbox.l1, xbox.r2, xbox.options, xbox.view, xbox.rightClick], ["A", "B", "X", "Y", "LB", "RT", "MENU", "VIEW", "RS CLICK"]);
  assert.equal(buttonNames("ps", "R3").view, "R3");
  assert.equal(buttonNames("xbox", "R3").view, "RS CLICK");
});

test("world banners always run out: ids restart same-text banners, null never cuts one short, a new phase clears it", () => {
  const reverse = { id: 1, text: "REVERSE ALL", color: "#d68cff" };
  let state = bannerFromSnap(noBanner, reverse, 1000);
  assert.equal(worldBannerOn(state, 1000), true);
  // The Mac stops sending it: the banner still finishes its own animation…
  state = bannerFromSnap(state, null, 1500);
  assert.equal(worldBannerOn(state, 1500), true);
  // …but however long the Mac keeps repeating it, it is gone after WORLD_BANNER_MS.
  state = bannerFromSnap(state, reverse, 1000 + WORLD_BANNER_MS - 1);
  assert.equal(state.shown?.since, 1000, "the same id doesn't restart it");
  assert.equal(worldBannerOn(state, 1000 + WORLD_BANNER_MS + 1), false, "stuck text is impossible");
  // The same words with a new id (grabbing REVERSE again) show again.
  state = bannerFromSnap(state, { ...reverse, id: 2 }, 9000);
  assert.equal(worldBannerOn(state, 9100), true);
  assert.equal(state.shown?.since, 9000);
  // A new phase clears it, and the Mac repeating the old one for a moment doesn't bring it back.
  state = bannerPhaseChange(state);
  assert.equal(state.shown, null);
  state = bannerFromSnap(state, { ...reverse, id: 2 }, 9200);
  assert.equal(state.shown, null);
  state = bannerFromSnap(state, { ...reverse, id: 3, text: "X SURVIVES" }, 9300);
  assert.equal(state.shown?.text, "X SURVIVES");
  assert.equal(stillShown(0, EVENT_BANNER_MS - 1, EVENT_BANNER_MS), true);
  assert.equal(stillShown(0, EVENT_BANNER_MS, EVENT_BANNER_MS), false);
});

test("a world banner can't get stuck on the server either: it runs out in the countdown and on the scoreboard", () => {
  const world = createWorld3("hangar");
  setBanner(world, "A", "#fff", 0.3);
  const first = world.banner!.id;
  setBanner(world, "A", "#fff", 0.3);
  assert.notEqual(world.banner!.id, first, "same text, new id");
  tickBanner(world, 0.2); assert.ok(world.banner);
  tickBanner(world, 0.2); assert.equal(world.banner, null);
  // A Reverse grabbed late in the end-of-round pause used to stay on the screen all through the scoreboard.
  const party = new Party([], { random: seededRandom(5) });
  for (let i = 0; i < 3; i++) { party.join(); party.setReady(i, true); }
  party.start();
  setBanner(party.world, "LEFTOVER", "#fff", 0.4);
  for (let t = 0; t < 0.6; t += STEP) party.tick(STEP);
  assert.equal(party.phase, "countdown");
  assert.equal(party.snap().banner, null, "gone during the countdown");
  for (let t = 0; t < COUNTDOWN + 0.1; t += STEP) party.tick(STEP);
  const [a, b] = [party.world.ships[0], party.world.ships[1]];
  a.shield = b.shield = 0;
  hitShip(party.world, a, 2, "lethal"); hitShip(party.world, b, 2, "lethal");
  stepWorld3(party.world, STEP);
  assert.equal(party.world.roundOver, true);
  setBanner(party.world, "REVERSE ALL", "#fff", 10);
  for (let t = 0; t < ROUND_END + 0.1; t += STEP) party.tick(STEP);
  assert.equal(party.phase, "scoreboard");
  assert.equal(party.snap().banner, null, "the scoreboard starts with no banner");
  setBanner(party.world, "SCORE", "#fff", 0.5);
  for (let t = 0; t < 0.7; t += STEP) party.tick(STEP);
  assert.equal(party.snap().banner, null, "and one set during the scoreboard still runs out");
});
