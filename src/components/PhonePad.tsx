"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { PAD_BUTTON, type PadMode } from "@/game3d/padLink";
import { keepAwake } from "./appShell";
import { PadInput, stickFrom } from "./padInput";
import { PhoneLink, type PhoneStatus } from "./remotePads";
import "./phone-pad.css";

// The phone as a gamepad (/pad?code=…): full-screen landscape, multi-touch. It sends its buttons and left stick to the iPad or
// laptop it was paired with, which reads them like any PS / Xbox controller.
type Name = keyof typeof PAD_BUTTON | "stick";
// What each control does in each game, for the little captions. Controls without a caption in a game are dimmed (they still send).
const LABELS: Record<PadMode, Partial<Record<Name, string>>> = {
  "3d": { stick: "FLY", cross: "SHOOT", circle: "DASH", triangle: "LEVEL", square: "SETTINGS", l1: "RUDDER ◀", r1: "RUDDER ▶", l2: "SLOWER", r2: "FASTER", left: "TARGET", right: "TARGET", view: "CAMERA", options: "READY / MENU" },
  classic: { stick: "STEER", cross: "SHOOT", circle: "DASH", l1: "TURN ◀", r1: "TURN ▶", l2: "CREEP", r2: "BOOST", options: "PAUSE" },
};
const HINTS: Record<PadMode, string> = { "3d": "✕ READY UP · HOLD OPTIONS FOR THE MENU", classic: "✕ JOIN A SEAT · ○ LEAVE" };
const STATUS: Record<PhoneStatus, { title: string; text: string }> = {
  connecting: { title: "CONNECTING…", text: "Looking for the game on this Wi-Fi." },
  paired: { title: "", text: "" },
  "host-left": { title: "THE GAME LEFT", text: "Waiting for the iPad or laptop to come back. Keep this page open." },
  invalid: { title: "CODE NOT FOUND", text: "Open the phone-controller panel on the iPad or laptop and scan its QR code again." },
  full: { title: "ALREADY PAIRED", text: "Another phone is already using this cockpit. Retrying…" },
  kicked: { title: "DISCONNECTED", text: "The iPad or laptop disconnected this phone. Scan its QR code again to pair." },
  unreachable: { title: "CAN'T REACH THE GAME", text: "Is the Mac running npm run party, on the same Wi-Fi as this phone? Retrying…" },
};
// How far a finger pushes the stick to full, in pixels.
const STICK_RADIUS = 56;
// Keep the finger on its control even if it slides off (not every browser allows it for every pointer).
const capture = (event: PointerEvent<HTMLElement>) => { try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Fine without. */ } };
const buzz = () => { try { navigator.vibrate?.(10); } catch { /* Not supported (iPhone). */ } };

