# ACE Stats 1.3.3 — HTTP routes on port 6065 (map.aceclan.lol)

Read from the mod source (`Mods/AceStats/Source/AceStats/Private/AceStatsWeb.cpp`, `AceStatsAdmin.cpp`,
`AceStatsBlueprints.cpp`). Every answer has `Access-Control-Allow-Origin: *` and `Connection: close`.
HTML answers are `Cache-Control: no-cache`, everything else `no-store`. `OPTIONS` on any path answers 204 with
`Access-Control-Allow-Methods: GET, POST, OPTIONS` and `Access-Control-Allow-Headers: Content-Type`
(1.3.3 does NOT list `X-Ace-Key`, so a cross-origin admin call with that header fails the preflight; 1.4.0 adds it).
Errors are always JSON: `{"ok": false, "error": "<message>"}` with a 4xx/5xx status. A trailing `/` on any path is ignored.

## Pages

| Route | What |
|---|---|
| `GET /`, `/index.html` | embedded `satisfactory/shell.html` (copy: `shell-1.3.3.html`; stale: still has the 3D button) |
| `GET /blueprints`, `/blueprints/index.html` | embedded `satisfactory/blueprints/shell.html` (`blueprints-shell-1.3.3.html`) |
| `GET /admin`, `/admin/index.html` | embedded admin page (`admin-1.3.3.html`), plus header `X-Robots-Tag: noindex, nofollow` |
| anything else | `404 text/plain "Not Found"` |

## Data

### `GET /api/satisfactory`
The snapshot, rebuilt on the game thread every 10 s. Before the first build: `{"at":0,"error":"starting","history":[]}`.
```
{ at: <unix s>, error: null,
  state: { ...serverGameState from the game's own QueryServerState... },
  power:      { circuits: [{id, powerConsumed, powerProduced, powerProductionCapacity, maximumPowerConsumption, batteryPowerInput}], circuitCount },
  storage:    { items: { "<item name>": count, ... } },
  sink:       { sink: { coupons, pointsToNextCoupon } },
  trains:     { trains: [{name, x, y, z, yaw, speed, selfDriving, status, docked, currentStop, stops:[{station, rule, duration}], cargo:[{item, count}]}] },
  players:    { players: [{name, bOnline, x, y, z}] },
  factory:    { buildings: [{type, name, recipe, x, y, z, producing, paused, productivity, potential, inputs:[{item, perMin}], outputs:[...]}] },
  generators: { generators: [{type, name, x, y, z, powerMW, maxMW, fuel, producing}] },
  extractors: { extractors: [{type, name, resource, purity, perMin, producing, x, y, z}] },
  containers: { containers: [{type, name, x, y, z, slots, used, items:[{item, count}]}], truncated },
  vehicles:   { vehicles: [{type, name, x, y, z, speed, selfDriving, fuel}], drones: [{x, y, z, state, home, destination, cargo}], stations: [{kind, name, x, y, z, cargo}] },
  logistics:  { belts: [{mk, pts:[x0,y0,x1,y1,...]}], pipes: [...], rails: [...], counts: {"<class>": n}, truncated },  // rebuilt once a minute
  history:    [[unix, producedMW, consumedMW, playersOnline], ...]   // last 360 samples = 1 hour
}
```
(Field names are the C++ out-parameter names with `Out` dropped and the first letter lower-cased, so `bOnline` keeps its `b`.)

### `GET /api/satisfactory/world`
3D world document (spec: games repo `satisfactory/3d/README.md`). Gzip when the request says
`Accept-Encoding: gzip` (`Content-Encoding: gzip`, `Vary: Accept-Encoding`). 503 `{"ok":false,"error":"starting"}`
until the first build. `v` only goes up when the content changed; checked each minute.
```
{ v, at, colors:[...], buildings:[{id, cls, x, y, z, yaw, w, l, h, sw}], belts:[{id, tier, from, to, pts:[[x,y,z, ax,ay,az, lx,ly,lz],...]}],
  lifts:[{id, tier, from, to, x, y, z, h, yaw}], pipes:[{id, mk, fluid, pts}], rails:[{id, pts}], ..., terrain:{...} }
```
`id` = the buildable's runtime UObject id (`GetUniqueID()`); it changes when the server restarts.

