import { SHIP_RADIUS, WORLD_H, WORLD_W } from "./config";
import { burst, ring } from "./effects";
import { circleRect } from "./geometry";
import type { MapId, Rect, Vec, World } from "./types";

export type Hole = Vec & { core: number; reach: number };
export type Bumper = Vec & { radius: number };
export type Spinner = Vec & { length: number; width: number; speed: number; phase: number };
// Portals drift on looping paths; each pair links two ends.
export type PortalPath = Vec & { rx: number; ry: number; sx: number; sy: number; phase: number };
export type PortalPair = { a: PortalPath; b: PortalPath; color: string };
// Security beams: group 0 and group 1 take turns being live, with a flicker warning before switching.
export type Beam = { id: string; a: Vec; b: Vec; group: 0 | 1 };
export type BeamGrid = { period: number; warning: number; beams: Beam[] };
export type ArenaDefinition = {
  id: MapId; name: string; sector: string; description: string; accent: string;
  // Shown in the HUD for maps without gates.
  status?: string;
  interval: number; warningTime: number; walls: Rect[]; gatePhases: Rect[][];
  spawns: Vec[]; pickupSpots: Vec[];
  // Size in world units (default 1200×720) and how many pickups can be out at once (default 3).
  width?: number; height?: number; maxPickups?: number;
  wrap?: boolean; holes?: Hole[]; bumpers?: Bumper[]; spinners?: Spinner[]; crates?: Rect[]; portals?: PortalPair[]; grid?: BeamGrid;
};
export const PORTAL_RADIUS = 26;

const GRID_BEAMS: Beam[] = [
  { id: "v-l-top", a: { x: 420, y: 110 }, b: { x: 420, y: 330 }, group: 0 }, { id: "v-l-bottom", a: { x: 420, y: 390 }, b: { x: 420, y: 610 }, group: 0 },
  { id: "v-r-top", a: { x: 780, y: 110 }, b: { x: 780, y: 330 }, group: 0 }, { id: "v-r-bottom", a: { x: 780, y: 390 }, b: { x: 780, y: 610 }, group: 0 },
  { id: "h-t-left", a: { x: 150, y: 250 }, b: { x: 390, y: 250 }, group: 1 }, { id: "h-t-mid", a: { x: 450, y: 250 }, b: { x: 750, y: 250 }, group: 1 }, { id: "h-t-right", a: { x: 810, y: 250 }, b: { x: 1050, y: 250 }, group: 1 },
  { id: "h-b-left", a: { x: 150, y: 470 }, b: { x: 390, y: 470 }, group: 1 }, { id: "h-b-mid", a: { x: 450, y: 470 }, b: { x: 750, y: 470 }, group: 1 }, { id: "h-b-right", a: { x: 810, y: 470 }, b: { x: 1050, y: 470 }, group: 1 },
];
export const CRATE_HP = 2;
export const CRATE_REGEN = 15;

export const ARENA: ArenaDefinition = {
  id: "switchyard", sector: "01", accent: "#c4f56b",
  description: "Shifting gates. New routes every ten seconds.",
  pickupSpots: [{ x: 380, y: 360 }, { x: 820, y: 360 }, { x: 600, y: 155 }, { x: 600, y: 565 }, { x: 320, y: 450 }, { x: 880, y: 270 }],
  name: "SWITCHYARD",
  interval: 10,
  warningTime: 2,
  walls: [
    { id: "nw", x: 350, y: 185, w: 150, h: 32 },
    { id: "ne", x: 700, y: 185, w: 150, h: 32 },
    { id: "sw", x: 350, y: 503, w: 150, h: 32 },
    { id: "se", x: 700, y: 503, w: 150, h: 32 },
    { id: "w", x: 230, y: 310, w: 32, h: 100 },
    { id: "e", x: 938, y: 310, w: 32, h: 100 },
  ],
  gatePhases: [
    [{ id: "gate-n", x: 582, y: 240, w: 36, h: 85 }, { id: "gate-s", x: 582, y: 395, w: 36, h: 85 }],
    [{ id: "gate-w", x: 480, y: 342, w: 85, h: 36 }, { id: "gate-e", x: 635, y: 342, w: 85, h: 36 }],
  ],
  spawns: [
    { x: 145, y: 150 }, { x: 1055, y: 570 }, { x: 1055, y: 150 }, { x: 145, y: 570 },
    { x: 600, y: 105 }, { x: 600, y: 615 }, { x: 115, y: 360 }, { x: 1085, y: 360 },
  ],
};

