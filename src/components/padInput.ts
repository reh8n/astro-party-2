import { PAD_AXES, PAD_BUTTONS, type PadState } from "@/game3d/padLink";

// What the phone's fingers are doing: which buttons are down (each remembers every finger on it, so a second finger
// letting go never releases the first) and where the stick is. No DOM in here; the page feeds it pointer events.
export class PadInput {
  private fingers = new Map<number, Set<number>>();
  private axes = Array.from({ length: PAD_AXES }, () => 0);
  // True when a button went down or came up since the last takeChange().
  private dirty = false;

  // A finger lands on a button. Returns true when the button just went down.
  press(button: number, finger: number): boolean {
    if (button < 0 || button >= PAD_BUTTONS) return false;
    const set = this.fingers.get(button) ?? new Set<number>();
    const first = set.size === 0;
    set.add(finger);
    this.fingers.set(button, set);
    if (first) this.dirty = true;
    return first;
  }
  release(button: number, finger: number): boolean {
    const set = this.fingers.get(button);
    if (!set?.delete(finger)) return false;
    if (set.size) return false;
    this.fingers.delete(button);
    this.dirty = true;
    return true;
  }
  isDown(button: number) { return this.fingers.has(button); }
  // Axes 0/1 are the left stick, 2/3 the right.
  stick(index: 0 | 1, x: number, y: number) { this.axes[index * 2] = x; this.axes[index * 2 + 1] = y; }
  // Everything let go (the page lost focus, the phone was turned upright, a touch was cancelled).
  clear() {
    if (this.fingers.size) this.dirty = true;
    this.fingers.clear();
    this.axes.fill(0);
  }
  get busy() { return this.fingers.size > 0 || this.axes.some(v => v !== 0); }
  state(): PadState {
    let b = 0;
    for (const button of this.fingers.keys()) b |= 1 << button;
    return { b, a: this.axes.map(v => Math.round(v * 100) / 100) };
  }
  takeChange() { const changed = this.dirty; this.dirty = false; return changed; }
}

// The stick: a finger's offset from where it landed, as -1..1 on each axis (a full push is `radius` pixels), with the length capped at 1.
export function stickFrom(dx: number, dy: number, radius: number): { x: number; y: number } {
  const length = Math.hypot(dx, dy);
  if (!length) return { x: 0, y: 0 };
  const scale = Math.min(1, length / radius) / length;
  return { x: dx * scale, y: dy * scale };
}
