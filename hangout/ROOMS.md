# Adding a room to ACE Hangout

Every space in the Hangout (the Lounge, the Arcade, the Trophy Room) is a **room module**: one JavaScript file in
`hangout/rooms/` that builds its own 3D space. A new room (a casino, a cinema, a rooftop) is a new file plus one
line in `rooms/rooms.json`. You never need to touch `main.js` or `kit.js`.

## 1. Make the file

`hangout/rooms/casino.js`:

```js
export default {
  id: "casino",              // same as the file name and the rooms.json id: a-z, 0-9 and dashes
  name: "Casino",
  async build(kit, data) {   // may be async (e.g. to wait for a glTF model). data: see "Rooms from data" below
    const { THREE } = kit;
    kit.sky("#0a0a0f");                                   // background colour (optional fog: kit.sky(c, [near, far]))
    kit.room({ w: 24, d: 20, h: 6, floor: "#1e3a2f", wall: "#2b1f2f", trim: "#c89b3c" });
    kit.light({ type: "hemi", color: "#ffeedd", ground: "#202020", intensity: 1 });
    kit.light({ type: "sun", x: 4, y: 14, z: 6, intensity: 1, shadow: true });
    kit.door({ to: "lounge", x: 0, z: 10, facing: Math.PI, id: "casino.main" });   // on the south wall, facing in
    kit.spawn({ x: 0, z: 6, facing: Math.PI });
    kit.box({ x: -6, z: 0, w: 3, d: 1.6, h: 0.9, color: "#14532d", solid: true }); // a table you can't walk through
    kit.use({ x: -6, z: 1.4, label: "Play blackjack", onUse: () => openBlackjack(kit) });
  },
};
```

Then list it in `hangout/rooms/rooms.json`:

```json
{ "id": "casino", "name": "Casino" }
```

The Lounge already has a door to `casino` on its north wall. It shows "Coming soon" until a room with that id is
listed, and then it opens by itself. You arrive in front of the door in the new room that leads back to where you
came from (here, the casino door with `to: "lounge"`).

## 2. The rules of the world

- **Units are metres.** People are about 1.8 m tall. The floor is `y = 0`. A room is centred on `x = 0, z = 0`.
- **facing** is an angle in radians around the up axis. `0` faces `+z`, `Math.PI` faces `-z`, `Math.PI / 2` faces `+x`.
  A door's facing points *into* the room, away from its wall.
- Each room is its own space. You see and hear only the people in the same room.
- Phones run the same rooms. `kit.mobile` is true there: keep point lights to about 4 (extra ones are skipped
  on phones unless you pass `important: true`), and skip expensive extras.
- Use original art only. Shapes made with the kit, canvas drawings, or your own `.glb` models in `hangout/rooms/<id>/`.
  Keep downloads small.

## 3. The kit

All shape helpers take `x, y, z, ry` and `solid` (blocks walking). `y` is the **bottom** of the shape.

| Call | What it does |
|---|---|
| `kit.THREE` | three.js (r187) if you need anything the kit doesn't have. `kit.add(object)` puts it in the room. |
| `kit.room({ w, d, h, floor, wall, ceiling, trim, floorMaterial, wallMaterial })` | Floor, walls and ceiling with collision. |
| `kit.box({ w, h, d, color \| material, x, y, z, ry, solid, camera })` | A box. `camera: true` stops the camera going through it. |
| `kit.cyl({ r, rTop, h, sides, ... })`, `kit.ball({ r, detail, ... })` (y is the centre), `kit.rug({ w, d, color })` | More shapes. |
| `kit.mat(color, opts)`, `kit.glow(color, strength)`, `kit.texture(url, { repeat })` | Materials. `glow` ignores light (neon, screens). |
| `kit.block({ x, z, w, d })`, `kit.solid(object)` | Floor nobody can walk through (an invisible box, or under a model). |
| `kit.light({ type: "ambient" \| "hemi" \| "sun" \| "point" \| "spot", color, intensity, x, y, z, distance, target, shadow, important })` | Lights. Only the `sun` should cast shadows. |
| `kit.text({ text, w, h, x, y, z, ry, size, color, bg, glow })` | A sign. Returns `{ mesh, set(text) }`. `y` is the centre. |
| `kit.neon({ text, color, w, h, x, y, z, ry })` | A glowing neon sign with a soft light. |
| `kit.canvas({ w, h, px, x, y, z, ry, fps, draw(ctx, W, H, t) })` | A screen you draw on with the 2D canvas. `fps` redraws it while you're in the room; `.redraw()` any time. |
| `await kit.gltf(url, { x, y, z, ry, scale, solid })` | Load a `.glb` / `.gltf` model. |
| `kit.spawn({ x, z, facing })` | Where people appear when they don't come through a door. |
| `kit.door({ to, x, z, facing, label, color, id })` | A door to another room. Walk onto its glowing mat to go through. |
| `kit.use({ x, z, r, label, onUse })` | Something to use. Shows "E  label" (a Use button on phones) when you're within `r` metres. |
| `kit.cabinet({ game, title, color, x, z, facing, art })` | An arcade cabinet that starts an ACE game (folder id, e.g. `"poker"`) for everyone. |
| `kit.panel({ title, html, wide, onClose })` | A 2D window over the 3D view (card tables, slot machines, menus). Returns `{ el, close() }`; walking stops while it's open. |
| `kit.focus({ x, y, z, look: [x, y, z], fov, onExit })` | Fly the camera to a spot looking at a screen (play on the machine itself instead of a panel). Walking and camera turning stop; your avatar hides if it's in the way. Esc, the "Step back" button, a joystick push or leaving the room end it and call `onExit`. Returns `{ release() }` (which doesn't call `onExit`). |
| `kit.click(mesh, (hit, event) => ...)` | Clicks and taps on a mesh (or its children). `hit.uv` (0 to 1, from the bottom left) maps onto a `kit.canvas` texture: `px = hit.uv.x * W`, `py = (1 - hit.uv.y) * H`. A click on it never turns the camera. |
| `kit.hover(mesh, hit => ...)` | Mouse over a mesh: `hit` while over it, `null` when it leaves. The cursor turns into a pointer over anything clickable. |
| `kit.onFrame((dt, t) => ...)`, `kit.onEnter(fn)`, `kit.onLeave(fn)` | Animation every frame while you're in the room; coming and going. |
| `kit.net.send(kind, data)`, `kit.net.on(kind, (data, fromId) => ...)` | Quick messages to everyone in this room (JSON, under 2 KB). Not saved: for shared state use your own server game (below). |
| `kit.me()`, `kit.people()` | You (`{ id, name, look }`) and everyone else in the room (`{ id, name, look, x, z }`). |
| `kit.toast(text)`, `kit.launch(game, title)`, `kit.clan()` | A short message; start an ACE game; the clan's League records (a promise). |
| `kit.openExternal(url)` | Open a link to another site (works in Discord too). Links in `kit.panel` windows do this already. |
| `kit.live` | `AceLive` (shared/live.js): `kit.live.connect()` opens your own games-server connection. |

