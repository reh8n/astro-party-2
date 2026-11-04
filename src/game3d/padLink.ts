// Phone controllers: a phone scans a QR code on the iPad / laptop and becomes a gamepad for that device. The game server only
// relays: the page that wants phones ("padhost") gets a room code, a phone ("pad") joins with it and sends its buttons and stick.
// Everything here is plain code shared by the server and the browser, so tests can drive it without sockets.

// 3d: one phone per cockpit. classic: one shared screen, up to six phones next to the real controllers.
export type PadMode = "3d" | "classic";
export const isPadMode = (value: unknown): value is PadMode => value === "3d" || value === "classic";
export const MAX_PHONES: Record<PadMode, number> = { "3d": 1, classic: 6 };
// Standard-mapping gamepad: 18 buttons (0 ✕, 1 ○, 2 □, 3 △, 4–7 L1 R1 L2 R2, 9 OPTIONS, 12–15 D-pad, 17 touchpad) and 4 axes.
export const PAD_BUTTONS = 18, PAD_AXES = 4;
export const PAD_BUTTON = { cross: 0, circle: 1, square: 2, triangle: 3, l1: 4, r1: 5, l2: 6, r2: 7, options: 9, up: 12, down: 13, left: 14, right: 15, view: 17 } as const;
// A phone may send this many states a second (it sends 30 while a finger is down); the rest are dropped.
export const PAD_RATE = 90;
// Most host rooms the server keeps at once.
export const MAX_ROOMS = 32;
// A host that hears nothing from a phone for this long treats its buttons as let go (a locked or sleeping phone).
export const PHONE_STALE_MS = 2500;
// Websocket close codes the server uses on a phone (and a taken-over host).
export const CLOSE_TAKEN_OVER = 4000, CLOSE_BAD_CODE = 4002, CLOSE_FULL = 4003, CLOSE_HOST_LEFT = 4004, CLOSE_KICKED = 4005;

// Room codes: six characters, no 0/O/1/I/L so they read out loud and type without mix-ups.
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
// Random characters from the browser/Node crypto source; bytes past the last whole multiple of the alphabet are skipped so no letter is likelier.
export function makeCode(fill: (bytes: Uint8Array) => void = bytes => { crypto.getRandomValues(bytes); }): string {
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let code = "";
  while (code.length < CODE_LENGTH) {
    const bytes = new Uint8Array(16);
    fill(bytes);
    for (const byte of bytes) if (byte < limit && code.length < CODE_LENGTH) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return code;
}
// What a typed or scanned code should look like once cleaned up (spaces and case don't matter), or null.
export function cleanCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.replace(/\s+/g, "").toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}

// One phone's state: b has bit n set while button n is held; a is the four axes (-1..1, y down is positive).
export type PadState = { b: number; a: number[] };
export const idlePadState = (): PadState => ({ b: 0, a: [0, 0, 0, 0] });
export const encodeButtons = (held: readonly boolean[]) => held.reduce((mask, down, i) => (down && i < PAD_BUTTONS ? mask | (1 << i) : mask), 0);
export const decodeButtons = (mask: number) => Array.from({ length: PAD_BUTTONS }, (_, i) => (mask & (1 << i)) !== 0);
const r2 = (value: number) => Math.round(value * 100) / 100;
// The checked state from a phone's message, or null when anything is off (not a whole mask, wrong axis count, NaN…).
export function cleanPadState(message: { b?: unknown; a?: unknown }): PadState | null {
  const { b, a } = message;
  if (typeof b !== "number" || !Number.isInteger(b) || b < 0 || b >= 1 << PAD_BUTTONS) return null;
  if (!Array.isArray(a) || a.length !== PAD_AXES || !a.every(v => typeof v === "number" && Number.isFinite(v))) return null;
  return { b, a: a.map(v => r2(Math.max(-1, Math.min(1, v)))) };
}

// A tap that goes down and up between two game frames (a quick finger, a slow iPad, both messages arriving together) would never be seen
// by a game that reads the pad once a frame. The host keeps a button looking pressed for at least this long.
export const MIN_PRESS_MS = 80;
export class PressStretch {
  private raw = 0;
  private downAt = new Map<number, number>();
  private until = new Map<number, number>();
  // The phone's newest state arrived.
  push(b: number, now: number) {
    for (let i = 0; i < PAD_BUTTONS; i++) {
      const was = (this.raw & (1 << i)) !== 0, is = (b & (1 << i)) !== 0;
      if (is && !was) this.downAt.set(i, now);
      else if (was && !is) { const start = this.downAt.get(i) ?? now; if (now - start < MIN_PRESS_MS) this.until.set(i, start + MIN_PRESS_MS); }
    }
    this.raw = b;
  }
  // The buttons to show as held at `now`.
  mask(now: number) {
    let mask = this.raw;
    for (const [i, end] of this.until) { if (now < end) mask |= 1 << i; else this.until.delete(i); }
    return mask;
  }
}

