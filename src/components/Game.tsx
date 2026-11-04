"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { BASE_PATH, HOSTED } from "@/site";
import { ARENAS, arenaSize, BIG_MAP, BIG_MAP_PLAYERS, getArena, hasGates, type ArenaDefinition } from "@/game/arena";
import { GameAudio } from "@/game/audio";
import { ACTIONS, FIXED_STEP, GAME_SPEEDS, MAX_PLAYERS, MAX_SHOTS, PLAYERS, SHIP_CLASSES, TOUCH_PLAYERS } from "@/game/config";
import { crewOf, seatsFor, shipCount, shipInputs, type Seat } from "@/game/crews";
import { Bot, BOT_LEVELS, type BotLevel } from "@/game/bots";
import { createWorld, isOvertime, matchResult, stepWorld } from "@/game/engine";
import { gamepadsSupported } from "@/game3d/gamepadList";
import { PAD_ACTIONS, padLabel, padPair, PadReader, padTitle, pausePressed, type PadKind } from "@/game/gamepads";
import { inputPlan, InputManager } from "@/game/input";
import { teamOf, teamsFor } from "@/game/modes";
import { POWERUP_KINDS, POWERUPS, type PowerupStatus } from "@/game/powerups";
import { addToTally, losingShips, PUSHUP_OPTIONS, REP_COOLDOWN, tallyRows, type Tally } from "@/game/punishment";
import type { ChaosMode, GameMode, Input, MapId, ShipClass, Steering, World } from "@/game/types";
import { canFullscreen, guardBackSwipe, isFullscreen, isIPad, isStandalone, keepAwake, onFullscreenChange, setUpAppShell, toggleFullscreen } from "./appShell";
import { ArenaCanvas } from "./ArenaCanvas";
import { Icon, PowerupIcon, ShipIcon } from "./Icons";
import { PadTester } from "./PadTester";
import { PhonePanel, usePhones } from "./PhonePanel";
import { TouchControls } from "./TouchControls";

type Screen = "title" | "pilots" | "arena" | "mode" | "rules" | "countdown" | "playing" | "roundEnd" | "scoreboard" | "punishment" | "paused";
const MENU: Screen[] = ["title", "pilots", "arena", "mode", "rules"];
type Live = "playing" | "countdown" | "roundEnd";
// What the between-round scoreboard shows: scores before and after the round that just ended.
// suddenDeath lists the ships tied at the line (they fight the next round alone); decider marks a sudden-death round.
type Board = { round: number; before: number[]; after: number[]; survivor: number | null; winner: number | null; overtime: boolean; goal: number | null; suddenDeath: number[] | null; decider: boolean };
// Pushups a losing player owes after a match, and how many the app has counted.
type Debt = { name: string; color: string; owed: number; done: number };
const ROUND_END_SPOTLIGHT = 2.2, AUTO_ADVANCE = 6;
// The match-winning moment plays in slow motion (this fraction of normal speed) for a longer spotlight.
const WIN_SLOWMO = 0.25, WIN_SPOTLIGHT = 3.6;
// Practice before round 1 ends when every human is ready, or after this many seconds.
const PRACTICE_TIME = 60;
const isLive = (value: Screen): value is Live => value === "playing" || value === "countdown" || value === "roundEnd";
type Hud = { scores: number[]; powerups: PowerupStatus[]; alive: boolean[]; elapsed: number; gateIn: number; warning: boolean; waiting: boolean; reversed: boolean; reverseTime: number; bounty: number | null; juggernaut: number | null; contenders: number[] | null };
const noPowerup: PowerupStatus = { speedTime: 0, weapon: null, ammo: 0, forceField: 0, jousterLeft: false, jousterRight: false, cannons: false, shots: MAX_SHOTS, pilot: false, pilotTime: 0 };
const every = <T,>(value: T) => Array.from({ length: MAX_PLAYERS }, () => value);
const initialHud = (mapId: MapId, scores = every(0), contenders: number[] | null = null): Hud => ({ scores, powerups: every(noPowerup), alive: every(true).map((_, i) => !contenders || contenders.includes(i)), elapsed: 0, gateIn: getArena(mapId).interval, warning: false, waiting: false, reversed: false, reverseTime: 0, bounty: null, juggernaut: null, contenders });

const MODES: Record<GameMode, { name: string; text: string; rule: string }> = {
  pilot: { name: "PILOT HUNTERS", text: "Wrecks eject a pilot. Hit the pilot to score.", rule: "LAST ONE FLYING ENDS THE ROUND." },
  ship: { name: "SHIP HUNTERS", text: "One hit wrecks a ship and scores. Pure dogfight.", rule: "LAST ONE FLYING ENDS THE ROUND." },
  juggernaut: { name: "JUGGERNAUT", text: "Last place starts as a giant armored ship. Wreck it for +2 and become it.", rule: "LAST ONE FLYING ENDS THE ROUND." },
  soccer: { name: "SPACE SOCCER", text: "Left corners vs right corners in the Stadium. Ram, shoot or blast the ball in.", rule: "A GOAL ENDS THE ROUND." },
};
// Flying styles, picked on the Game mode step. Stick styles change how controllers fly; touch, keyboard and bots fly both ways.
const STYLES: Record<Steering, { name: string; text: string }> = {
  one: { name: "CLASSIC", text: "Ships always fly forward. MOVE only turns right, like the original." },
  both: { name: "BOTH WAYS", text: "Three buttons per corner: LEFT, SHOOT in the middle, RIGHT." },
  aim: { name: "STICK AIM", text: "Controllers: point the left stick and the ship turns to face it, at full speed." },
  drive: { name: "STICK DRIVE", text: "Controllers: the stick sets direction and speed; let go to stop. R2 / RT boosts, L2 / LT creeps." },
};
// The controller line on each style card, in the button names of the pads that have joined (both PlayStation and Xbox until then).
const styleHint = (steering: Steering, kinds: PadKind[]) => ({
  one: `${padPair("l1", "r1", kinds)} turn right · double-tap to dash`,
  both: `${padPair("l1", "r1", kinds)} turn left / right · double-tap to dash`,
  aim: `Stick aims · ${padLabel("circle", kinds)} dashes · ${padPair("l1", "r1", kinds)} turn`,
  drive: `Stick drives · ${padLabel("r2", kinds)} boost · ${padLabel("l2", kinds)} creep · ${padLabel("circle", kinds)} dash`,
}[steering]);
const CHAOS_NAMES: Record<ChaosMode, string> = { none: "", bounty: "BOUNTY", rain: "ASTEROID RAIN", dark: "LIGHTS OUT" };
// Twists that eliminate or crown a ship don't mix with Soccer, and Bounty doesn't mix with the Juggernaut.
const chaosAllowed = (mode: GameMode, chaos: ChaosMode) => !((mode === "soccer" && (chaos === "bounty" || chaos === "rain")) || (mode === "juggernaut" && chaos === "bounty"));
// Only Pilot Hunters and Soccer eject pilots, so Steroid Pilots only means something there.
const hasPilots = (mode: GameMode) => mode === "pilot" || mode === "soccer";
// A player's name: whatever they typed on the Pilots step, or their color.
const playerName = (names: string[], player: number) => (names[player]?.trim() || PLAYERS[player].name).toUpperCase();
// A player's keyboard keys in the order the help table shows them: SHOOT, LEFT, RIGHT (P1: Q W E).
const keyHint = (player: number) => { const [shoot, right, left] = PLAYERS[player].keys as readonly string[]; return `${shoot} ${left} ${right}`; };
const shipName = (seats: Seat[], ship: number, names: string[]) => crewOf(seats, ship).map(p => playerName(names, p)).join(" + ");
const NAMES_KEY = "astro-party-names", TALLY_KEY = "astro-party-pushups", SETUP_KEY = "astro-party-setup";
// Touch (and keyboard) seats four players in the corners; controller mode seats one player per controller (PS or Xbox) and can add keyboard / touch players beside them.
type Controls = "touch" | "pads";
// The last match setup is remembered, like an app would.
type Setup = { bots: number; botLevel: BotLevel; players: number; mapId: MapId; mode: GameMode; crews: boolean; target: number; powerups: boolean; startShield: boolean; fixedSpawns: boolean; chaos: ChaosMode; classes: ShipClass[]; speed: number; pushups: number; controls: Controls; keys: number; steering: Steering; steroids: boolean };
function readSetup(): Partial<Setup> {
  try {
    const saved = JSON.parse(localStorage.getItem(SETUP_KEY) ?? "null") as Partial<Setup> | null;
    if (!saved || typeof saved !== "object") return {};
    const valid: Partial<Setup> = {};
    if ([1, 2, 3, 4].includes(saved.players as number)) valid.players = saved.players;
    if (Number.isInteger(saved.bots) && saved.bots! >= 0 && saved.bots! < MAX_PLAYERS) valid.bots = saved.bots;
    if (BOT_LEVELS.includes(saved.botLevel as BotLevel)) valid.botLevel = saved.botLevel;
    if (ARENAS.some(map => map.id === saved.mapId)) valid.mapId = saved.mapId;
    if (saved.mode && saved.mode in MODES) valid.mode = saved.mode;
    if (typeof saved.crews === "boolean") valid.crews = saved.crews && (valid.players ?? 2) >= 3;
    if ([3, 5, 7].includes(saved.target as number)) valid.target = saved.target;
    for (const key of ["powerups", "startShield", "fixedSpawns"] as const) if (typeof saved[key] === "boolean") valid[key] = saved[key];
    if (saved.chaos && saved.chaos in CHAOS_NAMES && chaosAllowed(valid.mode ?? "pilot", saved.chaos)) valid.chaos = saved.chaos;
    if (Array.isArray(saved.classes) && saved.classes.length >= 4 && saved.classes.every(c => c in SHIP_CLASSES)) valid.classes = PLAYERS.map((_, i) => saved.classes![i] ?? "classic");
    if (saved.controls === "touch" || saved.controls === "pads") valid.controls = saved.controls;
    if ([0, 1, 2, 3, 4].includes(saved.keys as number)) valid.keys = saved.keys;
    if (saved.steering && saved.steering in STYLES) valid.steering = saved.steering;
    if (typeof saved.steroids === "boolean") valid.steroids = saved.steroids;
    if (GAME_SPEEDS.includes(saved.speed as number)) valid.speed = saved.speed;
    if (PUSHUP_OPTIONS.includes(saved.pushups as number)) valid.pushups = saved.pushups;
    return valid;
  } catch { return {}; }
}

