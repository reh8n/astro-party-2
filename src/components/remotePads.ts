import { serverUrl } from "@/components3d/net";
import { addPadSource } from "@/game3d/gamepadList";
import { CLOSE_BAD_CODE, CLOSE_FULL, CLOSE_HOST_LEFT, CLOSE_KICKED, cleanCode, idlePadState, isPadMode, padUrls, PressStretch, PHONE_STALE_MS, virtualGamepad, type PadMode, type PadState } from "@/game3d/padLink";
import type { ClientMessage, ServerMessage } from "@/game3d/protocol";

// Phone controllers, both ends. The host page (an iPad or laptop cockpit, or the classic game) opens a room on the game server and
// shows each phone that joins as a virtual standard-mapping gamepad, so the input code that reads PS / Xbox pads picks phones up too (through listGamepads in src/game3d/gamepadList.ts).
// The phone page (/pad) joins with the room's code and sends its buttons and stick.

export type PhoneHost = {
  // off: not started. unavailable: the game server can't be reached (not running, or this page isn't plain http on the Wi-Fi).
  status: "off" | "connecting" | "ready" | "unavailable";
  code: string;
  // Addresses a phone can open (with the code in them), best first.
  urls: string[];
  // Room slots of the phones connected now.
  phones: number[];
};
export const noPhones: PhoneHost = { status: "off", code: "", urls: [], phones: [] };

const codeKey = (mode: PadMode) => `astro-padhost-${mode}`;
const savedCode = (mode: PadMode) => { try { return cleanCode(sessionStorage.getItem(codeKey(mode))) ?? undefined; } catch { return undefined; } };
// This tab opened phone controllers before (a reload): they should come back by themselves (and keep their code, so phones re-pair).
export const hadPhones = (mode: PadMode) => savedCode(mode) !== undefined;

// Gamepad events for pages that listen for them (the games poll instead, but this keeps virtual pads honest).
function fire(type: "gamepadconnected" | "gamepaddisconnected", gamepad: Gamepad) {
  try { window.dispatchEvent(new GamepadEvent(type, { gamepad })); }
  catch { const event = new Event(type); Object.defineProperty(event, "gamepad", { value: gamepad }); window.dispatchEvent(event); }
}

// The phones of every running host, as Gamepads for listGamepads() (the games read pads only through it; navigator is left alone).
const hosts = new Set<RemotePads>();
addPadSource(() => {
  const now = performance.now(), list: Gamepad[] = [];
  for (const host of hosts) for (const [slot, pad] of host.pads) {
    // A phone that went quiet (locked, out of Wi-Fi) counts as everything let go.
    list.push(virtualGamepad(slot, now - pad.seen < PHONE_STALE_MS ? { b: pad.stretch.mask(now), a: pad.state.a } : idlePadState(), pad.at));
  }
  return list;
});

// The host side. start() opens the room; the phones show up as gamepads until stop().
export class RemotePads {
  state: PhoneHost = noPhones;
  pads = new Map<number, { state: PadState; seen: number; at: number; stretch: PressStretch }>();
  private socket: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  // Once the room has opened, a dropped game server is retried; before that it just says "unavailable".
  private opened = false;
  constructor(readonly mode: PadMode, private onChange: (state: PhoneHost) => void, private onPair: () => void = () => {}) {}

  // Opens the room; again after "unavailable" (the server may be up now). Does nothing while it's already running.
  start() {
    if (!this.stopped && this.state.status !== "unavailable") return;
    this.stopped = false; this.opened = false;
    this.connect();
  }
  stop() {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.dropAll();
    hosts.delete(this);
    this.set({ ...noPhones });
  }
  // Disconnect one phone (its slot), or all of them.
  kick(pad?: number) { this.send({ t: "padkick", pad }); }

