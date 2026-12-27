# ACE Senseless: spec for the threads building it

ACE Senseless is ACE's own 3-player co-op escape game. One player can't see, one can't hear, one can't talk, and
they have to get each other out of a sealed facility (the Quiet Works) level by level. Everything here is ours:
name, story, levels, art, sounds. Do not copy any existing game's name, levels, art or text.

- Game id: `senseless`. Folder: `party/senseless/`. Server rules: `server/games/senseless.py`.
- Shared branch: `claude/project-thread-d6crqj` on ACE-Mario/games.aceclan.lol. Base your branch on it and merge
  it in again when it moves; the lead thread merges the finished work into one PR.
- Who owns what (only edit your own files; ask the lead thread for an engine change):
  - Lead thread: everything in `party/senseless/` except `levels/` and `signals/`, plus `server/games/senseless.py`.
  - Levels thread: `party/senseless/levels/*.json` (and `levels/index.json` order).
  - Hand signals thread: `party/senseless/signals/` (`signals.js`, `signals.css`, `gestures.js`, anything else in there).

## 1. Roles and the senses rule

| Role id | Sees | Hears | Talks | Notes |
| --- | --- | --- | --- | --- |
| `blind` | no (echo view only) | yes, 3D positional | yes | Screen is black. Pressing **Space** (or the clap button) sends out an echo that briefly lights the edges of nearby walls/things in a sonar ring. Other people's footsteps and sounds give small echoes too. |
| `deaf` | yes | no | yes | Every game sound and every voice is cut on their machine. Sounds they would have heard show as ripples in the world and a caption strip ("door grinding, left"). People who are talking get a talking ring, nothing more. |
| `mute` | yes | yes | no | Their mic is never opened. They use hand signals, pings, knocks and taps. |

The rule every part follows: **a client only ever receives what its player can perceive.** The server strips it, not
just the page. So:

- Anything with `"sense": "see"` (sign text, colours, symbols, lights, gesture visuals) is never sent to `blind`.
- Anything with `"sense": "hear"` (chime notes, sound clues, knocks, voice) is never sent to `deaf`. The deaf player
  still gets that *something* made a noise and where (`{"ripple": [x, y, z]}`), never what it was.
- `"sense": "both"` (default for most things) goes to everyone, each getting their own half.
- `"sense": "feel"` (a tap) goes only to the one player it's aimed at, and only if the sender is within 2.5 m.
- No typed chat in a game, for anyone (it would let the blind/deaf around the rules). Names, room and lobby UI are
  normal before the game starts.

