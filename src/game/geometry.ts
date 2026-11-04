import type { Rect, Vec } from "./types";

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export function circleRect(p: Vec, radius: number, r: Rect) {
  const dx = p.x - clamp(p.x, r.x, r.x + r.w);
  const dy = p.y - clamp(p.y, r.y, r.y + r.h);
  return dx * dx + dy * dy < radius * radius;
}

// Return the first time (0..1) a swept bullet intersects a wall or ship.
export function segmentRect(a: Vec, b: Vec, r: Rect, padding = 0): number | null {
  let enter = 0, leave = 1;
  for (const [pos, delta, lo, hi] of [
    [a.x, b.x - a.x, r.x - padding, r.x + r.w + padding],
    [a.y, b.y - a.y, r.y - padding, r.y + r.h + padding],
  ]) {
    if (Math.abs(delta) < 0.000001) { if (pos < lo || pos > hi) return null; continue; }
    const t1 = (lo - pos) / delta, t2 = (hi - pos) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
    if (enter > leave) return null;
  }
  return enter;
}
export function pointSegmentDistance(p: Vec, a: Vec, b: Vec) {
  const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy;
  const t = length > 0 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / length, 0, 1) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}
export const wrapAngle = (angle: number) => ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
export function segmentCircle(a: Vec, b: Vec, c: Vec, radius: number): number | null {
  const dx = b.x - a.x, dy = b.y - a.y, fx = a.x - c.x, fy = a.y - c.y;
  const aa = dx * dx + dy * dy, cc = fx * fx + fy * fy - radius * radius;
  if (cc <= 0) return 0;
  if (aa < 0.000001) return null;
  const bb = 2 * (fx * dx + fy * dy), disc = bb * bb - 4 * aa * cc;
  if (disc < 0) return null;
  const t = (-bb - Math.sqrt(disc)) / (2 * aa);
  return t >= 0 && t <= 1 ? t : null;
}
