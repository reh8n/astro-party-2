import { GOAL_BOTTOM, GOAL_DEPTH, GOAL_TOP, solidWalls } from "./arena";
import { PLAYERS, WORLD_H, WORLD_W } from "./config";
import { burst, callout, ring, shake } from "./effects";
import { clamp } from "./geometry";
import { hitRadius } from "./scoring";
import type { Ball, GameMode, Ship, World } from "./types";

// Juggernaut: one giant ship with armor and triple guns. Wrecking it earns a bonus point and the crown.
export const JUGGERNAUT_ARMOR = 3, JUGGERNAUT_SIZE = 1.4, JUGGERNAUT_SPEED = 0.85, JUGGERNAUT_BONUS = 1;
export const JUGGERNAUT_COLOR = "#ff5a5a";

export function crownJuggernaut(world: World, ship: Ship) {
  world.juggernaut = ship.id;
  Object.assign(ship, { size: JUGGERNAUT_SIZE, armor: JUGGERNAUT_ARMOR, cannons: true });
  ring(world, ship.x, ship.y, JUGGERNAUT_COLOR, 20, 160, 0.5, 5);
  burst(world, ship.x, ship.y, JUGGERNAUT_COLOR, 24, 220);
  world.banner = { text: `${world.names[ship.id]} IS THE JUGGERNAUT`, color: JUGGERNAUT_COLOR, life: 1.6, maxLife: 1.6 };
  world.events.push({ type: "juggernaut", player: ship.id });
}

// Each round, the ship in last place starts as the Juggernaut (ties are broken at random). In sudden death only contenders count.
export function startingJuggernaut(world: World) {
  const flying = world.ships.filter(s => s.alive), lowest = Math.min(...flying.map(s => s.score)), candidates = flying.filter(s => s.score === lowest);
  crownJuggernaut(world, candidates[Math.floor(world.random() * candidates.length)]);
}

// Called after the Juggernaut is wrecked. The wrecker gets the bonus and the crown; if the arena did it, a random survivor takes over.
export function passJuggernaut(world: World, wrecked: Ship, attacker: number) {
  if (world.mode !== "juggernaut" || world.juggernaut !== wrecked.id) return;
  wrecked.size = 1; world.juggernaut = null;
  const thief = world.ships[attacker], rivals = world.ships.filter(s => s.alive);
  const next = thief && thief.id !== wrecked.id && thief.alive ? thief : rivals[Math.floor(world.random() * rivals.length)];
  if (next === thief && thief) {
    thief.score += JUGGERNAUT_BONUS;
    callout(world, wrecked.x, wrecked.y - 48, "TAKEDOWN +1", JUGGERNAUT_COLOR, 1.1);
  }
  if (next && !world.roundOver) crownJuggernaut(world, next);
}

// Space Soccer: P1/P3 corners (even ships) attack right, P2/P4 corners (odd ships) attack left.
export const SOCCER_REBUILD = 2.5;
// The ball is heavy enough that a single ram can't clear the pitch: kicks hand over part of the ship's speed, and the ship bounces back.
export const BALL_RADIUS = 22, BALL_DRAG = 0.75, BALL_MAX_SPEED = 760, BALL_BOUNCE = 0.8, KICK = 0.75;
export const teamOf = (ship: number) => ship % 2;
// Per-ship team ids for match scoring; undefined outside Soccer.
export const teamsFor = (mode: GameMode, count: number) => mode === "soccer" ? Array.from({ length: count }, (_, ship) => teamOf(ship)) : undefined;
// Teammates can't hurt each other in Soccer; everywhere else, every other ship is fair game.
export const isRival = (world: World, a: number, b: number) => a !== b && (world.mode !== "soccer" || teamOf(a) !== teamOf(b));
export const createBall = (): Ball => ({ x: WORLD_W / 2, y: WORLD_H / 2, vx: 0, vy: 0, radius: BALL_RADIUS, spin: 0 });

// Bullets, missiles, blasts and lasers knock the ball along.
export function pushBall(world: World, dx: number, dy: number, impulse: number) {
  const ball = world.ball, length = Math.hypot(dx, dy);
  if (!ball || length === 0) return;
  ball.vx += dx / length * impulse; ball.vy += dy / length * impulse;
  limitSpeed(ball);
}
function limitSpeed(ball: Ball) {
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > BALL_MAX_SPEED) { ball.vx *= BALL_MAX_SPEED / speed; ball.vy *= BALL_MAX_SPEED / speed; }
}

