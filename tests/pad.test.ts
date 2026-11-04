import test from "node:test";
import assert from "node:assert/strict";
import * as padLink from "../src/game3d/padLink";
import { CODE_ALPHABET, CODE_LENGTH, cleanCode, cleanPadState, decodeButtons, encodeButtons, idlePadState, makeCode, MAX_ROOMS, PAD_BUTTON, PadRooms, padUrls, PHONE_PAD_ID, RateLimit, VIRTUAL_BASE, virtualGamepad } from "../src/game3d/padLink";
import { PadInput, stickFrom } from "../src/components/padInput";
import { padKind, padLabel, padTitle } from "../src/game/gamepads";
import { buttonNames, padKindOf } from "../src/components3d/buttonNames";

// Phone controllers: the pure parts (room codes, the state a phone sends, the virtual gamepad, rooms, finger tracking).

test("room codes: six unambiguous characters, unbiased, cleaned up before use", () => {
  assert.equal(CODE_LENGTH, 6);
  assert.ok(!/[01OIL]/.test(CODE_ALPHABET), "no look-alike characters");
  for (let i = 0; i < 200; i++) assert.match(makeCode(), /^[A-HJKMNP-Z2-9]{6}$/);
  assert.notEqual(makeCode(), makeCode());
  // Bytes past the last whole multiple of the alphabet are skipped (31 × 8 = 248), so no letter gets a double share.
  const bytes = [255, 250, 248, 0, 1, 2, 3, 4, 31, 62];
  let n = 0;
  assert.equal(makeCode(out => { for (let i = 0; i < out.length; i++) out[i] = bytes[n++ % bytes.length]; }), "ABCDEA");
  assert.equal(cleanCode(" abc 234 "), "ABC234");
  for (const bad of ["ABC23", "ABC2345", "ABCO23", "ABC1.3", "ABC-23", "", "ÅBC234", 123456, null, undefined, {}]) assert.equal(cleanCode(bad), null, String(bad));
});

test("phone state: buttons as a bit mask, axes checked and clamped", () => {
  const held = Array.from({ length: 18 }, (_, i) => [0, 7, 17].includes(i));
  assert.equal(encodeButtons(held), 1 | (1 << 7) | (1 << 17));
  assert.deepEqual(decodeButtons(encodeButtons(held)), held);
  assert.deepEqual(decodeButtons(0).filter(Boolean), []);
  assert.deepEqual(cleanPadState({ b: 5, a: [0.123, -0.5, 2, -9] }), { b: 5, a: [0.12, -0.5, 1, -1] });
  for (const bad of [{}, { b: 1 }, { b: 1.5, a: [0, 0, 0, 0] }, { b: -1, a: [0, 0, 0, 0] }, { b: 2 ** 18, a: [0, 0, 0, 0] }, { b: 0, a: [0, 0, 0] }, { b: 0, a: [0, 0, 0, 0, 0] },
    { b: 0, a: [0, 0, 0, NaN] }, { b: 0, a: [0, 0, 0, Infinity] }, { b: 0, a: [0, 0, 0, "1"] }, { b: "0", a: [0, 0, 0, 0] }, { b: 0, a: "0000" }]) assert.equal(cleanPadState(bad as never), null, JSON.stringify(bad));
});

test("virtual gamepad: a standard-mapping pad after the real ones", () => {
  const pad = virtualGamepad(2, { b: encodeButtons(Array.from({ length: 18 }, (_, i) => i === PAD_BUTTON.cross || i === PAD_BUTTON.r2)), a: [0.5, -1, 0, 0] }, 1234);
  assert.equal(pad.id, PHONE_PAD_ID);
  assert.match(pad.id, /Phone controller \(STANDARD GAMEPAD\)/);
  assert.equal(pad.index, VIRTUAL_BASE + 2);
  assert.ok(pad.index > 3, "real pads are numbered 0–3");
  assert.equal(pad.connected, true);
  assert.equal(pad.mapping, "standard");
  assert.equal(pad.timestamp, 1234);
  assert.deepEqual([...pad.axes], [0.5, -1, 0, 0]);
  assert.equal(pad.buttons.length, 18);
  assert.deepEqual(pad.buttons[0], { pressed: true, touched: true, value: 1 });
  assert.deepEqual(pad.buttons[7], { pressed: true, touched: true, value: 1 });
  assert.deepEqual(pad.buttons[1], { pressed: false, touched: false, value: 0 });
  assert.equal(virtualGamepad(0, idlePadState(), 0).buttons.some(b => b.pressed), false);
  // Both games recognise it as a phone with PlayStation-style names.
  assert.equal(padKind(pad.id), "phone");
  assert.equal(padKindOf(pad.id), "phone");
  assert.equal(padTitle("phone"), "PHONE");
  assert.equal(padLabel("cross", ["phone"]), "✕");
  assert.equal(buttonNames("phone", "VIEW").view, "VIEW");
  assert.equal(padKind("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)"), "xbox");
  assert.equal(padKind("DualSense Wireless Controller"), "ps");
});

