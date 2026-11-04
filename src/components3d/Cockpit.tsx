"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { GameAudio } from "@/game/audio";
import { POWERUPS } from "@/game/powerups";
import type { WeaponKind } from "@/game/types";
import { BOT_LEVEL_NAMES, COLOR_NAMES, COLORS, GLUE_SLOW, KMH, MAX_SHOTS, SPEED_MULTIPLIER, START_THROTTLE } from "@/game3d/config";
import { stepFlight, type Body } from "@/game3d/flight";
import { getMap3 } from "@/game3d/maps";
import { pickupKind, type MetaMessage, type ServerMessage, type SnapMessage } from "@/game3d/protocol";
import { forwardOf, length, type V3 } from "@/game3d/vec";
import { canFullscreen, guardBackSwipe, isFullscreen, keepAwake, onFullscreenChange, setUpAppShell, toggleFullscreen } from "@/components/appShell";
import { PowerupIcon } from "@/components/Icons";
import { PadTester } from "@/components/PadTester";
import { PhonePanel, usePhones } from "@/components/PhonePanel";
import { Controls } from "./controls";
import { adminItems, type MenuItem } from "./adminMenu";
import { bannerFromSnap, bannerPhaseChange, EVENT_BANNER_MS, FEED_MS, noBanner, stillShown, worldBannerOn, type BannerState } from "./banners";
import { buttonNames, type Names, type PadKind, type ViewButton } from "./buttonNames";
import { DEFAULT_SENS, loadSens, saveSens, SENS_MAX, SENS_MIN, SENS_ROWS, SENS_STEP, sensPercent, stepSens, clampSens, type Sens, type SensKey } from "./sensitivity";
import { drawFlightHud, drawLock, drawMiniMap, drawTags, type Blip, type LockMark } from "./hud";
import { Link, saveToken, type LinkState } from "./net";
import * as THREE from "three";
import { POVS, SceneView, type Pov } from "./scene";
import "./three-d.css";

// A player's own device: their cockpit in first person, flown with a PS controller. The Mac decides hits and scores.
type Hud = {
  flying: boolean; alive: boolean; pilot: boolean; pilotTime: number; shots: number; weapon: WeaponKind | null; ammo: number;
  forceField: number; speedTime: number; jouster: boolean; cannons: boolean; throttle: number; speed: number; reversed: boolean; protectedFor: number;
  pov: Pov; viewButton: ViewButton; leveling: boolean;
};
const noHud: Hud = { flying: false, alive: false, pilot: false, pilotTime: 0, shots: MAX_SHOTS, weapon: null, ammo: 0, forceField: 0, speedTime: 0, jouster: false, cannons: false, throttle: 0, speed: 0, reversed: false, protectedFor: 0, pov: "inside", viewButton: "TOUCHPAD", leveling: false };
const POV_NAMES: Record<Pov, string> = { inside: "INSIDE", hood: "HOOD", outside: "OUTSIDE" };
// at: when this device first showed it (texts always run out by themselves, see banners.ts).
type Banner = { text: string; color: string; key: number; at: number; big?: boolean };
type Feed = { text: string; color: string; key: number; at: number };
const NAME_KEY = "astro3d-name";
const distance = (a: V3, b: number[], offset = 0) => Math.hypot(a[0] - b[offset], a[1] - b[offset + 1], a[2] - b[offset + 2]);

function AdminMenu({ items, index, n }: { items: MenuItem[]; index: number; n: Names }) {
  return <div className="admin-menu panel" role="menu" aria-label="Admin menu">
    <h3>♛ ADMIN</h3>
    {items.map((item, i) => <div key={item.key} role="menuitem" aria-disabled={item.disabled} className={`admin-item ${i === index ? "on" : ""} ${item.disabled ? "off" : ""}`}>
      <b>{item.label}</b>{item.value !== undefined && <span>{item.adjust ? `◀ ${item.value} ▶` : item.value}</span>}
    </div>)}
    <small>Stick or d-pad: move · ◀ ▶ change · {n.cross} pick · {n.circle} close</small>
  </div>;
}

// The TURN and LOOK sliders (this device only). index: the row the controller is on (-1: not using the controller now).
function SensPanel({ sens, index, n, onChange }: { sens: Sens; index: number; n: Names; onChange: (key: SensKey, value: number) => void }) {
  return <div className={`sens-panel ${index >= 0 ? "active" : ""}`} role="group" aria-label="Controller sensitivity">
    {SENS_ROWS.map((row, i) => <div key={row.key} className={`sens-row ${i === index ? "on" : ""}`}>
      <b>{row.label}</b>
      <button type="button" aria-label={`${row.label} lower`} onClick={() => onChange(row.key, sens[row.key] - SENS_STEP)}>−</button>
      <input type="range" aria-label={`${row.label} sensitivity`} min={SENS_MIN * 100} max={SENS_MAX * 100} step={SENS_STEP * 100} value={sensPercent(sens[row.key])} onChange={event => onChange(row.key, Number(event.target.value) / 100)}/>
      <button type="button" aria-label={`${row.label} higher`} onClick={() => onChange(row.key, sens[row.key] + SENS_STEP)}>+</button>
      <span>{sensPercent(sens[row.key])}%</span>
      <small>{row.hint}</small>
    </div>)}
    <small className="sens-help">{n.square} opens or closes this · D-pad ▲▼ pick · ◀ ▶ change (saved on this device)</small>
  </div>;
}

