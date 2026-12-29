# Satisfactory 3D renderer (blueprint previews)

Draws Satisfactory builds in 3D with ACE's own models. Used by the blueprint library's 3D preview
(`../blueprints/view3d.js`, map.aceclan.lol/blueprints) and, built from these same files, the ACE Blueprint
Organiser app's 3D view (`tools/blueprint-organiser/`, which can swap in real models read from the player's own game
install on their PC).

The first-person walk-around view that used to open from the map (3D button, `#3d`) was switched off on Dec 23
("too gimmicky") and its code (`view3d.js`, the whole-world map ground, live trains/players, blueprint ghost
placement) was removed in the Dec 29 deep pass. Git history has it if it is ever wanted back.

| File | What it does |
| --- | --- |
| `factory3d.js` | The renderer: `createFactoryView(el, { models })` -> `setWorld(world)`, `fit()`, `pickAt()`, `highlight()`, `setFocus(target, radius)` (centres the sun's shadows on an orbit target), `renderOnce()`, `dispose()`. Frees the last world's GPU buffers on each `setWorld`, and stops drawing while its canvas is hidden or off screen |
| `models.js` | ACE's own model kit: every machine type built in code (chamfered bodies, louvres, ladders, railings, belt ports, beacons, baked shading) and procedural textures. Not the game's models: Coffee Stain's art can't be shown on a public page |
| `belts.js` | Belts, lifts, pipes, rails from spline points; scrolling belt surface; items riding at the tier's speed |
| `sample.js` | Made-up test factory in the world shape below, plus a matching live snapshot. The 2D map's `?sample` uses it |

## What ACE Stats 1.3 needs to send: `GET /api/satisfactory/world`

Game units: centimetres, x east, y south, z up, yaw in degrees (the actor's rotation yaw). Send it whole, gzip,
with a `v` that changes whenever anything is built or removed; the page asks once a minute and only rebuilds when `v`
changes.

```js
{
  v: 123,                      // build counter
  colors: [["#rrggbb", "#rrggbb"], ...],   // primary + secondary per colour slot (the server's swatch slots)
  buildings: [{ id, cls, x, y, z, yaw, w, l, h, sw }],
    // id = int: actors positive, lightweight foundations/walls negative; cls = class name (Build_SmelterMk1_C);
    // x,y,z = bottom centre of the clearance box (1.3.0 sends this, not the actor origin);
    // w, l, h = clearance box size along the actor's own X, Y, Z (cm); sw = colour slot of its swatch
  belts: [{ id, tier, item, perMin, from, to, pts: [[x,y,z, ax,ay,az, lx,ly,lz], ...] }],
    // pts = the spline points in WORLD space: location, arrive tangent, leave tangent (FSplinePointData);
    // tier 1-6; item + perMin = what's on it now (optional, not sent by 1.3.0, so no items ride yet);
    // from/to = building ids at each end, -1 when not connected
  lifts: [{ id, tier, item, perMin, x, y, z, h, yaw }],   // bottom location, height
  pipes: [{ id, mk, fluid, pts }], rails: [{ id, pts }],  // same spline points as belts
  terrain: { x0, y0, step, nx, ny, z: [...] },            // ground heights (cm), row-major, nx along +x; optional
  water: [{ x, y, z, r }]                                 // optional (not sent by 1.3.0)
}
```

Terrain: 1.3.0 sends one grid round the factory (4 m step, coarser if the factory is big), and only once over half
of it has been traced; the page picks it up on its next once-a-minute check even if `v` hasn't changed. An empty
world (`colors` only, no buildings) shows a "nothing built yet" note and fills in by itself after the first build. Belts, pipes and rails carry their tangents so
curves come out exactly as built. The 2D map (`../app.js`) draws footprints and belts from this; `terrain` and `water` were only for the removed
walk-around view and are ignored now.
