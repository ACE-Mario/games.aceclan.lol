"""The Tabletop: a candle-lit study with a big D&D table in the middle. python minecraft/rooms/tabletop.py

Layout (x east, z south), 44 x 36 blocks, 12 high:
  - middle: the table (9 x 5), a painted map on top, DM screen, minis and candles; the DM's big chair on the north side,
    seven players (two beside the DM, three across, one at each end), a chandelier over it
  - north wall: bookshelves either side of the live board (who's here, what's on the table)
  - east wall: a stone fireplace with two armchairs and a side table
  - north-west: a reading nook (armchairs, a low table, a floor lamp)
  - south-west: the Thirsty D20, a small drinks sideboard; south-east: a map-maker's desk
  - south wall: the door to the Hallway
"""
from lib import Room

W, H, D = 44, 12, 36
CX = 22                      # middle of the room (door and table line up on it)
r = Room("tabletop", "Tabletop", w=W, h=H, d=D)

# ---- Floor, walls, ceiling ---------------------------------------------------------------------------------------
r.floor("spruce_planks")
r.fill(1, 0, 1, W - 2, 0, 1, "dark_oak_planks"); r.fill(1, 0, D - 2, W - 2, 0, D - 2, "dark_oak_planks")
r.fill(1, 0, 1, 1, 0, D - 2, "dark_oak_planks"); r.fill(W - 2, 0, 1, W - 2, 0, D - 2, "dark_oak_planks")

TOP = H - 1                  # ceiling layer
r.walls("white_terracotta", ceiling="spruce_planks")                 # warm plaster
for x in range(W):                                                    # dark panelling below, beams above
    for z in (0, D - 1):
        r.set(x, 1, z, "dark_oak_planks"); r.set(x, 2, z, "dark_oak_planks")
        r.set(x, 3, z, "stripped_spruce_log[axis=x]"); r.set(x, TOP - 1, z, "stripped_dark_oak_log[axis=x]")
for z in range(D):
    for x in (0, W - 1):
        r.set(x, 1, z, "dark_oak_planks"); r.set(x, 2, z, "dark_oak_planks")
        r.set(x, 3, z, "stripped_spruce_log[axis=z]"); r.set(x, TOP - 1, z, "stripped_dark_oak_log[axis=z]")
# timber posts every 7 blocks
for x in range(0, W, 7):
    r.fill(x, 1, 0, x, TOP - 1, 0, "stripped_dark_oak_log"); r.fill(x, 1, D - 1, x, TOP - 1, D - 1, "stripped_dark_oak_log")
r.fill(W - 1, 1, 0, W - 1, TOP - 1, 0, "stripped_dark_oak_log"); r.fill(W - 1, 1, D - 1, W - 1, TOP - 1, D - 1, "stripped_dark_oak_log")
for z in range(0, D, 7):
    r.fill(0, 1, z, 0, TOP - 1, z, "stripped_dark_oak_log"); r.fill(W - 1, 1, z, W - 1, TOP - 1, z, "stripped_dark_oak_log")
r.fill(0, 1, D - 1, 0, TOP - 1, D - 1, "stripped_dark_oak_log")
# ceiling beams (running north-south and east-west) and a coffered look
for x in range(0, W, 7):
    r.fill(x, TOP - 1, 1, x, TOP - 1, D - 2, "stripped_dark_oak_log[axis=z]")
for z in range(0, D, 7):
    r.fill(1, TOP - 1, z, W - 2, TOP - 1, z, "stripped_dark_oak_log[axis=x]")
r.fill(1, TOP, 1, W - 2, TOP, D - 2, "dark_oak_planks")
r.fill(2, TOP, 2, W - 3, TOP, D - 3, "spruce_planks")

