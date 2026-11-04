import { arenaSize, CRATE_HP, getArena, spawnAngle, updateArena } from "./arena";
import { emptyInput, MAX_PLAYERS, PLAYERS, seededRandom, WIN_SCORE } from "./config";
import { updateEffects } from "./effects";
import { survivorBonus, updateChaos } from "./chaos";
import { updateHazards } from "./hazards";
import { updateGlue } from "./glue";
import { maxPickups, PICKUP_INTERVAL, SHIELD_DURATION, spawnPickup, updatePowerups } from "./powerups";
import { updateProjectiles } from "./projectiles";
import { collideShips, createShip, updateShip } from "./ships";
import type { ChaosMode, GameMode, Input, MapId, ShipClass, Steering, World } from "./types";
import { createBall, startingJuggernaut, teamOf, updateBall } from "./modes";
import { updateJousters, updateMines, updateMissiles } from "./weapons";

// House rules chosen before a match. names labels each ship in banners and over the hull.
// contenders: a sudden-death round, where only these ships fly and the rest watch.
export type RoundOptions = { powerups?: boolean; startShield?: boolean; fixedSpawns?: boolean; chaos?: ChaosMode; classes?: ShipClass[]; names?: string[]; speed?: number; steering?: Steering; steroids?: boolean; contenders?: number[]; practice?: boolean };

// Start a round. Scores carry over between rounds; spawn corners are shuffled unless spawns are fixed.
export function createWorld(count: number, seed = Date.now(), mapId: MapId = "switchyard", mode: GameMode = "ship", scores: number[] = [], round = 1, options: RoundOptions = {}): World {
  const { powerups = true, startShield = false, fixedSpawns = false, chaos = "none", classes = [], names = [], speed = 1, steering = "one", steroids = false, contenders, practice = false } = options;
  // Soccer always plays in the Stadium, and twists that eliminate or crown a ship don't fit it (or the Juggernaut).
  if (mode === "soccer") mapId = "stadium";
  const twist: ChaosMode = (mode === "soccer" && (chaos === "bounty" || chaos === "rain")) || (mode === "juggernaut" && chaos === "bounty") ? "none" : chaos;
  const definition = getArena(mapId), total = Math.max(2, Math.min(MAX_PLAYERS, count));
  const world: World = {
    mapId, mode, ...arenaSize(definition), steering, steroids, contenders: contenders ?? null, practice,
    names: Array.from({ length: total }, (_, id) => names[id] ?? PLAYERS[id].name), timeScale: speed,
    ships: [], bullets: [], particles: [], pilots: [], arena: { phase: 0, timer: 0, warning: false, waiting: false },
    elapsed: 0, round, roundOver: false, survivor: null, nextId: 1, events: [], random: seededRandom(seed),
    pickups: [], pickupTimer: PICKUP_INTERVAL, powerups, mines: [], blasts: [], missiles: [], inks: [], globs: [], puddles: [], reversed: false, reverseTime: 0,
    crates: (definition.crates ?? []).map(r => ({ ...r, hp: CRATE_HP, regen: 0 })), bumperFlash: (definition.bumpers ?? []).map(() => 0),
    chaos: twist, bounty: null, bountyTimer: 0, zone: 0, meteors: [], meteorTimer: 3,
    juggernaut: null, ball: mode === "soccer" ? createBall() : null, goal: null,
    rings: [], callouts: [], ghosts: [], banner: null, shake: 0,
  };
  // Up to four ships shuffle the four corners; five or six also use the top and bottom middle.
  const corners = Array.from({ length: Math.max(4, total) }, (_, i) => i);
  if (!fixedSpawns) for (let i = corners.length - 1; i > 0; i--) { const j = Math.floor(world.random() * (i + 1)); [corners[i], corners[j]] = [corners[j], corners[i]]; }
  // Soccer teams line up on their own half: a lone ship takes the middle, two take top and bottom, three take all three.
  const team = (id: number) => Array.from({ length: total }, (_, ship) => ship).filter(ship => teamOf(ship) === teamOf(id));
  const soccerSlot = (id: number) => {
    const side = teamOf(id), mates = team(id), place = mates.indexOf(id);
    if (mates.length === 1) return 4 + side;
    if (mates.length === 3) return [side, 4 + side, 2 + side][place];
    return side + 2 * ((place + (fixedSpawns ? 0 : corners[0])) % 2);
  };
  world.ships = Array.from({ length: total }, (_, id) => {
    const point = definition.spawns[mode === "soccer" ? soccerSlot(id) : corners[id]];
    return Object.assign(createShip(id, point.x, point.y, spawnAngle(world, point), classes[id] ?? "classic"), { score: scores[id] ?? 0, forceField: startShield ? SHIELD_DURATION : 0 });
  });
  // Sudden death: everyone but the contenders sits this round out.
  if (contenders) for (const s of world.ships) if (!contenders.includes(s.id)) s.alive = false;
  if (powerups) for (let i = 0; i < maxPickups(world); i++) spawnPickup(world, undefined, true);
  if (twist === "bounty") { const flying = world.ships.filter(s => s.alive); world.bounty = flying[Math.floor(world.random() * flying.length)].id; }
  if (mode === "juggernaut") startingJuggernaut(world);
  world.rings = [];
  return world;
}
export function stepWorld(world: World, inputs: Input[], dt: number) {
  world.events = [];
  updateEffects(world, dt);
  world.elapsed += dt;
  for (const s of world.ships) updateShip(world, s, inputs[s.id] ?? emptyInput(), dt);
  updateHazards(world, dt);
  updateChaos(world, dt);
  updateJousters(world);
  collideShips(world);
  updateBall(world, dt);
  updateArena(world, dt);
  updatePowerups(world, dt);
  updateProjectiles(world, dt);
  updateMissiles(world, dt);
  updateMines(world, dt);
  updateGlue(world, dt);
  checkRoundOver(world);
}

