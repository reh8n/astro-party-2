import { memo, type CSSProperties } from "react";
import { ART_COLORS, POWERUP_ART } from "@/game/art";
import { CLASS_PIXELS } from "@/game/render";
import type { PowerupKind, ShipClass } from "@/game/types";

// Pixel icons are drawn as one SVG path per colour (not one square per pixel) and built once per sprite,
// because the HUD re-renders many times a second during a match.
type Layer = { d: string; code: string };
function layers(cells: [number, number, string][]): Layer[] {
  const byCode = new Map<string, string>();
  for (const [x, y, code] of cells) byCode.set(code, (byCode.get(code) ?? "") + `M${x} ${y}h1v1h-1z`);
  return [...byCode].map(([code, d]) => ({ code, d }));
}
// Pixel ship with the same outline the canvas sprite uses.
function shipLayers(pixels: string[]) {
  const filled = (x: number, y: number) => pixels[y]?.[x] !== undefined && pixels[y][x] !== "0";
  const cells: [number, number, string][] = [];
  for (let y = -1; y < 10; y++) for (let x = -1; x < 10; x++) {
    if (filled(x, y)) cells.push([x, y, pixels[y][x]]);
    else if (filled(x + 1, y) || filled(x - 1, y) || filled(x, y + 1) || filled(x, y - 1)) cells.push([x, y, "o"]);
  }
  return layers(cells);
}
const SHIP_LAYERS = { classic: shipLayers(CLASS_PIXELS.classic), tank: shipLayers(CLASS_PIXELS.tank), scout: shipLayers(CLASS_PIXELS.scout) };
const SHIP_FILLS: Record<string, string> = { o: "#070a14", "2": "#e2f9ff", "3": "#c9d1e8" };
export const ShipIcon = memo(function ShipIcon({ color = "currentColor", size = 36, style, shipClass = "classic" }: { color?: string; size?: number; style?: CSSProperties; shipClass?: ShipClass }) {
  return <svg width={size} height={size} viewBox="-1 -1 11 11" aria-hidden="true" style={style} shapeRendering="crispEdges">
    {SHIP_LAYERS[shipClass].map(({ code, d }) => <path key={code} d={d} fill={SHIP_FILLS[code] ?? color} opacity={code === "4" ? 0.7 : 1}/>)}
  </svg>;
});
const POWERUP_LAYERS = Object.fromEntries(Object.entries(POWERUP_ART).map(([kind, rows]) => [kind,
  layers(rows.flatMap((row, y) => [...row].flatMap((code, x): [number, number, string][] => code === "." ? [] : [[x, y, code]])))])) as Record<PowerupKind, Layer[]>;
// A powerup's pixel art, the same sprite the arena pickups use.
export const PowerupIcon = memo(function PowerupIcon({ kind, size = 30 }: { kind: PowerupKind; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true" shapeRendering="crispEdges" className="powerup-art">
    {POWERUP_LAYERS[kind].map(({ code, d }) => <path key={code} d={d} fill={ART_COLORS[code]}/>)}
  </svg>;
});
// Line icons, built once (not on every render).
const ICONS: Record<string, React.ReactNode> = {
    move: <><path d="M20 10a8 8 0 1 0-2 8"/><path d="M20 4v6h-6"/></>,
    bot: <><rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 4v4M9 13h.01M15 13h.01M9 16h6M2 12v3M22 12v3"/></>,
    turnLeft: <><path d="M4 10a8 8 0 1 1 2 8"/><path d="M4 4v6h6"/></>,
    pad: <><path d="M7 7h10a5 5 0 0 1 5 5l.5 4a3 3 0 0 1-5.4 2L15 16H9l-2.1 2a3 3 0 0 1-5.4-2L2 12a5 5 0 0 1 5-5z"/><path d="M7 10v4M5 12h4"/><circle cx="16" cy="11" r=".6"/><circle cx="18" cy="13" r=".6"/></>,
    touch: <><path d="M9 11V5a2 2 0 0 1 4 0v6"/><path d="M13 9a2 2 0 0 1 4 0v3a8 8 0 0 1-8 8 6 6 0 0 1-5-3l-1.5-3a1.6 1.6 0 0 1 2.7-1.6L7 14V7"/></>,
    shoot: <><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/><circle cx="12" cy="12" r="6"/><path d="M12 10v4m-2-2h4"/></>,
    dash: <><path d="M5 20V9h11"/><path d="m12 5 4 4-4 4"/><path d="M2 20h3"/></>,
    pilot: <><circle cx="12" cy="7" r="4"/><path d="M10 7h4M7 21v-7a5 5 0 0 1 10 0v7M9 21v-4m6 4v-4"/></>,
    thrust: <><path d="m12 3 6 9h-4v7h-4v-7H6z"/></>,
    ship: <path d="m12 3 3 6 5 4v4l-5-2-3 4-3-4-5 2v-4l5-4z"/>,
    crew: <><path d="m8 4 2 4 3 3v3l-3-1-2 3-2-3-3 1v-3l3-3z"/><circle cx="17" cy="8" r="3"/><path d="M13 20a4 4 0 0 1 8 0"/></>,
    juggernaut: <><path d="M4 18 6 7l4 4 2-6 2 6 4-4 2 11z"/><path d="M4 21h16"/></>,
    ball: <><circle cx="12" cy="12" r="9"/><path d="m12 7 4 3-1.5 5h-5L8 10z"/></>,
    dark: <path d="M20 14a8 8 0 1 1-10-10 7 7 0 0 0 10 10z"/>,
    expand: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>,
    shrink: <path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>,
    share: <><path d="M12 15V3m-4 4 4-4 4 4"/><path d="M8 10H5v11h14V10h-3"/></>,
    pushup: <><circle cx="19" cy="9" r="2"/><path d="M3 15h2l12-4m-6 2v4m-8 0h18"/></>,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6"/>,
    back: <path d="M20 12H4m6-6-6 6 6 6"/>,
    pause: <><path d="M8 5v14M16 5v14"/></>,
    play: <path d="m8 4 12 8-12 8z"/>,
    close: <path d="m6 6 12 12M6 18 18 6"/>,
    sound: <><path d="m11 4-5 4H2v8h4l5 4zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></>,
    mute: <><path d="m11 4-5 4H2v8h4l5 4zM16 9l6 6m0-6-6 6"/></>,
    help: <><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3v.1"/></>,
    rotate: <><rect x="5" y="3" width="11" height="18" rx="2"/><path d="M20 7v8l-3-3m3 3 3-3"/></>,
    home: <><path d="m3 10 9-7 9 7v11H3zM9 21v-8h6v8"/></>,
    replay: <><path d="M3 5v6h6"/><path d="M4 10a8 8 0 1 1 1 9"/></>,
};
export const Icon = memo(function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">{ICONS[name] ?? ICONS.help}</svg>;
});