# ---- Bookshelves along the walls -----------------------------------------------------------------------------------
def shelf_run_x(x1, x2, z, inward):
    """Bookshelves 5 high against the north/south wall, one block deep, crown moulding on top."""
    r.fill(x1, 1, z, x2, 5, z, "bookshelf")
    r.fill(x1, 6, z, x2, 6, z, f"spruce_stairs[facing={'north' if inward == 'south' else 'south'},half=top]")
    for x in range(x1, x2 + 1, 3):
        r.set(x, 6, z, f"spruce_stairs[facing={'north' if inward == 'south' else 'south'},half=top]")
        r.set(x, 7, z, "candle[candles=3,lit=true]")


def shelf_run_z(z1, z2, x, inward):
    r.fill(x, 1, z1, x, 5, z2, "bookshelf")
    r.fill(x, 6, z1, x, 6, z2, "spruce_slab[type=top]")             # top slab: candles sit on it, not above it
    for z in range(z1, z2 + 1, 3):
        r.set(x, 7, z, "candle[candles=3,lit=true]")


# north wall: shelves left and right of the live board, each broken by a post column
shelf_run_x(2, 14, 1, "south")
shelf_run_x(30, 41, 1, "south")
for x in (7, 35):                                            # posts in front of the shelves
    r.fill(x, 1, 1, x, 6, 1, "stripped_dark_oak_log")
# west wall: shelves south of the reading nook
shelf_run_z(14, 23, 1, "east")
r.fill(1, 1, 21, 1, 6, 21, "stripped_dark_oak_log")

# ---- North wall: the live board -------------------------------------------------------------------------------------
# a dark oak frame round a 6 x 3 live screen (who's here and what's on the table)
r.fill(17, 4, 1, 26, 9, 1, "dark_oak_planks")
r.clear(18, 5, 1, 25, 8, 1)
r.fill(18, 5, 0, 25, 8, 0, "black_concrete")
r.screen(19, 8, 1, facing="south", w=6, h=3, kind="screen")
r.clear(18, 5, 1, 18, 8, 1); r.clear(25, 5, 1, 25, 8, 1)
r.set(17, 10, 1, "lantern[hanging=false]"); r.set(26, 10, 1, "lantern[hanging=false]")
r.fill(16, 1, 1, 27, 1, 1, "spruce_slab[type=top]")                 # a low ledge under the board
for x in (16, 19, 22, 25):
    r.set(x, 2, 1, "candle[candles=4,lit=true]")
r.set(16, 1, 1, "spruce_planks"); r.set(27, 1, 1, "spruce_planks")
r.set(16, 7, 1, "red_wall_banner[facing=south]"); r.set(27, 7, 1, "red_wall_banner[facing=south]")
r.text(CX - 0.5, 9.6, 1, "The Tabletop", facing="south", size=0.9, colour="#ffd79a")

# ---- The rug and the table ------------------------------------------------------------------------------------------
r.fill(13, 1, 9, 31, 1, 23, "red_carpet")
r.fill(14, 1, 10, 30, 1, 22, "brown_carpet")
r.fill(15, 1, 11, 29, 1, 21, "red_carpet")

T1, T2, Z1, Z2 = 18, 26, 14, 18                                       # table top x 18..26, z 14..18 at y = 1
r.fill(T1, 1, Z1, T2, 1, Z2, "stripped_dark_oak_wood")                 # rim
MAP = [                                                                # the painted map on the table, 7 x 3
    "gGgGllb",
    "gwgllbb",
    "ggyyBbb",
]
KEY = {"g": "green_terracotta", "G": "lime_terracotta", "l": "light_blue_terracotta", "b": "blue_terracotta",
       "w": "white_terracotta", "y": "yellow_terracotta", "B": "brown_terracotta"}
for j, row in enumerate(MAP):
    for i, c in enumerate(row):
        r.set(T1 + 1 + i, 1, Z1 + 1 + j, KEY[c])
# DM screen along the north rim, facing the players
for x in range(20, 25):
    r.set(x, 2, Z1, "spruce_trapdoor[facing=south,open=true,half=bottom]")
