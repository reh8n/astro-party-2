import { getArena, solidWalls } from "./arena";
import { PLAYERS } from "./config";
import { burst, callout, ghost, ring } from "./effects";
import { circleRect } from "./geometry";
import { hitRadius } from "./scoring";
import type { PowerupKind, Ship, Vec, WeaponKind, World } from "./types";

// Astro Party's original pickups, plus SPEED. Weapons replace your next SHOOT; the rest apply on pickup.
export const POWERUPS: Record<PowerupKind, { name: string; color: string; description: string }> = {
  laser: { name: "LASER", color: "#84efff", description: "An instant beam through walls. Kills in one hit, shields and all." },
  mine: { name: "MINE", color: "#ff9cce", description: "Proximity mine: blows when an enemy nears or it’s shot. Kills in one go." },
  scatter: { name: "SCATTER", color: "#ffb36b", description: "Fires 24 pellets in every direction at once." },
  turret: { name: "TURRET", color: "#f1ede2", description: "Six shots that aim themselves at the nearest enemy." },
  jouster: { name: "JOUSTER", color: "#7dff9a", description: "Side blades wreck any ship they touch, plus a boost." },
  cannons: { name: "CANNONS", color: "#e8c27a", description: "Every shot fires three bullets until you’re hit." },
  reverse: { name: "REVERSE", color: "#d68cff", description: "Everyone turns left for 5 seconds. Another one restarts it." },
  shield: { name: "SHIELD", color: "#6fb6ff", description: "A forcefield that blocks one hit. Fades after 3 seconds." },
  speed: { name: "SPEED", color: "#ffe080", description: "Fly 60% faster for 6 seconds." },
  teleport: { name: "TELEPORT", color: "#4de8c2", description: "Instantly swap places with a random rival." },
  missile: { name: "MISSILE", color: "#ff5f6d", description: "Three fast homing missiles that blast rivals nearby. Turn hard or duck behind cover." },
  glue: { name: "GLUE", color: "#ffffff", description: "A big sticky puddle just ahead: rivals crawl at 20% speed for 8s. Dash first to throw it far." },
  ink: { name: "INK", color: "#8c7dff", description: "Splats ink over every rival for 4 seconds. Fly blind!" },
};
export const POWERUP_KINDS = Object.keys(POWERUPS) as PowerupKind[];
export const WEAPON_AMMO: Record<WeaponKind, number> = { laser: 1, mine: 1, scatter: 1, turret: 6, missile: 3, glue: 1 };
export const SPEED_DURATION = 6;
// Reverse All lasts this many seconds of match time, then turning flips back by itself.
export const REVERSE_DURATION = 5;
export const SPEED_MULTIPLIER = 1.6;
export const JOUSTER_BOOST = 3;
export const SHIELD_DURATION = 3;
// Both ships get a moment of protection after a swap so nobody dies to a bullet they never saw.
export const TELEPORT_PROTECTION = 0.5;
export const PICKUP_LIFE = 24;
export const PICKUP_INTERVAL = 4;
// How far (past the ship's hull) a pickup is collected from: 36, up from 21 (about 1.7×) so grabbing one is easier. The art is unchanged.
export const PICKUP_REACH = 36;
export const MAX_PICKUPS = 3;
export const maxPickups = (world: World) => getArena(world.mapId).maxPickups ?? MAX_PICKUPS;
export const INK_TIME = 4, INK_RADIUS = 125;

// Prefer kinds not already on the map so the three live pickups are usually different.
function randomKind(world: World) {
  const onMap = new Set(world.pickups.map(p => p.kind));
  const options = POWERUP_KINDS.filter(kind => !onMap.has(kind));
  return options[Math.floor(world.random() * options.length)];
}

export function spawnPickup(world: World, kind: PowerupKind = randomKind(world), initial = false) {
  const spots = getArena(world.mapId).pickupSpots;
  const offset = Math.floor(world.random() * spots.length);
  for (let i = 0; i < spots.length; i++) {
    const point = spots[(i + offset) % spots.length];
    if (world.pickups.some(p => Math.hypot(p.x - point.x, p.y - point.y) < 80)) continue;
    if (!initial && world.ships.some(s => s.alive && Math.hypot(s.x - point.x, s.y - point.y) < 65)) continue;
    world.pickups.push({ ...point, id: world.nextId++, kind, life: PICKUP_LIFE });
    ring(world, point.x, point.y, POWERUPS[kind].color, 4, 70, 0.4, 2);
    return true;
  }
  return false;
}

// Teleport: trade places with a random rival still in the round (a ship or a pilot).
// Swaps that would wedge either hull into a wall (a pilot in a narrow gap, the bigger Juggernaut) are skipped.
function teleport(world: World, ship: Ship) {
  const color = POWERUPS.teleport.color, walls = solidWalls(world);
  const fits = (who: Ship, where: Vec) => !walls.some(r => circleRect(where, hitRadius(who), r));
  const rivals = world.ships.filter(s => s.alive && s.id !== ship.id && fits(ship, s) && fits(s, ship));
  const other = rivals[Math.floor(world.random() * rivals.length)];
  if (!other) return;
  for (const s of [ship, other]) if (!s.pilot) ghost(world, s, color, 0.45);
  [ship.x, ship.y, other.x, other.y] = [other.x, other.y, ship.x, ship.y];
  for (const s of [ship, other]) {
    Object.assign(s, { shield: Math.max(s.shield, TELEPORT_PROTECTION), warpCooldown: 0.5, dashTime: 0 });
    ring(world, s.x, s.y, color, 46, -90, 0.4, 3);
    burst(world, s.x, s.y, PLAYERS[s.id].color, 12, 120);
  }
  callout(world, other.x, other.y - 42, "SWAPPED!", color);
  world.banner = { text: `${world.names[ship.id]} SWAPPED WITH ${world.names[other.id]}`, color, life: 1.4, maxLife: 1.4 };
  world.events.push({ type: "swap", player: ship.id });
}

