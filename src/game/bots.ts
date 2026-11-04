import { getArena, gridState, solidWalls } from "./arena";
import { emptyInput, seededRandom } from "./config";
import { circleRect, pointSegmentDistance, segmentRect, wrapAngle } from "./geometry";
import { isRival, teamOf } from "./modes";
import { hitRadius } from "./scoring";
import { turnDirection } from "./ships";
import type { Input, Ship, Vec, World } from "./types";

// Computer pilots. One difficulty for every bot (a house rule). Harder bots react faster, aim tighter and lead their
// shots, look further ahead for walls and hazards, grab pickups, hunt ejected pilots, and dodge bullets with dashes.
export type BotLevel = "easy" | "medium" | "hard" | "insane";
export const BOT_LEVELS: BotLevel[] = ["easy", "medium", "hard", "insane"];
type Skill = { reaction: number; aim: number; look: number; fire: number; lead: number; smart: boolean; dodge: boolean };
export const BOT_SKILL: Record<BotLevel, Skill> = {
  easy: { reaction: 0.4, aim: 0.32, look: 50, fire: 0.6, lead: 0, smart: false, dodge: false },
  medium: { reaction: 0.25, aim: 0.25, look: 80, fire: 0.75, lead: 0.5, smart: true, dodge: false },
  hard: { reaction: 0.12, aim: 0.13, look: 110, fire: 1, lead: 1, smart: true, dodge: true },
  insane: { reaction: 0.05, aim: 0.07, look: 130, fire: 1, lead: 1, smart: true, dodge: true },
};
const BULLET_SPEED = 740, RANGE = 650;
// Signed angle from a to b, in (-π, π].
const turnFrom = (a: number, b: number) => wrapAngle(b - a + Math.PI) - Math.PI;

export class Bot {
  private random: () => number;
  private skill: Skill;
  // The current plan, refreshed every reaction time: where to fly, how sloppy the aim is, whether to fire.
  private timer = 0;
  private goal: Vec | null = null;
  // Where the target will be when a bullet gets there (the goal may instead be a pickup or a way round cover).
  private aim: Vec | null = null;
  private aimError = 0;
  private trigger = false;
  private straight = 0;
  private dashCooldown = 0;
  private range = Infinity;
  private hunting = false;
  // Scripted presses (a double tap) play out frame by frame before anything else.
  private plan: Input[] = [];
  constructor(readonly level: BotLevel, seed: number) {
    this.random = seededRandom(seed);
    this.skill = BOT_SKILL[level];
    this.straight = 2 + this.random() * 3;
  }

  think(world: World, ship: Ship, dt: number): Input {
    if (!ship.alive) return emptyInput();
    this.dashCooldown -= dt; this.straight -= dt;
    if (this.plan.length) return this.plan.shift()!;
    this.timer -= dt;
    if (this.timer <= 0) this.decide(world, ship);
    return ship.pilot ? this.paddle(world, ship) : this.fly(world, ship);
  }

  private rivals(world: World, ship: Ship) { return world.ships.filter(s => s.alive && isRival(world, ship.id, s.id)); }

