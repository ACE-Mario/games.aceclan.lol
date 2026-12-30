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

**Your room can be built before anyone walks in.** On a computer, the Hangout builds the room behind the nearest door
in the background while you stand still (so the door is quick), and a room you left may be thrown away and built
again later. So `build()` only makes the room: start timers, sockets, sounds, key handlers and HUD elements in
`kit.onEnter` and stop them in `kit.onLeave`.

## 2. The rules of the world

- **Units are metres.** People are about 1.8 m tall. The floor is `y = 0`. A room is centred on `x = 0, z = 0`.
- **facing** is an angle in radians around the up axis. `0` faces `+z`, `Math.PI` faces `-z`, `Math.PI / 2` faces `+x`.
  A door's facing points *into* the room, away from its wall.
- Each room is its own space. You see and hear only the people in the same room.
- Phones run the same rooms. `kit.mobile` is true there: keep point lights to about 4 (extra ones are skipped
  on phones unless you pass `important: true`), and skip expensive extras. `kit.quality` is the player's Graphics
  setting (`"low"`, `"medium"`, `"high"`; phones start on Low): skip pricey extras on `"low"`.
- Shadows, bloom and reflections are the engine's job (hangout/gfx.js): give the `sun` `shadow: true` and it draws
  shadows on Medium and High (soft on High). Anything with `kit.glow` blooms on Medium and High. Every room gets a light
  probe (shiny materials reflect the room, and its colours bounce onto people), and on High the floor made by
  `kit.room` reflects like polished wood or stone (`shine`, 0 to 1).
- Use original art only. Shapes made with the kit, canvas drawings, or your own `.glb` models in `hangout/rooms/<id>/`.
  Keep downloads small.

## 3. The kit

All shape helpers take `x, y, z, ry` and `solid` (blocks walking). `y` is the **bottom** of the shape.

