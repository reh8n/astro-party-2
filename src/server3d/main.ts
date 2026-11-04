// The 3D Astro Party game server. Runs on the Mac next to the web server; every device connects to it over the Wi-Fi.
// Start with `npm run party` (both servers) or `npm run server3d` (this one only).
import { networkInterfaces } from "node:os";
import { WebSocketServer, type WebSocket } from "ws";
import { WS_PORT } from "../game3d/config";
import { Party } from "../game3d/party";
import { CLOSE_BAD_CODE, CLOSE_FULL, CLOSE_HOST_LEFT, CLOSE_KICKED, CLOSE_TAKEN_OVER, cleanPadState, isPadMode, MAX_PHONES, PAD_RATE, PadRooms, RateLimit, type Room } from "../game3d/padLink";
import type { ClientMessage, ServerMessage } from "../game3d/protocol";
import type { Quat, V3 } from "../game3d/vec";

const port = Number(process.env.WS_PORT ?? WS_PORT);
// The web server the players open (party.mjs passes it; PORT may belong to this process under other launchers).
const webPort = Number(process.env.WEB_PORT ?? 3000);
const TICK = 1 / 60;
// Snapshots go out every second tick (30 a second).
const SNAP_EVERY = 2;
// Biggest message a device may send (real ones are well under 1 KB), and how much unsent data a slow device may pile up
// before it skips snapshots.
const MAX_MESSAGE = 16 * 1024, MAX_BACKLOG = 256 * 1024;

const addresses = Object.values(networkInterfaces()).flat().filter(a => a && a.family === "IPv4" && !a.internal).map(a => a!.address);
// Home Wi-Fi addresses first.
addresses.sort((a, b) => Number(b.startsWith("192.168.")) - Number(a.startsWith("192.168.")));
const party = new Party(addresses.map(address => `http://${address}:${webPort}/3d`));
// Where a phone can open the web pages (the QR on an iPad or laptop points at one of these).
const webOrigins = addresses.map(address => `http://${address}:${webPort}`);

// room/padId: set for a "padhost" (its room) and a "pad" (the room it joined and its slot). alive: answered the last ping.
type Client = { socket: WebSocket; role: "player" | "screen" | "padhost" | "pad" | null; seat: number | null; room: Room<Client> | null; padId: number; rate: RateLimit; alive: boolean };
const clients = new Set<Client>();
const padRooms = new PadRooms<Client>();
// Only players and big screens get match snapshots; phone controllers just relay buttons.
const watching = (client: Client) => client.role === "player" || client.role === "screen";
const send = (client: Client, message: ServerMessage) => { if (client.socket.readyState === client.socket.OPEN) client.socket.send(JSON.stringify(message)); };

const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value);
const isV3 = (value: unknown): value is V3 => Array.isArray(value) && value.length === 3 && value.every(finite);
const isQuat = (value: unknown): value is Quat => Array.isArray(value) && value.length === 4 && value.every(finite);

// A host page asks for a room (or its old one back); a phone joins one by code. Both end in a close code the phone can read.
function openRoom(client: Client, message: Extract<ClientMessage, { t: "hello" }>) {
  if (!isPadMode(message.mode)) { send(client, { t: "paderror", reason: "bad" }); client.socket.close(CLOSE_BAD_CODE, "Bad mode"); return; }
  const opened = padRooms.open(client, message.mode, message.code);
  if (!opened) { send(client, { t: "paderror", reason: "busy" }); client.socket.close(CLOSE_FULL, "Too many rooms"); return; }
  client.role = "padhost"; client.room = opened.room;
  // The same page came back (a reload) before its old connection closed: the old one steps aside and the phones stay.
  if (opened.previous) { opened.previous.room = null; opened.previous.socket.close(CLOSE_TAKEN_OVER, "Taken over"); }
  send(client, { t: "padroom", code: opened.room.code, mode: opened.room.mode, max: MAX_PHONES[opened.room.mode], urls: webOrigins });
  opened.room.pads.forEach((pad, id) => { if (pad) send(client, { t: "padjoin", pad: id }); });
}
function joinRoom(client: Client, message: Extract<ClientMessage, { t: "hello" }>) {
  const joined = padRooms.join(message.code, client);
  if (typeof joined === "string") {
    send(client, { t: "paderror", reason: joined });
    client.socket.close(joined === "code" ? CLOSE_BAD_CODE : CLOSE_FULL, joined === "code" ? "No such code" : "Already paired");
    return;
  }
  client.role = "pad"; client.room = joined.room; client.padId = joined.id; client.rate = new RateLimit(PAD_RATE);
  send(client, { t: "padready", mode: joined.room.mode, pad: joined.id });
  send(joined.room.host, { t: "padjoin", pad: joined.id });
}
// A host or phone connection ended: the room closes for its phones, or the phone's slot frees up.
function leaveRoom(client: Client) {
  const room = client.room;
  if (!room) return;
  client.room = null;
  if (client.role === "padhost") for (const pad of padRooms.close(room)) { pad.room = null; pad.socket.close(CLOSE_HOST_LEFT, "Host left"); }
  else if (client.role === "pad") { const id = padRooms.leave(room, client); if (id !== null) send(room.host, { t: "padleave", pad: id }); }
}

