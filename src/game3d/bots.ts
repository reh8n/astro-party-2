import { seededRandom } from "../game/config";
import { GLUE_SLOW, SPEED_MULTIPLIER, type BotLevel3 } from "./config";
import { idleInput, moveBody, solidBoxes, type Body, type FlightEnv } from "./flight";
import { getMap3, type MapDef3 } from "./maps";
import { hitRadius, shipOf } from "./sim";
import type { Ship3, World3 } from "./types";
import {
  add, addScaled, axisAngle, boxMax, boxMin, clamp, cross, distance, dot, forwardOf, length, normalize, quatLook, rotate, scale, segmentBox, sub, turnToward, upOf, type V3,
} from "./vec";

// Computer planes for 3D Astro Party. They run on the Mac: each step a bot picks a goal (a rival, a pickup, or just
// somewhere to fly), steers its nose toward it at its level's turn rate while banking into the turn like a plane,
// keeps clear of towers, glass and the black hole, and shoots when a rival is in its sights.
export { BOT_LEVEL_NAMES, BOT_LEVELS_3D, isBotLevel, type BotLevel3 } from "./config";

// turn: radians a second the nose can swing. throttle: cruising throttle (chase: when the target is far).
// fireEvery: seconds between trigger pulls. cone: how close to the nose a rival must be before firing (radians).
// aim: wobble in their aim (radians). lead: how much they aim ahead of a moving rival (0..1). range: firing range.
// pickups/hunt/dodge: whether they go for pickups, chase ejected pilots on purpose, and dash away from bullets.
// rethink: seconds between choosing a new target. engage: share of the time spent chasing (the rest is cruising).
// pilots: whether they go after ejected pilots at all.
type Skill = { turn: number; throttle: number; chase: number; fireEvery: number; cone: number; aim: number; lead: number; range: number; pickups: boolean; hunt: boolean; pilots: boolean; dodge: number; rethink: number; engage: number };
export const BOT_SKILL_3D: Record<BotLevel3, Skill> = {
  // Target practice: slow, gentle turns, rare wild shots, no pickups, no dodging.
  supereasy: { turn: 0.75, throttle: 0.32, chase: 0.36, fireEvery: 3.6, cone: 0.25, aim: 0.42, lead: 0, range: 550, pickups: false, hunt: false, pilots: false, dodge: 0, rethink: 3, engage: 0.45 },
  easy: { turn: 1.2, throttle: 0.48, chase: 0.6, fireEvery: 1.2, cone: 0.22, aim: 0.13, lead: 0.3, range: 800, pickups: true, hunt: false, pilots: true, dodge: 0, rethink: 2, engage: 0.85 },
  medium: { turn: 1.7, throttle: 0.62, chase: 0.85, fireEvery: 0.55, cone: 0.16, aim: 0.06, lead: 0.7, range: 950, pickups: true, hunt: true, pilots: true, dodge: 0.25, rethink: 1.2, engage: 1 },
  hard: { turn: 2.2, throttle: 0.75, chase: 1, fireEvery: 0.26, cone: 0.12, aim: 0.025, lead: 1, range: 1100, pickups: true, hunt: true, pilots: true, dodge: 0.8, rethink: 0.7, engage: 1 },
};
const BULLET_SPEED_GUESS = 1050;

export class Bot3 {
  readonly body: Body & { warp: number } = { p: [0, 0, 0], v: [0, 0, 0], q: [0, 0, 0, 1], throttle: 0.4, dashTime: 0, dashCooldown: 0, warp: -1 };
  private random: () => number;
  private skill: Skill;
  private target: number | null = null;
  private rethink = 0;
  private fireTimer = 0;
  private wander: V3 | null = null;
  private wanderTime = 0;
  private wobble: V3 = [0, 0, 0];
  private wobbleTime = 0;
  private bank = 0;
  // Chasing or cruising, and for how much longer.
  private engaged = true;
  private engageTime = 0;

  constructor(readonly id: number, readonly level: BotLevel3, seed = id * 7919 + 13) {
    this.random = seededRandom(seed);
    this.skill = BOT_SKILL_3D[level];
  }