### `/api/blueprints*` (spec: games repo `satisfactory/blueprints/API.md`)
`GET /api/blueprints` (list), `GET /api/blueprints/file?...`, `GET /api/blueprints/versions?...`,
`POST /api/blueprints/upload`, `POST /api/blueprints/meta`, `POST /api/blueprints/delete`. Unchanged in 1.4.0.

## Admin (`/api/admin/*`)

* Key: header **`X-Ace-Key: <admin key>`** on every admin request (the page keeps it in `localStorage`).
  The server trims spaces, newlines, quotes, backticks and `< >` from both ends, then compares in constant time.
  Server copy: `Saved/AceStats/admin_key.txt` (set with the `AceStats_SetAdminKey` HTTPS API function).
* No lockout and no rate limit, ever. A wrong key is only logged (`wrong key from <ip>`).
* Every admin answer carries `X-Robots-Tag: noindex`.
* Refusals: no key set on the server → `503 {"ok":false,"error":"No admin key is set on the server yet"}`;
  wrong/missing key → `401 {"ok":false,"error":"Wrong admin key"}`; unknown route → `404 {"ok":false,"error":"Unknown admin route"}`;
  game thread busy for 10 s → `503 {"ok":false,"error":"The game didn't answer"}`.

### `GET /api/admin/check`
`{"ok":true}` — used by the sign-in box to test the key.

### `GET /api/admin/players`
Everyone in the game state's player list (online = has a pawn).
```
{"ok":true,"players":[{"name":"Marioboss3000","online":true},{"name":"Friend","online":false}]}
```
(1.4.0 adds `x, y, z` in cm for online players.)

### `GET /api/admin/items`
Every solid, stackable, non-building item class that is loaded on the server (Jumping Stilts are force-loaded so
they are always there), keyed by class path:
```
{"ok":true,"items":[{"name":"Iron Plate","path":"/Game/FactoryGame/Resource/Parts/IronPlate/Desc_IronPlate.Desc_IronPlate_C"}, ...]}
```
The list is not sorted by name (it comes out of a hash map); sort it in the page.

### `POST /api/admin/give`
Body (JSON): `{"player":"<name, any case>","item":"<class path from /items>","amount":1..1000}`.
Goes into the player's inventory; what doesn't fit is dropped in a crate at their feet.
```
ok:     {"ok":true,"player":"Marioboss3000","item":"Iron Plate","toInventory":200,"toCrate":0}
failed: {"ok":false,"code":"acestats_no_player","error":"Bob isn't online"}
        codes: acestats_bad_amount, acestats_bad_item, acestats_no_player, (no world → the game's own error)
bad JSON → 400 {"ok":false,"error":"Send JSON: {player, item, amount}"}
```
Note the HTTP status is 200 even when `ok` is false (only transport problems use 4xx/5xx).

---

# What 1.4.0 adds or changes

* `OPTIONS` now allows `Content-Type, X-Ace-Key` (cross-origin admin calls work).
* Pages `/`, `/blueprints`, `/admin` are served from copies fetched every 10 min from
  `https://games.aceclan.lol/satisfactory/shell.html`, `/satisfactory/blueprints/shell.html`,
  `/satisfactory/admin/shell.html` (URL gets `?acestats=<10-min bucket>` to dodge the CDN cache).
  200 + starts like HTML (64 B – 2 MB) → served; 404 → back to the embedded copy; other failures → keep the last
  good copy. Response header `X-Ace-Page: website|embedded` says which one you got. `/admin` keeps `X-Robots-Tag: noindex, nofollow`.

## `GET /api/satisfactory/nodes` (gzip like /world, 503 "starting" until built)
Rebuilt every 30 s on the game thread (first one ~10 s after load); `v` only rises when the content changed.
```
{ v, at,
  nodes: [{ id, kind, res, purity, x, y, z, taken, by, byCls, core?, empty? }],
  items: [{ id, kind, x, y, z, open?, looted?, need? }],
  counts: { ore, fluid, geyser, core, well, deposit, slug1, slug2, slug3, sloop, sphere, pod } }
```
* `id`: CRC32 of the actor's path name, so it is the SAME after a server restart (unlike /world ids).
* `kind` (nodes): `ore` | `fluid` (oil node etc.) | `geyser` | `core` (fracking core) | `well` (satellite) | `deposit`.
* `res`: resource display name. `purity`: `impure|normal|pure`, `""` for cores. x,y,z cm.
* `taken`: the node says it's occupied or we found what's on it. `by`: that building's /world id (runtime
  `GetUniqueID()`), or a portable miner's runtime id, `-1` if none. `byCls`: its class, e.g. `Build_MinerMk2_C`.