# minis, dice and candles on the table
r.set(20, 2, 15, "white_candle[candles=1,lit=false]")
r.set(21, 2, 16, "red_candle[candles=1,lit=false]")
r.set(23, 2, 16, "blue_candle[candles=1,lit=false]")
r.set(24, 2, 15, "green_candle[candles=1,lit=false]")
r.set(22, 2, 17, "black_candle[candles=2,lit=false]")
r.set(T1, 2, Z1, "candle[candles=3,lit=true]"); r.set(T2, 2, Z1, "candle[candles=3,lit=true]")
r.set(T1, 2, Z2, "candle[candles=3,lit=true]"); r.set(T2, 2, Z2, "candle[candles=3,lit=true]")
r.set(19, 2, Z2, "white_carpet")                                       # a character sheet
r.set(25, 2, Z2, "white_carpet")
r.set(25, 2, 16, "amethyst_cluster[facing=up]")                        # the dice
r.set(19, 2, 16, "small_amethyst_bud[facing=up]")


def chair(x, z, faces, arms=True, wood="spruce"):
    """A stair chair. faces = the way the sitter looks."""
    back = {"north": "south", "south": "north", "east": "west", "west": "east"}[faces]
    r.set(x, 1, z, f"{wood}_stairs[facing={back},half=bottom]")
    if arms:
        if faces in ("north", "south"):
            r.set(x - 1, 1, z, f"{wood}_trapdoor[facing=west,open=true,half=bottom]")
            r.set(x + 1, 1, z, f"{wood}_trapdoor[facing=east,open=true,half=bottom]")
        else:
            r.set(x, 1, z - 1, f"{wood}_trapdoor[facing=north,open=true,half=bottom]")
            r.set(x, 1, z + 1, f"{wood}_trapdoor[facing=south,open=true,half=bottom]")
    r.seat(x, 1, z, faces)


# the DM's big chair: tall back, gold trim
chair(CX, Z1 - 1, "south", arms=True, wood="dark_oak")
r.fill(CX, 2, Z1 - 2, CX, 3, Z1 - 2, "stripped_dark_oak_log")
r.set(CX, 1, Z1 - 2, "stripped_dark_oak_log")
r.set(CX, 4, Z1 - 2, "gold_block")
r.set(CX, 3, Z1 - 3, "red_wall_banner[facing=north]")
# players: two beside the DM, three across, one at each end
for x in (19, 25):
    chair(x, Z1 - 1, "south", arms=False)
for x in (19, 22, 25):
    chair(x, Z2 + 1, "north", arms=False)
chair(T1 - 1, 16, "east", arms=False)
chair(T2 + 1, 16, "west", arms=False)

# the chandelier over the table
r.fill(CX, TOP - 1, 16, CX, 9, 16, "iron_chain[axis=y]")
r.fill(CX - 2, 8, 16, CX + 2, 8, 16, "dark_oak_fence")
r.fill(CX, 8, 15, CX, 8, 17, "dark_oak_fence")
r.set(CX, 8, 16, "dark_oak_planks")
for (x, z) in ((CX - 2, 16), (CX + 2, 16), (CX, 15), (CX, 17)):
    r.set(x, 7, z, "lantern[hanging=true]")
for (x, z) in ((CX - 1, 16), (CX + 1, 16)):
    r.set(x, 9, z, "candle[candles=4,lit=true]")
r.set(CX, 7, 16, "light[level=15]")
for (x, z) in ((T1 - 1, Z1 - 3), (T2 + 1, Z1 - 3), (T1 - 1, Z2 + 3), (T2 + 1, Z2 + 3)):
    r.fill(x, TOP - 1, z, x, 8, z, "iron_chain[axis=y]")
    r.set(x, 7, z, "lantern[hanging=true]")