  private connect() {
    this.set({ ...this.state, status: "connecting" });
    let socket: WebSocket;
    // A page served over https can't open ws://, and some browsers refuse it outright.
    try { socket = new WebSocket(serverUrl()); } catch { this.set({ ...noPhones, status: "unavailable" }); return; }
    this.socket = socket;
    socket.onopen = () => this.send({ t: "hello", role: "padhost", mode: this.mode, code: savedCode(this.mode) });
    socket.onmessage = event => { try { this.onMessage(JSON.parse(String(event.data)) as ServerMessage); } catch { /* Ignore. */ } };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.dropAll();
      if (this.stopped) return;
      if (!this.opened) { this.set({ ...noPhones, status: "unavailable" }); return; }
      this.set({ ...this.state, status: "connecting", phones: [] });
      this.retry = setTimeout(() => this.connect(), 1500);
    };
  }
  private onMessage(message: ServerMessage) {
    if (message.t === "padroom") {
      this.opened = true;
      try { sessionStorage.setItem(codeKey(this.mode), message.code); } catch { /* Private mode. */ }
      const ws = new URLSearchParams(location.search).get("ws");
      const urls = padUrls(message.code, message.urls, { protocol: location.protocol, hostname: location.hostname, port: location.port }, ws);
      hosts.add(this);
      this.set({ status: "ready", code: message.code, urls, phones: this.state.phones });
    } else if (message.t === "padjoin") {
      const now = performance.now(), pad = { state: idlePadState(), seen: now, at: now, stretch: new PressStretch() };
      this.pads.set(message.pad, pad);
      fire("gamepadconnected", virtualGamepad(message.pad, pad.state, now));
      this.set({ ...this.state, phones: [...this.pads.keys()] });
      this.onPair();
    } else if (message.t === "padleave") {
      const pad = this.pads.get(message.pad);
      if (pad) fire("gamepaddisconnected", virtualGamepad(message.pad, idlePadState(), performance.now()));
      this.pads.delete(message.pad);
      this.set({ ...this.state, phones: [...this.pads.keys()] });
    } else if (message.t === "padstate") {
      const pad = this.pads.get(message.pad), now = performance.now();
      if (pad) { pad.state = { b: message.b, a: message.a }; pad.stretch.push(message.b, now); pad.seen = now; pad.at = now; }
    }
  }
  private dropAll() {
    for (const slot of this.pads.keys()) fire("gamepaddisconnected", virtualGamepad(slot, idlePadState(), performance.now()));
    this.pads.clear();
  }
  private send(message: ClientMessage) { if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message)); }
  private set(state: PhoneHost) { this.state = state; this.onChange(state); }
}

// The phone side. Pairs with a room by code, sends its state, and reconnects by itself.
// invalid: no such code (never paired). host-left: the iPad/laptop page went away. full: another phone has the 3D seat.
// kicked: the host disconnected this phone. unreachable: the game server can't be reached.
export type PhoneStatus = "connecting" | "paired" | "host-left" | "invalid" | "full" | "kicked" | "unreachable";
export class PhoneLink {
  private socket: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private everPaired = false;
  paired = false;
  constructor(private code: string | null, private onStatus: (status: PhoneStatus, mode: PadMode | null) => void) {}

  start() {
    this.stopped = false;
    if (!cleanCode(this.code)) { this.onStatus("invalid", null); return; }
    this.onStatus("connecting", null);
    this.connect();
  }
  // The page is back on screen (phone unlocked): don't wait for the retry timer.
  wake() {
    if (this.stopped || this.paired || (this.socket && this.socket.readyState === WebSocket.CONNECTING)) return;
    if (this.retry) { clearTimeout(this.retry); this.retry = null; }
    if (this.socket && this.socket.readyState === WebSocket.OPEN) return;
    this.connect();
  }
  send(state: PadState) { if (this.paired && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ t: "padstate", b: state.b, a: state.a } satisfies ClientMessage)); }
  stop() {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = null; this.paired = false;
    socket?.close();
  }

  private connect() {
    let socket: WebSocket;
    try { socket = new WebSocket(serverUrl()); } catch { this.onStatus("unreachable", null); this.later(3000); return; }
    this.socket = socket;
    socket.onopen = () => { socket.send(JSON.stringify({ t: "hello", role: "pad", code: this.code ?? undefined } satisfies ClientMessage)); };
    socket.onmessage = event => {
      try {
        const message = JSON.parse(String(event.data)) as ServerMessage;
        if (message.t === "padready" && isPadMode(message.mode)) { this.paired = true; this.everPaired = true; this.onStatus("paired", message.mode); }
      } catch { /* Ignore. */ }
    };
    socket.onclose = event => {
      if (this.socket !== socket) return;
      this.socket = null;
      const wasPaired = this.paired;
      this.paired = false;
      if (this.stopped) return;
      if (event.code === CLOSE_KICKED) this.onStatus("kicked", null);
      else if (event.code === CLOSE_BAD_CODE) {
        // After pairing, a missing room means the host closed it; it may come back with the same code.
        this.onStatus(this.everPaired ? "host-left" : "invalid", null);
        if (this.everPaired) this.later(2500);
      } else if (event.code === CLOSE_HOST_LEFT) { this.onStatus("host-left", null); this.later(1500); }
      else if (event.code === CLOSE_FULL) { this.onStatus("full", null); this.later(2500); }
      else { this.onStatus(wasPaired || this.everPaired ? "connecting" : "unreachable", null); this.later(1500); }
    };
  }
  private later(ms: number) { this.retry = setTimeout(() => { this.retry = null; if (!this.stopped) this.connect(); }, ms); }
}