export default function PhonePad() {
  const inputRef = useRef<PadInput>(null as unknown as PadInput);
  if (!inputRef.current) inputRef.current = new PadInput();
  const input = inputRef.current;
  const flushRef = useRef<() => void>(() => {});
  const [status, setStatus] = useState<PhoneStatus>("connecting");
  const [mode, setMode] = useState<PadMode | null>(null);
  // Buttons held (bit mask) for the pressed look, and where the stick ring and knob are (relative to the stick area).
  const [down, setDown] = useState(0);
  const stickArea = useRef<HTMLDivElement>(null), ring = useRef<HTMLDivElement>(null), knob = useRef<HTMLDivElement>(null);
  const stickFinger = useRef<{ id: number; x: number; y: number } | null>(null);

  useEffect(() => {
    let lastKey = "", lastSent = 0;
    const link = new PhoneLink(new URLSearchParams(location.search).get("code"), (next, nextMode) => {
      setStatus(next);
      if (nextMode) setMode(nextMode);
      if (next !== "paired") { input.clear(); setDown(0); }
      else lastKey = "";
    });
    // Send on every change, about 30 times a second while anything is held, and once a second otherwise (a heartbeat).
    const flush = () => {
      const now = performance.now(), state = input.state(), key = JSON.stringify(state);
      if (key !== lastKey || now - lastSent >= (input.busy ? 33 : 1000)) { link.send(state); lastKey = key; lastSent = now; }
    };
    flushRef.current = flush;
    const timer = setInterval(flush, 33);
    link.start();
    const letGo = () => { input.clear(); setDown(0); stickFinger.current = null; if (ring.current) ring.current.style.transform = ""; if (knob.current) knob.current.style.transform = ""; flush(); };
    const visibility = () => { if (document.hidden) letGo(); else link.wake(); };
    // No scrolling, rubber-banding, pinch zoom or long-press menus: every touch belongs to the pad.
    const stop = (event: Event) => event.preventDefault();
    document.addEventListener("touchmove", stop, { passive: false });
    document.addEventListener("gesturestart", stop);
    document.addEventListener("contextmenu", stop);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("blur", letGo);
    window.addEventListener("pagehide", letGo);
    window.addEventListener("orientationchange", letGo);
    const release = keepAwake();
    return () => {
      clearInterval(timer); link.stop(); release();
      document.removeEventListener("touchmove", stop); document.removeEventListener("gesturestart", stop); document.removeEventListener("contextmenu", stop);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("blur", letGo); window.removeEventListener("pagehide", letGo); window.removeEventListener("orientationchange", letGo);
    };
  }, [input]);

  const labels = mode ? LABELS[mode] : {};
  // A button: fingers go down and up on it; it keeps the finger even if it slides off.
  const button = (name: keyof typeof PAD_BUTTON) => {
    const id = PAD_BUTTON[name];
    const change = (event: PointerEvent<HTMLElement>, on: boolean) => {
      if (on) { capture(event); if (input.press(id, event.pointerId)) buzz(); }
      else input.release(id, event.pointerId);
      setDown(input.state().b); flushRef.current();
    };
    return { "data-button": name, "aria-label": name, onPointerDown: (e: PointerEvent<HTMLElement>) => change(e, true), onPointerUp: (e: PointerEvent<HTMLElement>) => change(e, false), onPointerCancel: (e: PointerEvent<HTMLElement>) => change(e, false), className: `pp-btn pp-${name} ${down & (1 << id) ? "on" : ""} ${mode && !labels[name] ? "idle" : ""}` };
  };
  const caption = (name: Name) => labels[name] ? <small>{labels[name]}</small> : null;

  // The left stick floats: it centres where the thumb lands, so there's nothing to find by feel.
  const moveStick = (event: PointerEvent<HTMLElement>) => {
    const finger = stickFinger.current;
    if (!finger || finger.id !== event.pointerId) return;
    const { x, y } = stickFrom(event.clientX - finger.x, event.clientY - finger.y, STICK_RADIUS);
    input.stick(0, x, y);
    if (knob.current) knob.current.style.transform = `translate(${x * STICK_RADIUS}px, ${y * STICK_RADIUS}px)`;
  };
  const startStick = (event: PointerEvent<HTMLElement>) => {
    if (stickFinger.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    stickFinger.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    capture(event);
    if (ring.current) ring.current.style.transform = `translate(${event.clientX - rect.left - rect.width / 2}px, ${event.clientY - rect.top - rect.height / 2}px)`;
    if (knob.current) knob.current.style.transform = "translate(0px, 0px)";
    buzz();
  };
  const endStick = (event: PointerEvent<HTMLElement>) => {
    if (stickFinger.current?.id !== event.pointerId) return;
    stickFinger.current = null;
    input.stick(0, 0, 0);
    if (ring.current) ring.current.style.transform = "";
    if (knob.current) knob.current.style.transform = "";
    flushRef.current();
  };

  const info = STATUS[status];
  return <main className="pp" style={{ "--radius": `${STICK_RADIUS}px` } as CSSProperties}>
    <div className="pp-top">
      <div className="pp-shoulders">
        <button type="button" {...button("l2")}><b>L2</b>{caption("l2")}</button>
        <button type="button" {...button("l1")}><b>L1</b>{caption("l1")}</button>
      </div>
      <div className={`pp-status ${status === "paired" ? "ok" : ""}`} role="status">
        <span className="pp-dot"/>{status === "paired" ? "PAIRED" : info.title}
        <small>{mode ? HINTS[mode] : "ASTRO PARTY PHONE CONTROLLER"}</small>
      </div>
      <div className="pp-shoulders">
        <button type="button" {...button("r1")}><b>R1</b>{caption("r1")}</button>
        <button type="button" {...button("r2")}><b>R2</b>{caption("r2")}</button>
      </div>
    </div>

    <div className="pp-body">
      <div className="pp-stick" ref={stickArea} onPointerDown={startStick} onPointerMove={moveStick} onPointerUp={endStick} onPointerCancel={endStick} aria-label="Left stick" role="group">
        <div className="pp-ring" ref={ring}><div className="pp-knob" ref={knob}/></div>
        {labels.stick && <small className="pp-stick-label">{labels.stick}</small>}
      </div>

      <div className="pp-mid">
        <div className="pp-dpad">
          <button type="button" {...button("up")}>▲</button>
          <button type="button" {...button("left")}>◀</button>
          <button type="button" {...button("right")}>▶</button>
          <button type="button" {...button("down")}>▼</button>
          {(labels.left || labels.up) && <small>{labels.left ?? labels.up}</small>}
        </div>
        <div className="pp-pills">
          <button type="button" {...button("view")}><b>VIEW</b>{caption("view")}</button>
          <button type="button" {...button("options")}><b>OPTIONS</b>{caption("options")}</button>
        </div>
      </div>

      <div className="pp-faces">
        <button type="button" {...button("triangle")}><b>△</b>{caption("triangle")}</button>
        <button type="button" {...button("square")}><b>□</b>{caption("square")}</button>
        <button type="button" {...button("circle")}><b>○</b>{caption("circle")}</button>
        <button type="button" {...button("cross")}><b>✕</b>{caption("cross")}</button>
      </div>
    </div>

    {status !== "paired" && <div className="pp-sheet"><div className="pp-card"><h1>{info.title}</h1><p>{info.text}</p></div></div>}
    <div className="pp-rotate" role="alert"><span aria-hidden="true">⟲</span><h1>TURN YOUR PHONE SIDEWAYS</h1><p>The controller needs a wide screen.</p></div>
  </main>;
}
