// Every gamepad the page can read, in one place: the browser's real pads plus the phones used as controllers.
// The games read pads only through listGamepads() (nothing patches navigator.getGamepads), and judge buttons with isDown() / analog().

// Phone pads come from whoever registers here (src/components/remotePads.ts); each returns its connected phones as Gamepads.
type PadSource = () => Gamepad[];
const sources = new Set<PadSource>();
export const addPadSource = (source: PadSource) => { sources.add(source); return () => { sources.delete(source); }; };

// Safari may hand back a non-array, nulls, or throw; Chrome returns a live array. Both end up as a plain list of connected pads.
export function mergePads(real: ArrayLike<Gamepad | null> | null | undefined, phones: readonly Gamepad[] = []): Gamepad[] {
  const list: Gamepad[] = [];
  if (real && typeof real.length === "number") for (let i = 0; i < real.length; i++) { const pad = real[i]; if (pad && pad.connected !== false) list.push(pad); }
  for (const pad of phones) if (pad && !list.some(other => other.index === pad.index)) list.push(pad);
  return list.sort((a, b) => a.index - b.index);
}
export function listGamepads(): Gamepad[] {
  let real: ArrayLike<Gamepad | null> | null = null;
  try { if (typeof navigator !== "undefined" && typeof navigator.getGamepads === "function") real = navigator.getGamepads(); } catch { /* Blocked (insecure page, policy): phones still work. */ }
  const phones: Gamepad[] = [];
  for (const source of sources) { try { phones.push(...source()); } catch { /* A broken source must not hide the real pads. */ } }
  return mergePads(real, phones);
}
// Can this page see gamepads at all (a real controller or a phone)?
export const gamepadsSupported = () => typeof navigator !== "undefined" && (typeof navigator.getGamepads === "function" || sources.size > 0);

type Pad1 = { pressed?: boolean; value?: number } | null | undefined;
// Pressed: the browser says so, or the value is past halfway (Safari calls anything over 0.1 pressed; some pads only report a value).
export const isDown = (button: Pad1) => !!button && (button.pressed === true || (button.value ?? 0) > 0.5);
// Triggers: 0..1. A pad that only says "pressed" counts as fully pulled; a hair of rest noise doesn't count.
export const analog = (button: Pad1) => { const value = button?.value ?? 0; return value > 0.05 ? Math.min(1, value) : button?.pressed ? 1 : 0; };

// What a pad is doing right now, as a set of tokens ("b5" button 5 down, "a1+" axis 1 pushed past halfway).
function activity(pad: Gamepad): Set<string> {
  const set = new Set<string>();
  Array.from(pad.buttons ?? []).forEach((button, i) => { if (isDown(button)) set.add(`b${i}`); });
  Array.from(pad.axes ?? []).forEach((value, i) => { if (value > 0.5) set.add(`a${i}+`); else if (value < -0.5) set.add(`a${i}-`); });
  return set;
}
// Picks the controller in use. It sticks with one pad and switches only when another pad does something NEW (a button goes down,
// a stick passes halfway), so a controller with a stuck button or a drifting stick can't fight a phone for the seat.
export class PadPicker {
  private current: number | null = null;
  private before = new Map<number, Set<string>>();
  pick(pads: readonly Gamepad[]): Gamepad | null {
    if (!pads.length) { this.current = null; this.before.clear(); return null; }
    const now = new Map<number, Set<string>>();
    let fresh: Gamepad | undefined, busy: Gamepad | undefined;
    for (const pad of pads) {
      const set = activity(pad), old = this.before.get(pad.index);
      now.set(pad.index, set);
      if (set.size && !busy) busy = pad;
      if (pad.index !== this.current && old && [...set].some(token => !old.has(token))) fresh = pad;
    }
    this.before = now;
    if (fresh) this.current = fresh.index;
    else if (!pads.some(pad => pad.index === this.current)) this.current = (busy ?? pads[0]).index;
    return pads.find(pad => pad.index === this.current) ?? null;
  }
}
