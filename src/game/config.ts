import type { Action, Input } from "./types";

export const WORLD_W = 1200;
export const WORLD_H = 720;
export const SHIP_RADIUS = 15;
export const WIN_SCORE = 5;
export const FLIGHT_SPEED = 230;
export const TURN_RATE = 5;
// Double-tap MOVE: two presses, the first shorter than TAP_MAX, within DOUBLE_TAP_WINDOW of each other.
export const TAP_MAX = 0.22;
export const DOUBLE_TAP_WINDOW = 0.3;
// Dash burst: 25% stronger than the original 480 (a dash now travels 25% further); DASH_TIME and the (non-existent) cooldown are unchanged.
export const DASH_SPEED = 600;
export const DASH_TIME = 0.13;
// Controller sticks: ignore small drift; STICK DRIVE boost (R2, empties in BOOST_TIME s, refills in BOOST_REFILL s) and close control (L2).
export const STICK_DEADZONE = 0.25, BOOST_SPEED = 1.8, BOOST_TIME = 2, BOOST_REFILL = 3, FINE_SPEED = 0.45;
export const FIXED_STEP = 1 / 60;
export const MAX_SHOTS = 3;
export const RELOAD_TIME = 0.75;
// Game speed house rule: how many seconds of match time pass per real second.
export const GAME_SPEEDS = [0.5, 0.75, 1, 1.5, 2];
// Keys follow ACTIONS: SHOOT, MOVE (turn right), LEFT (turn left). With one-way steering both turn keys turn right.
// P5 and P6 only play with controllers, so they have no keys.
export const PLAYERS = [
  { name: "LIME", color: "#c4f56b", rgb: "196, 245, 107", keys: ["Q", "E", "W"], codes: ["KeyQ", "KeyE", "KeyW"] },
  { name: "CORAL", color: "#ff987d", rgb: "255, 152, 125", keys: ["U", "O", "I"], codes: ["KeyU", "KeyO", "KeyI"] },
  { name: "LILAC", color: "#baa4ff", rgb: "186, 164, 255", keys: ["A", "D", "S"], codes: ["KeyA", "KeyD", "KeyS"] },
  { name: "SKY", color: "#75dcec", rgb: "117, 220, 236", keys: ["J", "L", "K"], codes: ["KeyJ", "KeyL", "KeyK"] },
  { name: "ROSE", color: "#ff7ec8", rgb: "255, 126, 200", keys: [], codes: [] },
  { name: "AZURE", color: "#5b8cff", rgb: "91, 140, 255", keys: [], codes: [] },
] as const;
// Touch and keyboard seat four players (one per corner); controllers seat up to six.
export const TOUCH_PLAYERS = 4, MAX_PLAYERS = 6;
export const ACTIONS: Action[] = ["shoot", "move", "left"];
export const emptyInput = (): Input => ({ shoot: false, move: false, left: false });

export function seededRandom(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}
export const PILOT_RADIUS = 8;
export const PILOT_REBUILD = 6;
export const PILOT_GRACE = 0.5;
export const PILOT_SPEED = 110;
export const PILOT_TURN_RATE = 4.5;
// Steroid Pilots house rule: pilots outrun ships (230) and get up to speed much quicker.
export const PILOT_THRUST = 320, STEROID_PILOT_SPEED = 290, STEROID_PILOT_THRUST = 760;
// Hangar classes: speed and cooldown multipliers, and armor that soaks one non-lethal hit.
export const SHIP_CLASSES = {
  classic: { name: "CLASSIC", speed: 1, cooldown: 1, armor: 0, blurb: "Balanced. No surprises." },
  tank: { name: "TANK", speed: 0.88, cooldown: 1, armor: 1, blurb: "Slower, but armor soaks the first hit." },
  scout: { name: "SCOUT", speed: 1.15, cooldown: 1.35, armor: 0, blurb: "15% faster, slower to reload its guns." },
} as const;
export const ARMOR_PROTECTION = 0.6;
