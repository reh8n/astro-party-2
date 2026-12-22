# Astro Party 2

A local multiplayer space battle for you and your friends. Classic is a top-down game for up to six ships. 3D puts everyone in their own cockpit, on their own device, with your phone as the controller if you don't have one.

![Chasing a rival through Tower City in 3D](docs/screenshots/3d-chase.jpg)

| | |
| --- | --- |
| ![Cockpit view next to a black hole](docs/screenshots/3d-cockpit.jpg) | ![The big screen shows the whole arena](docs/screenshots/3d-big-screen.jpg) |
| ![Space Soccer](docs/screenshots/classic-soccer.jpg) | ![A phone as the controller](docs/screenshots/phone-controller.jpg) |

## Which one do you want?

| | Classic | 3D and phone controllers |
| --- | --- | --- |
| Install | Nothing | A few minutes, on one computer |
| Start | **[Play in your browser](https://reh8n.github.io/astro-party-2/)** | [Do it yourself](#install-it-yourself) or [let an AI agent do it](#install-it-with-an-ai-agent) |

Only the host computer installs anything. Everyone else opens a link on the same Wi-Fi.

On iPad, Share → Add to Home Screen makes Classic a full-screen app that also works offline.

## Install it yourself

### Mac, no Terminal

1. Install [Node.js](https://nodejs.org/) (version 22 or newer).
2. [Download the game](https://github.com/reh8n/astro-party-2/archive/refs/heads/main.zip) and unzip it.
3. Double-click **Start Astro Party.command**. The first start installs the game, which takes a minute or two.
4. The big screen opens in your browser. Players scan its QR code to join.

If macOS blocks the file, open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**. On macOS 14 or older, you can also right-click the file and choose **Open**.

### Any computer, with a terminal

You need [Node.js](https://nodejs.org/) 22 or newer and [Git](https://git-scm.com/).

```sh
git clone https://github.com/reh8n/astro-party-2.git
cd astro-party-2
npm install
npm run party
```

Then open http://localhost:3000/3d/screen on that computer. Players open the `/3d` address it prints. Press Ctrl+C to stop.

It is tested on a Mac. Linux and Windows should work with the same commands but haven't been tried.

## Install it with an AI agent

This needs an agent that can run commands on your computer, such as Claude Code, Codex CLI or Gemini CLI. A normal chat window can't start the game. Paste this:

```text
Install and run Astro Party 2 on this computer: https://github.com/reh8n/astro-party-2
Follow "Install and run the game" in its AGENTS.md. Then open the big screen for me and tell me the link my friends should open.
```

Agents: the exact steps, checks and fixes are in [AGENTS.md](AGENTS.md).

## If something goes wrong

- **Friends can't open the link:** they must be on the same Wi-Fi as the host computer. Allow Node through the firewall if asked. Guest and office networks often block devices from seeing each other.
- **Port 3000 is in use:** run `PORT=3100 npm run party` (Mac or Linux) and use 3100 in the addresses. Port 3001 must be free too.
- **The game stops:** keep the host computer awake and its window open.
- **A controller isn't seen:** use Chrome or Safari, not Firefox, and press a button on it.

## Hosting note

Every push to `main` rebuilds the online copy of Classic (`.github/workflows/pages.yml`, a static export with `PAGES_BASE_PATH=/astro-party-2`). 3D and phone controllers need the game server, so the online copy explains how to run them at home.

## Run (development)

```sh
npm install
npm run dev
```

Open http://localhost:3000 on this computer. To play on an iPad (yours or a friend's), run `npm run party` instead: it builds the fast production version, serves it to your Wi-Fi and prints the address to open in the iPad's Safari. The iPad must be on the same Wi-Fi, and this computer must stay awake with the server running. Use landscape orientation. Network isolation or your computer's firewall may require allowing access to port 3000.

For a production build: `npm run build`, then `npm start`. It's smoother on iPad than the dev server.

### On iPad, as an app

In Safari, tap **Share → Add to Home Screen**. The game then opens full screen in landscape, with its own icon and a launch screen sized for every iPad (9.7″ through 13″ M4), and no Safari toolbar or swipe-back gesture. In a Safari tab, the full-screen button in the header hides the toolbar, and a swipe back from the left edge pauses the match instead of leaving the page.

Everything else that makes it feel like an app works anywhere: no zooming, rubber-banding, text selection or long-press menus; buttons press in when tapped (hover effects only appear with a mouse); screens slide in; house rules, ship picks, names and sound are remembered; game sounds play over your music instead of stopping it; controls grow on 12.9″/13″ iPads; and the layout respects the status bar and home indicator.

Two features need HTTPS, which a `http://192.168…` address doesn't have: **offline play** (a service worker caches the game, so a home-screen copy opens without Wi-Fi) and **keeping the screen awake** during a match. Both turn on automatically when the production build is served over HTTPS (any HTTPS host, or `localhost`). Over plain LAN HTTP the game works the same, just without those two.

## 3D Astro Party (first person, everyone on their own device)

A separate mode: every player flies their own ship in first person on their own iPad or laptop, steering with a PS4/PS5 or Xbox controller paired to that device. The Mac runs the match and a big screen shows the whole room from outside.

1. On the Mac: `npm run party`. It prints three addresses.
2. Open **http://localhost:3000/3d/screen** on the Mac (or the TV it's plugged into). That's the big screen: join link and QR code, who's in, and the current arena and rules. It only watches; the **admin controller** (below) changes settings and starts. (The classic title screen links there too.)
3. Each player opens `http://<Mac Wi-Fi address>:3000/3d` in Safari or Chrome (scan the QR code), types a name, presses any controller button, then **✕ when ready**. Up to six players. Tap the screen once to turn sound on.
4. While waiting, everyone flies around the room to practice (shots land, nobody gets hurt). The admin starts once there are two planes (a ready player plus another ready player or a computer plane); only ready players fly in the match.

Flying (plane style): left stick pulled down noses up, pushed up noses down, left/right rolls; a banked ship turns toward its low wing, and pulling back while banked turns tighter. L1/R1 are a gentle rudder. R2 speeds up, L2 slows down (you can stop) and the throttle stays where you leave it. ✕ shoots (three rounds that reload; a pickup weapon replaces your next shot), ○ dashes forward (25% stronger since 6 October 2026; still a 1 s cooldown), △ smoothly levels the wings and nose (keeps your heading; moving the stick takes over). The right stick looks around and snaps back when let go. The touchpad steps the view: **inside** (cockpit, the default), **hood** (perched on top of the canopy) and **outside** (chase camera behind). Browsers that don't report the touchpad (Safari) use R3, the right-stick click, and the HUD says which. OPTIONS un-readies in the lobby. Keyboard backup on laptops: W/S nose down/up, A/D roll, Q/E rudder, R/F speed, SPACE shoot, X dash, T level, V view, G settings, arrows look, ENTER ready.

**Xbox controllers** work the same way (same standard layout): the pages spot an Xbox pad by its id and then name the buttons the Xbox way everywhere (A/B/X/Y, LB/RB, LT/RT, MENU, RS CLICK), and the **VIEW button** switches the camera (Xbox pads have no touchpad). With no pad, or a PlayStation pad, the PlayStation names stay.

**Your controller feel** (set on each person's own device, saved there): two sliders, **TURN** (how fast the stick and rudder turn the plane) and **LOOK** (right stick look-around speed and reach), 50%–200% in 10% steps, default 100%. They are in the lobby panel, and in a match a small SETTINGS button (top left) opens them. With a controller press **□ (X on Xbox)**, then the D-pad: up/down picks, left/right changes; □ again closes (the sticks keep flying meanwhile, and the D-pad's target-lock switch is paused).

**Big texts** (REVERSE ALL, STICKS RESTORED, EJECTED…, +1, SURVIVES) are big pills above the crosshair with an outline, pop in, and always fade out after a couple of seconds; the kill feed does the same.

**Phone as a controller** (no PS/Xbox pad needed; same Wi-Fi as the Mac, needs `npm run party` running): in 3D, tap **📱 USE PHONE AS CONTROLLER** in the lobby (or **📱 PHONE** next to ⚙ SETTINGS during a match) on the iPad or laptop. A panel shows a QR code, a six-character code and the address. Scan the QR with the phone's camera (it opens `http://<Mac address>:3000/pad?code=…` in Safari or Chrome), turn the phone sideways, and the panel closes by itself: the phone is now that player's gamepad. It shows labels for the game: left stick flies, R2 / L2 faster / slower, ✕ shoot (and ready up), ○ dash, △ level, D-pad ◀ ▶ target, VIEW camera, OPTIONS ready / hold for the admin menu. The panel (and the PHONE button) also has **DISCONNECT PHONE**. One phone per cockpit; a second one sees "ALREADY PAIRED". If the iPad page is reloaded the phone reconnects by itself.

In the classic game, pick **CONTROLLERS** on the Pilots step and tap **ADD PHONE CONTROLLER**. Up to six phones can scan the same QR; each phone then **presses ✕ to take a seat** (○ to leave), exactly like a PS/Xbox pad, and plays with ✕ shoot, R1 / L1 turn, ○ dash, L2 / R2 creep / boost in the stick styles, OPTIONS pause. Phones mix with real controllers, keyboard and touch players. A phone that drops out mid-match pauses the game like an unplugged controller. If the game server isn't running (or the page is on https) the panel says: "Phone controllers need `npm run party` running on the Mac, on the same Wi-Fi."

Computer planes: from the admin menu pick **0–5 computer planes** and one level for all of them: **super easy** (target practice: slow, gentle, rare wild shots, never uses pickups, never chases ejected pilots), easy, medium or hard. They take the free seats (6 planes at most), fly around the lobby as harmless practice targets, and play the match like anyone else; one ready player plus a computer plane is enough to start. A player who joins takes a computer plane's seat in the lobby; during a match the computer planes keep theirs.

**Tower City** is the huge map: twice as wide, skyscrapers with lit windows and sky bridges over streets, and a tall open sky above. With 5 or 6 planes (people plus computers) the lobby moves there by itself, and back when the party shrinks; picking another arena yourself sticks.

**Admin controller**: the first player to join (a ♛ by their name; it passes on if they leave) can run the party from their controller. Hold **OPTIONS** half a second (M on a keyboard) for the menu: in the lobby START MATCH, arena, points to win, powerups, computer planes and their level, TARGET LOCK on/off, and REMOVE for each other player; in a match SKIP (the countdown, the end-of-round pause, the scoreboard), NEXT MAP (restarts the round on the next arena, no points for the cut-short round) and RETURN TO LOBBY; after a match REMATCH. Stick or d-pad moves, left/right changes a value, ✕ picks, ○ closes. A quick tap of OPTIONS still un-readies.

Dropped devices: if a device stops reporting (Wi-Fi drop, page asleep, tab closed), its plane stops firing and drifting within half a second, drops out of the round after 10 s (no point for anyone; the seat comes back next round on reconnect), and a match with no players connected returns to the lobby after 30 s.

**Target lock** (on by default; the admin can turn it off): your ship picks the rival nearest your crosshair by itself, and **D-pad left/right** (Z/C on a keyboard) switches to the next rival that way. Hold them in your sights (within ~11°) and corner brackets close in; after about 1.6 s they turn red with LOCKED. Normal shots then bend a little toward the target, but only when you're already within ~6° of where they'll be: a quarter of the miss is taken out with a fresh lock, most of it at full lock. Lasers, mines, missiles and other pickups aim as before. The rival being locked hears beeps that speed up, sees a red ring on you (or a ! at the screen edge toward you) and a TRACKED / LOCKED ON banner, and the screen edge glows red at full lock; turning hard or getting behind cover breaks it. Only rivals in plain sight can be locked, nothing through walls. Computer planes can be locked onto but don't lock.

HUD: a horizon line with pitch lines every 10° (true to the room whichever way you look), an aim circle where your guns point, a small winged marker where you're actually moving, a big speed readout in km/h (full throttle = 1200; dashes and SPEED go past it), the throttle bar, ammo, weapon and powerup chips, the view and △ hints, and a **mini map** in the top corner: the whole room from above, turned so your nose points up, with cover, pickups, and every plane as an arrow (▲ / ▼ when it's well above or below you).

Ships: one detailed fighter for everyone in the player's color: painted hull with panel lines and rivets, see-through canopy with a pilot inside, side intakes, nose and wing guns, antenna with a strobe, V-tail, flaps, nav lights and twin afterburners that grow with the throttle.

Rules are Pilot Hunters: a hit ejects your pilot (an astronaut: R2 swims, L2 brakes, no guns) who must survive until the ship rebuilds; hitting a pilot (or ramming one) scores. Last one flying ends the round, first to the target wins, ties at the target go to sudden death. All thirteen pickups work in 3D (ink splats over rivals' cockpit glass; Reverse flips everyone's stick for 5 seconds, then "STICKS RESTORED"; grabbing another Reverse while it's on restarts the 5 s). Pickups are grabbed from about 1.7 times the old distance (same models and count). Helpers: the corner mini map, arrows at the screen edge toward rivals you can't see, and name tags. Knocked-out players watch the big screen. Arenas: **Hangar** (floating blocks), **Event Horizon** (a black hole pulls everything in; touching the core is out), **Crate Maze** (crates break after two hits and rebuild after 15 s) and **Tower City** (the huge one).

Each device flies its own ship and reports where it is 60 times a second, so first person feels instant; the Mac decides shots, hits, pickups and scores and sends everyone the room 30 times a second. Same Wi-Fi only; the game server listens on port 3001 next to the web server on 3000. Use Chrome or Safari (Firefox hides controllers on plain `http://` addresses). Set iPads' Auto-Lock to a few minutes or Never: the screen can't be kept awake over `http://`.

## Play

The game opens on the logo; tap to start. Setup is three steps, like the original: **Pilots** (touch + keyboard: 1–4, each with a corner of the screen; or controllers, PS or Xbox: one each up to six, optionally with some players on keyboard and touch beside them; everyone types a name and picks a ship), **Arena** (ten maps; five or six pilots always fly Big Bang), **Game mode** (Pilot Hunters, Ship Hunters, Juggernaut or Soccer, plus the flying style: Classic, Both ways, Stick aim or Stick drive), then **House rules**: CPU difficulty, Steroid Pilots, solo ships or crews, an optional chaos twist, game speed (0.5×–2×), points to win (3/5/7), powerups on/off, start with shield, the loser's punishment, and shuffled or fixed spawns. The defaults play like plain Astro Party. Names are saved on the device and appear on the HUD, over each ship, in banners and on the scoreboard (blank names use the player's color).

**Game speed** runs the whole match faster or slower: flight, bullets, reloads, cooldowns, powerup and gate timers all scale. The double-tap dash window stays in real time, so dashing feels the same at any speed. The countdown and scoreboard are unaffected.

**Loser's punishment** (off, 5, 10 or 20 pushups): when a match is won, every player in last place owes that many pushups. PUNISHMENT TIME opens a counter pad per loser: put the iPad on the floor and touch the pad with your nose at the bottom of each pushup (Space/Enter works too; a second tap within 0.35 s is ignored; UNDO fixes a mis-tap). A session tally lists each name's pushups done and still owed. It lives in sessionStorage, so it survives reloads until the tab is closed, and RESET clears it.

Ships (passive traits): **Classic** (balanced, the default), **Tank** (12% slower; armor soaks the first bullet, blade or ram, but not lasers or mine blasts), **Scout** (15% faster, 35% longer weapon cooldowns). A crew flies the ship its steering player picked.

Chaos twists (off by default): **Bounty Hunter** — a random player starts with a gold ship that earns +1 every 4 seconds; wrecking it steals the bounty. **Asteroid Rain** — after 6 seconds the arena border closes in (outside it is deadly) and meteors crash onto warning marks; the last ship flying gets +1. **Lights Out** — the arena goes dark: only headlight cones, shots, blasts, pickups and the ball give off light, with a lightning flash every 11 seconds (skipped with reduced motion).

Matches are played in **rounds**. Every kill scores a point straight away. Eliminated players sit out until the round ends, which happens as soon as one ship (or crew) is left. The camera closes in on the survivor, then a scoreboard shows every ship racing toward the finish flag. The next round starts after a few seconds (or tap to go now), with scores carried over and spawn corners shuffled. The first ship to reach the target on its own wins: the scoreboard puts its ship on the flag with a WINNER badge and offers a rematch. If two or more ships reach the line tied, the next round is **sudden death**: only the tied ships fly (everyone else watches), and the last one flying wins (or whoever pulls ahead on points). No survivor means another sudden death. Rematch keeps all settings.

- **Pilot Hunters** (default, like Astro Party): a hit wrecks your ship and ejects your pilot. As a pilot, MOVE turns and SHOOT thrusts. Anyone who hits your pilot, or rams it with a ship, scores the point and knocks you out of the round. Survive six seconds and your ship rebuilds where you are (or at the nearest spot a ship fits, if you're squeezed against a wall or between crates). A pilot drops any unused weapon as a pickup. With **Steroid Pilots** on, pilots fly faster than any ship (290 vs 230) and get up to speed much quicker.
- **Ship Hunters**: one hit wrecks a ship, scores, and knocks that player out of the round.
- **Juggernaut**: one-hit rules, but whoever is in last place starts each round as the Juggernaut — 40% bigger, 15% slower, triple guns, and three armor plates that soak bullets, blades and rams (lasers, mine blasts and shattering still kill it). Wrecking it scores +2 and makes you the new Juggernaut; if the arena gets it, a random survivor takes over.
- **Space Soccer**: P1/P3 (left corners) vs P2/P4 (right corners), or crew vs crew, always in the **Stadium**. Ram, shoot, missile, laser or blast the ball into the other goal; a goal scores for the whole team and ends the round. Nobody is eliminated: a hit knocks a ship out for 2.5 seconds while its untouchable pilot rebuilds, and teammates can't hurt each other. The camera always shows the whole pitch. First team to the target wins.
- **Crews** (3–4 players): teammates share one ship. P1 steers and P2 shoots Team Lime; P3 steers and P4 shoots Team Coral (with three players, P3 flies solo). Each crew member gets one big button, and either of their keys works their role.

Every player has two buttons in their corner of the screen: **SHOOT on the left, MOVE on the right**. Ships always fly forward. With **one-way steering** (the default), hold MOVE to turn clockwise. With **both-ways steering**, MOVE splits in two: hold the left half to turn left and the right half to turn right (a thumb can slide between them). **Double-tap to dash**: the ship snaps 90° toward that side and bursts off in that direction (25% stronger than the original: 600 units/s for 0.13 s, so it covers 25% more ground). There is no cooldown: every fresh double tap dashes. You carry **three rounds** that reload one every 0.75 seconds, shown as pips under your ship and on your SHOOT button.

The camera follows the fight: it zooms in when ships bunch up and pulls out as they spread, never past the arena edge (Wraparound always shows the whole arena). Arrows at the screen edge point to off-screen pickups. With reduced motion enabled, the whole arena stays in view.

| Player | Shoot | Turn left | Turn right |
| --- | --- | --- | --- |
| P1 · Lime | Q | W | E |
| P2 · Coral | U | I | O |
| P3 · Lilac | A | S | D |
| P4 · Sky | J | K | L |

With one-way steering both turn keys turn right. Double-tap a turn key to dash.

### Flying styles (Game mode step)

- **Classic**: ships always fly forward; MOVE (and L1/R1) only turns right.
- **Both ways**: MOVE splits into a left half and a right half; L1 turns left, R1 right.
- **Stick aim** (controllers): point the left stick and the ship turns to face it, at full speed. **○ dashes** toward the stick (straight ahead if it's centred). L1/R1 (LB/RB) still turn.
- **Stick drive** (controllers): the left stick sets direction and speed; let go and the ship stops. **R2 boosts** (1.8×) on a fuel meter that empties in 2 s and refills in 3 s (shown under the ship; once empty, it must refill to a quarter), **L2** slows to 45% for close control, ○ dashes toward the stick.

In the stick styles, touch, keyboard and CPU players fly as Both ways.

### Computer pilots

On the Pilots step, the **CPU** picker (0–5) adds computer pilots after the humans, up to six ships in all, with touch or controllers. With CPUs you can also play alone (1 player). One **CPU difficulty** in House rules sets all bots: **Easy** (slow reactions, sloppy aim, ignores pickups), **Medium** (decent aim, grabs pickups, hunts ejected pilots, routes around cover), **Hard** (quick, leads its shots, dodges bullets with dashes) and **Insane** (near-perfect aim and reflexes). Bots follow the steering rule like everyone else, have no buttons on screen, never owe pushups, and are named CPU plus their color. Crews are humans only.

### PS4 / PS5 and Xbox controllers

Pair the controllers with the iPad or Mac in Bluetooth settings (Xbox pads work the same: the browser's standard mapping puts A, B, LB, RB, LT, RT, View and Menu on the same slots as ✕, ○, L1, R1, L2, R2, Share and OPTIONS, and the game recognises an Xbox pad by its id). On the Pilots step pick **CONTROLLERS**, then each player presses **✕ / A** to take the next seat (**○ / B** leaves); up to six can join (P5 Rose and P6 Azure only play this way). Setup text and each player's seat name the buttons of that controller: ✕ ○ R1 L1 R2 L2 OPTIONS on PlayStation, A B RB LB RT LT MENU on Xbox (both kinds until the first pad joins). In a match **✕ / A shoots, R1 / RB turns right, L1 / LB turns left** (both turn right with the Classic style), double-tap to dash, and **OPTIONS / MENU** pauses, resumes and presses the scoreboard's main button (View also pauses on an Xbox pad). A controller that disconnects mid-match pauses the game. Five or six pilots always play on Big Bang, the large arena. (Chrome lets a page see at most four controllers; Safari has no such limit.)

**Controllers and keyboard together**: in CONTROLLERS mode the **KEYS** picker (0–4) puts that many players on keyboard and touch beside the controllers. They take the first seats (P1 = Q/W/E and the top-left corner, P2 = U/I/O, P3 = A/S/D, P4 = J/K/L), and controllers fill the seats after them in the order they joined, so 2 controllers + 2 keyboard players, 1 + 4, or 6 controllers + 0 all work. Each seat is shown on the Pilots step (slots and a tag on each ship card: TOUCH + KEYS Q W E, XBOX CONTROLLER, PS CONTROLLER). In the match, touch seats keep their corner buttons, keys fly only the keyboard seats (a controller's seat ignores its own keys), and controllers fly only their own ship. Controllers-only matches look as before (no corner buttons).

On iPad, multiple fingers can hold separate buttons simultaneously. Use Esc or the pause button to pause. Switching apps, hiding the page, losing browser focus, or rotating to portrait pauses the match. Resume is always explicit. Keyboard hardware may limit simultaneous keys (key rollover); the touch controls track each pointer independently.

### Pickups

The original Astro Party powerups, plus Speed, Teleport, Homing missile, Glue and Ink. Each has a shaded pixel-art icon, the same on the map, the buttons and the help screen. Fly through a pickup to collect it: you grab it from about 1.7× the old distance (36 units past your hull, was 21), so near misses count; the art is the same size. Three different pickups are on the map at the start; a new one appears every four seconds while fewer than three remain. Uncollected pickups blink, then vanish after 24 seconds. Everything you hold is lost when your ship is destroyed.

Weapons replace your next SHOOT (a new weapon replaces the old one):

- **Laser**: fires the instant you press SHOOT — a 0.2 s beam from your nose to the arena edge, straight through walls (black holes bend it). It kills in one go: shields, armor and pilots don't help. Turning or dashing sweeps it.
- **Proximity mine**: dropped behind you. Arms after 0.6 s; when an enemy flies within range (or anyone shoots it) it beeps and blows 0.45 s later. The blast kills in one go (no pilot, shields don't help), can catch you too, sets off other mines, and cannot pass through walls. Closing gates crush mines; unused mines fizzle after 30 s.
- **Homing missile** (three): launches fast, accelerates to 640, leads the nearest rival and turns sharply, but a tight turn, a dash or cover can still shake it. It bursts on a ship, wall or the arena edge (or when shot down, or after 4.5 seconds) in an 80-unit blast that hits every rival in range like a bullet would. The blast never hurts the shooter.
- **Glue**: throws a white blob straight ahead with your ship's own speed. At cruising speed it splats just in front of you; dash first (or have Speed) to throw it much further. It also splats on a wall or a rival. The puddle (radius 80) lasts 8 seconds, and any rival (ship or pilot) inside it moves at 20% of its speed; your own glue never slows you.
- **Scatter shot**: 24 pellets in a ring.
- **Auto-turret**: six shots from a turret that aims at the nearest enemy in sight.

Gear applies on pickup and stacks:

- **Jouster**: blades on both sides destroy any ship they touch (even through a shield); each blade breaks after one kill. Comes with a three-second boost.
- **Side cannons**: every normal shot fires three bullets for one round.
- **Shield**: a forcefield that absorbs one hit (then a second of protection) and fades after 3 seconds. A shielded ship wears a thick blue band around its hull, blinking in the last second.
- **Teleport**: instantly swap places with a random rival still in the round (ship or pilot). Both get half a second of protection, and a banner says who swapped with whom. A pilot squeezed somewhere a ship won't fit is skipped.
- **Ink**: splats ink over every rival's spot for 4 seconds, hiding that part of the arena from everyone.
- **Reverse All**: every ship turns left instead of right (and dashes left) for **5 seconds**, then steering flips back by itself. A banner announces REVERSE ALL and, when it wears off, STEERING RESTORED, and the status pill counts down. Grabbing another Reverse while it is active restarts the 5 seconds (it does not flip back early).
- **Speed**: 60% faster for six seconds.

### Maps

- **01 · Switchyard**: shifting central gates, new routes every ten seconds.
- **02 · Crossfire**: four L-shaped bunkers with long crossing lanes; gates alternate every twelve seconds.
- **03 · Orbit**: a solid core inside a broken outer ring; ring openings change every nine seconds.
- **04 · Event Horizon**: a black hole pulls ships and pilots in and bends every bullet and laser. Touch the core and you're gone (no point for anyone).
- **05 · Wraparound**: no outer walls. Ships, pilots and bullets leave one edge and come back on the other.
- **06 · Crate Maze**: a maze of crates. Bullets crack them in two hits; lasers, blasts and jouster blades smash them. Broken crates rebuild after 15 seconds once the spot is clear.
- **07 · Turnstile**: two spinning bars shove ships and stop bullets; pinball bumpers fling ships and bounce bullets.
- **08 · Warp Zone**: two pairs of portals drift around the arena. Fly (or shoot) into one and come out of its twin with the same speed.
- **09 · Laser Grid**: two sets of security beams take turns switching on every 4 seconds, flickering first. Live beams destroy anything that touches them and stop bullets.
- **10 · Big Bang**: half as big again (1800×1080) for five or six pilots, with four bunkers, two pillars and a gated core; up to five pickups at once. Picked automatically with 5+ pilots, and open to smaller games too.

Gate changes have a two-second amber warning and wait while a ship is in the closing footprint. Spawn points and pickup spots stay clear of every gate layout and hazard. Ships start each round with 1.4 seconds of protection; firing ends it.

## Structure

3D mode:
- `src/game3d/bots.ts`: computer planes (run on the Mac): goal picking, plane-like steering with banking, avoiding cover/glass/black hole, firing rules and the four levels (`BOT_SKILL_3D`).
- `src/game3d/`: shared by the Mac and the devices. `vec.ts` (vectors, quaternions, boxes), `maps.ts` (the three rooms), `flight.ts` (free flight, collisions, black hole pull; runs on each device), `sim.ts` (the Mac's rules: shots, every weapon and pickup, hits, pilots, crates, rounds), `party.ts` (seats, lobby, match flow, sudden death; socket-free so tests drive it), `protocol.ts` (messages and the snapshot format), `config.ts` (tuning).
- `src/server3d/main.ts`: the WebSocket game server (`npm run server3d`; `npm run party` starts it too).
- Gamepads: every game reads pads through `listGamepads()` in `src/game3d/gamepadList.ts` (real pads plus phones, nothing patches `navigator`), judges buttons with `isDown` / `analog`, and `PadPicker` chooses the pad in use. `src/components/PadTester.tsx` is the on-screen controller tester (lobby: CONTROLLER TEST; classic controllers screen: TEST CONTROLLERS).
- Phone controllers: `src/game3d/padLink.ts` (room codes, the state a phone sends, the virtual Gamepad, addresses for the QR, rate limit, room book; shared by server and browser), the relay in `src/server3d/main.ts` (roles `padhost` and `pad`), `src/components/remotePads.ts` (host side: phones registered as pad sources; phone side: `PhoneLink`), `src/components/PhonePanel.tsx` (`usePhones` and the QR panel), `src/components/PhonePad.tsx` + `padInput.ts` (the `/pad` page and its multi-touch state), styles in `phone-pad.css` and `phone-panel.css`.
- `src/components3d/`: `adminMenu.ts` (the admin's menu items), `Cockpit.tsx` (a player's page, `/3d`), `BigScreen.tsx` (`/3d/screen`), `scene.ts` (three.js room, ships, effects, cameras), `models.ts` (ships, astronauts, pickups, props, textures, all built in code), `effects3d.ts` (particles, shockwaves, debris), `hud.ts` (radar, name tags, edge arrows), `controls.ts` (controller and keyboard), `net.ts` (connection and reconnect).

Classic mode:

- `src/game/input.ts`: independent keyboard, touch and controller sources, and `inputPlan` (who flies each seat: keyboard / touch seats first, then controllers).
- `src/game/gamepads.ts`: PS4/PS5 and Xbox controllers through the Gamepad API (standard mapping ✕/A, ○/B, L1/LB, R1/RB, OPTIONS/MENU, View), `padKind` and the per-kind button names.
- `src/game/glue.ts`: glue blobs and puddles.
- `src/game/bots.ts`: computer pilots (`Bot.think` returns a ship's buttons each frame) and the four difficulty levels.
- `src/game/art.ts`: the 12×12 pixel art for every powerup.
- `src/game/ships.ts`: automatic forward flight, steering, 90° double-tap dash, ammo reload, pilots, ramming, collisions.
- `src/game/hazards.ts`: black holes, bumpers, spinning bars, portals, and security beams.
- `src/game/chaos.ts`: Bounty Hunter and Asteroid Rain (Lights Out is drawn in `render.ts`).
- `src/game/modes.ts`: Juggernaut crowning and handoff; Space Soccer teams, ball physics and goals.
- `src/game/crews.ts`: which ship and role each player controls.
- `src/game/weapons.ts`: bullets, side cannons, laser, mines, missiles and their blast, scatter, turret, and jouster blades.
- `src/game/camera.ts`: follow-the-action zoom that frames every ship.
- `src/game/powerups.ts`: the thirteen pickups (including Teleport swaps, Glue and Ink), spawning, collection, and status labels.
- `src/game/punishment.ts`: who loses a match, and the session pushup tally.
- `src/game/scoring.ts`: hits, shields, pilot ejection, kills, and match completion.
- `src/game/projectiles.ts`: swept bullet collision and impact ordering.
- `src/game/arena.ts`: ten map definitions (and the Stadium), map sizes, crates, portal paths, beam cycles, timed gates.
- `src/game/engine.ts`: round setup, fixed-step simulation, round end, match winner and sudden death (`matchResult`).
- `src/game/render.ts`: pixel ships, maps, pickups, weapon effects and animations, screen-space labels and banners.
- `src/game/audio.ts`: short synthesized effects, unlocked by a user gesture.
- `src/components/Game.tsx`: screen flow, game clock, pause lifecycle, score HUD.
- `src/components/TouchControls.tsx`: captured multi-pointer SHOOT/MOVE controls and powerup status.
- `src/components/appShell.ts`: home-screen app behavior — full screen, wake lock, back-swipe guard, audio session, service worker registration.
- `src/app/manifest.ts`, `src/app/ipad-screens.ts`, `public/sw.js`: web app manifest, iPad launch screens, offline cache. `scripts/make-app-assets.mjs` regenerates the icons and launch screens (`node --import tsx scripts/make-app-assets.mjs`).

### Controller tester
Stuck on an iPad with a controller that "half works"? In the 3D lobby tap **CONTROLLER TEST** (classic: pilots screen, **TEST CONTROLLERS**). It lists every pad the browser sees (id, mapping, button and axis count; phones too, with how long ago their last message came), lights each button index while pressed with its value and the game's name for it (✕ / A…), and shows each axis as a bar. A button that never lights, or shows `none`, is not reported by that browser.

## Checks

```sh
npm run typecheck
npm test
npm run build
```

`tests/game3d.test.ts` (28 tests, including computer planes on every map and level, harder beating easier, super easy staying gentle, CPU seats, Tower City auto-pick, the admin's skip / next map / lobby, and a whole CPU match) covers the 3D rooms, flight, walls and the black hole, bullets and pilots, crates, forcefields and lasers, every pickup, missiles and mines, the practice lobby, warp stamps, seats and reconnects, a whole match with rematch, and sudden death. `tests/server3d.test.ts` runs the real game server on a private port and sends it a broken frame, repeated hellos, big-screen control attempts and an oversized message. `node scripts/check-3d.mjs` (with the web server and `npm run server3d` running) joins a big screen and two players with stubbed controllers; the admin sets up, starts and ends the match from the controller (`scripts/admin-pad.mjs`); `ASTRO_BASE_URL` points it at another port and `ASTRO_WS` at another game server (use one nobody is playing on). `node scripts/check-3d-admin.mjs` checks computer planes and the admin controller the same way, and `node --import tsx scripts/check-3d-lock.mjs` parks a scripted plane in front of a browser player to check both locks fill, the D-pad pick and draining.

The 103 classic simulation tests cover controls and input (including controllers mixed with keyboard seats and Xbox pad recognition), flight, one-way and both-ways steering, the 90° dash (25% stronger), pickup reach, ammo, every pickup and weapon (including instant one-hit lasers, mines, teleport swaps, homing missiles and their blast, glue throws and puddles, and ink), stick aim and stick drive (speed from the stick, boost fuel, close control, ○ dash), Steroid Pilots, pilots rebuilding next to walls, sudden death, bots finishing matches at every difficulty and harder bots beating easier ones, Juggernaut, Space Soccer (teams, goals, knockouts, a full match), Lights Out, timed shields, game speed, player names, the loser's pushups, Reverse All (5 s, restart on a second pickup), Pilot Hunters, crews, ship classes, every hazard (black holes bending lasers, portals, security beams, bumpers, spinners, wrapping, crates), both chaos modes, the camera, gate safety, map clearance, rounds, match wins and overtime, house rules, a complete multi-round four-player match on each of the ten maps in both modes, and a six-player match on Big Bang in both modes.

`tests/pad.test.ts` (7 tests: room codes, the phone state and its validation, the virtual gamepad and both games recognising it, QR addresses, rate limit, room book, finger tracking) and 2 relay tests in `tests/server3d.test.ts` (pairing, forwarding and bad data, the 90/s limit, wrong codes, host gone, kick, takeover, six classic phones, no party powers).

Phone controllers in the browser: `ASTRO_BASE_URL=http://127.0.0.1:3010 ASTRO_WS=3011 node scripts/check-phone-pad.mjs` (a phone-sized Chrome with real multi-touch against a private game server): 3D pairing, ✕ ready, R2 throttle, stick flight, VIEW, second phone refused, wrong code, portrait, host reload, disconnect; classic with two phones taking seats and flying their own ships, a phone drop pausing, and the "needs `npm run party`" message.

Same flow with Safari's engine on the iPad: `PLAYWRIGHT_BROWSERS_PATH=/private/tmp/astro-party-browsers ASTRO_BASE_URL=http://127.0.0.1:3010 ASTRO_WS=3011 node scripts/check-phone-pad-webkit.mjs` (WebKit iPad host with a WebKit iPhone, with a stuck real DS4 present, and a Chrome Android phone; plane responds, controller tester shows the phone).

Browser checks (system Chrome through Playwright, against a running server): `node scripts/browser-check.mjs` covers setup, touch, keyboard, pausing and the round flow; `node scripts/features-check.mjs` covers STICK DRIVE with stubbed controllers (a centred stick parks the ship, pushing it moves), a one-human, three-CPU match, PS controllers (with a stubbed Gamepad API: six join, Big Bang, OPTIONS pause), Xbox pads (Xbox button names, View / Menu pause), a mixed match (two keyboard + touch players and two Xbox pads: every ship answers only its own input), Reverse All wearing off after 5 s, the split MOVE button and the match-winner screen. Point either at another port with `ASTRO_BASE_URL`.

For the Safari-engine check, install Playwright WebKit (`npx playwright install webkit`), then run `node scripts/webkit-check.mjs`. If using a custom `PLAYWRIGHT_BROWSERS_PATH`, provide the same value when installing and running. Both browser scripts accept `ASTRO_BASE_URL` to point at another local port. Fonts are bundled locally and do not require a third-party font service.

An iPad-sized browser check does not replace hands-on testing in physical iPad Safari. Touch behavior, audio, and performance on real hardware remain to be confirmed there.

iPad layout matrix (WebKit, 8 iPad sizes, each as a Safari tab and a home-screen app — menus fit, buttons on screen, corner controls never overlap): `PLAYWRIGHT_BROWSERS_PATH=/private/tmp/astro-party-browsers node scripts/ipad-check.mjs`. Home-screen app check against a production build on port 3005 (manifest, icons, launch screens, service worker, offline reload, classic still offline after visiting 3D): `ASTRO_BASE_URL=http://localhost:3005 node scripts/pwa-check.mjs`.
