"""Campaign Map Room, hand-built for the Minecraft Hangout map. python minecraft/rooms/maproom.py

A candle-lit cartographer's study: a big war table in the middle with a raised 3D map of a made-up coast (sea, cliffs,
a library-fortress on the headland, roads, rivers, forests, snowy peaks), bookshelf walls, a hearth, a chart table with
stools (south-west), a sofa corner (south-east), map drawers by the door and a live board on the north wall.
One door: south wall -> hallway."""
from lib import Room

W, H, D = 41, 13, 37
r = Room("maproom", "Campaign Map Room", w=W, h=H, d=D)
MID = W // 2                                              # 20: door and table line up on this

# ---- Shell ---------------------------------------------------------------------------------------------------------
r.floor("dark_oak_planks")
r.walls("smooth_sandstone", ceiling="dark_oak_planks")
for x in range(W):                                        # wainscot and a top band on the wall itself
    for z in (0, D - 1):
        r.fill(x, 1, z, x, 3, z, "spruce_planks"); r.set(x, 10, z, "spruce_planks"); r.set(x, 11, z, "spruce_planks")
for z in range(D):
    for x in (0, W - 1):
        r.fill(x, 1, z, x, 3, z, "spruce_planks"); r.set(x, 10, z, "spruce_planks"); r.set(x, 11, z, "spruce_planks")
# floor border: a spruce band two blocks in from the walls
for x in range(1, W - 1):
    for z in (1, 2, D - 3, D - 2):
        r.set(x, 0, z, "spruce_planks")
for z in range(1, D - 1):
    for x in (1, 2, W - 3, W - 2):
        r.set(x, 0, z, "spruce_planks")

# ceiling beams + wall pillars (east/west walls every 6 blocks, north/south every 6 from the middle)
PZ = [6, 12, 18, 24, 30]
PX = [8, 14, 26, 32]
for z in PZ:
    r.fill(1, H - 2, z, W - 2, H - 2, z, "stripped_dark_oak_log[axis=x]")
    for x in (1, W - 2):
        r.fill(x, 1, z, x, H - 3, z, "stripped_dark_oak_log[axis=y]")
for x in (1, W - 2):
    r.fill(x, H - 2, 1, x, H - 2, D - 2, "stripped_dark_oak_log[axis=z]")
for z in (1, D - 2):
    r.fill(1, H - 2, z, W - 2, H - 2, z, "stripped_dark_oak_log[axis=x]")
for (x, z) in ((1, 1), (W - 2, 1), (1, D - 2), (W - 2, D - 2)):  # corner posts (closes the 1-block nooks there)
    r.fill(x, 1, z, x, H - 3, z, "stripped_dark_oak_log[axis=y]")
for x in PX:
    for z in (1, D - 2):
        if z == D - 2 and x in (14, 26):                  # the map drawers stand here on the south wall
            continue
        r.fill(x, 1, z, x, H - 3, z, "stripped_dark_oak_log[axis=y]")


def sconce(x, z, into):
    """A lantern on an upside-down stair bracket, on a pillar face. into = the direction of the wall."""
    r.set(x, 4, z, f"dark_oak_stairs[facing={into},half=top]")
    r.set(x, 5, z, "lantern[hanging=false]")


# ---- North wall: the live board, flanked by bookshelves ---------------------------------------------------------------
for x0, x1 in ((2, 7), (9, 13), (27, 31), (33, 38)):
    r.fill(x0, 1, 1, x1, 6, 1, "bookshelf")
    r.fill(x0, 7, 1, x1, 7, 1, "dark_oak_slab[type=bottom]")
for x in (5, 35):
    r.fill(x, 2, 2, x, 6, 2, "ladder[facing=south]")