// Ink: a blot lands on every rival (or somewhere random if there's nobody), hiding that part of the arena.
export function splatInk(world: World, at: Vec) {
  const blobs = Array.from({ length: 7 }, (_, i) => {
    const angle = i / 7 * Math.PI * 2 + world.random() * 0.6, distance = INK_RADIUS * (0.35 + world.random() * 0.45);
    return { dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance, r: INK_RADIUS * (0.28 + world.random() * 0.22) };
  });
  world.inks.push({ id: world.nextId++, x: at.x, y: at.y, radius: INK_RADIUS, life: INK_TIME, maxLife: INK_TIME, blobs });
}
function ink(world: World, ship: Ship) {
  const rivals = world.ships.filter(s => s.alive && s.id !== ship.id);
  const spots = rivals.length ? rivals : [{ x: 150 + world.random() * (world.width - 300), y: 120 + world.random() * (world.height - 240) }];
  for (const spot of spots) splatInk(world, spot);
  world.events.push({ type: "ink", player: ship.id });
}

export function collectPickup(world: World, ship: Ship, kind: PowerupKind) {
  const { color, name } = POWERUPS[kind];
  if (kind === "speed") ship.speedTime = SPEED_DURATION;
  else if (kind === "jouster") { ship.jousterLeft = ship.jousterRight = true; ship.speedTime = Math.max(ship.speedTime, JOUSTER_BOOST); }
  else if (kind === "cannons") ship.cannons = true;
  else if (kind === "shield") ship.forceField = SHIELD_DURATION;
  else if (kind === "teleport") teleport(world, ship);
  else if (kind === "ink") ink(world, ship);
  else if (kind === "reverse") {
    // Grabbing another Reverse while it is active restarts the 5 seconds (it never flips back early), so the pickup always means "turn left for 5 s".
    world.reversed = true; world.reverseTime = REVERSE_DURATION;
    world.banner = { text: "REVERSE ALL", color, life: 1.6, maxLife: 1.6 };
    world.events.push({ type: "reverse", player: ship.id });
  } else {
    ship.weapon = kind; ship.ammo = WEAPON_AMMO[kind];
    if (kind === "turret") ship.turretAngle = ship.angle;
  }
  burst(world, ship.x, ship.y, color, 16, 120);
  ring(world, ship.x, ship.y, color, 18, 110, 0.45);
  callout(world, ship.x, ship.y - 42, `${name}!`, color);
  world.events.push({ type: "pickup", player: ship.id });
}

// Reverse All wears off by itself: steering flips back with the same kind of banner that announced it.
function updateReverse(world: World, dt: number) {
  if (!world.reversed) return;
  world.reverseTime -= dt;
  if (world.reverseTime > 0) return;
  world.reversed = false; world.reverseTime = 0;
  if (!world.roundOver) world.banner = { text: "STEERING RESTORED", color: POWERUPS.reverse.color, life: 1.6, maxLife: 1.6 };
  world.events.push({ type: "reverse" });
}

export function updatePowerups(world: World, dt: number) {
  updateReverse(world, dt);
  for (const pickup of world.pickups) {
    pickup.life -= dt;
    if (pickup.life <= 0) continue;
    for (const ship of world.ships) {
      if (!ship.alive || ship.pilot || Math.hypot(ship.x - pickup.x, ship.y - pickup.y) > hitRadius(ship) + PICKUP_REACH) continue;
      collectPickup(world, ship, pickup.kind); pickup.life = 0; break;
    }
  }
  world.pickups = world.pickups.filter(p => p.life > 0);
  world.pickupTimer -= dt;
  if (world.pickupTimer <= 0) {
    if (world.powerups && world.pickups.length < maxPickups(world)) spawnPickup(world);
    world.pickupTimer = PICKUP_INTERVAL;
  }
}

export type PowerupStatus = Pick<Ship, "speedTime" | "weapon" | "ammo" | "forceField" | "jousterLeft" | "jousterRight" | "cannons" | "shots" | "pilot" | "pilotTime">;
export function powerupLabel(ship: PowerupStatus) {
  if (ship.pilot) return `PILOT · SHIP IN ${Math.max(1, Math.ceil(ship.pilotTime))}s`;
  const labels: string[] = [];
  if (ship.weapon) labels.push(ship.ammo > 1 ? `${POWERUPS[ship.weapon].name} ×${ship.ammo}` : POWERUPS[ship.weapon].name);
  if (ship.forceField > 0) labels.push(`SHIELD ${Math.ceil(ship.forceField)}s`);
  if (ship.jousterLeft || ship.jousterRight) labels.push("JOUSTER");
  if (ship.cannons) labels.push("CANNONS");
  if (ship.speedTime > 0) labels.push(`SPEED ${Math.ceil(ship.speedTime)}s`);
  return labels.join(" · ") || "READY";
}
