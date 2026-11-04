import { matchResult } from "../game/engine";
import { Bot3, isBotLevel } from "./bots";
import { COLOR_NAMES, COUNTDOWN, MAX_PLAYERS_3D, ROUND_END, SCOREBOARD, TARGETS } from "./config";
import { BIG_MAP_3D, BIG_MAP_PLANES, isMap3, MAPS_3D, type MapId3 } from "./maps";
import { encodeSnap, type MetaMessage, type SnapMessage } from "./protocol";
import { cycleLock } from "./lock";
import { addShip, applyPose, createWorld3, idleShip, retireShip, shipOf, stepWorld3, tickBanner, type Pose3 } from "./sim";
import type { Board3, Event3, Phase, SeatInfo, Settings3, World3 } from "./types";

// One party on the Mac: up to six seats, computer planes in the free ones, the lobby, and the match flow
// (countdown → rounds → scoreboard → winner). It knows nothing about sockets, so tests can drive it directly;
// src/server3d wires it to WebSockets.

// joined: order of arrival (the earliest connected player is the admin, whose controller can run the party).
// idle: seconds since the device last reported where its ship is.
export type Seat = { id: number; token: string; name: string; ready: boolean; connected: boolean; hasPad: boolean; away: number; joined: number; idle: number };
// A seat that drops out of the lobby is freed after this many seconds (in a match it's kept until the match ends).
export const LOBBY_TIMEOUT = 20;
// A ship whose device stops reporting for this long stops firing and drifting (a page asleep, a dropped Wi-Fi link)…
export const POSE_STALE = 0.5;
// …drops out of the round after this long (time to reconnect)…
export const MATCH_GRACE = 10;
// …and a match with no players left connected goes back to the lobby after this long.
export const ABANDON_TIMEOUT = 30;
export const NAME_LENGTH = 12;
export const MAX_BOTS = MAX_PLAYERS_3D - 1;
export const botName = (id: number) => `CPU ${COLOR_NAMES[id]}`;

export class Party {
  seats: (Seat | null)[] = Array.from({ length: MAX_PLAYERS_3D }, () => null);
  settings: Settings3 = { map: "hangar", target: 5, powerups: true, bots: 0, botLevel: "easy", lock: true };
  phase: Phase = "lobby";
  timer = 0;
  world: World3;
  scores: number[] = Array.from({ length: MAX_PLAYERS_3D }, () => 0);
  round = 1;
  board: Board3 | null = null;
  winner: number | null = null;
  // Seats playing this match, and (in sudden death) the only ones flying this round.
  contenders: number[] | null = null;
  suddenDeath: number[] | null = null;
  // Computer planes: a brain per seat in the current world, and the seats they hold in the running match.
  bots = new Map<number, Bot3>();
  matchBots: number[] = [];
  // The arena the running match is on (the admin's NEXT MAP changes it mid-match).
  matchMap: MapId3 = "hangar";
  // Bumped whenever meta() would change, so the server only re-sends it then.
  version = 0;
  private events: Event3[] = [];
  private random: () => number;
  private makeToken: () => string;
  private arrivals = 0;
  private abandoned = 0;
  // The arena chosen before the party grew to 5+ planes and moved to the huge map by itself, and whether someone
  // picked an arena themselves while the party was that big (then it stays put).
  private beforeBig: MapId3 | null = null;
  private pickedWhileBig = false;

  constructor(public urls: string[] = [], options: { random?: () => number; token?: () => string } = {}) {
    this.random = options.random ?? Math.random;
    this.makeToken = options.token ?? (() => crypto.randomUUID());
    this.world = this.lobbyWorld();
  }

  isBot(id: number) { return this.phase === "lobby" ? this.bots.has(id) : this.matchBots.includes(id); }
  nameOf(id: number) { return this.seats[id]?.name || (this.isBot(id) ? botName(id) : COLOR_NAMES[id]); }
  private names() { return this.seats.map((_, id) => this.nameOf(id)); }
  private changed() { this.version++; }
  // The earliest-arrived player still connected runs the party from their controller.
  admin(): number | null {
    const present = this.seats.filter((s): s is Seat => !!s && s.connected).sort((a, b) => a.joined - b.joined);
    return present[0]?.id ?? null;
  }
  // Free seats the computer planes take in the lobby: the lowest ones, as many as the big screen asked for.
  lobbyBotSeats() { return this.seats.flatMap((s, id) => s ? [] : [id]).slice(0, this.settings.bots); }
  private newBot(id: number) { return new Bot3(id, this.settings.botLevel, Math.floor(this.random() * 1e9)); }