test("phone addresses: the code and a game-server port override travel in the QR", () => {
  const origins = ["http://192.168.1.20:3000", "http://10.0.0.5:3000"];
  const local = { protocol: "http:", hostname: "localhost", port: "3000" };
  assert.deepEqual(padUrls("ABC234", origins, local), ["http://192.168.1.20:3000/pad?code=ABC234", "http://10.0.0.5:3000/pad?code=ABC234"]);
  assert.deepEqual(padUrls("ABC234", origins, local, "3011"), ["http://192.168.1.20:3000/pad?code=ABC234&ws=3011", "http://10.0.0.5:3000/pad?code=ABC234&ws=3011"]);
  // A junk override isn't passed on.
  assert.ok(!padUrls("ABC234", origins, local, "3011&x=<").some(u => u.includes("ws=")));
  // A device that reached the Mac at a numeric address goes first (once, without duplicates); a name goes last.
  assert.deepEqual(padUrls("ABC234", origins, { protocol: "http:", hostname: "10.0.0.5", port: "3000" }), ["http://10.0.0.5:3000/pad?code=ABC234", "http://192.168.1.20:3000/pad?code=ABC234"]);
  assert.deepEqual(padUrls("ABC234", origins, { protocol: "http:", hostname: "mac.local", port: "3010" }).at(-1), "http://mac.local:3010/pad?code=ABC234");
  assert.equal(padUrls("ABC234", origins, { protocol: "http:", hostname: "127.0.0.1", port: "3000" }).length, 2);
});

test("rate limit: more than the limit inside one window is dropped, the next window starts fresh", () => {
  const limit = new RateLimit(90);
  let ok = 0;
  for (let i = 0; i < 300; i++) if (limit.allow(1000 + i / 10)) ok++;
  assert.equal(ok, 90);
  assert.equal(limit.allow(2100), true);
  const steady = new RateLimit(90);
  assert.ok(Array.from({ length: 120 }, (_, i) => steady.allow(i * 33)).every(Boolean), "30 a second is fine");
});

test("rooms: codes, limits per mode, slots, takeover, closing", () => {
  const rooms = new PadRooms<string>();
  const a = rooms.open("hostA", "3d")!, b = rooms.open("hostB", "classic")!;
  assert.notEqual(a.room.code, b.room.code);
  assert.equal(a.room.pads.length, 1);
  assert.equal(b.room.pads.length, 6);
  assert.equal(rooms.join("zzzzzz", "x"), "code");
  assert.equal(rooms.join(undefined, "x"), "code");
  assert.deepEqual(rooms.join(a.room.code.toLowerCase(), "p1"), { room: a.room, id: 0 });
  assert.equal(rooms.join(a.room.code, "p2"), "full");
  for (let i = 0; i < 6; i++) assert.equal((rooms.join(b.room.code, `q${i}`) as { id: number }).id, i);
  assert.equal(rooms.join(b.room.code, "q6"), "full");
  assert.equal(rooms.leave(b.room, "q3"), 3);
  assert.equal(rooms.leave(b.room, "q3"), null);
  assert.equal((rooms.join(b.room.code, "q7") as { id: number }).id, 3);
  // A host back with its old code takes the room over (when it's the same mode), keeping its phones.
  const back = rooms.open("hostA2", "3d", a.room.code)!;
  assert.equal(back.room, a.room);
  assert.equal(back.previous, "hostA");
  assert.equal(back.room.host, "hostA2");
  assert.deepEqual(back.room.pads, ["p1"]);
  // A code held by the other mode isn't taken; a free remembered code is reused.
  assert.notEqual(rooms.open("hostC", "classic", a.room.code)!.room.code, a.room.code);
  assert.equal(rooms.open("hostD", "3d", "ABC234")!.room.code, "ABC234");
  // Closing frees the code and hands back the phones.
  assert.deepEqual(rooms.close(a.room), ["p1"]);
  assert.equal(rooms.join(a.room.code, "late"), "code");
  // The server only keeps so many rooms.
  const crowded = new PadRooms<number>();
  for (let i = 0; i < MAX_ROOMS; i++) assert.ok(crowded.open(i, "3d"));
  assert.equal(crowded.open(99, "3d"), null);
});