# board: dark oak frame round a 6 x 3 live screen, a cartography sideboard under it
r.fill(15, 2, 1, 25, 9, 1, "dark_oak_planks")
r.fill(16, 3, 1, 23, 3, 1, "stripped_dark_oak_log[axis=x]")
r.fill(16, 8, 1, 23, 8, 1, "stripped_dark_oak_log[axis=x]")
r.fill(16, 4, 1, 16, 7, 1, "stripped_dark_oak_log[axis=y]")
r.fill(23, 4, 1, 23, 7, 1, "stripped_dark_oak_log[axis=y]")
r.clear(17, 4, 1, 22, 7, 1)                                # the screen hangs on the wall itself
r.screen(17, 7, 1, facing="south", w=6, h=4, kind="screen")
r.text(MID, 9, 1, "THE MAP ROOM", facing="south", size=0.7, colour="#e9c46a")
r.fill(15, 1, 2, 25, 1, 2, "dark_oak_stairs[facing=north,half=top]")
for x in (16, 19, 21, 24):
    r.set(x, 2, 2, "candle[candles=3,lit=true]")
r.set(MID, 2, 2, "potted_fern")
r.fill(15, 1, 1, 25, 1, 1, "cartography_table")
for x in (14, 26):                                         # tall lanterns either side of the board
    r.set(x, 1, 2, "dark_oak_fence")
    r.set(x, 2, 2, "dark_oak_fence")
    r.set(x, 3, 2, "lantern[hanging=false]")

# ---- West wall: bookshelf bays, chart table corner -------------------------------------------------------------------
for z0, z1 in ((2, 5), (7, 11), (13, 17), (19, 23), (25, 29), (31, 34)):
    r.fill(1, 1, z0, 1, 6, z1, "bookshelf")
    r.fill(1, 7, z0, 1, 7, z1, "dark_oak_slab[type=bottom]")
for z in PZ:
    sconce(2, z, "west")
    sconce(W - 3, z, "east")
for x in (8, 32):                                          # 14 and 26 have tall lanterns by the board
    sconce(x, 2, "north")
r.fill(2, 2, 9, 2, 6, 9, "ladder[facing=east]")

# chart table (south-west): top slabs with charts (carpet) and candles, four stools
for x in range(5, 9):
    for z in range(26, 29):
        r.set(x, 1, z, "spruce_slab[type=top]")
r.fill(5, 2, 26, 7, 2, 27, "white_carpet")
r.set(8, 2, 28, "candle[candles=2,lit=true]")
r.set(8, 2, 26, "light_gray_carpet")
for (x, z, f) in ((4, 27, "east"), (9, 27, "west"), (6, 25, "south"), (7, 29, "north")):
    r.set(x, 1, z, f"spruce_stairs[facing={'east' if f=='west' else 'west' if f=='east' else 'north' if f=='south' else 'south'}]")
    r.seat(x, 1, z, f)
# a model ship on a plinth in front of the west shelves
r.fill(4, 1, 15, 4, 1, 19, "polished_deepslate")
r.fill(5, 1, 15, 5, 1, 19, "polished_deepslate_stairs[facing=west]")
r.set(4, 2, 15, "dark_oak_stairs[facing=south]")
r.fill(4, 2, 16, 4, 2, 18, "spruce_slab[type=top]")
r.set(4, 2, 19, "dark_oak_stairs[facing=north]")
r.fill(4, 3, 17, 4, 6, 17, "spruce_fence")
r.fill(4, 3, 16, 4, 3, 16, "spruce_fence")
r.fill(4, 4, 16, 4, 5, 16, "white_wool")
r.fill(4, 4, 18, 4, 5, 18, "white_wool")
r.set(4, 7, 17, "red_banner")  # pennant on the mast top

# ---- East wall: shelves, hearth, sofa corner --------------------------------------------------------------------------
for z0, z1 in ((2, 5), (7, 11)):
    r.fill(W - 2, 1, z0, W - 2, 6, z1, "bookshelf")
    r.fill(W - 2, 7, z0, W - 2, 7, z1, "dark_oak_slab[type=bottom]")
# hearth: a brick chimney breast with glowing embers behind iron bars, mantel with candles
HX = W - 2                                                 # 39
r.fill(HX - 1, 1, 14, HX, H - 3, 22, "bricks")
r.fill(HX - 1, 1, 14, HX - 1, 1, 22, "stone_bricks")
r.clear(HX - 1, 1, 16, HX - 1, 3, 20)                      # firebox opening
r.fill(HX, 1, 16, HX, 2, 20, "shroomlight")                # embers glowing at the back
r.set(HX - 1, 1, 17, "spruce_log[axis=z]"); r.set(HX - 1, 1, 19, "spruce_log[axis=z]")
r.fill(HX - 2, 1, 15, HX - 2, 1, 21, "air")
r.fill(HX - 2, 4, 14, HX - 2, 4, 22, "dark_oak_stairs[facing=east,half=top]")
for z in (15, 17, 19, 21):
    r.set(HX - 2, 5, z, "candle[candles=4,lit=true]")