  // The lobby room: everyone connected (and the computer planes) flies around on the chosen map; nobody gets hurt.
  private lobbyWorld() {
    const world = createWorld3(this.settings.map, { practice: true, powerups: false, names: this.names(), lock: this.settings.lock });
    for (const seat of this.seats) if (seat) addShip(world, seat.id);
    this.bots = new Map(this.lobbyBotSeats().map(id => [id, this.newBot(id)]));
    for (const id of this.bots.keys()) addShip(world, id);
    world.names = this.names();
    return world;
  }
  // After seats or the CPU settings change in the lobby: computer planes come and go to match.
  private syncLobbyBots() {
    if (this.phase !== "lobby") return;
    const want = this.lobbyBotSeats();
    for (const [id, bot] of [...this.bots]) if (!want.includes(id) || bot.level !== this.settings.botLevel) {
      this.bots.delete(id);
      if (!this.seats[id]) this.world.ships = this.world.ships.filter(s => s.id !== id);
    }
    for (const id of want) if (!this.bots.has(id)) {
      this.world.ships = this.world.ships.filter(s => s.id !== id);
      addShip(this.world, id);
      this.bots.set(id, this.newBot(id));
    }
    this.world.names = this.names();
    this.autoMap();
  }
  // 5 or 6 planes move to the huge map by themselves (and back when the party shrinks, unless someone picked a map).
  private autoMap() {
    if (this.phase !== "lobby") return;
    const planes = this.planes();
    let next: MapId3 | null = null;
    if (planes < BIG_MAP_PLANES) this.pickedWhileBig = false;
    if (planes >= BIG_MAP_PLANES && !this.pickedWhileBig && this.settings.map !== BIG_MAP_3D && this.beforeBig === null) { this.beforeBig = this.settings.map; next = BIG_MAP_3D; }
    else if (planes < BIG_MAP_PLANES && this.beforeBig !== null) { next = this.settings.map === BIG_MAP_3D ? this.beforeBig : null; this.beforeBig = null; }
    if (next) { this.settings.map = next; this.setWorld(this.lobbyWorld()); }
  }
  private planes() { return this.seats.filter(Boolean).length + this.lobbyBotSeats().length; }
  private drain() { this.events.push(...this.world.events); this.world.events = []; }
  // A new room: devices still connected get a fresh start on reporting (a gone one keeps counting toward its grace).
  private setWorld(world: World3) { this.drain(); this.world = world; for (const seat of this.seats) if (seat?.connected) seat.idle = 0; }