  private decide(world: World, ship: Ship) {
    const skill = this.skill;
    this.timer = skill.reaction * (0.7 + this.random() * 0.6);
    this.aimError = (this.random() - 0.5) * skill.aim * 2;
    this.trigger = this.random() < skill.fire;
    if (ship.pilot) return;
    if (world.ball) {
      // Soccer: get behind the ball, lined up with the other team's goal.
      const goalX = teamOf(ship.id) === 0 ? world.width : 0, ball = world.ball;
      const dx = ball.x - goalX, dy = ball.y - world.height / 2, d = Math.hypot(dx, dy) || 1;
      this.goal = { x: ball.x + dx / d * 25, y: ball.y + dy / d * 25 };
      return;
    }
    const rivals = this.rivals(world, ship);
    const distance = (p: Vec) => Math.hypot(p.x - ship.x, p.y - ship.y);
    // Smart bots go after ejected pilots nearby: that's where the points are.
    const pilots = skill.smart ? rivals.filter(s => s.pilot && s.shield <= 0 && distance(s) < 500) : [];
    const target = [...(pilots.length ? pilots : rivals)].sort((a, b) => distance(a) - distance(b))[0];
    this.range = target ? distance(target) : Infinity;
    // Ramming kills a pilot, so chase it nose-first with steadier aim.
    this.hunting = !!target?.pilot;
    if (this.hunting) this.aimError *= 0.3;
    if (!target) { this.goal = { x: world.width / 2, y: world.height / 2 }; this.aim = null; return; }
    // Lead the target by the bullet's travel time.
    const lead = distance(target) / BULLET_SPEED * skill.lead;
    this.goal = this.aim = { x: target.x + target.vx * lead, y: target.y + target.vy * lead };
    // Cover in the way: head for the open spot (on a coarse grid) that the ship can reach in a straight line
    // and that is closest to the target, preferring spots that can see it.
    const walls = solidWalls(world), clear = (a: Vec, b: Vec) => !walls.some(r => segmentRect(a, b, r, 16) !== null);
    if (!clear(ship, target)) {
      let best: Vec | null = null, score = Infinity;
      for (let x = 60; x < world.width; x += 90) for (let y = 60; y < world.height; y += 90) {
        const p = { x, y };
        if (this.blocked(world, p) || Math.hypot(x - ship.x, y - ship.y) < 60 || !clear(ship, p)) continue;
        const value = Math.hypot(x - target.x, y - target.y) + (clear(p, target) ? 0 : 400);
        if (value < score) { score = value; best = p; }
      }
      if (best) this.goal = best;
    }
    // Smart bots without a weapon detour for a pickup that's closer than the fight.
    if (skill.smart && !ship.weapon) {
      const pickup = [...world.pickups].sort((a, b) => distance(a) - distance(b))[0];
      if (pickup && distance(pickup) < Math.min(260, distance(target) * 0.7)) this.goal = { x: pickup.x, y: pickup.y };
    }
    if (skill.dodge && this.dashCooldown <= 0) this.dodge(world, ship);
  }

  // Hard bots double-tap away from a bullet that's about to hit them.
  private dodge(world: World, ship: Ship) {
    for (const b of world.bullets) {
      if (!isRival(world, ship.id, b.owner)) continue;
      const px = ship.x - b.x, py = ship.y - b.y, vx = b.vx - ship.vx, vy = b.vy - ship.vy, v2 = vx * vx + vy * vy || 1;
      const t = Math.min(0.45, Math.max(0, (px * vx + py * vy) / v2));
      if (t <= 0 || Math.hypot(px - vx * t, py - vy * t) > hitRadius(ship) + 14) continue;
      // Dash to whichever side takes the ship further off the bullet's line.
      const sideAngle = (side: number) => ship.angle + side * turnDirection(world) * Math.PI / 2;
      const away = (side: number) => Math.cos(sideAngle(side)) * (px - vx * t) + Math.sin(sideAngle(side)) * (py - vy * t);
      const side = world.steering === "one" || away(1) >= away(-1) ? 1 : -1;
      this.doubleTap(side);
      return;
    }
  }
  private doubleTap(side: number) {
    const press: Input = { shoot: false, move: side === 1, left: side === -1 }, release = emptyInput();
    this.plan = [release, press, press, release, release, release, press, release];
    this.dashCooldown = 1.2;
  }

  // Which way to turn toward an angle; one-way steering can only turn right.
  private steer(world: World, input: Input, want: number, tolerance: number) {
    if (Math.abs(want) <= tolerance) return;
    const side = world.steering === "one" || want * turnDirection(world) > 0 ? 1 : -1;
    if (side === 1) input.move = true; else input.left = true;
  }

  // Is a point blocked: inside cover, off the arena, in a black hole or on a live security beam?
  private blocked(world: World, p: Vec) {
    const definition = getArena(world.mapId);
    if (!definition.wrap && (p.x < 25 || p.y < 25 || p.x > world.width - 25 || p.y > world.height - 25)) return true;
    if (solidWalls(world).some(r => circleRect(p, 18, r))) return true;
    if ((definition.holes ?? []).some(h => Math.hypot(p.x - h.x, p.y - h.y) < h.core + 70)) return true;
    if (this.skill.smart && definition.grid && gridState(definition.grid, world.elapsed).beams.some(b => pointSegmentDistance(p, b.a, b.b) < 22)) return true;
    return false;
  }

