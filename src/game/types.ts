// MOVE turns the default way (right). LEFT turns the other way when the Steering rule allows both ways.
export type Action = "shoot" | "move" | "left";
// Controllers in the stick flying styles also send the left stick (-1..1 each way), ○ (dash), R2 (boost) and L2 (close control).
export type Input = { shoot: boolean; move: boolean; left?: boolean; stick?: Vec; dash?: boolean; boost?: boolean; fine?: boolean };
// Flying styles. One way: every turn control turns right (classic). Both ways: MOVE turns right, LEFT turns left.
// Stick aim: a controller's left stick turns the ship to face it (constant speed). Stick drive: the stick sets direction
// and speed (let go and the ship stops), R2 boosts on a fuel meter, L2 slows for close control. Touch, keyboard and
// bot players fly both ways in the stick styles.
export type Steering = "one" | "both" | "aim" | "drive";
export type Vec = { x: number; y: number };
export type MapId = "switchyard" | "crossfire" | "orbit" | "horizon" | "wraparound" | "crates" | "turnstile" | "warpzone" | "lasergrid" | "bigbang" | "stadium";
// Pilot Hunters: a destroyed ship ejects a pilot you must also hit. Ship Hunters: one hit and you’re out.
// Juggernaut: one giant armored ship; wreck it to take its place. Soccer: left corners vs right corners, goals score.
export type GameMode = "pilot" | "ship" | "juggernaut" | "soccer";
// Passive ship traits picked in the hangar.
export type ShipClass = "classic" | "tank" | "scout";
// Optional twists layered on top of the game mode.
export type ChaosMode = "none" | "bounty" | "rain" | "dark";
export type Meteor = Vec & { id: number; radius: number; fuse: number; maxFuse: number };
export type WeaponKind = "laser" | "mine" | "scatter" | "turret" | "missile" | "glue";
export type PowerupKind = WeaponKind | "speed" | "jouster" | "cannons" | "reverse" | "shield" | "teleport" | "ink";
export type Pickup = Vec & { id: number; kind: PowerupKind; life: number };
// fuse is null until an enemy flies close (or the mine is shot); then it counts down to the blast.
export type Mine = Vec & { id: number; owner: number; age: number; fuse: number | null };
export type Blast = Vec & { owner: number; radius: number; life: number; color?: string };
// Homing missiles steer toward their target with a limited turn rate.
export type Missile = Vec & { id: number; owner: number; angle: number; speed: number; life: number; target: number | null };
// Glue: a blob thrown with the ship's own speed slides to a stop, then splats into a puddle that slows rivals.
export type Glob = Vec & { id: number; owner: number; vx: number; vy: number };
export type Puddle = Vec & { id: number; owner: number; radius: number; life: number; maxLife: number; blobs: { dx: number; dy: number; r: number }[] };
// Ink splats are presentation only: they hide part of the arena for a few seconds.
export type Ink = Vec & { id: number; radius: number; life: number; maxLife: number; blobs: { dx: number; dy: number; r: number }[] };
export type Ball = Vec & { vx: number; vy: number; radius: number; spin: number };
export type Ring = Vec & { radius: number; grow: number; width: number; color: string; life: number; maxLife: number };
export type Callout = Vec & { text: string; color: string; life: number; maxLife: number };
export type Ghost = Vec & { angle: number; color: string; life: number; maxLife: number };
export type Banner = { text: string; color: string; life: number; maxLife: number };
export type Rect = Vec & { w: number; h: number; id: string };
export type Crate = Rect & { hp: number; regen: number };
export type Ship = Vec & {
  id: number; vx: number; vy: number; angle: number; score: number;
  // alive is false once a player is eliminated; they sit out until the next round.
  alive: boolean; shield: number; fireCooldown: number; turning: boolean;
  // In Pilot Hunters a wrecked ship becomes a pilot until it rebuilds (pilotTime) or is hit.
  pilot: boolean; pilotTime: number; thrusting: boolean;
  shipClass: ShipClass; armor: number; warpCooldown: number;
  // size scales the hull (the Juggernaut is bigger).
  size: number;
  // Normal bullets: up to MAX_SHOTS rounds, reloading one at a time.
  shots: number; reload: number;
  speedTime: number; weapon: WeaponKind | null; ammo: number;
  laserTime: number; turretAngle: number;
  // forceField is the seconds left on a shield pickup (0 = none).
  jousterLeft: boolean; jousterRight: boolean; cannons: boolean; forceField: number;
  // Turn input held (1 = right, -1 = left, 0 = none) and double-tap state: a tap on one side opens a window to dash that way.
  // fuel: the STICK DRIVE boost meter (0..1); dashHeld: ○ was down last step, so holding it dashes once.
  // fuelLocked: the tank ran dry, so no boost until it refills to a quarter.
  fuel: number; fuelLocked: boolean; dashHeld: boolean;
  dashTime: number; heldSide: number; moveHoldTime: number; tapWindow: number; tapAngle: number; tapSide: number;
};
export type Bullet = Vec & { id: number; owner: number; vx: number; vy: number; life: number; warp?: number };
export type Particle = Vec & { vx: number; vy: number; life: number; maxLife: number; size: number; color: string };
export type Pilot = Vec & { vx: number; vy: number; life: number; color: string };
export type GameEvent = { type: "fire" | "hit" | "gate" | "win" | "pickup" | "laser" | "mine" | "beep" | "blast" | "block" | "dash" | "reverse" | "scatter" | "joust" | "eject" | "rebuild" | "crate" | "bump" | "void" | "round" | "warp" | "armor" | "bounty" | "meteor" | "swap" | "missile" | "glue" | "splat" | "ink" | "goal" | "kick" | "juggernaut"; player?: number };
export type ArenaState = { phase: number; timer: number; warning: boolean; waiting: boolean };
export type World = {
  mapId: MapId; mode: GameMode;
  // Arena size in world units (most maps are 1200×720; the big map for 5–6 players is larger).
  width: number; height: number;
  steering: Steering; steroids: boolean;
  // Sudden death: only these ships fly this round; everyone else watches. Null in a normal round.
  contenders: number[] | null;
  // Practice before a match: hits only flash, nobody is knocked out or scores, and the round never ends.
  practice: boolean;
  // Display name for each ship (a player's name, or both names for a crew).
  names: string[];
  // Game speed: the match clock runs this many times faster than real time.
  timeScale: number;
  ships: Ship[]; bullets: Bullet[]; particles: Particle[]; pilots: Pilot[];
  arena: ArenaState; elapsed: number; events: GameEvent[];
  // Rounds end when at most one ship is left; the survivor (if any) can no longer be hit.
  round: number; roundOver: boolean; survivor: number | null;
  nextId: number; random: () => number;
  pickups: Pickup[]; pickupTimer: number; powerups: boolean; mines: Mine[]; blasts: Blast[]; missiles: Missile[]; inks: Ink[]; globs: Glob[]; puddles: Puddle[];
  // Reverse All flips steering for everyone for REVERSE_DURATION seconds (reverseTime counts down; another Reverse restarts it).
  reversed: boolean; reverseTime: number; crates: Crate[]; bumperFlash: number[];
  // Chaos modes. bounty is the id of the gold ship; zone is how far the Asteroid Rain border has closed in.
  chaos: ChaosMode; bounty: number | null; bountyTimer: number; zone: number; meteors: Meteor[]; meteorTimer: number;
  // Juggernaut mode: the giant ship's id. Soccer: the ball, and the team that scored this round (0 = left, 1 = right).
  juggernaut: number | null; ball: Ball | null; goal: number | null;
  // Presentation-only state, advanced with the simulation so it pauses with the match.
  rings: Ring[]; callouts: Callout[]; ghosts: Ghost[]; banner: Banner | null; shake: number;
};
