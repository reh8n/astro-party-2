"use client";

import { useEffect, useRef, useState } from "react";
import { buttonNames, padKindOf } from "@/components3d/buttonNames";
import { gamepadsSupported, isDown, listGamepads } from "@/game3d/gamepadList";
import "./pad-tester.css";

// Controller tester: what the browser really receives from every gamepad (real controllers and phones), live, so a
// controller that "only half works" on an iPad can be diagnosed. Each button index is lit while pressed, with its value
// and the game's name for it; each axis is a bar. Open it from the lobby (3D) or the controllers screen (classic).
type Snap = { index: number; id: string; mapping: string; buttons: { down: boolean; value: number }[]; axes: number[]; age: number | null; phone: boolean };
const snapshot = (): Snap[] => listGamepads().map(pad => ({
  index: pad.index, id: pad.id, mapping: pad.mapping || "(none)", phone: padKindOf(pad.id) === "phone",
  buttons: Array.from(pad.buttons, button => ({ down: isDown(button), value: button?.value ?? 0 })), axes: Array.from(pad.axes),
  // A phone's last message, in ms (real pads' timestamps run on another clock).
  age: padKindOf(pad.id) === "phone" ? Math.max(0, Math.round(performance.now() - pad.timestamp)) : null,
}));
// The game's name for each standard button slot. Slots 0–3 are the face buttons, 4–7 shoulders and triggers, 12–15 the D-pad.
const NAMES = ["cross", "circle", "square", "triangle", "l1", "r1", "l2", "r2"] as const;
function labelFor(index: number, kind: ReturnType<typeof padKindOf>) {
  const n = buttonNames(kind);
  if (index < 8) return n[NAMES[index]];
  if (index === 8) return kind === "xbox" ? "VIEW" : "SHARE";
  return ({ 9: n.options, 10: "L3", 11: n.rightClick, 12: "▲", 13: "▼", 14: "◀", 15: "▶", 16: "HOME", 17: kind === "phone" ? "VIEW" : "TOUCHPAD" } as Record<number, string>)[index] ?? "?";
}
const AXIS_NAMES = ["LEFT X", "LEFT Y", "RIGHT X", "RIGHT Y"];

export function PadTester({ onClose }: { onClose: () => void }) {
  const [pads, setPads] = useState<Snap[]>(() => []);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const read = () => setPads(snapshot());
    read();
    const timer = setInterval(read, 50);
    const previous = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { clearInterval(timer); document.removeEventListener("keydown", key); previous?.focus?.(); };
  }, [onClose]);
  const secure = typeof window !== "undefined" && window.isSecureContext;
  return <div className="phone-overlay" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="phone-card pt-card" role="dialog" aria-modal="true" aria-labelledby="pt-title">
      <button ref={close} className="phone-close" aria-label="Close controller tester" onClick={onClose}>✕</button>
      <span className="phone-eyebrow">🎮 CONTROLLER TESTER</span>
      <h2 id="pt-title" className="pt-title">{pads.length ? `${pads.length} CONTROLLER${pads.length > 1 ? "S" : ""} SEEN` : "NO CONTROLLER SEEN YET"}</h2>
      <p className="phone-note">Press buttons: each box lights up while that button is pressed (its value shows under it). {!pads.length && "Browsers only show a controller after a button is pressed on it (not a phone: it appears once paired)."}</p>
      <p className="pt-env">Gamepad API: {gamepadsSupported() ? "available" : "NOT available"} · {secure ? "secure page" : "plain http page"}</p>
      {pads.map(pad => {
        const kind = padKindOf(pad.id), count = Math.max(pad.buttons.length, 17);
        return <section key={pad.index} className="pt-pad" aria-label={`Controller ${pad.index}`}>
          <h3>{pad.id}</h3>
          <p className="pt-meta">index {pad.index} · mapping {pad.mapping} · {pad.buttons.length} buttons · {pad.axes.length} axes{pad.age !== null ? ` · last message ${pad.age} ms ago` : ""}</p>
          <div className="pt-buttons">{Array.from({ length: count }, (_, i) => {
            const button = pad.buttons[i];
            return <div key={i} className={`pt-btn ${button?.down ? "on" : ""} ${button ? "" : "missing"}`} data-index={i} title={button ? `button ${i}` : `button ${i} is not reported`}>
              <b>{labelFor(i, kind)}</b><small>#{i}</small><i>{button ? button.value.toFixed(2) : "none"}</i>
            </div>;
          })}</div>
          <div className="pt-axes">{pad.axes.map((value, i) => <div key={i} className="pt-axis" data-axis={i}>
            <span>{AXIS_NAMES[i] ?? `AXIS ${i}`} <small>#{i}</small></span>
            <div className="pt-bar"><em style={{ left: `${50 + Math.max(-1, Math.min(1, value)) * 50}%` }}/></div>
            <i>{value.toFixed(2)}</i>
          </div>)}</div>
        </section>;
      })}
      <div className="phone-actions"><button className="phone-button" onClick={onClose}>DONE</button></div>
    </div>
  </div>;
}
