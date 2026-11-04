import type { PowerupKind, WeaponKind } from "../game/types";
import type { MapId3 } from "./maps";
import { POWERUP_KINDS_3D } from "./config";
import type { PadMode } from "./padLink";
import type { Board3, Event3, Phase, SeatInfo, Settings3, World3 } from "./types";
import type { Quat, V3 } from "./vec";

// Messages between the devices and the Mac, sent as JSON over a WebSocket.

// Device → Mac. Players say hello, set a name, ready up and report their ship 60 times a second.
// The big screen ("screen") only watches: the admin's controller runs the party.
// Phone controllers use their own connections: a "padhost" (the page that wants phones; mode says how many fit, code asks to
// keep the code it had before a reload) and a "pad" (the phone, with that room's code). Neither gets any party powers.
export type ClientMessage =
  | { t: "hello"; role: "player" | "screen" | "padhost" | "pad"; token?: string; code?: string; mode?: PadMode }
  | { t: "name"; name: string }
  | { t: "ready"; ready: boolean }
  | { t: "pad"; connected: boolean }
  | { t: "pose"; w: number; p: V3; q: Quat; v: V3; th: number; s: 0 | 1 }
  // D-pad left/right: switch the target lock to the next rival that way.
  | { t: "lock"; dir: 1 | -1 }
  // From the admin's controller (the earliest player still connected). id: the seat to remove, for "kick".
  | { t: "admin"; action: AdminAction; settings?: Partial<Settings3>; id?: number }
  // Phone → Mac: buttons held (bit n = button n) and the four stick axes. Host → Mac: disconnect a phone (all when pad is left out).
  | { t: "padstate"; b: number; a: number[] }
  | { t: "padkick"; pad?: number };
export type AdminAction = "start" | "skip" | "nextMap" | "lobby" | "rematch" | "settings" | "kick";

// Mac → device. welcome answers hello (seat is null for the big screen, or when all six seats are taken).
export type WelcomeMessage = { t: "welcome"; seat: number | null; token: string; full?: boolean };
// The slow-changing match state, sent whenever it changes.
export type MetaMessage = {
  t: "meta"; phase: Phase; timer: number; settings: Settings3; map: MapId3; seats: SeatInfo[]; scores: number[];
  // admin: the seat whose controller can run the party. canStart: a match can start now.
  admin: number | null; canStart: boolean;
  round: number; board: Board3 | null; winner: number | null; contenders: number[] | null; flying: number[]; urls: string[];
};
// One ship as the devices see it. Flags are 0/1 to keep the message small.
export type ShipSnap = {
  id: number; p: V3; q: Quat; v: V3; th: number; a: 0 | 1; pl: 0 | 1; pt: number; sh: number; ff: number; sp: number;
  shots: number; w: WeaponKind | null; am: number; jl: 0 | 1; jr: 0 | 1; c: 0 | 1; wp: number; sc: number;
  // Target lock: the rival locked onto while in plain sight (-1: none) and how full the lock is (0..100).
  lk: number; lv: number;
};
// The moving parts, 30 times a second. Projectiles are tuples: [id, owner, x, y, z, vx, vy, vz] for bullets,
// [id, owner, x, y, z, dx, dy, dz] for missiles, [id, owner, x, y, z, state] for mines (0 arming, 1 armed, 2 about to blow),
// [id, x, y, z] for glue blobs, [id, owner, x, y, z, radius, life] for glue clouds, [id, kind index, x, y, z] for pickups.
export type SnapMessage = {
  t: "snap"; time: number; ships: ShipSnap[];
  bullets: number[][]; missiles: number[][]; mines: number[][]; globs: number[][]; puddles: number[][]; pickups: number[][];
  crates: number[]; beams: { o: number; pts: number[] }[]; rev: 0 | 1; banner: { id: number; text: string; color: string } | null; events: Event3[];
};
// Phone controllers. To a host: its room (code, and the Mac's web addresses for the QR), then phones joining, leaving and their
// state, with pad = the phone's slot in the room. To a phone: paired (and the host's mode), or why it can't be.
export type PadMessage =
  | { t: "padroom"; code: string; mode: PadMode; max: number; urls: string[] }
  | { t: "padjoin"; pad: number } | { t: "padleave"; pad: number } | { t: "padstate"; pad: number; b: number; a: number[] }
  | { t: "padready"; mode: PadMode; pad: number }
  | { t: "paderror"; reason: "code" | "full" | "bad" | "busy" };
export type ServerMessage = WelcomeMessage | MetaMessage | SnapMessage | PadMessage;

const r1 = (value: number) => Math.round(value * 10) / 10;
const r4 = (value: number) => Math.round(value * 10000) / 10000;
const v1 = (v: V3): V3 => [r1(v[0]), r1(v[1]), r1(v[2])];

export function encodeSnap(world: World3, events: Event3[]): SnapMessage {
  return {
    t: "snap", time: r4(world.elapsed),
    ships: world.ships.map(s => ({
      id: s.id, p: v1(s.p), q: s.q.map(r4) as Quat, v: v1(s.v), th: r4(s.throttle), a: s.alive ? 1 : 0, pl: s.pilot ? 1 : 0, pt: r1(s.pilotTime),
      sh: r1(s.shield), ff: r1(s.forceField), sp: r1(s.speedTime), shots: s.shots, w: s.weapon, am: s.ammo,
      jl: s.jousterLeft ? 1 : 0, jr: s.jousterRight ? 1 : 0, c: s.cannons ? 1 : 0, wp: s.warp, sc: s.score,
      lk: s.lockSeen && s.lockTarget !== null ? s.lockTarget : -1, lv: s.lockSeen ? Math.round(s.lock * 100) : 0,
    })),
    bullets: world.bullets.map(b => [b.id, b.owner, ...v1(b.p), ...v1(b.v)]),
    missiles: world.missiles.map(m => [m.id, m.owner, ...v1(m.p), ...m.d.map(r4)]),
    mines: world.mines.map(m => [m.id, m.owner, ...v1(m.p), m.fuse !== null ? 2 : m.age >= 0.6 ? 1 : 0]),
    globs: world.globs.map(g => [g.id, ...v1(g.p)]),
    puddles: world.puddles.map(p => [p.id, p.owner, ...v1(p.p), p.radius, r1(p.life)]),
    pickups: world.pickups.map(p => [p.id, POWERUP_KINDS_3D.indexOf(p.kind), ...v1(p.p)]),
    crates: world.crates.map(c => c.hp),
    beams: world.beams.map(b => ({ o: b.owner, pts: b.points.flatMap(v1) })),
    rev: world.reversed ? 1 : 0,
    banner: world.banner ? { id: world.banner.id, text: world.banner.text, color: world.banner.color } : null,
    events: events.map(e => e.p ? { ...e, p: v1(e.p) } : e),
  };
}
export const pickupKind = (index: number): PowerupKind => POWERUP_KINDS_3D[index] ?? "speed";
