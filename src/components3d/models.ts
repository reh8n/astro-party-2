import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { ART_COLORS, POWERUP_ART } from "@/game/art";
import { POWERUPS } from "@/game/powerups";
import type { PowerupKind } from "@/game/types";

// Smooth cartoon models built from code: shiny rounded ships in each player's color, little astronauts, pickups and props.
// Everything faces -z (the nose), with y up.

const textureCache = new Map<string, THREE.Texture>();
function cached(key: string, make: () => THREE.Texture) {
  let texture = textureCache.get(key);
  if (!texture) { texture = make(); textureCache.set(key, texture); }
  return texture;
}
// Free the GPU memory held by everything under root (geometries, materials, their textures). Cached textures stay
// (other objects share them), as does anything listed in keep.
export function disposeObject(root: THREE.Object3D, keep: ReadonlySet<object> = new Set()) {
  const shared = new Set<object>([...textureCache.values(), ...keep]);
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && !shared.has(mesh.geometry)) mesh.geometry.dispose();
    const materials = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
    for (const material of materials) {
      if (shared.has(material)) continue;
      for (const value of Object.values(material)) if (value instanceof THREE.Texture && !shared.has(value)) value.dispose();
      material.dispose();
    }
  });
}
function canvas(width: number, height: number) {
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  return [c, c.getContext("2d")!] as const;
}

// A soft round glow, white in the middle, used for halos, flares, bullets and particles.
export function glowTexture() {
  return cached("glow", () => {
    const [c, g] = canvas(128, 128);
    const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "rgba(255,255,255,1)"); gradient.addColorStop(0.25, "rgba(255,255,255,.75)");
    gradient.addColorStop(0.6, "rgba(255,255,255,.18)"); gradient.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gradient; g.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
}
export function glowSprite(color: string, size: number, opacity = 1) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  sprite.scale.setScalar(size);
  return sprite;
}

