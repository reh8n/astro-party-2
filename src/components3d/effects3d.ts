import * as THREE from "three";
import { bubbleMaterial, glowTexture, roundedBox } from "./models";

// Explosions, sparks, engine trails and shockwaves. Pools are allocated once and reused.

const MAX_PARTICLES = 4000;
// Soft glowing points that shrink and fade. Positions are updated on the CPU; sizes scale with distance.
export class Particles {
  readonly points: THREE.Points;
  private position = new Float32Array(MAX_PARTICLES * 3);
  private velocity = new Float32Array(MAX_PARTICLES * 3);
  private color = new Float32Array(MAX_PARTICLES * 3);
  private size = new Float32Array(MAX_PARTICLES);
  private start = new Float32Array(MAX_PARTICLES);
  private alpha = new Float32Array(MAX_PARTICLES);
  private life = new Float32Array(MAX_PARTICLES);
  private maxLife = new Float32Array(MAX_PARTICLES);
  private drag = new Float32Array(MAX_PARTICLES);
  private next = 0;
  private material: THREE.ShaderMaterial;
  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("color", new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("alpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: glowTexture() }, uHeight: { value: 800 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; uniform float uHeight; varying vec3 vColor; varying float vAlpha;
        void main() { vColor = color; vAlpha = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(size * projectionMatrix[1][1] * uHeight * 0.5 / max(1.0, -mv.z), 256.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uMap; varying vec3 vColor; varying float vAlpha;
        void main() { vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(vColor * t.rgb, t.a * vAlpha); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
  }
  setViewportHeight(height: number) { this.material.uniforms.uHeight.value = height; }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color, size: number, life: number, drag = 1.5) {
    const i = this.next;
    this.next = (this.next + 1) % MAX_PARTICLES;
    this.position.set([x, y, z], i * 3); this.velocity.set([vx, vy, vz], i * 3); this.color.set([color.r, color.g, color.b], i * 3);
    this.size[i] = size; this.start[i] = size; this.life[i] = life; this.maxLife[i] = life; this.alpha[i] = 1; this.drag[i] = drag;
  }
  // A burst in every direction.
  burst(at: THREE.Vector3, color: string | THREE.Color, count: number, speed: number, size = 10, life = 0.7) {
    const c = new THREE.Color(color);
    for (let n = 0; n < count; n++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), s = speed * (0.35 + Math.random() * 0.65);
      this.emit(at.x, at.y, at.z, Math.cos(a) * r * s, u * s, Math.sin(a) * r * s, c, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.6));
    }
  }
  update(dt: number) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.size[i] = 0; } continue; }
      this.life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt), t = Math.max(0, this.life[i] / this.maxLife[i]);
      for (let a = 0; a < 3; a++) { this.velocity[i * 3 + a] *= k; this.position[i * 3 + a] += this.velocity[i * 3 + a] * dt; }
      this.alpha[i] = t * t; this.size[i] = this.start[i] * (0.4 + 0.6 * t);
    }
    const geometry = this.points.geometry;
    for (const name of ["position", "color", "size", "alpha"]) geometry.getAttribute(name).needsUpdate = true;
  }
}

// Expanding shells that glow at their edges and stay clear in the middle (blasts, pickups, rebuilds).
export class Shocks {
  readonly group = new THREE.Group();
  private pool: { mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>; life: number; maxLife: number; from: number; to: number }[] = [];
  constructor(size = 24) {
    const geometry = new THREE.SphereGeometry(1, 32, 20);
    for (let i = 0; i < size; i++) {
      const mesh = new THREE.Mesh(geometry, bubbleMaterial("#ffffff", 3.2, 0));
      mesh.visible = false;
      this.group.add(mesh);
      this.pool.push({ mesh, life: 0, maxLife: 1, from: 1, to: 1 });
    }
  }
  spawn(at: THREE.Vector3, color: string, from: number, to: number, life: number) {
    const slot = this.pool.find(s => s.life <= 0) ?? this.pool[0];
    Object.assign(slot, { life, maxLife: life, from, to });
    slot.mesh.position.copy(at);
    slot.mesh.material.uniforms.uColor.value.set(color);
    slot.mesh.visible = true;
  }
  update(dt: number) {
    for (const s of this.pool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      const t = 1 - Math.max(0, s.life / s.maxLife), eased = 1 - (1 - t) * (1 - t);
      s.mesh.scale.setScalar(s.from + (s.to - s.from) * eased);
      s.mesh.material.uniforms.uStrength.value = 0.9 * (1 - t);
      if (s.life <= 0) s.mesh.visible = false;
    }
  }
}

// Tumbling hull chunks for wrecks and broken crates.
export class Debris {
  readonly group = new THREE.Group();
  private pool: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; life: number }[] = [];
  constructor(size = 60) {
    const geometry = roundedBox(1, 1, 1);
    for (let i = 0; i < size; i++) {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.4 }));
      mesh.visible = false; mesh.castShadow = true;
      this.group.add(mesh);
      this.pool.push({ mesh, v: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
  }
  spawn(at: THREE.Vector3, color: string, count: number, speed: number, size: number) {
    for (let n = 0; n < count; n++) {
      const slot = this.pool.find(s => s.life <= 0) ?? this.pool[Math.floor(Math.random() * this.pool.length)];
      slot.life = 1.2 + Math.random() * 0.8;
      slot.mesh.position.copy(at);
      slot.mesh.scale.set(size * (0.5 + Math.random()), size * (0.4 + Math.random() * 0.6), size * (0.5 + Math.random()));
      slot.v.randomDirection().multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      slot.spin.set(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4);
      (slot.mesh.material as THREE.MeshStandardMaterial).color.set(Math.random() < 0.3 ? "#f4f6ff" : color);
      slot.mesh.visible = true;
    }
  }
  update(dt: number) {
    for (const s of this.pool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.v.multiplyScalar(Math.exp(-0.8 * dt));
      s.mesh.position.addScaledVector(s.v, dt);
      s.mesh.rotation.x += s.spin.x * dt; s.mesh.rotation.y += s.spin.y * dt; s.mesh.rotation.z += s.spin.z * dt;
      if (s.life < 0.4) s.mesh.scale.multiplyScalar(Math.exp(-6 * dt));
      if (s.life <= 0) s.mesh.visible = false;
    }
  }
}
