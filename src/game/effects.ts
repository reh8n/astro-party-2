import type { Ship, World } from "./types";

export function burst(world: World, x: number, y: number, color: string, count: number, speed = 180) {
  for (let i = 0; i < count; i++) {
    const angle = world.random() * Math.PI * 2;
    const velocity = speed * (0.2 + world.random());
    const life = 0.2 + world.random() * 0.5;
    world.particles.push({ x, y, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity, life, maxLife: life, size: 2 + Math.floor(world.random() * 4), color });
  }
  if (world.particles.length > 400) world.particles.splice(0, world.particles.length - 400);
}
export function ring(world: World, x: number, y: number, color: string, radius: number, grow: number, life: number, width = 3) {
  world.rings.push({ x, y, color, radius, grow, life, maxLife: life, width });
  if (world.rings.length > 60) world.rings.splice(0, world.rings.length - 60);
}
export function callout(world: World, x: number, y: number, text: string, color: string, life = 1.1) {
  world.callouts.push({ x, y, text, color, life, maxLife: life });
  if (world.callouts.length > 12) world.callouts.splice(0, world.callouts.length - 12);
}
export function ghost(world: World, ship: Ship, color: string, life = 0.28) {
  world.ghosts.push({ x: ship.x, y: ship.y, angle: ship.angle, color, life, maxLife: life });
  if (world.ghosts.length > 40) world.ghosts.splice(0, world.ghosts.length - 40);
}
export function shake(world: World, amount: number) { world.shake = Math.min(14, world.shake + amount); }

export function updateEffects(world: World, dt: number) {
  for (const blast of world.blasts) blast.life -= dt;
  world.blasts = world.blasts.filter(b => b.life > 0);
  for (const r of world.rings) { r.life -= dt; r.radius += r.grow * dt; }
  world.rings = world.rings.filter(r => r.life > 0);
  for (const c of world.callouts) { c.life -= dt; c.y -= 34 * dt; }
  world.callouts = world.callouts.filter(c => c.life > 0);
  for (const ink of world.inks) ink.life -= dt;
  world.inks = world.inks.filter(ink => ink.life > 0);
  for (const g of world.ghosts) g.life -= dt;
  world.ghosts = world.ghosts.filter(g => g.life > 0);
  if (world.banner) { world.banner.life -= dt; if (world.banner.life <= 0) world.banner = null; }
  world.shake *= Math.exp(-9 * dt);
  if (world.shake < 0.05) world.shake = 0;
  for (const p of world.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.97; p.vy *= 0.97; p.life -= dt; }
  world.particles = world.particles.filter(p => p.life > 0);
  for (const p of world.pilots) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  world.pilots = world.pilots.filter(p => p.life > 0);
}
