import { getArena } from "./arena";
import { ARMOR_PROTECTION, PILOT_GRACE, PILOT_RADIUS, PILOT_REBUILD, PLAYERS, SHIP_RADIUS } from "./config";
import { burst, callout, ring, shake } from "./effects";
import { passJuggernaut, SOCCER_REBUILD } from "./modes";
import { POWERUPS } from "./powerups";
import type { World, Ship, WeaponKind } from "./types";

// Seconds of invulnerability after a forcefield absorbs a hit.
export const BLOCK_PROTECTION = 1;
export const hitRadius = (ship: Ship) => ship.pilot ? PILOT_RADIUS : SHIP_RADIUS * ship.size;

// A forcefield pops instead of the ship, leaving a second of protection.
function blockHit(world: World, target: Ship) {
  const color = POWERUPS.shield.color;
  target.forceField = 0; target.shield = BLOCK_PROTECTION;
  burst(world, target.x, target.y, color, 20, 190);
  ring(world, target.x, target.y, color, 26, 120, 0.4, 4);
  callout(world, target.x, target.y - 42, "BLOCKED!", color, 0.8);
  world.events.push({ type: "block", player: target.id });
}

// How hard a hit lands. "normal" (bullets): a forcefield absorbs it, and in Pilot Hunters the pilot ejects.
// "pierce" (jouster blades, ramming): ignores forcefields. "lethal" (lasers, mine blasts): ignores
// forcefields and kills ship and pilot in one go. Only spawn protection stops a hit.
export type HitKind = "normal" | "pierce" | "lethal";

// Returns true if the hit landed.
export function hitShip(world: World, target: Ship, attacker: number, kind: HitKind = "normal") {
  if (!target.alive || world.roundOver || target.shield > 0) return false;
  if (world.practice) { practiceHit(world, target, attacker); return false; }
  // Soccer pilots are out of play until their ship rebuilds.
  if (world.mode === "soccer" && target.pilot) return false;
  if (!target.pilot && target.forceField > 0 && kind === "normal") { blockHit(world, target); return false; }
  // Tank (and Juggernaut) armor soaks bullets, blades and rams; lasers and blasts go straight through.
  if (!target.pilot && target.armor > 0 && kind !== "lethal") {
    target.armor--; target.shield = ARMOR_PROTECTION;
    burst(world, target.x, target.y, "#c9d1e8", 18, 200);
    callout(world, target.x, target.y - 42, world.juggernaut === target.id ? (target.armor ? `ARMOR ${target.armor} LEFT` : "ARMOR GONE!") : "ARMOR BROKEN!", "#c9d1e8", 0.8);
    world.events.push({ type: "armor", player: target.id });
    return false;
  }
  // Soccer: nobody is eliminated. A hit knocks the ship out briefly; the pilot can't be touched while it rebuilds.
  if (world.mode === "soccer") {
    ejectPilot(world, target);
    target.pilotTime = target.shield = SOCCER_REBUILD;
    return true;
  }
  if (!target.pilot) transferBounty(world, target, attacker);
  if (!target.pilot && world.mode === "pilot" && kind !== "lethal") ejectPilot(world, target);
  else destroyShip(world, target, attacker);
  return true;
}

function clearGear(ship: Ship) {
  Object.assign(ship, {
    turning: false, thrusting: false, speedTime: 0, weapon: null, ammo: 0, laserTime: 0,
    jousterLeft: false, jousterRight: false, cannons: false, forceField: 0, dashTime: 0,
  });
}

function wreck(world: World, ship: Ship) {
  burst(world, ship.x, ship.y, PLAYERS[ship.id].color, 28, 250);
  burst(world, ship.x, ship.y, "#f6f5df", 10, 170);
  ring(world, ship.x, ship.y, PLAYERS[ship.id].color, 10, 160, 0.35, 3);
  shake(world, 5);
}

