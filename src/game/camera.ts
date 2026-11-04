import { getArena } from "./arena";
import type { World } from "./types";

export type Camera = { x: number; y: number; scale: number };
// World units kept around the ships, and how far past the full-map view the camera may zoom in.
export const CAMERA_PADDING = 170;
export const MAX_ZOOM = 1.9;

type Size = Pick<World, "width" | "height">;
export const fullMapScale = (world: Size, width: number, height: number) => Math.min(width / world.width, height / world.height);
export const fullMapCamera = (world: Size, width: number, height: number): Camera => ({ x: world.width / 2, y: world.height / 2, scale: fullMapScale(world, width, height) });

// Keep the view inside the arena; when the whole arena fits, centre it.
function clampCenter(world: Size, camera: Camera, width: number, height: number) {
  const halfW = width / camera.scale / 2, halfH = height / camera.scale / 2;
  camera.x = halfW * 2 >= world.width ? world.width / 2 : Math.min(Math.max(camera.x, halfW), world.width - halfW);
  camera.y = halfH * 2 >= world.height ? world.height / 2 : Math.min(Math.max(camera.y, halfH), world.height - halfH);
}

// Frame every player still in the round, zooming out fast and back in gently.
// When the round is over the camera closes in on the survivor.
export function cameraTarget(world: World, width: number, height: number): Camera {
  // Ships on a wrap map can be neighbours across an edge, and Soccer needs both goals in sight, so keep the whole arena in view.
  if ((getArena(world.mapId).wrap || world.mode === "soccer") && !world.roundOver) return fullMapCamera(world, width, height);
  const alive = world.ships.filter(s => s.alive), framed = alive.length ? alive : world.ships;
  // In Soccer the ball is always in shot.
  const points = world.ball ? [...framed, world.ball] : framed;
  const xs = points.map(s => s.x), ys = points.map(s => s.y);
  const minX = Math.min(...xs) - CAMERA_PADDING, maxX = Math.max(...xs) + CAMERA_PADDING;
  const minY = Math.min(...ys) - CAMERA_PADDING, maxY = Math.max(...ys) + CAMERA_PADDING;
  const base = fullMapScale(world, width, height);
  const scale = Math.min(Math.max(Math.min(width / (maxX - minX), height / (maxY - minY)), base), base * MAX_ZOOM);
  const target = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, scale };
  clampCenter(world, target, width, height);
  return target;
}

export function updateCamera(camera: Camera, world: World, width: number, height: number, dt: number) {
  const target = cameraTarget(world, width, height);
  const zoomRate = target.scale < camera.scale ? 6 : 1.6;
  camera.scale *= Math.exp(Math.log(target.scale / camera.scale) * (1 - Math.exp(-zoomRate * dt)));
  const follow = 1 - Math.exp(-5 * dt);
  camera.x += (target.x - camera.x) * follow; camera.y += (target.y - camera.y) * follow;
  clampCenter(world, camera, width, height);
}
