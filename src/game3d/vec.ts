// Tiny vector and quaternion helpers on plain arrays, so the simulation runs the same in Node and the browser
// and snapshots serialize without conversion. Axes: x right, y up, z toward the viewer; a ship's nose points -z.
export type V3 = [number, number, number];
// Quaternion as [x, y, z, w].
export type Quat = [number, number, number, number];

export const v3 = (x = 0, y = 0, z = 0): V3 => [x, y, z];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const addScaled = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const distance = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const normalize = (a: V3): V3 => { const n = length(a); return n > 1e-9 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, -1]; };
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export const IDENTITY: Quat = [0, 0, 0, 1];
export function quatMultiply(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}
export function quatNormalize(q: Quat): Quat {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}
export function axisAngle(axis: V3, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}
// Rotate a vector by a unit quaternion.
export function rotate(q: Quat, v: V3): V3 {
  const [qx, qy, qz, qw] = q, [x, y, z] = v;
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
}
export const forwardOf = (q: Quat) => rotate(q, [0, 0, -1]);
export const upOf = (q: Quat) => rotate(q, [0, 1, 0]);
export const rightOf = (q: Quat) => rotate(q, [1, 0, 0]);
export const conjugate = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
// The rotation that points the nose (-z) along yaw (radians, 0 = toward -z, positive turns left) and pitch (positive = up).
export function quatFromYawPitch(yaw: number, pitch = 0): Quat {
  return quatNormalize(quatMultiply(axisAngle([0, 1, 0], yaw), axisAngle([1, 0, 0], pitch)));
}
// Spherical blend between two unit quaternions (t = 0 gives a, 1 gives b), the short way round.
export function quatSlerp(a: Quat, b: Quat, t: number): Quat {
  let [bx, by, bz, bw] = b, cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cos < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; cos = -cos; }
  if (cos > 0.9995) return quatNormalize([a[0] + (bx - a[0]) * t, a[1] + (by - a[1]) * t, a[2] + (bz - a[2]) * t, a[3] + (bw - a[3]) * t]);
  const angle = Math.acos(cos), sin = Math.sin(angle), wa = Math.sin((1 - t) * angle) / sin, wb = Math.sin(t * angle) / sin;
  return [a[0] * wa + bx * wb, a[1] * wa + by * wb, a[2] * wa + bz * wb, a[3] * wa + bw * wb];
}
export const quatAngle = (a: Quat, b: Quat) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])));
// The heading (yaw) a rotation faces, from its nose, or from its belly when the nose points straight up or down.
export function headingOf(q: Quat) {
  const f = forwardOf(q);
  if (Math.hypot(f[0], f[2]) > 0.05) return Math.atan2(-f[0], -f[2]);
  const u = upOf(q), sign = f[1] > 0 ? 1 : -1;
  return Math.atan2(u[0] * sign, u[2] * sign);
}
// The rotation whose nose points along forward with its top as close to up as possible (forward and up need not be
// perpendicular, but must not be parallel).
export function quatLook(forward: V3, up: V3): Quat {
  const z = normalize(scale(forward, -1)), x = normalize(cross(up, z)), y = cross(z, x);
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  const trace = m00 + m11 + m22;
  let q: Quat;
  if (trace > 0) { const s = 0.5 / Math.sqrt(trace + 1); q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]; }
  else if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = 2 * Math.sqrt(1 + m22 - m00 - m11); q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  return quatNormalize(q);
}
// Yaw that makes the nose face from one point toward another, ignoring height.
export const yawToward = (from: V3, to: V3) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));
// Turn a unit direction toward another by at most maxAngle radians.
export function turnToward(direction: V3, target: V3, maxAngle: number): V3 {
  const cosine = clamp(dot(direction, target), -1, 1), angle = Math.acos(cosine);
  if (angle <= maxAngle || angle < 1e-6) return normalize(target);
  let axis = cross(direction, target);
  if (length(axis) < 1e-6) axis = Math.abs(direction[1]) < 0.9 ? cross(direction, [0, 1, 0]) : cross(direction, [1, 0, 0]);
  return normalize(rotate(axisAngle(normalize(axis), maxAngle), direction));
}

// Axis-aligned box given by its center and full size.
export type Box = { c: V3; s: V3 };
export const boxMin = (b: Box): V3 => [b.c[0] - b.s[0] / 2, b.c[1] - b.s[1] / 2, b.c[2] - b.s[2] / 2];
export const boxMax = (b: Box): V3 => [b.c[0] + b.s[0] / 2, b.c[1] + b.s[1] / 2, b.c[2] + b.s[2] / 2];
export function sphereBox(p: V3, radius: number, b: Box) {
  const min = boxMin(b), max = boxMax(b);
  const q: V3 = [clamp(p[0], min[0], max[0]), clamp(p[1], min[1], max[1]), clamp(p[2], min[2], max[2])];
  return distance(p, q) < radius;
}
// Fraction (0..1) along a→b where a sphere of the given radius around the segment first touches the box, or null.
// Done as a ray against the box grown by the radius (corners treated as square, which is fine for bullets).
export function segmentBox(a: V3, b: V3, box: Box, radius = 0): number | null {
  const min = boxMin(box), max = boxMax(box);
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i], lo = min[i] - radius, hi = max[i] + radius;
    if (Math.abs(d) < 1e-9) { if (a[i] < lo || a[i] > hi) return null; continue; }
    let near = (lo - a[i]) / d, far = (hi - a[i]) / d;
    if (near > far) [near, far] = [far, near];
    t0 = Math.max(t0, near); t1 = Math.min(t1, far);
    if (t0 > t1) return null;
  }
  return t0;
}
// Fraction along a→b where the segment first comes within radius of a point, or null.
export function segmentSphere(a: V3, b: V3, center: V3, radius: number): number | null {
  const d = sub(b, a), f = sub(a, center);
  const qa = dot(d, d), qb = 2 * dot(f, d), qc = dot(f, f) - radius * radius;
  if (qc <= 0) return 0;
  if (qa < 1e-9) return null;
  const disc = qb * qb - 4 * qa * qc;
  if (disc < 0) return null;
  const t = (-qb - Math.sqrt(disc)) / (2 * qa);
  return t >= 0 && t <= 1 ? t : null;
}
export function pointSegmentDistance(p: V3, a: V3, b: V3) {
  const d = sub(b, a), len = dot(d, d);
  const t = len > 0 ? clamp(dot(sub(p, a), d) / len, 0, 1) : 0;
  return distance(p, addScaled(a, d, t));
}
