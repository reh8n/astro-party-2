import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { POWERUPS } from "@/game/powerups";
import { COLORS, MISSILE_BLAST } from "@/game3d/config";
import { getMap3, type MapDef3, type MapId3 } from "@/game3d/maps";
import { pickupKind, type ShipSnap, type SnapMessage } from "@/game3d/protocol";
import type { Event3 } from "@/game3d/types";
import type { Quat, V3 } from "@/game3d/vec";
import { Debris, Particles, Shocks } from "./effects3d";
import {
  astronautModel, blockMaterial, disposeObject, bubbleMaterial, crateTexture, deckTexture, glassTexture, globModel, glowSprite, mineModel, missileModel, windowTexture,
  pickupModel, puddleModel, roundedBox, shipModel, skyTexture, type ShipParts,
} from "./models";

// The 3D view. In "cockpit" mode the camera sits in your own ship; in "overview" mode it circles the room from outside
// (the big screen, and players who are out of the round).
export type ViewMode = "cockpit" | "overview";
// A player's camera: in the cockpit, on the nose ("hood"), or chasing from behind ("outside").
export type Pov = "inside" | "hood" | "outside";
export const POVS: Pov[] = ["inside", "hood", "outside"];
// Your own ship, drawn from where your device says it is (not the server's echo).
type Own = { id: number; p: V3; q: Quat; pov: Pov };
type ShipView = { ship: THREE.Group & { userData: { parts: ShipParts } }; astronaut: THREE.Group; p: THREE.Vector3; q: THREE.Quaternion; seen: boolean; trail: number };
type Tracked = { object: THREE.Object3D; seen: boolean };
const PALETTE = ["#8f9cf0", "#ff9cce", "#7dd6f0", "#ffd36e", "#9ce6a8", "#baa4ff"];
const tmp = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
const vec = (v: V3 | number[], offset = 0) => tmp.set(v[offset], v[offset + 1], v[offset + 2]);

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  map: MapDef3 | null = null;
  private room = new THREE.Group();
  private crates: THREE.Mesh[] = [];
  private hole: THREE.Group | null = null;
  private ships = new Map<number, ShipView>();
  private bullets = new Map<number, Tracked & { v: THREE.Vector3; base: THREE.Vector3 }>();
  private missiles = new Map<number, Tracked>();
  private mines = new Map<number, Tracked>();
  private globs = new Map<number, Tracked>();
  private puddles = new Map<number, Tracked>();
  private pickups = new Map<number, Tracked>();
  private beams: THREE.Mesh[] = [];
  private beamGlow: THREE.Mesh[] = [];
  readonly particles = new Particles();
  private shocks = new Shocks();
  private debris = new Debris();
  private flashes: THREE.PointLight[] = [];
  private sun: THREE.DirectionalLight;
  private sky: THREE.Mesh;
  readonly cockpit = new THREE.Group();
  private bulletGeometry = new THREE.SphereGeometry(3.4, 12, 8);
  private bulletMaterials = COLORS.map(color => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.35) }));
  // Resources every bullet shares (never freed while the scene lives).
  private get shared() { return new Set<object>([this.bulletGeometry, ...this.bulletMaterials]); }
  private time = 0;
  private orbit = 0;
  private own: Own | null = null;
  // Outside view: the chase camera's rotation lags the ship a little. look: eased head-turn angles.
  private rig = new THREE.Quaternion();
  private look = { yaw: 0, pitch: 0 };
  quality = 1;

  constructor(canvas: HTMLCanvasElement, readonly mode: ViewMode) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(mode === "cockpit" ? 74 : 46, 1, mode === "cockpit" ? 0.5 : 5, 14000);
    // Shiny materials reflect a soft studio room, which gives the cartoon look its gloss.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();
    // The sky travels with the camera, so it never gets cut off by the far plane (the huge map's big-screen view is far out).
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, depthWrite: false }));
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    this.scene.add(new THREE.HemisphereLight("#cfe0ff", "#3a2d6b", 1.25));
    this.sun = new THREE.DirectionalLight("#fff1dc", 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 1.5;
    this.scene.add(this.sun, this.sun.target);
    for (let i = 0; i < 3; i++) { const light = new THREE.PointLight("#ffffff", 0, 700, 1.4); this.flashes.push(light); this.scene.add(light); }
    this.scene.add(this.room, this.particles.points, this.shocks.group, this.debris.group, this.camera);
    if (mode === "cockpit") this.buildCockpit();
    const beamGeometry = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    beamGeometry.translate(0, 0.5, 0); beamGeometry.rotateX(Math.PI / 2);
    for (let i = 0; i < 48; i++) {
      const core = new THREE.Mesh(beamGeometry, new THREE.MeshBasicMaterial({ color: "#eaffff" }));
      const glow = new THREE.Mesh(beamGeometry, new THREE.MeshBasicMaterial({ color: POWERUPS.laser.color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
      core.visible = glow.visible = false;
      this.beams.push(core); this.beamGlow.push(glow);
      this.scene.add(core, glow);
    }
  }

  resize(width: number, height: number) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.quality);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.particles.setViewportHeight(height * this.renderer.getPixelRatio());
  }
  // Drop shadows and resolution when the device can't keep up.
  lowerQuality() {
    if (this.quality <= 0.6) return false;
    this.quality = this.quality > 0.85 ? 0.75 : 0.6;
    if (this.quality <= 0.6) this.renderer.shadowMap.enabled = false;
    const size = this.renderer.getSize(new THREE.Vector2());
    this.resize(size.x, size.y);
    return true;
  }

  // ---------- The room ----------
  setMap(id: MapId3) {
    if (this.map?.id === id) return;
    const map = getMap3(id);
    this.map = map;
    disposeObject(this.room); this.room.clear(); this.crates = []; this.hole = null;
    const [w, h, d] = map.size;
    // Deck.
    const deck = deckTexture(map.floor, map.accent);
    deck.repeat.set(w / 400, d / 400);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: deck, roughness: 0.75, metalness: 0.05 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(w / 2, 0, d / 2); floor.receiveShadow = true;
    this.room.add(floor);
    // Glass walls and ceiling, facing inward so the big screen sees straight through the near ones.
    const glass = (width: number, height: number, position: V3, rotation: [number, number, number]) => {
      const texture = glassTexture().clone();
      texture.needsUpdate = true;
      texture.repeat.set(width / 200, height / 200);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, color: map.accent, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
      const tint = new THREE.Mesh(pane.geometry, new THREE.MeshBasicMaterial({ color: "#6b7dff", transparent: true, opacity: 0.05, depthWrite: false }));
      for (const m of [pane, tint]) { m.position.set(...position); m.rotation.set(...rotation); this.room.add(m); }
    };
    glass(w, h, [w / 2, h / 2, 0], [0, 0, 0]);
    glass(w, h, [w / 2, h / 2, d], [0, Math.PI, 0]);
    glass(d, h, [0, h / 2, d / 2], [0, Math.PI / 2, 0]);
    glass(d, h, [w, h / 2, d / 2], [0, -Math.PI / 2, 0]);
    glass(w, d, [w / 2, h, d / 2], [Math.PI / 2, 0, 0]);
    // Frame: rounded bars on every edge, with glowing beacons in the corners.
    const frame = new THREE.MeshStandardMaterial({ color: "#d9dcff", roughness: 0.3, metalness: 0.5 });
    const bar = (a: V3, b: V3, radius = 9) => {
      const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), length = start.distanceTo(end);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 16), frame);
      mesh.position.copy(start).lerp(end, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(start).normalize());
      mesh.castShadow = true;
      this.room.add(mesh);
    };
    const corners: V3[] = [[0, 0, 0], [w, 0, 0], [w, 0, d], [0, 0, d]];
    corners.forEach((c, i) => {
      const n = corners[(i + 1) % 4];
      bar(c, n); bar([c[0], h, c[2]], [n[0], h, n[2]]); bar(c, [c[0], h, c[2]]);
      const beacon = glowSprite(map.accent, 120, 0.9);
      beacon.position.set(c[0], h, c[2]);
      this.room.add(beacon);
    });
    for (let x = 400; x < w; x += 400) { bar([x, 0, 0], [x, h, 0], 4); bar([x, 0, d], [x, h, d], 4); bar([x, h, 0], [x, h, d], 4); }
    for (let z = 400; z < d; z += 400) { bar([0, 0, z], [0, h, z], 4); bar([w, 0, z], [w, h, z], 4); }
    // Cover.
    map.blocks.forEach((b, i) => {
      let material = blockMaterial(i === 0 ? map.block : PALETTE[i % PALETTE.length]);
      if (map.city) {
        // Pastel skyscrapers with glowing windows, the pattern sized to each tower.
        const windows = windowTexture().clone();
        windows.needsUpdate = true;
        windows.repeat.set(Math.max(1, Math.round(Math.max(b.s[0], b.s[2]) / 70)), Math.max(1, Math.round(b.s[1] / 70)));
        material = new THREE.MeshStandardMaterial({ color: PALETTE[i % PALETTE.length], map: windows, emissive: "#ffffff", emissiveMap: windows, emissiveIntensity: 0.28, roughness: 0.5 });
      }
      const mesh = new THREE.Mesh(roundedBox(b.s[0], b.s[1], b.s[2]), material);
      mesh.position.set(...b.c); mesh.castShadow = mesh.receiveShadow = true;
      this.room.add(mesh);
    });
    const crateMaterial = new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.7 });
    for (const b of map.crates) {
      const mesh = new THREE.Mesh(roundedBox(b.s[0], b.s[1], b.s[2]), crateMaterial.clone());
      mesh.position.set(...b.c); mesh.castShadow = mesh.receiveShadow = true;
      this.room.add(mesh); this.crates.push(mesh);
    }
    if (map.hole) this.buildHole(map);
    // Sun above the room, shadows covering all of it.
    const center = new THREE.Vector3(w / 2, 0, d / 2), span = Math.max(w, d) * 0.75;
    this.sun.position.set(w / 2 + 500, h + 1600, d / 2 + 350);
    this.sun.target.position.copy(center);
    Object.assign(this.sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 100, far: h + 3200 });
    this.sun.shadow.camera.updateProjectionMatrix();
    for (const view of this.ships.values()) { view.ship.visible = view.astronaut.visible = false; this.scaleForView(view); }
  }
  // From outside the room ships would be specks: draw them bigger there (and bigger still in the huge map).
  private scaleForView(view: ShipView) {
    if (this.mode !== "overview") return;
    const k = Math.min(2, Math.max(1, Math.max(...(this.map?.size ?? [1600, 0, 1600])) / 1600));
    view.ship.scale.setScalar(1.8 * k); view.astronaut.scale.setScalar(2.2 * k);
  }
  private buildHole(map: MapDef3) {
    const hole = map.hole!, group = new THREE.Group();
    group.position.set(...hole.c);
    group.add(new THREE.Mesh(new THREE.SphereGeometry(hole.core, 40, 24), new THREE.MeshBasicMaterial({ color: "#000000" })));
    const rim = new THREE.Mesh(new THREE.SphereGeometry(hole.core * 1.25, 40, 24), bubbleMaterial("#b388ff", 1.6, 1.4));
    group.add(rim);
    group.add(glowSprite("#9b6bff", hole.core * 7, 0.8));
    // Accretion disc: a glowing spiral, tilted, spinning.
    const [c, g] = (() => { const el = document.createElement("canvas"); el.width = el.height = 512; return [el, el.getContext("2d")!] as const; })();
    const gradient = g.createRadialGradient(256, 256, 60, 256, 256, 256);
    gradient.addColorStop(0, "rgba(255,240,255,1)"); gradient.addColorStop(0.35, "rgba(214,140,255,.8)"); gradient.addColorStop(0.7, "rgba(117,120,255,.35)"); gradient.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gradient; g.fillRect(0, 0, 512, 512);
    g.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 9; i++) { g.lineWidth = 10 + i; g.strokeStyle = "rgba(0,0,0,.45)"; g.beginPath(); for (let t = 0; t < 1; t += 0.01) { const a = i * 0.7 + t * 5, r = 70 + t * 190; g.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r); } g.stroke(); }
    const discTexture = new THREE.CanvasTexture(c);
    discTexture.colorSpace = THREE.SRGBColorSpace;
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(hole.core * 8, hole.core * 8), new THREE.MeshBasicMaterial({ map: discTexture, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    disc.rotation.x = -Math.PI / 2 + 0.35;
    disc.name = "disc";
    group.add(disc);
    // The pull's reach, as a faint bubble.
    group.add(new THREE.Mesh(new THREE.SphereGeometry(hole.reach, 48, 24), bubbleMaterial("#7f6bff", 3, 0.25)));
    this.room.add(group);
    this.hole = group;
  }

  // ---------- First person ----------
  // The inside of your own ship: canopy frame, nose and a little dashboard, fixed to the camera.
  private buildCockpit() {
    const metal = new THREE.MeshPhysicalMaterial({ color: "#2c3266", roughness: 0.35, metalness: 0.3, clearcoat: 0.6 });
    const frame = (a: THREE.Vector3, b: THREE.Vector3, radius: number) => {
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, a.distanceTo(b), 4, 12), metal);
      mesh.position.copy(a).lerp(b, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      this.cockpit.add(mesh);
    };
    // Canopy struts out at the edges of the view, so they frame it without blocking it.
    frame(new THREE.Vector3(-3.6, -2.2, -2.4), new THREE.Vector3(-2.7, 2.4, -3.2), 0.12);
    frame(new THREE.Vector3(3.6, -2.2, -2.4), new THREE.Vector3(2.7, 2.4, -3.2), 0.12);
    frame(new THREE.Vector3(-2.7, 2.4, -3.2), new THREE.Vector3(2.7, 2.4, -3.2), 0.1);
    // Dashboard along the bottom edge, and the ship's nose poking out ahead, low in the view.
    const dash = new THREE.Mesh(roundedBox(7, 1, 1.6), metal);
    dash.position.set(0, -2.75, -2.7); dash.rotation.x = -0.3;
    this.cockpit.add(dash);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.1 }));
    nose.scale.set(1.1, 0.38, 3.2);
    nose.position.set(0, -3.3, -5.6);
    nose.name = "nose";
    this.cockpit.add(nose);
    for (const side of [-1, 1]) {
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshBasicMaterial({ color: side < 0 ? "#75dcec" : "#c4f56b", transparent: true, opacity: 0.85 }));
      screen.position.set(side * 2.2, -2.2, -2.42); screen.rotation.x = -0.3 - Math.PI / 12;
      this.cockpit.add(screen);
    }
    this.cockpit.traverse(o => { o.renderOrder = 5; });
    // Fixed to the ship (not the camera), so turning your head shows the canopy from the side.
    this.scene.add(this.cockpit);
  }
  setCockpit(color: string, visible: boolean) {
    this.cockpit.visible = visible;
    const nose = this.cockpit.getObjectByName("nose") as THREE.Mesh | undefined;
    if (nose) (nose.material as THREE.MeshPhysicalMaterial).color.set(color);
  }
  // Place the camera for your own ship. look: right stick (-1..1 each way), eased in, and back to centre when let go.
  // fovKick widens the view while dashing. lookFeel is the player's LOOK sensitivity (0.5–2): both how far and how fast the head turns.
  setPlayerCamera(id: number, p: V3, q: Quat, pov: Pov, look: { x: number; y: number }, dt: number, fovKick = 0, lookFeel = 1) {
    this.own = { id, p, q, pov };
    const ship = new THREE.Quaternion(q[0], q[1], q[2], q[3]), ease = 1 - Math.exp(-10 * lookFeel * dt);
    const yaw = Math.max(-3, Math.min(3, -look.x * (pov === "outside" ? 2.8 : 2.2) * lookFeel)), pitch = Math.max(-1.45, Math.min(1.45, look.y * (pov === "outside" ? 0.9 : 1.1) * lookFeel));
    this.look.yaw += (yaw - this.look.yaw) * ease;
    this.look.pitch += (pitch - this.look.pitch) * ease;
    const head = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.look.pitch, this.look.yaw, 0, "YXZ"));
    if (pov === "outside") {
      // Behind and above, the rig swinging after the ship so turns read clearly.
      if (this.rig.angleTo(ship) > 1.2) this.rig.copy(ship); else this.rig.slerp(ship, 1 - Math.exp(-6 * dt));
      const view = this.rig.clone().multiply(head).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.16, 0, 0)));
      this.camera.quaternion.copy(view);
      this.camera.position.set(p[0], p[1], p[2]).add(tmp.set(0, 0, 120).applyQuaternion(view)).add(new THREE.Vector3(0, 18, 0).applyQuaternion(this.rig));
      if (this.map) for (let i = 0; i < 3; i++) this.camera.position.setComponent(i, Math.max(8, Math.min(this.map.size[i] - 8, this.camera.position.getComponent(i))));
    } else {
      this.rig.copy(ship);
      this.camera.quaternion.copy(ship).multiply(head);
      // Hood: perched on top of the canopy, tipped down a touch so the glass and nose sit in the lower view like a car bonnet.
      if (pov === "hood") this.camera.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.15));
      this.camera.position.set(p[0], p[1], p[2]).add((pov === "hood" ? tmp.set(0, 14.5, -1) : tmp.set(0, 4, 0)).applyQuaternion(ship));
    }
    // The cockpit sits where your head is in the ship.
    this.cockpit.position.set(p[0], p[1], p[2]).add(tmp.set(0, 4, 0).applyQuaternion(ship));
    this.cockpit.quaternion.copy(ship);
    const fov = (pov === "outside" ? 70 : 74) + fovKick;
    if (Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov += (fov - this.camera.fov) * 0.2; this.camera.updateProjectionMatrix(); }
  }
  clearPlayerCamera() { this.own = null; }
  // True while the player is turning their head away from straight ahead.
  isLooking() { return Math.abs(this.look.yaw) > 0.12 || Math.abs(this.look.pitch) > 0.12; }
  // Circle the room from outside, looking down at it.
  setOverview(dt: number) {
    if (!this.map) return;
    this.orbit += dt * 0.07;
    const [w, h, d] = this.map.size, radius = Math.max(w, d) * 1.32;
    this.camera.position.set(w / 2 + Math.cos(this.orbit) * radius, h * 1.55, d / 2 + Math.sin(this.orbit) * radius);
    this.camera.lookAt(w / 2, h * 0.32, d / 2);
  }

  // ---------- Syncing with the server ----------
  private shipView(id: number) {
    let view = this.ships.get(id);
    if (!view) {
      const color = COLORS[id];
      view = { ship: shipModel(color), astronaut: astronautModel(color), p: new THREE.Vector3(), q: new THREE.Quaternion(), seen: false, trail: 0 };
      view.ship.visible = view.astronaut.visible = false;
      this.scaleForView(view);
      this.scene.add(view.ship, view.astronaut);
      this.ships.set(id, view);
    }
    return view;
  }
  // Show everything in a snapshot. age: seconds since it arrived (moving things are carried forward by their velocity).
  // own: your seat (your ship isn't drawn in cockpit mode; the camera is in it).
  sync(snap: SnapMessage, age: number, own: number | null, dt: number) {
    const ahead = Math.min(age, 0.12);
    for (const view of this.ships.values()) view.seen = false;
    for (const s of snap.ships) this.syncShip(s, ahead, own, dt);
    for (const [id, view] of this.ships) if (!view.seen) { view.ship.visible = view.astronaut.visible = false; if (!snap.ships.some(s => s.id === id)) view.p.set(0, -1e5, 0); }
    // Bullets: straight lines, so they're placed exactly from the last snapshot.
    for (const b of this.bullets.values()) b.seen = false;
    for (const t of snap.bullets) {
      const [id, owner] = t;
      let b = this.bullets.get(id);
      if (!b) {
        const object = new THREE.Group();
        const core = new THREE.Mesh(this.bulletGeometry, this.bulletMaterials[owner] ?? this.bulletMaterials[0]);
        core.scale.set(1, 1, 2.6);
        object.add(core, glowSprite(COLORS[owner] ?? "#ffffff", 34, 0.95));
        this.scene.add(object);
        b = { object, seen: true, v: new THREE.Vector3(), base: new THREE.Vector3() };
        this.bullets.set(id, b);
      }
      b.seen = true;
      b.base.set(t[2], t[3], t[4]); b.v.set(t[5], t[6], t[7]);
      b.object.position.copy(b.base).addScaledVector(b.v, ahead);
      b.object.lookAt(tmp.copy(b.object.position).add(b.v));
    }
    this.prune(this.bullets);
    this.syncSet(this.missiles, snap.missiles, () => missileModel(), (object, t) => {
      object.position.set(t[2] + t[5] * 700 * ahead, t[3] + t[6] * 700 * ahead, t[4] + t[7] * 700 * ahead);
      object.lookAt(tmp.set(object.position.x + t[5], object.position.y + t[6], object.position.z + t[7]));
      if (Math.random() < 0.8) this.particles.emit(object.position.x, object.position.y, object.position.z, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, new THREE.Color("#c9cbe0"), 14, 0.6, 0.5);
    });
    this.syncSet(this.mines, snap.mines, () => mineModel(), (object, t) => {
      object.position.set(t[2], t[3], t[4]);
      object.rotation.y += dt * 0.8;
      const light = object.userData.light as THREE.Sprite, rate = t[5] === 2 ? 14 : t[5] === 1 ? 3 : 0;
      light.visible = rate === 0 || Math.sin(this.time * rate) > 0;
    });
    this.syncSet(this.globs, snap.globs, () => globModel(), (object, t) => object.position.set(t[1], t[2], t[3]));
    this.syncSet(this.puddles, snap.puddles, t => puddleModel(t[5], t[0]), (object, t) => {
      object.position.set(t[2], t[3], t[4]);
      const fade = Math.min(1, t[6] / 0.6);
      object.children.forEach(child => { const s = child.userData.phase as number; child.scale.setScalar((child.userData.base ??= child.scale.x) * (0.92 + Math.sin(this.time * 2 + s) * 0.08) * fade); });
    });
    this.syncSet(this.pickups, snap.pickups, t => pickupModel(pickupKind(t[1])), (object, t) => {
      object.position.set(t[2], t[3] + Math.sin(this.time * 2 + t[0]) * 6, t[4]);
      object.children[0].rotation.set(this.time * 0.7, this.time * 1.1, 0);
    });
    this.crates.forEach((mesh, i) => {
      const hp = snap.crates[i] ?? 2;
      mesh.visible = hp > 0;
      (mesh.material as THREE.MeshStandardMaterial).emissive.set(hp === 1 ? "#ff5f6d" : "#000000");
      (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = hp === 1 ? 0.25 + Math.sin(this.time * 8) * 0.1 : 0;
    });
    // Laser beams as glowing tubes along their (maybe bent) path.
    let used = 0;
    for (const beam of snap.beams) for (let i = 3; i + 2 < beam.pts.length && used < this.beams.length; i += 3) {
      const a = new THREE.Vector3(beam.pts[i - 3], beam.pts[i - 2], beam.pts[i - 1]), b = new THREE.Vector3(beam.pts[i], beam.pts[i + 1], beam.pts[i + 2]);
      // Start your own beam just ahead of the camera.
      if (beam.o === own && i === 3) a.lerp(b, Math.min(0.9, 30 / Math.max(1, a.distanceTo(b))));
      for (const [mesh, radius] of [[this.beams[used], 2.4], [this.beamGlow[used], 9]] as const) {
        mesh.visible = true; mesh.position.copy(a); mesh.lookAt(b); mesh.scale.set(radius, radius, a.distanceTo(b));
      }
      used++;
    }
    for (let i = used; i < this.beams.length; i++) this.beams[i].visible = this.beamGlow[i].visible = false;
  }
  private syncShip(s: ShipSnap, ahead: number, own: number | null, dt: number) {
    const view = this.shipView(s.id);
    view.seen = true;
    if (!s.a) { view.ship.visible = view.astronaut.visible = false; return; }
    const target = new THREE.Vector3(s.p[0] + s.v[0] * ahead, s.p[1] + s.v[1] * ahead, s.p[2] + s.v[2] * ahead);
    const targetQ = tmpQ.set(s.q[0], s.q[1], s.q[2], s.q[3]);
    // Ease toward where the ship is (snap if it jumped: teleports, rebuilds).
    if (view.p.distanceTo(target) > 160 || !view.ship.visible && !view.astronaut.visible) { view.p.copy(target); view.q.copy(targetQ); }
    else { view.p.lerp(target, 1 - Math.exp(-22 * dt)); view.q.slerp(targetQ, 1 - Math.exp(-20 * dt)); }
    const mine = this.mode === "cockpit" && s.id === own;
    // Your own ship follows your device exactly; it's hidden from the inside view (the camera is in it).
    const self = mine ? this.own : null;
    if (self) { view.p.set(...self.p); view.q.set(...self.q); }
    const hidden = mine && (!self || self.pov === "inside" || (self.pov === "hood" && !!s.pl));
    view.ship.visible = !s.pl && !hidden;
    view.astronaut.visible = !!s.pl && !hidden;
    const body = s.pl ? view.astronaut : view.ship;
    body.position.copy(view.p); body.quaternion.copy(view.q);
    if (s.pl) { view.astronaut.rotateX(Math.sin(this.time * 1.7 + s.id) * 0.3); view.astronaut.rotateZ(Math.sin(this.time * 1.3 + s.id) * 0.25); return; }
    const parts = view.ship.userData.parts, flicker = 0.85 + Math.random() * 0.3, speed = Math.hypot(...s.v);
    for (const flame of parts.flames) flame.scale.set(1, 0.25 + s.th * 1.3 * flicker + (s.sp > 0 ? 0.6 : 0), 1);
    parts.bladeLeft.visible = !!s.jl; parts.bladeRight.visible = !!s.jr; parts.cannons.visible = !!s.c;
    parts.strobe.visible = (this.time * 1.4 + s.id * 0.37) % 1 < 0.12;
    parts.shield.visible = s.ff > 0 && (s.ff > 1 || Math.sin(this.time * 20) > 0);
    // Spawn protection blinks the hull.
    parts.hull.emissive.set(s.sh > 0 && Math.sin(this.time * 18) > 0 ? "#ffffff" : "#000000");
    parts.hull.emissiveIntensity = 0.35;
    // Engine trail (not from the inside view, where it would be behind your head anyway).
    if (!hidden && speed > 40) {
      view.trail += dt * 60;
      const back = tmp.set(0, -1.5, 24).applyQuaternion(view.q).add(view.p);
      const color = new THREE.Color(COLORS[s.id]).lerp(new THREE.Color("#ffffff"), 0.3);
      while (view.trail >= 1) { view.trail--; this.particles.emit(back.x, back.y, back.z, -s.v[0] * 0.1, -s.v[1] * 0.1, -s.v[2] * 0.1, color, 9, 0.5, 2); }
    }
  }
  private syncSet(map: Map<number, Tracked>, rows: number[][], make: (row: number[]) => THREE.Object3D, place: (object: THREE.Object3D, row: number[]) => void) {
    for (const t of map.values()) t.seen = false;
    for (const row of rows) {
      let tracked = map.get(row[0]);
      if (!tracked) { tracked = { object: make(row), seen: true }; this.scene.add(tracked.object); map.set(row[0], tracked); }
      tracked.seen = true;
      place(tracked.object, row);
    }
    this.prune(map);
  }
  private prune(map: Map<number, Tracked>) {
    for (const [id, t] of map) if (!t.seen) { this.scene.remove(t.object); disposeObject(t.object, this.shared); map.delete(id); }
  }
  // Where a ship is drawn right now (for name tags and radar).
  shipPosition(id: number) { return this.ships.get(id)?.p; }

  // ---------- One-off effects ----------
  flash(at: THREE.Vector3, color: string, intensity: number) {
    const light = this.flashes.find(l => l.intensity < 0.1) ?? this.flashes[0];
    light.position.copy(at); light.color.set(color); light.intensity = intensity;
  }
  effect(e: Event3, wasPilot: (id: number) => boolean) {
    if (!e.p) return;
    const at = new THREE.Vector3(...e.p), color = e.target !== undefined ? COLORS[e.target] : e.player !== undefined ? COLORS[e.player] : "#ffffff";
    switch (e.type) {
      case "hit": case "eject": {
        const pilot = e.type === "hit" && e.target !== undefined && wasPilot(e.target);
        this.particles.burst(at, color, pilot ? 40 : 90, pilot ? 160 : 320, pilot ? 10 : 16, 0.9);
        this.particles.burst(at, "#fff4d6", pilot ? 20 : 50, pilot ? 120 : 220, 12, 0.5);
        if (!pilot) this.debris.spawn(at, color, 12, 260, 5);
        this.shocks.spawn(at, color, 10, pilot ? 70 : 140, 0.5);
        this.flash(at, color, pilot ? 3 : 7);
        break;
      }
      case "blast": {
        const radius = e.r ?? MISSILE_BLAST;
        this.particles.burst(at, "#ffd36e", 120, radius * 2.4, 22, 0.9);
        this.particles.burst(at, POWERUPS.missile.color, 60, radius * 1.6, 18, 0.8);
        this.shocks.spawn(at, "#ffcf9a", 10, radius, 0.45);
        this.flash(at, "#ffb36b", 9);
        break;
      }
      case "block": this.shocks.spawn(at, POWERUPS.shield.color, 20, 60, 0.4); this.particles.burst(at, POWERUPS.shield.color, 30, 200, 10, 0.5); break;
      case "armor": case "spark": this.particles.burst(at, e.type === "armor" ? "#ffffff" : color, 10, 140, 7, 0.35); break;
      case "pickup": this.shocks.spawn(at, POWERUPS[e.kind ?? "speed"].color, 10, 70, 0.45); this.particles.burst(at, POWERUPS[e.kind ?? "speed"].color, 30, 180, 10, 0.6); break;
      case "rebuild": this.shocks.spawn(at, color, 90, 20, 0.5); this.particles.burst(at, color, 40, 160, 10, 0.6); break;
      case "crate": this.debris.spawn(at, "#e09a4a", 14, 260, 14); this.particles.burst(at, "#ffd36e", 40, 220, 14, 0.6); break;
      case "void": this.particles.burst(at, "#b388ff", 80, 240, 14, 1); this.flash(at, "#b388ff", 6); break;
      case "splat": this.particles.burst(at, "#ffffff", 50, 220, 16, 0.7); break;
      case "joust": this.particles.burst(at, POWERUPS.jouster.color, 40, 240, 12, 0.6); break;
      case "swap": this.shocks.spawn(at, POWERUPS.teleport.color, 60, 10, 0.4); break;
      case "scatter": this.shocks.spawn(at, POWERUPS.scatter.color, 10, 120, 0.3); break;
      default: break;
    }
  }

  frame(dt: number) {
    this.time += dt;
    this.particles.update(dt); this.shocks.update(dt); this.debris.update(dt);
    for (const light of this.flashes) light.intensity *= Math.exp(-9 * dt);
    if (this.hole) {
      const disc = this.hole.getObjectByName("disc");
      if (disc) disc.rotation.z += dt * 0.9;
      if (Math.random() < 0.7 && this.map?.hole) {
        // Dust spiralling in.
        const h = this.map.hole, a = Math.random() * Math.PI * 2, r = h.core * (2.5 + Math.random() * 1.5);
        this.particles.emit(h.c[0] + Math.cos(a) * r, h.c[1] + (Math.random() - 0.5) * 20, h.c[2] + Math.sin(a) * r, -Math.sin(a) * 120 - Math.cos(a) * 60, 0, Math.cos(a) * 120 - Math.sin(a) * 60, new THREE.Color("#d9b8ff"), 10, 1.4, 0.2);
      }
    }
  }
  render() { this.sky.position.copy(this.camera.position); this.renderer.render(this.scene, this.camera); }
  // Screen position of a world point: x, y in CSS pixels, and whether it's in front of the camera.
  project(p: THREE.Vector3, width: number, height: number) {
    const v = tmp.copy(p).project(this.camera);
    const local = p.clone().applyMatrix4(this.camera.matrixWorldInverse);
    return { x: (v.x + 1) / 2 * width, y: (1 - v.y) / 2 * height, front: local.z < 0 };
  }
  dispose() {
    disposeObject(this.scene, this.shared);
    this.bulletGeometry.dispose(); for (const material of this.bulletMaterials) material.dispose();
    this.renderer.dispose();
  }
}