* wells add `core` (id of their core); deposits add `empty`.
* items `kind`: `slug1|slug2|slug3|sloop|sphere` (matched on the pickup's item: Desc_Crystal_C, Desc_Crystal_mk2_C,
  Desc_Crystal_mk3_C, Desc_WAT1_C, Desc_WAT2_C) or `pod` (AFGDropPod) with `open`, `looted` and, when it has an
  unlock cost, `need: {item, count}` or `need: {power: MW}`. Picked-up items disappear by the next 30 s rebuild.

## Admin additions
* `GET /api/admin/players`: online players also have `x, y, z` (cm, pawn centre; vehicle position when driving) and `onFoot`.
* `POST /api/admin/give` with `player:"*"`: everyone online →
  `{ok: <anyone got it>, item, results:[{player, ok, item?, toInventory?, toCrate?, code?, error?}], error?}`
  (`error: "Nobody is online"` when the list is empty). Single-player answer unchanged.
* `POST /api/admin/teleport`
  - `{player, x, y}` → traces down from z 500000 to -100000 at x,y (pawn collision, so foundations/roofs count),
    lands 1.5 m above the first hit; nothing hit → `{ok:false, code:"acestats_no_ground", error:"No ground there"}`.
  - `{player, x, y, z}` → lands at z + 1.5 m.
  - `{player, to:"<name>"}` → 3 m to that player's right, facing them (5 m beside their vehicle if they drive).
  - `{player:"*", to:"<name>"}` → everyone else online. `{ok, msg:"Moved 2 of 3 to X", results:[...]}`.
  - Answer: `{ok:true, player, msg, x, y, z}` (where they ended up) or `{ok:false, player, code, error, msg}`.
    Codes: acestats_no_player (offline, or in a vehicle: teleport needs them on foot), acestats_same_player,
    acestats_bad_place, acestats_no_ground, acestats_teleport_failed. Bad JSON / missing fields → 400.
  - Also an HTTPS API function `AceStats_TeleportPlayer` (Administrator token).
* `GET /api/admin/log` → `{ok:true, log:[{at, action, player, item, count, result}]}`, newest first, last 100.
  `action`: `give` (item = item name, count = amount) or `teleport` (item = "x,y (ground)" / "x,y,z" / "to Name",
  count 0). `result`: `ok`, `ok (N in a crate)` or the error message. Kept in
  `Saved/AceStats/admin_log.jsonl` on the server (trimmed to 100 lines past 512 KB).

---

# What 1.7.0 adds

* `GET /recipe`, `/recipe/index.html`: the factory planner / recipe finder (map.aceclan.lol/recipe). Fetched every
  10 min from `https://games.aceclan.lol/satisfactory/recipe/shell.html` like the other pages (`X-Ace-Page: website`).
  There is no embedded copy of the planner: until the website copy has been fetched (or if it answers 404) the
  server sends a small page (`X-Ace-Page: embedded`) that redirects to `https://games.aceclan.lol/satisfactory/recipe/`.
* Server log line once the website copy is in: `ACE Stats: recipe page now from the website (<n> bytes)`.


# What 1.7.1 adds: take down a build by area (`AceStatsArea.cpp`)

All need `X-Ace-Key` like every admin route; answers carry `X-Robots-Tag: noindex`. Box = game cm (same X/Y as the map).
* `POST /api/admin/area/preview {x1, y1, x2, y2, zMin?, zMax?, edges?, skip?}` → `{ok, area, total, cut, max, types:[{key, name, kind, count}],
  cannot:[{name, count}], refund:[{name, amount}], points:[[x, y, typeIndex]], pointsCut, players:[names in the box]}`.
  `edges` (default true): belts/pipes/rails/hypertubes/power lines that only cross the edge go too. `skip`: `types[].key` class paths to keep.
  At most 20000 buildings (`cut:true` past that), 6000 map dots.