// Deck plating: rounded tiles with a bright stripe every few tiles.
export function deckTexture(base: string, accent: string) {
  return cached(`deck-${base}-${accent}`, () => {
    const [c, g] = canvas(512, 512);
    const tile = 128;
    g.fillStyle = new THREE.Color(base).multiplyScalar(0.7).getStyle(); g.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
      const shade = new THREE.Color(base).offsetHSL(0, 0, ((x + y) % 2) * 0.025);
      g.fillStyle = shade.getStyle();
      g.beginPath(); g.roundRect(x * tile + 5, y * tile + 5, tile - 10, tile - 10, 16); g.fill();
      g.fillStyle = "rgba(255,255,255,.06)";
      g.beginPath(); g.roundRect(x * tile + 12, y * tile + 12, tile - 24, 10, 5); g.fill();
      g.fillStyle = "rgba(0,0,0,.18)";
      g.beginPath(); g.arc(x * tile + 20, y * tile + tile - 20, 4, 0, Math.PI * 2); g.arc(x * tile + tile - 20, y * tile + tile - 20, 4, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = accent; g.globalAlpha = 0.55;
    g.fillRect(0, 254, 512, 4); g.fillRect(254, 0, 4, 512);
    g.globalAlpha = 1;
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  });
}
// Glass walls: a faint grid with brighter edges.
export function glassTexture() {
  return cached("glass", () => {
    const [c, g] = canvas(256, 256);
    g.clearRect(0, 0, 256, 256);
    g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = 3; g.strokeRect(1.5, 1.5, 253, 253);
    g.strokeStyle = "rgba(255,255,255,.18)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
    const texture = new THREE.CanvasTexture(c);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  });
}
// Space outside the glass: a deep gradient, soft nebulas, a ringed planet and a lot of stars (equirectangular).
export function skyTexture() {
  return cached("sky", () => {
    const [c, g] = canvas(2048, 1024);
    const sky = g.createLinearGradient(0, 0, 0, 1024);
    sky.addColorStop(0, "#0a0d2a"); sky.addColorStop(0.5, "#1a1450"); sky.addColorStop(1, "#08091c");
    g.fillStyle = sky; g.fillRect(0, 0, 2048, 1024);
    const nebula = (x: number, y: number, r: number, color: string, alpha: number) => {
      const gradient = g.createRadialGradient(x, y, 0, x, y, r);
      gradient.addColorStop(0, color); gradient.addColorStop(1, "rgba(0,0,0,0)");
      g.globalAlpha = alpha; g.fillStyle = gradient; g.fillRect(x - r, y - r, r * 2, r * 2); g.globalAlpha = 1;
    };
    nebula(420, 380, 360, "#ff7ec8", 0.28); nebula(620, 520, 300, "#5b8cff", 0.3); nebula(1500, 420, 420, "#baa4ff", 0.26);
    nebula(1700, 640, 260, "#75dcec", 0.22); nebula(1050, 300, 240, "#ff987d", 0.16);
    let seed = 7;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 2600; i++) {
      const x = random() * 2048, y = random() * 1024, size = random() < 0.04 ? 2.2 : random() * 1.3 + 0.3;
      g.fillStyle = `rgba(255,255,255,${0.35 + random() * 0.65})`;
      g.beginPath(); g.arc(x, y, size, 0, Math.PI * 2); g.fill();
    }
    // A big friendly ringed planet.
    const px = 1260, py = 600, pr = 120;
    const planet = g.createRadialGradient(px - 40, py - 50, 10, px, py, pr);
    planet.addColorStop(0, "#ffd9a0"); planet.addColorStop(0.6, "#ff987d"); planet.addColorStop(1, "#7b3f6b");
    g.strokeStyle = "rgba(255,230,190,.55)"; g.lineWidth = 10;
    g.beginPath(); g.ellipse(px, py, pr * 1.9, pr * 0.45, -0.25, Math.PI, Math.PI * 2); g.stroke();
    g.fillStyle = planet; g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(px, py, pr * 1.9, pr * 0.45, -0.25, 0, Math.PI); g.stroke();
    nebula(300, 760, 70, "#c4f56b", 0.9);
    g.fillStyle = "#9fd45a"; g.beginPath(); g.arc(300, 760, 34, 0, Math.PI * 2); g.fill();
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.mapping = THREE.EquirectangularReflectionMapping;
    return texture;
  });
}
// Skyscraper windows: a grid of panes, some lit warm, some cool, on a pale frame (also used as the glow map).
export function windowTexture() {
  return cached("windows", () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = "#c9cdf0"; g.fillRect(0, 0, 256, 256);
    let seed = 3;
    const roll = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
      const lit = roll();
      g.fillStyle = lit > 0.62 ? "#ffe9a8" : lit > 0.4 ? "#9fe8ff" : "#2c3266";
      g.beginPath(); g.roundRect(x * 64 + 10, y * 64 + 12, 44, 40, 6); g.fill();
    }
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
    return texture;
  });
}
// Wooden-looking supply crate.
export function crateTexture() {
  return cached("crate", () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = "#e09a4a"; g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#c97f34";
    for (let y = 0; y < 256; y += 42) g.fillRect(0, y, 256, 4);
    g.strokeStyle = "#8f5221"; g.lineWidth = 22; g.strokeRect(11, 11, 234, 234);
    g.lineWidth = 18; g.beginPath(); g.moveTo(24, 24); g.lineTo(232, 232); g.stroke();
    g.fillStyle = "#ffd36e"; for (const [x, y] of [[22, 22], [234, 22], [22, 234], [234, 234]]) { g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); }
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  });
}
// The flat game's pixel icon for a pickup, on a bright tile.
export function pickupTexture(kind: PowerupKind) {
  return cached(`pickup-${kind}`, () => {
    const [c, g] = canvas(96, 96);
    g.fillStyle = POWERUPS[kind].color; g.fillRect(0, 0, 96, 96);
    g.fillStyle = "rgba(12,15,40,.88)"; g.beginPath(); g.roundRect(8, 8, 80, 80, 14); g.fill();
    POWERUP_ART[kind].forEach((row, y) => [...row].forEach((code, x) => {
      if (code === ".") return;
      g.fillStyle = ART_COLORS[code]; g.fillRect(12 + x * 6, 12 + y * 6, 6.2, 6.2);
    }));
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    return texture;
  });
}

