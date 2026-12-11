# Hand-built Hangout rooms for Minecraft

Each ACE Hangout room gets its own Minecraft build. ACE Link pastes all of them into the Hangout map world
(`ace_hangout`) in a row and links their doors. Walking into a door teleports you to the room it leads to, so rooms
only need the **right doors on the right walls**. They don't need to line up or match the web Hangout exactly. Make
each one look like a proper Minecraft build of that room: same purpose, same main pieces, same mood.

One thread per room. A room is **one Python file**, `minecraft/rooms/<id>.py`, that uses `lib.py` and writes
`minecraft/rooms/<id>.json` (commit both) plus a preview picture in `minecraft/rooms/preview/<id>.png` (check it,
don't commit it). Run it with `python minecraft/rooms/<id>.py`. `_example.py` shows every part of `lib.py`.

Until a room has a `.json`, the map uses the automatic block copy of the web room. Rooms can land one at a time.

## Rules

- **Size:** up to 64 x 64 blocks across (x = east, z = south) and 32 high. The Hallway, Studio and Town Square may be
  bigger on their long side (`BIG_ROOMS` in lib.py). Aim for roughly 2 blocks per Hangout metre, so rooms feel the
  same size as on the web.
- **Floor:** y = 0 is the floor layer. People stand at y = 1. Keep a ceiling (except Town Square, which is outdoors:
  give it a ground layer and no ceiling, and don't build past its edges).
- **Coordinates:** x 0..w-1 runs west to east and z 0..d-1 runs north to south. North is up in the preview.
- **Doors:** `r.door(wall, at, to)` cuts a 3 wide x 4 tall opening and marks it. Use exactly the doors in the table
  below, on the wall it says. Keep the 2 blocks inside each door clear, because that's where people arrive.
  `frame=` adds a frame round it. The Hallway's door to `mcworld` goes to the real linked Minecraft World region.
- **Spawn:** `r.spawn(x, 1, z, facing)`, in the open, facing into the room.
- **Game stations:** `r.use(x, y, z, game=...)` or `table=...` on the block people right-click (a cabinet front, a
  table top). A live label floats over it and right-clicking opens the chest menu. Only these work from Minecraft
  (others get a cabinet but no `use`):
  - games: `poker`, `trivia`, `bigboard`, `summit`, `crown`, `bingo`
  - casino tables: `casino-holdem-1`, `casino-holdem-2`, `casino-blackjack-1`, `casino-blackjack-2`,
    `casino-roulette-1`, `casino-wheel-1`, `casino-baccarat-1`, `casino-craps-1`, `casino-slots`,
    `casino-videopoker`. Several slot or video poker machines can share one code.
- **Screens:** `r.screen(x, y, z, facing, w, h, kind=...)` hangs w x h item frames with maps on a wall. (x, y, z) is
  the top-left frame as you look at it, in the air in front of the wall. Frames go right and down from there.
  - `kind="screen"` is live and redrawn every few seconds. With `game=` (a game id or table code from the list
    above) it shows that table: playing or waiting, who's seated, how many are watching. Without `game=` it shows who's
    in this room (from every world) and the room's live tables. Put one by each game cabinet or table, and a big
    one (4 x 2 or more) as the room's main board.
  - `kind="picture", img="<file>.png"` shows a picture from `hangout/export/img/` (the web Hangout's own posters,
    paintings and signs; the export lists them under `img` in `hangout/export/<room>.json`).
  - Use screens instead of big floating text. `r.text()` is only for small labels (a word or two).
- **Blocks:** any Paper 26.2 block state, e.g. `"dark_oak_stairs[facing=north,half=bottom]"`,
  `"lantern[hanging=true]"`, `"oak_slab[type=top]"`. Light it properly with lanterns, glowstone, sea lanterns,
  froglights, candles or light blocks (`light[level=12]`); the world has no daylight inside rooms.
  `r.set()` checks every block against the 26.x block list (blocks.py + blocks.json) and stops on a name or property
  Minecraft doesn't have, because the plugin pastes unknown blocks as white concrete. Renamed blocks are fixed for you
  (`chain` is `iron_chain` now). `python check_all.py` checks every saved room.
- **Don't use:** chests or anything else with an inventory, redstone that needs power, fire, lava, water, TNT,
  command blocks, beds, or anything with gravity left floating (sand, gravel, concrete powder, anvils). No entities,
  armour stands or item frames except through `screen()`. No obsidian or magma standing in for screens.
- **Run `save()` and fix whatever `check()` says** (doors blocked, spawn inside a block). Then look at the preview:
  the floor plan and all four walls.

## The rooms

The web Hangout room is the reference: `hangout/rooms/<id>.js` (how it's built), `hangout/export/<id>.json` (every
shape with its colour, and its doors, seats, uses and signs), and `hangout/ROOMS.md`.

| id | Room | Doors (wall: leads to) | Stations | Notes |
| --- | --- | --- | --- | --- |
| `lounge` | Lounge | east: arcade, west: trophies, north: casino, south: hallway | none | The hub. Sofas, fireplace, a big welcome screen (live, no game). |
| `arcade` | Arcade | west: lounge | games `poker`, `trivia`, `bigboard`, `summit`, `crown` (cabinets for the rest of the web arcade are decoration) | Rows of arcade cabinets with a live screen each, neon, DJ booth, snack bar. |
| `trophies` | Trophy Room | east: lounge | none | Trophy cases, banners, a leaderboard board (live screen). |
| `casino` | Casino | south: lounge | every casino table code (10 slots, 3 video poker) | Real tables with felt (wool/carpet), a cashier, a High Rollers board (live screen). |
| `hallway` | Hallway | south: lounge, north: cinema, west: tabletop, maproom, history, townsquare, cardroom; east: studio, dubbooth, dungeon, chessroom, mcworld | none | A long corridor with a labelled door every few blocks (the web Hallway's order, south to north). |
| `cinema` | Cinema | west: hallway | none | Stadium seating and a huge screen (big live screen). |
| `tabletop` | Tabletop | south: hallway | none | A D&D table with chairs in a candle-lit study. |
| `studio` | Game Show Studio | south: hallway | games `trivia`, `bigboard`, `summit` | A TV studio set: podiums, a host desk, audience seats, big screens. |
| `maproom` | Campaign Map Room | south: hallway | none | A war table with a big map, shelves, candles. |
| `dubbooth` | Dub Off Booth | south: hallway | none | A glass recording booth, mics, crowd seats, a screen. |
| `history` | History Hall | south: hallway | none | A corridor of month-by-month plaques (live screens along the walls). |
| `dungeon` | Walk-in Dungeon | south: hallway | none | A stone dungeon room: pillars, torches, a door to nowhere. |
| `townsquare` | Town of ACE Square | south: hallway | none | Outdoors: a village square with houses in a ring, a gallows in the middle, trees. Up to 96 x 96. |
| `chessroom` | Chess Room | south: hallway | none | Three chess tables (black and white checkerboards), bookshelves, armchairs. |
| `cardroom` | Card Room | south: hallway | games `poker` (2 tables), `canasta` (2 tables: decoration only, no `use`) | Green felt card tables with chairs, a bar, a fireplace. |

Room names come from the web Hangout. Door labels are drawn over each doorway by the plugin, so don't write them yourself.