r.set(HX - 2, 5, 18, "potted_red_mushroom")
r.fill(HX - 2, 1, 14, HX - 2, 3, 14, "stone_bricks")
r.fill(HX - 2, 1, 22, HX - 2, 3, 22, "stone_bricks")
r.fill(HX - 3, 0, 15, HX - 2, 0, 21, "polished_andesite")  # hearth stone
# leather sofa corner (south-east): sofa against the wall, coffee table, armchair, rug
r.fill(29, 1, 25, 38, 1, 34, "green_carpet")
r.fill(30, 1, 26, 37, 1, 33, "brown_carpet")
for z in range(27, 33):
    r.set(38, 1, z, "spruce_stairs[facing=east]")
    r.seat(38, 1, z, "west")
r.fill(39, 1, 26, 39, 2, 33, "stripped_spruce_wood")     # panelling behind the sofa
r.fill(39, 1, 30, 39, 2, 30, "stripped_dark_oak_log[axis=y]")
r.set(38, 1, 26, "dark_oak_trapdoor[facing=north,open=true]")
r.set(38, 1, 33, "dark_oak_trapdoor[facing=south,open=true]")
r.fill(35, 1, 28, 36, 1, 31, "dark_oak_slab[type=top]")
r.set(35, 2, 29, "candle[candles=2,lit=true]")
r.set(36, 2, 30, "potted_azalea_bush")
r.set(32, 1, 29, "spruce_stairs[facing=west]"); r.seat(32, 1, 29, "east")
r.set(32, 1, 30, "spruce_stairs[facing=west]"); r.seat(32, 1, 30, "east")
r.set(32, 1, 28, "dark_oak_trapdoor[facing=north,open=true]")
r.set(32, 1, 31, "dark_oak_trapdoor[facing=south,open=true]")
for z0, z1 in ((25, 29), (31, 34)):
    for z in range(z0, z1 + 1):
        r.set(W - 1, 6, z, "spruce_planks")
r.set(W - 2, 7, 28, "red_wall_banner[facing=west]")
r.set(W - 2, 7, 32, "blue_wall_banner[facing=west]")

# ---- South wall: the door, map drawers either side ------------------------------------------------------------------
r.door("south", at=MID, to="hallway", frame="stripped_dark_oak_log[axis=y]")
r.fill(MID - 1, 5, D - 1, MID + 1, 5, D - 1, "stripped_dark_oak_log[axis=x]")
# The doorway is the room's outer edge, so an open hole would look straight out at the empty sky. Hang a heavy dark drape
# in it instead, with red curtains drawn back either side: walking into it still takes you to the Hallway (the plugin
# goes by how close you are to the doorway), and the 2 blocks inside stay clear.
r.fill(MID - 1, 1, D - 1, MID + 1, 4, D - 1, "black_wool")
for x in (MID - 1, MID + 1):
    r.set(x, 4, D - 2, "red_wall_banner[facing=north]")
for x0, x1 in ((13, 17), (23, 27)):
    r.fill(x0, 1, D - 2, x1, 3, D - 2, "stripped_spruce_wood")
    r.fill(x0, 1, D - 3, x1, 3, D - 3, "spruce_trapdoor[facing=north,open=true]")
    r.fill(x0, 4, D - 2, x1, 4, D - 2, "spruce_slab[type=bottom]")
    r.set(x0 + 1, 5, D - 2, "potted_fern"); r.set(x1 - 1, 5, D - 2, "candle[candles=3,lit=true]")
    r.fill(x0 + 2, 5, D - 2, x0 + 2, 5, D - 2, "lantern[hanging=false]")
for x0, x1 in ((3, 7), (33, 37)):
    r.fill(x0, 1, D - 2, x1, 6, D - 2, "bookshelf")
    r.fill(x0, 7, D - 2, x1, 7, D - 2, "dark_oak_slab[type=bottom]")