test("phone fingers: a second finger on a button never releases the first; stick is clamped; clear lets go of everything", () => {
  const input = new PadInput();
  assert.deepEqual(input.state(), { b: 0, a: [0, 0, 0, 0] });
  assert.equal(input.press(PAD_BUTTON.cross, 1), true);
  assert.equal(input.press(PAD_BUTTON.cross, 2), false);
  assert.equal(input.press(PAD_BUTTON.r2, 3), true);
  assert.equal(input.state().b, 1 | (1 << 7));
  assert.equal(input.release(PAD_BUTTON.cross, 1), false);
  assert.equal(input.isDown(PAD_BUTTON.cross), true);
  assert.equal(input.release(PAD_BUTTON.cross, 2), true);
  assert.equal(input.state().b, 1 << 7);
  assert.equal(input.release(PAD_BUTTON.cross, 2), false, "already up");
  assert.equal(input.takeChange(), true);
  assert.equal(input.takeChange(), false);
  input.stick(0, 0.5, -1);
  assert.deepEqual(input.state().a, [0.5, -1, 0, 0]);
  assert.equal(input.busy, true);
  input.clear();
  assert.deepEqual(input.state(), { b: 0, a: [0, 0, 0, 0] });
  assert.equal(input.busy, false);
  assert.equal(input.press(99, 1), false, "no such button");
  assert.deepEqual(stickFrom(0, 0, 56), { x: 0, y: 0 });
  assert.deepEqual(stickFrom(28, 0, 56), { x: 0.5, y: 0 });
  const far = stickFrom(300, -400, 56);
  assert.ok(Math.abs(Math.hypot(far.x, far.y) - 1) < 1e-9 && far.x > 0 && far.y < 0, "capped at 1 in the same direction");
});

// ---- Gamepad listing and judging (src/game3d/gamepadList.ts): Safari quirks, stuck buttons, phone vs controller.
import { addPadSource, analog, isDown, listGamepads, mergePads, PadPicker } from "../src/game3d/gamepadList";
import { Controls } from "../src/components3d/controls";
const fakePad = (index: number, down: number[] = [], axes = [0, 0, 0, 0], count = 17, id = "DUALSHOCK 4 Wireless Controller Extended Gamepad", mapping = "standard") => ({
  id, index, connected: true, mapping, timestamp: 1, axes,
  buttons: Array.from({ length: count }, (_, i) => ({ pressed: down.includes(i), touched: false, value: down.includes(i) ? 1 : 0 })),
}) as unknown as Gamepad;

test("pressed rule: pressed OR value past half; triggers are analog with a small deadzone", () => {
  assert.equal(isDown({ pressed: true, value: 0 }), true);
  assert.equal(isDown({ pressed: false, value: 0.6 }), true);
  assert.equal(isDown({ pressed: false, value: 0.3 }), false);
  assert.equal(isDown(undefined), false);
  assert.equal(isDown(null), false);
  assert.equal(analog({ pressed: true, value: 0.4 }), 0.4, "an analog trigger keeps its value");
  assert.equal(analog({ pressed: true, value: 0 }), 1, "a digital pressed counts as fully pulled");
  assert.equal(analog({ pressed: false, value: 0.03 }), 0, "rest noise is ignored");
  assert.equal(analog(undefined), 0);
});

test("pad listing: real pads (any array-like, nulls, throwing) merged with phone pads, sorted, no duplicates", () => {
  const phone = virtualGamepad(0, idlePadState(), 5);
  assert.deepEqual(mergePads([null, fakePad(1), null, null], [phone]).map(p => p.index), [1, VIRTUAL_BASE]);
  assert.deepEqual(mergePads({ length: 2, 0: fakePad(0), 1: null } as unknown as ArrayLike<Gamepad | null>).map(p => p.index), [0], "Safari's non-array list");
  assert.deepEqual(mergePads(null, [phone]).map(p => p.index), [VIRTUAL_BASE]);
  assert.deepEqual(mergePads(undefined).length, 0);
  assert.deepEqual(mergePads([{ ...fakePad(2), connected: false } as Gamepad]).length, 0, "disconnected pads are skipped");
  assert.equal(mergePads([fakePad(VIRTUAL_BASE)], [phone]).length, 1, "same index is listed once");
  // listGamepads reads navigator at call time (nothing patches it) and survives a throwing getGamepads.
  const was = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const off = addPadSource(() => [phone]);
  try {
    Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => [fakePad(0)] }, configurable: true });
    assert.deepEqual(listGamepads().map(p => p.index), [0, VIRTUAL_BASE]);
    Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => { throw new Error("SecurityError"); } }, configurable: true });
    assert.deepEqual(listGamepads().map(p => p.index), [VIRTUAL_BASE]);
    Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
    assert.deepEqual(listGamepads().map(p => p.index), [VIRTUAL_BASE], "no Gamepad API: phones still list");
  } finally { off(); if (was) Object.defineProperty(globalThis, "navigator", was); else delete (globalThis as { navigator?: unknown }).navigator; }
});