  // One step. practice: the lobby (fly around as a target, don't shoot). frozen: the countdown (sit still).
  update(world: World3, dt: number, practice: boolean, frozen = false) {
    const ship = shipOf(world, this.id);
    if (!ship || !ship.alive) return;
    const body = this.body, map = getMap3(world.map);
    if (ship.warp !== body.warp) Object.assign(body, { p: [...ship.p], q: [...ship.q], v: [...ship.v], throttle: ship.throttle, warp: ship.warp, dashTime: 0 });
    if (frozen) { ship.shoot = false; return; }
    this.rethink -= dt; this.fireTimer -= dt; this.wanderTime -= dt; this.wobbleTime -= dt; this.engageTime -= dt;
    if (this.engageTime <= 0) { this.engaged = this.random() < this.skill.engage; this.engageTime = 4 + this.random() * 3; }
    if (this.wobbleTime <= 0) { this.wobble = randomUnit(this.random); this.wobbleTime = 0.6 + this.random() * 0.8; }

    const crates = world.crates.map(c => c.hp > 0), boxes = solidBoxes(map, crates);
    const target = practice || ship.pilot || !this.engaged ? null : this.pickTarget(world, ship);
    let goal: V3, throttle = this.skill.throttle, aimAt: V3 | null = null;
    if (ship.pilot) {
      // Ejected: swim away from the nearest rival ship, toward open space.
      const threat = nearest(world, ship.p, s => s.id !== ship.id && s.alive && !s.pilot);
      goal = threat ? addScaled(ship.p, normalize(sub(ship.p, threat.p)), 400) : this.wanderGoal(map, ship.p);
    } else if (target) {
      const pickup = this.skill.pickups && !ship.weapon ? nearestPickup(world, ship.p) : null;
      const range = distance(target.p, ship.p);
      if (pickup && distance(pickup.p, ship.p) < range * 0.7 && distance(pickup.p, ship.p) < 900) goal = pickup.p;
      else {
        // Aim where the rival will be, plus a wobble that shrinks with skill.
        const lead = Math.min(range / BULLET_SPEED_GUESS, 1) * this.skill.lead;
        aimAt = add(addScaled(target.p, target.v, lead), scale(this.wobble, this.skill.aim * range));
        goal = aimAt;
        if (range > 900) throttle = this.skill.chase;
        // Don't ram into a rival ship: ease off when close and closing.
        if (range < 160 && !target.pilot) throttle *= 0.5;
      }
    } else {
      goal = this.wanderGoal(map, ship.p);
      if (practice) throttle = Math.min(throttle, 0.4);
    }
    // Near a black hole: full throttle to get out of its pull.
    if (map.hole && distance(body.p, map.hole.c) < map.hole.core + 420) throttle = 1;

    // Steer: nose toward the goal, pushed away from anything ahead.
    const forward = forwardOf(body.q);
    // Closing in on a rival in plain sight, cover and glass matter less (a rival hiding in a corner still gets hunted).
    const close = target && distance(target.p, body.p) < 450 ? 0.35 : 1;
    const desired = normalize(add(normalize(sub(goal, body.p)), scale(this.avoid(map, boxes, body, forward), close)));
    const turned = turnToward(forward, desired, this.skill.turn * (ship.pilot ? 0.7 : 1) * dt);
    // Bank into the turn like a plane: the sharper the turn, the further the wings tip.
    const side = dot(cross(forward, turned), upOf(body.q)) / Math.max(dt, 1e-4);
    this.bank += (clamp(-side * 0.55, -1.1, 1.1) - this.bank) * (1 - Math.exp(-4 * dt));
    let up: V3 = [0, 1, 0];
    if (Math.abs(dot(turned, up)) > 0.95) up = upOf(body.q);
    body.q = quatLook(turned, rotate(axisAngle(turned, this.bank), up));

    body.throttle += (throttle - body.throttle) * (1 - Math.exp(-2 * dt));
    const input = idleInput();
    if (ship.pilot) input.up = this.level === "supereasy" ? 0.35 : 0.9;
    // Dash out of the way of an incoming bullet now and then.
    if (!ship.pilot && this.skill.dodge > 0 && body.dashCooldown <= 0 && incoming(world, ship) && this.random() < this.skill.dodge * dt * 8) input.dash = true;
    const slow = world.puddles.some(p => p.owner !== ship.id && distance(p.p, body.p) < p.radius) ? GLUE_SLOW : 1;
    const env: FlightEnv = { map, crates, pilot: ship.pilot, reversed: false, boost: ship.speedTime > 0 ? SPEED_MULTIPLIER : 1, slow, frozen: false };
    moveBody(body, input, env, dt);

    // Shoot when a rival is in the sights, in range and not behind cover.
    let shoot = false;
    if (!practice && !ship.pilot && target && this.fireTimer <= 0) shoot = this.wantsToFire(world, ship, target, boxes, aimAt);
    if (shoot) this.fireTimer = this.skill.fireEvery * (0.7 + this.random() * 0.6);
    Object.assign(ship, { p: [...body.p], q: [...body.q], v: [...body.v], throttle: body.throttle, shoot });
    if (shoot) ship.shootQueued = true;
  }

  private pickTarget(world: World3, ship: Ship3) {
    const current = this.target === null ? null : shipOf(world, this.target);
    if (current?.alive && this.rethink > 0) return current;
    this.rethink = this.skill.rethink;
    const rivals = world.ships.filter(s => s.alive && s.id !== ship.id && (!s.pilot || this.skill.hunt));
    const pool = rivals.length ? rivals : world.ships.filter(s => s.alive && s.id !== ship.id && (!s.pilot || this.skill.pilots));
    let best: Ship3 | null = null, score = Infinity;
    for (const s of pool) {
      // Hunters go for pilots first (that's how you score); everyone prefers what's close and in front.
      const d = distance(s.p, ship.p), ahead = dot(forwardOf(ship.q), normalize(sub(s.p, ship.p)));
      const value = d * (1.3 - ahead * 0.3) * (s.pilot && this.skill.hunt ? 0.5 : 1);
      if (value < score) { score = value; best = s; }
    }
    this.target = best?.id ?? null;
    return best;
  }