export default function Cockpit() {
  const canvasRef = useRef<HTMLCanvasElement>(null), tagsRef = useRef<HTMLCanvasElement>(null), miniRef = useRef<HTMLCanvasElement>(null), inkRef = useRef<HTMLCanvasElement>(null);
  const [linkState, setLinkState] = useState<LinkState>("connecting");
  const [seat, setSeat] = useState<number | null | undefined>(undefined);
  const [meta, setMeta] = useState<MetaMessage | null>(null);
  const [hud, setHud] = useState<Hud>(noHud);
  const [name, setName] = useState("");
  const [pad, setPad] = useState<{ connected: boolean; name: string; kind: PadKind }>({ connected: false, name: "", kind: "ps" });
  const [banner, setBanner] = useState<Banner | null>(null);
  const [worldBanner, setWorldBanner] = useState<BannerState>(noBanner);
  // This player's TURN and LOOK sensitivity, and the settings sliders: open (□ / X / G) and which row the d-pad is on.
  const [sens, setSens] = useState<Sens>(DEFAULT_SENS);
  const sensRef = useRef<Sens>(DEFAULT_SENS);
  const commitSens = useRef((next: Sens) => { sensRef.current = next; setSens(next); saveSens(next); }).current;
  const [settings, setSettings] = useState({ open: false, index: 0 });
  const settingsRef = useRef({ open: false, index: 0 });
  const [feed, setFeed] = useState<Feed[]>([]);
  const [hurt, setHurt] = useState(0);
  const [inked, setInked] = useState(0);
  const [phaseStart, setPhaseStart] = useState(0);
  const [now, setNow] = useState(0);
  const [fullscreen, setFullscreen] = useState({ can: false, on: false });
  // A phone as this cockpit's controller: the QR panel, closed by itself once a phone pairs.
  const [phoneOpen, setPhoneOpen] = useState(false), [testerOpen, setTesterOpen] = useState(false);
  const phone = usePhones("3d", () => setPhoneOpen(false));
  const phoneCount = phone.phones.phones.length;
  const openPhone = () => { phone.start(); setPhoneOpen(true); };
  const linkRef = useRef<Link | null>(null);
  const metaRef = useRef<MetaMessage | null>(null);
  const seatRef = useRef<number | null>(null);
  const snapRef = useRef<{ snap: SnapMessage; at: number } | null>(null);
  const bodyRef = useRef<Body & { warp: number }>({ p: [0, 0, 0], v: [0, 0, 0], q: [0, 0, 0, 1], throttle: START_THROTTLE, dashTime: 0, dashCooldown: 0, warp: -1 });
  const pilotsRef = useRef(new Map<number, boolean>());
  const nameRef = useRef("");
  const keyRef = useRef(1);
  const hitRef = useRef(0);
  // Admin menu (hold OPTIONS, or M on a keyboard): open, and which row is picked.
  const [menu, setMenu] = useState<{ open: boolean; index: number }>({ open: false, index: 0 });
  const menuRef = useRef({ open: false, index: 0 });
  // The loop's openMenu, for the lobby's ADMIN MENU button (a way in when OPTIONS can't be read).
  const openMenuRef = useRef<(open: boolean) => void>(() => {});

  // Restore this device's name.
  useEffect(() => {
    let stored = "";
    try { stored = localStorage.getItem(NAME_KEY) ?? ""; } catch { /* Private mode. */ }
    nameRef.current = stored;
    const saved = loadSens();
    sensRef.current = saved;
    const id = requestAnimationFrame(() => { setName(stored); setSens(saved); });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!, scene = new SceneView(canvas, "cockpit"), controls = new Controls(), audio = new GameAudio();
    const detachKeys = controls.attach();
    const unlock = () => audio.unlock();
    const teardownShell = setUpAppShell(unlock);
    const resize = () => scene.resize(canvas.clientWidth, canvas.clientHeight);
    resize();
    window.addEventListener("resize", resize);
    const stopFullscreen = onFullscreenChange(() => setFullscreen({ can: canFullscreen(), on: isFullscreen() }));
    requestAnimationFrame(() => setFullscreen({ can: canFullscreen(), on: isFullscreen() }));
    const pushBanner = (text: string, color: string, big = false) => setBanner({ text, color, big, key: keyRef.current++, at: performance.now() });
    const nameOf = (id: number | undefined) => id === undefined ? "?" : metaRef.current?.seats.find(s => s.id === id)?.name ?? COLOR_NAMES[id];

    const onMessage = (message: ServerMessage) => {
      if (message.t === "welcome") {
        seatRef.current = message.seat; setSeat(message.seat);
        if (message.seat !== null) { saveToken(message.token); if (nameRef.current) link.send({ t: "name", name: nameRef.current }); }
      } else if (message.t === "meta") {
        if (metaRef.current?.phase !== message.phase) { setPhaseStart(performance.now()); setWorldBanner(bannerPhaseChange); }
        metaRef.current = message; setMeta(message);
      } else if (message.t === "snap") {
        snapRef.current = { snap: message, at: performance.now() };
        setWorldBanner(current => bannerFromSnap(current, message.banner, performance.now()));
        const me = seatRef.current, body = bodyRef.current;
        for (const e of message.events) {
          scene.effect(e, id => pilotsRef.current.get(id) ?? false);
          if (e.type !== "spark") {
            const mine = e.player === me || e.target === me;
            const volume = mine ? 1 : e.p ? Math.max(0.1, 1 - distance(body.p, e.p) / 2200) : 0.6;
            if (e.type !== "ink" || e.target === me) audio.play({ type: e.type }, volume);
          }
          if (e.type === "ink" && e.target === me) {
            const ink = inkRef.current;
            if (ink) {
              const ctx = ink.getContext("2d")!;
              ink.width = ink.clientWidth; ink.height = ink.clientHeight;
              ctx.fillStyle = "#1b1640";
              for (let i = 0; i < 9; i++) {
                const x = ink.width * (0.15 + Math.random() * 0.7), y = ink.height * (0.15 + Math.random() * 0.7), r = Math.min(ink.width, ink.height) * (0.12 + Math.random() * 0.12);
                ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
                for (let d = 0; d < 6; d++) { const a = Math.random() * Math.PI * 2, dd = r * (0.9 + Math.random() * 0.7); ctx.beginPath(); ctx.arc(x + Math.cos(a) * dd, y + Math.sin(a) * dd, r * (0.15 + Math.random() * 0.25), 0, Math.PI * 2); ctx.fill(); }
              }
            }
            setInked(performance.now());
          }
          if (e.type === "eject" && e.target === me) { pushBanner("EJECTED! SURVIVE UNTIL YOUR SHIP REBUILDS", COLORS[me ?? 0], true); setHurt(performance.now()); }
          if (e.type === "hit" && e.target === me) { pushBanner(e.player === me ? "LOST IN THE BLACK HOLE" : `${nameOf(e.player)} GOT YOU`, "#ff8a8a", true); setHurt(performance.now()); }
          if (e.type === "hit" && e.player === me && e.target !== me) { pushBanner(`+1 · YOU GOT ${nameOf(e.target)}`, COLORS[me ?? 0], true); hitRef.current = performance.now(); }
          if ((e.type === "eject" || e.type === "armor" || e.type === "block") && e.player === me && e.target !== me) hitRef.current = performance.now();
          if (e.type === "hit" && e.target !== undefined) {
            const text = e.player === e.target ? `${nameOf(e.target)} FELL INTO THE BLACK HOLE` : `${nameOf(e.player)} ✕ ${nameOf(e.target)}`;
            setFeed(list => [...list.slice(-3), { text, color: COLORS[e.player ?? e.target!], key: keyRef.current++, at: performance.now() }]);
          }
          if (e.type === "pickup" && e.player === me && e.kind) pushBanner(`${POWERUPS[e.kind].name}!`, POWERUPS[e.kind].color);
          if (e.type === "rebuild" && e.target === me) pushBanner("SHIP REBUILT", COLORS[me ?? 0]);
          if (e.type === "block" && e.target === me) pushBanner("BLOCKED!", POWERUPS.shield.color);
          if (e.type === "swap" && (e.player === me || e.target === me)) pushBanner("SWAPPED!", POWERUPS.teleport.color);
        }
        for (const s of message.ships) pilotsRef.current.set(s.id, !!s.pl);
      }
    };
    const link = new Link("player", onMessage, setLinkState);
    linkRef.current = link;
    link.connect();

    let last = performance.now(), lastPose = 0, lastHud = 0, lastPad: boolean | null = null, lastKind: PadKind | null = null, fovKick = 0, lastBump = 0;
    // Target lock sounds: when the next warning beep is due, and whether your own lock was already full.
    let nextLockBeep = 0, wasLocked = false;
    let slowFrames = 0, frames = 0, frameClock = performance.now(), raf = 0;
    // Camera view: starts in the cockpit; the touchpad (R3 where it isn't reported, VIEW on Xbox) steps inside → hood → outside.
    let pov: Pov = "inside";
    let optionsDown: number | null = null, optionsUsed = false, lastNavY = 0, lastNavX = 0;
    const openMenu = (open: boolean) => { menuRef.current = { open, index: 0 }; setMenu({ open, index: 0 }); };
    openMenuRef.current = openMenu;
    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (time - last) / 1000);
      last = time;
      const m = metaRef.current, held = snapRef.current, me = seatRef.current;
      scene.setMap(m?.map ?? "hangar");
      const control = controls.read();
      if (control.pad !== lastPad || control.padKind !== lastKind) { lastPad = control.pad; lastKind = control.padKind; setPad({ connected: control.pad, name: control.padName, kind: control.padKind }); link.send({ t: "pad", connected: control.pad }); }
      const n = buttonNames(control.padKind, control.viewButton);
      const seatInfo = m?.seats.find(s => s.id === me);
      const isAdmin = !!m && me !== null && m.admin === me;
      // OPTIONS: a tap un-readies in the lobby; holding it half a second opens the admin menu (M on a keyboard).
      if (control.pressed.options) { optionsDown = time; optionsUsed = false; }
      if (optionsDown !== null) {
        if (control.held.options && !optionsUsed && time - optionsDown > 500 && isAdmin) { optionsUsed = true; openMenu(!menuRef.current.open); }
        if (!control.held.options) {
          if (!optionsUsed && m?.phase === "lobby" && seatInfo?.ready && !menuRef.current.open) link.send({ t: "ready", ready: false });
          optionsDown = null;
        }
      }
      if (control.pressed.menu && isAdmin) openMenu(!menuRef.current.open);
      if (menuRef.current.open && !isAdmin) openMenu(false);
      let canShoot = true;
      // □ (X on Xbox, G on a keyboard) opens the sliders: the d-pad picks (up/down) and changes (left/right) while the sticks keep
      // flying, so the d-pad's target-lock switch is off while it's open. Closed with □ again.
      if (!menuRef.current.open) {
        let { open, index } = settingsRef.current;
        if (control.pressed.square) { open = !open; index = 0; }
        if (open) {
          if (control.pressed.down || control.pressed.up) index = (index + (control.pressed.down ? 1 : -1) + SENS_ROWS.length) % SENS_ROWS.length;
          if (control.pressed.left || control.pressed.right) commitSens(stepSens(sensRef.current, SENS_ROWS[index].key, control.pressed.right ? 1 : -1));
          control.lock = 0;
        }
        if (open !== settingsRef.current.open || index !== settingsRef.current.index) { settingsRef.current = { open, index }; setSettings({ open, index }); }
      }
      if (menuRef.current.open && m) {
        // The menu has the controller: stick or d-pad moves, left/right changes a value, ✕ picks, ○ closes.
        const items = adminItems(m, (action, settings, id) => link.send({ t: "admin", action, settings, id }), n);
        const navY = Math.abs(control.stick.y) > 0.6 ? Math.sign(control.stick.y) : 0, navX = Math.abs(control.stick.x) > 0.6 ? Math.sign(control.stick.x) : 0;
        const down = control.pressed.down || (navY > 0 && lastNavY <= 0), up = control.pressed.up || (navY < 0 && lastNavY >= 0);
        const right = control.pressed.right || (navX > 0 && lastNavX <= 0), left = control.pressed.left || (navX < 0 && lastNavX >= 0);
        lastNavY = navY; lastNavX = navX;
        let index = Math.min(menuRef.current.index, items.length - 1);
        if (down || up) index = (index + (down ? 1 : -1) + items.length) % items.length;
        const item = items[index];
        if ((left || right) && item.adjust && !item.disabled) item.adjust(right ? 1 : -1);
        if (control.pressed.cross && item.activate && !item.disabled && item.activate()) { openMenu(false); index = 0; }
        if (control.pressed.circle) openMenu(false);
        if (index !== menuRef.current.index) { menuRef.current.index = index; setMenu({ ...menuRef.current }); }
        control.flight = { ...control.flight, pitch: 0, roll: 0, yaw: 0, dash: false, level: false };
        control.shoot = false; control.view = false; control.lock = 0;
        canShoot = false;
      } else if (m?.phase === "lobby" && seatInfo) {
        // Lobby: ✕ readies up (then shoots in the practice room).
        if (!seatInfo.ready) { canShoot = false; if (control.pressed.cross) link.send({ t: "ready", ready: true }); }
      }
      const ship = held?.snap.ships.find(s => s.id === me);
      const body = bodyRef.current;
      let flying = false;
      if (ship && ship.a && held && m) {
        if (ship.wp !== body.warp) Object.assign(body, { p: [...ship.p], q: [...ship.q], v: [...ship.v], throttle: ship.th, warp: ship.wp, dashTime: 0 });
        const inGoo = held.snap.puddles.some(p => p[1] !== me && distance(body.p, p, 2) < p[5]);
        const result = stepFlight(body, control.flight, {
          map: getMap3(m.map), crates: held.snap.crates.map(hp => hp > 0), pilot: !!ship.pl, reversed: !!held.snap.rev,
          boost: ship.sp > 0 ? SPEED_MULTIPLIER : 1, slow: inGoo ? GLUE_SLOW : 1, frozen: m.phase === "countdown", turnScale: sensRef.current.turn,
        }, dt);
        if (result.dashed) { audio.play({ type: "dash" }); fovKick = 12; }
        if (result.bumped && length(body.v) > 140 && time - lastBump > 250) { audio.play({ type: "bump" }, 0.6); lastBump = time; }
        fovKick *= Math.exp(-5 * dt);
        if (time - lastPose >= 15) {
          lastPose = time;
          link.send({ t: "pose", w: body.warp, p: body.p.map(v => Math.round(v * 10) / 10) as V3, q: body.q.map(v => Math.round(v * 10000) / 10000) as [number, number, number, number], v: body.v.map(v => Math.round(v * 10) / 10) as V3, th: Math.round(body.throttle * 1000) / 1000, s: control.shoot && canShoot && !ship.pl ? 1 : 0 });
        }
        if (control.view) pov = POVS[(POVS.indexOf(pov) + 1) % POVS.length];
        // D-pad left/right: switch the target lock to the next rival that way.
        if (control.lock && !ship.pl && m.settings.lock) link.send({ t: "lock", dir: control.lock });
        scene.setPlayerCamera(me!, body.p, body.q, pov, control.look, dt, fovKick + (ship.sp > 0 ? 6 : 0), sensRef.current.look);
        scene.setCockpit(COLORS[me ?? 0], pov === "inside" && !ship.pl);
        flying = true;
      } else {
        scene.setCockpit(COLORS[me ?? 0], false);
        scene.clearPlayerCamera();
        scene.setOverview(dt);
      }
      if (held) scene.sync(held.snap, (time - held.at) / 1000, flying ? me : null, dt);
      scene.frame(dt);
      scene.render();
      // Helpers over the view: name tags, edge arrows and the radar.
      const blips: Blip[] = (held?.snap.ships ?? []).filter(s => s.a && (s.id !== me || !flying)).flatMap(s => {
        const p = scene.shipPosition(s.id);
        return p ? [{ id: s.id, name: m?.seats.find(seat => seat.id === s.id)?.name ?? COLOR_NAMES[s.id], color: COLORS[s.id], p: p.clone(), pilot: !!s.pl }] : [];
      });
      if (tagsRef.current) {
        const { ctx, width, height } = drawTags(tagsRef.current, scene, blips, { tags: true, arrows: flying, from: flying ? scene.camera.position : undefined });
        if (flying && ship) drawFlightHud(ctx, width, height, scene, {
          origin: new THREE.Vector3(...body.p), forward: new THREE.Vector3(...forwardOf(body.q)), velocity: new THREE.Vector3(...body.v),
          color: COLORS[me ?? 0], hit: time - hitRef.current < 300, crosshair: !ship.pl,
        });
        if (flying && ship && held) {
          const mark = (id: number, level: number): LockMark | null => {
            const p = scene.shipPosition(id);
            return p ? { p: p.clone(), color: COLORS[id], name: m?.seats.find(seat => seat.id === id)?.name ?? COLOR_NAMES[id], level: level / 100 } : null;
          };
          const target = ship.lk >= 0 && !ship.pl ? mark(ship.lk, ship.lv) : null;
          const threats = held.snap.ships.filter(s => s.a && s.id !== me && s.lk === me && s.lv > 0).flatMap(s => mark(s.id, s.lv) ?? []);
          drawLock(ctx, width, height, scene, target, threats, time);
          // A rising chirp when your lock fills; warning beeps that speed up as a rival's lock on you fills.
          const locked = !!target && target.level >= 1;
          if (locked && !wasLocked) audio.play({ type: "pickup" }, 0.5);
          wasLocked = locked;
          const danger = Math.max(0, ...threats.map(t => t.level));
          if (threats.length && time >= nextLockBeep) { audio.play({ type: "beep" }, 1.3); nextLockBeep = time + (danger >= 1 ? 110 : 650 - 450 * danger); }
        }
      }
      if (miniRef.current && flying && held) drawMiniMap(miniRef.current, getMap3(m?.map ?? "hangar"), held.snap.crates.map(hp => hp > 0), body,
        held.snap.ships.filter(s => s.a && s.id !== me).map(s => ({ id: s.id, color: COLORS[s.id], p: scene.shipPosition(s.id)?.toArray() as V3 ?? s.p, q: s.q, pilot: !!s.pl })),
        held.snap.pickups.map(p => ({ p: [p[2], p[3], p[4]] as V3, color: POWERUPS[pickupKind(p[1])].color })));
      if (time - lastHud > 100) {
        lastHud = time;
        setNow(time);
        setHud(ship ? {
          flying, alive: !!ship.a, pilot: !!ship.pl, pilotTime: ship.pt, shots: ship.shots, weapon: ship.w, ammo: ship.am, forceField: ship.ff, speedTime: ship.sp,
          jouster: !!(ship.jl || ship.jr), cannons: !!ship.c, throttle: body.throttle, speed: length(body.v), reversed: !!held?.snap.rev, protectedFor: ship.sh,
          pov, viewButton: control.viewButton, leveling: !!body.leveling,
        } : { ...noHud, pov, viewButton: control.viewButton });
      }
      // Keep the frame rate up on slower devices.
      frames++;
      if (dt > 1 / 40) slowFrames++;
      if (time - frameClock > 3000) { if (slowFrames > frames * 0.5) scene.lowerQuality(); frames = 0; slowFrames = 0; frameClock = time; }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      detachKeys(); teardownShell(); stopFullscreen();
      link.close(); scene.dispose(); audio.close();
    };
  }, []);

  // Keep the screen awake and catch the back swipe while a match runs.
  const inMatch = !!meta && meta.phase !== "lobby" && seat !== null && seat !== undefined && !!meta.contenders?.includes(seat);
  useEffect(() => {
    if (!inMatch) return;
    const release = keepAwake(), unguard = guardBackSwipe(() => {});
    return () => { release(); unguard(); };
  }, [inMatch]);

  const changeName = (value: string) => {
    const clean = value.slice(0, 12);
    setName(clean); nameRef.current = clean;
    try { localStorage.setItem(NAME_KEY, clean); } catch { /* Private mode. */ }
    linkRef.current?.send({ t: "name", name: clean });
  };

  const n = buttonNames(pad.kind, hud.viewButton);
  const changeSens = (key: SensKey, value: number) => commitSens({ ...sensRef.current, [key]: clampSens(value) });
  const me = seat ?? null, color = me !== null ? COLORS[me] : "#ffffff";
  const seatInfo = meta?.seats.find(s => s.id === me);
  const phase = meta?.phase ?? "lobby";
  const sinceStart = (now - phaseStart) / 1000;
  const countdown = Math.max(1, Math.ceil((meta?.timer ?? 3) - sinceStart));
  const flyingIds = meta?.flying ?? [];
  const target = meta?.settings.target ?? 5;
  const showScores = phase !== "lobby" && !!meta?.contenders;
  const style = { "--me": color } as CSSProperties;
  const out = inMatch && (phase === "playing" || phase === "roundEnd") && !hud.alive;
  const watching = !inMatch && phase !== "lobby";

  return <main className="p3d cockpit" style={style}>
    <canvas ref={canvasRef} className="p3d-canvas"/>
    <canvas ref={tagsRef} className="p3d-overlay"/>
    <canvas ref={inkRef} className="p3d-ink" style={{ opacity: inked && now - inked < 4000 ? 1 - Math.max(0, (now - inked - 2500) / 1500) : 0 }}/>
    {hud.flying && hud.pilot && hud.pov !== "outside" && <div className="helmet" aria-hidden="true"/>}
    <div className={`hurt ${hurt && now - hurt < 450 ? "on" : ""}`} aria-hidden="true"/>

    {showScores && <div className="score-strip">{meta!.contenders!.map(id => <span key={id} className={`score-chip ${flyingIds.includes(id) ? "" : "benched"}`} style={{ "--player": COLORS[id] } as CSSProperties}>
      <b>{meta!.seats.find(s => s.id === id)?.name ?? COLOR_NAMES[id]}</b>
      <i>{Array.from({ length: target }, (_, n) => <em key={n} className={n < meta!.scores[id] ? "on" : ""}/>)}</i>
    </span>)}<span className="round-chip">ROUND {meta!.round}</span></div>}

    {hud.flying && <>
      <div className="hud-left">
        {hud.pilot ? <div className="pilot-timer"><small>SHIP REBUILDS IN</small><strong>{Math.max(1, Math.ceil(hud.pilotTime))}</strong><small>{n.r2} swim · {n.l2} brake · no guns</small></div> : <>
          <div className="status-chips">
            {hud.forceField > 0 && <span style={{ "--powerup": POWERUPS.shield.color } as CSSProperties}>SHIELD {Math.ceil(hud.forceField)}s</span>}
            {hud.speedTime > 0 && <span style={{ "--powerup": POWERUPS.speed.color } as CSSProperties}>SPEED {Math.ceil(hud.speedTime)}s</span>}
            {hud.jouster && <span style={{ "--powerup": POWERUPS.jouster.color } as CSSProperties}>JOUSTER</span>}
            {hud.cannons && <span style={{ "--powerup": POWERUPS.cannons.color } as CSSProperties}>CANNONS</span>}
            {hud.protectedFor > 0 && <span style={{ "--powerup": "#ffffff" } as CSSProperties}>PROTECTED</span>}
          </div>
          {hud.weapon && <div className="weapon-chip" style={{ "--powerup": POWERUPS[hud.weapon].color } as CSSProperties}><PowerupIcon kind={hud.weapon} size={30}/><span>{POWERUPS[hud.weapon].name}{hud.ammo > 1 ? ` ×${hud.ammo}` : ""}</span><small>{n.cross} FIRES IT</small></div>}
          <div className="ammo">{Array.from({ length: MAX_SHOTS }, (_, i) => <span key={i} className={i < hud.shots ? "on" : ""}/>)}</div>
        </>}
        {hud.reversed && <div className="reversed">STICK REVERSED</div>}
        <div className={`speed-box ${hud.speed * KMH > 1250 ? "fast" : ""}`}><small>SPEED</small><strong>{Math.round(hud.speed * KMH)}</strong><em>km/h</em></div>
      </div>
      <canvas ref={miniRef} className="minimap"/>
      <div className="hud-right">
        <div className="view-chip">VIEW · {POV_NAMES[hud.pov]}<small>{n.view} switches · RIGHT STICK looks</small></div>
        <div className={`level-chip ${hud.leveling ? "on" : ""}`}>{hud.leveling ? "LEVELLING…" : `${n.triangle} LEVEL`}</div>
        {meta?.settings.lock && !hud.pilot && <div className="level-chip">◀ ▶ SWITCH TARGET</div>}
        {!hud.pilot && <div className="throttle"><small>THROTTLE</small><div className="throttle-bar"><span style={{ height: `${Math.round(hud.throttle * 100)}%` }}/></div><strong>{Math.round(hud.throttle * 100)}%</strong><small className="hint">{n.r2} ▲ · {n.l2} ▼</small></div>}
      </div>
    </>}

    {menu.open && meta && <AdminMenu items={adminItems(meta, () => {}, n)} index={menu.index} n={n}/>}
    {linkState === "open" && me !== null && phase !== "lobby" && !menu.open && (settings.open
      ? <div className="sens-overlay panel"><h3>SETTINGS</h3><SensPanel sens={sens} index={settings.index} n={n} onChange={changeSens}/><button className="p3d-button ghost small" onClick={() => { settingsRef.current = { open: false, index: 0 }; setSettings({ open: false, index: 0 }); }}>CLOSE</button></div>
      : <div className="corner-buttons">
        <button className="settings-button" aria-label="Open settings" onClick={() => { settingsRef.current = { open: true, index: 0 }; setSettings({ open: true, index: 0 }); }}>⚙ SETTINGS · {n.square}</button>
        <button className="settings-button" aria-label="Use a phone as controller" onClick={openPhone}>📱 PHONE{phoneCount ? " ✓" : ""}</button>
      </div>)}
    <div className="feed">{feed.filter(f => stillShown(f.at, now, FEED_MS)).map(f => <span key={f.key} style={{ color: f.color }}>{f.text}</span>)}</div>
    <div className="banner-stack" aria-live="polite">
      {worldBanner.shown && phase !== "lobby" && worldBannerOn(worldBanner, now) && <div key={worldBanner.shown.id} className="world-banner" style={{ color: worldBanner.shown.color }}>{worldBanner.shown.text}</div>}
      {banner && stillShown(banner.at, now, EVENT_BANNER_MS) && <div key={banner.key} className={`banner ${banner.big ? "big" : ""}`} style={{ color: banner.color }}>{banner.text}</div>}
    </div>

    {phase === "countdown" && inMatch && <div className="countdown"><strong key={countdown}>{countdown}</strong><span>{meta?.board?.suddenDeath ? "SUDDEN DEATH" : `ROUND ${meta?.round}`} · GET READY</span></div>}

    {linkState !== "open" && <div className="p3d-sheet center"><div className="panel">
      {linkState === "connecting" && <><h2>CONNECTING…</h2><p>Looking for the game on this Wi-Fi.</p></>}
      {linkState === "closed" && <><h2>CAN&apos;T REACH THE GAME</h2><p>Make sure the Mac is running <code>npm run party</code> and this device is on the same Wi-Fi. Retrying…</p></>}
      {linkState === "replaced" && <><h2>OPENED SOMEWHERE ELSE</h2><p>Your seat is now playing in another tab or device.</p><button className="p3d-button" onClick={() => linkRef.current?.connect()}>PLAY HERE INSTEAD</button></>}
      {linkState === "removed" && <><h2>REMOVED FROM THE PARTY</h2><p>The big screen took you out of the lobby.</p><button className="p3d-button" onClick={() => linkRef.current?.connect()}>JOIN AGAIN</button></>}
    </div></div>}

    {linkState === "open" && seat === null && <div className="p3d-sheet center"><div className="panel"><h2>PARTY IS FULL</h2><p>Six pilots are already in. Wait for someone to leave, then reload.</p></div></div>}

    {linkState === "open" && me !== null && phase === "lobby" && <div className="p3d-sheet lobby-sheet"><div className="panel lobby-panel">
      <h1 className="p3d-logo"><span>3D</span> ASTRO PARTY</h1>
      <label className="name-field"><span className="swatch"/><input value={name} onChange={event => changeName(event.target.value)} placeholder={COLOR_NAMES[me]} maxLength={12} aria-label="Your name" enterKeyHint="done" onKeyDown={event => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }}/></label>
      <div className={`pad-status ${pad.connected ? "ok" : ""}`}>{pad.connected ? <>CONTROLLER CONNECTED <small>{pad.name}</small></> : <>PRESS ANY BUTTON ON YOUR PS OR XBOX CONTROLLER <small>Pair it in Bluetooth settings first. No controller? Keyboard works too.</small></>}</div>
      {seatInfo?.ready
        ? <div className="ready-state ready">READY ✓<small>Fly around and practice. The big screen starts the match. {n.options} = not ready.</small></div>
        : <button className="ready-state" onClick={() => linkRef.current?.send({ t: "ready", ready: true })}>PRESS {n.cross} WHEN READY<small>or tap here</small></button>}
      {meta?.admin === me && <div className="admin-note">♛ YOU&apos;RE THE ADMIN <small>Hold {n.options} (or press M) for the menu: start, arena, computer planes, skip, next map, back to lobby.</small></div>}
      <ul className="lobby-list">{meta?.seats.map(s => <li key={s.id} style={{ "--player": COLORS[s.id] } as CSSProperties} className={`${s.connected ? "" : "away"} ${s.bot ? "bot" : ""}`}><span className="swatch"/>{meta.admin === s.id ? "♛ " : ""}{s.name}{s.id === me ? " (YOU)" : ""}<em>{s.bot ? BOT_LEVEL_NAMES[meta.settings.botLevel] : s.ready ? "READY" : s.connected ? "…" : "AWAY"}</em></li>)}</ul>
      <div className="sens-block"><h3>YOUR CONTROLLER FEEL</h3><SensPanel sens={sens} index={settings.open ? settings.index : -1} n={n} onChange={changeSens}/></div>
      <div className="lobby-actions">
        {seatInfo?.ready && <button className="p3d-button ghost" onClick={() => linkRef.current?.send({ t: "ready", ready: false })}>NOT READY</button>}
        <button className="p3d-button ghost" onClick={openPhone}>{phoneCount ? "📱 PHONE CONNECTED ✓" : "📱 USE PHONE AS CONTROLLER"}</button>
        <button className="p3d-button ghost" onClick={() => setTesterOpen(true)}>🎮 CONTROLLER TEST</button>
        {meta?.admin === me && <button className="p3d-button ghost" onClick={() => openMenuRef.current(true)}>♛ ADMIN MENU</button>}
        {fullscreen.can && <button className="p3d-button ghost" onClick={() => toggleFullscreen()}>{fullscreen.on ? "EXIT FULL SCREEN" : "FULL SCREEN"}</button>}
      </div>
    </div>
    <div className="panel controls-card">
      <h3>HOW TO FLY</h3>
      <dl>
        <dt>LEFT STICK</dt><dd>Pull down = nose up · left/right = roll. Bank and pull to turn.</dd>
        <dt>{n.l1} / {n.r1}</dt><dd>Rudder: small turns left / right</dd>
        <dt>{n.r2} / {n.l2}</dt><dd>Faster / slower (you can stop)</dd>
        <dt>{n.cross}</dt><dd>Shoot (3 rounds, reload) · fires pickups</dd>
        <dt>{n.circle}</dt><dd>Dash forward</dd>
        <dt>{n.triangle}</dt><dd>Level out: wings flat, nose on the horizon</dd>
        <dt>RIGHT STICK</dt><dd>Look around (snaps back)</dd>
        {meta?.settings.lock && <><dt>D-PAD ◀ ▶</dt><dd>Target lock: switch to the next rival that way. Keep them in your sights to build the lock (shots bend a little toward them); turn hard or hide to break a lock on you.</dd></>}
        <dt>{n.view}</dt><dd>View: inside → hood → outside</dd>
        <dt>{n.square}</dt><dd>Settings: TURN and LOOK sliders (D-pad ▲▼ pick, ◀ ▶ change; {n.square} again closes)</dd>
      </dl>
      <p className="keys">Keyboard: W/S nose down/up · A/D roll · Q/E rudder · R/F speed · SPACE shoot · X dash · T level · V view · G settings · arrows look · Z/C switch target · ENTER ready</p>
      <p className="keys">Tap the screen once to turn sound on.</p>
    </div></div>}

    {testerOpen && <PadTester onClose={() => setTesterOpen(false)}/>}
    {phoneOpen && <PhonePanel mode="3d" phones={phone.phones} onClose={() => setPhoneOpen(false)} onRetry={phone.start} onKick={() => phone.kick()}/>}

    {linkState === "open" && watching && <div className="p3d-sheet center"><div className="panel"><h2>MATCH IN PROGRESS</h2><p>You&apos;ll fly in the next one. Watch the big screen!</p></div></div>}

    {out && phase === "playing" && <div className="p3d-sheet center knocked"><div className="panel"><h2>KNOCKED OUT</h2><p>Watch the big screen. You&apos;re back next round.</p></div></div>}

    {inMatch && (phase === "scoreboard" || phase === "over") && meta?.board && <div className="p3d-sheet center"><div className="panel board">
      <h2>{phase === "over" && meta.winner !== null ? <span style={{ color: COLORS[meta.winner] }}>{meta.seats.find(s => s.id === meta.winner)?.name ?? COLOR_NAMES[meta.winner]} WINS!</span> : meta.board.suddenDeath ? "SUDDEN DEATH NEXT" : `ROUND ${meta.board.round} DONE`}</h2>
      <ul>{[...meta.contenders!].sort((a, b) => meta.board!.after[b] - meta.board!.after[a]).map(id => <li key={id} style={{ "--player": COLORS[id] } as CSSProperties}>
        <span className="swatch"/>{meta.seats.find(s => s.id === id)?.name ?? COLOR_NAMES[id]}{id === me ? " (YOU)" : ""}
        <i>{Array.from({ length: target }, (_, n) => <em key={n} className={n < meta.board!.after[id] ? n >= meta.board!.before[id] ? "new" : "on" : ""}/>)}</i><b>{meta.board!.after[id]}</b>
      </li>)}</ul>
      <p>{phase === "over" ? "Rematch or back to the lobby from the big screen." : `Next round in ${Math.max(1, Math.ceil((meta.timer ?? 6) - sinceStart))}…`}</p>
    </div></div>}
  </main>;
}