test("pad picker: sticks with one pad, switches on something NEW, a stuck button can't fight a phone", () => {
  const picker = new PadPicker();
  assert.equal(picker.pick([]), null);
  const stuck = (extra: number[] = []) => fakePad(0, [16, ...extra]), phone = (down: number[] = [], axes = [0, 0, 0, 0]) => fakePad(8, down, axes, 18, "Phone controller (STANDARD GAMEPAD)");
  assert.equal(picker.pick([stuck(), phone()])?.index, 0, "starts on the busy pad");
  assert.equal(picker.pick([stuck(), phone([7])])?.index, 8, "the phone pressing R2 takes over");
  for (let i = 0; i < 5; i++) assert.equal(picker.pick([stuck(), phone([7])])?.index, 8, "the stuck button doesn't win it back");
  assert.equal(picker.pick([stuck([0]), phone([7])])?.index, 0, "a new press on the controller does");
  assert.equal(picker.pick([stuck([0]), phone([7], [0.9, 0, 0, 0])])?.index, 8, "a stick pushed past half is new activity");
  assert.equal(picker.pick([phone()])?.index, 8, "the other pad leaving is fine");
  assert.equal(picker.pick([])?.index ?? null, null);
  assert.equal(new PadPicker().pick([fakePad(1), fakePad(2)])?.index, 1, "idle pads: the first");
});

test("3D controls on a Safari DS4 (17 buttons, value-only triggers, no touchpad) and other odd pads", () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const use = (pad: Gamepad | null) => Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => [pad, null, null, null] }, configurable: true });
  try {
    const controls = new Controls();
    const ds4 = fakePad(0, [], [0, 0, 0, 0], 17);
    // Triggers that only report a value (pressed false), a light pull of R2, L2 half pulled.
    const set = (pad: Gamepad, i: number, value: number) => { (pad.buttons as GamepadButton[])[i] = { pressed: false, touched: false, value } as GamepadButton; };
    set(ds4, 7, 0.7); set(ds4, 6, 0.3);
    use(ds4);
    const a = controls.read();
    assert.equal(a.pad, true);
    assert.equal(a.flight.up, 0.7, "R2 value drives the throttle");
    assert.equal(a.flight.down, 0.3);
    assert.equal(a.viewButton, "R3", "17 buttons: no touchpad, R3 switches the view");
    // R3 (11) switches the view; SHARE (8) stands in for OPTIONS; ✕ with only a value counts.
    const press = (i: number) => { const pad = fakePad(0, [], [0, 0, 0, 0], 17); set(pad, i, 0.8); use(pad); return controls.read(); };
    assert.equal(press(11).view, true, "R3 = view");
    assert.equal(controls.read().view, false);
    assert.equal(press(8).pressed.options, true, "SHARE counts as OPTIONS on a PlayStation pad");
    controls.read();
    assert.equal(press(0).pressed.cross, true, "a button with only a value still presses");
    // A pad with a short button list (no index 11/17) doesn't throw.
    use(fakePad(0, [], [0, 0, 0, 0], 8, "Odd Gamepad", ""));
    assert.doesNotThrow(() => controls.read());
    // A pad without stick axes steers with its D-pad.
    use(fakePad(0, [15, 13], [], 17, "Plain Gamepad", ""));
    const d = controls.read();
    assert.ok(d.flight.roll > 0 && d.flight.pitch !== 0, "D-pad stands in for the stick");
    // An Xbox pad's OPTIONS-equivalent is MENU only; its VIEW (8) must not count as OPTIONS.
    use(fakePad(0, [8], [0, 0, 0, 0], 17, "Xbox Wireless Controller Extended Gamepad"));
    assert.equal(new Controls().read().held.options, false);
  } finally { if (was) Object.defineProperty(globalThis, "navigator", was); else delete (globalThis as { navigator?: unknown }).navigator; }
});

test("a phone tap shorter than a frame still shows as pressed for a moment", () => {
  const { PressStretch, MIN_PRESS_MS } = padLink;
  const stretch = new PressStretch();
  stretch.push(1 << 0, 1000); stretch.push(0, 1002);
  assert.equal(stretch.mask(1003) & 1, 1, "tap of 2 ms still held");
  assert.equal(stretch.mask(1000 + MIN_PRESS_MS) & 1, 0, "and let go after the minimum");
  stretch.push(1 << 7, 2000);
  assert.equal(stretch.mask(2500) & (1 << 7), 1 << 7, "a long hold stays held");
  stretch.push(0, 2500);
  assert.equal(stretch.mask(2501), 0, "a long press ends at once");
  stretch.push(1 << 3, 3000); stretch.push(0, 3010); stretch.push(1 << 3, 3020);
  assert.equal(stretch.mask(3030) & (1 << 3), 1 << 3, "pressed again while stretched");
});