# compass rose inlaid in the floor just inside the door
CZ = D - 7
for i in range(-3, 4):
    r.set(MID + i, 0, CZ, "birch_planks"); r.set(MID, 0, CZ + i, "birch_planks")
for i in (-1, 1):
    r.set(MID + i, 0, CZ + i, "stripped_birch_wood"); r.set(MID + i, 0, CZ - i, "stripped_birch_wood")
r.set(MID, 0, CZ - 3, "gold_block")
r.set(MID, 0, CZ, "chiseled_stone_bricks")

# ---- The war table ------------------------------------------------------------------------------------------------------
TX0, TZ0 = 12, 9                                           # table edge (border) corners
TX1, TZ1 = TX0 + 16, TZ0 + 12
# rug round the table
r.fill(TX0 - 3, 1, TZ0 - 3, TX1 + 3, 1, TZ1 + 3, "red_carpet")
for x in range(TX0 - 3, TX1 + 4):
    r.set(x, 1, TZ0 - 2, "yellow_carpet"); r.set(x, 1, TZ1 + 2, "yellow_carpet")
for z in range(TZ0 - 2, TZ1 + 3):
    r.set(TX0 - 2, 1, z, "yellow_carpet"); r.set(TX1 + 2, 1, z, "yellow_carpet")
# border
for x in range(TX0, TX1 + 1):
    r.set(x, 1, TZ0, "stripped_dark_oak_log[axis=x]"); r.set(x, 1, TZ1, "stripped_dark_oak_log[axis=x]")
for z in range(TZ0, TZ1 + 1):
    r.set(TX0, 1, z, "stripped_dark_oak_log[axis=z]"); r.set(TX1, 1, z, "stripped_dark_oak_log[axis=z]")
for (x, z) in ((TX0, TZ0), (TX1, TZ0), (TX0, TZ1), (TX1, TZ1)):
    r.set(x, 1, z, "dark_oak_log")
    r.set(x, 2, z, "candle[candles=4,lit=true]")

MAP = [                                                    # 15 x 11, north at the top
    "~~~~~sgggffmmmm",
    "~~~~sggggffmMmm",
    "~~~sCgdggffmmmm",
    "~~~ssgdgggffmmf",
    "~~~~sgdgrrggfff",
    "~~B~sTddrgggfff",
    "~~~~ssgdrggKgff",
    "~~~~~sgdrgdddff",
    "~~~~~ssgrrgdgmm",
    "~~~~~~sgggrTgmM",
    "~~~~~~ssggggrmm",
]
BASE = {"~": "blue_terracotta", "s": "smooth_sandstone", "g": "moss_block", "f": "moss_block", "m": "stone",
        "M": "stone", "r": "light_blue_terracotta", "d": "coarse_dirt", "C": "stone_bricks", "T": "packed_mud",
        "K": "stone_bricks", "B": "blue_terracotta"}
for j, row in enumerate(MAP):
    for i, ch in enumerate(row):
        x, z = TX0 + 1 + i, TZ0 + 1 + j
        r.set(x, 1, z, BASE[ch])
        if ch == "~" and (i + j) % 2 == 0 and i < 3:
            r.set(x, 1, z, "cyan_terracotta")             # deep water
        if ch == "f":
            r.set(x, 2, z, "oak_leaves[persistent=true]" if (i + j) % 3 else "spruce_leaves[persistent=true]")
        elif ch == "m":
            r.set(x, 2, z, "andesite_slab[type=bottom]" if (i + j) % 2 else "cobblestone_slab[type=bottom]")
        elif ch == "M":
            r.set(x, 2, z, "stone"); r.set(x, 3, z, "snow")
        elif ch == "d":
            r.set(x, 2, z, "brown_carpet")
        elif ch == "T":                                    # a town: little houses
            r.set(x, 2, z, "spruce_slab[type=bottom]")
        elif ch == "B":                                    # a ship at sea
            r.set(x, 2, z, "spruce_trapdoor[half=bottom,facing=north]")