// The browser's Gamepad shape for one phone (what navigator.getGamepads() would return for a real standard pad).
export const PHONE_PAD_ID = "Phone controller (STANDARD GAMEPAD)";
// Virtual pads sit after the real ones (browsers number real pads 0–3).
export const VIRTUAL_BASE = 8;
export function virtualGamepad(slot: number, state: PadState, timestamp: number): Gamepad {
  const held = decodeButtons(state.b);
  return {
    id: PHONE_PAD_ID, index: VIRTUAL_BASE + slot, connected: true, mapping: "standard", timestamp,
    axes: Array.from({ length: PAD_AXES }, (_, i) => state.a[i] ?? 0),
    buttons: held.map(down => ({ pressed: down, touched: down, value: down ? 1 : 0 })),
  } as unknown as Gamepad;
}

// The addresses a phone can open, best first. here: the page asking (a device that reached the Mac at a numeric address
// knows that address works); origins: the Mac's own Wi-Fi addresses from the game server. ws: a game-server port override.
export type Here = { protocol: string; hostname: string; port: string };
const isLocalHost = (host: string) => host === "localhost" || host === "[::1]" || host === "::1" || host.endsWith(".localhost") || /^127\./.test(host);
const isIPv4 = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
export function padUrls(code: string, origins: readonly string[], here: Here, ws?: string | null): string[] {
  const own = here.protocol === "http:" && here.hostname && !isLocalHost(here.hostname) ? `http://${here.hostname}${here.port ? `:${here.port}` : ""}` : null;
  const list = own && isIPv4(here.hostname) ? [own, ...origins] : [...origins, ...(own ? [own] : [])];
  const query = `code=${code}${ws && /^\d{2,5}$/.test(ws) ? `&ws=${ws}` : ""}`;
  return [...new Set(list)].map(origin => `${origin}/pad?${query}`);
}

// A fixed one-second window: allow() is false once more than `limit` calls arrive inside it.
export class RateLimit {
  private start = 0; private count = 0;
  constructor(private limit: number, private window = 1000) {}
  allow(now: number) {
    if (now - this.start >= this.window) { this.start = now; this.count = 0; }
    return ++this.count <= this.limit;
  }
}

// The server's book of rooms. T is whatever the server keeps per connection.
export type Room<T> = { code: string; mode: PadMode; host: T; pads: (T | null)[] };
export class PadRooms<T> {
  rooms = new Map<string, Room<T>>();
  constructor(private fill?: (bytes: Uint8Array) => void) {}
  // A host opens a room. want: the code it had before a reload; it keeps it if nobody else holds it, and takes over the
  // room if its old connection hasn't closed yet (previous is that old host). Null when the server is full.
  open(host: T, mode: PadMode, want?: unknown): { room: Room<T>; previous: T | null } | null {
    const code = cleanCode(want), held = code ? this.rooms.get(code) : undefined;
    if (code && held && held.mode === mode && held.host !== host) {
      const previous = held.host;
      held.host = host;
      return { room: held, previous };
    }
    if (this.rooms.size >= MAX_ROOMS) return null;
    let fresh = code && !held ? code : makeCode(this.fill);
    while (this.rooms.has(fresh)) fresh = makeCode(this.fill);
    const room: Room<T> = { code: fresh, mode, host, pads: Array.from({ length: MAX_PHONES[mode] }, () => null) };
    this.rooms.set(fresh, room);
    return { room, previous: null };
  }
  // A phone joins with the code: the lowest free slot, or why not.
  join(rawCode: unknown, pad: T): { room: Room<T>; id: number } | "code" | "full" {
    const code = cleanCode(rawCode), room = code ? this.rooms.get(code) : undefined;
    if (!room) return "code";
    const id = room.pads.indexOf(null);
    if (id < 0) return "full";
    room.pads[id] = pad;
    return { room, id };
  }
  // A phone left: the slot it held, or null.
  leave(room: Room<T>, pad: T): number | null {
    const id = room.pads.indexOf(pad);
    if (id >= 0) room.pads[id] = null;
    return id >= 0 ? id : null;
  }
  // The host is gone: the room closes, and these phones lose it.
  close(room: Room<T>): T[] {
    if (this.rooms.get(room.code) === room) this.rooms.delete(room.code);
    return room.pads.filter((pad): pad is T => pad !== null);
  }
}