* `POST /api/admin/area/delete {same box + skip, refundTo: "<player>"|"area"|"none", expect: <total from the preview>}` → makes the safety
  save `BeforeAreaDelete_<date>` first (nothing is touched if it fails: 503), refuses if the box no longer holds `expect` buildings (400-style
  `{ok:false, error}`), then dismantles and refunds → `{ok, removed, save, refundTo, refund, toInventory, toCrates, crates}`. 409 if another
  delete/undo is running. Admin log action `areadelete`.
* `GET /api/admin/area/history` → `{ok, list:[{at, save, removed, refundTo, area, undone}]}` newest first (last 50, `Saved/AceStats/area_deletes.json`).
* `POST /api/admin/area/undo {save}` → only a save from the history list; saves `BeforeUndo_<date>` first, then loads the save 2 s later
  (rolls back everything since it; everyone goes back to the loading screen) → `{ok, save, nowSave, msg}`. Admin log action `areaundo`.

# What 1.8.0 adds: ground heights + free placement for the ACE City planner (`AceStatsSpawn.cpp`)

All need `X-Ace-Key` like every admin route; answers carry `X-Robots-Tag: noindex`. All positions are game cm (same X/Y as the map).
Errors are `{ok:false, error}` with 400 (bad request), 401 (key), 409 (another spawn / area delete / undo is running: they share
one lock), 503 (game didn't answer / safety save failed). Server log at start: `ACE Stats 1.8.0: spawn + ground routes`.
POST bodies may now be up to 12 MB (was 4.2 MB).

## `GET /api/admin/ground?x0=&y0=&x1=&y1=&step=`
* `step` >= 100. Corners may come in any order (they're sorted). `nx = floor((x1-x0)/step)+1`, `ny = floor((y1-y0)/step)+1`;
  more than 65536 points (`nx*ny`) → 400. Point `(ix, iy)` is at `x0 + ix*step, y0 + iy*step` (the sorted x0/y0).
* Each point: line trace straight down from z=+300000 to -300000 against WorldStatic. Looked through (and never counted as ground):
  every `AFGBuildable`, the lightweight instance managers (`AbstractInstanceManager`), `AFGLightweightBuildableSubsystem`,
  `AFGBuildableSubsystem`, build effects, and foliage instances (`*FoliageActor` + instanced mesh) whose mesh name doesn't contain
  Rock/Cliff/Stone/Boulder/Pillar/Arch/Mesa (trees, bushes). Foliage rocks count as ground (k=2).
* Answer:
  ```
  {ok:true, x0, y0, step, nx, ny,
   z:[int cm, nx*ny of them], k:[int, nx*ny],        // row by row: y outer loop, x inner → index = iy*nx + ix
   byActorClass:{"<ActorClass>" or "Foliage:<MeshName>": hits},   // every hit, kept or looked through; first 50 names
   skipped:{buildable:<hits looked through>, foliage:<tree/bush hits looked through>},
   waterVolumes:<water volumes in the world>, ms:<game thread time>}
  ```
  `k`: 0 = nothing hit (z = 0), 1 = landscape, 2 = other static ground (rocks, cliffs, foliage rocks), 3 = water (the hit is inside /
  under an `AFGWaterVolume` or a physics volume with `bWaterVolume`, tested 10 cm above the hit; or the hit mesh/actor is named *Water*).
* Runs on the game thread; 65536 points take a few seconds and stall the server for that long, so ask for ~128x128 chunks if it's busy.

## `POST /api/admin/spawn`
```
{tag: "city1",                 // 1-40 of A-Z a-z 0-9 - _
 dryRun: false,
 pieces: [{c: "/Game/FactoryGame/Buildable/Building/Foundation/PolishedConcreteSet/Build_Foundation_ConcretePolished_8x1.Build_Foundation_ConcretePolished_8x1_C",
           t: [x, y, z, qx, qy, qz, qw],     // absolute world transform (quaternion is normalised; all zeros → no rotation)
           r: "<recipe class path>",          // optional: else a loaded recipe that builds c is looked up
           s: "/Game/FactoryGame/Buildable/-Shared/Customization/Swatches/SwatchDesc_Slot6.SwatchDesc_Slot6_C",   // optional
           sign: {text, fg:[r,g,b,a], bg:[r,g,b,a], emissive, icon,   // optional, widget signs only; colours 0..1 (or 0..255)
                  elements:{"<text element name>": "text"},          // optional: exact elements, overrides text
                  layout: "<prefab layout widget class path>"}}]}    // optional: else the sign's own / its type's first layout
```
* At most 20000 pieces per call (400 past that). Classes: a full path, or if that doesn't load, just the class name
  (`Build_Foundation_ConcretePolished_8x1_C`) found among loaded classes. Same for `r` and `s`.
* First real call for a tag (or the first after 30 minutes since its last safety save, or after it was undone): safety save
  `BeforeSpawn_<tag>_<date>` FIRST; nothing is placed if it fails (503). Other calls within 30 min reuse it.
* Placed for free, no collision checks, no snapping. Lightweight classes go straight into `AFGLightweightBuildableSubsystem`
  (`AddFromBuildableInstanceData` with transform, built-with recipe, swatch); others are spawned with
  `AFGBuildableSubsystem::BeginSpawnBuildable` → recipe → `FinishSpawning` → swatch (`SetCustomizationData_Native`); widget signs
  then get `SetPrefabSignData` (text, colours, emissive, icon). `text` goes in the sign type's text element containing "Name"
  (else its first one); `icon` in its first icon element.
* Answer:
  ```
  {ok:true, tag, dryRun:false, spawned, lightweight, actors, failedCount,
   failed:[{i, c, why}],                       // first 50; i = index in pieces
   classes:{"Build_X_C": "lightweight"|"actor"},
   signElements:[text element names of the sign type],   // only when a sign was placed
   save:"BeforeSpawn_<tag>_<date>"}
  ```
  dryRun: nothing saved or placed → `{ok:true, tag, dryRun:true, valid, lightweight, actors, failedCount, failed, classes}`.
* Everything placed is recorded in `Saved/AceStats/spawns.json`:
  `{tags:{<tag>:{at, lastAt, save, saves:[...], saveAt, count, undone, actors:[[classPath, actorName, x, y, z]], light:[[classPath, index, x, y, z]]}}}`.
  The record is written on the game thread right after placing, so it's kept even if the web wait (180 s) runs out (then 503).
* Keep calls well under 100 s if they go through Cloudflare (about 5000 pieces per call is safe).
* Admin log action `spawn` (player = tag).

## `GET /api/admin/spawn/history`
→ `{ok:true, list:[{tag, at, lastAt, count, save, saves:[...], undone}]}` newest first. `save` = the tag's first safety save.

## `POST /api/admin/spawn/undo`
* `{tag}` → takes down exactly what the tag placed: actors by name (else the one of that class within 5 cm of where it was put),
  dismantled the game's way, no refund; lightweights by class + index, checked to still be within 5 cm of where they were put
  (else looked for by position in that class, since indices can move after a reload), removed highest index first.
  → `{ok:true, tag, removed, missing, notFound:[[classPath, name|index, x, y, z]] (first 50), save}`. The tag is marked undone.
* `{tag, loadSave:true}` → like area undo: saves `BeforeUndo_<date>` first, then loads the tag's first safety save 2 s later
  (rolls back EVERYTHING since it; everyone goes to the loading screen) → `{ok:true, tag, save, nowSave, msg}`.
* Admin log action `spawnundo`.

## City classes
Lightweight (subsystem, by index): `Build_Foundation_ConcretePolished_8x1_C`, `Build_Foundation_ConcretePolished_8x4_C`,
`Build_FoundationGlass_01_C`, `Build_Wall_8x4_01_C`, `Build_Wall_Window_Thin_8x4_01_C`, `Build_PillarMiddle_Concrete_C`,
`Build_Ramp_8x1_01_C`, `Build_Ramp_Concrete_8x1_C`, `Build_Ramp_Polished_8x1_C` (the polished concrete 1 m ramp).
Actors: `Build_StandaloneWidgetSign_Medium_C`, `Build_StreetLight_C`. (Check `classes` in a dryRun answer: it says what the server sees.)
Paths: polished concrete pieces are in `/Game/FactoryGame/Buildable/Building/Foundation/PolishedConcreteSet/`;
ramps `.../Building/Ramp/Build_Ramp_8x1_01`, concrete `.../Foundation/ConcreteSet/Build_Ramp_Concrete_8x1`;
glass foundation `.../Building/Foundation/Build_FoundationGlass_01`; walls `.../Building/Wall/`; pillar
`.../Building/Foundation/Build_PillarMiddle_Concrete`; sign `/Game/FactoryGame/Buildable/Factory/SignDigital/Build_StandaloneWidgetSign_Medium`;
light `/Game/FactoryGame/Buildable/Factory/StreetLight/Build_StreetLight`.


# What 1.8.1 changes: the ground trace fix

On Apex 1.8.0 answered z = 300000, k = 2 for every point: the object-type trace "hit" a map-wide `FGDamageOverTimeVolume` right at the
start. 1.8.1 looks through (and keeps going down past) every hit that is an `AVolume` (any kind: damage, water, kill, post process,
trigger; ignored for every later point too), that the trace starts inside (`bStartPenetrating`), or whose component blocks neither
pawns nor WorldStatic. Water is still k = 3 by testing whether the ground hit is inside a water volume, never by stopping on one.
* `GET /api/admin/ground` answer: `skipped` is now `{buildable, foliage, volume}` (`volume` = hits looked through for the reasons above).
* `&debug=1`: adds `debug:[{actor, component, componentClass, z, blocking, startPenetrating, volume}]`, every raw hit of the FIRST point
  (x0, y0), top down, including the ones looked through. Everything else in the answer is unchanged.
* Server log at start: `ACE Stats 1.8.1: spawn + ground routes`. Spawn, history and undo are unchanged from 1.8.0.


# What 1.8.2 adds: the world's paint colour slots (`AceStatsColors.cpp`)

Admin key as usual; `X-Robots-Tag: noindex`. Slots 0..17. Colours are sRGB hex, as the in-game Customizer shows them.
* `GET /api/admin/colors` → `{ok:true, slots:[{slot, primary:"#rrggbb", secondary:"#rrggbb", finish:"<paint finish class path or empty>"}]}` (18 entries).
* `POST /api/admin/colors {slots:[{slot, primary?:"#rrggbb", secondary?:"#rrggbb", finish?:"<PaintFinishDesc class path>"}], force?:false}`
  → `{ok:true, set:[{slot, primary, secondary, finish}], before:[{same, as they were}], ignored?:["metallic","roughness"]}`.
  Fields left out keep the slot's current value. Slots 0-6, 11, 15 and 16 are in use in the world: 400 unless `force:true`.
  Any bad entry (slot out of range, hex not 6 digits) → 400 and nothing is changed.
  Set through `AFGGameState::Server_SetBuildingColorDataForSlot`, the Customizer's own call: stored in the save, replicated to every
  client, and everything already built with that slot is recoloured.
  1.0+ slots have a paint finish (e.g. `/Game/FactoryGame/Buildable/-Shared/Customization/PaintFinishes/Metals/PaintFinishDesc_Chrome.PaintFinishDesc_Chrome_C`),
  not metallic / roughness numbers: those two fields are accepted but ignored and listed in `ignored`.
* Admin log action `colors`. Server log at start: `ACE Stats 1.8.2: spawn + ground + colour slot routes`.

## 1.8.2: custom paint on `POST /api/admin/spawn` pieces
New optional piece fields (as a blueprint keeps them in `mCustomizationData`):
* `cp:[r,g,b]`, `cs:[r,g,b]`: primary / secondary LINEAR colours, passed on exactly (negative and > 1 allowed, e.g. -20 for deep black).
  With either, the swatch becomes `/Game/FactoryGame/Buildable/-Shared/Customization/Swatches/SwatchDesc_Custom.SwatchDesc_Custom_C`
  and the colours go in `OverrideColorData` (a colour not sent stays black, so send both). `s` is ignored then.
* `pat`: pattern class path (e.g. `/Game/FactoryGame/Buildable/-Shared/Customization/Patterns/Pathways/PatternDesc_PathStraight.PatternDesc_PathStraight_C`),
  `pr`: its rotation (0-255, `PatternRotation`).
* `mat`: material descriptor class path (`MaterialDesc`). `fin`: paint finish class path (`OverrideColorData.PaintFinish`,
  e.g. `.../PaintFinishes/Metals/PaintFinishDesc_CarbonSteel.PaintFinishDesc_CarbonSteel_C`).
* Applied to the customisation data before the piece is made (lightweights: in the instance data) or right after it's spawned (actors:
  `SetCustomizationData_Native`). Unknown pattern / material / finish → that piece fails with the reason.
* Every spawn answer (dryRun too) now also has `customPaint` (true if the custom swatch exists on the server), `customSwatch` (its path)
  and `painted` (pieces that asked for any swatch / paint).