## 4. Shared state and money (casino tables, etc.)

`kit.net` is for passing things around (a card flip, a dice roll animation). Anything that must be fair or kept
(chips, whose turn it is, a wallet) belongs on the games server, like every other ACE game: write
`server/games/<name>.py`, register it in `server/games/__init__.py`, and have your room open a second connection
with `kit.live.connect()` and join a room for it (see `server/games/hangout.py` and how `main.js` `launch()` uses a
second socket). The Hangout's own connection must stay on the hangout room.
To show another game's room on a screen without taking a seat in it, join it with `watch: true`
(`socket.emit("join", { playerId, name, room, watch: true })`): someone new comes in watching. The Game Show Studio
(`rooms/studio.js`, `server/games/studio.py`) does this for every show on its stage.

## 5. Rooms from data and the world map (for build mode)

- `rooms.json` entries can carry `"file"` (a module other than `<id>.js`) and `"data"` (an object, or a URL; a URL
  starting `/api/` is fetched from the games server). `build(kit, data)` gets it, so one module (e.g. `_data.js`)
  can build many rooms from saved JSON.
- `rooms.json` `"server": "/api/..."` is fetched at start for more rooms (`{ rooms: [...] }`, same shape), and
  `"world": "/api/..."` for door links (`{ links: [{ a: "lounge.north", b: "casino.main" }] }`). A door with an `id`
  that has a link goes to the linked door instead of its `to`.
- `window.hangout` gives add-ons the engine: `scene`, `camera`, `renderer`, `room` (the current room's root,
  blocks, doors, uses), `area`, `player`, `me()`, `pause(on)`, `enter(id)`, `reload(id, data)`, `addAreas(list)`,
  `setLinks(links)`, `addButton({ title, svg, onClick })`, `on("area" | "frame" | "state", fn)`, `panel()`, `toast()`,
  `socket`, and `makeKit(engine, area)` to build a room off-screen with your own stand-in `engine`.

## 6. The Hallway (where new rooms go)

Every room gets a door in the **Hallway** (the Lounge's south door) by itself: list it in `rooms.json` (or save it in
build mode) and it appears there with a numbered name plate showing who's inside. Rooms with `"hall": false` in
`rooms.json` stay off it (the Lounge's own rooms), and so do rooms whose doors the world map already wired somewhere.
The Cinema gets the big door at the far end. Hallway doors have ids `hallway.<room id>` (plus `hallway.free1` and
`hallway.free2` for the world map to wire up), so Jerry's map can relink them.

Make your room's way out lead back there, so people come out in front of your door:

```js
kit.door({ to: kit.engine.hasArea("hallway") ? "hallway" : "lounge", id: "myroom.main", x: 0, z: 9, facing: Math.PI });
```

## 7. Shared state kept by the hangout, and screens

| Call | What it does |
|---|---|
| `kit.onState(fn)`, `kit.state()` | The hangout server's state (`state.screens[kit.area.id]` is this room's screen) each time it changes while you're in the room. |
| `kit.action(type, data)` | Ask the hangout server to change something (`"screen"` ops: add, play, pause, seek, next, ended, remove, move, meta, clear). Resolves to the error text or null. |
| `kit.serverTime()` | Seconds on the games server's clock (everyone agrees on it). |
| `kit.teleport({ x, z, facing })`, `kit.emote("sit")` | Move yourself (a cinema seat) and play an emote for everyone. |
| `kit.hole(mesh)` | Make a mesh a see-through hole in the 3D view, so a web page lined up behind the canvas shows through it. |

`hangout/screen.js` (`new SharedScreen(kit, { w, h, x, y, z, ry, onLights })`) is the whole synced screen: player,
queue, picker, control bar and focus mode. See `rooms/cinema.js` and `CINEMA.md`.

## 8. Check it

Run the games server locally (`python server/server.py --local`), open `http://localhost:5050/hangout/`, and walk
through the door. In the browser console, `hangout.enter("casino")` jumps straight there.
