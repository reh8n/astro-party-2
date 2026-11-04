import { idleInput, shapeStick, type FlightInput } from "@/game3d/flight";
import { analog, isDown, listGamepads, PadPicker } from "@/game3d/gamepadList";
import { padKindOf, type PadKind, type ViewButton } from "./buttonNames";

// One player's PS4/PS5 or Xbox controller (through the browser Gamepad API), with a keyboard backup for laptops.
// Standard layout: 0 ✕/A, 1 ○/B, 2 □/X, 3 △/Y, 4 L1/LB, 5 R1/RB, 6 L2/LT, 7 R2/RT, 8 Xbox VIEW, 9 OPTIONS/MENU, 10 L3, 11 R3,
// 17 PS touchpad (Chrome); axes 0/1 left stick, 2/3 right stick. Xbox pads have no touchpad: VIEW switches the camera.
// "menu" is the keyboard's M (opens the admin menu); it has no controller button.
export type Button = "cross" | "circle" | "square" | "triangle" | "l1" | "r1" | "options" | "r3" | "touchpad" | "view" | "up" | "down" | "left" | "right" | "menu";
const BUTTON_INDEX: Record<Button, number> = { cross: 0, circle: 1, square: 2, triangle: 3, l1: 4, r1: 5, options: 9, r3: 11, view: 8, up: 12, down: 13, left: 14, right: 15, touchpad: 17, menu: -1 };
const BUTTONS = Object.keys(BUTTON_INDEX) as Button[];
export type ControlState = {
  pad: boolean; padName: string; padKind: PadKind;
  flight: FlightInput; shoot: boolean;
  // Right stick (or arrow keys): look around, -1..1 each way (x right, y up). view: switch camera this frame.
  look: { x: number; y: number }; view: boolean;
  // Some browsers (Safari: 17 buttons, no touchpad) don't report the touchpad; then R3 switches the view instead. Xbox pads use VIEW.
  viewButton: ViewButton;
  // Buttons held now, and the ones that went down since the last read.
  held: Record<Button, boolean>; pressed: Record<Button, boolean>;
  // Target lock: D-pad left/right (Z/C on a keyboard) switched target this frame (-1 left, 1 right, 0 not).
  lock: -1 | 0 | 1;
  // The left stick, raw (-1..1), for moving through menus.
  stick: { x: number; y: number };
  // Any button or stick moved (wakes the page up for a controller).
  active: boolean;
};

