"""The Lounge: the Hangout's hub. A warm clubhouse living room with a fireplace corner, a reading nook, a bar and a
pool table round a central rug, and the big live welcome screen over the Casino door.
python minecraft/rooms/lounge.py  (SPEC.md)"""
from lib import Room

W, H, D = 52, 13, 44                  # 26 x 22 m web room at 2 blocks per metre; y 12 is the ceiling
CX, CZ = 26, 22                       # door centres / the room's crossing
r = Room("lounge", "Lounge", w=W, h=H, d=D)

WOOD = "dark_oak_planks"
TRIM = "stripped_dark_oak_wood"
PANEL = "mud_bricks"                  # warm plaster-coloured upper walls
LEATHER = "mangrove"                  # red-brown leather sofas


def log(axis):
    return f"stripped_dark_oak_log[axis={axis}]"


# ---- Floor: dark oak boards with spruce banding, a darker border ---------------------------------------------------
r.floor(WOOD)
for z in range(D):
    for x in range(W):
        if (x + 2 * (z // 4)) % 8 == 0:
            r.set(x, 0, z, "spruce_planks")
r.fill(1, 0, 1, W - 2, 0, 1, TRIM); r.fill(1, 0, D - 2, W - 2, 0, D - 2, TRIM)
r.fill(1, 0, 1, 1, 0, D - 2, TRIM); r.fill(W - 2, 0, 1, W - 2, 0, D - 2, TRIM)

# ---- Walls: panelled wainscot, a trim rail, plaster above, coffered ceiling ---------------------------------------
r.walls(WOOD, ceiling="spruce_planks")
for y in range(4, 11):
    for x in range(W):
        r.set(x, y, 0, PANEL); r.set(x, y, D - 1, PANEL)
    for z in range(D):
        r.set(0, y, z, PANEL); r.set(W - 1, y, z, PANEL)
for x in range(W):
    r.set(x, 4, 0, TRIM); r.set(x, 4, D - 1, TRIM); r.set(x, 11, 0, TRIM); r.set(x, 11, D - 1, TRIM)
for z in range(D):
    r.set(0, 4, z, TRIM); r.set(W - 1, 4, z, TRIM); r.set(0, 11, z, TRIM); r.set(W - 1, 11, z, TRIM)
# ceiling beams (a grid every 8 blocks, lined up on the door axes) with lights tucked between them
for x in range(2, W - 1, 8):
    r.fill(x, 11, 1, x, 11, D - 2, log("z"))
for z in range(6, D - 1, 8):
    r.fill(1, 11, z, W - 2, 11, z, log("x"))

# ---- Doors (exactly the spec's four) -------------------------------------------------------------------------------
FRAME = "polished_deepslate"
r.door("north", at=CX, to="casino", frame=FRAME)
r.door("south", at=CX, to="hallway", frame=FRAME)
r.door("east", at=CZ, to="arcade", frame=FRAME)
r.door("west", at=CZ, to="trophies", frame=FRAME)
# The rooms sit apart in a void world, so an open doorway looks out onto sky. Close the outer layer of each opening
# with a dark backdrop: walking up to it still takes you through (the plugin's door trigger reaches 1.4 blocks in).
for d in r.doors:
    wx, wz = int(d["x"]), int(d["z"])
    for k in (-1, 0, 1):
        x, z = (wx, wz + k) if d["wall"] in ("east", "west") else (wx + k, wz)
        r.fill(x, 1, z, x, 4, z, "black_concrete")


# ---- Pillars with lantern sconces along the walls (kept clear of doors, the screen and the fireplace) --------------
def pillar(x, z, out):
    """A log pillar against the wall at (x, z); `out` is the direction into the room."""
    r.fill(x, 1, z, x, 10, z, log("y"))
    ox, oz = {"south": (0, 1), "north": (0, -1), "east": (1, 0), "west": (-1, 0)}[out]
    back = {"south": "north", "north": "south", "east": "west", "west": "east"}[out]
    r.set(x + ox, 6, z + oz, f"dark_oak_stairs[facing={back},half=top]")
    r.set(x + ox, 7, z + oz, "lantern[hanging=false]")


for x in (2, 18, 34, 49):
    pillar(x, 1, "south")
for x in (34, 49):
    pillar(x, D - 2, "north")
for z in (6, 38):
    pillar(1, z, "east")
    pillar(W - 2, z, "west")
pillar(1, 30, "east")
pillar(W - 2, 14, "west")

# ---- North wall: the big live welcome screen over the Casino door, backlit frosted windows each side ---------------
SX1, SX2, SY1, SY2 = 21, 31, 10, 6           # frame box (screen inside it: x 22..30, y 9..7)
r.box(SX1, SY2, 1, SX2, SY1, 1, "polished_blackstone", hollow=True)
r.clear(SX1 + 1, SY2 + 1, 1, SX2 - 1, SY1 - 1, 1)
r.screen(SX1 + 1, SY1 - 1, 1, facing="south", w=SX2 - SX1 - 1, h=SY1 - SY2 - 1, kind="screen")
for x in range(SX1, SX2 + 1, 2):             # a row of little bulbs along the top, theatre-style
    r.set(x, SY1 + 1, 1, "end_rod[facing=down]")

for x1 in (7, 37):                           # frosted windows: glowing froglight behind glass panes
    x2 = x1 + 7
    for x in range(x1, x2 + 1):
        for y in range(5, 10):
            r.set(x, y, 0, "pearlescent_froglight")
            r.set(x, y, 1, "white_stained_glass_pane[east=true,west=true]")
        r.set(x, 4, 1, "dark_oak_slab[type=top]")   # sill
        r.set(x, 10, 1, "dark_oak_slab[type=bottom]")
    for x in range(x1, x2 + 1, 2):
        for y in range(5, 10):
            r.set(x, y, 1, "dark_oak_fence")          # mullions
    for y in range(5, 10):
        r.set(x1 - 1, y, 1, TRIM); r.set(x2 + 1, y, 1, TRIM)
    for x in range(x1 + 1, x2, 2):                    # planters under each window
        r.set(x, 1, 2, "dark_oak_trapdoor[facing=south,half=bottom,open=true]")
    r.fill(x1, 1, 1, x2, 1, 1, "moss_block")
    for x in range(x1, x2 + 1, 2):
        r.set(x, 2, 1, "potted_red_tulip" if x % 4 else "potted_fern")

# ---- Centre: round rug under a chandelier, where the two aisles cross -------------------------------------------------
for dz in range(-6, 7):
    for dx in range(-6, 7):
        d2 = dx * dx + dz * dz
        if d2 <= 40:
            r.set(CX + dx, 1, CZ + dz, "red_carpet" if d2 > 30 or d2 < 7 else
                  ("yellow_carpet" if 12 <= d2 <= 18 else "brown_carpet"))
r.fill(CX, 10, CZ, CX, 10, CZ, "iron_chain[axis=y]")
r.fill(CX - 3, 9, CZ, CX + 3, 9, CZ, "iron_chain[axis=x]")
r.fill(CX, 9, CZ - 3, CX, 9, CZ + 3, "iron_chain[axis=z]")
r.set(CX, 9, CZ, "stripped_dark_oak_wood")
for (x, z) in ((CX - 3, CZ), (CX + 3, CZ), (CX, CZ - 3), (CX, CZ + 3)):
    r.set(x, 9, z, "stripped_dark_oak_wood")
    r.set(x, 8, z, "lantern[hanging=true]")
    r.set(x, 10, z, "candle[candles=3,lit=true]")
r.set(CX, 8, CZ, "iron_chain[axis=y]")
r.set(CX, 7, CZ, "lantern[hanging=true]")


# ---- Furniture helpers ----------------------------------------------------------------------------------------------
def sofa(x1, z1, x2, z2, faces, wood=LEATHER):
    """A row of stair seats (looking `faces`) with open-trapdoor arms at both ends."""
    back = {"north": "south", "south": "north", "east": "west", "west": "east"}[faces]
    r.fill(x1, 1, z1, x2, 1, z2, f"{wood}_stairs[facing={back},half=bottom]")
    if x1 == x2:          # runs north-south: arms on the north and south ends
        r.set(x1, 1, min(z1, z2) - 1, "dark_oak_trapdoor[facing=north,half=bottom,open=true]")
        r.set(x1, 1, max(z1, z2) + 1, "dark_oak_trapdoor[facing=south,half=bottom,open=true]")
        for z in range(min(z1, z2), max(z1, z2) + 1):
            r.seat(x1, 1, z, faces)
    else:
        r.set(min(x1, x2) - 1, 1, z1, "dark_oak_trapdoor[facing=west,half=bottom,open=true]")
        r.set(max(x1, x2) + 1, 1, z1, "dark_oak_trapdoor[facing=east,half=bottom,open=true]")
        for x in range(min(x1, x2), max(x1, x2) + 1):
            r.seat(x, 1, z1, faces)


def rug(x1, z1, x2, z2, inner, edge):
    r.fill(x1, 1, z1, x2, 1, z2, edge)
    r.fill(x1 + 1, 1, z1 + 1, x2 - 1, 1, z2 - 1, inner)


def side_table(x, z):
    r.set(x, 1, z, "dark_oak_fence")
    r.set(x, 2, z, "candle[candles=2,lit=true]")


def lamp(x, z):
    """A floor lamp: a fence post with a lantern on top."""
    r.fill(x, 1, z, x, 2, z, "dark_oak_fence")
    r.set(x, 3, z, "lantern[hanging=false]")


def plant(x, z):
    r.set(x, 1, z, "potted_flowering_azalea_bush")


def big_plant(x, z):
    r.set(x, 0, z, "moss_block")
    r.set(x, 1, z, "flowering_azalea")
    r.set(x, 2, z, "flowering_azalea_leaves[persistent=true]")


# ---- NW: fireplace corner ---------------------------------------------------------------------------------------------
FZ = 12                                          # fireplace centre on the west wall
r.fill(1, 1, FZ - 4, 2, 10, FZ + 4, "bricks")    # chimney breast
r.fill(1, 1, FZ - 4, 2, 1, FZ + 4, "polished_deepslate")
r.fill(1, 2, FZ - 2, 2, 4, FZ + 2, "polished_blackstone_bricks")  # firebox surround
r.clear(2, 1, FZ - 1, 2, 3, FZ + 1)              # the opening
r.fill(1, 1, FZ - 1, 1, 3, FZ + 1, "polished_blackstone")
r.fill(1, 1, FZ - 1, 1, 1, FZ + 1, "ochre_froglight")          # embers glowing at the back
r.fill(2, 1, FZ - 1, 2, 1, FZ + 1, "stripped_spruce_log[axis=z]")  # logs on the grate
r.set(2, 2, FZ - 1, "orange_candle[candles=4,lit=true]")
r.set(2, 2, FZ, "red_candle[candles=3,lit=true]")
r.set(2, 2, FZ + 1, "orange_candle[candles=4,lit=true]")
r.fill(3, 1, FZ - 2, 3, 1, FZ + 2, "polished_deepslate_slab[type=bottom]")   # hearth
r.fill(3, 5, FZ - 4, 3, 5, FZ + 4, "dark_oak_slab[type=bottom]")             # mantel shelf (on the breast's face)
r.fill(2, 5, FZ - 4, 2, 5, FZ + 4, "polished_blackstone_bricks")
r.set(3, 6, FZ - 3, "candle[candles=3,lit=true]"); r.set(3, 6, FZ + 3, "candle[candles=3,lit=true]")
r.set(3, 6, FZ, "lantern[hanging=false]")
r.set(3, 6, FZ - 1, "potted_dead_bush"); r.set(3, 6, FZ + 1, "potted_dead_bush")

rug(5, 5, 15, 19, "red_carpet", "brown_carpet")
r.fill(8, 1, FZ - 1, 9, 1, FZ + 1, "dark_oak_slab[type=bottom]")     # low coffee table
sofa(13, FZ - 3, 13, FZ + 3, "west")                                 # main sofa facing the fire
sofa(7, 6, 10, 6, "south")                                           # loveseats either side
sofa(7, 18, 10, 18, "north")
side_table(13, FZ - 5); side_table(13, FZ + 5)
lamp(16, 5); lamp(16, 19)
plant(4, 4); plant(4, 20)

# ---- NE: reading nook with bookshelves -------------------------------------------------------------------------------
for z in range(2, 18):
    if r.get(W - 2, 1, z) == "minecraft:air":
        r.fill(W - 2, 1, z, W - 2, 3, z, "bookshelf")
        r.set(W - 2, 4, z, "dark_oak_slab[type=bottom]")
for z in (4, 9, 16):
    r.set(W - 2, 5, z, "lantern[hanging=false]") if r.get(W - 2, 5, z) == "minecraft:air" else None
for z in (3, 8, 12, 17):
    r.set(W - 2, 5, z, "candle[candles=2,lit=true]") if r.get(W - 2, 5, z) == "minecraft:air" else None
rug(36, 5, 46, 16, "green_carpet", "brown_carpet")
r.fill(40, 1, 9, 42, 1, 11, "spruce_trapdoor[facing=north,half=top,open=false]")   # reading table
r.set(41, 2, 10, "lantern[hanging=false]")
sofa(40, 7, 42, 7, "south")
sofa(40, 13, 42, 13, "north")
sofa(38, 9, 38, 11, "east")
sofa(44, 9, 44, 11, "west")
lamp(36, 5); lamp(46, 16)
big_plant(31, 3)
plant(36, 16); plant(46, 5)

# ---- SW: the bar -------------------------------------------------------------------------------------------------------
BX1, BX2 = 4, 19
# back bar against the south wall: cabinet, a glowing shelf of "bottles" (lit candles), a mirror-dark panel
r.fill(BX1, 1, D - 2, BX2, 1, D - 2, WOOD)
r.fill(BX1, 2, D - 2, BX2, 2, D - 2, "polished_deepslate")
r.fill(BX1, 3, D - 2, BX2, 7, D - 2, "polished_blackstone")
r.fill(BX1, 5, D - 2, BX2, 5, D - 2, "dark_oak_slab[type=top]")
cols = ["red", "orange", "yellow", "lime", "light_blue", "purple", "green", "brown"]
for i, x in enumerate(range(BX1, BX2 + 1)):
    r.set(x, 3, D - 2, f"{cols[i % len(cols)]}_candle[candles={1 + i % 4},lit=true]")
    r.set(x, 6, D - 2, f"{cols[(i + 3) % len(cols)]}_candle[candles={1 + (i + 2) % 4},lit=true]")
r.fill(BX1, 8, D - 2, BX2, 8, D - 2, "dark_oak_slab[type=bottom]")
for x in (BX1 - 1, BX2 + 1):
    r.fill(x, 1, D - 2, x, 8, D - 2, log("y"))
r.text((BX1 + BX2) // 2, 9.2, D - 1, "THE BAR", facing="north", size=0.9, colour="#e0b65a")
# the counter, with a footrail and stools
CZB = D - 7
r.fill(BX1, 1, CZB, BX2, 1, CZB, "stripped_dark_oak_wood")
r.fill(BX1, 2, CZB, BX2, 2, CZB, "polished_deepslate_slab[type=bottom]")
r.fill(BX1, 1, CZB, BX1, 1, D - 3, "stripped_dark_oak_wood")
r.fill(BX1, 2, CZB, BX1, 2, D - 3, "polished_deepslate_slab[type=bottom]")
r.clear(BX1, 1, D - 4, BX1, 2, D - 3)              # a gap at the end to walk behind the bar
for x in range(BX1 + 1, BX2 + 1, 2):
    r.set(x, 1, CZB - 2, "dark_oak_trapdoor[facing=north,half=top,open=false]")
    r.seat(x, 1, CZB - 2, "south")
for x in range(BX1 + 2, BX2, 4):                    # pendant lights over the counter
    r.fill(x, 8, CZB, x, 11 if r.get(x, 11, CZB) == "minecraft:air" else 10, CZB, "iron_chain[axis=y]")
    r.set(x, 7, CZB, "lantern[hanging=true]")
# two little round tables in front of the bar
for (tx, tz) in ((8, 28), (15, 28)):
    r.set(tx, 1, tz, "dark_oak_fence")
    r.set(tx, 2, tz, "spruce_pressure_plate")
    for (dx, dz, f) in ((-1, 0, "east"), (1, 0, "west"), (0, -1, "south"), (0, 1, "north")):
        r.set(tx + dx, 1, tz + dz, f"spruce_stairs[facing={ {'east':'west','west':'east','south':'north','north':'south'}[f] },half=bottom]")
        r.seat(tx + dx, 1, tz + dz, f)
plant(3, 26); plant(21, 41)

# ---- SE: pool table, dartboard -----------------------------------------------------------------------------------------
PX1, PX2, PZ1, PZ2 = 38, 42, 28, 37
r.fill(PX1, 1, PZ1, PX2, 1, PZ2, "stripped_dark_oak_wood")
r.fill(PX1 + 1, 1, PZ1 + 1, PX2 - 1, 1, PZ2 - 1, "green_wool")
for x in (PX1, PX2):
    for z in range(PZ1 + 1, PZ2):
        r.set(x, 2, z, f"dark_oak_slab[type=bottom]")
for z in (PZ1, PZ2):
    for x in range(PX1 + 1, PX2):
        r.set(x, 2, z, f"dark_oak_slab[type=bottom]")
for (x, z) in ((PX1, PZ1), (PX2, PZ1), (PX1, PZ2), (PX2, PZ2), (PX1, (PZ1 + PZ2) // 2), (PX2, (PZ1 + PZ2) // 2)):
    r.set(x, 1, z, "black_concrete")                 # pockets
    r.set(x, 2, z, "air")
for z in (30, 33, 35):                               # billiard lights
    r.fill(40, 8, z, 40, 11 if r.get(40, 11, z) == "minecraft:air" else 10, z, "iron_chain[axis=y]")
    r.set(40, 7, z, "lantern[hanging=true]")
rug(35, 26, 45, 39, "gray_carpet", "black_carpet")
r.fill(PX1, 1, PZ1, PX2, 1, PZ2, "stripped_dark_oak_wood")
# the rug went down after the table: put the table back over it
r.fill(PX1, 1, PZ1, PX2, 1, PZ2, "stripped_dark_oak_wood")
r.fill(PX1 + 1, 1, PZ1 + 1, PX2 - 1, 1, PZ2 - 1, "green_wool")
for (x, z) in ((PX1, PZ1), (PX2, PZ1), (PX1, PZ2), (PX2, PZ2), (PX1, (PZ1 + PZ2) // 2), (PX2, (PZ1 + PZ2) // 2)):
    r.set(x, 1, z, "black_concrete")
# cue rack and high tables along the east wall, a dartboard on the south wall
for z in (29, 30, 31):
    r.fill(W - 2, 1, z, W - 2, 3, z, "dark_oak_fence")
r.fill(W - 2, 4, 28, W - 2, 4, 32, "dark_oak_slab[type=bottom]")
for (tx, tz) in ((48, 35), (48, 40)):
    r.set(tx, 1, tz, "dark_oak_fence")
    r.set(tx, 2, tz, "dark_oak_pressure_plate")
    r.set(tx - 1, 1, tz, "dark_oak_trapdoor[facing=north,half=top,open=false]")
    r.seat(tx - 1, 1, tz, "east")
r.set(44, 3, D - 1, "target")
r.box(43, 2, D - 1, 45, 4, D - 1, "stripped_spruce_wood", hollow=True)
r.set(44, 3, D - 1, "target")
plant(31, 41)
lamp(33, 26)

# ---- Corner greenery and softer light round the edges ------------------------------------------------------------------
for (x, z) in ((3, 2), (48, 2), (3, 41), (48, 41)):
    r.set(x, 0, z, "moss_block")
    r.set(x, 1, z, "flowering_azalea")
for (x, z) in ((22, 17), (30, 17), (22, 27), (30, 27)):  # rug corners: tall lamps marking the crossing
    lamp(x, z)

# a hanging lantern in the middle of each ceiling coffer (skipping the chandelier and anything already hung there)
for x in range(6, W - 1, 8):
    for z in range(10, D - 1, 8):
        if all(r.get(x, y, z) == "minecraft:air" for y in range(7, 12)) and abs(x - CX) + abs(z - CZ) > 4:
            r.set(x, 11, z, "iron_chain[axis=y]")
            r.set(x, 10, z, "lantern[hanging=true]")
# hidden light blocks just above head height over the whole floor (the map world has no daylight inside rooms)
for x in range(3, W - 2, 5):
    for z in range(3, D - 2, 5):
        for y in (3, 4, 5):
            if r.get(x, y, z) == "minecraft:air":
                r.set(x, y, z, "light[level=15]")
                break

r.spawn(CX, 1, 33, facing="north")
r.save()