export const ARENAS: ArenaDefinition[] = [ARENA, {
  id: "crossfire", name: "CROSSFIRE", sector: "02", accent: "#ff987d",
  description: "Four bunkers. Long lanes. Nowhere to stay still.",
  interval: 12, warningTime: 2, spawns: ARENA.spawns,
  walls: [
    { id: "nw-top", x: 330, y: 200, w: 155, h: 32 }, { id: "nw-side", x: 330, y: 200, w: 32, h: 105 },
    { id: "ne-top", x: 715, y: 200, w: 155, h: 32 }, { id: "ne-side", x: 838, y: 200, w: 32, h: 105 },
    { id: "sw-bottom", x: 330, y: 488, w: 155, h: 32 }, { id: "sw-side", x: 330, y: 415, w: 32, h: 105 },
    { id: "se-bottom", x: 715, y: 488, w: 155, h: 32 }, { id: "se-side", x: 838, y: 415, w: 32, h: 105 },
  ],
  gatePhases: [
    [{ id: "cross-n", x: 580, y: 215, w: 40, h: 90 }, { id: "cross-s", x: 580, y: 415, w: 40, h: 90 }],
    [{ id: "cross-w", x: 420, y: 340, w: 100, h: 40 }, { id: "cross-e", x: 680, y: 340, w: 100, h: 40 }],
  ],
  pickupSpots: [{ x: 455, y: 275 }, { x: 745, y: 445 }, { x: 455, y: 445 }, { x: 745, y: 275 }, { x: 600, y: 155 }, { x: 600, y: 565 }],
}, {
  id: "orbit", name: "ORBIT", sector: "03", accent: "#75dcec",
  description: "Race around the core. Cut through the outer ring.",
  interval: 9, warningTime: 2, spawns: ARENA.spawns,
  walls: [
    { id: "core", x: 520, y: 290, w: 160, h: 140 },
    { id: "ring-n", x: 450, y: 190, w: 300, h: 30 },
    { id: "ring-s", x: 450, y: 500, w: 300, h: 30 },
    { id: "ring-w", x: 350, y: 285, w: 30, h: 150 },
    { id: "ring-e", x: 820, y: 285, w: 30, h: 150 },
  ],
  gatePhases: [
    [{ id: "orbit-nw", x: 350, y: 190, w: 100, h: 30 }, { id: "orbit-se", x: 750, y: 500, w: 100, h: 30 }],
    [{ id: "orbit-ne", x: 750, y: 190, w: 100, h: 30 }, { id: "orbit-sw", x: 350, y: 500, w: 100, h: 30 }],
  ],
  pickupSpots: [{ x: 440, y: 360 }, { x: 760, y: 360 }, { x: 600, y: 255 }, { x: 600, y: 465 }, { x: 285, y: 220 }, { x: 915, y: 500 }],
}, {
  id: "horizon", name: "EVENT HORIZON", sector: "04", accent: "#b388ff",
  description: "A black hole bends every bullet. Don’t touch the middle.",
  status: "SINGULARITY ACTIVE · STAY OUT OF THE CORE",
  interval: 0, warningTime: 0, spawns: ARENA.spawns, gatePhases: [[]],
  holes: [{ x: 600, y: 360, core: 34, reach: 320 }],
  walls: [
    { id: "h-nw", x: 250, y: 140, w: 110, h: 28 }, { id: "h-ne", x: 840, y: 140, w: 110, h: 28 },
    { id: "h-sw", x: 250, y: 552, w: 110, h: 28 }, { id: "h-se", x: 840, y: 552, w: 110, h: 28 },
    { id: "h-w", x: 190, y: 300, w: 28, h: 120 }, { id: "h-e", x: 982, y: 300, w: 28, h: 120 },
  ],
  pickupSpots: [{ x: 380, y: 360 }, { x: 820, y: 360 }, { x: 600, y: 160 }, { x: 600, y: 560 }, { x: 260, y: 250 }, { x: 940, y: 470 }],
}, {
  id: "wraparound", name: "WRAPAROUND", sector: "05", accent: "#5ff0c0",
  description: "No outer walls. Fly off one side, come back on the other.",
  status: "EDGES WRAP AROUND · WATCH YOUR BACK",
  interval: 0, warningTime: 0, spawns: ARENA.spawns, gatePhases: [[]], wrap: true,
  walls: [
    { id: "w-cross-v", x: 585, y: 250, w: 30, h: 220 }, { id: "w-cross-h", x: 490, y: 345, w: 220, h: 30 },
    { id: "w-nw", x: 250, y: 180, w: 30, h: 120 }, { id: "w-ne", x: 920, y: 180, w: 30, h: 120 },
    { id: "w-sw", x: 250, y: 420, w: 30, h: 120 }, { id: "w-se", x: 920, y: 420, w: 30, h: 120 },
  ],
  pickupSpots: [{ x: 600, y: 110 }, { x: 600, y: 610 }, { x: 120, y: 110 }, { x: 1080, y: 610 }, { x: 420, y: 360 }, { x: 780, y: 360 }],
}, {
  id: "crates", name: "CRATE MAZE", sector: "06", accent: "#ffc857",
  description: "Shoot through a maze of crates before it rebuilds.",
  status: "CRATES BREAK · REBUILD AFTER 15s",
  interval: 0, warningTime: 0, spawns: ARENA.spawns, gatePhases: [[]], walls: [],
  crates: [300, 380, 460, 540, 660, 740, 820, 900].flatMap(x => [180, 260, 460, 540].map(y => ({ x, y })))
    .filter(({ x, y }) => !["380,260", "820,460", "460,540", "740,180", "300,460", "900,260"].includes(`${x},${y}`))
    .map(({ x, y }) => ({ id: `crate-${x}-${y}`, x: x - 25, y: y - 25, w: 50, h: 50 })),
  pickupSpots: [{ x: 600, y: 360 }, { x: 600, y: 190 }, { x: 600, y: 530 }, { x: 360, y: 360 }, { x: 840, y: 360 }, { x: 380, y: 260 }],
}, {
  id: "turnstile", name: "TURNSTILE", sector: "07", accent: "#ff6fae",
  description: "Spinning bars and pinball bumpers fling you around.",
  status: "TURNSTILE SPINNING · BUMPERS LIVE",
  interval: 0, warningTime: 0, spawns: ARENA.spawns, gatePhases: [[]], walls: [],
  spinners: [{ x: 600, y: 360, length: 190, width: 12, speed: 0.9, phase: 0 }, { x: 600, y: 360, length: 190, width: 12, speed: 0.9, phase: Math.PI / 2 }],
  bumpers: [{ x: 300, y: 180, radius: 34 }, { x: 900, y: 180, radius: 34 }, { x: 300, y: 540, radius: 34 }, { x: 900, y: 540, radius: 34 }],
  pickupSpots: [{ x: 600, y: 70 }, { x: 600, y: 650 }, { x: 170, y: 360 }, { x: 1030, y: 360 }, { x: 450, y: 110 }, { x: 750, y: 610 }],
}, {
  id: "warpzone", name: "WARP ZONE", sector: "08", accent: "#4dd6ff",
  description: "Drifting portal pairs. Fly into one, burst out of its twin.",
  status: "PORTALS DRIFTING · FLY THROUGH TO WARP",
  interval: 0, warningTime: 0, spawns: ARENA.spawns, gatePhases: [[]],
  walls: [
    { id: "wz-n", x: 560, y: 150, w: 80, h: 30 }, { id: "wz-s", x: 560, y: 540, w: 80, h: 30 },
    { id: "wz-w", x: 200, y: 330, w: 40, h: 60 }, { id: "wz-e", x: 960, y: 330, w: 40, h: 60 },
  ],
  portals: [
    { color: "#4dd6ff", a: { x: 380, y: 360, rx: 90, ry: 170, sx: 0.5, sy: 0.35, phase: 0 }, b: { x: 820, y: 360, rx: 90, ry: 170, sx: 0.45, sy: 0.4, phase: 2 } },
    { color: "#ff6fd8", a: { x: 600, y: 250, rx: 140, ry: 40, sx: 0.6, sy: 0.5, phase: 1 }, b: { x: 600, y: 470, rx: 140, ry: 40, sx: 0.55, sy: 0.45, phase: 3 } },
  ],
  pickupSpots: [{ x: 600, y: 360 }, { x: 300, y: 160 }, { x: 900, y: 560 }, { x: 300, y: 560 }, { x: 900, y: 160 }, { x: 600, y: 90 }],
}, {
  id: "lasergrid", name: "LASER GRID", sector: "09", accent: "#ff4d6d",
  description: "Security beams switch every few seconds. Don’t touch the red.",
  status: "SECURITY GRID CYCLING · BEAMS ARE LETHAL",
  interval: 0, warningTime: 0, spawns: ARENA.spawns, gatePhases: [[]],
  grid: { period: 4, warning: 1.2, beams: GRID_BEAMS },
  // Emitter posts sit at both ends of every beam.
  walls: GRID_BEAMS.flatMap(beam => [beam.a, beam.b]).map((p, i) => ({ id: `post-${i}`, x: p.x - 8, y: p.y - 8, w: 16, h: 16 })),
  pickupSpots: [{ x: 600, y: 360 }, { x: 600, y: 140 }, { x: 600, y: 580 }, { x: 230, y: 360 }, { x: 970, y: 360 }, { x: 900, y: 360 }],
}, {
  // Half as big again in each direction, for five or six pilots. Picked automatically at 5+.
  id: "bigbang", name: "BIG BANG", sector: "10", accent: "#ffb36b", width: 1800, height: 1080, maxPickups: 5,
  description: "A huge arena for five or six pilots. Bunkers, pillars and a gated core.",
  interval: 10, warningTime: 2,
  walls: [
    { id: "bb-ring-n", x: 750, y: 380, w: 300, h: 30 }, { id: "bb-ring-s", x: 750, y: 670, w: 300, h: 30 },
    { id: "bb-ring-w", x: 700, y: 465, w: 30, h: 150 }, { id: "bb-ring-e", x: 1070, y: 465, w: 30, h: 150 },
    { id: "bb-core", x: 860, y: 500, w: 80, h: 80 },
    { id: "bb-nw-top", x: 380, y: 260, w: 200, h: 32 }, { id: "bb-nw-side", x: 380, y: 260, w: 32, h: 140 },
    { id: "bb-ne-top", x: 1220, y: 260, w: 200, h: 32 }, { id: "bb-ne-side", x: 1388, y: 260, w: 32, h: 140 },
    { id: "bb-sw-bottom", x: 380, y: 788, w: 200, h: 32 }, { id: "bb-sw-side", x: 380, y: 680, w: 32, h: 140 },
    { id: "bb-se-bottom", x: 1220, y: 788, w: 200, h: 32 }, { id: "bb-se-side", x: 1388, y: 680, w: 32, h: 140 },
    { id: "bb-pillar-w", x: 520, y: 480, w: 32, h: 120 }, { id: "bb-pillar-e", x: 1248, y: 480, w: 32, h: 120 },
  ],
  gatePhases: [
    [{ id: "bb-gate-nw", x: 700, y: 380, w: 50, h: 30 }, { id: "bb-gate-se", x: 1050, y: 670, w: 50, h: 30 }],
    [{ id: "bb-gate-ne", x: 1050, y: 380, w: 50, h: 30 }, { id: "bb-gate-sw", x: 700, y: 670, w: 50, h: 30 }],
  ],
  spawns: [
    { x: 200, y: 200 }, { x: 1600, y: 880 }, { x: 1600, y: 200 }, { x: 200, y: 880 },
    { x: 900, y: 140 }, { x: 900, y: 940 }, { x: 140, y: 540 }, { x: 1660, y: 540 },
  ],
  pickupSpots: [
    { x: 900, y: 300 }, { x: 900, y: 780 }, { x: 610, y: 540 }, { x: 1190, y: 540 }, { x: 790, y: 540 },
    { x: 480, y: 360 }, { x: 1320, y: 360 }, { x: 480, y: 720 }, { x: 1320, y: 720 },
  ],
}];

