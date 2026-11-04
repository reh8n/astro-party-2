import { BULLET_SPEED } from "./config";
import { solidBoxes } from "./flight";
import { getMap3 } from "./maps";
import type { Ship3, World3 } from "./types";
import { addScaled, clamp, distance, dot, forwardOf, normalize, rightOf, segmentBox, sub, turnToward, type V3 } from "./vec";

// Target lock: each player's ship picks a rival near its crosshair (or the one they switch to with the D-pad), and holding
// aim on them builds a lock. Normal shots bend a little toward a locked rival (more as the lock fills), and the rival is
// warned so they can break it by turning hard or getting behind cover. Only rivals in plain sight count: nothing is
// marked through walls. Lasers, mines, missiles and other pickups keep their own aiming. Runs on the Mac, so every
// device sees the same lock.

// How long steady aim takes to fill the lock, and how fast it drains (per second) when aim slips or sight is lost.
export const LOCK_TIME = 1.6, LOCK_DRAIN = 1.25;
// Builds while the rival is within this angle of the nose (radians, ~11°), within this range.
export const LOCK_CONE = 0.2, LOCK_RANGE = 1300;
// The automatic pick: the rival closest to the crosshair within ~29°. D-pad switching looks wider (~60°).
export const PICK_CONE = 0.5, SWITCH_CONE = 1.05;
// Aim help, gentle: only when the shot already points within ~6° of where the rival will be; then it takes out a share
// of the miss, from ASSIST_MIN with a fresh lock to ASSIST_MAX at full lock.
export const ASSIST_CONE = 0.1, ASSIST_MIN = 0.25, ASSIST_MAX = 0.8;
// A D-pad pick stays this long out of sight before the automatic pick takes over again.
export const MANUAL_HOLD = 2;

function blocked(world: World3, from: V3, to: V3) {
  const crates = world.crates.map(c => c.hp > 0);
  return solidBoxes(getMap3(world.map), crates).some(box => { const t = segmentBox(from, to, box); return t !== null && t < 1; });
}
const canLock = (world: World3, s: Ship3) => world.lockOn && !s.noLock && s.alive && !s.pilot;
const angleTo = (s: Ship3, p: V3) => Math.acos(clamp(dot(forwardOf(s.q), normalize(sub(p, s.p))), -1, 1));
// Rivals this ship could lock onto right now: alive, in range, in plain sight, within the cone.
function candidates(world: World3, s: Ship3, cone: number) {
  return world.ships.filter(t => t.id !== s.id && t.alive && distance(t.p, s.p) <= LOCK_RANGE && angleTo(s, t.p) <= cone && !blocked(world, s.p, t.p));
}
const clear = (s: Ship3) => Object.assign(s, { lockTarget: null, lock: 0, lockSeen: false, lockManual: false, lockLost: 0 });

export function updateLocks(world: World3, dt: number) {
  for (const s of world.ships) {
    if (!canLock(world, s)) { clear(s); continue; }
    let target = s.lockTarget === null ? undefined : world.ships.find(t => t.id === s.lockTarget && t.alive);
    const seen = (t: Ship3 | undefined) => !!t && distance(t.p, s.p) <= LOCK_RANGE && !blocked(world, s.p, t.p);
    if (!target) s.lockManual = false;
    if (s.lockManual) {
      s.lockLost = seen(target) ? 0 : s.lockLost + dt;
      if (s.lockLost > MANUAL_HOLD) { s.lockManual = false; target = undefined; }
    }
    if (!s.lockManual) {
      // Closest to the crosshair, but don't flick between two rivals at nearly the same angle.
      const best = candidates(world, s, PICK_CONE).sort((a, b) => angleTo(s, a.p) - angleTo(s, b.p))[0];
      const keep = target && seen(target) && angleTo(s, target.p) <= PICK_CONE * 1.4;
      if (best && (!keep || angleTo(s, best.p) < angleTo(s, target!.p) * 0.6)) target = best;
      else if (!keep) target = undefined;
    }
    const id = target?.id ?? null;
    if (id !== s.lockTarget) { s.lockTarget = id; s.lock = 0; }
    s.lockSeen = seen(target);
    const steady = s.lockSeen && angleTo(s, target!.p) <= LOCK_CONE;
    s.lock = clamp(s.lock + (steady ? dt / LOCK_TIME : -dt * LOCK_DRAIN * (s.lockSeen ? 1 : 2)), 0, 1);
  }
}

// D-pad left/right: switch to the next rival to that side (as seen from the cockpit).
export function cycleLock(world: World3, id: number, direction: 1 | -1) {
  const s = world.ships.find(ship => ship.id === id);
  if (!s || !canLock(world, s)) return;
  const forward = forwardOf(s.q), right = rightOf(s.q);
  const side = (t: Ship3) => { const d = normalize(sub(t.p, s.p)); return Math.atan2(dot(d, right), dot(d, forward)); };
  const rivals = candidates(world, s, SWITCH_CONE).sort((a, b) => side(a) - side(b));
  if (!rivals.length) return;
  const at = rivals.findIndex(t => t.id === s.lockTarget);
  let next: Ship3;
  if (at >= 0) next = rivals[(at + direction + rivals.length) % rivals.length];
  else next = direction > 0 ? rivals.find(t => side(t) >= 0) ?? rivals[0] : [...rivals].reverse().find(t => side(t) <= 0) ?? rivals[rivals.length - 1];
  Object.assign(s, { lockTarget: next.id, lock: next.id === s.lockTarget ? s.lock : 0, lockManual: true, lockLost: 0, lockSeen: true });
}

// Where a normal shot goes: straight ahead, or nudged toward a locked rival when it's already nearly on target.
export function assistedAim(world: World3, s: Ship3): V3 {
  const forward = forwardOf(s.q);
  const target = s.lockTarget === null || !s.lockSeen || !canLock(world, s) ? undefined : world.ships.find(t => t.id === s.lockTarget && t.alive);
  if (!target) return forward;
  const lead = addScaled(target.p, target.v, distance(target.p, s.p) / BULLET_SPEED);
  const want = normalize(sub(lead, s.p)), miss = Math.acos(clamp(dot(forward, want), -1, 1));
  if (miss > ASSIST_CONE) return forward;
  return turnToward(forward, want, miss * (ASSIST_MIN + (ASSIST_MAX - ASSIST_MIN) * s.lock));
}