Voice is proximity WebRTC (same set-up as the Hangout's `hangout/voice.js`): fades out by 16 m, muffled through
walls, glass blocks it fully, railings don't. `mute` never opens a mic (their connections are receive-only) and every other client also drops audio
from the mute seat, so a modified page still isn't heard. `deaf` never plays any received audio.

## 2. Level format (`levels/<id>.json`)

Levels are a grid. One cell = 2 m. Cell (col, row) is centred at world `x = col*2 + 1`, `z = row*2 + 1`; y is up,
floor at y = 0, walls 3 m tall. Row 0 is the top line of `map` (north, -z).

```json
{
  "id": "l1-intake",
  "name": "Intake",
  "chapter": 1,
  "intro": "Two lines a sighted player reads on the level card (the blind player hears them read out by the narrator voice).",
  "palette": "works",
  "map": [
    "##########",
    "#B..D..M.#",
    "#........#",
    "####d#####",
    "#...a..._#",
    "#....E...#",
    "##########"
  ],
  "legend": { "d": { "door": "gate1" }, "a": { "thing": "plate1" } },
  "things": [
    { "id": "plate1", "type": "plate", "at": [4, 4] },
    { "id": "gate1", "type": "door", "at": [4, 3], "when": "plate1" }
  ],
  "checkpoints": [ { "id": "cp1", "at": [[1,1],[4,1],[7,1]] } ],
  "walkthrough": [ ]
}
```

### Map characters (built in)

| Char | Cell |
| --- | --- |
| `#` | wall (solid, 3 m) |
| `.` | floor |
| ` ` (space) or `x` | pit / void: falling in sends you back to your last checkpoint |
| `~` | shallow water: walkable, slow, loud splashing steps (blind hears where people are) |
| `=` | grating: walkable, clanks underfoot |
| `B` `D` `M` | spawn of blind / deaf / mute (floor) |
| `E` | exit pad (floor). Level is done when all three players stand on `E` cells at once |
| `_` | low wall / railing (blocks walking, not sight or sound) |
| `w` | glass wall (blocks walking and voice, not sight) |
| any other char | a floor cell with whatever `legend` says (a door, a thing). Undeclared letters are floor |

Every `things[].at` is `[col, row]` (centre of that cell), or `[col, row, "n"|"s"|"e"|"w"]` to sit against that wall
side of the cell (signs, buttons, speakers). Optional `"y"` height in metres for wall things (default 1.5).

### Thing types

Every thing has `id` (unique in the level), `type`, `at`. State is a boolean called "on" (pressed, open, lit,
solved). Logic expressions (`when`) use thing ids with `&` `|` `!` and brackets: `"plate1 & (lever2 | !lever3)"`.

| type | What it is | Extra fields |
| --- | --- | --- |
| `door` | Wall-filling door on that cell. Solid when off. Open when `when` is true | `when`, `stay` (true: once open stays open), `sense` (default both: grinding sound + visible) |
| `bridge` | Floor that appears over a pit cell (`cells`: list of [c,r]) while `when` is true | `when`, `cells` |
| `plate` | Pressure plate. On while any player (or `crate`) stands on it | `need`: number of players at once (default 1), `role`: only this role counts |
| `button` | Press it (E / tap) when within 1.6 m. On for `hold` seconds (default: stays on) | `hold` |
| `lever` | Toggle | `start` (true/false) |
| `keypad` | Pad of symbols. On once the right code is entered. A wrong code buzzes and clears. Press E at it to open the pad panel: pads numbered 1-6 left to right (keys 1-6 or taps), each plays its symbol's tone; the sighted also see the symbol light up. So the blind can use keypads by ear | `code`, `symbols` (see Codes) |
| `dial` | Turnable knob with N positions. Each turn makes a tick, then a beat later plays the new position's tone (digits: that many clicks), so the blind can hear what it's on. Starts at position 0 (the set's first symbol) unless `startPos`. On when at `target` | `symbols` (default digits), `positions` (default: size of the set), `target`: a number (0-based position), a code ref, or `"random"` (then signs/speakers can show/play it as `"code:<dialId>"`) |
| `sign` | Wall text/picture. Sight only. Hangs on the given wall side facing into the cell, readable from that side, sized to read from about 8 m | `text`, `icon`, `show` (code ref), `symbol` (one symbol name drawn under the text, like a keypad pad: `"star"`, `"red"`, `"3"`) |
| `light` | A lamp. Sight only. `when` makes it light up; `color` | `when`, `color` |
| `speaker` | Sound source. Hearing only. Plays `sound` (looped, positional) while `when` is true, or `play` (code ref) as tones every `every` s (default 6). Fades to silence at `range` m (default 10). Solid walls between muffle it to about a quarter volume, glass to half, railings not at all | `sound`, `play`, `every`, `when`, `volume`, `range` |
| `beam` | Laser fence filling one cell. While `when` is true (default always), walking into the cell sends you back to your checkpoint. Has a hum (hear) and a red glow (see). `side` "ns" or "ew" = which way the fence lines run (looks only). `"sense": "see"` = silent wire (glow only, never sent to the blind); `"sense": "hear"` = humming wire (no posts or glow at all, only the hum; never sent to the deaf) | `when`, `side`, `sense` |
| `dark` | Darkness over `cells` (default its own cell). "On" means lit: while `when` is false (or there is no `when`), the lamps over those cells are out and a sighted player standing in them sees about 1.5 m. The blind are unaffected, so in a blackout they lead. Makes a clunk + "lights on/off" for everyone when it changes | `cells`, `when` |
| `crate` | Pushable box (one cell). Can hold plates down | |
| `exit` | (optional, same as `E`) | |
| `note` | A narrator line triggered when someone first enters the cell. `sense` chooses who gets it (see = a text card, hear = spoken by the browser's speech voice) | `text`, `sense`, `role` |
| `zone` | Invisible trigger cells (`cells`) that turn on while someone is inside | `cells`, `role` |

`sense` can be set on any thing to override who perceives it (e.g. a `light` that also clicks: `"sense": "both"`).
Any thing may also carry `"label"`: the short name shown in captions and the deaf caption strip ("Gate", "Big valve").

### Codes (the split-information puzzles)

A keypad/dial `code` is either fixed (`["moon","wave","star"]`) or random per run: `"random:4"` (4 symbols from its
`symbols` set, the server picks them when the level starts so a replay needs talking again).

Symbol sets (`symbols`, default `shapes`):
- `shapes`: circle, triangle, square, star, moon, wave. Each also has its own tone (C D E G A C' on a soft bell) so a
  code can be *played* for the ears or *shown* for the eyes.
- `colors`: red, yellow, green, blue, white, purple (sight only to tell apart; each also has a tone).
- `digits`: 1-9 (shown as numbers, played as that many clicks).

Code refs, used by `sign.show`, `speaker.play` and `dial.target`: `"code:<keypadId or random dialId>"` (the whole code),
`"code:<keypadId>:<n>"` (only symbol n, 0-based). A sign showing a code only reaches eyes; a speaker playing it only
reaches ears. Keypad buttons themselves make their symbol's tone when pressed (so the blind can match tones to pads by
ear, and the deaf can see which pad lit).

### Checkpoints

`checkpoints[]`: `{ "id", "at": [[c,r] x3] (one spot each for blind, deaf, mute), "cells": [[c,r], ...] }`. When any
player enters a checkpoint's `cells` (default: the `at` cells) it becomes the team's checkpoint. Falling, beams and
the Restart button send a player to their role's spot of the current checkpoint. Spawn cells are checkpoint 0.

### Walkthrough (needed: the bot test plays every level with it)

`walkthrough` is the solution as steps the server-side test bots run (`server/playtest/senseless_bots.py`). Steps run
in order; each waits until it can happen (time-out 60 s of game time = test fails).

```json
[
  { "who": "blind", "go": [4, 4] },
  { "who": "deaf", "press": "button1" },
  { "who": "mute", "code": "keypad1" },
  { "who": "mute", "set": "dial1" },
  { "who": "deaf", "push": "crate1", "to": [3, 6] },
  { "wait": "gate1" },
  { "all": "exit" }
]
```

`go` walks there by the shortest floor path (doors must be open). `press`/`lever` uses a thing. `code` enters the
right code (the bot cheats and reads it, it's a test). `set` turns a dial to its target. `wait` waits for a thing to
be on. `all: "exit"` sends all three to the exit pad. Steps for different players may be written as
`{ "together": [step, step] }` to run at once (two people standing on plates).

`levels/index.json`: `{ "levels": ["l0-tutorial", "l1-intake", ...] }`, in play order.

Check a level: `python -I server/playtest/senseless_bots.py --level l1-intake` (map/legend/logic check, then the
walkthrough), `--all` for every level in the index.

## 3. Hand signals API (`signals/`)

The engine loads `signals/signals.js` as an ES module and `signals/signals.css`. If either is missing the game still
runs. The module exports `Signals`:

```js
Signals.init({
  THREE,            // the three.js module (shared/vendor/three-ace.min.js)
  scene, camera,    // the game's scene and camera
  canvas,           // the WebGL canvas (for picking a world point: Signals can use raycast() below)
  hud,              // a <div> over the canvas for your own UI (wheel, flashes, edge pings)
  myId, myRole,     // "blind" | "deaf" | "mute"
  send(msg),        // send a message to the server (see below)
  players(),        // -> [{ id, name, role, x, y, z, yaw, me: bool }]
  rig(id),          // -> { group, bones: { root, torso, head, "arm-left", "arm-right", "leg-left", "leg-right" }, rest } or null
  raycast(ndcX, ndcY), // -> { point: {x,y,z}, thing: id|null } where the screen point hits the world, or null
  sound(name, at, opts), // play an engine sound (section 4). Does nothing for the deaf player (they get a ripple instead)
  ripple(at, label),     // draw a sound ripple + caption (what the deaf see). The engine calls it for you on sound()
  keys,             // { held: Set of KeyboardEvent.code } so your wheel doesn't fight movement
});
Signals.receive(msg);   // a signal message from another player, already filtered for my role
Signals.update(dt);     // every frame, AFTER avatars are animated and BEFORE render: change bone quaternions here
Signals.blocking();     // -> true while your wheel is open (the engine stops mouse-look / movement keys)
```

Avatars are the Hangout's Kenney characters (`hangout/avatar.js`): bones `root, torso, head, arm-left, arm-right,
leg-left, leg-right`, rest pose in `rig.rest`. The mixer runs first each frame, so in `update()` multiply onto the
bone quaternion (like `avatar.js` emotes do). The game's own key bindings: WASD/arrows move, mouse look, Shift walk
quietly, Space = clap (everyone; nobody jumps. The blind see an echo from every clap, and everyone who can hear hears it, so a clap is also a signal), E = use, R = restart at checkpoint, Tab = map of who's where (not
for blind), V push-to-talk toggle. Free for signals: **Q** (wheel), **F** (ping), **G** (tap/nudge), **1-9** (quick
signals), **mouse 3/4**, and on phones a signals button in `hud`.

### Messages

Client to server: `send({ t: "sig", kind, ... })` where `kind` is `gesture` | `ping` | `mark` | `tap` | `knock`.
A message carries what each sense gets, and the server forwards each receiver only their part:

```js
{ t: "sig", kind: "gesture", g: "point", at: [x, y, z],        // what it is
  see:  { ... },     // visual part: stripped for blind
  hear: { ... },     // sound part: stripped for deaf (they get hear: { ripple: [x,y,z] } instead)
  feel: { to: "<playerId>", ... } }   // touch part: only to that player, only within 2.5 m of the sender
```

Limits: whole message under 1500 bytes, at most 8 per second per player (more are dropped). The server adds
`from` (sender id) and `role` (sender's role). `at` must be within 40 m of the sender. Receivers get
`{ t: "sig", kind, g, at, from, role, see?, hear?, feel? }`, without the parts they can't perceive; if nothing is left
for someone, they get nothing. The blind player's own `see` parts are never sent back to them either.

The engine itself handles echo/clap (`kind` isn't needed for that: it's `t: "clap"`).

## 4. Sounds and art hooks

Sounds are played by `sounds.js`: recorded CC0 clips (`audio/sprite.ogg`, `audio/loops/`) plus Web Audio-made music, tones and ambience; see `audio/README.md` for the full list (new: snap, stomp, nudge, lead, water_lap, computer, pump, bridge; alarm loops). Play one with
`sound(name, at, opts)`: `at` is `[x, y, z]` (positional) or null (2D). Names the engine has:

`step`, `step_water`, `step_grate`, `clap`, `echo`, `door_open`, `door_close`, `plate_on`, `plate_off`, `button`,
`lever`, `dial_tick`, `keypad_ok`, `keypad_bad`, `tone:<symbol>` (circle, triangle, square, star, moon, wave, red,
yellow, green, blue, white, purple, 1-9), `beam_hum` (loop), `zap`, `fall`, `checkpoint`, `exit_hum` (loop),
`level_done`, `knock`, `tap`, `ping`, `hum_machine` (loop), `drip` (loop), `wind` (loop), `alarm`.

Add a sound: `import { SOUNDS } from "../sounds.js"; SOUNDS.myname = (ctx, out, opts) => { ...; return stopFn|null; }`
where `out` is the node to connect to (already panned and placed). Keep them short and warm, no harsh sawtooths.

Art: everything is built from code in `world.js` (no downloaded models except the Hangout's Kenney characters).
`palette` in a level picks the look: `works` (warm concrete + amber work lights), `vault` (cold blue steel),
`garden` (overgrown glasshouse, green), `deep` (dark flooded tunnels). Wall signs draw on canvas textures.

## 5. Server room (for reference)

- SeatedGame (`server/games/base.py`): lobby with seats, exactly 3 players (a leader can start a Practice run with
  1-2 players, where the missing roles' things still work but nobody plays them).
- Lobby: each player picks a role or "Any"; Start fills "Any" at random. Leader can swap roles.
- During play the server keeps: positions (from `mv` live messages, 15 a second), every thing's state, checkpoint,
  level index, deaths, time. Plates/zones/beams/pits/exit are worked out on the server from positions.
- Actions (`room.action`): `use` {id} (button/lever/keypad pad {sym}/dial {dir}), `restart`, `ready` (between
  levels), leader: `skip_level`, `goto_level` {i}.
- Live messages: `mv` (position), `rtc` (WebRTC set-up, one player only), `sig` (section 3), `clap`.
- What each player is sent is filtered by role exactly as section 1 says (`view()` and the live relay).
