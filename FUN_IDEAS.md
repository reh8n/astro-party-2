# Astro Party 2 — fun ideas

Brainstorm notes from 4 October 2026. **Ideas below are not implemented or approved as a feature specification.** The user was especially interested in gentle auto aim for 3D, choosing whom to target, lock buildup, and letting the target know they are being tracked.

## Strong first experiments

### 1. Tell-and-dodge targeting in 3D

**Built 4 October 2026** as "target lock" (see README and HANDOFF): auto pick + D-pad switching, gentle help that grows with the lock, admin setting on by default. A dash doesn't specially break a lock yet.

Let the shooter select a rival with left/right on the D-pad; the HUD identifies the selected pilot. Ordinary bullets get a little aim help only when the crosshair stays near that visible target. Aim outside a modest cone and the bullets still go where the shooter points. The longer the shooter holds their aim on target, the more tracking builds.

Give the selected rival a distinct tracking cue, such as a short tone and an edge marker that sharpens as the lock builds. A full lock could briefly change the cue or flash the target's HUD. That gives both players something to read: the shooter has to keep a bead on them, while the target can break line of sight, sharply turn, or dash to shed the lock. Do not mark enemies through walls. Keep lasers, mines, missiles, and pickup attacks outside this assist; each should keep its own targeting rules.

**Tuning goals:** the helper should feel like it steadies a close shot, not like it picks a winner; acquisition should take enough time to react; losing sight or aim should drain the meter. Test normal shots only, starting with a small aim correction and short acquisition window. Compare duels with assist off and on. Keep the option easy to disable while tuning.

**Implementation note:** the current 3D client predicts its own flight while the Mac resolves shots from reported poses. Keep the targeting cue and final aim/hit decision consistent on the server; do not let client-only auto aim quietly change authoritative hits. Validate pose and shot inputs as part of this work.

### 2. Flight school and ring runs

Add an optional, no-combat practice course: fly through glowing rings, follow simple turn and throttle prompts, then time a run. Offer routes for level flight, a banked turn, dash timing, and recovering from a bad approach. Ghost the player's best line on repeat attempts. This teaches the distinctive flight controls and gives waiting players something to do without adding combat pressure.

### 3. Short match playlists

Offer a quick-play preset that picks a compact target score, arena, and rules, then suggests a different setup next rematch. Add an opt-in random arena/mode vote between matches so groups can change pace without reopening every setup screen. Keep named house rules visible and let players skip a random pick.

## Other ideas worth exploring

### Make different parts of the arena matter

- **Beacon Run:** a beacon appears in one region; stay nearby to charge it and earn a point, but the beacon position is visible to everyone. Fighting over space complements elimination rounds.
- **Moving gates:** a ring course or a few gates move through Tower City. Flying through a lit sequence scores a small bonus or charges a temporary boost.
- **Breakable routes:** add a few destructible shortcuts or cover pieces so shots reshape safe flight paths during a match.
- **Arena event rounds:** briefly turn on a readable event such as low gravity, a moving hazard, or a powerup wave, with a clear start/end warning. Keep events short and avoid stacking several effects at once.

### Give teams more reasons to cooperate

- **2v2 team rounds:** allies share a team score; a rescue/assist or covering an ally earns a small visible assist marker. Make solo/free-for-all remain the easiest default.
- **Wingmate combo:** fly near an ally, then attack their marked rival to earn an assist callout. The reward should recognize teamwork without making kills worth less.
- **Crew roles:** add optional crew choices between rounds, such as pilot, gunner, and spotter, with one small ability each. Existing shared-ship crews already provide a foundation; keep roles simple enough to learn in one match.

### Make hits and near misses feel great

- Add crisp, positional hit confirmation and a short attacker/target callout that distinguishes a hit on a hull, an ejected pilot, and cover.
- Show a subtle near-miss cue when enemy fire passes close, with no score or aim bonus. It makes danger legible without rewarding evasive play twice.
- Give a well-timed dash a brief visual trail, audible cue, or small boost refill. Require actual danger proximity so players have a reason to dash tactically rather than spam it.
- Show a quick post-round highlight: longest shot, clutch dash, most assists, or closest finish. Rotate categories so it celebrates different players rather than always the kill leader.

### Help the whole room join in

- Add a quick emote or callout wheel for "nice shot," "I'm being chased," and "rematch?". Keep it brief and nonverbal where possible.
- Let knocked-out players vote on the next arena or short modifier while they watch.
- Add optional handicaps for mixed-skill groups: an easier target threshold, an extra starting shield, or gentler CPU seats. Describe the effect plainly and keep every setting mutual.
- Add distinct practice bots for warm-up: a predictable target, an evasive target, and a gentle dogfighter. Let the big screen adjust their count and difficulty quickly.

## Prioritization

Prototype the target assist and ring school first; they improve a distinctive 3D control challenge directly. Then try one team mode or Beacon Run to add a different reason to fly besides chasing the nearest rival. Improve hit clarity and group voting after those core loops feel good. Add one new twist at a time and test it with friends; this game already has many modes and pickups, so fresh choice is less valuable than making each match read clearly and produce memorable turns.