const shiny = (color: string | THREE.Color, extra: THREE.MeshPhysicalMaterialParameters = {}) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.12, ...extra });
const shadowed = <T extends THREE.Object3D>(object: T) => { object.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return object; };

// A soft see-through bubble that glows at its edges (forcefields, black hole halo).
export function bubbleMaterial(color: string, power = 2.2, strength = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uPower: { value: power }, uStrength: { value: strength } },
    vertexShader: `varying vec3 vNormal; varying vec3 vView;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uPower; uniform float uStrength; varying vec3 vNormal; varying vec3 vView;
      void main() { float rim = pow(1.0 - abs(dot(vNormal, vView)), uPower); gl_FragColor = vec4(uColor * (0.06 + rim * 1.4) * uStrength, (0.03 + rim) * uStrength); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
}

export type ShipParts = { flames: THREE.Mesh[]; bladeLeft: THREE.Object3D; bladeRight: THREE.Object3D; shield: THREE.Mesh; cannons: THREE.Object3D; hull: THREE.MeshPhysicalMaterial; strobe: THREE.Object3D };

// Hull paint on the lathe body (u runs round the hull starting at the top, v from tail to nose): panel lines, rivets,
// a twin spine stripe and a darker nose band. Grey so the player's color shows through it.
function hullTexture() {
  return cached("hull", () => {
    const [c, g] = canvas(512, 512);
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, 512, 512);
    // Spine stripes along the top (u = 0 wraps, so both edges).
    g.fillStyle = "#6f7590";
    for (const x of [10, 22, 490, 502]) g.fillRect(x - 3, 0, 6, 512);
    // Panel seams round the hull and along it.
    g.strokeStyle = "rgba(40,44,70,.55)"; g.lineWidth = 2;
    for (const y of [90, 170, 250, 330, 400]) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
    for (const x of [64, 128, 192, 256, 320, 384, 448]) { g.beginPath(); g.moveTo(x, 90); g.lineTo(x, 400); g.stroke(); }
    g.fillStyle = "rgba(40,44,70,.45)";
    for (let x = 16; x < 512; x += 32) for (const y of [96, 176, 256, 336]) { g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill(); }
    // Darker band behind the nose cone, and a scuffed belly.
    g.fillStyle = "#8a90a8"; g.fillRect(0, 420, 512, 26);
    g.fillStyle = "rgba(0,0,0,.08)"; g.fillRect(180, 0, 152, 512);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  });
}

// One detailed fighter for everyone (colors tell players apart): painted hull with panel lines, framed glass canopy,
// intakes, nose and wing guns, antenna, V-tail, flaps, nav lights and twin afterburners. Nose points -z.
export function shipModel(color: string): THREE.Group & { userData: { parts: ShipParts } } {
  const group = new THREE.Group() as THREE.Group & { userData: { parts: ShipParts } };
  const hull = shiny(color, { map: hullTexture() }), white = shiny("#f4f6ff"), trim = shiny(color);
  const dark = shiny("#2a2f55", { roughness: 0.5 }), gunmetal = shiny("#4b5070", { metalness: 0.6, roughness: 0.35, clearcoat: 0.4 });
  const add = <T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0) => { o.position.set(x, y, z); group.add(o); return o; };
  const capsule = (radius: number, length: number, material: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 6, 14), material);
    m.rotation.x = Math.PI / 2;
    return add(m, x, y, z);
  };
  // Body: a lathe profile along the nose axis, a little flattened.
  const profile = [[0, -20], [5.5, -19.5], [9, -15], [10.4, -6], [9.8, 4], [7.6, 13], [4.6, 20], [1.8, 25], [0, 26.5]].map(([r, y]) => new THREE.Vector2(r, y));
  const body = add(new THREE.Mesh(new THREE.LatheGeometry(profile, 48), hull));
  body.rotation.x = -Math.PI / 2;
  body.scale.set(1, 1, 0.82);
  // Pilot inside: a helmet in the player's color with a gold visor, and the seat back behind it.
  add(new THREE.Mesh(roundedBox(4.6, 5, 1.6), dark), 0, 7.4, -1.2);
  add(new THREE.Mesh(new THREE.SphereGeometry(2.3, 20, 14), shiny("#f4f6ff")), 0, 8.2, -4.4);
  add(new THREE.Mesh(new THREE.SphereGeometry(1.9, 20, 14, -Math.PI / 2 - 1.1, 2.2, 0.9, 1.3), shiny("#ffcf6b", { metalness: 0.7, roughness: 0.1 })), 0, 8.2, -4.9);
  add(new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.35, 6, 20), trim), 0, 7.3, -4.4).rotation.x = Math.PI / 2;
  // Canopy: tinted see-through glass with a frame ring and a centre strut.
  const glass = shiny("#2a4a9a", { roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.42, depthWrite: false, emissive: new THREE.Color("#2b4c9a"), emissiveIntensity: 0.25 });
  const canopy = add(new THREE.Mesh(new THREE.SphereGeometry(5.6, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass), 0, 5.4, -6);
  canopy.scale.set(1, 0.95, 2);
  canopy.renderOrder = 2;
  const ring = add(new THREE.Mesh(new THREE.TorusGeometry(5.7, 0.55, 8, 40), gunmetal), 0, 5.5, -6);
  ring.rotation.x = Math.PI / 2; ring.scale.set(1, 2, 1);
  const strut = add(new THREE.Mesh(new THREE.TorusGeometry(5.35, 0.35, 6, 32, Math.PI), gunmetal), 0, 5.4, -6);
  strut.rotation.y = Math.PI / 2; strut.scale.set(2, 0.95, 1);
  // Side intakes with dark mouths.
  for (const side of [-1, 1]) {
    const intake = add(new THREE.Mesh(roundedBox(4, 4.6, 12), trim), side * 8.6, -1, 1);
    intake.rotation.y = side * 0.08;
    add(new THREE.Mesh(roundedBox(2.6, 3.2, 1), dark), side * 8.9, -1, -5.1);
  }
  // Wings: swept, white, with colored tips, a stripe, flaps along the trailing edge and gun pods at the roots.
  const wingShape = (side: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(side * 6, -4); shape.lineTo(side * 27, 8); shape.quadraticCurveTo(side * 31, 11, side * 29, 15); shape.lineTo(side * 6, 15); shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: true, bevelThickness: 1, bevelSize: 1, bevelSegments: 3, curveSegments: 8 });
    geometry.rotateX(Math.PI / 2);
    geometry.translate(0, 0.8, 0);
    return geometry;
  };
  for (const side of [-1, 1]) {
    add(new THREE.Mesh(wingShape(side), white), 0, -1, 0);
    const stripe = add(new THREE.Mesh(new RoundedBoxGeometry(2.4, 0.4, 9, 1, 0.15), trim), side * 21, 0.35, 8.6);
    stripe.rotation.y = side * -0.5;
    add(new THREE.Mesh(new RoundedBoxGeometry(17, 0.9, 2.2, 1, 0.3), dark), side * 16.5, -1.1, 14.6);
    capsule(1.8, 8, trim, side * 28.5, -0.5, 11);
    add(new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 8), new THREE.MeshBasicMaterial({ color: side < 0 ? "#ff6b7d" : "#7dffb0" })), side * 28.5, -0.5, 6);
    // Wing-root gun: barrel and muzzle.
    capsule(1.1, 10, gunmetal, side * 14, -2.2, -1);
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 1.6, 10), dark), side * 14, -2.2, -7.6).rotation.x = Math.PI / 2;
  }
  // Twin nose guns under the chin.
  for (const side of [-1, 1]) {
    capsule(0.7, 9, gunmetal, side * 3.4, -3.6, -16);
    add(new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), dark), side * 3.4, -3.6, -21);
  }
  // Antenna behind the canopy with a blinking tip.
  const antenna = add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 7, 8), gunmetal), 0, 10.5, 7.5);
  antenna.rotation.x = 0.45;
  const strobe = add(new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 8), new THREE.MeshBasicMaterial({ color: "#ffffff" })), 0, 13.6, 9);
  // V-tail fins, tipped white, and a small belly fin.
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0); finShape.lineTo(8, 10); finShape.quadraticCurveTo(10, 12, 12.5, 11); finShape.lineTo(12, 0); finShape.closePath();
  const finGeometry = new THREE.ExtrudeGeometry(finShape, { depth: 1, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.5, bevelSegments: 2 });
  for (const side of [-1, 1]) {
    const fin = add(new THREE.Mesh(finGeometry, trim), side * 3.4, 4, 6.5);
    fin.rotation.set(0, -Math.PI / 2, side * -0.42);
    const tip = add(new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), white), side * 7.9, 14.4, 17.5);
    tip.scale.set(0.8, 0.8, 2);
  }
  const belly = add(new THREE.Mesh(finGeometry, dark), 0.5, -4.5, 9);
  belly.rotation.set(Math.PI, -Math.PI / 2, 0); belly.scale.set(0.6, 0.45, 1);
  // Engines: pods, ribbed nozzles, glowing cores, and two-layer afterburner flames that grow with the throttle.
  const flames: THREE.Mesh[] = [];
  const outer = new THREE.MeshBasicMaterial({ color: "#5fc8ff", transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
  const inner = new THREE.MeshBasicMaterial({ color: "#e6fdff", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const side of [-1, 1]) {
    capsule(3.4, 10, white, side * 8.5, -1.5, 12);
    const band = add(new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.45, 8, 24), trim), side * 8.5, -1.5, 9);
    band.rotation.y = Math.PI / 2; band.rotation.x = Math.PI / 2;
    const nozzle = add(new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.3, 3.4, 20, 1, true), gunmetal), side * 8.5, -1.5, 19.6);
    nozzle.rotation.x = Math.PI / 2;
    for (let k = 0; k < 2; k++) {
      const rib = add(new THREE.Mesh(new THREE.TorusGeometry(3.05 + k * 0.15, 0.22, 6, 24), dark), side * 8.5, -1.5, 18.6 + k * 1.6);
      rib.rotation.x = Math.PI / 2; rib.rotation.y = Math.PI / 2;
    }
    add(new THREE.Mesh(new THREE.CircleGeometry(2.6, 20), new THREE.MeshBasicMaterial({ color: "#c8fbff" })), side * 8.5, -1.5, 20.8);
    for (const [material, radius, length] of [[outer, 3, 18], [inner, 1.6, 11]] as const) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(radius, length, 16, 1, true), material);
      // Base at the nozzle, tip trailing behind (+z); scale.y stretches it.
      flame.geometry.translate(0, length / 2, 0);
      flame.rotation.x = Math.PI / 2;
      add(flame, side * 8.5, -1.5, 21);
      flames.push(flame);
    }
  }
  // Jouster blades and extra cannons, shown only while you have them.
  const bladeMaterial = shiny("#7dff9a", { emissive: new THREE.Color("#2fbf5a"), emissiveIntensity: 0.9 });
  const blade = (side: number) => {
    const b = add(new THREE.Mesh(new RoundedBoxGeometry(2.4, 3, 54, 2, 1), bladeMaterial), side * 30, -0.5, -13);
    b.visible = false;
    return b;
  };
  const cannons = new THREE.Group();
  for (const side of [-1, 1]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 16, 12), shiny("#e8c27a", { metalness: 0.6 }));
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(side * 21, -1, -4);
    cannons.add(barrel);
  }
  cannons.visible = false;
  group.add(cannons);
  shadowed(group);
  for (const flame of flames) { flame.castShadow = false; flame.receiveShadow = false; }
  const shield = add(new THREE.Mesh(new THREE.SphereGeometry(34, 32, 20), bubbleMaterial(POWERUPS.shield.color)));
  shield.visible = false;
  group.userData.parts = { flames, bladeLeft: blade(-1), bladeRight: blade(1), shield, cannons, hull, strobe };
  return group;
}

// A little astronaut: white suit, colored backpack and stripes, gold visor.
export function astronautModel(color: string) {
  const group = new THREE.Group();
  const suit = shiny("#f4f6ff", { roughness: 0.55, clearcoat: 0.3 }), accent = shiny(color);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(4.2, 5, 8, 16), suit);
  group.add(body);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.9, 8, 24), accent);
  belt.rotation.x = Math.PI / 2; belt.position.y = -1;
  group.add(belt);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(4.6, 24, 16), suit);
  helmet.position.y = 6.5;
  group.add(helmet);
  // A patch of sphere facing forward (-z).
  const visor = new THREE.Mesh(new THREE.SphereGeometry(3.6, 24, 16, -Math.PI / 2 - Math.PI / 2.4, Math.PI / 1.2, Math.PI / 4, Math.PI / 2.2), shiny("#ffcf6b", { metalness: 0.7, roughness: 0.1 }));
  visor.position.set(0, 6.6, -1.4);
  group.add(visor);
  const pack = new THREE.Mesh(new RoundedBoxGeometry(6, 7, 3.4, 2, 1), accent);
  pack.position.set(0, 1.5, 4.4);
  group.add(pack);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(1.4, 4, 6, 10), suit);
    arm.position.set(side * 5.4, 1, 0); arm.rotation.z = side * 0.5;
    group.add(arm);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(1.6, 4, 6, 10), suit);
    leg.position.set(side * 2, -6.5, 0); leg.rotation.z = side * 0.15;
    group.add(leg);
  }
  return shadowed(group);
}

export function pickupModel(kind: PowerupKind) {
  const group = new THREE.Group();
  const map = pickupTexture(kind);
  const cube = new THREE.Mesh(new RoundedBoxGeometry(30, 30, 30, 3, 5), new THREE.MeshStandardMaterial({ map, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 0.55, roughness: 0.4 }));
  cube.castShadow = true;
  group.add(cube);
  group.add(glowSprite(POWERUPS[kind].color, 95, 0.75));
  return group;
}

export function mineModel() {
  const group = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(8, 2), shiny("#3a3f66", { roughness: 0.4 }));
  group.add(shell);
  const spikeMaterial = shiny(POWERUPS.mine.color);
  for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(2.2, 6, 10), spikeMaterial);
    const dir = new THREE.Vector3(...d);
    spike.position.copy(dir).multiplyScalar(9);
    spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    group.add(spike);
  }
  const light = glowSprite("#ff5f8a", 34);
  group.add(light);
  group.userData.light = light;
  return shadowed(group);
}

export function missileModel() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(2.4, 12, 6, 12), shiny("#f4f6ff"));
  body.rotation.x = Math.PI / 2;
  group.add(body);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(2.5, 12, 8), shiny(POWERUPS.missile.color));
  nose.position.z = -7;
  group.add(nose);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(new RoundedBoxGeometry(0.8, 4.5, 4, 1, 0.3), shiny(POWERUPS.missile.color));
    fin.position.set(Math.cos(i * Math.PI / 2) * 2.6, Math.sin(i * Math.PI / 2) * 2.6, 6);
    fin.rotation.z = i * Math.PI / 2;
    group.add(fin);
  }
  const flame = glowSprite("#ffb36b", 22);
  flame.position.z = 10;
  group.add(flame);
  return group;
}

const gooMaterial = () => shiny("#ffffff", { roughness: 0.2, transmission: 0, transparent: true, opacity: 0.72, emissive: new THREE.Color("#c8e8ff"), emissiveIntensity: 0.25 });
export function globModel() {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.SphereGeometry(9, 20, 14), gooMaterial()));
  return group;
}
// A sticky cloud: a cluster of wobbly white blobs filling the glue radius.
export function puddleModel(radius: number, seed: number) {
  const group = new THREE.Group();
  const material = gooMaterial();
  material.opacity = 0.42;
  material.depthWrite = false;
  let s = seed * 9301 + 49297;
  const random = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  for (let i = 0; i < 9; i++) {
    const blob = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), material);
    const d = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize().multiplyScalar(i === 0 ? 0 : radius * (0.3 + random() * 0.3));
    blob.position.copy(d);
    blob.scale.setScalar(radius * (i === 0 ? 0.55 : 0.32 + random() * 0.18));
    blob.userData.phase = random() * Math.PI * 2;
    group.add(blob);
  }
  return group;
}

export function blockMaterial(color: string) { return new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.06 }); }
export function roundedBox(width: number, height: number, depth: number) {
  return new RoundedBoxGeometry(width, height, depth, 3, Math.min(14, Math.min(width, height, depth) / 4));
}