// Keyboard backup: W/S nose down/up, A/D roll, Q/E rudder, R faster, F slower, SPACE shoots, X dashes, T levels,
// V switches the view, G opens the settings (□), arrows look around, Z/C switch the target lock, ENTER is ✕ in menus.
const KEY_BUTTONS: Record<string, Button> = { Enter: "cross", KeyX: "circle", Escape: "options", KeyT: "triangle", KeyV: "touchpad", KeyG: "square", KeyM: "menu", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

export class Controls {
  private keys = new Set<string>();
  private keyPressed = new Set<Button>();
  private keyLock: -1 | 0 | 1 = 0;
  private last: Record<Button, boolean> = Object.fromEntries(BUTTONS.map(b => [b, false])) as Record<Button, boolean>;
  private picker = new PadPicker();
  private detach: () => void = () => {};

  attach() {
    const typing = () => { const el = document.activeElement; return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement; };
    const down = (event: KeyboardEvent) => {
      if (typing()) return;
      if (!this.keys.has(event.code) && KEY_BUTTONS[event.code]) this.keyPressed.add(KEY_BUTTONS[event.code]);
      if (event.code === "Space" && !this.keys.has(event.code)) this.keyPressed.add("cross");
      if ((event.code === "KeyZ" || event.code === "KeyC") && !this.keys.has(event.code)) this.keyLock = event.code === "KeyZ" ? -1 : 1;
      this.keys.add(event.code);
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
    };
    const up = (event: KeyboardEvent) => { this.keys.delete(event.code); };
    const blur = () => this.keys.clear();
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    this.detach = () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
    return () => this.detach();
  }

  // The controller in use (real or phone); it changes only when another one does something new.
  private gamepad(): Gamepad | null { return this.picker.pick(listGamepads()); }

  read(): ControlState {
    const pad = this.gamepad(), k = (code: string) => this.keys.has(code);
    const padKind = pad ? padKindOf(pad.id) : "ps";
    const held = Object.fromEntries(BUTTONS.map(b => [b, isDown(pad?.buttons[BUTTON_INDEX[b]])])) as Record<Button, boolean>;
    // PlayStation pads: if OPTIONS isn't reported (Safari maps SHARE and OPTIONS to 8 and 9; some pads only give one), SHARE stands in.
    if (padKind !== "xbox" && padKind !== "phone") held.options = held.options || held.view;
    const pressed = Object.fromEntries(BUTTONS.map(b => [b, (held[b] && !this.last[b]) || this.keyPressed.has(b)])) as Record<Button, boolean>;
    // The controller's D-pad only (the arrow keys look around instead).
    const lock = held.left && !this.last.left ? -1 : held.right && !this.last.right ? 1 : this.keyLock;
    this.last = held; this.keyPressed.clear(); this.keyLock = 0;
    // A pad with no stick axes (a plain Safari "gamepad") steers with its D-pad instead.
    const noSticks = !!pad && pad.axes.length < 2, dpad = (i: number) => i === 0 ? (held.right ? 1 : 0) - (held.left ? 1 : 0) : i === 1 ? (held.down ? 1 : 0) - (held.up ? 1 : 0) : 0;
    const axis = (i: number) => (noSticks ? dpad(i) : pad?.axes[i]) ?? 0, trigger = (i: number) => analog(pad?.buttons[i]);
    const keyAxis = (plus: boolean, minus: boolean) => (plus ? 1 : 0) - (minus ? 1 : 0);
    const flight = idleInput();
    // Plane style: stick pulled down (positive axis) noses up; left/right rolls; L1/R1 rudder.
    flight.pitch = shapeStick(axis(1)) || keyAxis(k("KeyS"), k("KeyW")) * 0.8;
    flight.roll = shapeStick(axis(0)) || keyAxis(k("KeyD"), k("KeyA")) * 0.8;
    flight.yaw = keyAxis(held.r1 || k("KeyE"), held.l1 || k("KeyQ"));
    flight.up = Math.max(trigger(7), k("KeyR") ? 1 : 0);
    flight.down = Math.max(trigger(6), k("KeyF") ? 1 : 0);
    flight.dash = pressed.circle;
    flight.level = pressed.triangle;
    // A quick tap that starts and ends between two frames still fires once.
    const shoot = held.cross || k("Space") || pressed.cross;
    const look = { x: shapeStick(axis(2)) || keyAxis(k("ArrowRight"), k("ArrowLeft")), y: -shapeStick(axis(3)) || keyAxis(k("ArrowUp"), k("ArrowDown")) };
    const touchpad = !pad || !!pad.buttons[BUTTON_INDEX.touchpad];
    // Xbox: the VIEW button. PlayStation: the touchpad (or R3 where it isn't reported). The keyboard's V counts as the touchpad.
    const view = pressed.touchpad || (padKind === "xbox" ? pressed.view : !touchpad && pressed.r3);
    const active = !!pad && (Array.from(pad.buttons).some(b => isDown(b)) || pad.axes.some(a => Math.abs(a) > 0.3));
    return { pad: !!pad, padName: pad?.id.replace(/\s*\(.*\)\s*/g, " ").trim() ?? "", padKind, flight, shoot, look, view, viewButton: padKind === "xbox" || padKind === "phone" ? "VIEW" : touchpad ? "TOUCHPAD" : "R3", held, pressed, lock, stick: { x: axis(0), y: axis(1) }, active };
  }
}
