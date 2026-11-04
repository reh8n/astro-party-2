import { PLAYERS } from "../game/config";
import { POWERUPS } from "../game/powerups";
import type { PowerupKind, WeaponKind } from "../game/types";

// 3D Astro Party: every player flies their own ship in first person from their own iPad or laptop with a PS controller.
// The Mac runs the match (src/server3d) and a big screen shows the whole room from outside.
export const MAX_PLAYERS_3D = 6;
export const COLORS = PLAYERS.map(p => p.color);
export const COLOR_NAMES = PLAYERS.map(p => p.name);
// The game server listens here on the Mac; pages reach it at ws://<same host>:WS_PORT.
export const WS_PORT = 3001;

// Flight, plane style: left stick down noses up, left/right rolls; banking turns you (pull back to turn tighter);
// L1/R1 are a gentle rudder; R2 raises the throttle, L2 lowers it (down to a stop) and it stays where you leave it.
// △ levels the wings and nose; the right stick looks around; the touchpad switches the view.
export const SHIP_RADIUS = 16;
// Bullets, blasts and beams use a bigger radius than walls do: aiming in 3D is harder than on a flat screen.
export const SHIP_HIT_RADIUS = 24;
export const PILOT_RADIUS = 9, PILOT_HIT_RADIUS = 14;
export const MAX_SPEED = 330, START_THROTTLE = 0.55;
export const THROTTLE_UP = 0.85, THROTTLE_DOWN = 1.3;
export const PITCH_RATE = 2.1, ROLL_RATE = 3.2, RUDDER_RATE = 0.9;
// Banked flight turns by itself: this many radians a second at a 90° bank (scaled down when the nose points up or down).
export const BANK_TURN = 1.1;
// △ levelling: how fast the ship swings level, and when it counts as done (radians).
export const LEVEL_RATE = 7, LEVEL_DONE = 0.02;
// Ejected pilots turn (instead of roll) with the left stick.
export const PILOT_YAW_RATE = 1.6;
// Speed on the HUD: full throttle (MAX_SPEED) reads 1200 km/h.
export const KMH = 1200 / 330;
// How fast velocity swings round to follow the nose (per second). Lower drifts more.
export const VELOCITY_FOLLOW = 4.5;
// ○ dashes straight ahead (DASH_SPEED was 860 until 6 October 2026, then +25%; the cooldown is unchanged).
export const DASH_SPEED = 1075, DASH_TIME = 0.16, DASH_COOLDOWN = 1;
export const WALL_BOUNCE = 0.55;
export const STICK_DEADZONE = 0.12;
// Ejected pilots float slowly: R2 pushes, L2 brakes, they turn a little slower and can't shoot.
export const PILOT_SPEED = 125, PILOT_THRUST = 300, PILOT_DRAG = 0.7, PILOT_TURN = 0.75;

// Guns: three rounds that reload one at a time, like the original.
export const MAX_SHOTS = 3, RELOAD_TIME = 0.75, FIRE_COOLDOWN = 0.24;
export const BULLET_SPEED = 1050, BULLET_LIFE = 1.35;
export const CANNON_SPREAD = 0.1;
// Seconds of protection after spawning or rebuilding, and after ejecting.
export const SPAWN_PROTECTION = 1.4, PILOT_GRACE = 0.5, PILOT_REBUILD = 6;
// A forcefield that pops leaves a second of protection.
export const BLOCK_PROTECTION = 1;

// Pickups.
// PICKUP_RADIUS is the pickup's own size; a ship collects one inside PICKUP_GRAB (ship + pickup + 6 = 48 until 6 October
// 2026, now 1.7x that: easier to grab, same models, same count and spawn rate).
export const PICKUP_RADIUS = 26, PICKUP_INTERVAL = 4, PICKUP_LIFE = 24, MAX_PICKUPS = 4, DROPPED_LIFE = 12;
export const PICKUP_GRAB = 82;
// Reverse All flips every stick for this many seconds, then "STICKS RESTORED".
export const REVERSE_DURATION = 5;
export const SPEED_DURATION = 6, SPEED_MULTIPLIER = 1.6, JOUSTER_BOOST = 3, SHIELD_DURATION = 3, TELEPORT_PROTECTION = 0.5, INK_TIME = 4;
export const WEAPON_AMMO: Record<WeaponKind, number> = { laser: 1, mine: 1, scatter: 1, turret: 6, missile: 3, glue: 1 };

// Weapons.
export const LASER_DURATION = 0.2, LASER_RADIUS = 10;
export const MINE_ARM = 0.6, MINE_TRIGGER = 125, MINE_DELAY = 0.45, MINE_BLAST = 190, MINE_LIFE = 30;
export const SCATTER_PELLETS = 36, SCATTER_SPEED = 720, SCATTER_LIFE = 0.8;
export const TURRET_RANGE = 1000, TURRET_SPEED = 1150;
export const MISSILE_LAUNCH = 520, MISSILE_SPEED = 780, MISSILE_ACCELERATION = 1100, MISSILE_TURN = 2.7, MISSILE_LIFE = 4.5, MISSILE_BLAST = 100;
export const GLUE_DECEL = 420, GLUE_RADIUS = 115, GLUE_TIME = 8, GLUE_SLOW = 0.2;
// Jouster blades run along each side of the hull: this far out, from this far behind to this far ahead.
export const BLADE_OUT = 30, BLADE_BACK = 14, BLADE_FRONT = 40;
export const CRATE_HP = 2, CRATE_REGEN = 15;
export const HOLE_SHIP_PULL = 520, HOLE_PILOT_PULL = 300, HOLE_BULLET_PULL = 2100, LASER_BEND = 0.06;

// Computer planes: one difficulty for all of them, picked on the big screen (or by the admin).
export type BotLevel3 = "supereasy" | "easy" | "medium" | "hard";
export const BOT_LEVELS_3D: BotLevel3[] = ["supereasy", "easy", "medium", "hard"];
export const BOT_LEVEL_NAMES: Record<BotLevel3, string> = { supereasy: "SUPER EASY", easy: "EASY", medium: "MEDIUM", hard: "HARD" };
export const isBotLevel = (value: unknown): value is BotLevel3 => BOT_LEVELS_3D.includes(value as BotLevel3);

// Match flow.
export const COUNTDOWN = 3, ROUND_END = 2.4, SCOREBOARD = 6;
export const TARGETS = [3, 5, 7];

// Every pickup kind, in the flat game's order (snapshots send pickups by index into this list).
export const POWERUP_KINDS_3D = Object.keys(POWERUPS) as PowerupKind[];
// What each pickup does in 3D (names and colors match the flat game).
export const POWERUP_TEXT: Record<PowerupKind, string> = {
  laser: "Instant beam straight ahead, through walls. Kills in one hit.",
  mine: "Drops behind you. Blows up when a rival flies close.",
  scatter: "Bullets burst out in every direction.",
  turret: "Six shots that aim themselves at the nearest rival.",
  jouster: "Blades down both sides wreck any ship they touch.",
  cannons: "Every shot fires three bullets until you're hit.",
  reverse: "Flips everyone's stick for 5 seconds.",
  shield: "A forcefield that blocks one hit for 3 seconds.",
  speed: "Fly 60% faster for 6 seconds.",
  teleport: "Swap places with a random rival.",
  missile: "Three homing missiles. Turn hard or hide behind blocks.",
  glue: "A sticky cloud ahead of you. Rivals inside crawl at 20%.",
  ink: "Splats ink over every rival's cockpit glass for 4 seconds.",
};
