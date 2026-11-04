import { isDown, listGamepads } from "@/game3d/gamepadList";
import type { Action } from "./types";

// PS4 / PS5 and Xbox controllers (and any other "standard" gamepad) through the browser Gamepad API.
// Standard button order, the same on PlayStation and Xbox: 0 = ✕ / A, 1 = ○ / B, 4 = L1 / LB, 5 = R1 / RB, 6 = L2 / LT, 7 = R2 / RT, 8 = Share / View, 9 = OPTIONS / Menu.
// Browsers only reveal a controller after one of its buttons is pressed while the page is open.
// (cross, circle, l1... are the PlayStation names; they are just the standard slots, so Xbox pads use them too.)
export type PadButton = "cross" | "circle" | "l1" | "r1" | "l2" | "r2" | "options" | "view";
// 6 = L2, 7 = R2 (triggers count as pressed past halfway). Axes 0 and 1 are the left stick.
export const BUTTON_INDEX: Record<PadButton, number> = { cross: 0, circle: 1, l1: 4, r1: 5, l2: 6, r2: 7, view: 8, options: 9 };
const BUTTONS = Object.keys(BUTTON_INDEX) as PadButton[];
// In a match: ✕ / A shoots, R1 / RB turns right, L1 / LB turns left (with one-way steering both turn right).
export const PAD_ACTIONS: Record<Action, PadButton> = { shoot: "cross", move: "r1", left: "l1" };

// Xbox pads announce themselves in their id (Chrome: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e ...)", Safari: "Xbox ... Extended Gamepad").
// A phone used as a controller (see src/components/remotePads.ts) calls itself "Phone controller" and has the PlayStation layout.
export type PadKind = "ps" | "xbox" | "phone";
export const padKind = (id: string): PadKind => /phone controller/i.test(id) ? "phone" : /xbox|microsoft|045e|xinput/i.test(id) ? "xbox" : "ps";
export const padTitle = (kind: PadKind) => ({ ps: "PS", xbox: "XBOX", phone: "PHONE" })[kind];
// What each button is called on the pad in your hands.
const NAMES: Record<PadKind, Record<PadButton, string>> = {
  ps: { cross: "✕", circle: "○", l1: "L1", r1: "R1", l2: "L2", r2: "R2", options: "OPTIONS", view: "SHARE" },
  xbox: { cross: "A", circle: "B", l1: "LB", r1: "RB", l2: "LT", r2: "RT", options: "MENU", view: "VIEW" },
  phone: { cross: "✕", circle: "○", l1: "L1", r1: "R1", l2: "L2", r2: "R2", options: "OPTIONS", view: "VIEW" },
};
// One pad's button name, or (for text that covers several pads) every distinct name: "✕ / A". With no pads yet, both.
export function padLabel(button: PadButton, kinds: readonly PadKind[] = []): string {
  const shown = kinds.length ? [...new Set(kinds)] : (["ps", "xbox"] as PadKind[]);
  return shown.map(kind => NAMES[kind][button]).join(" / ");
}

// Two buttons together for each kind of pad in play: "L1 / R1 · LB / RB". With no pads yet, both kinds.
export function padPair(a: PadButton, b: PadButton, kinds: readonly PadKind[] = []): string {
  const shown = kinds.length ? [...new Set(kinds)] : (["ps", "xbox"] as PadKind[]);
  return shown.map(kind => `${NAMES[kind][a]} / ${NAMES[kind][b]}`).join(" · ");
}

export type PadState = { index: number; kind: PadKind; held: Record<PadButton, boolean>; pressed: Record<PadButton, boolean>; stick: { x: number; y: number } };

// Reads every connected controller and reports which buttons are held, and which went down since the last poll.
export class PadReader {
  private last = new Map<number, Record<PadButton, boolean>>();
  private seen: number[] = [];
  // Indices of the controllers found by the last poll.
  connected() { return this.seen; }
  poll(): PadState[] {
    const states: PadState[] = [];
    for (const pad of listGamepads()) {
      const button = (b: PadButton) => isDown(pad.buttons[BUTTON_INDEX[b]]);
      const held = Object.fromEntries(BUTTONS.map(b => [b, button(b)])) as Record<PadButton, boolean>;
      const before = this.last.get(pad.index);
      const pressed = Object.fromEntries(BUTTONS.map(b => [b, held[b] && !before?.[b]])) as Record<PadButton, boolean>;
      this.last.set(pad.index, held);
      states.push({ index: pad.index, kind: padKind(pad.id), held, pressed, stick: { x: pad.axes[0] ?? 0, y: pad.axes[1] ?? 0 } });
    }
    this.seen = states.map(state => state.index);
    return states;
  }
}
// The pause/continue press: OPTIONS (MENU) on any pad, or VIEW (SHARE on PlayStation) in case the browser doesn't report OPTIONS.
export const pausePressed = (state: Pick<PadState, "kind" | "pressed">) => state.pressed.options || state.pressed.view;