const controlsFor = (steering: Steering) => [
  { icon: "shoot", title: steering !== "one" ? "SHOOT · MIDDLE BUTTON" : "SHOOT · LEFT BUTTON", text: "Three rounds that reload one at a time. Weapon pickups replace your next shot." },
  steering !== "one"
    ? { icon: "move", title: "LEFT · RIGHT BUTTONS", text: "Ships always fly forward. Hold LEFT (outer left) or RIGHT (outer right) to turn that way." }
    : { icon: "move", title: "MOVE · RIGHT BUTTON", text: "Ships always fly forward. Hold to turn right." },
  { icon: "dash", title: steering !== "one" ? "DOUBLE-TAP A SIDE" : "DOUBLE-TAP MOVE", text: steering !== "one" ? "Snap 90° that way and burst off. No cooldown." : "Snap 90° toward your turn and burst that way. No cooldown." },
];
function HowToFly({ steering, compact = false }: { steering: Steering; compact?: boolean }) {
  return <div className={`how-to-fly ${compact ? "compact" : ""}`}>
    {controlsFor(steering).map(item => <div className="action-explainer" key={item.icon}><span className="action-tile"><Icon name={item.icon}/></span><div><strong>{item.title}</strong><p>{item.text}</p></div></div>)}
    {!compact && POWERUP_KINDS.map(kind => <div className="action-explainer powerup-explainer" key={kind} style={{ "--powerup": POWERUPS[kind].color } as CSSProperties}>
      <span className="action-tile"><PowerupIcon kind={kind} size={30}/></span><div><strong>{POWERUPS[kind].name}</strong><p>{POWERUPS[kind].description}</p></div>
    </div>)}
  </div>;
}

function MapPreview({ map }: { map: ArenaDefinition }) {
  const { width, height } = arenaSize(map);
  return <svg className="map-preview" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    <rect x="0" y="0" width={width} height={height} fill="#0d1126"/>
    <rect x="14" y="14" width={width - 28} height={height - 28} fill="none" stroke={map.wrap ? map.accent : "#2c3563"} strokeWidth="10" strokeDasharray={map.wrap ? "40 26" : undefined}/>
    {map.holes?.map((h, i) => <g key={i}><circle cx={h.x} cy={h.y} r={h.reach} fill="#b388ff" opacity=".16"/><circle cx={h.x} cy={h.y} r={h.core + 40} fill="none" stroke="#b388ff" strokeWidth="16" opacity=".6"/><circle cx={h.x} cy={h.y} r={h.core + 8} fill="#000"/></g>)}
    {map.pickupSpots.map((p, i) => <rect key={i} x={p.x - 16} y={p.y - 16} width="32" height="32" fill="#ffe080" opacity=".45"/>)}
    {map.bumpers?.map((b, i) => <circle key={i} cx={b.x} cy={b.y} r={b.radius + 6} fill={map.accent}/>)}
    {map.spinners?.map((sp, i) => <line key={i} x1={sp.x - Math.cos(sp.phase) * sp.length} y1={sp.y - Math.sin(sp.phase) * sp.length} x2={sp.x + Math.cos(sp.phase) * sp.length} y2={sp.y + Math.sin(sp.phase) * sp.length} stroke={map.accent} strokeWidth={sp.width * 2.4}/>)}
    {map.crates?.map(r => <rect key={r.id} x={r.x + 3} y={r.y + 3} width={r.w - 6} height={r.h - 6} fill="#c98a3c"/>)}
    {map.walls.map(r => <rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="#6d7cc0"/>)}
    {map.gatePhases[0].map(r => <rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.h} fill={map.accent}/>)}
    {map.gatePhases.slice(1).flat().map(r => <rect key={r.id} x={r.x + 4} y={r.y + 4} width={r.w - 8} height={r.h - 8} fill="none" stroke={map.accent} strokeWidth="8" strokeDasharray="14 10"/>)}
  </svg>;
}

// The opening flow, like the original: logo, then pilots, arena and house rules.
const STEPS: { screen: Screen; label: string }[] = [{ screen: "pilots", label: "PILOTS" }, { screen: "arena", label: "ARENA" }, { screen: "mode", label: "GAME MODE" }, { screen: "rules", label: "HOUSE RULES" }];
function Steps({ current }: { current: Screen }) {
  const index = STEPS.findIndex(step => step.screen === current);
  return <ol className="steps" aria-label="Match setup steps">{STEPS.map((step, i) => <li key={step.screen} className={i === index ? "active" : i < index ? "done" : ""} aria-current={i === index ? "step" : undefined}><span>{i < index ? "✓" : i + 1}</span>{step.label}</li>)}</ol>;
}
function Rule<T extends string | number | boolean>({ label, note, value, options, onChange }: { label: string; note: string; value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (value: T) => void }) {
  return <div className="rule-row"><div><strong>{label}</strong><small>{note}</small></div>
    <div className="rule-options" role="group" aria-label={label}>{options.map(option => <button key={String(option.value)} className={value === option.value ? "selected" : ""} aria-pressed={value === option.value} aria-label={`${label}: ${option.label}`} disabled={option.disabled} onClick={() => onChange(option.value)}>{option.label}</button>)}</div>
  </div>;
}
function CornerMap({ count }: { count: number }) {
  return <span className="corner-map" aria-hidden="true">{PLAYERS.slice(0, TOUCH_PLAYERS).map((p, i) => <span key={p.name} className={`corner-dot corner-dot-${i} ${i < count ? "on" : ""}`} style={{ "--player": p.color } as CSSProperties}>{i < count && <ShipIcon size={18}/>}</span>)}</span>;
}

// A tiny external store: components that read it re-render on change; the component that owns it doesn't.
function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return { get: () => value, set: (next: T) => { value = next; listeners.forEach(listener => listener()); }, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
}
type Store<T> = ReturnType<typeof createStore<T>>;
function HudScope({ store, children }: { store: Store<Hud>; children: (hud: Hud) => React.ReactNode }) {
  const hud = useSyncExternalStore(store.subscribe, store.get, store.get);
  return <>{children(hud)}</>;
}