| Call | What it does |
|---|---|
| `kit.THREE` | three.js (r187) if you need anything the kit doesn't have. `kit.add(object)` puts it in the room. |
| `kit.room({ w, d, h, floor, wall, ceiling, trim, floorMaterial, wallMaterial, shine })` | Floor, walls and ceiling with collision. `shine` (default 0.22): how much the floor reflects on High. |
| `kit.box({ w, h, d, color \| material, x, y, z, ry, solid, camera })` | A box. `camera: true` stops the camera going through it. |
| `kit.cyl({ r, rTop, h, sides, ... })`, `kit.ball({ r, detail, ... })` (y is the centre), `kit.rug({ w, d, color })` | More shapes. |
| `kit.mat(color, opts)`, `kit.glow(color, strength)`, `kit.texture(url, { repeat })` | Materials. `glow` ignores light (neon, screens) and blooms: strength above 1 glows more. Low `roughness` (0.2 to 0.4) in `opts` makes something shiny, reflecting the room. |
| `kit.prop(name, { x, y, z, ry, scale, colors, block, solid })` | Furniture and decor from the model library (Kenney Furniture Kit, CC0): `loungeSofa`, `loungeSofaCorner`, `loungeChairRelax`, `tableCoffee`, `tableRound`, `lampRoundFloor`, `lampSquareTable`, `pottedPlant`, `plantSmall1`, `plantSmall2`, `bookcaseOpen`, `bookcaseClosedWide`, `books`, `speaker`, `televisionModern`, `radio`, `rugRound`, `rugRectangle` (files in `hangout/assets/props/`). Centred on x, z, standing on the floor. `scale` defaults to 2.2 (the kit is small). `colors` restyles by material name, e.g. `{ carpet: "#5b3fb5", wood: "#2a1f44" }` (plants: `plant`, `wood`, `woodDark`). `block: { w, d, h }` makes it solid straight away. It appears as soon as it loads, so `build()` doesn't wait. |
| `kit.music(mood)` | The room's music and ambience, made live in the browser: `"lounge"` (lo-fi), `"arcade"` (chiptune), `"trophies"` (calm and grand), `"casino"` (swing), `"chill"` (soft pads; the default) or `"off"`. |
| `kit.probe({ x, y, z, intensity })` | Where the light probe looks round from (default the middle at head height) and how strongly the room's light colours everything (default 0.45). |
| `kit.block({ x, z, w, d, h })`, `kit.solid(object)` | Floor nobody can walk through (an invisible box, or under a model). People can stand on top of anything up to 2.6 m high: they step up onto blocks lower than about 0.45 m and can jump onto ones up to about 1 m. Give `h` (the height, default 3) so tables and sofas can be climbed. |
| `kit.light({ type: "ambient" \| "hemi" \| "sun" \| "point" \| "spot", color, intensity, x, y, z, distance, target, shadow, important })` | Lights. Only the `sun` should cast shadows. |
| `kit.text({ text, w, h, x, y, z, ry, size, color, bg, glow })` | A sign. Returns `{ mesh, set(text) }`. `y` is the centre. |
| `kit.neon({ text, color, w, h, x, y, z, ry })` | A glowing neon sign with a soft light. |
| `kit.canvas({ w, h, px, x, y, z, ry, fps, draw(ctx, W, H, t) })` | A screen you draw on with the 2D canvas. `fps` redraws it while you're in the room; `.redraw()` any time. |
| `await kit.gltf(url, { x, y, z, ry, scale, solid })` | Load a `.glb` / `.gltf` model. |
| `kit.spawn({ x, z, facing })` | Where people appear when they don't come through a door. |
| `kit.door({ to, x, z, facing, label, color, id, style, sub })` | A door to another room. Walk onto its glowing mat to go through. `style: "doors"` = a pair of doors that swing open as you walk up (shut for good, dark glass, when the room isn't there). `sub` = the line under the sign while it leads nowhere (default "Coming soon"). |
| `kit.use({ x, z, r, label, onUse })` | Something to use. Shows "E  label" (a Use button on phones) when you're within `r` metres. |
| `kit.cabinet({ game, title, color, x, z, facing, art })` | An arcade cabinet that starts an ACE game (folder id, e.g. `"poker"`) for everyone. |
| `kit.panel({ title, html, wide, onClose })` | A 2D window over the 3D view (card tables, slot machines, menus). Returns `{ el, close() }`; walking stops while it's open. |
| `kit.focus({ x, y, z, look: [x, y, z], fov, onExit })` | Fly the camera to a spot looking at a screen (play on the machine itself instead of a panel). Walking and camera turning stop; your avatar hides if it's in the way. Esc, the "Step back" button, a joystick push or leaving the room end it and call `onExit`. Returns `{ release(), move({ x, y, z, look, fov }) }`: `release` doesn't call `onExit`; `move` glides the camera somewhere else while staying focused (the Map Room pans and zooms its table with it). |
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
- Minecraft builds (build mode's Minecraft tab): `build/schematic.js` reads `.litematic`, Create `.nbt` and `.schem`
  files in the browser, the server keeps the block model (`/api/hangoutbuild/upload`, `/asset/vox/<id>.json`), and
  the `mcbuild` item in `_data.js` draws it with `rooms/_vox.js`. For shapes boxes can't describe, a room can add
  `kit.collider({ collide, groundAt, ceilingAt, ray })`: the engine asks it on top of the blocks (walking, standing,
  head bumps, the camera). A room with a collider gets Minecraft-height steps (0.6 m) for slabs and stairs.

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

## 7. People and movement (for reference)

- Avatars are chunky block people in the ACE Senseless style (`hangout/avatar.js`, all made in code, see STYLE.md),
  in each player's look (`style` = hair and face pieces, `body` = top, `accent` = trousers, `skin`, `hat`, `face`).
  They walk, sprint, jump, crouch and sit, and play every emote. They're 1.72 m tall.
- Movement styles (Settings, the gear): Roblox (default), Tactical FPS, Source engine and Block game, in
  `hangout/move.js`. They only change how you move on your own screen.
- Sounds: footsteps and landings from Kenney Impact Sounds (CC0, `hangout/assets/sfx/`), everything else made live in
  `hangout/audio.js`. Credits: `hangout/assets/CREDITS.md`.

## The house look (look.js)

Since Dec 9 every room listed in `PROFILE` in `hangout/look.js` gets the "warm clubhouse" look after it's built: its
walls and ceiling are warmed and lifted out of the dark, things in it are made matte and nudged towards one warm
palette, wood beams go under the ceiling, lights lean towards lamp light, and furniture from `kit.prop` gets a soft
shadow underneath. Screens, signs and anything with a picture are left alone. Add a new room to `PROFILE` as "calm"
(full look) or "loud" (keeps more colour and glow, like the arcade); leave it out if it needs a look of its own
(cinema, Town Square, Walk-in Dungeon). Rooms made in build mode are never changed.

## Decor pieces (decor.js): give everything a physical home

Don't hang text or info boards in the air, and don't light rooms with neon tubes. Use these instead. Each one is
merged into a few meshes, so they're cheap. Wall pieces take the wall's surface as x/z, y as the centre height, and
ry as the way they face (like doors: the west wall facing into the room is `Math.PI / 2`).

- `kit.sign({ text, sub, x, y, z, ry, w, h, accent, style: "plaque" | "brass" | "chalk" | "paper", hang, depth })`:
  a name or title on a board with a wooden backing and a brass edge. `hang: true` hangs it on chains from the ceiling
  (for signs in the middle of a room). Returns `{ group, mesh, set(text, sub) }`.
- `kit.board({ w, h, px, draw(ctx, W, H), fps, x, y, z, ry, hang })`: your own drawing (rules, scores, menus) in a
  wooden frame. Returns the kit.canvas screen (`redraw()` etc.) plus `.group`.
- `kit.frame({ x, y, z, ry, w, h, art: "landscape" | "sunset" | "abstract" | "portrait" | "map" | draw fn, seed, frame: "gold" | "wood" | "black" })`
- `kit.sconce({ x, y, z, ry, light })`, `kit.pendant({ x, z, kind: "dome" | "drum" | "bulb" | "billiard", drop, size, w, light })`
- `kit.panelling({ from: [x, z], to: [x, z], ry, h, color })`: oak wainscot along a wall (cut at doors by itself)
- `kit.bookcase({ x, z, ry, w, h })`, `kit.bench({ x, z, ry, len, color })`, `kit.plant({ x, z, size })`
- `kit.window({ x, y, z, ry, w, h, view: "night" | "dusk" | "garden" })`, `kit.fancyRug({ x, z, w, d, color, border, pattern })`
- `kit.merged()`: merge your own boxes, one mesh per material: `const b = kit.merged(); b.box(mat, w, h, d, x, y, z, ry); b.done(group)`
- `kit.room({ ..., beams: false })` if the room has its own ceiling beams (look.js otherwise adds them).
- House colours: `kit.HOUSE` (woodDark, wood, brass, cream, fabric, green, ...).

Doors (`kit.door`) now have wooden door cases, panelled doors and a plaque on the wall above, with the room's colour
on an inlay, the glass and the doormat. Nothing to change in rooms.

`rooms/_clubhouse.js` has the furniture the Lounge, Trophy Room, History Hall and Chess Room are built from (a batch that
merges static shapes per material, chesterfields, armchairs and benches you can sit on, a fireplace, built-in bookcases,
chandeliers, velvet ropes, carved name boards, patterned rugs, parquet and wallpaper). Use it or the decor kit above.