function handle(client: Client, message: ClientMessage) {
  if (message.t === "hello") {
    // One hello per connection: a second one can't take more seats or change role.
    if (client.role !== null) return;
    if (message.role === "padhost") return openRoom(client, message);
    if (message.role === "pad") return joinRoom(client, message);
    if (message.role !== "screen" && message.role !== "player") return;
    if (message.role === "screen") { client.role = "screen"; send(client, { t: "welcome", seat: null, token: "" }); }
    else {
      client.role = "player";
      const { seat, token } = party.join(typeof message.token === "string" ? message.token : undefined);
      // A seat can only be driven by one device at a time: an older connection for the same seat is dropped.
      if (seat !== null) for (const other of clients) if (other !== client && other.seat === seat) { other.seat = null; other.socket.close(4000, "Seat taken over"); }
      client.seat = seat;
      send(client, { t: "welcome", seat, token, full: seat === null });
    }
    send(client, party.meta());
    return;
  }
  // A phone's buttons go to its host (validated, and dropped past a sane rate). Phones and hosts can do nothing else.
  if (client.role === "pad" && message.t === "padstate" && client.room) {
    const state = cleanPadState(message);
    if (state && client.rate.allow(performance.now())) send(client.room.host, { t: "padstate", pad: client.padId, b: state.b, a: state.a });
    return;
  }
  if (client.role === "padhost" && message.t === "padkick" && client.room) {
    const room = client.room;
    room.pads.forEach((pad, id) => { if (pad && (message.pad === undefined || message.pad === id)) pad.socket.close(CLOSE_KICKED, "Disconnected by the host"); });
    return;
  }
  if (client.role === "player" && client.seat !== null) {
    const seat = client.seat;
    if (message.t === "pose" && isV3(message.p) && isV3(message.v) && isQuat(message.q) && finite(message.w) && finite(message.th)) {
      party.pose(seat, { warp: message.w, p: message.p, q: message.q, v: message.v, throttle: message.th, shoot: message.s === 1 });
    } else if (message.t === "lock") party.lockNext(seat, message.dir === -1 ? -1 : 1);
    else if (message.t === "name" && typeof message.name === "string") party.setName(seat, message.name);
    else if (message.t === "ready") party.setReady(seat, message.ready === true);
    else if (message.t === "pad") party.setPad(seat, message.connected === true);
    else if (message.t === "admin" && party.admin() === seat) {
      if (message.action === "start") party.start();
      else if (message.action === "skip") party.skip();
      else if (message.action === "nextMap") party.nextMap();
      else if (message.action === "lobby") party.toLobby();
      else if (message.action === "rematch") party.rematch();
      else if (message.action === "settings" && message.settings && typeof message.settings === "object") party.updateSettings(message.settings);
      else if (message.action === "kick" && typeof message.id === "number" && message.id !== seat && party.kick(message.id)) {
        for (const other of clients) if (other.seat === message.id) { other.seat = null; other.socket.close(4001, "Removed from the party"); }
      }
    }
  }
  // The big screen ("screen") only watches; it can't change anything.
}

const server = new WebSocketServer({ port, host: "0.0.0.0", perMessageDeflate: false, maxPayload: MAX_MESSAGE });
server.on("connection", socket => {
  const client: Client = { socket, role: null, seat: null, room: null, padId: -1, rate: new RateLimit(PAD_RATE), alive: true };
  clients.add(client);
  // A broken frame (bad text, too big…) ends only that device's connection; everyone else keeps playing.
  socket.on("error", error => { console.warn(`Dropped a connection: ${error.message}`); socket.terminate(); });
  socket.on("message", data => {
    let message: ClientMessage;
    try { message = JSON.parse(String(data)); } catch { return; /* Not JSON: ignore it. */ }
    if (!message || typeof message !== "object") return;
    try { handle(client, message); } catch (error) { console.error("Error handling a message:", error); }
  });
  socket.on("pong", () => { client.alive = true; });
  socket.on("close", () => {
    clients.delete(client);
    leaveRoom(client);
    if (client.seat !== null && ![...clients].some(other => other.seat === client.seat)) party.disconnect(client.seat);
  });
});

let last = performance.now(), accumulator = 0, ticks = 0, sentVersion = -1;
setInterval(() => {
  const now = performance.now();
  accumulator = Math.min(accumulator + (now - last) / 1000, 0.25);
  last = now;
  while (accumulator >= TICK) {
    party.tick(TICK);
    accumulator -= TICK;
    if (++ticks % SNAP_EVERY === 0) {
      const snap = JSON.stringify(party.snap());
      // A device that can't keep up skips snapshots instead of piling them up.
      for (const client of clients) if (watching(client) && client.socket.readyState === client.socket.OPEN && client.socket.bufferedAmount < MAX_BACKLOG) client.socket.send(snap);
    }
  }
  if (party.version !== sentVersion) {
    sentVersion = party.version;
    const meta = party.meta();
    for (const client of clients) if (watching(client)) send(client, meta);
  }
}, 1000 / 120);

// Hosts and phones that stop answering pings (a phone out of Wi-Fi, an iPad asleep) are dropped, so their room or slot frees up.
setInterval(() => {
  for (const client of clients) if (client.role === "padhost" || client.role === "pad") {
    if (!client.alive) { client.socket.terminate(); continue; }
    client.alive = false;
    try { client.socket.ping(); } catch { /* Closing anyway. */ }
  }
}, 5000);

server.on("error", error => { console.error(`3D game server error: ${error.message}`); process.exit(1); });
server.on("listening", () => console.log(`3D Astro Party game server on ws://0.0.0.0:${port} · players open ${party.urls[0] ?? `http://localhost:${webPort}/3d`}`));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { server.close(); process.exit(0); });
