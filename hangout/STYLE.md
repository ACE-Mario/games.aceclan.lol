# Hangout style: the Senseless look (Dec 23)

The Hangout is being restyled to match ACE Senseless (`party/senseless`): chunky, clean shapes with soft rounded edges,
blocky Roblox-style people, light that is worked out once when a room is built instead of many live lights, and a
steady 60 frames a second. This file is the guide for every room thread. The engine side (characters, lighting,
performance, the Hallway) is done by the lead thread on branch `claude/project-thread-pdss3u`; room threads open
their PRs into that branch, never into `main`.

## The look

- **Chunky and clean.** Build furniture from a few big rounded blocks (`kit.rbox`, `kit.model`) instead of many thin
  boxes or downloaded models. A sofa is a base, a back and two arms with soft edges, not 30 slats. Edges are rounded
  (bevel 2 to 6 cm on furniture, 1 to 2 cm on small things) so they catch the light; nothing is razor sharp.
- **Matte plastic and paint.** Roughness 0.55 to 0.9, metalness 0 (up to 0.5 only for real metal: brass rails, chrome
  legs). No gloss, no mirror floors, no clear-coat. Smooth shading on rounded shapes (`kit.rbox` does this).
- **Colour in big fields.** One solid colour per part, two or three colours per object, picked from the warm clubhouse
  palette in `look.js` (`PALETTE`) with ACE purple (`#8b7bff`) only as an accent. Pictures and canvas art only where
  something IS a picture (posters, screens, felts, signs). Avoid noisy textures on walls and floors; a simple plank,
  tile or carpet pattern is fine.
- **Warm, soft light.** Lamps you can see (a shade, a bulb, a strip) with their light baked onto the room around them.
  Corners and the feet of walls fall a little darker by themselves (the bake adds soft corner shading).
- **The person's rules still hold.** Not glossy, not over-bright, no neon glow halos or bright radial blobs, nothing that
  blinks or flashes, screens and signs stay readable. It's a friends' clubhouse, not an esports arena.
- **Keep what the room does.** Doors, seats, uses, cabinets, screens, tables, `kit.net` messages and server games stay
  where they are and keep working. Restyle the room, don't redesign how it plays. Keep door positions and ids (Jerry's
  map, the Minecraft and Roblox exports and the world links depend on them).

## Lighting: baked, with very few live lights

