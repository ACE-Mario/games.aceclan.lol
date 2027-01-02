# ACE Mall: giant "factory of factories" blueprints

Makes one huge Satisfactory blueprint per tier pair. You plug in the raw resources, and every part of
that tier is made and put into its own storage box (a "shop") along a glass-roofed street you walk
down to grab parts. The files are ordinary `.sbp` / `.sbpcfg` blueprints that the vanilla game places.

```
npm install                                             # the save-file parser (MIT)
node plan.js specs/tier1-2.targets.json > specs/tier1-2.json   # how many machines, what clock
node build.js specs/tier1-2.json out                    # -> out/ACE Mall T1-2 (std).sbp + (alts).sbp
node verify.js "out/ACE Mall T1-2 (std).sbp"            # reads it back and checks it
node preview.js "out/ACE Mall T1-2 (std).sbp" out/pics  # pictures, using the site's blueprint preview
```

`npm run t12` does the whole Tier 1-2 chain.

## Two versions of every tier

A blueprint lists every recipe inside it, and the game won't let you place it until all of them are
unlocked. So each tier comes out twice:

* **(std)**: default recipes only, places as soon as the tier's buildings are unlocked.
* **(alts)**: the better alternate recipes (fewer machines, less ore). Needs those alternates unlocked.

## Files

| File | What it does |
| --- | --- |
| `plan.js` | Targets file -> spec. Works demand back from the shop rates to the ore, rounds machines up, runs every machine in a group at the same clock. Adds one plug-in belt per belt's worth of each raw input. |
| `build.js` | Spec -> blueprint files (both versions, or `--variant standard\|alt`, `--bare` = no building). |
| `lib/mall.js` | The factory: machines, shops, belts, lifts, splitters, mergers, power. See the drawing at the top. |
| `lib/fluids.js` | Pipes: one network per fluid per floor. A header behind the machines feeds every pipe input, a header on the collector lane takes every pipe output, a pipe in the gap joins them, the two sides meet across the street past the last group, and fluids nobody on the floor makes (water, crude oil, nitrogen) come in through signed plug-in pipes (one per 600/min). |
| `lib/arch.js` | The building: floors, glass street and roof, Full Frame Window walls, cyan light strips, signs, halo tower. |
| `lib/parts.js` | Belt runs (straight pieces up to 48 m, or one smooth curve), lifts (split above 44 m), splitters/mergers. |
| `lib/sbp.js` | The blueprint writer: clones real objects (`data/templates.json`), names them, links ports, wires power, writes the header (costs, recipe list, designer size). |
| `lib/geo.js` | Quaternion helpers (Unreal axes: x forward, y right, z up, cm). |
| `verify.js` | Parses a file and checks: links go both ways, linked ports touch (within 5 cm), every machine has a recipe and power, nothing passes through a floor. |
| `preview.js` | Angled + top pictures through `satisfactory/blueprints/view3d.js` (ACE's own models, so it's a sketch, not the game's look). |
| `data/` | `classpaths.json` (class -> asset path, from the game's file index), `ports.json` (every port's position and direction, measured in real saves), `templates.json` (one clean object per class), `recipes.json` (from SatisfactoryTools data, MIT), `header_template.json` (version block from a 1.2 blueprint). |
| `extract/` | How the data files were made (needs the person's saves and game install, see each script). |
| `specs/` | Targets and planned specs per tier. |

## Spec format (what `build.js` reads)

```jsonc
{
  "name": "ACE Mall T1-2", "description": "...",
  "tiers": { "belt": 4, "lift": 4, "input": 4, "pipe": 2 },  // belt/lift Mk, plug-in belt Mk, pipe Mk
  "streetLength": 16000,               // cm of street per floor before the next group goes up a floor
  "inputs": [ { "item": "Desc_OreIron_C", "name": "Iron Ore", "rate": 470.75, "lines": 1, "fluid": false } ],
  "liftColumns": 2,                    // optional: lift columns per atrium side (default: as few as fit, up to 4)
  "groups": [                          // one shop each, in any order (recipe order is worked out)
    { "item": "Desc_IronPlate_C", "name": "Iron Plate", "shop": true,
      "standard": { "recipe": "Recipe_IronPlate_C", "building": "Build_ConstructorMk1_C", "count": 8, "clock": 0.9056, "toShop": 40 },
      "alt":      { "recipe": "Recipe_IronPlate_C", "building": "Build_ConstructorMk1_C", "count": 6, "clock": 0.9028, "toShop": 40 } }
  ]
}
```

A targets file (`*.targets.json`) is simpler: `shops` = item -> per minute into its box, `variants.standard`
/ `variants.alt` = item -> recipe. `plan.js` fills in the rest.

## Layout

The street (atrium) runs along +y. Each side has a row of machine groups; their outputs merge into the
shop box facing the street. Each box's output goes across to lifts standing in the open gap between the
glass walkway and the floor edge, up over the machines, and down onto a bus line behind them, with a
splitter and a drop lift at every machine that eats it. Items only flow up or across, so groups are
stacked in recipe order. Raw inputs come in through conveyor-hole walls in the outer wall (signed with
what goes in and how much). Power: one Mk.3 pole per 9 machines, chained; plug your grid into the pole
with the POWER IN sign.

Fluids: groups joined by a fluid they make and eat (oil -> heavy oil residue -> fuel ...) are kept on one
floor, because pipes stay on their floor. A group whose recipe makes only fluids has no shop. A sink
group (`"building": "Build_ResourceSink_C"`, no recipe, `"ins": [[item, per minute]]`) gets fed like any
machine and eats what it's given (use it for byproducts like Petroleum Coke).

Tall malls: each shop's lifts need their own stretch of the atrium for their height. If one side's
column is full, the planner adds columns (4 m more atrium each, up to 4), then gives stuck shops 8 m
more street and plans again, until every lift has room.

## Checked against the person's own blueprints

* Conveyor lifts: the bottom opening faces the lift's local +x (items go in along -x) and items leave
  along the top's +x. Lifts built the other way still link, but look jammed in game (Jan 1 screenshot).
  `verify.js` now checks that items keep their direction at every belt joint; all the person's own
  blueprints pass it.
* A piece cloned from another class's template (windows, glass, polished floors, pillars) must not keep
  that template's build recipe: it made every such piece claim to be a plain foundation.
* Paint: a blueprint keeps only a piece's swatch SLOT, never a custom colour (the game's own 1.1+
  blueprints save "custom swatch" with no colour data; the person's 1.2 ones only use slots). So
  `customization()` in `lib/sbp.js` writes slots (`{ slot: 'white' }`, see `SLOT`/`WORLD_SLOTS`), and an
  old `{ primary }` colour is mapped to the nearest slot of the server's palette. Solid walls are FICSIT
  walls: concrete walls stay grey whatever they're painted. The halo tower and rotunda column are white
  wall shafts (`shaft()` in `lib/arch.js`), not concrete pillars, which read as a bare grey frame in game.

## Not done yet

* A second SOLID output (a byproduct that isn't a fluid) isn't collected; the build warns. Turn it into
  something else in the spec, or feed it to a sink group.
* A fluid made faster than the floor uses it backs up (warned). Add a consumer or a packager + sink.
* Placing a blueprint far bigger than the Mk.3 designer hasn't been tried in game yet.
