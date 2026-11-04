import { BOT_LEVEL_NAMES, BOT_LEVELS_3D, TARGETS } from "@/game3d/config";
import { MAPS_3D } from "@/game3d/maps";
import type { AdminAction, MetaMessage } from "@/game3d/protocol";
import type { Settings3 } from "@/game3d/types";
import { buttonNames, type Names } from "./buttonNames";

// The admin's menu (hold OPTIONS, MENU on Xbox): what it offers depends on where the party is.
// activate runs on ✕ and says whether the menu should close; adjust runs on left/right.
export type MenuItem = { key: string; label: string; value?: string; disabled?: boolean; activate?: () => boolean; adjust?: (direction: 1 | -1) => void };
type Send = (action: AdminAction, settings?: Partial<Settings3>, id?: number) => void;

const step = <T,>(list: readonly T[], current: T, direction: number) => list[(list.indexOf(current) + direction + list.length) % list.length];

export function adminItems(meta: MetaMessage, send: Send, n: Names = buttonNames()): MenuItem[] {
  const close: MenuItem = { key: "close", label: "CLOSE", activate: () => true };
  const mapName = (id: string) => MAPS_3D.find(m => m.id === id)?.name ?? id;
  const current = meta.phase === "lobby" ? meta.settings.map : meta.map;
  const nextMap = step(MAPS_3D.map(m => m.id), current, 1);
  if (meta.phase === "lobby") {
    const s = meta.settings, set = (settings: Partial<Settings3>) => send("settings", settings);
    const cycle = <T,>(list: readonly T[], value: T, apply: (next: T) => void) => ({ adjust: (d: 1 | -1) => apply(step(list, value, d)), activate: () => { apply(step(list, value, 1)); return false; } });
    return [
      { key: "start", label: "START MATCH", disabled: !meta.canStart, value: meta.canStart ? undefined : meta.seats.some(seat => seat.ready && seat.connected && !seat.bot) ? "add a CPU or a pilot" : `press ${n.cross} to ready first`, activate: () => { send("start"); return true; } },
      { key: "map", label: "ARENA", value: mapName(s.map), ...cycle(MAPS_3D.map(m => m.id), s.map, map => set({ map })) },
      { key: "target", label: "FIRST TO", value: String(s.target), ...cycle(TARGETS, s.target, target => set({ target })) },
      { key: "powerups", label: "POWERUPS", value: s.powerups ? "ON" : "OFF", ...cycle([true, false], s.powerups, powerups => set({ powerups })) },
      { key: "bots", label: "COMPUTER PLANES", value: String(s.bots), ...cycle([0, 1, 2, 3, 4, 5], s.bots, bots => set({ bots })) },
      { key: "level", label: "CPU LEVEL", value: BOT_LEVEL_NAMES[s.botLevel], ...cycle(BOT_LEVELS_3D, s.botLevel, botLevel => set({ botLevel })) },
      { key: "lock", label: "TARGET LOCK", value: s.lock ? "ON" : "OFF", ...cycle([true, false], s.lock, lock => set({ lock })) },
      // Everyone else in the party (not computer planes, not the admin) can be removed.
      ...meta.seats.filter(seat => !seat.bot && seat.id !== meta.admin).map(seat => ({ key: `kick-${seat.id}`, label: `REMOVE ${seat.name}`, value: seat.connected ? "" : "away", activate: () => { send("kick", undefined, seat.id); return false; } })),
      close,
    ];
  }
  const items: MenuItem[] = meta.phase === "over"
    ? [{ key: "rematch", label: "REMATCH", activate: () => { send("rematch"); return true; } }]
    : [{ key: "skip", label: "SKIP", value: meta.phase === "countdown" ? "start now" : meta.phase === "playing" ? "" : "next round now", disabled: meta.phase === "playing", activate: () => { send("skip"); return true; } }];
  items.push(
    { key: "next", label: "NEXT MAP", value: mapName(nextMap), activate: () => { send("nextMap"); return true; } },
    { key: "lobby", label: "RETURN TO LOBBY", activate: () => { send("lobby"); return true; } },
    close,
  );
  return items;
}