  private wantsToFire(world: World3, ship: Ship3, target: Ship3, boxes: ReturnType<typeof solidBoxes>, aimAt: V3 | null) {
    const forward = forwardOf(ship.q), to = sub(aimAt ?? target.p, ship.p), range = length(to);
    const angle = Math.acos(clamp(dot(forward, normalize(to)), -1, 1));
    const clear = !boxes.some(box => { const t = segmentBox(ship.p, target.p, box); return t !== null && t < 1; });
    // Super easy planes never use pickups (one flown through by accident just sits unused).
    if (ship.weapon && !this.skill.pickups) return false;
    switch (ship.weapon) {
      case "missile": case "turret": return range < 1000 && clear;
      case "scatter": return range < 260;
      case "mine": return world.ships.some(s => s.alive && s.id !== ship.id && distance(s.p, ship.p) < 320 && dot(forward, normalize(sub(s.p, ship.p))) < -0.3);
      case "laser": return angle < this.skill.cone * 0.6 && range < 1600;
      default: return clear && range < this.skill.range && angle < this.skill.cone + hitRadius(target) / Math.max(range, 1);
    }
  }

  // Somewhere open to cruise to; a new spot when reached or after a while.
  private wanderGoal(map: MapDef3, from: V3): V3 {
    if (!this.wander || this.wanderTime <= 0 || distance(this.wander, from) < 180) {
      this.wanderTime = 6 + this.random() * 4;
      const [w, h, d] = map.size;
      // Anywhere open, but well clear of a black hole.
      for (let tries = 0; tries < 12; tries++) {
        this.wander = [w * (0.15 + this.random() * 0.7), h * (map.city ? 0.55 + this.random() * 0.35 : 0.2 + this.random() * 0.6), d * (0.15 + this.random() * 0.7)];
        if (!map.hole || distance(this.wander, map.hole.c) > map.hole.core + 480) break;
      }
    }
    return this.wander!;
  }

  // A push away from cover, glass and the black hole, felt at a point ahead of the nose.
  private avoid(map: MapDef3, boxes: ReturnType<typeof solidBoxes>, body: Body, forward: V3): V3 {
    const speed = length(body.v), reach = 120 + speed * 0.7;
    let push: V3 = [0, 0, 0];
    for (const look of [0.5, 1]) {
      const probe = addScaled(body.p, forward, reach * look);
      for (const box of boxes) {
        const min = boxMin(box), max = boxMax(box);
        const q: V3 = [clamp(probe[0], min[0], max[0]), clamp(probe[1], min[1], max[1]), clamp(probe[2], min[2], max[2])];
        const away = sub(probe, q), d = length(away), margin = 90;
        if (d < margin) push = addScaled(push, d > 1e-3 ? scale(away, 1 / d) : scale(forward, -1), 2.2 * (1 - d / margin));
      }
      // The glass only bounces you, so keep a smaller margin there than round cover.
      for (let axis = 0; axis < 3; axis++) {
        const margin = 110;
        if (probe[axis] < margin) push[axis] += 1.6 * (1 - Math.max(probe[axis], 0) / margin);
        else if (probe[axis] > map.size[axis] - margin) push[axis] -= 1.6 * (1 - Math.max(map.size[axis] - probe[axis], 0) / margin);
      }
    }
    if (map.hole) {
      const away = sub(body.p, map.hole.c), d = length(away), danger = map.hole.core + 460;
      if (d < danger) push = addScaled(push, normalize(away), 6 * (1 - d / danger) + (dot(forward, away) < 0 ? 2 : 0));
    }
    return push;
  }
}

function randomUnit(random: () => number): V3 {
  const y = random() * 2 - 1, angle = random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
  return [Math.cos(angle) * r, y, Math.sin(angle) * r];
}
function nearest(world: World3, from: V3, keep: (s: Ship3) => boolean) {
  let best: Ship3 | null = null, d = Infinity;
  for (const s of world.ships) if (keep(s) && distance(s.p, from) < d) { best = s; d = distance(s.p, from); }
  return best;
}
function nearestPickup(world: World3, from: V3) {
  let best: World3["pickups"][number] | null = null, d = Infinity;
  for (const p of world.pickups) if (distance(p.p, from) < d) { best = p; d = distance(p.p, from); }
  return best;
}
// A rival bullet that will pass close by in the next half second.
function incoming(world: World3, ship: Ship3) {
  return world.bullets.some(b => {
    if (b.owner === ship.id) return false;
    const rel = sub(ship.p, b.p), speed = length(b.v);
    if (speed < 1) return false;
    const along = dot(rel, b.v) / speed;
    if (along < 0 || along > speed * 0.5) return false;
    const miss = length(sub(rel, scale(b.v, along / speed)));
    return miss < hitRadius(ship) + 20;
  });
}
