import * as THREE from "three";
import type { MapDef3 } from "@/game3d/maps";
import { boxMax, boxMin, headingOf, type Box, type Quat, type V3 } from "@/game3d/vec";
import type { SceneView } from "./scene";

// Helpers drawn over the 3D view: name tags over rivals, arrows at the screen edge toward rivals you can't see,
// the flight HUD, and the corner mini map.
export type Blip = { id: number; name: string; color: string; p: THREE.Vector3; pilot: boolean };
export type RadarDot = { p: V3; color: string };

export function fitCanvas(canvas: HTMLCanvasElement) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2), width = canvas.clientWidth, height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) { canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string, size: number) {
  ctx.font = `800 ${size}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
  const w = ctx.measureText(text).width + size * 0.9, h = size * 1.35;
  ctx.fillStyle = "rgba(10,12,32,.72)";
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 1);
}

export function drawTags(canvas: HTMLCanvasElement, scene: SceneView, blips: Blip[], options: { tags: boolean; arrows: boolean; from?: THREE.Vector3 }) {
  const fitted = fitCanvas(canvas), { ctx, width, height } = fitted;
  const margin = 46, cx = width / 2, cy = height / 2;
  for (const blip of blips) {
    const anchor = blip.p.clone().add(new THREE.Vector3(0, blip.pilot ? 16 : 30, 0));
    const screen = scene.project(anchor, width, height), distance = options.from ? options.from.distanceTo(blip.p) : 800;
    const onScreen = screen.front && screen.x > 0 && screen.x < width && screen.y > 0 && screen.y < height;
    if (onScreen && options.tags) {
      const size = Math.max(12, Math.min(20, 9000 / Math.max(distance, 1)));
      pill(ctx, screen.x, screen.y - size, blip.pilot ? `${blip.name} · PILOT` : blip.name, blip.color, size);
    } else if (!onScreen && options.arrows) {
      // Direction toward the rival in screen space (flipped when it's behind you).
      const local = blip.p.clone().applyMatrix4(scene.camera.matrixWorldInverse);
      let dx = local.x, dy = -local.y;
      if (Math.hypot(dx, dy) < 1e-3) dy = 1;
      const angle = Math.atan2(dy, dx), rx = cx - margin, ry = cy - margin;
      const k = 1 / Math.max(Math.abs(Math.cos(angle)) / rx, Math.abs(Math.sin(angle)) / ry);
      const x = cx + Math.cos(angle) * k, y = cy + Math.sin(angle) * k;
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
      ctx.fillStyle = blip.color; ctx.strokeStyle = "rgba(10,12,32,.8)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-10, -13); ctx.lineTo(-4, 0); ctx.lineTo(-10, 13); ctx.closePath(); ctx.stroke(); ctx.fill();
      ctx.restore();
      ctx.font = "800 12px 'Barlow Condensed', sans-serif"; ctx.fillStyle = blip.color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(blip.name.slice(0, 8), x - Math.cos(angle) * 30, y - Math.sin(angle) * 26);
    }
  }
  return fitted;
}

// Mini map: the whole room from above, turned so your nose points up. Cover is drawn as footprints, ships as arrows
// (with ▲ / ▼ when they're well above or below you), pickups as small diamonds.
export type MiniShip = { id: number; color: string; p: V3; q: Quat; pilot: boolean };
export function drawMiniMap(canvas: HTMLCanvasElement, map: MapDef3, crates: boolean[], me: { p: V3; q: Quat }, ships: MiniShip[], pickups: RadarDot[]) {
  const { ctx, width, height } = fitCanvas(canvas);
  const cx = width / 2, cy = height / 2, radius = Math.min(width, height) / 2 - 3;
  const [w, , d] = map.size, scale = radius / (0.5 * Math.hypot(w, d)), turn = headingOf(me.q), cos = Math.cos(turn), sin = Math.sin(turn);
  const at = (x: number, z: number) => { const dx = x - w / 2, dz = z - d / 2; return { x: cx + (dx * cos - dz * sin) * scale, y: cy + (dx * sin + dz * cos) * scale }; };
  const polygon = (points: { x: number; y: number }[]) => { ctx.beginPath(); points.forEach((pt, i) => i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)); ctx.closePath(); };
  const footprint = (box: Box) => { const a = boxMin(box), b = boxMax(box); polygon([at(a[0], a[2]), at(b[0], a[2]), at(b[0], b[2]), at(a[0], b[2])]); };
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(10,13,36,.78)"; ctx.fill(); ctx.strokeStyle = "rgba(160,175,255,.55)"; ctx.lineWidth = 2; ctx.stroke();
  ctx.clip();
  polygon([at(0, 0), at(w, 0), at(w, d), at(0, d)]);
  ctx.fillStyle = "rgba(60,70,150,.35)"; ctx.fill(); ctx.strokeStyle = map.accent; ctx.lineWidth = 1.5; ctx.stroke();
  for (const box of map.blocks) {
    // Cover that reaches above you is brighter than cover you can fly over.
    const tall = boxMax(box)[1] > me.p[1] - 20;
    footprint(box); ctx.fillStyle = tall ? "rgba(185,195,255,.75)" : "rgba(130,140,210,.35)"; ctx.fill();
  }
  map.crates.forEach((box, i) => { if (crates[i] === false) return; footprint(box); ctx.fillStyle = "rgba(224,154,74,.8)"; ctx.fill(); });
  if (map.hole) {
    const c = at(map.hole.c[0], map.hole.c[2]);
    ctx.setLineDash([4, 4]); ctx.strokeStyle = "rgba(179,136,255,.55)"; ctx.beginPath(); ctx.arc(c.x, c.y, map.hole.reach * scale, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = "#000"; ctx.strokeStyle = "#b388ff"; ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(3, map.hole.core * scale), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  for (const dot of pickups) {
    const c = at(dot.p[0], dot.p[2]);
    ctx.fillStyle = dot.color; ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(Math.PI / 4); ctx.fillRect(-3, -3, 6, 6); ctx.restore();
  }
  const arrow = (p: V3, q: Quat, color: string, size: number, outline: string) => {
    const c = at(p[0], p[2]), h = headingOf(q) - turn;
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(-h);
    ctx.beginPath(); ctx.moveTo(0, -size); ctx.lineTo(size * 0.7, size * 0.8); ctx.lineTo(0, size * 0.4); ctx.lineTo(-size * 0.7, size * 0.8); ctx.closePath();
    ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = outline; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
    return c;
  };
  for (const ship of ships) {
    let c: { x: number; y: number };
    if (ship.pilot) { c = at(ship.p[0], ship.p[2]); ctx.fillStyle = ship.color; ctx.beginPath(); ctx.arc(c.x, c.y, 3.5, 0, Math.PI * 2); ctx.fill(); }
    else c = arrow(ship.p, ship.q, ship.color, 6.5, "rgba(10,12,32,.9)");
    const dy = ship.p[1] - me.p[1];
    if (Math.abs(dy) > 120) { ctx.fillStyle = ship.color; ctx.font = "700 9px sans-serif"; ctx.textAlign = "center"; ctx.fillText(dy > 0 ? "▲" : "▼", c.x, dy > 0 ? c.y - 9 : c.y + 15); }
  }
  arrow(me.p, me.q, "#ffffff", 8, "rgba(10,12,32,.9)");
  ctx.restore();
}

// The flight HUD over the 3D view: a horizon line with pitch lines every 10° (true to the room, whichever way you
// look), the aim point ahead of your guns, and a small marker where you're actually moving.
export type FlightHud = { origin: THREE.Vector3; forward: THREE.Vector3; velocity: THREE.Vector3; color: string; hit: boolean; crosshair: boolean };
export function drawFlightHud(ctx: CanvasRenderingContext2D, width: number, height: number, scene: SceneView, hud: FlightHud) {
  const camera = scene.camera, eye = camera.position;
  const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const flat = new THREE.Vector3(look.x, 0, look.z);
  ctx.save();
  ctx.lineCap = "round";
  ctx.font = "700 12px 'DM Mono', monospace"; ctx.textBaseline = "middle";
  if (flat.length() > 0.08) {
    flat.normalize();
    const right = new THREE.Vector3(-flat.z, 0, flat.x), up = new THREE.Vector3(0, 1, 0), far = 1000;
    const point = (direction: THREE.Vector3, side: number) => scene.project(eye.clone().addScaledVector(direction, far).addScaledVector(right, side), width, height);
    for (let degrees = -40; degrees <= 40; degrees += 10) {
      const e = THREE.MathUtils.degToRad(degrees), direction = flat.clone().multiplyScalar(Math.cos(e)).addScaledVector(up, Math.sin(e));
      const horizon = degrees === 0, outerSide = horizon ? 420 : 110, innerSide = horizon ? 70 : 40;
      ctx.strokeStyle = horizon ? "rgba(255,255,255,.75)" : "rgba(196,245,107,.55)";
      ctx.lineWidth = horizon ? 2.5 : 1.5;
      ctx.setLineDash(degrees < 0 ? [7, 6] : []);
      for (const sign of [-1, 1]) {
        const a = point(direction, sign * innerSide), b = point(direction, sign * outerSide);
        if (!a.front || !b.front) continue;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        if (!horizon) {
          // A short tick toward the horizon, and the angle.
          const tick = point(flat.clone().multiplyScalar(Math.cos(e - Math.sign(e) * 0.02)).addScaledVector(up, Math.sin(e - Math.sign(e) * 0.02)), sign * outerSide);
          if (tick.front) { ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(tick.x, tick.y); ctx.stroke(); ctx.setLineDash(degrees < 0 ? [7, 6] : []); }
          ctx.fillStyle = "rgba(196,245,107,.75)"; ctx.textAlign = sign < 0 ? "right" : "left";
          ctx.fillText(String(Math.abs(degrees)), b.x + sign * 8, b.y);
        }
      }
    }
    ctx.setLineDash([]);
  }
  // Where you're moving: a little circle with wings.
  if (hud.velocity.length() > 20) {
    const marker = scene.project(hud.origin.clone().addScaledVector(hud.velocity.clone().normalize(), 900), width, height);
    if (marker.front) {
      ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(marker.x, marker.y, 6, 0, Math.PI * 2);
      ctx.moveTo(marker.x - 6, marker.y); ctx.lineTo(marker.x - 16, marker.y); ctx.moveTo(marker.x + 6, marker.y); ctx.lineTo(marker.x + 16, marker.y);
      ctx.moveTo(marker.x, marker.y - 6); ctx.lineTo(marker.x, marker.y - 12); ctx.stroke();
    }
  }
  // Aim point: where your guns are pointing, far ahead of the nose.
  if (hud.crosshair) {
    const aim = scene.project(hud.origin.clone().addScaledVector(hud.forward, 800), width, height);
    if (aim.front) {
      const r = hud.hit ? 30 : 22;
      ctx.strokeStyle = hud.hit ? "#ff7a7a" : "rgba(255,255,255,.9)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(aim.x, aim.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(aim.x + dx * (r + 4), aim.y + dy * (r + 4)); ctx.lineTo(aim.x + dx * (r + 14), aim.y + dy * (r + 14)); }
      ctx.stroke();
      ctx.fillStyle = hud.color; ctx.beginPath(); ctx.arc(aim.x, aim.y, 3, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

// Target lock. Your target: corner brackets that close in as the lock fills, red with LOCKED at full. Rivals locking onto
// you: a red marker on them (or at the screen edge toward them) that grows and sharpens as their lock fills, a warning
// line, and a red frame once you're fully locked. Only rivals in plain sight can lock, so nothing shows through walls.
export type LockMark = { p: THREE.Vector3; color: string; name: string; level: number };
const DANGER = "#ff4d5e";
export function drawLock(ctx: CanvasRenderingContext2D, width: number, height: number, scene: SceneView, target: LockMark | null, threats: LockMark[], time: number) {
  const cx = width / 2, cy = height / 2, blink = Math.sin(time / 70) > 0;
  ctx.save();
  ctx.lineCap = "round"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if (target) {
    const at = scene.project(target.p, width, height);
    if (at.front && at.x > 0 && at.x < width && at.y > 0 && at.y < height) {
      const full = target.level >= 1, size = 58 - 30 * target.level, arm = 12;
      ctx.strokeStyle = full ? DANGER : `rgba(255,255,255,${0.55 + 0.45 * target.level})`; ctx.lineWidth = full ? 3.5 : 2.5;
      ctx.shadowColor = "rgba(5,8,25,.8)"; ctx.shadowBlur = 4;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = at.x + sx * size, y = at.y + sy * size;
        ctx.beginPath(); ctx.moveTo(x, y - sy * arm); ctx.lineTo(x, y); ctx.lineTo(x - sx * arm, y); ctx.stroke();
      }
      if (full) { ctx.beginPath(); ctx.moveTo(at.x, at.y - 9); ctx.lineTo(at.x + 9, at.y); ctx.lineTo(at.x, at.y + 9); ctx.lineTo(at.x - 9, at.y); ctx.closePath(); ctx.stroke(); }
      ctx.font = "800 13px 'Barlow Condensed', sans-serif"; ctx.fillStyle = full ? DANGER : "#ffffff";
      ctx.fillText(full ? "LOCKED" : `LOCK ${Math.round(target.level * 100)}%`, at.x, at.y + size + 14);
    }
  }
  if (threats.length) {
    const worst = threats.reduce((a, b) => (b.level > a.level ? b : a));
    for (const threat of threats) {
      const strength = 0.35 + 0.65 * threat.level, at = scene.project(threat.p, width, height);
      ctx.globalAlpha = threat.level >= 1 && !blink ? 0.45 : strength;
      ctx.strokeStyle = DANGER; ctx.fillStyle = DANGER;
      if (at.front && at.x > 0 && at.x < width && at.y > 0 && at.y < height) {
        // On screen: a ring around them that tightens as their lock fills.
        const r = 44 - 18 * threat.level;
        ctx.lineWidth = 2 + 2 * threat.level; ctx.setLineDash([8, 6]); ctx.lineDashOffset = -time / 30;
        ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      } else {
        // Off screen: a warning triangle at the edge, toward them.
        const local = threat.p.clone().applyMatrix4(scene.camera.matrixWorldInverse);
        let dx = local.x, dy = -local.y;
        if (Math.hypot(dx, dy) < 1e-3) dy = 1;
        const angle = Math.atan2(dy, dx), margin = 74, rx = cx - margin, ry = cy - margin;
        const k = 1 / Math.max(Math.abs(Math.cos(angle)) / rx, Math.abs(Math.sin(angle)) / ry);
        const x = cx + Math.cos(angle) * k, y = cy + Math.sin(angle) * k, s = 14 + 10 * threat.level;
        ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.95, y + s * 0.7); ctx.lineTo(x - s * 0.95, y + s * 0.7); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1; ctx.fillStyle = "#1a0b12"; ctx.font = `900 ${Math.round(s)}px 'Barlow Condensed', sans-serif`; ctx.fillText("!", x, y + s * 0.15);
      }
    }
    ctx.globalAlpha = 1;
    const full = worst.level >= 1;
    if (!full || blink) {
      const text = full ? `LOCKED ON · ${worst.name}` : `TRACKED · ${worst.name}`, y = height * 0.2;
      ctx.font = "900 22px 'Barlow Condensed', sans-serif";
      const w = ctx.measureText(text).width + 28;
      ctx.fillStyle = "rgba(20,6,14,.78)"; ctx.strokeStyle = DANGER; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(cx - w / 2, y - 17, w, 34, 17); ctx.fill(); ctx.stroke();
      ctx.fillStyle = DANGER; ctx.fillText(text, cx, y + 1);
    }
    if (full) { ctx.shadowBlur = 0; ctx.strokeStyle = `rgba(255,77,94,${blink ? 0.55 : 0.25})`; ctx.lineWidth = 10; ctx.strokeRect(5, 5, width - 10, height - 10); }
  }
  ctx.restore();
}