// Space Soccer's pitch. Not in the arena picker: Soccer always plays here.
// The goal mouths are gaps in the left and right edges, framed by posts.
export const GOAL_TOP = 270, GOAL_BOTTOM = 450, GOAL_DEPTH = 34;
export const STADIUM: ArenaDefinition = {
  id: "stadium", name: "STADIUM", sector: "SC", accent: "#7dff9a",
  description: "Two goals, one ball. Ram it, shoot it, blast it in.",
  status: "SPACE SOCCER", interval: 10, warningTime: 2, gatePhases: [[]],
  walls: [
    { id: "post-lt", x: 0, y: GOAL_TOP - 22, w: GOAL_DEPTH, h: 22 }, { id: "post-lb", x: 0, y: GOAL_BOTTOM, w: GOAL_DEPTH, h: 22 },
    { id: "post-rt", x: 1200 - GOAL_DEPTH, y: GOAL_TOP - 22, w: GOAL_DEPTH, h: 22 }, { id: "post-rb", x: 1200 - GOAL_DEPTH, y: GOAL_BOTTOM, w: GOAL_DEPTH, h: 22 },
  ],
  // Left team (even ships) on the left, right team (odd ships) on the right; a lone ship takes the middle slot.
  spawns: [{ x: 250, y: 220 }, { x: 950, y: 220 }, { x: 250, y: 500 }, { x: 950, y: 500 }, { x: 250, y: 360 }, { x: 950, y: 360 }],
  pickupSpots: [{ x: 600, y: 120 }, { x: 600, y: 600 }, { x: 410, y: 360 }, { x: 790, y: 360 }, { x: 330, y: 115 }, { x: 870, y: 605 }],
};

