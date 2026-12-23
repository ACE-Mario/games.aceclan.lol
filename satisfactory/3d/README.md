# 3D factory view

Walk around the factory in first person: the **3D** button on the map (or double-click a spot, or `#3d`).
`?sample` runs everything on made-up test data, no server needed.

| File | What it does |
| --- | --- |
| `view3d.js` | The page part: first-person walking (WASD, Shift sprint, C slide, Space jump, hold Space in the air for the jetpack), jetpack fuel picker, free fly (V), "what's that?" card (click / E), blueprint ghost, graphics setting |
| `factory3d.js` | The renderer, shared with other pages: `createFactoryView(el, opts)` -> `setWorld(world)`, `setLive(snapshot)`, `fit()`, `pickAt()`, `highlight()`, `setGhost(bp)`, `moveGhost()`, `groundAt()`. `worldFromSnapshot()` makes a rough world from ACE Stats 1.2's snapshot |
| `models.js` | ACE's own model kit: every machine type built in code (chamfered bodies, louvres, ladders, railings, belt ports, beacons, baked shading) and procedural textures. Not the game's models: Coffee Stain's art can't be shown on a public page |
| `belts.js` | Belts, lifts, pipes, rails from spline points; scrolling belt surface; items riding at the tier's speed |
| `sample.js` | Made-up test factory in the 1.3 world shape, plus a matching live snapshot |
| `sample-blueprint.json` | A tiny blueprint in the ghost format, for testing "Try a blueprint" |

Jetpack climb speeds per fuel and the walk/run speeds come from the Satisfactory wiki's Jetpack page
(satisfactory.wiki.gg/wiki/Jetpack). Fuel is infinite.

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
curves come out exactly as built. Without `/world` the page falls back to a rough view from the 10 s snapshot.

Live status (working / idle lights, info card) still comes from the normal 10 s snapshot, matched to buildings by
`id` when both sides have one, otherwise by position (the snapshot point inside the building's footprint), so `buildings`, `generators`, `extractors`, `containers`, `stations` there should keep `x, y`
and ideally gain `z`.

## Blueprint ghost format

Same as the world shape (`buildings`, `belts`, `lifts`, `pipes`), with positions relative to the blueprint's origin.
"Try a blueprint" loads a JSON file; `?ghost=<https url>#3d` drops one in from another page, and `?ghostbp=<name>#3d` loads one from the server's blueprint library (`/api/blueprints/file`) through the blueprint site's parser (`blueprints/analyze.js` `toGhost`). R turns it (Shift+R
by 15°), click pins it, Esc removes it, and it turns red where it would hit a building.
