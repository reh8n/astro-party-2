"use client";

import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { MAX_SHOTS, PLAYERS } from "@/game/config";
import type { Seat } from "@/game/crews";
import type { InputManager } from "@/game/input";
import { POWERUPS, powerupLabel, type PowerupStatus } from "@/game/powerups";
import type { Action, Steering } from "@/game/types";
import { Icon, PowerupIcon, ShipIcon } from "./Icons";

// Classic: SHOOT and MOVE. Every other style: LEFT, SHOOT in the middle, RIGHT ("move").
type Button = "shoot" | "move" | "left";
type ButtonProps = { action: Button; player: number; keys: string; input: InputManager; status: PowerupStatus; reversed: boolean; steering: Steering; disabled: boolean };

function ControlButton({ action, player, keys, input, status, reversed, steering, disabled }: ButtonProps) {
  // Each finger on the button. Releasing one finger never lets go of another.
  const fingers = useRef(new Map<number, Action>());
  const [held, setHeld] = useState<ReadonlySet<Action>>(new Set());
  const sync = () => setHeld(new Set(fingers.current.values()));
  useEffect(() => { if (disabled) { fingers.current.clear(); setHeld(new Set()); } }, [disabled]);
  const turn = action !== "shoot", both = steering !== "one";
  const weapon = action === "shoot" && !status.pilot ? status.weapon : null;
  const reverseMove = turn && reversed;
  const release = (event: React.PointerEvent<HTMLButtonElement>) => { input.release(`pointer:${event.pointerId}`); fingers.current.delete(event.pointerId); sync(); };
  const style = weapon ? { "--powerup": POWERUPS[weapon].color } : reverseMove ? { "--powerup": POWERUPS.reverse.color } : undefined;
  const label = status.pilot ? (action === "shoot" ? "THRUST" : both ? (action === "left" ? "LEFT" : "RIGHT") : "TURN") : weapon ? (status.ammo > 1 ? `${POWERUPS[weapon].name} ×${status.ammo}` : POWERUPS[weapon].name) : both && turn ? (action === "left" ? "LEFT" : "RIGHT") : action;
  const hint = status.pilot ? "PILOT · GET CLEAR" : action === "shoot" ? "TAP OR HOLD" : reverseMove ? "REVERSED · 2× DASH" : both ? "2× DASH" : "HOLD TURN · 2× DASH";
  const pressed = held.size > 0 && !disabled;
  return <button
    type="button" className={`control-button ${action} ${pressed ? "is-pressed" : ""} ${weapon || reverseMove ? "is-powered" : ""}`} style={style as CSSProperties}
    aria-label={`Player ${player + 1} ${action === "move" && both ? "right" : action}`} aria-disabled={disabled} tabIndex={disabled ? -1 : 0}
    onContextMenu={e => e.preventDefault()}
    onPointerDown={event => {
      event.preventDefault(); if (disabled) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      input.press(`pointer:${event.pointerId}`, player, action); fingers.current.set(event.pointerId, action); sync();
    }}
    onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
    onKeyDown={event => {
      if ((event.code === "Space" || event.code === "Enter") && !disabled && !event.repeat) { event.preventDefault(); input.press(`button:${player}:${action}`, player, action); setHeld(new Set([action])); }
    }}
    onKeyUp={event => { if (event.code === "Space" || event.code === "Enter") { input.release(`button:${player}:${action}`); setHeld(new Set()); } }}
    onBlur={() => { input.release(`button:${player}:${action}`); setHeld(new Set()); }}
  >
    <span className="control-glyph">{weapon ? <PowerupIcon kind={weapon} size={30}/> : reverseMove ? <PowerupIcon kind="reverse" size={30}/> : <Icon name={action === "left" ? "turnLeft" : status.pilot && action === "shoot" ? "thrust" : action} size={30}/>}</span>
    <span className="control-label">{label}</span>
    {action === "shoot" && !weapon && !status.pilot ? <span className="ammo-pips" aria-label={`${status.shots} of ${MAX_SHOTS} rounds`}>{Array.from({ length: MAX_SHOTS }, (_, i) => <i key={i} className={i < status.shots ? "loaded" : ""}/>)}</span>
      : <span className="control-hint">{hint}</span>}
    <kbd>{keys}</kbd>
  </button>;
}

// Keyboard keys shown on a button. P1 Classic: Q shoots, W/E turn. Other styles: Q left, W shoots, E right.
function keyLabel(player: number, button: Button, steering: Steering, crew: boolean) {
  const [first, third, second] = PLAYERS[player].keys as readonly string[];
  if (crew) return [first, second, third].join("/");
  if (steering === "one") return button === "shoot" ? first : `${second}/${third}`;
  return button === "left" ? first : button === "shoot" ? second : third;
}

// One corner of the screen per player. Crew members get a single big button for their role.
// Memoized: the HUD keeps a ship's status object unchanged until something on it changes.
export const TouchControls = memo(function TouchControls({ player, name, seat, input, status, alive, reversed, steering, out, disabled }: { player: number; name: string; seat: Seat; input: InputManager; status: PowerupStatus; alive: boolean; reversed: boolean; steering: Steering; out: string; disabled: boolean }) {
  const ship = PLAYERS[seat.ship];
  const both = steering !== "one";
  const buttons: Button[] = seat.role === "both" ? (both ? ["left", "shoot", "move"] : ["shoot", "move"]) : seat.role === "move" && both ? ["left", "move"] : [seat.role];
  const role = seat.role === "both" ? name : `${name} · ${seat.role === "move" ? "STEER" : "GUNNER"}`;
  return <section className={`control-cluster corner-${player} ${buttons.length === 3 ? "three" : ""} ${seat.role !== "both" ? "crew-seat" : ""} ${!alive ? "eliminated" : ""} ${status.pilot ? "is-pilot" : ""}`} style={{ "--player": ship.color, "--player-rgb": ship.rgb } as CSSProperties} aria-label={`Player ${player + 1} controls`}>
    <div className="cluster-label"><ShipIcon size={13}/><strong>P{player + 1}</strong><span>{role}</span><span className="cluster-status">{!alive ? out : powerupLabel(status)}</span></div>
    <div className="control-buttons">{buttons.map(action => <ControlButton key={action} {...{ action, player, input, status, reversed, steering, disabled }} keys={keyLabel(player, action, steering, seat.role !== "both")}/>)}</div>
  </section>;
});