// The round ends as soon as one ship (or none) is left.
export function checkRoundOver(world: World) {
  // Soccer rounds end on a goal (see updateBall), never by elimination.
  if (world.roundOver || world.mode === "soccer" || world.practice) return;
  const alive = world.ships.filter(s => s.alive);
  if (alive.length > 1) return;
  world.roundOver = true;
  world.survivor = alive[0]?.id ?? null;
  survivorBonus(world);
  const survivor = alive[0];
  world.banner = survivor
    ? { text: `${world.names[survivor.id]} SURVIVES`, color: PLAYERS[survivor.id].color, life: 2.2, maxLife: 2.2 }
    : { text: "NO SURVIVORS", color: "#ffffff", life: 2.2, maxLife: 2.2 };
  world.events.push({ type: "round", player: world.survivor ?? undefined });
}

// A match is won by the single leader at or past the target. A tie at the top means overtime.
// With teams (Soccer), teammates share a score and the winner is the team's first ship.
export function matchWinner(scores: number[], target = WIN_SCORE, teams?: number[]): number | null {
  const sides = teams ? [...new Set(teams)].map(team => ({ ship: teams.indexOf(team), score: Math.max(...scores.filter((_, i) => teams[i] === team)) })) : scores.map((score, ship) => ({ ship, score }));
  const best = Math.max(...sides.map(side => side.score));
  if (best < target) return null;
  const leaders = sides.filter(side => side.score === best);
  return leaders.length === 1 ? leaders[0].ship : null;
}
export const isOvertime = (scores: number[], target = WIN_SCORE, teams?: number[]) => Math.max(...scores) >= target && matchWinner(scores, target, teams) === null;

// After a round: the match winner, if there is one. A tie at the line goes to sudden death between the tied ships,
// where (unless someone pulls ahead on points) the last contender flying wins. No survivor means another sudden death.
// Soccer can't tie at the line (a goal ends the round), so it never needs sudden death.
export function matchResult(scores: number[], target: number, teams: number[] | undefined, contenders: number[] | null, survivor: number | null): { winner: number | null; suddenDeath: number[] | null } {
  const leader = matchWinner(scores, target, teams);
  if (leader !== null) return { winner: leader, suddenDeath: null };
  if (contenders && survivor !== null && contenders.includes(survivor)) return { winner: survivor, suddenDeath: null };
  const best = Math.max(...scores);
  if (teams || best < target) return { winner: null, suddenDeath: null };
  return { winner: null, suddenDeath: scores.flatMap((score, ship) => score === best ? [ship] : []) };
}