  private fly(world: World, ship: Ship): Input {
    const input = emptyInput(), skill = this.skill;
    // Every few seconds fly straight for a moment, so two bots can't circle each other forever.
    if (this.straight < 0) { if (this.straight < -0.35) this.straight = 2 + this.random() * 3; input.shoot = this.trigger; return input; }
    const ahead = (angle: number, distance: number) => ({ x: ship.x + Math.cos(angle) * distance, y: ship.y + Math.sin(angle) * distance });
    // Look ahead for walls and hazards; turn toward whichever side is clear.
    if (this.blocked(world, ahead(ship.angle, skill.look)) || this.blocked(world, ahead(ship.angle, skill.look * 0.5))) {
      const right = !this.blocked(world, ahead(ship.angle + turnDirection(world) * 0.7, skill.look));
      if (world.steering === "one" || right) input.move = true; else input.left = true;
      return input;
    }
    const goal = this.goal ?? { x: world.width / 2, y: world.height / 2 };
    const want = turnFrom(ship.angle, Math.atan2(goal.y - ship.y, goal.x - ship.x) + this.aimError);
    // A rival close behind: fly straight to open some space instead of chasing tails in a tight circle.
    if (this.hunting || !(this.range < 170 && Math.abs(want) > 1.4)) this.steer(world, input, want, 0.06);
    // Hard bots dash to snap round quickly when the goal is far behind on the dash side.
    if (skill.dodge && this.dashCooldown <= 0 && Math.abs(want) > 1.3 && (world.steering === "both" || want * turnDirection(world) > 0)) {
      this.doubleTap(want * turnDirection(world) > 0 ? 1 : -1);
      return this.plan.shift()!;
    }
    input.shoot = this.trigger && this.fire(world, ship);
    return input;
  }

  // Whether pulling the trigger now is worth it, for whatever the ship is holding.
  private fire(world: World, ship: Ship) {
    const nx = Math.cos(ship.angle), ny = Math.sin(ship.angle), rivals = this.rivals(world, ship);
    const near = (range: number, ahead?: boolean) => rivals.some(s => {
      const dx = s.x - ship.x, dy = s.y - ship.y, d = Math.hypot(dx, dy);
      return d < range && (ahead === undefined || (dx * nx + dy * ny > d * 0.8) === ahead);
    });
    switch (ship.weapon) {
      case "mine": return near(160, false);
      case "glue": return near(300, true);
      case "scatter": return near(220);
      case "missile": case "turret": return rivals.length > 0;
      default: break;
    }
    const walls = solidWalls(world);
    const aimed = (p: Vec, radius: number) => {
      const d = Math.hypot(p.x - ship.x, p.y - ship.y);
      if (d > (ship.weapon === "laser" ? 2000 : RANGE)) return false;
      const off = Math.abs(turnFrom(ship.angle, Math.atan2(p.y - ship.y, p.x - ship.x)));
      if (off > Math.atan2(radius + 6, d) + this.skill.aim * 0.4) return false;
      // Smart bots don't waste bullets on walls (lasers go straight through).
      return ship.weapon === "laser" || !this.skill.smart || !walls.some(r => segmentRect(ship, p, r) !== null);
    };
    if (world.ball) return aimed(world.ball, world.ball.radius);
    return rivals.some(s => aimed(s, hitRadius(s)) || (this.aim !== null && aimed(this.aim, hitRadius(s))));
  }

  // As a pilot: run from the nearest enemy ship, thrusting once pointed away.
  private paddle(world: World, ship: Ship): Input {
    const input = emptyInput();
    const threats = this.rivals(world, ship).filter(s => !s.pilot);
    const threat = threats.sort((a, b) => Math.hypot(a.x - ship.x, a.y - ship.y) - Math.hypot(b.x - ship.x, b.y - ship.y))[0];
    let away = threat ? Math.atan2(ship.y - threat.y, ship.x - threat.x) : ship.angle;
    // Don't flee into a wall: aim for the middle when the escape route is blocked.
    if (this.blocked(world, { x: ship.x + Math.cos(away) * 60, y: ship.y + Math.sin(away) * 60 })) away = Math.atan2(world.height / 2 - ship.y, world.width / 2 - ship.x);
    const want = turnFrom(ship.angle, away + this.aimError);
    this.steer(world, input, want, 0.3);
    input.shoot = Math.abs(want) < 0.8 || (!this.skill.smart && this.trigger);
    return input;
  }
}