When a room is built the engine works out the light from every point and spot light in it and stores it on the
vertices of everything that stands still (the "bake", `hangout/bake.js`, same idea as Senseless's `bake.js`). Those
lights are then switched off. A small pool of real lights (2 on Low, 3 on Medium, 4 on High) follows the lamps
nearest the camera so people and moving things are still lit and shiny things still get highlights.

What this means for a room:

- **Use `kit.lamp` (or `kit.light` point/spot as before) as freely as the room needs.** A baked lamp costs nothing per
  frame, so a room can have 20 of them. Put them where a fitting is, and draw the fitting.
- **Keep one `hemi` (or `ambient`) and at most one `sun`.** They stay live (they're cheap). Only the sun casts shadows.
- **A light that moves, blinks, changes colour or turns on and off** has to stay live: `kit.light({ ..., live: true })`.
  At most 2 live lights per room. Prefer faking it: a glowing material that changes (`kit.glow`) costs nothing.
- **Anything that moves** (a spinning wheel, a door that swings, dice, a ball, a screen that slides) or changes colour
  must not be baked, or its light stays where it was: mark it with `kit.moving(mesh)` (or `mesh.userData.live = true`).
  `kit.canvas`, `kit.text`, `kit.neon`, `kit.glow` materials, avatars and instanced meshes are never baked.
- Things added after `build()` finishes (props loading in, `kit.gltf`, meshes added in `onEnter` or from `kit.net`)
  get baked when they arrive if they're added through the kit; call `kit.rebake()` if you add meshes yourself later.
- Big flat surfaces are cut into ~0.6 m pieces automatically so the light has vertices to land on; you don't need
  extra segments yourself.

## Performance budget (per room)

- 60 frames a second cap; the engine lowers the resolution by itself when frames get slow (adaptive resolution).
- Under ~250 draw calls: merge static parts with `kit.model` (one mesh per colour) and reuse materials (`kit.mat` is
  shared by colour). Check with `hangout.renderer.info.render.calls` in the console.
- No new live lights beyond the 2 above, no per-frame `new` of geometry or materials, canvases only redraw when they
  change (`fps` only on screens that really animate).
- Phones (`kit.mobile`) and `kit.quality === "low"`: skip small decorative extras.

## New kit calls

All take `x, y, z, ry` like the other shapes; `y` is the bottom.

| Call | What it does |
|---|---|
| `kit.rbox({ w, h, d, r, color \| material, matOpts, x, y, z, rx, ry, rz, solid, camera })` | A box with rounded edges and corners (`r` = bevel radius, default 4% of the smallest side, max 6 cm). Smooth matte material by default. Returns the mesh. |
| `kit.model({ x, y, z, ry, scale, solid, block: { w, d, h }, parts: [...] })` | One piece of furniture from parts, merged into one mesh per colour. Each part: `{ shape: "rbox" (default) \| "box" \| "cyl" \| "ball" \| "lathe", w, h, d, r, rTop, sides, points: [[radius, y], ...] (lathe), x, y, z, rx, ry, rz, color, matOpts, glow }` in the model's own space (y = bottom of the part; for `ball` y is the centre). `glow` makes that part a `kit.glow(color, glow)`. Returns the group. |
| `kit.pk` | The raw modelling helpers (`propkit.js`, same as Senseless): `rbox(w, h, d, r)`, `lathe(points, seg)`, `cyl(r, h, seg, bevel)`, `T(x, y, z, rx, ry, rz)` (a matrix), `merge([[geo, matrix], ...])`, `boxUV`, `canvasTex`. |
| `kit.lamp({ x, y, z, color, intensity, distance, decay, cone: { target: [x, y, z], angle, penumbra } })` | A baked light (a point light, or a spot when `cone` is given). Same units as `kit.light`. It is never a live light. |
| `kit.light({ ..., live: true })` | Keep this light live (moves, blinks, changes). Max 2 per room. Without `live`, point and spot lights are baked. |
| `kit.moving(object)` | Don't bake this object or its children (it moves or changes colour). Returns it. |
| `kit.rebake()` | Bake again (after adding static meshes yourself after `build()`). |
| `kit.bakeScale(k)` | Dim every baked lamp in the room at once (0..1, 1 = as baked), e.g. Cinema house lights down. Resets per room. |
| `kit.batchStatic()` | Opt in: after `build()` the engine merges the room's still meshes into one mesh per material (draw calls). Skips doors, signs, `userData.keep` / `noBatch` / `live` / `aceLive`, textured and transparent meshes, the shell. Only for rooms that never move, hide or recolour plain meshes after build (Hallway uses it). Off in `?export=1`. |
| `R.camFade` | Groups the engine hides while they sit between the third-person camera and you (`kit.pendant` adds itself). Push a group with `userData.keep` for any other low hanging thing. Rooms stay built for walking back, but only the last 6 (3 on phones); older ones are disposed and built again on return, so `build()` must not start timers or sockets outside `onEnter`/`onLeave`. |

`kit.prop(...)` (the Kenney furniture models) still works but looks out of place now: replace props with `kit.model`
furniture in the restyle.

## People

Everyone is now a blocky character in the Senseless style (`hangout/avatar.js`): head, torso, two arms, two legs,
rounded plastic, a drawn face, the player's shirt colour, hats on top. The 10 "styles" are now hair and face pieces
(curls, beard, spiky, specs, buzz, buns, beanie, bob, tied back, bunches). They are 1.72 m tall (feet to the top of the
head). Sitting, emotes and walking work as before: `kit.seat({ h })` seat heights are the same. Rooms don't need to do
anything for this.

## How to work

1. Branch from `claude/project-thread-pdss3u` (fetch it again before you start; the engine parts land there first).
2. Only edit your own room files and their `rooms.json` lines. Bump your room's `"v"` in `rooms.json` when you change
   it. Shared files (`main.js`, `kit.js`, `avatar.js`, `gfx.js`, `look.js`, `bake.js`, `propkit.js`, `decor.js`,
   `screen.js`) belong to the lead: ask for a kit change instead of editing them.
3. Test locally: `pip install flask-socketio` if needed, `python3 server/server.py --local`, open
   `http://localhost:5050/hangout/`, and in the console `hangout.enter("<room>")`. Playwright with
   `--use-gl=swiftshader --enable-unsafe-swiftshader` works in the cloud.
4. Keep the Minecraft and Roblox export working: `node tools/hangout_map_export.mjs <room>` (with the local server
   running) must finish without errors and give your room's shapes, doors, seats and uses. `kit.rbox` and `kit.model`
   export as boxes, cylinders and balls.
5. Before/after screenshots (same camera spots) in `/mnt/project-files/hangout-restyle/<room>/`.
6. Open the PR into `claude/project-thread-pdss3u` and message the lead thread with the link.
