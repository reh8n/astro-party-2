import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import WebSocket from "ws";

// The real 3D game server over real sockets, on a private port: broken frames and repeated hellos.
const PORT = 3900 + Math.floor(Math.random() * 90);
const URL = `ws://127.0.0.1:${PORT}`;

async function startServer() {
  const server = spawn(process.execPath, ["--import", "tsx", "src/server3d/main.ts"], { env: { ...process.env, WS_PORT: String(PORT), WEB_PORT: "3999" }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server didn't start:\n${output}`)), 20000);
    server.stdout.on("data", chunk => { output += chunk; if (output.includes("game server on")) { clearTimeout(timer); resolve(); } });
    server.stderr.on("data", chunk => { output += chunk; });
    server.on("exit", code => reject(new Error(`server exited (${code}):\n${output}`)));
  });
  return server;
}
async function connect() {
  const socket = new WebSocket(URL);
  const messages: { t: string; [key: string]: unknown }[] = [];
  socket.on("message", data => messages.push(JSON.parse(String(data))));
  // The close code, whenever the connection ends (even before anyone asks).
  const closed = new Promise<number>(resolve => socket.on("close", code => resolve(code)));
  await once(socket, "open");
  return { socket, messages, closed };
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const lastMeta = (messages: { t: string; [key: string]: unknown }[]) => messages.filter(m => m.t === "meta").at(-1) as { seats: { id: number; connected: boolean }[] } | undefined;

test("game server: a broken frame drops only that connection; repeated hellos can't take extra seats; only the admin controls", async () => {
  const server = await startServer();
  try {
    const player = await connect();
    player.socket.send(JSON.stringify({ t: "hello", role: "player" }));
    await wait(300);
    assert.equal(player.messages.find(m => m.t === "welcome")?.seat, 0);

    // Invalid UTF-8 in a text frame.
    const bad = await connect();
    bad.socket.send(Buffer.from([0xff, 0xfe, 0xfd]), { binary: false });
    await once(bad.socket, "close");
    await wait(300);
    assert.equal(server.exitCode, null, "server still running");
    const before = player.messages.length;
    await wait(300);
    assert.ok(player.messages.length > before, "the first player still gets snapshots");

    // Six hellos on one socket: still just one seat.
    const greedy = await connect();
    for (let i = 0; i < 6; i++) greedy.socket.send(JSON.stringify({ t: "hello", role: "player" }));
    await wait(400);
    assert.equal(greedy.messages.filter(m => m.t === "welcome").length, 1);
    assert.equal(lastMeta(player.messages)?.seats.length, 2);
    // A second hello can't switch a player to the big screen either.
    greedy.socket.send(JSON.stringify({ t: "hello", role: "screen" }));
    greedy.socket.send(JSON.stringify({ t: "settings", settings: { target: 3 } }));
    await wait(300);
    assert.equal((lastMeta(player.messages) as unknown as { settings: { target: number } }).settings.target, 5);
    // When it leaves, its one seat shows as disconnected.
    greedy.socket.close();
    await wait(400);
    assert.deepEqual(lastMeta(player.messages)?.seats.map(s => s.connected), [true, false]);

    // The big screen only watches: it can't change settings, even with an admin message.
    const screen = await connect();
    screen.socket.send(JSON.stringify({ t: "hello", role: "screen" }));
    screen.socket.send(JSON.stringify({ t: "settings", settings: { target: 3 } }));
    screen.socket.send(JSON.stringify({ t: "admin", action: "settings", settings: { target: 3 } }));
    screen.socket.send(JSON.stringify({ t: "admin", action: "kick", id: 1 }));
    await wait(300);
    assert.equal((lastMeta(player.messages) as unknown as { settings: { target: number } }).settings.target, 5);
    assert.equal(lastMeta(player.messages)?.seats.length, 2);
    // The admin's controller can change settings and remove a player.
    player.socket.send(JSON.stringify({ t: "admin", action: "settings", settings: { target: 3 } }));
    player.socket.send(JSON.stringify({ t: "admin", action: "kick", id: 1 }));
    await wait(300);
    assert.equal((lastMeta(player.messages) as unknown as { settings: { target: number } }).settings.target, 3);
    assert.equal(lastMeta(player.messages)?.seats.length, 1);
    screen.socket.close();

    // An oversized message is refused without hurting anyone else.
    const big = await connect();
    big.socket.send("x".repeat(100_000));
    await once(big.socket, "close");
    await wait(200);
    assert.equal(server.exitCode, null);
    player.socket.close();
  } finally {
    server.kill();
  }
});

// Phone controllers: a host page opens a room, phones join it with the code, and the server relays their buttons.
type Msg = { t: string; [key: string]: unknown };
const send = (socket: WebSocket, message: object) => socket.send(JSON.stringify(message));
async function openHost(mode: "3d" | "classic", code?: string) {
  const host = await connect();
  send(host.socket, { t: "hello", role: "padhost", mode, code });
  await wait(150);
  return { ...host, room: host.messages.find(m => m.t === "padroom") as Msg | undefined };
}
async function joinPad(code: unknown) {
  const pad = await connect();
  send(pad.socket, { t: "hello", role: "pad", code });
  await wait(150);
  return pad;
}
const states = (messages: Msg[]) => messages.filter(m => m.t === "padstate");

test("phone relay: pairing, forwarding, limits, bad codes, host gone, kick, takeover", async () => {
  const server = await startServer();
  try {
    // A 3D host gets a six-character code (no look-alike letters) and the Mac's web addresses.
    const host = await openHost("3d");
    const code = host.room!.code as string;
    assert.match(code, /^[A-HJKMNP-Z2-9]{6}$/);
    assert.equal(host.room!.max, 1);
    assert.ok(Array.isArray(host.room!.urls) && (host.room!.urls as string[]).every(u => u.endsWith(":3999")));

    // Wrong codes: a clear error and a close code the phone understands (4002).
    for (const bad of ["ZZZZZZ", "abc", "", 12345, null, "ABCDE!"]) {
      const pad = await joinPad(bad);
      assert.equal(pad.messages.find(m => m.t === "paderror")?.reason, "code", `code ${String(bad)}`);
      assert.equal(await pad.closed, 4002);
    }
    // A bad mode is refused too.
    const weird = await connect();
    send(weird.socket, { t: "hello", role: "padhost", mode: "tv" });
    assert.equal(await weird.closed, 4002);

    // The phone pairs (lowercase and spaces in the code don't matter); the host hears about it.
    const phone = await joinPad(` ${code.slice(0, 3).toLowerCase()} ${code.slice(3)} `);
    assert.deepEqual(phone.messages.find(m => m.t === "padready"), { t: "padready", mode: "3d", pad: 0 });
    assert.deepEqual(host.messages.filter(m => m.t === "padjoin"), [{ t: "padjoin", pad: 0 }]);

    // A second phone for a 3D room: already paired.
    const second = await joinPad(code);
    assert.equal(second.messages.find(m => m.t === "paderror")?.reason, "full");
    assert.equal(await second.closed, 4003);

    // Good states reach the host (axes clamped); bad ones (wrong length, non-integer or huge mask, wrong types) are dropped.
    send(phone.socket, { t: "padstate", b: 1 | (1 << 7), a: [0.5, -2, 0, 9] });
    for (const bad of [{ b: 1.5, a: [0, 0, 0, 0] }, { b: 1 << 20, a: [0, 0, 0, 0] }, { b: -1, a: [0, 0, 0, 0] }, { b: 1, a: [0, 0] }, { b: 1, a: [0, 0, 0, "x"] }, { b: "1", a: [0, 0, 0, 0] }, { b: 1, a: null }, { a: [0, 0, 0, 0] }]) send(phone.socket, { t: "padstate", ...bad });
    await wait(250);
    assert.deepEqual(states(host.messages), [{ t: "padstate", pad: 0, b: 129, a: [0.5, -1, 0, 1] }]);

    // Too many states a second are dropped (90/s), but a normal stream isn't.
    host.messages.length = 0;
    for (let i = 0; i < 400; i++) send(phone.socket, { t: "padstate", b: i % 2, a: [0, 0, 0, 0] });
    await wait(400);
    const got = states(host.messages).length;
    assert.ok(got > 0 && got <= 90, `forwarded ${got} of 400`);

    // Phones and hosts have no party powers and get no match traffic.
    const player = await connect();
    send(player.socket, { t: "hello", role: "player" });
    await wait(300);
    for (const socket of [host.socket, phone.socket]) {
      send(socket, { t: "admin", action: "settings", settings: { target: 3 } });
      send(socket, { t: "settings", settings: { target: 3 } });
      send(socket, { t: "admin", action: "kick", id: 0 });
      send(socket, { t: "name", name: "HACK" }); send(socket, { t: "ready", ready: true });
    }
    await wait(300);
    const meta = lastMeta(player.messages) as unknown as { settings: { target: number }; seats: { name: string; ready: boolean }[] };
    assert.equal(meta.settings.target, 5);
    assert.equal(meta.seats.length, 1);
    assert.equal(meta.seats[0].ready, false);
    assert.equal(host.messages.some(m => m.t === "snap" || m.t === "meta" || m.t === "welcome"), false);
    assert.equal(phone.messages.some(m => m.t === "snap" || m.t === "meta" || m.t === "welcome"), false);
    // They can't take seats with a "player"-style hello after their own hello either.
    send(phone.socket, { t: "hello", role: "player" });
    await wait(200);
    assert.equal(lastMeta(player.messages)?.seats.length, 1);
    // A pad can't act as a host, and a phone's padkick does nothing.
    send(phone.socket, { t: "padkick" });
    await wait(150);
    assert.equal(phone.socket.readyState, WebSocket.OPEN);

    // The host disconnects the phone: it closes with 4005, the host sees it leave, and the slot is free again.
    host.messages.length = 0;
    send(host.socket, { t: "padkick" });
    assert.equal(await phone.closed, 4005);
    await wait(150);
    assert.deepEqual(host.messages.filter(m => m.t === "padleave"), [{ t: "padleave", pad: 0 }]);
    const again = await joinPad(code);
    assert.equal(again.messages.find(m => m.t === "padready")?.pad, 0);

    // The host's page reloads and asks for its old code before its old connection closed: it takes the room over, the phone stays.
    const reborn = await openHost("3d", code);
    assert.equal(reborn.room!.code, code);
    assert.equal(await host.closed, 4000);
    assert.deepEqual(reborn.messages.filter(m => m.t === "padjoin"), [{ t: "padjoin", pad: 0 }]);
    assert.equal(again.socket.readyState, WebSocket.OPEN);
    // A host asking for a code a room of the other mode holds gets a fresh one.
    const classicAsks = await openHost("classic", code);
    assert.notEqual(classicAsks.room!.code, code);
    classicAsks.socket.close();

    // The host really leaves: its phone is told (4004) and the code stops working.
    reborn.socket.close();
    assert.equal(await again.closed, 4004);
    const late = await joinPad(code);
    assert.equal(late.messages.find(m => m.t === "paderror")?.reason, "code");
    player.socket.close();
  } finally {
    server.kill();
  }
});

test("phone relay: a classic room takes six phones, frees a slot when one leaves, and keeps rooms apart", async () => {
  const server = await startServer();
  try {
    const host = await openHost("classic"), code = host.room!.code as string;
    assert.equal(host.room!.max, 6);
    const other = await openHost("3d");
    assert.notEqual(other.room!.code, code);
    const phones = [];
    for (let i = 0; i < 6; i++) { const pad = await joinPad(code); assert.equal(pad.messages.find(m => m.t === "padready")?.pad, i); phones.push(pad); }
    const seventh = await joinPad(code);
    assert.equal(seventh.messages.find(m => m.t === "paderror")?.reason, "full");
    // Each phone's state arrives labelled with its own slot, and only at its own host.
    send(phones[2].socket, { t: "padstate", b: 1, a: [0, 0, 0, 0] });
    send(phones[5].socket, { t: "padstate", b: 2, a: [0, 0, 0, 0] });
    await wait(200);
    assert.deepEqual(states(host.messages).map(m => [m.pad, m.b]), [[2, 1], [5, 2]]);
    assert.equal(states(other.messages).length, 0);
    // One leaves: the host is told, and the next phone takes that slot.
    phones[2].socket.close();
    await wait(200);
    assert.deepEqual(host.messages.filter(m => m.t === "padleave"), [{ t: "padleave", pad: 2 }]);
    assert.equal((await joinPad(code)).messages.find(m => m.t === "padready")?.pad, 2);
    // Kicking one phone by slot leaves the others.
    send(host.socket, { t: "padkick", pad: 4 });
    assert.equal(await phones[4].closed, 4005);
    assert.equal(phones[3].socket.readyState, WebSocket.OPEN);
  } finally {
    server.kill();
  }
});
