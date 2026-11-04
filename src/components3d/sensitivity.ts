// Each person's own controller feel, set on their own device and saved there (nothing goes to the Mac):
// TURN scales how fast the stick (and rudder) turns the plane; LOOK scales the right stick's look-around speed and reach.
export type Sens = { turn: number; look: number };
export type SensKey = keyof Sens;
export const SENS_MIN = 0.5, SENS_MAX = 2, SENS_STEP = 0.1, SENS_KEY = "astro3d-sens";
export const DEFAULT_SENS: Sens = { turn: 1, look: 1 };
export const SENS_ROWS: { key: SensKey; label: string; hint: string }[] = [
  { key: "turn", label: "TURN", hint: "how fast the stick and rudder turn you" },
  { key: "look", label: "LOOK", hint: "right stick: look-around speed and reach" },
];

// Snap to a 10% step and keep it in range; anything that isn't a number falls back to the default.
export const clampSens = (value: unknown, fallback = 1) => typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(SENS_MAX, Math.max(SENS_MIN, value)) * 10) / 10 : fallback;
export const stepSens = (sens: Sens, key: SensKey, direction: 1 | -1): Sens => ({ ...sens, [key]: clampSens(sens[key] + direction * SENS_STEP) });
export const sensPercent = (value: number) => Math.round(value * 100);
export function parseSens(raw: string | null): Sens {
  try {
    const data = raw ? JSON.parse(raw) : null;
    return { turn: clampSens(data?.turn), look: clampSens(data?.look) };
  } catch { return DEFAULT_SENS; }
}
export function loadSens(): Sens {
  try { return parseSens(localStorage.getItem(SENS_KEY)); } catch { return DEFAULT_SENS; /* Private mode. */ }
}
export function saveSens(sens: Sens) {
  try { localStorage.setItem(SENS_KEY, JSON.stringify(sens)); } catch { /* Private mode. */ }
}