# ---- East wall: the fireplace ---------------------------------------------------------------------------------------
FZ = 17                                                               # fireplace centre (z)
r.fill(W - 4, 0, FZ - 4, W - 2, TOP - 1, FZ + 4, "stone_bricks")         # chimney breast
r.fill(W - 4, 1, FZ - 4, W - 4, 1, FZ + 4, "polished_andesite")
for z in (FZ - 4, FZ + 4):
    r.fill(W - 4, 1, z, W - 4, 6, z, "chiseled_stone_bricks")
r.fill(W - 5, 6, FZ - 4, W - 5, 6, FZ + 4, "spruce_slab[type=top]")      # mantel shelf
r.fill(W - 4, 6, FZ - 4, W - 4, 6, FZ + 4, "stripped_spruce_log[axis=z]")
r.clear(W - 4, 1, FZ - 2, W - 3, 4, FZ + 2)                              # the firebox
r.fill(W - 2, 1, FZ - 2, W - 2, 4, FZ + 2, "bricks")
r.fill(W - 4, 0, FZ - 2, W - 3, 0, FZ + 2, "bricks")
r.fill(W - 3, 1, FZ - 1, W - 3, 1, FZ + 1, "shroomlight")                # glowing coals
r.set(W - 3, 2, FZ, "stripped_oak_log[axis=z]")
r.set(W - 4, 1, FZ - 1, "oak_log[axis=z]"); r.set(W - 4, 1, FZ + 1, "oak_log[axis=z]")
r.set(W - 4, 1, FZ, "light[level=13]")
r.fill(W - 4, 2, FZ - 2, W - 4, 2, FZ + 2, "iron_bars")                  # a grate in front
r.fill(W - 5, 0, FZ - 3, W - 5, 0, FZ + 3, "polished_andesite")           # hearth
for z in (FZ - 3, FZ - 1, FZ + 1, FZ + 3):
    r.set(W - 5, 7, z, "candle[candles=2,lit=true]")
r.set(W - 5, 7, FZ, "lantern[hanging=false]")
r.set(W - 5, 8, FZ - 2, "red_wall_banner[facing=west]"); r.set(W - 5, 8, FZ + 2, "red_wall_banner[facing=west]")
# armchairs facing the fire, a side table between
for z in (FZ - 3, FZ + 3):
    chair(W - 9, z, "east", arms=True, wood="dark_oak")
    r.set(W - 10, 1, z, "red_wool")
r.set(W - 9, 1, FZ, "spruce_fence")
r.set(W - 9, 2, FZ, "spruce_slab[type=bottom]")
for z in range(FZ - 4, FZ + 5):
    for x in range(W - 11, W - 6):
        if r.get(x, 1, z) == "minecraft:air":
            r.set(x, 1, z, "brown_carpet")

# ---- North-west: reading nook ---------------------------------------------------------------------------------------
r.fill(2, 1, 3, 9, 1, 10, "green_carpet")
chair(4, 5, "east", arms=True, wood="dark_oak")
r.set(3, 1, 5, "green_wool")
chair(4, 9, "east", arms=True, wood="dark_oak")
r.set(3, 1, 9, "green_wool")
r.set(7, 1, 7, "spruce_fence"); r.set(7, 2, 7, "spruce_slab[type=bottom]")
r.set(6, 1, 7, "spruce_fence"); r.set(6, 2, 7, "spruce_slab[type=bottom]")
r.set(4, 1, 7, "spruce_fence"); r.set(4, 2, 7, "spruce_fence"); r.set(4, 3, 7, "lantern[hanging=false]")  # floor lamp
r.set(2, 1, 3, "potted_fern")

# ---- South-west: the Thirsty D20, a little bar -------------------------------------------------------------------
# back bar against the south wall: bottles (unlit candles) and two lanterns on it, a shelf above
r.fill(2, 1, 34, 12, 1, 34, "spruce_planks")
BOTTLES = ["green_candle[candles=3,lit=false]", "brown_candle[candles=2,lit=false]", "red_candle[candles=4,lit=false]",
           "lime_candle[candles=1,lit=false]", "purple_candle[candles=3,lit=false]", "orange_candle[candles=2,lit=false]"]