export function getArena(id: MapId): ArenaDefinition { return id === "stadium" ? STADIUM : ARENAS.find(a => a.id === id) ?? ARENA; }
export const arenaSize = (definition: ArenaDefinition) => ({ width: definition.width ?? WORLD_W, height: definition.height ?? WORLD_H });
// Five or six pilots always fly the big map (Soccer keeps its Stadium).
export const BIG_MAP: MapId = "bigbang", BIG_MAP_PLAYERS = 5;
export const hasGates = (definition: ArenaDefinition) => definition.gatePhases.length > 1;
export function solidWalls(world: World): Rect[] {
  const definition = getArena(world.mapId);
  return [...definition.walls, ...definition.gatePhases[world.arena.phase], ...world.crates.filter(c => c.hp > 0)];
}
export function spinnerSegment(spinner: Spinner, elapsed: number): [Vec, Vec] {
  const angle = spinner.phase + spinner.speed * elapsed, dx = Math.cos(angle) * spinner.length, dy = Math.sin(angle) * spinner.length;
  return [{ x: spinner.x - dx, y: spinner.y - dy }, { x: spinner.x + dx, y: spinner.y + dy }];
}
// Ships spawn facing the middle, except around a black hole where they start on a tangent.
export function spawnAngle(world: World, point: Vec) {
  const toCenter = Math.atan2(world.height / 2 - point.y, world.width / 2 - point.x);
  return getArena(world.mapId).holes?.length ? toCenter + Math.PI / 2 : toCenter;
}
export const wrapCoordinate = (value: number, size: number) => ((value % size) + size) % size;
export const portalPosition = (path: PortalPath, elapsed: number): Vec => ({ x: path.x + path.rx * Math.sin(elapsed * path.sx + path.phase), y: path.y + path.ry * Math.cos(elapsed * path.sy + path.phase) });
// Which beam group is live now, and which one is flickering because it switches on next.
export function gridState(grid: BeamGrid, elapsed: number) {
  const cycle = Math.floor(elapsed / grid.period), live = (cycle % 2) as 0 | 1;
  const warning = elapsed - cycle * grid.period > grid.period - grid.warning ? ((live + 1) % 2) as 0 | 1 : null;
  return { live, warning, beams: grid.beams.filter(b => b.group === live) };
}

