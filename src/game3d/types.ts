import type { GameEvent, PowerupKind, WeaponKind } from "../game/types";
import type { BotLevel3 } from "./config";
import type { MapId3 } from "./maps";
import type { Quat, V3 } from "./vec";

// Server-side state of one seat's ship (or its ejected pilot).
export type Ship3 = {
  id: number; p: V3; v: V3; q: Quat; throttle: number;
  // alive is false once the pilot is hit; out until the next round.
  alive: boolean; pilot: boolean; pilotTime: number;
  // shield: seconds of spawn / grace protection. forceField: seconds left on a SHIELD pickup.
  shield: number; forceField: number;
  shots: number; reload: number; fireCooldown: number;
  weapon: WeaponKind | null; ammo: number;
  speedTime: number; jousterLeft: boolean; jousterRight: boolean; cannons: boolean; laserTime: number;
  // Bumped whenever the server moves the ship itself (spawn, teleport, eject, rebuild); the device then takes the server's position.
  warp: number;
  score: number;
  // SHOOT held on the device right now, and a press seen since the last step (so a quick tap between two steps still fires).
  shoot: boolean; shootQueued: boolean;
  // Target lock (lock.ts): the rival picked, how full the lock is (0..1), whether that rival is in plain sight, whether
  // it was picked with the D-pad, and for how long a D-pad pick has been out of sight. noLock: computer planes don't lock.
  lockTarget: number | null; lock: number; lockSeen: boolean; lockManual: boolean; lockLost: number; noLock?: boolean;
};
export type Bullet3 = { id: number; owner: number; p: V3; v: V3; life: number };
export type Missile3 = { id: number; owner: number; p: V3; d: V3; speed: number; life: number; target: number | null };
export type Mine3 = { id: number; owner: number; p: V3; age: number; fuse: number | null };
export type Glob3 = { id: number; owner: number; p: V3; v: V3 };
export type Puddle3 = { id: number; owner: number; p: V3; radius: number; life: number };
export type Pickup3 = { id: number; kind: PowerupKind; p: V3; life: number };
export type Crate3 = { hp: number; regen: number };
// A laser beam as a bent polyline, shown while it lasts.
export type Beam3 = { owner: number; points: V3[] };
// Effects and sounds for the devices. player did it; target is who it happened to (the wreck, or the cockpit the ink hits);
// p is where; kind is the pickup collected; r is a blast's radius. "spark" is a bullet hitting cover (no sound).
export type Event3 = { type: GameEvent["type"] | "spark"; player?: number; target?: number; p?: V3; kind?: PowerupKind; r?: number };

export type World3 = {
  map: MapId3;
  // Display name per seat, for banners.
  names: string[];
  // The lobby room: everyone can fly and shoot, nothing gets hurt, no pickups.
  practice: boolean; powerups: boolean;
  // Target lock on (the admin's TARGET LOCK setting).
  lockOn: boolean;
  ships: Ship3[]; bullets: Bullet3[]; missiles: Missile3[]; mines: Mine3[]; globs: Glob3[]; puddles: Puddle3[]; pickups: Pickup3[];
  crates: Crate3[]; beams: Beam3[];
  // Reverse All flips everyone's stick; reverseTime counts down the seconds left (grabbing another restarts it).
  reversed: boolean; reverseTime: number;
  elapsed: number; nextId: number; pickupTimer: number; random: () => number;
  roundOver: boolean; survivor: number | null;
  events: Event3[];
  // id is unique across worlds, so a device can tell a new banner from one it already showed (even with the same text).
  banner: { id: number; text: string; color: string; life: number } | null;
};

export type Phase = "lobby" | "countdown" | "playing" | "roundEnd" | "scoreboard" | "over";
// bots: how many computer planes fill free seats (0–5); botLevel: one difficulty for all of them.
export type Settings3 = { map: MapId3; target: number; powerups: boolean; bots: number; botLevel: BotLevel3; lock: boolean };
// bot: a computer plane in that seat.
export type SeatInfo = { id: number; name: string; ready: boolean; connected: boolean; inMatch: boolean; hasPad: boolean; bot?: boolean };
// Between rounds: scores before and after, who survived, and how the match stands.
export type Board3 = { round: number; before: number[]; after: number[]; survivor: number | null; winner: number | null; suddenDeath: number[] | null; decider: boolean };
