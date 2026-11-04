import { ACTIONS, emptyInput, MAX_PLAYERS, PLAYERS, TOUCH_PLAYERS } from "./config";
import type { Action, Input } from "./types";

// Keys are listed SHOOT, RIGHT, LEFT (Q, E, W for P1); with the middle layout the same keys mean LEFT, RIGHT, SHOOT.
const MIDDLE_ACTIONS: Action[] = ["left", "move", "shoot"];
// Track each finger/key independently: releasing one input never releases another.
export class InputManager {
  // Keyboard layout. classic: Q shoots, W and E turn (P1). middle (every style but Classic): Q turns left, W shoots, E turns right.
  layout: "classic" | "middle" = "classic";
  private sources = new Map<string, { player: number; action: Action }>();
  private pending = new Map<string, { player: number; action: Action }>();
  press(source: string, player: number, action: Action) {
    this.sources.set(source, { player, action });
    this.pending.set(`${player}:${action}`, { player, action });
  }
  release(source: string) { this.sources.delete(source); }
  clear() { this.sources.clear(); this.pending.clear(); }
  snapshot(count: number): Input[] {
    const values = Array.from({ length: count }, emptyInput);
    for (const { player, action } of this.sources.values()) if (values[player]) values[player][action] = true;
    // Preserve taps that begin and end between two simulation frames.
    for (const { player, action } of this.pending.values()) if (values[player]) values[player][action] = true;
    this.pending.clear();
    return values;
  }
  // fliesKeys: which players the keyboard may fly (seats held by a controller ignore their keys). Releases always go through.
  key(code: string, down: boolean, fliesKeys: (player: number) => boolean = () => true) {
    for (let p = 0; p < PLAYERS.length; p++) {
      const index = (PLAYERS[p].codes as readonly string[]).indexOf(code);
      if (index < 0) continue;
      if (down && !fliesKeys(p)) return false;
      if (down) this.press(`key:${code}`, p, this.layout === "middle" ? MIDDLE_ACTIONS[index] : ACTIONS[index]);
      else this.release(`key:${code}`);
      return true;
    }
    return false;
  }
}

// Who flies with what, one entry per human player: a controller's browser index, or null for touch + keyboard.
// The first `touch` players sit on touch and keyboard (their corner and their own keys, P1 = Q/W/E ... P4 = J/K/L);
// controllers fill the seats after them in the order they joined, so any mix works up to six players.
export function inputPlan(touch: number, pads: readonly number[]): (number | null)[] {
  const keys = Math.max(0, Math.min(TOUCH_PLAYERS, touch));
  return [...Array.from({ length: keys }, () => null), ...pads.slice(0, MAX_PLAYERS - keys)];
}