export function ejectPilot(world: World, ship: Ship) {
  // An unused weapon tumbles out of the wreck for anyone to grab.
  const dropped: WeaponKind | null = ship.weapon;
  wreck(world, ship);
  clearGear(ship);
  if (dropped) world.pickups.push({ id: world.nextId++, kind: dropped, x: ship.x, y: ship.y, life: 12 });
  const kick = world.random() * Math.PI * 2;
  Object.assign(ship, { pilot: true, pilotTime: PILOT_REBUILD, shield: PILOT_GRACE, vx: ship.vx * 0.3 + Math.cos(kick) * 60, vy: ship.vy * 0.3 + Math.sin(kick) * 60 });
  callout(world, ship.x, ship.y - 36, "EJECT!", PLAYERS[ship.id].color, 0.8);
  world.events.push({ type: "eject", player: ship.id });
}

// Bounty Hunter: wrecking the gold ship hands the bounty to the attacker, or to a random rival otherwise.
export function transferBounty(world: World, target: Ship, attacker: number) {
  if (world.chaos !== "bounty" || world.bounty !== target.id) return;
  const thief = world.ships[attacker];
  const rivals = world.ships.filter(s => s.alive && s.id !== target.id);
  const next = thief && thief.id !== target.id && thief.alive ? thief : rivals[Math.floor(world.random() * rivals.length)] ?? null;
  world.bounty = next?.id ?? null; world.bountyTimer = 0;
  if (next) {
    world.banner = { text: `${world.names[next.id]} HAS THE BOUNTY`, color: "#ffd24a", life: 1.6, maxLife: 1.6 };
    callout(world, next.x, next.y - 44, "BOUNTY!", "#ffd24a", 1);
    world.events.push({ type: "bounty", player: next.id });
  }
}

// Practice: a hit flashes and calls out, with a moment of protection so one burst doesn't spam it. Nothing is lost.
function practiceHit(world: World, target: Ship, attacker: number) {
  target.shield = 0.6;
  burst(world, target.x, target.y, PLAYERS[attacker]?.color ?? "#ffffff", 14, 180);
  ring(world, target.x, target.y, "#ffffff", 20, 120, 0.3, 3);
  callout(world, target.x, target.y - 40, "HIT!", PLAYERS[attacker]?.color ?? "#ffffff", 0.7);
  world.events.push({ type: "block", player: target.id });
}

export function destroyShip(world: World, target: Ship, attacker: number) {
  if (!target.alive || world.roundOver) return;
  // Practice: black holes, beams and the like bounce you back to a spawn point instead.
  if (world.practice) {
    const spawn = getArena(world.mapId).spawns[target.id % 4];
    burst(world, target.x, target.y, PLAYERS[target.id].color, 18, 200);
    Object.assign(target, { x: spawn.x, y: spawn.y, vx: 0, vy: 0, shield: 1.4, dashTime: 0 });
    ring(world, spawn.x, spawn.y, PLAYERS[target.id].color, 40, -90, 0.35, 3);
    callout(world, spawn.x, spawn.y - 40, "RESPAWN", PLAYERS[target.id].color, 0.8);
    return;
  }
  transferBounty(world, target, attacker);
  if (target.pilot) {
    burst(world, target.x, target.y, PLAYERS[target.id].color, 18, 200);
    burst(world, target.x, target.y, "#ffffff", 8, 120);
    ring(world, target.x, target.y, "#ffffff", 6, 120, 0.3, 2);
    shake(world, 3);
  } else {
    wreck(world, target);
    world.pilots.push({ x: target.x, y: target.y, vx: target.vx * 0.3, vy: target.vy * 0.3 - 30, life: 1.3, color: PLAYERS[target.id].color });
  }
  clearGear(target);
  Object.assign(target, { alive: false, pilot: false });
  const scorer = world.ships[attacker];
  if (scorer && attacker !== target.id) {
    scorer.score++;
    callout(world, target.x, target.y - 30, "+1", PLAYERS[attacker].color, 0.9);
  }
  world.events.push({ type: "hit", player: attacker });
  passJuggernaut(world, target, attacker);
}
