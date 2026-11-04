import type { Box, V3 } from "./vec";

// Big box rooms. The room spans 0..size on each axis with y up: a solid deck below, glass walls and ceiling with space outside.
export type MapId3 = "hangar" | "horizon" | "crates" | "towers";
export type Hole3 = { c: V3; core: number; reach: number };
export type MapDef3 = {
  id: MapId3; name: string; description: string;
  size: V3;
  // Solid cover, and crates that break after CRATE_HP hits and rebuild later.
  blocks: Box[]; crates: Box[]; hole?: Hole3;
  // Six spawn points (one per seat) and the spots pickups appear on.
  spawns: V3[]; pickupSpots: V3[];
  // Colors: the accent, the deck, and the blocks. city: draw the blocks as lit skyscrapers.
  accent: string; floor: string; block: string; city?: boolean;
  // How many pickups can be out at once (default MAX_PICKUPS).
  maxPickups?: number;
};

const box = (x: number, y: number, z: number, w: number, h = w, d = w): Box => ({ c: [x, y, z], s: [w, h, d] });

const HANGAR: MapDef3 = {
  id: "hangar", name: "HANGAR", description: "Open room, floating blocks. Pure dogfight.",
  size: [1600, 800, 1600], accent: "#c4f56b", floor: "#2b3170", block: "#8f9cf0",
  blocks: [
    box(800, 400, 800, 230),
    box(430, 560, 800, 110, 110, 420), box(1170, 240, 800, 110, 110, 420),
    box(800, 240, 430, 420, 110, 110), box(800, 560, 1170, 420, 110, 110),
    box(300, 400, 560, 90, 800, 90), box(1300, 400, 1040, 90, 800, 90),
    box(300, 190, 1300, 150), box(1300, 610, 300, 150),
  ],
  crates: [],
  spawns: [[140, 160, 140], [1460, 160, 1460], [1460, 640, 140], [140, 640, 1460], [800, 400, 110], [800, 400, 1490]],
  pickupSpots: [[560, 400, 560], [1040, 400, 1040], [560, 400, 1040], [1040, 400, 560], [800, 690, 800], [800, 110, 800], [190, 400, 800], [1410, 400, 800]],
};

const HORIZON: MapDef3 = {
  id: "horizon", name: "EVENT HORIZON", description: "A black hole in the middle pulls everything in. Don't touch the core.",
  size: [1600, 900, 1600], accent: "#b388ff", floor: "#2a2463", block: "#b9a6ff",
  hole: { c: [800, 450, 800], core: 70, reach: 640 },
  blocks: [
    box(260, 450, 260, 130), box(1340, 450, 260, 130), box(260, 450, 1340, 130), box(1340, 450, 1340, 130),
    box(800, 120, 160, 360, 70, 120), box(800, 780, 1440, 360, 70, 120), box(160, 780, 800, 120, 70, 360), box(1440, 120, 800, 120, 70, 360),
  ],
  crates: [],
  spawns: [[150, 170, 150], [1450, 170, 1450], [1450, 730, 150], [150, 730, 1450], [800, 450, 90], [800, 450, 1510]],
  pickupSpots: [[800, 450, 330], [800, 450, 1270], [330, 450, 800], [1270, 450, 800], [800, 820, 800], [800, 80, 800], [430, 250, 430], [1170, 650, 1170]],
};

// A 3D checkerboard of crates: shoot your way through or fly the lanes.
const lattice: Box[] = [];
const steps = [320, 560, 800, 1040, 1280];
steps.forEach((x, i) => steps.forEach((z, j) => [250, 550].forEach((y, k) => { if ((i + j + k) % 2 === 0) lattice.push(box(x, y, z, 120)); })));
const CRATES: MapDef3 = {
  id: "crates", name: "CRATE MAZE", description: "A grid of crates. Two hits break one; they rebuild after 15 seconds.",
  size: [1600, 800, 1600], accent: "#ffb36b", floor: "#33295e", block: "#8f9cf0",
  blocks: [box(800, 70, 800, 200, 140, 200), box(800, 730, 800, 200, 140, 200)],
  crates: lattice,
  spawns: [[120, 160, 120], [1480, 160, 1480], [1480, 640, 120], [120, 640, 1480], [800, 400, 100], [800, 400, 1500]],
  pickupSpots: [[560, 250, 320], [1040, 550, 1040], [320, 250, 560], [1280, 250, 1040], [800, 400, 800], [560, 400, 1040], [1040, 400, 560], [800, 400, 200]],
};

// Tower City, the huge map for 5–6 planes: twice as wide, a city of skyscrapers with bridges and streets below
// and a tall open sky above. Picked automatically with 5 or 6 planes, open to smaller games too.
const city: Box[] = [];
const avenues = [700, 1150, 1600, 2050, 2500];
let seed = 11;
const roll = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const heights: number[][] = avenues.map(() => avenues.map(() => 0));
avenues.forEach((x, i) => avenues.forEach((z, j) => {
  // The middle block is an open plaza.
  if (i === 2 && j === 2) return;
  const h = Math.round(380 + roll() * 760), w = Math.round(170 + roll() * 90), d = Math.round(170 + roll() * 90);
  heights[i][j] = h;
  city.push(box(x, h / 2, z, w, h, d));
}));
// Sky bridges between some neighbours, below the shorter tower's roof.
for (const [i, j, di, dj] of [[0, 0, 1, 0], [1, 3, 0, 1], [3, 1, 1, 0], [4, 3, 0, 1], [0, 4, 1, 0], [3, 4, 1, 0], [1, 0, 0, 1]] as const) {
  const a = heights[i][j], b = heights[i + di][j + dj];
  if (!a || !b) continue;
  const y = Math.round(Math.min(a, b) * 0.62), x = (avenues[i] + avenues[i + di]) / 2, z = (avenues[j] + avenues[j + dj]) / 2;
  city.push(di ? box(x, y, z, 300, 36, 70) : box(x, y, z, 70, 36, 300));
}
const TOWERS: MapDef3 = {
  id: "towers", name: "TOWER CITY", description: "Huge map for 5–6 planes: skyscrapers, bridges and a big open sky.",
  size: [3200, 1800, 3200], accent: "#75dcec", floor: "#262c5e", block: "#9aa6f2", city: true, maxPickups: 6,
  blocks: city, crates: [],
  spawns: [[300, 1350, 300], [2900, 1350, 2900], [2900, 1350, 300], [300, 1350, 2900], [1600, 1350, 200], [1600, 1350, 3000]],
  pickupSpots: [[1600, 1300, 1600], [1000, 1500, 1000], [2200, 1500, 2200], [1000, 1500, 2200], [2200, 1500, 1000], [925, 140, 1600], [2275, 140, 1600], [1600, 140, 925], [1600, 140, 2275], [1600, 600, 1600]],
};

export const MAPS_3D: MapDef3[] = [HANGAR, HORIZON, CRATES, TOWERS];
// With this many planes the match moves to the huge map.
export const BIG_MAP_3D: MapId3 = "towers", BIG_MAP_PLANES = 5;
export const getMap3 = (id: MapId3) => MAPS_3D.find(map => map.id === id) ?? HANGAR;
export const isMap3 = (id: unknown): id is MapId3 => MAPS_3D.some(map => map.id === id);