for i, x in enumerate((3, 5, 6, 8, 9, 11)):
    r.set(x, 2, 34, BOTTLES[i])
r.set(4, 2, 34, "lantern[hanging=false]"); r.set(10, 2, 34, "lantern[hanging=false]")
r.set(7, 2, 34, "potted_brown_mushroom")
for x in range(2, 13):
    r.set(x, 4, 34, "spruce_trapdoor[facing=north,open=false,half=top]")   # a little shelf on the wall
for x in (3, 6, 9, 12):
    r.set(x, 5, 34, "candle[candles=3,lit=true]")
r.set(4, 5, 34, "potted_red_tulip"); r.set(10, 5, 34, "potted_oxeye_daisy")
# the counter, with a gap at the east end for whoever's pouring
r.fill(3, 1, 31, 10, 1, 31, "dark_oak_planks")
r.fill(3, 2, 31, 10, 2, 31, "spruce_slab[type=bottom]")
r.fill(3, 1, 30, 10, 1, 30, "spruce_trapdoor[facing=north,open=true,half=bottom]")   # panelled front
r.fill(2, 1, 31, 2, 2, 31, "stripped_dark_oak_log")
r.set(2, 3, 31, "lantern[hanging=false]")
for x in (4, 7, 10):                                                     # stools
    r.set(x, 1, 29, "spruce_slab[type=bottom]"); r.seat(x, 1, 29, "south")
r.fill(4, 6, D - 1, 10, 7, D - 1, "dark_oak_planks")                    # a dark sign board for the name
r.fill(4, 8, D - 1, 10, 8, D - 1, "stripped_dark_oak_log[axis=x]")
r.text(7, 7, D - 1, "The Thirsty D20", facing="north", size=0.7, colour="#ffd79a")

# ---- South-east: the map-maker's desk -------------------------------------------------------------------------------
r.fill(32, 1, 32, 39, 1, 33, "dark_oak_planks")
r.fill(32, 1, 32, 39, 1, 32, "dark_oak_stairs[facing=south,half=top]")
r.set(34, 2, 33, "cartography_table"); r.set(37, 2, 33, "fletching_table")
r.set(35, 2, 32, "white_carpet"); r.set(36, 2, 32, "white_carpet")
r.set(33, 2, 32, "candle[candles=3,lit=true]"); r.set(38, 2, 32, "candle[candles=3,lit=true]")
r.set(35, 1, 30, "dark_oak_stairs[facing=north,half=bottom]"); r.seat(35, 1, 30, "south")
r.fill(40, 1, 30, 42, 5, 30, "bookshelf"); r.fill(40, 6, 30, 42, 6, 30, "spruce_slab[type=top]")
r.set(41, 7, 30, "lantern[hanging=false]")

# ---- More shelves: east wall either side of the fireplace, two free-standing stacks in the north-east ---------------
shelf_run_z(3, 11, W - 2, "west")
shelf_run_z(23, 28, W - 2, "west")
r.fill(W - 2, 1, 7, W - 2, 6, 7, "stripped_dark_oak_log")
for z in (4, 7):
    r.fill(30, 1, z, 38, 3, z, "bookshelf")
    r.fill(30, 4, z, 38, 4, z, "spruce_slab[type=top]")
    r.fill(29, 1, z, 29, 4, z, "stripped_dark_oak_log"); r.fill(39, 1, z, 39, 4, z, "stripped_dark_oak_log")
    r.set(32, 5, z, "candle[candles=3,lit=true]"); r.set(36, 5, z, "candle[candles=2,lit=true]")
    r.set(34, 5, z, "lantern[hanging=false]")