function shatter(world: World, crate: World["crates"][number]) {
  crate.hp = 0; crate.regen = CRATE_REGEN;
  const cx = crate.x + crate.w / 2, cy = crate.y + crate.h / 2;
  burst(world, cx, cy, "#ffc857", 16, 200); burst(world, cx, cy, "#8a5a2b", 10, 140);
  world.events.push({ type: "crate" });
}
// Lasers, blasts and jouster blades smash crates outright; bullets chip them.
export function breakCrate(world: World, crate: World["crates"][number]) { if (crate.hp > 0) shatter(world, crate); }
export function damageCrate(world: World, id: string) {
  const crate = world.crates.find(c => c.id === id);
  if (crate && crate.hp > 0 && --crate.hp <= 0) shatter(world, crate);
}

export function updateArena(world: World, dt: number) {
  const definition = getArena(world.mapId), a = world.arena;
  // Broken crates rebuild once nothing is in the way.
  for (const crate of world.crates) {
    if (crate.hp > 0) continue;
    crate.regen -= dt;
    const blocked = world.ships.some(s => s.alive && circleRect(s, SHIP_RADIUS + 6, crate)) || world.mines.some(m => circleRect(m, 12, crate)) || world.pickups.some(p => circleRect(p, 20, crate));
    if (crate.regen <= 0 && !blocked) { crate.hp = CRATE_HP; ring(world, crate.x + crate.w / 2, crate.y + crate.h / 2, "#ffc857", 40, -80, 0.35, 2); }
  }
  if (!hasGates(definition)) return;
  a.timer += dt;
  a.warning = a.timer >= definition.interval - definition.warningTime;
  if (a.timer < definition.interval) return;
  const next = (a.phase + 1) % definition.gatePhases.length;
  // Closing gates wait for ships to clear their footprint.
  if (definition.gatePhases[next].some(r => world.ships.some(s => s.alive && circleRect(s, SHIP_RADIUS + 24, r)))) {
    a.waiting = true; return;
  }
  a.phase = next; a.timer = 0; a.warning = false; a.waiting = false;
  world.bullets = world.bullets.filter(b => !definition.gatePhases[next].some(r => circleRect(b, 4, r)));
  // Mines caught by a closing gate are crushed harmlessly.
  world.mines = world.mines.filter(m => {
    const crushed = definition.gatePhases[next].some(r => circleRect(m, 12, r));
    if (crushed) burst(world, m.x, m.y, "#8b9690", 10, 90);
    return !crushed;
  });
  world.events.push({ type: "gate" });
}
