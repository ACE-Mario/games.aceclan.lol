# ACE City: a futuristic city baseplate for the ACE Malls

A set of Satisfactory blueprints that together make one big city (about 1.1 km x 1.3 km) the four ACE
Mall blueprints (`../mall/`) stand in. White decks, black roads with glowing centre lines, lamp posts,
glass towers with cyan strips and halos, a 300 m spire in the middle, and a belt route from a central
Resource Exchange out to every mall's plug-ins.

```
node prepare.js "<folder with the ACE Mall .sbp files>"   # only when the malls change -> data/malls.json
node build.js                                             # -> dist/*.sbp + .sbpcfg, summary.json, layout.svg
node preview.js pictures [more .sbp files...]             # pictures (whole city + any file you list)
node ../mall/verify.js "dist/ACE City 1 Hub.sbp"          # reads a file back and checks it
```

## The pieces (dist/)

| File | What it is |
| --- | --- |
| `ACE City 1 Hub` | The middle, 336 m square. Round plaza, the Central Exchange (three stepped round glass floors), the spire (white columns, amber strips, three halos, beacon), ring road, four avenues, a glass tower pair in each quadrant, a Resource Exchange pavilion on each corner. **Place it first.** |
| `ACE City 2 T1-2 arm (std/alts)` | North arm: the Tier 1-2 mall's plot. |
| `ACE City 3 T3-4 arm (std/alts)` | East arm: Tier 3-4. |
| `ACE City 4 T5-6 arm (std/alts)` | South arm: Tier 5-6. |
| `ACE City 5 T7-9 arm (std/alts)` | West arm: Tier 7-9 (its belts are Mk5/Mk6 where a line carries more than 480/min). |
| `ACE City 6 District` | A 352 m skyline district (towers, stepped terraces, plazas, parks, streets). The same file goes in **all four corners** between the arms, turned 90 degrees each time. |

Pick the arm that matches the mall you place: the std arm for the (std) mall, alts for (alts). The mall
outline and the belt ends are different between the two.

`dist/layout.svg` is the plan from above; `dist/summary.json` has every file's size and item cost.

## How to place it

1. **Hub** anywhere flat-ish. Its deck top is the city's street level.
2. **Arms**: each arm's inner end has two white posts with "HUB / LINE UP HERE" signs; the hub has matching
   posts at its corners. Turn the arm so its long side runs away from the hub and line the posts up across
   the join (they stand 2 m either side of it). Arms are the same width as the hub.
3. **Districts**: one in each corner. The "HUB CORNER" post goes to the hub's corner, the two "ARM SIDE"
   posts along the arms.
4. **Malls**: place each mall inside the cyan dashed outline on its arm, entrance rotunda towards the hub.
5. **Belts in**: at the hub corners, beside the Resource Exchange pavilions, each arm has an intake bay:
   one open belt end per raw resource, with a sign over it (what, how much per minute, belt Mk). Bring your
   ore there. Each line climbs onto the skyway along the side of the arm, drops down level with the mall's
   plug-in for it and runs in under the mall's overhang.
6. **Join**: each line ends 3 m short of the mall's own plug-in stub, at an amber mark with a "join to
   mall" sign. Drag one short belt between the two ends.
7. **Fluids** (water, crude oil, nitrogen) aren't piped: a sign on the plot says where each fluid plug-in is
   and how high up.

## How it's made

| File | What it does |
| --- | --- |
| `lib/kit.js` | Shared pieces: deck tiles, round floors (`ring`, `disc`), glowing strips, flat road markings (a sign laid face up), street lights, round walls (`arc`), glass towers, halos, edge rims, alignment posts. Built on the mall generator's writer (`../mall/lib/sbp.js`), sign maker (`arch.js`) and belts/lifts (`parts.js`). |
| `lib/hub.js` | The hub. |
| `lib/arm.js` | One mall's plot + its belt routing. Works in the mall's own coordinates (origin = the mall's, street along +y). |
| `lib/district.js` | The skyline district (seeded, so it's the same every build). |
| `prepare.js` | Joins the mall thread's footprints (`data/footprints.jsonl`) with the rates on the malls' plug-in signs -> `data/malls.json`. |
| `build.js` | Writes everything to `dist/`. |
| `preview.js` | Pictures through the site's blueprint viewer (a sketch: ACE's own models, no paint). |

Pieces: polished concrete foundations, glass foundations, FICSIT walls, thin windows, concrete pillars
(only under the skyways), street lights, medium signs, belts and lifts. All were unlocked in "Losers Inc"
on Jan 1 2027. The glowing strips and road marks are signs and need no power; the street lights light
once a power line reaches them.

## Paint (why the first version came out grey)

A blueprint can't carry custom colours: since update 1.1 the game keeps only which swatch slot a piece
uses (its own blueprints save "custom swatch" with no colour in it), so the first version's colours were
dropped and everything came out plain concrete. Pieces now point at swatch slots of the world they're
placed in (`../mall/lib/sbp.js`, `SLOT` and `WORLD_SLOTS`, read from the server on Jan 1 2027; slots 4-15
weren't used by anything there):

| Use | Slot | Server colour (Jan 1) |
|-----|------|------------------------|
| walls, window frames, glass, street lights | 6 | warm white |
| pavements, mall ground floors | 15 | slate grey |
| roads | 3 | black (same as the person's asphalt roads) |
| plaza, tower floors, mall slabs | Concrete swatch | concrete |
| parks (none on decks yet) | 5 | olive |

Change a slot's colour in the Customizer and the whole city follows. Typing values above 1 (like 10) in the
colour boxes is how concrete goes properly white. Solid walls are FICSIT walls, because concrete walls
stay grey whatever colour they get. Signs keep their own colours (those do survive in a blueprint).

## Costs

Every foundation costs 5 concrete and walls 2 each, so the whole city (hub, four std arms, the district four
times) is about 171,000 concrete, 32,000 steel plates, 28,000 quartz crystal and 26,000 silica, plus
4,600 quickwire for the street lights (signs cost 5 each; strips and road marks are
dashed to keep that down). Per-file costs are in `dist/summary.json`. Place it piece by piece (the Dimensional Depot
helps).

## Not done yet

* Fluids aren't routed (pumps + pipes want their own planning).
* Not tried in game yet: the alignment posts are how the pieces line up; blueprints snap to the 8 m grid
  when aimed at a foundation, so once one post pair is right the rest follow.