# ---- South-east: a painting table for the minis ---------------------------------------------------------------------
r.fill(30, 1, 24, 37, 1, 28, "brown_carpet")
r.fill(31, 1, 25, 35, 1, 26, "dark_oak_planks")
for (x, z, c) in ((31, 25, "white"), (32, 26, "red"), (33, 25, "blue"), (34, 26, "green"), (35, 25, "yellow")):
    r.set(x, 2, z, f"{c}_candle[candles=1,lit=false]")
r.set(32, 2, 25, "small_amethyst_bud[facing=up]"); r.set(34, 2, 25, "white_carpet")
r.set(33, 2, 26, "candle[candles=2,lit=true]"); r.set(35, 2, 26, "lantern[hanging=false]")
r.set(31, 2, 26, "flower_pot")
for x in (32, 34):
    r.set(x, 1, 27, "spruce_stairs[facing=south,half=bottom]"); r.seat(x, 1, 27, "north")

# ---- West wall: a writing desk for character sheets ----------------------------------------------------------------
r.fill(2, 1, 26, 2, 1, 29, "dark_oak_stairs[facing=east,half=top]")
r.set(2, 2, 26, "candle[candles=3,lit=true]"); r.set(2, 2, 27, "white_carpet"); r.set(2, 2, 28, "white_carpet")
r.set(2, 2, 29, "lantern[hanging=false]")
r.set(4, 1, 27, "spruce_stairs[facing=east,half=bottom]"); r.seat(4, 1, 27, "west")
r.set(1, 4, 27, "red_wall_banner[facing=east]"); r.set(1, 4, 29, "red_wall_banner[facing=east]")

# ---- A runner from the door to the table ---------------------------------------------------------------------------
r.fill(CX - 1, 1, 24, CX + 1, 1, D - 2, "brown_carpet")
r.fill(CX, 1, 24, CX, 1, D - 2, "red_carpet")

# ---- Plants and banners by the door --------------------------------------------------------------------------------
for x in (17, 27):
    r.set(x, 1, 33, "stripped_spruce_log"); r.set(x, 2, 33, "potted_flowering_azalea_bush")
    r.set(x, 4, 34, "red_wall_banner[facing=north]")
for (x, z) in ((2, 12), (W - 3, 12), (W - 3, 22), (2, 25)):
    r.set(x, 1, z, "potted_fern")

# ---- Extra soft light so the corners aren't black -------------------------------------------------------------------
for x in range(7, W - 3, 7):                     # invisible light between the map's own light grid
    for z in range(7, D - 3, 7):
        if r.get(x, 6, z) == "minecraft:air":
            r.set(x, 6, z, "light[level=14]")
for (x, z) in ((6, 28), (CX, 26), (38, 8)):
    r.fill(x, TOP - 1, z, x, 9, z, "iron_chain[axis=y]")
    r.set(x, 8, z, "lantern[hanging=true]")

# ---- Door and spawn -------------------------------------------------------------------------------------------------
r.door("south", at=CX, to="hallway", frame="stripped_dark_oak_log")
# The rooms sit apart in the map world, so an open doorway shows sky. Close it with a heavy wooden double door that
# can't be swung open (plain blocks, not door blocks): walking up to it still takes you to the Hallway.
r.fill(CX - 1, 1, D - 1, CX + 1, 3, D - 1, "dark_oak_planks")
r.fill(CX, 1, D - 1, CX, 3, D - 1, "stripped_dark_oak_log")                 # the seam between the two leaves
r.fill(CX - 1, 4, D - 1, CX + 1, 4, D - 1, "stripped_dark_oak_log[axis=x]")  # lintel
r.set(CX - 1, 2, D - 2, "tripwire_hook[facing=north]"); r.set(CX + 1, 2, D - 2, "tripwire_hook[facing=north]")  # handles
r.spawn(CX, 1, 29, facing="north")
r.save()