export default function Game() {
  const [screen, setScreen] = useState<Screen>("title");
  const screenRef = useRef<Screen>("title");
  const [players, setPlayers] = useState(2);
  // Computer pilots fill the seats after the humans; one difficulty for all of them.
  const [bots, setBots] = useState(0);
  const [botLevel, setBotLevel] = useState<BotLevel>("medium");
  const [mapId, setMapId] = useState<MapId>("switchyard");
  const [mode, setMode] = useState<GameMode>("pilot");
  const [crews, setCrews] = useState(false);
  const [target, setTarget] = useState(5);
  const [powerups, setPowerups] = useState(true);
  const [startShield, setStartShield] = useState(false);
  const [fixedSpawns, setFixedSpawns] = useState(false);
  const [chaos, setChaos] = useState<ChaosMode>("none");
  const [classes, setClasses] = useState<ShipClass[]>(() => every<ShipClass>("classic"));
  const [names, setNames] = useState<string[]>(() => every(""));
  const [steering, setSteering] = useState<Steering>("one");
  const [steroids, setSteroids] = useState(false);
  // Controller mode: which gamepad (by browser index) each joined player holds, in join order.
  const [controls, setControls] = useState<Controls>("touch");
  const [pads, setPads] = useState<number[]>([]);
  // In controller mode, how many players share the keyboard / touch screen beside the controllers (they take the first seats), and what kind of pad each joined controller is.
  const [keys, setKeys] = useState(0);
  const [padKinds, setPadKinds] = useState<Record<number, PadKind>>({});
  const [padSupport, setPadSupport] = useState(true);
  // Phones as extra controllers (a QR on this screen; each phone joins a seat like a PS / Xbox pad). The room only opens when asked.
  const [phoneOpen, setPhoneOpen] = useState(false), [testerOpen, setTesterOpen] = useState(false);
  const phone = usePhones("classic");
  const phoneCount = phone.phones.phones.length;
  const [pushups, setPushups] = useState(0);
  const [speed, setSpeed] = useState(1);
  // Saved setup is applied after the first render (storage isn't available on the server); nothing is saved before that.
  const [restored, setRestored] = useState(false);
  // Home-screen app or Safari tab, and whether Safari can go full screen. Assume an app until the browser says otherwise.
  const [shell, setShell] = useState({ standalone: true, ipad: false, canFullscreen: false, fullscreen: false });
  // The session tally lives in sessionStorage, so it lasts until the tab is closed.
  const [tally, setTally] = useState<Tally>({});
  const tallyRef = useRef<Tally>({});
  const [debts, setDebts] = useState<Debt[]>([]);
  const lastRep = useRef<number[]>([]);
  // Seats are fixed when a match launches, so setup changes never reshuffle a running match.
  const [matchSeats, setMatchSeats] = useState<Seat[]>(() => seatsFor(2, false));
  const seatsRef = useRef<Seat[]>(matchSeats);
  // Who flies each human seat in the running match: a controller's index, or null for touch + keyboard.
  const [matchPlan, setMatchPlan] = useState<(number | null)[]>([]);
  const matchPlanRef = useRef<(number | null)[]>([]);
  const matchShips = shipCount(matchSeats);
  const plan = controls === "pads" ? inputPlan(keys, pads) : inputPlan(players, []);
  const humans = plan.length, botCount = Math.min(bots, MAX_PLAYERS - humans);
  const playerCount = humans + botCount;
  // The kind of each joined controller (PlayStation until a pad says it's an Xbox), so setup text can name the right buttons.
  const kinds = pads.map(index => padKinds[index] ?? "ps");
  const L = (button: Parameters<typeof padLabel>[0]) => padLabel(button, kinds);
  const crewsOn = crews && botCount === 0 && playerCount >= 3 && playerCount <= TOUCH_PLAYERS;
  // The humans in the running match; seats after them are bots, each with its own brain.
  const [matchHumans, setMatchHumans] = useState(2);
  const matchHumansRef = useRef(2);
  const botsRef = useRef(new Map<number, Bot>());
  const padExtrasRef = useRef(new Map<number, Pick<Input, "stick" | "dash" | "boost" | "fine">>());
  // Names shown everywhere: what each human typed (or their color), and CPU plus a color for bots.
  const labelsFor = (people: number) => PLAYERS.map((p, i) => i >= people ? `CPU ${p.name}` : names[i]);
  // Soccer always plays in the Stadium, and five or six ships always fly the big map; the arena step's pick is kept otherwise.
  const arenaFor = (ships: number) => mode === "soccer" ? "stadium" : ships >= BIG_MAP_PLAYERS ? BIG_MAP : mapId;
  const bigCrowd = mode !== "soccer" && playerCount >= BIG_MAP_PLAYERS;
  const pickedArena = getArena(bigCrowd ? BIG_MAP : mapId), arena = getArena(arenaFor(playerCount));
  const soccer = mode === "soccer";
  // The HUD lives in a small store, so only the HUD itself re-renders as scores and ammo change mid-match.
  const [hudStore] = useState(() => createStore<Hud>(initialHud("switchyard")));
  const hudRef = useRef<Hud | null>(null);
  const setHud = useCallback((value: Hud) => { hudRef.current = value; hudStore.set(value); }, [hudStore]);
  const [countdown, setCountdown] = useState(3);
  const [help, setHelp] = useState(false);
  const [sound, setSound] = useState(true);
  const [input] = useState(() => new InputManager());
  const [audio] = useState(() => new GameAudio());
  const world = useRef<World | null>(null);
  const remaining = useRef(3);
  const pausedFrom = useRef<Live>("playing");
  const [round, setRound] = useState(1);
  const [board, setBoard] = useState<Board | null>(null);
  const [advance, setAdvance] = useState(AUTO_ADVANCE);
  const roundStartScores = useRef<number[]>([]);
  // Practice round state: seconds left and who's ready (bots always are). practiceView mirrors it for the screen.
  const practiceRef = useRef<{ left: number; ready: Set<number> } | null>(null);
  const [practiceView, setPracticeView] = useState<{ left: number; ready: number[] } | null>(null);
  const nextRoundRef = useRef<() => void>(() => {});
  const settleRef = useRef<(scores: number[], winner: number) => void>(() => {});
  const modal = useRef<HTMLDivElement>(null);
  const inMatch = !MENU.includes(screen);

  const transition = useCallback((value: Screen) => { input.clear(); screenRef.current = value; setScreen(value); }, [input]);
  // Moving between live stages keeps held buttons held (the survivor keeps flying).
  const stage = useCallback((value: Screen) => { screenRef.current = value; setScreen(value); }, []);
  const pause = useCallback(() => {
    if (isLive(screenRef.current)) {
      pausedFrom.current = screenRef.current; transition("paused");
    }
    input.clear();
  }, [input, transition]);
  const resume = useCallback(() => {
    if (document.hidden || window.matchMedia("(orientation: portrait)").matches) return;
    audio.unlock(); transition(pausedFrom.current);
  }, [audio, transition]);
  // contenders: a sudden-death round between the ships tied at the line.
  const launchRound = (seats: Seat[], scores: number[], number: number, contenders: number[] | null = null, practice = false) => {
    audio.unlock();
    // Every style but Classic puts SHOOT on the middle key (Q left, W shoot, E right).
    input.layout = steering === "one" ? "classic" : "middle";
    roundStartScores.current = scores;
    // A shared ship flies the class its steering player picked.
    const ships = shipCount(seats);
    const shipClasses = Array.from({ length: ships }, (_, ship) => classes[crewOf(seats, ship)[0]]);
    const shipNames = Array.from({ length: ships }, (_, ship) => shipName(seats, ship, labelsFor(matchHumansRef.current)));
    botsRef.current = new Map(Array.from({ length: seats.length - matchHumansRef.current }, (_, i) => { const player = matchHumansRef.current + i; return [player, new Bot(botLevel, Date.now() + player * 101)]; }));
    world.current = createWorld(ships, Date.now(), arenaFor(ships), mode, scores, number, { powerups, startShield, fixedSpawns, chaos, classes: shipClasses, names: shipNames, speed, steering, steroids: steroids && hasPilots(mode), contenders: contenders ?? undefined, practice });
    setHud(initialHud(world.current.mapId, scores, contenders));
    // Practice skips the countdown: fly straight away.
    if (practice) { practiceRef.current = { left: PRACTICE_TIME, ready: new Set(botsRef.current.keys()) }; setPracticeView({ left: PRACTICE_TIME, ready: [] }); setRound(0); transition("playing"); return; }
    practiceRef.current = null; setPracticeView(null);
    remaining.current = 3; setCountdown(3); setRound(number); transition("countdown");
  };
  // A new match opens with a practice round (nothing counts) unless it's a rematch.
  const start = (practice = false) => {
    const seats = seatsFor(playerCount, crewsOn);
    seatsRef.current = seats; setMatchSeats(seats); setBoard(null); setDebts([]);
    matchHumansRef.current = humans; setMatchHumans(humans);
    matchPlanRef.current = plan; setMatchPlan(plan);
    launchRound(seats, Array.from({ length: shipCount(seats) }, () => 0), practice ? 0 : 1, null, practice);
  };
  // Practice is over: everyone's ready (or time's up). Round 1 starts with the normal countdown.
  const endPractice = () => { if (practiceRef.current) launchRound(seatsRef.current, Array.from({ length: shipCount(seatsRef.current) }, () => 0), 1); };
  const endPracticeRef = useRef(endPractice);
  endPracticeRef.current = endPractice;
  const readyUp = (player: number) => {
    const practice = practiceRef.current;
    if (!practice) return;
    practice.ready.has(player) ? practice.ready.delete(player) : practice.ready.add(player);
    setPracticeView({ left: Math.ceil(practice.left), ready: [...practice.ready] });
  };
  const readyRef = useRef(readyUp);
  readyRef.current = readyUp;
  const nextRound = () => { if (board) launchRound(seatsRef.current, board.after, board.round + 1, board.suddenDeath); };
  nextRoundRef.current = nextRound;
  const home = () => { transition("title"); world.current = null; setHelp(false); };
  // OPTIONS on a controller: pause a live match, or press the main button of whatever screen is up.
  const pauseRef = useRef(pause);
  pauseRef.current = pause;
  const padMenuRef = useRef<() => void>(() => {});
  padMenuRef.current = () => {
    const current = screenRef.current;
    if (help) setHelp(false);
    else if (isLive(current)) pause();
    else if (current === "paused") resume();
    else if (current === "scoreboard" && board) { if (board.winner === null) nextRound(); else if (debts.length) transition("punishment"); else start(); }
    else if (current === "punishment") start();
  };
  const targetRef = useRef(target);
  targetRef.current = target;
  const rename = (player: number, value: string) => {
    const next = names.map((name, n) => n === player ? value : name); setNames(next);
    try { localStorage.setItem(NAMES_KEY, JSON.stringify(next)); } catch { /* Private browsing may disable storage. */ }
  };
  const changeTally = (update: (tally: Tally) => Tally) => {
    const next = update(tallyRef.current); tallyRef.current = next; setTally(next);
    try { sessionStorage.setItem(TALLY_KEY, JSON.stringify(next)); } catch { /* Keep the tally in memory only. */ }
  };
  // Last place owes pushups. The debt goes on the session tally straight away; reps are added as they're counted.
  settleRef.current = (scores, winner) => {
    const seats = seatsRef.current;
    // Bots don't do pushups.
    const owed = pushups ? losingShips(scores, winner).flatMap(ship => crewOf(seats, ship).filter(player => player < matchHumansRef.current).map(player => ({ name: playerName(names, player), color: PLAYERS[ship].color, owed: pushups, done: 0 }))) : [];
    setDebts(owed); lastRep.current = [];
    if (owed.length) changeTally(current => owed.reduce((next, debt) => addToTally(next, debt.name, { owed: debt.owed }), current));
  };
  // Count (or undo) one pushup. Taps right after a counted rep are ignored.
  const countRep = (index: number, change: 1 | -1) => {
    const debt = debts[index], now = performance.now();
    if (!debt || (change > 0 && (debt.done >= debt.owed || now - (lastRep.current[index] ?? -Infinity) < REP_COOLDOWN * 1000)) || (change < 0 && debt.done <= 0)) return;
    lastRep.current[index] = change > 0 ? now : -Infinity;
    setDebts(list => list.map((d, n) => n === index ? { ...d, done: d.done + change } : d));
    changeTally(current => addToTally(current, debt.name, { done: change }));
    if (change > 0) audio.play({ type: debt.done + 1 >= debt.owed ? "win" : "pickup" });
  };
  const resetTally = () => { if (window.confirm("Reset this session's pushup tally?")) changeTally(() => ({})); };
  const toggleSound = () => {
    const enabled = !sound; audio.enabled = enabled; setSound(enabled);
    if (enabled) audio.unlock();
    try { localStorage.setItem("astro-party-sound", enabled ? "on" : "off"); } catch { /* Private browsing may disable storage. */ }
  };

  useEffect(() => {
    try { const enabled = localStorage.getItem("astro-party-sound") !== "off"; audio.enabled = enabled; setSound(enabled); } catch { /* Use default. */ }
    try {
      const saved = JSON.parse(localStorage.getItem(NAMES_KEY) ?? "null");
      if (Array.isArray(saved)) setNames(PLAYERS.map((_, i) => typeof saved[i] === "string" ? saved[i].slice(0, 12) : ""));
    setPadSupport(gamepadsSupported());
    } catch { /* Use default names. */ }
    try {
      const saved = JSON.parse(sessionStorage.getItem(TALLY_KEY) ?? "null");
      if (saved && typeof saved === "object") { tallyRef.current = saved; setTally(saved); }
    } catch { /* Start a fresh tally. */ }
    const setup = readSetup();
    if (setup.players) setPlayers(setup.players);
    if (setup.bots !== undefined) setBots(setup.bots);
    if (setup.botLevel) setBotLevel(setup.botLevel);
    if (setup.mapId) setMapId(setup.mapId);
    if (setup.mode) setMode(setup.mode);
    if (setup.crews !== undefined) setCrews(setup.crews);
    if (setup.target) setTarget(setup.target);
    if (setup.powerups !== undefined) setPowerups(setup.powerups);
    if (setup.startShield !== undefined) setStartShield(setup.startShield);
    if (setup.fixedSpawns !== undefined) setFixedSpawns(setup.fixedSpawns);
    if (setup.chaos) setChaos(setup.chaos);
    if (setup.classes) setClasses(setup.classes);
    if (setup.speed) setSpeed(setup.speed);
    if (setup.pushups !== undefined) setPushups(setup.pushups);
    if (setup.controls) setControls(setup.controls);
    if (setup.keys !== undefined) setKeys(setup.keys);
    if (setup.steering) setSteering(setup.steering);
    if (setup.steroids !== undefined) setSteroids(setup.steroids);
    setRestored(true);
    const refresh = () => setShell({ standalone: isStandalone(), ipad: isIPad(), canFullscreen: canFullscreen(), fullscreen: isFullscreen() });
    refresh();
    const stopFullscreen = onFullscreenChange(refresh), stopShell = setUpAppShell(() => audio.unlock());
    return () => { stopFullscreen(); stopShell(); audio.close(); };
  }, [audio]);

  useEffect(() => {
    if (!restored) return;
    const setup: Setup = { bots, botLevel, players, mapId, mode, crews, target, powerups, startShield, fixedSpawns, chaos, classes, speed, pushups, controls, keys, steering, steroids };
    try { localStorage.setItem(SETUP_KEY, JSON.stringify(setup)); } catch { /* Settings just won't be remembered. */ }
  }, [restored, bots, botLevel, players, mapId, mode, crews, target, powerups, startShield, fixedSpawns, chaos, classes, speed, pushups, controls, keys, steering, steroids]);

  // Controller mode on the Pilots step: ✕ / A joins the next free seat (after any keyboard / touch seats), ○ / B leaves.
  useEffect(() => {
    if (screen !== "pilots" || controls !== "pads") return;
    const reader = new PadReader(), room = MAX_PLAYERS - keys;
    let frame = 0;
    const poll = () => {
      for (const pad of reader.poll()) {
        if (pad.pressed.cross) { setPadKinds(kinds => kinds[pad.index] === pad.kind ? kinds : { ...kinds, [pad.index]: pad.kind }); setPads(list => list.includes(pad.index) || list.length >= room ? list : [...list, pad.index]); }
        if (pad.pressed.circle) setPads(list => list.filter(index => index !== pad.index));
      }
      // Controllers that disconnect leave their seat.
      const connected = reader.connected();
      setPads(list => list.every(index => connected.includes(index)) ? list : list.filter(index => connected.includes(index)));
      frame = requestAnimationFrame(poll);
    };
    frame = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(frame);
  }, [screen, controls, keys]);

  // During a match: keep the screen awake, and turn Safari's back swipe into a pause.
  useEffect(() => {
    if (!inMatch) return;
    const release = keepAwake(), unguard = guardBackSwipe(pause);
    return () => { release(); unguard(); };
  }, [inMatch, pause]);

  useEffect(() => {
    let frame = 0, last = 0, accumulator = 0, lastHud = 0;
    // The HUD only re-renders when something it shows has changed. Timers are rounded to what's displayed,
    // and unchanged per-ship statuses keep their identity so those corner controls skip rendering.
    const updateHud = (value: World) => {
      const previous = hudRef.current;
      const powerups = value.ships.map(({ speedTime, weapon, ammo, forceField, jousterLeft, jousterRight, cannons, shots, pilot, pilotTime }, i): PowerupStatus => {
        const status = { speedTime: Math.ceil(speedTime), weapon, ammo, forceField: Math.ceil(forceField), jousterLeft, jousterRight, cannons, shots, pilot, pilotTime: Math.ceil(pilotTime) };
        const old = previous?.powerups[i];
        return old && JSON.stringify(old) === JSON.stringify(status) ? old : status;
      });
      const next: Hud = {
        scores: value.ships.map(s => s.score), alive: value.ships.map(s => s.alive), reversed: value.reversed, reverseTime: Math.ceil(value.reverseTime), bounty: value.chaos === "bounty" ? value.bounty : null, juggernaut: value.juggernaut, powerups, contenders: value.contenders,
        elapsed: Math.floor(value.elapsed), gateIn: Math.ceil(Math.max(0, getArena(value.mapId).interval - value.arena.timer)), warning: value.arena.warning, waiting: value.arena.waiting,
      };
      if (!previous || JSON.stringify(previous) !== JSON.stringify(next)) setHud(next);
    };
    let spotlight = 0, autoAdvance = 0, slowmo = false, practiceShown = -1;
    // After the survivor's spotlight, tally the round and show the scoreboard.
    const finishRound = (value: World) => {
      const after = value.ships.map(s => s.score), teams = teamsFor(value.mode, after.length);
      const { winner, suddenDeath } = matchResult(after, targetRef.current, teams, value.contenders, value.survivor);
      setBoard({ round: value.round, before: roundStartScores.current, after, survivor: value.survivor, winner, overtime: winner === null && isOvertime(after, targetRef.current, teams), goal: value.goal, suddenDeath, decider: value.contenders !== null });
      if (winner !== null) { audio.play({ type: "win", player: winner }); settleRef.current(after, winner); }
      // Only between rounds (quicker after a goal): a finished match waits for REMATCH (or the loser's pushups).
      autoAdvance = winner !== null ? 0 : value.mode === "soccer" ? AUTO_ADVANCE / 2 : AUTO_ADVANCE; setAdvance(autoAdvance);
      transition("scoreboard");
    };
    // Controllers in a match: ✕ / R1 / L1 (A / RB / LB) feed the input manager like fingers do; OPTIONS / MENU pauses or continues.
    // Only the seats that hold a controller are read here; keyboard and touch seats keep working beside them.
    const reader = new PadReader(), padHeld = new Set<string>();
    // The left stick, ○, R2 and L2 per player, merged into that player's input each step.
    const padExtras = new Map<number, Pick<Input, "stick" | "dash" | "boost" | "fine">>();
    padExtrasRef.current = padExtras;
    const readPads = (current: Screen) => {
      const plan = matchPlanRef.current, owned = plan.filter((index): index is number => index !== null);
      if (!owned.length) return;
      const states = reader.poll(), flying = current === "playing" || current === "roundEnd";
      let options = false;
      plan.forEach((index, player) => {
        if (index === null) return;
        const state = states.find(pad => pad.index === index);
        for (const action of ACTIONS) {
          const source = `pad:${index}:${action}`, down = flying && Boolean(state?.held[PAD_ACTIONS[action]]);
          if (down && !padHeld.has(source)) { input.press(source, player, action); padHeld.add(source); }
          else if (!down && padHeld.has(source)) { input.release(source); padHeld.delete(source); }
        }
        if (state && pausePressed(state) && practiceRef.current && current === "playing") readyRef.current(player);
        else options ||= Boolean(state && pausePressed(state));
        padExtras.set(player, flying && state ? { stick: state.stick, dash: state.held.circle, boost: state.held.r2, fine: state.held.l2 } : { stick: { x: 0, y: 0 } });
      });
      // A controller that drops out mid-match pauses the game.
      if (isLive(current) && owned.some(index => !states.some(pad => pad.index === index))) pauseRef.current();
      else if (options) padMenuRef.current();
    };
    const loop = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.08) : 0; last = now;
      const current = screenRef.current;
      readPads(current);
      if (current === "countdown") {
        remaining.current -= dt; setCountdown(Math.max(1, Math.ceil(remaining.current)));
        if (remaining.current <= 0) stage("playing");
        accumulator = 0;
      } else if ((current === "playing" || current === "roundEnd") && world.current) {
        // Game speed: more (or fewer) fixed steps per real second; everything in the match scales with it.
        accumulator += dt * world.current.timeScale * (slowmo && current === "roundEnd" ? WIN_SLOWMO : 1);
        while (accumulator >= FIXED_STEP && screenRef.current === current) {
          const playerInputs = input.snapshot(seatsRef.current.length);
          for (const [player, extra] of padExtrasRef.current) if (playerInputs[player]) Object.assign(playerInputs[player], extra);
          for (const [player, bot] of botsRef.current) playerInputs[player] = bot.think(world.current, world.current.ships[seatsRef.current[player].ship], FIXED_STEP);
          stepWorld(world.current, shipInputs(seatsRef.current, playerInputs), FIXED_STEP);
          for (const event of world.current.events) audio.play(event);
          accumulator -= FIXED_STEP;
          if (current === "playing" && world.current.roundOver) {
            // The match-winning blow: slow motion and a longer spotlight on the winner.
            const value = world.current, scores = value.ships.map(s => s.score);
            const { winner } = matchResult(scores, targetRef.current, teamsFor(value.mode, scores.length), value.contenders, value.survivor);
            slowmo = winner !== null;
            if (slowmo) value.banner = { text: `${value.names[winner!]} WINS THE MATCH!`, color: PLAYERS[winner!].color, life: 9, maxLife: 9 };
            spotlight = slowmo ? WIN_SPOTLIGHT : ROUND_END_SPOTLIGHT; updateHud(value); stage("roundEnd");
          }
        }
        if (current === "roundEnd") { spotlight -= dt; if (spotlight <= 0) { slowmo = false; finishRound(world.current); } }
        // Practice: count down, and start round 1 once every human is ready.
        const practice = practiceRef.current;
        if (practice && current === "playing" && world.current.practice) {
          practice.left -= dt;
          const humansReady = Array.from({ length: matchHumansRef.current }, (_, p) => p).every(p => practice.ready.has(p));
          if (practice.left <= 0 || humansReady) endPracticeRef.current();
          else if (Math.ceil(practice.left) !== practiceShown) { practiceShown = Math.ceil(practice.left); setPracticeView({ left: practiceShown, ready: [...practice.ready] }); }
        }
        if (now - lastHud > 65) { updateHud(world.current); lastHud = now; }
      } else if (current === "scoreboard") {
        accumulator = 0;
        // The next round starts on its own, but only while someone can see the screen.
        if (!document.hidden && autoAdvance > 0) {
          autoAdvance -= dt; setAdvance(Math.max(0, autoAdvance));
          if (autoAdvance <= 0) nextRoundRef.current();
        }
      } else accumulator = 0;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [audio, input, setHud, stage, transition]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Escape") { if (isLive(screenRef.current)) pause(); return; }
      // Practice: Enter starts the real match for everyone.
      if (event.code === "Enter" && practiceRef.current && screenRef.current === "playing") { event.preventDefault(); endPracticeRef.current(); return; }
      // The keyboard flies the keyboard / touch seats only; a seat held by a controller ignores its keys.
      if ((screenRef.current === "playing" || screenRef.current === "roundEnd") && input.key(event.code, true, player => matchPlanRef.current[player] === null)) event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => { input.key(event.code, false); };
    const visibility = () => { if (document.hidden) pause(); };
    const portrait = window.matchMedia("(orientation: portrait)");
    const orientation = () => { if (portrait.matches) pause(); };
    const preventGesture = (event: Event) => event.preventDefault();
    window.addEventListener("keydown", onKeyDown); window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", pause); document.addEventListener("visibilitychange", visibility);
    portrait.addEventListener("change", orientation);
    document.addEventListener("gesturestart", preventGesture, { passive: false });
    document.addEventListener("gesturechange", preventGesture, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKeyDown); window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", pause); document.removeEventListener("visibilitychange", visibility);
      portrait.removeEventListener("change", orientation);
      document.removeEventListener("gesturestart", preventGesture); document.removeEventListener("gesturechange", preventGesture);
      input.clear();
    };
  }, [input, pause]);

  // Trap focus in overlays and return it to the previous control when dismissed.
  useEffect(() => {
    if (!help && screen !== "paused" && screen !== "scoreboard" && screen !== "punishment") return;
    const previous = document.activeElement as HTMLElement | null;
    const box = modal.current;
    const buttons = () => box?.querySelectorAll<HTMLButtonElement>("button:not([disabled])");
    buttons()?.[0]?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const items = buttons(); if (!items?.length) return;
      if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items[items.length - 1].focus(); }
      if (!e.shiftKey && document.activeElement === items[items.length - 1]) { e.preventDefault(); items[0].focus(); }
    };
    document.addEventListener("keydown", trap);
    return () => { document.removeEventListener("keydown", trap); previous?.focus(); };
  }, [help, screen]);

  // The running match (setup can change on the menus between matches).
  const matchMode = world.current?.mode ?? mode, matchChaos = world.current?.chaos ?? chaos, matchSoccer = matchMode === "soccer";
  const matchArena = getArena(world.current?.mapId ?? arena.id);
  // Soccer teams: the ships on one side, named together. Lanes and score cards show one row per team.
  const teamName = (team: number) => Array.from({ length: matchShips }, (_, i) => i).filter(i => teamOf(i) === team).map(i => shipName(matchSeats, i, labels)).join(" & ");
  const laneIds = (count: number) => Array.from({ length: matchSoccer ? Math.min(2, count) : count }, (_, i) => i);
  const laneName = (i: number) => matchSoccer ? teamName(teamOf(i)) : shipName(matchSeats, i, labels);
  const labels = labelsFor(inMatch ? matchHumans : humans);
  const debtNames = debts.map(debt => debt.name).join(" & "), paid = debts.length > 0 && debts.every(debt => debt.done >= debt.owed);
  const versus = (ships: number[]) => ships.map(i => shipName(matchSeats, i, labels)).join(" vs ");
  // What this match's controllers call their pause button (OPTIONS on PlayStation, MENU on Xbox), and the kind of each joined pad.
  const matchKinds = matchPlan.flatMap(index => index === null ? [] : [padKinds[index] ?? "ps"]);
  const padHint = matchKinds.length ? <span className="pad-hint"><Icon name="pad" size={14}/> {padLabel("options", matchKinds)} continues</span> : null;

  return <main className={`app-shell ${inMatch ? "is-match" : "is-menu"} ${screen === "title" ? "is-splash" : ""}`}>
    <header className="app-header">
      <button className="brand" aria-label={isLive(screen) ? "Open match menu" : "Astro Party 2 home"} onClick={() => { if (isLive(screen)) pause(); else home(); }}><ShipIcon color="#c4f56b" size={22}/><span>ASTRO PARTY <b>2</b></span><span className="version-tag">V0.1</span></button>
      <div className="header-center"><span className="status-dot"/>{inMatch ? "LOCAL MATCH" : "LOCAL MULTIPLAYER"}</div>
      <div className="header-actions">{!shell.standalone && shell.canFullscreen && <button className="icon-button" aria-label={shell.fullscreen ? "Exit full screen" : "Full screen"} aria-pressed={shell.fullscreen} onClick={toggleFullscreen}><Icon name={shell.fullscreen ? "shrink" : "expand"} size={18}/></button>}<button className="icon-button" aria-label={sound ? "Mute sound" : "Enable sound"} aria-pressed={sound} onClick={toggleSound}><Icon name={sound ? "sound" : "mute"} size={18}/></button><button className="icon-button" aria-label="How to play and keyboard controls" onClick={() => { pause(); setHelp(true); }}><Icon name="help" size={18}/></button>{inMatch && <button className="icon-button pause-button" aria-label="Pause match" disabled={!isLive(screen)} onClick={pause}><Icon name="pause" size={18}/></button>}</div>
    </header>

    {screen === "title" && <section className="splash" onClick={() => { audio.unlock(); transition("pilots"); }}>
      <div className="splash-arena"><ArenaCanvas preview/></div>
      <div className="splash-content">
        <h1 className="splash-logo"><span>ASTRO</span><span>PARTY<b>2</b></span></h1>
        <p className="splash-tagline">A little space. A lot of friendly fire.</p>
        <div className="splash-crew">{PLAYERS.map((p, i) => <span key={p.name} style={{ "--player": p.color, "--i": i } as CSSProperties}><ShipIcon size={34}/></span>)}</div>
        <button className="splash-start" autoFocus onClick={event => { event.stopPropagation(); audio.unlock(); transition("pilots"); }}>TAP TO START</button>
        <span className="splash-foot">2–6 PLAYERS · ONE SCREEN · iPAD, KEYBOARD, PS OR XBOX CONTROLLERS</span>
        <a className="splash-3d" href={HOSTED ? `${BASE_PATH}/play-at-home` : `${BASE_PATH}/3d/screen`} onClick={event => event.stopPropagation()}><b>NEW</b> 3D ASTRO PARTY · FIRST PERSON, EVERYONE ON THEIR OWN DEVICE</a>
        {shell.ipad && !shell.standalone && <span className="install-tip"><Icon name="share" size={16}/>Play full screen: tap <b>Share</b>, then <b>Add to Home Screen</b></span>}
      </div>
    </section>}

    {screen === "pilots" && <section className="menu-step">
      <div className="step-top"><button className="text-button back-button" onClick={home}><Icon name="back" size={16}/> TITLE</button><Steps current="pilots"/><span/></div>
      <div className="step-heading"><h1>How many pilots?</h1><p>{controls === "pads" ? `One controller per pilot, up to six (PlayStation or Xbox). Press ${L("cross")} to join, ${L("circle")} to leave. Share the keyboard or screen too with KEYS. Tap a name to change it.` : "Everyone shares this screen. Each pilot gets a corner: SHOOT on the left, MOVE on the right. Tap a name to change it."}</p></div>
      <div className="control-mode" role="group" aria-label="Controls">
        <button className={controls === "touch" ? "selected" : ""} aria-pressed={controls === "touch"} onClick={() => setControls("touch")}><Icon name="touch" size={18}/>TOUCH + KEYBOARD</button>
        <button className={controls === "pads" ? "selected" : ""} aria-pressed={controls === "pads"} onClick={() => setControls("pads")}><Icon name="pad" size={18}/>CONTROLLERS</button>
        {controls === "pads" && <span className="bot-picker" role="group" aria-label="Keyboard and touch players"><span><Icon name="touch" size={16}/>KEYS</span>{[0, 1, 2, 3, 4].map(n => <button key={n} className={keys === n ? "selected" : ""} aria-pressed={keys === n} aria-label={`Keyboard and touch players: ${n}`} disabled={n + pads.length > MAX_PLAYERS} onClick={() => { setKeys(n); setPads(list => list.slice(0, MAX_PLAYERS - n)); }}>{n}</button>)}</span>}
        <span className="bot-picker" role="group" aria-label="Computer pilots"><span><Icon name="bot" size={16}/>CPU</span>{Array.from({ length: MAX_PLAYERS }, (_, n) => n).map(n => <button key={n} className={botCount === n ? "selected" : ""} aria-pressed={botCount === n} aria-label={`Computer pilots: ${n}`} disabled={humans + n > MAX_PLAYERS} onClick={() => setBots(n)}>{n}</button>)}</span>
      </div>
      {controls === "touch" ? <div className="pilot-counts" role="group" aria-label="Number of players">{[1, 2, 3, 4].map(count => <button key={count} className={`count-card ${players === count ? "selected" : ""}`} aria-pressed={players === count} onClick={() => { setPlayers(count); if (count < 3) setCrews(false); }}>
        <CornerMap count={count}/>
        <span className="option-number">{count}<small>{count === 1 ? "PLAYER" : "PLAYERS"}</small></span><span className="option-description">{count === 1 ? "Just you versus the bots." : count === 2 ? "A friendly disagreement." : count === 3 ? "Someone’s getting third-wheeled." : "Maximum friendly fire."}</span>
      </button>)}</div>
        : <div className="pad-slots" role="list" aria-label="Players and controllers">{PLAYERS.map((p, i) => {
          // The first `keys` seats are keyboard + touch; controllers take the seats after them in join order.
          const slot = i - keys, joined = slot >= 0 && pads[slot] !== undefined, kind = joined ? padKinds[pads[slot]] ?? "ps" : "ps";
          return <div key={p.name} role="listitem" className={`pad-slot ${i < keys ? "keys" : joined ? "joined" : i < playerCount ? "cpu" : i === humans ? "next" : ""}`} style={{ "--player": p.color } as CSSProperties}>
            <Icon name={i < keys ? "touch" : "pad"} size={30}/><strong>P{i + 1}</strong>
            <span>{i < keys ? `KEYS ${keyHint(i)} + TOUCH` : joined ? `${padTitle(kind)} · ${padLabel("circle", [kind])} TO LEAVE` : i < playerCount ? "CPU PILOT" : i === humans ? (padSupport || phone.phones.status === "ready" ? `PRESS ${L("cross")} TO JOIN` : "NO CONTROLLER SUPPORT") : "OPEN SEAT"}</span>
          </div>;
        })}</div>}
      <div className={`hangar ${playerCount > TOUCH_PLAYERS ? "hangar-crowd" : ""}`} role="group" aria-label="Ships">{PLAYERS.slice(0, playerCount).map((p, i) => <div key={p.name} className={`hangar-card ${i >= humans ? "cpu-card" : ""}`} style={{ "--player": p.color } as CSSProperties}>
        {i < humans && <span className="seat-input">{plan[i] === null ? `TOUCH + KEYS ${keyHint(i)}` : `${padTitle(padKinds[plan[i]!] ?? "ps")} CONTROLLER`}</span>}
        <ShipIcon size={40} shipClass={classes[i]}/>
        <div>{i >= humans ? <span className="name-field"><span>P{i + 1}</span><strong className="cpu-name">CPU {p.name} · {botLevel.toUpperCase()}</strong></span> : <label className="name-field"><span>P{i + 1}</span><input value={names[i]} placeholder={p.name} maxLength={12} autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="done" aria-label={`Player ${i + 1} name`} onChange={event => rename(i, event.target.value)} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} onBlur={() => window.scrollTo(0, 0)}/></label>}<small>{SHIP_CLASSES[classes[i]].blurb}</small>
          <span className="hangar-options">{(Object.keys(SHIP_CLASSES) as ShipClass[]).map(c => <button key={c} className={classes[i] === c ? "selected" : ""} aria-pressed={classes[i] === c} aria-label={`P${i + 1} ship: ${SHIP_CLASSES[c].name}`} onClick={() => setClasses(list => list.map((value, n) => n === i ? c : value))}>{SHIP_CLASSES[c].name}</button>)}</span>
        </div>
      </div>)}</div>
      <div className="step-bottom"><p className="setup-tip">{controls === "pads" ? <><b>{L("cross")}</b> shoot · <b>{padPair("l1", "r1", kinds)}</b> turn · <b>DOUBLE-TAP</b> dash · <b>{L("options")}</b> pauses. Pair in Bluetooth settings first.</> : <><b>LEFT</b> shoot · <b>RIGHT</b> hold to turn · <b>DOUBLE-TAP</b> to dash. Keys under <Icon name="help" size={14}/>. Controllers too? Pick CONTROLLERS.</>}</p>{controls === "pads" && <button className="phone-add pad-test-btn" onClick={() => setTesterOpen(true)}><Icon name="touch" size={16}/>TEST CONTROLLERS</button>}{controls === "pads" && <button className="phone-add" onClick={() => { phone.start(); setPhoneOpen(true); }}><Icon name="touch" size={16}/>{phoneCount ? `PHONES · ${phoneCount}` : "ADD PHONE CONTROLLER"}</button>}<button className="primary-button" disabled={playerCount < 2 || humans < 1} onClick={() => transition("arena")}><span>{humans < 1 ? `PRESS ${L("cross")} TO JOIN` : playerCount < 2 ? "ADD A PLAYER OR A CPU" : "NEXT: ARENA"}</span><Icon name="arrow"/></button></div>
    </section>}

    {screen === "arena" && <section className="menu-step">
      <div className="step-top"><button className="text-button back-button" onClick={() => transition("pilots")}><Icon name="back" size={16}/> BACK</button><Steps current="arena"/><span/></div>
      <div className="step-heading"><h1>Pick an arena</h1><p>{bigCrowd ? `${playerCount} pilots need room: everyone flies ${getArena(BIG_MAP).name}.` : pickedArena.description}</p></div>
      <div className="arena-grid" role="group" aria-label="Battlefield">{ARENAS.map(map => <button key={map.id} className={`arena-card ${pickedArena.id === map.id ? "selected" : ""}`} aria-pressed={pickedArena.id === map.id} disabled={bigCrowd && map.id !== BIG_MAP} onClick={() => setMapId(map.id)} style={{ "--map": map.accent } as CSSProperties}>
        <MapPreview map={map}/><span className="map-copy"><span className="map-sector">{map.sector}</span><strong>{map.name}</strong></span>
      </button>)}</div>
      <div className="step-bottom"><p className="setup-tip">{playerCount} PILOTS · <b style={{ color: pickedArena.accent }}>{pickedArena.name}</b>{soccer ? " · SPACE SOCCER PLAYS IN THE STADIUM" : ""}</p><button className="primary-button" onClick={() => transition("mode")}><span>NEXT: GAME MODE</span><Icon name="arrow"/></button></div>
    </section>}

    {screen === "mode" && <section className="menu-step">
      <div className="step-top"><button className="text-button back-button" onClick={() => transition("arena")}><Icon name="back" size={16}/> BACK</button><Steps current="mode"/><span/></div>
      <div className="step-heading"><h1>Game mode</h1><p>{MODES[mode].text}</p></div>
      <div className="mode-grid" role="group" aria-label="Game mode">{(Object.keys(MODES) as GameMode[]).map(value => <button key={value} className={`mode-card ${mode === value ? "selected" : ""}`} aria-pressed={mode === value} onClick={() => { setMode(value); if (!chaosAllowed(value, chaos)) setChaos("none"); }}>
        <Icon name={value === "pilot" ? "pilot" : value === "ship" ? "ship" : value === "juggernaut" ? "juggernaut" : "ball"} size={30}/><strong>{MODES[value].name}</strong><small>{MODES[value].text}</small>
      </button>)}</div>
      <h2 className="mode-subhead">Flying style</h2>
      <div className="mode-grid" role="group" aria-label="Flying style">{(Object.keys(STYLES) as Steering[]).map(value => <button key={value} className={`mode-card style-card ${steering === value ? "selected" : ""}`} aria-pressed={steering === value} onClick={() => setSteering(value)}>
        <Icon name={value === "one" ? "move" : value === "both" ? "turnLeft" : "pad"} size={30}/><strong>{STYLES[value].name}</strong><small>{STYLES[value].text}</small><em>{styleHint(value, kinds)}</em>
      </button>)}</div>
      <div className="step-bottom"><p className="setup-tip">{MODES[mode].name} · {STYLES[steering].name}{steering === "aim" || steering === "drive" ? " · TOUCH, KEYBOARD AND CPUs FLY BOTH WAYS" : ""}</p><button className="primary-button" onClick={() => transition("rules")}><span>NEXT: HOUSE RULES</span><Icon name="arrow"/></button></div>
    </section>}

    {screen === "rules" && <section className="menu-step">
      <div className="step-top"><button className="text-button back-button" onClick={() => transition("mode")}><Icon name="back" size={16}/> BACK</button><Steps current="rules"/><span/></div>
      <div className="step-heading"><h1>House rules</h1><p>{playerCount} PILOTS · {arena.name} · {MODES[mode].rule.toLowerCase()}</p></div>
      {/* Two columns on iPad: the match itself on the left, extras on the right. */}
      <div className="rules-list">
        <Rule label="CHAOS" note={chaos === "bounty" ? "A gold ship earns +1 every 4s. Wreck it to steal the bounty." : chaos === "rain" ? "The border closes in and meteors fall. Last one flying gets +1." : chaos === "dark" ? "The arena goes dark. Headlights, shots and blasts light the way; lightning flashes now and then." : "Plain Astro Party. Add a twist if you like."} value={chaos} onChange={setChaos} options={(Object.keys(CHAOS_NAMES) as ChaosMode[]).map(value => ({ value, label: CHAOS_NAMES[value] || "OFF", disabled: !chaosAllowed(mode, value) }))}/>
        <Rule label="CPU DIFFICULTY" note={botCount === 0 ? "Add computer pilots on the Pilots step." : botLevel === "easy" ? "Slow, sloppy, ignores pickups. Good for learning." : botLevel === "medium" ? "Decent aim, grabs pickups, hunts pilots." : botLevel === "hard" ? "Quick, leads its shots, dodges bullets with dashes." : "Near-perfect aim and reflexes. Good luck."} value={botLevel} onChange={setBotLevel} options={BOT_LEVELS.map(value => ({ value, label: value.toUpperCase() }))}/>
        <Rule label="STEROID PILOTS" note={!hasPilots(mode) ? "Only Pilot Hunters and Soccer eject pilots." : steroids ? "Ejected pilots fly faster than ships. Good luck catching one." : "Ejected pilots paddle along, slower than ships."} value={steroids && hasPilots(mode)} onChange={setSteroids} options={[{ value: false, label: "OFF" }, { value: true, label: "ON", disabled: !hasPilots(mode) }]}/>
        <Rule label="SHIPS" note={botCount > 0 ? "Crews are for humans only: remove the CPUs to use them." : playerCount < 3 || playerCount > TOUCH_PLAYERS ? "Crews need 3 or 4 players." : playerCount === 3 ? "Crews: P1 steers, P2 shoots, P3 flies solo." : "Crews: two teams, one steers and one shoots."} value={crewsOn} onChange={setCrews} options={[{ value: false, label: "SOLO" }, { value: true, label: "CREWS", disabled: botCount > 0 || playerCount < 3 || playerCount > TOUCH_PLAYERS }]}/>
        <Rule label={soccer ? "GOALS TO WIN" : "POINTS TO WIN"} note={soccer ? "First team to this many goals wins." : "Every kill is a point. A tie at the line goes to sudden death."} value={target} onChange={setTarget} options={[3, 5, 7].map(value => ({ value, label: String(value) }))}/>
        <Rule label="GAME SPEED" note={speed > 1 ? "Ships, bullets, reloads and timers all run faster." : speed < 1 ? "Everything runs slower. Easier to aim." : "Normal speed."} value={speed} onChange={setSpeed} options={GAME_SPEEDS.map(value => ({ value, label: `${value}×` }))}/>
        <Rule label="POWERUPS" note="Lasers, mines, jousters and more appear on the map." value={powerups} onChange={setPowerups} options={[{ value: true, label: "ON" }, { value: false, label: "OFF" }]}/>
        <Rule label="START WITH SHIELD" note="Every ship begins each round with a 3-second forcefield." value={startShield} onChange={setStartShield} options={[{ value: false, label: "OFF" }, { value: true, label: "ON" }]}/>
        <Rule label="SPAWNS" note="Shuffle the starting corners every round, or keep them fixed." value={fixedSpawns} onChange={setFixedSpawns} options={[{ value: false, label: "SHUFFLE" }, { value: true, label: "FIXED" }]}/>
        <Rule label="LOSER’S PUSHUPS" note={pushups ? `Last place does ${pushups} pushups. The app keeps a session tally.` : "Raise the stakes: last place does pushups."} value={pushups} onChange={setPushups} options={PUSHUP_OPTIONS.map(value => ({ value, label: value ? String(value) : "OFF" }))}/>
      </div>
      <div className="step-bottom"><p className="setup-tip">First to <b>{target}</b> · {MODES[mode].name}{crewsOn ? " · CREWS" : ""}{botCount ? ` · ${botCount} CPU (${botLevel.toUpperCase()})` : ""}{steering !== "one" ? ` · ${STYLES[steering].name}` : ""}{steroids && hasPilots(mode) ? " · STEROID PILOTS" : ""}{chaos !== "none" ? ` · ${CHAOS_NAMES[chaos]}` : ""}{speed !== 1 ? ` · ${speed}× SPEED` : ""}{pushups ? ` · LOSER: ${pushups} PUSHUPS` : ""}</p><button className="primary-button" onClick={() => start(true)}><span>LAUNCH MATCH</span><Icon name="arrow"/></button></div>
    </section>}

    {inMatch && <section className="match-screen" aria-label="Space battle">
      <HudScope store={hudStore}>{hud => <>
      <div className="match-hud"><div className={`scoreboard ${matchShips > TOUCH_PLAYERS ? "crowd" : ""}`}>{laneIds(matchShips).map(i => <div key={i} className={`score-card ${!matchSoccer && !hud.alive[i] ? "ship-down" : ""} ${hud.bounty === i ? "has-bounty" : ""} ${hud.juggernaut === i ? "has-juggernaut" : ""}`} style={{ "--player": PLAYERS[i].color } as CSSProperties}><ShipIcon size={20}/><div><span><b>{laneName(i)}</b> {!matchSoccer && crewOf(matchSeats, i).length > 1 && <em>TEAM {PLAYERS[i].name}</em>}</span><div className="score-pips">{Array.from({ length: target }, (_, n) => <i className={hud.scores[i] > n ? "filled" : ""} key={n}/>)}</div></div><strong className="score-number" aria-label={`${crewOf(matchSeats, i).length > 1 ? `Team ${i + 1}` : `Player ${i + 1}`} score ${hud.scores[i] ?? 0}`}>{hud.scores[i] ?? 0}</strong></div>)}</div><div className="match-clock"><strong>{round === 0 ? "PRACTICE" : `ROUND ${round}`}</strong><span>{MODES[matchMode].name} · FIRST TO {target}{speed !== 1 ? ` · ${speed}×` : ""}</span></div></div>
      <div className="flight-deck">
        <div className="arena-container"><ArenaCanvas world={world}/></div>
        {matchSeats.map((seat, player) => player < matchHumans && matchPlan[player] === null && <TouchControls key={player} player={player} name={playerName(labels, player)} seat={seat} input={input} status={hud.powerups[seat.ship] ?? noPowerup} alive={hud.alive[seat.ship]} reversed={hud.reversed} steering={world.current?.steering ?? steering} out={hud.contenders && !hud.contenders.includes(seat.ship) ? "SUDDEN DEATH · WATCHING" : "OUT · NEXT ROUND"} disabled={screen !== "playing" && screen !== "roundEnd"}/>)}
        <div className="deck-caption" style={{ "--map": matchArena.accent } as CSSProperties}><span className="eyebrow">SECTOR {matchArena.sector}</span><strong>{matchArena.name}</strong></div>
        {hud.contenders ? <div className="arena-status sudden" role="status"><span className="status-dot"/><div><strong>SUDDEN DEATH · {versus(hud.contenders)}</strong><span>Tied at the line · last one flying wins</span></div></div>
          : hud.juggernaut !== null && !hud.reversed ? <div className="arena-status juggernaut" role="status"><span className="status-dot"/><div><strong>JUGGERNAUT: {shipName(matchSeats, hud.juggernaut, labels)}</strong><span>Wreck it for +2 and take its place</span></div></div>
          : matchChaos !== "none" && !hud.reversed ? <div className="arena-status chaos" role="status"><span className="status-dot"/><div><strong>{matchChaos === "bounty" ? (hud.bounty !== null ? `BOUNTY: ${shipName(matchSeats, hud.bounty, labels)} · +1 EVERY 4s` : "BOUNTY UNCLAIMED") : matchChaos === "dark" ? "LIGHTS OUT" : "ASTEROID RAIN · BORDER CLOSING"}</strong><span>{matchChaos === "bounty" ? "Wreck the gold ship to steal it" : matchChaos === "dark" ? "Follow the headlights · lightning shows everything" : "Stay inside the line · watch for meteor marks"}</span></div></div>
          : matchSoccer && !hud.reversed ? <div className="arena-status soccer" role="status"><span className="status-dot"/><div><strong>SPACE SOCCER · {teamName(0)} vs {teamName(1)}</strong><span>Ram, shoot or blast the ball in · first to {target}</span></div></div>
          : hud.reversed ? <div className="arena-status reversed" role="status"><span className="status-dot"/><div><strong>REVERSE ALL — EVERYONE TURNS LEFT</strong><span>Steering flips back in {Math.max(1, hud.reverseTime)}s · another REVERSE restarts it</span></div></div>
          : <div className={`arena-status ${hud.warning ? "warning" : ""}`} role="status"><span className="status-dot"/><div><strong>{!hasGates(matchArena) ? matchArena.status : hud.waiting ? "GATES WAITING FOR CLEARANCE" : hud.warning ? "GATES SHIFTING — STAY CLEAR" : "GATE ARRAY ACTIVE"}</strong><span>{hasGates(matchArena) && hud.warning ? "Amber outlines show the next gate positions" : `${hasGates(matchArena) ? `Next shift in ${Math.ceil(hud.gateIn)}s · ` : ""}First to ${target} wins`}</span></div></div>}
      </div>
      </>}</HudScope>
      {practiceView && screen === "playing" && <div className="practice-banner" role="status">
        <div className="practice-title"><strong>PRACTICE ROUND</strong><span>Nothing counts: hits just flash. Try the controls! · {practiceView.left}s</span></div>
        <div className="practice-ready">{Array.from({ length: matchHumans }, (_, player) => { const ready = practiceView.ready.includes(player), ship = matchSeats[player]?.ship ?? player; return <button key={player} className={`ready-chip ${ready ? "ready" : ""}`} style={{ "--player": PLAYERS[ship].color } as CSSProperties} aria-pressed={ready} onClick={() => readyUp(player)}>
          <ShipIcon size={16}/>P{player + 1} {ready ? "READY ✓" : matchPlan[player] !== null && matchPlan[player] !== undefined ? "PRESS OPTIONS" : "TAP WHEN READY"}
        </button>; })}</div>
        <button className="text-button practice-skip" onClick={endPractice}>START MATCH NOW <kbd>ENTER</kbd></button>
      </div>}
    </section>}

    {screen === "countdown" && !help && <HudScope store={hudStore}>{hud => <div className="game-overlay countdown-overlay"><span className="eyebrow">{hud.contenders ? "SUDDEN DEATH" : isOvertime(hud.scores.slice(0, matchShips), target, teamsFor(matchMode, matchShips)) ? "OVERTIME" : `ROUND ${round}`} · {matchArena.name} · {MODES[matchMode].name}</span><strong key={countdown} className="countdown-number">{countdown}</strong><span>{hud.contenders ? `${versus(hud.contenders).toUpperCase()}. EVERYONE ELSE WATCHES. LAST ONE FLYING WINS.` : round === 1 ? `FIRST TO ${target}. ${MODES[matchMode].rule}` : MODES[matchMode].rule}</span></div>}</HudScope>}
    {screen === "paused" && !help && <div className="game-overlay"><div className="dialog pause-dialog" ref={modal} role="dialog" aria-modal="true" aria-labelledby="pause-title"><span className="dialog-icon"><Icon name="pause" size={32}/></span><span className="eyebrow">HOLD YOUR FIRE</span><h2 id="pause-title">Taking a breather.</h2><p>Your ships can wait. Your friends, maybe not.</p><button className="primary-button" onClick={resume}><span>RESUME MATCH</span><Icon name="play" size={20}/></button>{padHint}<div className="dialog-secondary"><button className="text-button" onClick={() => setHelp(true)}><Icon name="help" size={16}/> CONTROLS</button><button className="text-button" onClick={home}><Icon name="home" size={16}/> HOME</button></div></div></div>}
    {screen === "scoreboard" && !help && board && <div className={`game-overlay ${board.winner !== null ? "winner-takeover" : ""}`} style={{ "--player": PLAYERS[board.winner ?? 0].color } as CSSProperties}><div className={`dialog scoreboard-dialog ${board.winner !== null ? "match-over" : ""}`} ref={modal} role="dialog" aria-modal="true" aria-labelledby="board-title" style={{ "--player": PLAYERS[board.winner ?? board.survivor ?? board.goal ?? 0].color } as CSSProperties}>
      {board.winner !== null && <div className="winner-ship"><ShipIcon size={150}/><span className="victory-spark spark-one">✦</span><span className="victory-spark spark-two">+</span><span className="victory-spark spark-three">✧</span></div>}
      <span className="eyebrow">{board.winner !== null ? (board.decider ? "SUDDEN DEATH — DECIDED." : "MATCH OVER · FIRST PAST THE FLAG") : board.suddenDeath ? "TIED AT THE LINE — SUDDEN DEATH!" : board.overtime ? "TIED AT THE LINE — OVERTIME!" : board.goal !== null ? `GOAL ${board.after[board.goal]} FOR ${PLAYERS[board.goal].name}` : `ROUND ${board.round} COMPLETE`}</span>
      <h2 id="board-title">{board.winner !== null ? (matchSoccer ? `${teamName(teamOf(board.winner))} win!` : `${shipName(matchSeats, board.winner, labels)} wins!`) : board.suddenDeath ? `${versus(board.suddenDeath)}.` : board.goal !== null ? `${teamName(board.goal)} scored!` : board.survivor !== null ? `${shipName(matchSeats, board.survivor, labels)} survived.` : "No survivors."}</h2>
      {board.suddenDeath && <p className="board-note">One more round between {board.suddenDeath.length === 2 ? "the two of them" : "the tied ships"}. Everyone else watches. Last one flying takes the match.</p>}
      <div className="race" aria-label="Scores">{laneIds(board.after.length).map(i => {
        const score = board.after[i];
        const position = (value: number) => `${Math.min(value, target) / target * 100}%`, gained = score - (board.before[i] ?? 0);
        const won = board.winner === i, tied = board.suddenDeath?.includes(i);
        return <div key={i} className={`race-lane ${won ? "leader winner" : ""} ${tied ? "tied" : ""} ${board.winner !== null && !won ? "beaten" : ""}`} style={{ "--player": PLAYERS[i].color, "--from": position(board.before[i] ?? 0), "--to": won ? "100%" : position(score) } as CSSProperties}>
          <span className="lane-name">{laneName(i)}</span>
          <span className="lane-track">{Array.from({ length: target }, (_, n) => <i key={n} className={score > n ? "filled" : ""}/>)}<span className="lane-ship"><ShipIcon size={26}/></span><span className="lane-flag"/>{won && <span className="lane-badge">WINNER</span>}{tied && <span className="lane-badge tied-badge">TIED</span>}</span>
          <strong aria-label={`${laneName(i)} ${score} points`}>{score}</strong><em>{gained > 0 ? `+${gained}` : ""}</em>
        </div>;
      })}</div>
      {board.winner === null ? <><button className="primary-button" onClick={nextRound}><span>{board.suddenDeath ? "SUDDEN DEATH" : board.overtime ? "OVERTIME ROUND" : `START ROUND ${board.round + 1}`}</span><span className="advance-timer">{Math.ceil(advance)}</span></button>{padHint}<button className="text-button winner-home" onClick={home}><Icon name="home" size={16}/> BACK TO HOME</button></>
        : debts.length ? <><p className="punish-line"><Icon name="pushup" size={20}/><span>{debtNames} {debts.length > 1 ? "owe" : "owes"} <b>{debts[0].owed} pushups</b></span></p><button className="primary-button" onClick={() => transition("punishment")}><span>PUNISHMENT TIME</span><Icon name="arrow" size={20}/></button><button className="text-button winner-home" onClick={home}><Icon name="home" size={16}/> BACK TO HOME</button></>
        : <><button className="primary-button" onClick={() => start()}><span>REMATCH</span><Icon name="replay" size={20}/></button>{padHint}<button className="text-button winner-home" onClick={home}><Icon name="home" size={16}/> BACK TO HOME</button></>}
    </div></div>}

    {screen === "punishment" && !help && <div className="game-overlay"><div className="dialog punish-dialog" ref={modal} role="dialog" aria-modal="true" aria-labelledby="punish-title">
      <span className="eyebrow">{paid ? "DEBT PAID" : "LOSER’S PUNISHMENT"}</span>
      <h2 id="punish-title">{paid ? "Respect." : `${debtNames}: ${debts[0]?.owed ?? 0} pushups`}</h2>
      <p>Put the iPad flat on the floor under your face and touch the pad with your nose at the bottom of every pushup. Space or Enter counts too.</p>
      <div className="pushup-pads">{debts.map((debt, i) => <div key={i} className="pushup-lane" style={{ "--player": debt.color } as CSSProperties}>
        <button className={`pushup-pad ${debt.done >= debt.owed ? "done" : ""}`} aria-label={`${debt.name}: ${debt.done} of ${debt.owed} pushups. Tap to count one.`} onClick={() => countRep(i, 1)}>
          <strong>{debt.done}</strong><span>OF {debt.owed}</span><small>{debt.done >= debt.owed ? "DONE ✓" : "NOSE TAP"}</small>
        </button>
        <span className="pushup-name">{debt.name}</span>
        <button className="text-button pushup-undo" disabled={debt.done === 0} onClick={() => countRep(i, -1)}>UNDO</button>
      </div>)}</div>
      <div className="session-tally"><div className="tally-title"><span>SESSION PUSHUPS</span><button className="text-button" onClick={resetTally}>RESET</button></div>
        {tallyRows(tally).map(([name, { done, owed }]) => <div key={name} className="tally-row"><span>{name}</span><strong>{done}</strong><small>{done < owed ? `${owed - done} STILL OWED` : "ALL PAID"}</small></div>)}
      </div>
      <button className="primary-button" onClick={() => start()}><span>{paid ? "REMATCH" : "SKIP · REMATCH"}</span><Icon name="replay" size={20}/></button>
      <button className="text-button winner-home" onClick={home}><Icon name="home" size={16}/> BACK TO HOME</button>
    </div></div>}

    {testerOpen && <PadTester onClose={() => setTesterOpen(false)}/>}
    {phoneOpen && <PhonePanel mode="classic" phones={phone.phones} onClose={() => setPhoneOpen(false)} onRetry={phone.start} onKick={() => phone.kick()}/>}
    {help && <div className="game-overlay"><div className="dialog help-dialog" ref={modal} role="dialog" aria-modal="true" aria-labelledby="help-title"><button className="icon-button close-help" onClick={() => setHelp(false)} aria-label="Close controls"><Icon name="close"/></button><span className="eyebrow">A QUICK FLIGHT LESSON</span><h2 id="help-title">Space is a contact sport.</h2><p>Ships fly forward on their own. Each round lasts until one ship is left; every kill is a point and first to the target wins (a tie at the line goes to sudden death). <b>Pilot Hunters:</b> a wrecked ship ejects a pilot — MOVE turns, SHOOT thrusts. Hit or ram a pilot to score; survive 6s to rebuild. <b>Crews:</b> teammates share a ship, one steers and one shoots. <b>Juggernaut:</b> wreck the giant for +2 and take its place. <b>Soccer:</b> left corners vs right corners — goals score.</p><HowToFly steering={steering}/><div className="keyboard-table"><div className="keyboard-table-title"><span>KEYBOARD CREW</span><span>{steering !== "one" ? "LEFT / SHOOT / RIGHT" : "SHOOT / TURN / TURN"}</span></div>{PLAYERS.slice(0, TOUCH_PLAYERS).map((p, i) => <div className="keyboard-row" key={p.name} style={{ "--player": p.color } as CSSProperties}><span><ShipIcon size={17}/> P{i + 1} <strong>{playerName(names, i)}</strong></span><div>{[0, 2, 1].map(j => <kbd key={j} aria-label={`Player ${i + 1} ${ACTIONS[j]} key ${p.keys[j]}`}>{p.keys[j]}</kbd>)}</div></div>)}</div><p className="help-note">On iPad, each player has SHOOT on the left and MOVE on the right in their corner (with every style but Classic: LEFT, SHOOT in the middle, RIGHT; keyboard Q W E the same way); crew members get one big button. In a crew, any of your keys works your role. Press Esc to pause. <b>Controllers</b> (PS or Xbox, up to six, mixable with keys): ✕ / A shoots, R1 / RB turns right, L1 / LB left, double-tap to dash, OPTIONS / MENU pauses (VIEW too). Stick styles: the left stick steers (STICK DRIVE: it sets speed; R2 / RT boosts, L2 / LT creeps) and ○ / B dashes toward the stick.</p><button className="primary-button" onClick={() => setHelp(false)}>GOT IT. LET’S FLY.<Icon name="arrow" size={20}/></button></div></div>}

    <div className="rotate-screen" role="alert"><Icon name="rotate" size={54}/><h2>Space needs<br/>a little more space.</h2><p>Rotate your iPad to play. In Split View, give the game the whole screen.</p><span>LANDSCAPE MODE · 2–6 PLAYERS</span></div>
  </main>;
}