  // A device says hello. A known token gets its old seat back; otherwise the lowest free seat (computer planes make
  // room in the lobby; during a match their seats stay theirs), or null when all six are taken.
  join(token?: string): { seat: number | null; token: string } {
    const known = token ? this.seats.find(s => s?.token === token) : undefined;
    if (known) { known.connected = true; known.away = 0; known.idle = 0; this.changed(); return { seat: known.id, token: known.token }; }
    const id = this.seats.findIndex((s, i) => s === null && !(this.phase !== "lobby" && this.matchBots.includes(i)));
    if (id < 0) return { seat: null, token: token ?? "" };
    const seat: Seat = { id, token: this.makeToken(), name: "", ready: false, connected: true, hasPad: false, away: 0, joined: this.arrivals++, idle: 0 };
    this.seats[id] = seat;
    if (this.phase === "lobby") {
      this.syncLobbyBots();
      this.world.ships = this.world.ships.filter(s => s.id !== id);
      addShip(this.world, id);
      this.world.names = this.names();
    }
    this.changed();
    return { seat: id, token: seat.token };
  }
  disconnect(id: number) {
    const seat = this.seats[id];
    if (!seat) return;
    seat.connected = false; seat.away = 0; seat.hasPad = false;
    idleShip(this.world, id);
    this.changed();
  }
  private remove(id: number) {
    this.seats[id] = null;
    if (this.phase === "lobby") { this.world.ships = this.world.ships.filter(s => s.id !== id); this.syncLobbyBots(); }
    this.changed();
  }
  setName(id: number, name: string) {
    const seat = this.seats[id];
    if (!seat) return;
    seat.name = name.replace(/[^\p{L}\p{N} '._-]/gu, "").trim().slice(0, NAME_LENGTH).toUpperCase();
    this.world.names = this.names();
    this.changed();
  }
  setReady(id: number, ready: boolean) { const seat = this.seats[id]; if (seat && seat.ready !== ready) { seat.ready = ready; this.changed(); } }
  setPad(id: number, connected: boolean) { const seat = this.seats[id]; if (seat && seat.hasPad !== connected) { seat.hasPad = connected; this.changed(); } }
  pose(id: number, pose: Pose3) {
    const seat = this.seats[id];
    if (!seat || this.bots.has(id)) return;
    seat.idle = 0;
    applyPose(this.world, id, pose);
  }

  lockNext(id: number, direction: 1 | -1) { if (this.seats[id] && !this.bots.has(id)) cycleLock(this.world, id, direction); }

  updateSettings(next: Partial<Settings3>) {
    if (this.phase !== "lobby") return;
    const before = this.settings.map;
    if (isMap3(next.map)) { this.settings.map = next.map; this.beforeBig = null; this.pickedWhileBig = this.planes() >= BIG_MAP_PLANES; }
    if (TARGETS.includes(next.target as number)) this.settings.target = next.target!;
    if (typeof next.powerups === "boolean") this.settings.powerups = next.powerups;
    if (Number.isInteger(next.bots) && next.bots! >= 0 && next.bots! <= MAX_BOTS) this.settings.bots = next.bots!;
    if (isBotLevel(next.botLevel)) this.settings.botLevel = next.botLevel;
    if (typeof next.lock === "boolean") { this.settings.lock = next.lock; this.world.lockOn = next.lock; }
    if (this.settings.map !== before) this.setWorld(this.lobbyWorld());
    else this.syncLobbyBots();
    this.changed();
  }
  kick(id: number) { if (this.phase !== "lobby" || !this.seats[id]) return false; this.remove(id); return true; }
  // Players who are connected and pressed ✕ to ready up.
  readySeats() { return this.seats.filter((s): s is Seat => !!s && s.ready && s.connected).map(s => s.id); }
  // A match needs at least one ready player and two planes in all.
  canStart() { const ready = this.readySeats().length; return this.phase === "lobby" && ready >= 1 && ready + this.lobbyBotSeats().length >= 2; }

  // Start a match with everyone who's ready plus the computer planes.
  start() {
    if (!this.canStart()) return false;
    this.matchBots = this.lobbyBotSeats();
    this.contenders = [...this.readySeats(), ...this.matchBots].sort((a, b) => a - b);
    this.matchMap = this.settings.map;
    this.scores = this.scores.map(() => 0);
    this.round = 1; this.board = null; this.winner = null; this.suddenDeath = null;
    this.beginRound();
    return true;
  }
  rematch() {
    if (this.phase !== "over" || !this.contenders) return;
    this.scores = this.scores.map(() => 0);
    this.round = 1; this.board = null; this.winner = null; this.suddenDeath = null;
    this.beginRound();
  }
  toLobby() {
    this.phase = "lobby"; this.timer = 0; this.contenders = null; this.suddenDeath = null; this.board = null; this.winner = null; this.matchBots = [];
    for (const seat of this.seats) if (seat) seat.ready = false;
    // Seats that left during the match are freed now.
    for (const seat of this.seats) if (seat && !seat.connected) this.seats[seat.id] = null;
    this.setWorld(this.lobbyWorld());
    this.autoMap();
    this.changed();
  }
  // Admin: skip the countdown, the end-of-round pause or the scoreboard.
  skip() {
    if (this.phase === "countdown") { this.phase = "playing"; this.timer = 0; this.changed(); }
    else if (this.phase === "roundEnd") this.endRound();
    else if (this.phase === "scoreboard") { this.round++; this.beginRound(); }
  }
  // Admin: the next arena. In the lobby it's the arena setting; in a match the round restarts there (no points for the
  // round that was cut short); after a match it's where the rematch goes.
  nextMap() {
    const next = MAPS_3D[(MAPS_3D.findIndex(m => m.id === (this.phase === "lobby" ? this.settings.map : this.matchMap)) + 1) % MAPS_3D.length].id;
    if (this.phase === "lobby") { this.updateSettings({ map: next }); return; }
    this.matchMap = next; this.settings.map = next;
    if (this.phase === "over") { this.changed(); return; }
    this.beginRound();
  }
  // Ships flying this round (all contenders, or just the tied ones in sudden death).
  flying() { return this.phase === "lobby" ? this.world.ships.map(s => s.id) : this.suddenDeath ?? this.contenders ?? []; }

  private beginRound() {
    const flying = this.suddenDeath ?? this.contenders ?? [];
    const world = createWorld3(this.matchMap, { powerups: this.settings.powerups, names: this.names(), seed: Math.floor(this.random() * 1e9), lock: this.settings.lock });
    // Shuffle the spawn points each round.
    const slots = Array.from({ length: MAX_PLAYERS_3D }, (_, i) => i);
    for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
    flying.forEach((id, i) => addShip(world, id, slots[i], this.scores[id]));
    this.bots = new Map(flying.filter(id => this.matchBots.includes(id)).map(id => [id, this.newBot(id)]));
    this.setWorld(world);
    this.phase = "countdown"; this.timer = COUNTDOWN;
    this.changed();
  }
  private endRound() {
    const before = [...this.scores];
    this.world.banner = null;
    for (const s of this.world.ships) this.scores[s.id] = s.score;
    const decider = this.suddenDeath !== null;
    const { winner, suddenDeath } = matchResult(this.scores, this.settings.target, undefined, this.suddenDeath, this.world.survivor);
    this.board = { round: this.round, before, after: [...this.scores], survivor: this.world.survivor, winner, suddenDeath, decider };
    this.winner = winner; this.suddenDeath = suddenDeath;
    this.phase = winner !== null ? "over" : "scoreboard";
    this.timer = winner !== null ? 0 : SCOREBOARD;
    if (winner !== null) this.events.push({ type: "win", player: winner });
    this.changed();
  }

  // Devices that went quiet: their ships stop firing, then drop out of the round; an empty match ends.
  private watchDevices(dt: number) {
    for (const seat of this.seats) {
      if (!seat) continue;
      seat.idle += dt;
      if (!seat.connected || seat.idle > POSE_STALE) idleShip(this.world, seat.id);
      if (this.phase === "playing" && seat.idle >= MATCH_GRACE) retireShip(this.world, seat.id);
      if (!seat.connected) seat.away += dt;
      if (!seat.connected && this.phase === "lobby" && seat.away >= LOBBY_TIMEOUT) this.remove(seat.id);
    }
    const present = this.phase !== "lobby" && !!this.contenders?.some(id => this.seats[id]?.connected);
    this.abandoned = this.phase === "lobby" || present ? 0 : this.abandoned + dt;
    if (this.abandoned >= ABANDON_TIMEOUT) this.toLobby();
  }

  tick(dt: number) {
    this.watchDevices(dt);
    // Computer planes can be locked onto but don't lock themselves.
    for (const ship of this.world.ships) ship.noLock = this.bots.has(ship.id);
    if (this.phase !== "scoreboard") for (const bot of this.bots.values()) bot.update(this.world, dt, this.phase === "lobby", this.phase === "countdown");
    if (this.phase === "countdown") {
      tickBanner(this.world, dt);
      this.timer -= dt;
      if (this.timer <= 0) { this.phase = "playing"; this.timer = 0; this.changed(); }
    } else if (this.phase === "playing") {
      stepWorld3(this.world, dt);
      if (this.world.roundOver) { this.phase = "roundEnd"; this.timer = ROUND_END; this.changed(); }
    } else if (this.phase === "roundEnd") {
      stepWorld3(this.world, dt);
      this.timer -= dt;
      if (this.timer <= 0) this.endRound();
    } else if (this.phase === "scoreboard") {
      // The world isn't stepped here, but a banner left over from the round must still run out.
      tickBanner(this.world, dt);
      this.timer -= dt;
      if (this.timer <= 0) { this.round++; this.beginRound(); }
    } else if (this.phase === "lobby" || this.phase === "over") stepWorld3(this.world, dt);
    this.drain();
  }

  meta(): MetaMessage {
    const contenders = this.contenders;
    const humans: SeatInfo[] = this.seats.filter((s): s is Seat => !!s).map(s => ({ id: s.id, name: this.nameOf(s.id), ready: s.ready, connected: s.connected, inMatch: !!contenders?.includes(s.id), hasPad: s.hasPad }));
    const botSeats = this.phase === "lobby" ? this.lobbyBotSeats() : this.matchBots;
    const bots: SeatInfo[] = botSeats.map(id => ({ id, name: botName(id), ready: true, connected: true, inMatch: !!contenders?.includes(id), hasPad: true, bot: true }));
    return {
      t: "meta", phase: this.phase, timer: Math.max(0, Math.ceil(this.timer)), settings: { ...this.settings }, map: this.world.map,
      seats: [...humans, ...bots].sort((a, b) => a.id - b.id), admin: this.admin(), canStart: this.canStart(),
      scores: [...this.scores], round: this.round, board: this.board, winner: this.winner, contenders, flying: this.flying(), urls: this.urls,
    };
  }
  snap(): SnapMessage {
    const events = this.events;
    this.events = [];
    return encodeSnap(this.world, events);
  }
  ship(id: number) { return shipOf(this.world, id); }
}