# Candlekeep: a tall tower on the headland with a candle on top
cx, cz = TX0 + 1 + 4, TZ0 + 1 + 2
r.set(cx, 2, cz, "stone_brick_wall"); r.set(cx, 3, cz, "stone_brick_wall"); r.set(cx, 4, cz, "candle[candles=1,lit=true]")
# a keep inland, and the party marker (a red candle) on the road between them
kx, kz = TX0 + 1 + 11, TZ0 + 1 + 6
r.set(kx, 2, kz, "chiseled_stone_bricks"); r.set(kx, 3, kz, "stone_brick_wall")
r.set(TX0 + 1 + 6, 3, TZ0 + 1 + 5, "red_candle[candles=1,lit=true]")
r.set(TX0 + 1 + 6, 2, TZ0 + 1 + 5, "packed_mud")
for (x, z, f) in ((MID, TZ1 + 1, "north"), (MID - 4, TZ1 + 1, "north"), (MID + 4, TZ1 + 1, "north")):
    r.seat(x, 1, z, f)                                     # "look down at the map" spots
# standing lanterns round the table
for (x, z) in ((TX0 - 1, TZ0 - 1), (TX1 + 1, TZ0 - 1), (TX0 - 1, TZ1 + 1), (TX1 + 1, TZ1 + 1)):
    r.set(x, 1, z, "dark_oak_fence"); r.set(x, 2, z, "dark_oak_fence"); r.set(x, 3, z, "lantern[hanging=false]")

# ---- Corners: a reading nook (north-west) and a globe on a stand (north-east) ------------------------------------------
for z in (4, 6):
    r.set(4, 1, z, "spruce_stairs[facing=west]"); r.seat(4, 1, z, "east")
r.set(4, 1, 3, "dark_oak_trapdoor[facing=north,open=true]")
r.set(4, 1, 7, "dark_oak_trapdoor[facing=south,open=true]")
r.set(4, 1, 5, "dark_oak_slab[type=top]"); r.set(4, 2, 5, "lantern[hanging=false]")
r.fill(6, 1, 3, 8, 1, 7, "brown_carpet")
r.set(7, 1, 5, "dark_oak_slab[type=top]"); r.set(7, 2, 5, "candle[candles=2,lit=true]")
GX, GZ = 35, 5
r.set(GX, 1, GZ, "polished_deepslate"); r.set(GX, 2, GZ, "dark_oak_fence")
GLOBE = {(0, 4, 0): "blue_wool", (1, 4, 0): "green_wool", (-1, 4, 0): "blue_wool", (0, 4, 1): "blue_wool",
         (0, 4, -1): "lime_wool", (0, 5, 0): "white_wool", (0, 3, 0): "blue_wool",
         (1, 4, 1): "brown_wool", (-1, 4, -1): "blue_wool"}
for (dx, y, dz), b in GLOBE.items():
    r.set(GX + dx, y, GZ + dz, b)


def chandelier(x, z):
    r.fill(x, 8, z, x, H - 2, z, "iron_chain[axis=y]")
    r.set(x, 7, z, "dark_oak_fence[north=true,south=true,east=true,west=true]")
    for dx, dz, sides in ((1, 0, "west=true"), (-1, 0, "east=true"), (0, 1, "north=true"), (0, -1, "south=true")):
        r.set(x + dx * 2, 7, z + dz * 2, "dark_oak_fence[" + sides + "]")
        mid = {"west=true": "east=true,west=true", "east=true": "east=true,west=true",
               "north=true": "north=true,south=true", "south=true": "north=true,south=true"}[sides]
        r.set(x + dx, 7, z + dz, "dark_oak_fence[" + mid + "]")
        r.set(x + dx * 2, 8, z + dz * 2, "candle[candles=3,lit=true]")
        r.set(x + dx * 2, 6, z + dz * 2, "lantern[hanging=true]")


chandelier(MID - 4, (TZ0 + TZ1) // 2)
chandelier(MID + 4, (TZ0 + TZ1) // 2)
chandelier(6, 27)
chandelier(34, 29)

# soft fill light: invisible light blocks just over head height, so no corner of the floor is darker than 8 (candle-lit,
# not gloomy). Skipped where something's already there.
for x in range(3, W - 2, 5):
    for z in range(3, D - 2, 5):
        y = 3 if r.get(x, 3, z).endswith("air") else 6
        if r.get(x, y, z).endswith("air"):
            r.set(x, y, z, "light[level=14]")

r.spawn(MID, 1, D - 6, facing="north")
r.save()