function scoreGoal(world: World, team: number) {
  // Practice: celebrate, then put the ball back in the middle.
  if (world.practice) {
    const ball = world.ball!;
    burst(world, ball.x, ball.y, PLAYERS[team].color, 24, 300);
    callout(world, ball.x, ball.y - 40, "GOAL! (PRACTICE)", PLAYERS[team].color, 1.2);
    Object.assign(ball, { x: world.width / 2, y: world.height / 2, vx: 0, vy: 0 });
    return;
  }
  world.goal = team; world.roundOver = true; world.survivor = null;
  const scorers = world.ships.filter(s => teamOf(s.id) === team);
  for (const ship of scorers) ship.score++;
  const ball = world.ball!, color = PLAYERS[team].color;
  for (const ship of scorers) burst(world, ball.x, ball.y, PLAYERS[ship.id].color, 30, 360);
  ring(world, ball.x, ball.y, color, 20, 420, 0.5, 6);
  shake(world, 10);
  world.banner = { text: `GOAL! ${scorers.map(s => world.names[s.id]).join(" & ")}`, color, life: 2.2, maxLife: 2.2 };
  world.events.push({ type: "goal", player: scorers[0]?.id });
}

export function updateBall(world: World, dt: number) {
  const ball = world.ball;
  if (!ball) return;
  const drag = Math.exp(-BALL_DRAG * dt);
  ball.vx *= drag; ball.vy *= drag;
  ball.x += ball.vx * dt; ball.y += ball.vy * dt;
  ball.spin += ball.vx * dt * 0.03;
  // Ships kick the ball with their speed; pilots only nudge it.
  for (const s of world.ships) {
    if (!s.alive) continue;
    const reach = ball.radius + hitRadius(s), dx = ball.x - s.x, dy = ball.y - s.y, d = Math.hypot(dx, dy);
    if (d >= reach) continue;
    const nx = d > 0 ? dx / d : 1, ny = d > 0 ? dy / d : 0;
    ball.x = s.x + nx * reach; ball.y = s.y + ny * reach;
    const closing = (ball.vx - s.vx) * nx + (ball.vy - s.vy) * ny;
    if (closing >= 0) continue;
    const kick = -(1 + BALL_BOUNCE) * closing * KICK * (s.pilot ? 0.45 : 1);
    ball.vx += nx * kick; ball.vy += ny * kick;
    if (!s.pilot) { s.vx -= nx * kick * 0.35; s.vy -= ny * kick * 0.35; }
    if (kick > 160) { burst(world, ball.x - nx * ball.radius, ball.y - ny * ball.radius, PLAYERS[s.id].color, 6, 120); world.events.push({ type: "kick", player: s.id }); }
  }
  // Goal posts.
  for (const r of solidWalls(world)) {
    const qx = clamp(ball.x, r.x, r.x + r.w), qy = clamp(ball.y, r.y, r.y + r.h), dx = ball.x - qx, dy = ball.y - qy, d = Math.hypot(dx, dy);
    if (d >= ball.radius || d === 0) continue;
    const nx = dx / d, ny = dy / d;
    ball.x = qx + nx * ball.radius; ball.y = qy + ny * ball.radius;
    const along = ball.vx * nx + ball.vy * ny;
    if (along < 0) { ball.vx -= (1 + BALL_BOUNCE) * along * nx; ball.vy -= (1 + BALL_BOUNCE) * along * ny; }
  }
  // The edges bounce the ball, except through the goal mouths, where the net catches it.
  const edge = 10 + ball.radius, inMouth = ball.y > GOAL_TOP && ball.y < GOAL_BOTTOM;
  if (ball.y < edge) { ball.y = edge; ball.vy = Math.abs(ball.vy) * BALL_BOUNCE; }
  if (ball.y > WORLD_H - edge) { ball.y = WORLD_H - edge; ball.vy = -Math.abs(ball.vy) * BALL_BOUNCE; }
  const left = inMouth ? ball.radius : edge, right = inMouth ? WORLD_W - ball.radius : WORLD_W - edge;
  if (ball.x < left) { ball.x = left; ball.vx = Math.abs(ball.vx) * (inMouth ? 0.3 : BALL_BOUNCE); }
  if (ball.x > right) { ball.x = right; ball.vx = -Math.abs(ball.vx) * (inMouth ? 0.3 : BALL_BOUNCE); }
  limitSpeed(ball);
  if (world.roundOver) return;
  // A goal counts once the ball is mostly over the line.
  if (inMouth && ball.x < GOAL_DEPTH - ball.radius * 0.4) scoreGoal(world, 1);
  else if (inMouth && ball.x > WORLD_W - GOAL_DEPTH + ball.radius * 0.4) scoreGoal(world, 0);
}
