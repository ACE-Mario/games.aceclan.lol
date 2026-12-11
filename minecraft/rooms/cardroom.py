"""Card Room for the Minecraft Hangout map: a dark-oak and green club room. Two oval poker tables (north), two square
canasta tables (south, decoration), a fireplace lounge on the west wall, a bar on the east wall, and one door south to
the Hallway. python minecraft/rooms/cardroom.py"""
from lib import Room

W, H, D = 47, 11, 36                    # interior x 1..45, z 1..34; ceiling at y = 10
MID = 23                                # centre line (door, aisle, main board)
r = Room("cardroom", "Card Room", w=W, h=H, d=D)

# ---- Shell: plank floor, panelled walls (dark oak wainscot, chair rail, green upper), spruce ceiling --------------
r.floor("dark_oak_planks")
r.walls("green_terracotta", ceiling="spruce_planks")
for x in range(W):
    for z in (0, D - 1):
        r.fill(x, 1, z, x, 2, z, "dark_oak_planks")
        r.set(x, 3, z, "stripped_dark_oak_log[axis=x]")
        r.set(x, 9, z, "dark_oak_planks")
for z in range(D):
    for x in (0, W - 1):
        r.fill(x, 1, z, x, 2, z, "dark_oak_planks")
        r.set(x, 3, z, "stripped_dark_oak_log[axis=z]")
        r.set(x, 9, z, "dark_oak_planks")

# floor border in spruce so the room reads as a framed parquet
for x in range(1, W - 1):
    r.set(x, 0, 1, "spruce_planks"); r.set(x, 0, D - 2, "spruce_planks")
for z in range(1, D - 1):
    r.set(1, 0, z, "spruce_planks"); r.set(W - 2, 0, z, "spruce_planks")

# pilasters (stripped dark oak, one block proud of the wall) with a lantern on a corbel each
PIL_X = (7, 18, 28, 39)                 # on the north and south walls
PIL_Z = (6, 28)                         # on the west and east walls
def sconce(x, z, dx, dz):
    r.set(x + dx, 6, z + dz, "stripped_dark_oak_wood")
    r.set(x + dx, 5, z + dz, "lantern[hanging=true]")
for x in PIL_X:
    for z, dz in ((1, 1), (D - 2, -1)):
        r.fill(x, 1, z, x, 9, z, "stripped_dark_oak_log")
        sconce(x, z, 0, dz)
for z in PIL_Z:
    for x, dx in ((1, 1), (W - 2, -1)):
        r.fill(x, 1, z, x, 9, z, "stripped_dark_oak_log")
        sconce(x, z, dx, 0)

# ceiling beams joining the pilasters
for x in PIL_X:
    r.fill(x, 9, 1, x, 9, D - 2, "stripped_dark_oak_log[axis=z]")
for z in (6, 17, 28):
    r.fill(1, 9, z, W - 2, 9, z, "stripped_dark_oak_log[axis=x]")
LIGHTS = [(x, z) for x in range(3, W - 2, 4) for z in range(3, D - 2, 4)]

# ---- Door south to the Hallway, with a red runner up the middle -----------------------------------------------------
r.fill(MID - 1, 1, 2, MID + 1, 1, D - 2, "red_carpet")
r.fill(MID - 1, 1, 2, MID - 1, 1, D - 2, "black_carpet"); r.fill(MID + 1, 1, 2, MID + 1, 1, D - 2, "black_carpet")
r.door("south", at=MID, to="hallway", frame="dark_oak_log")
# The map leaves a gap of open sky between rooms, so back the doorway with a dark passage: you walk into it and the
# door takes you to the Hallway (it fires within ~1.4 blocks of the wall), and nobody sees sky through it.
r.fill(MID - 1, 1, D - 1, MID + 1, 4, D - 1, "black_concrete")


def rug(x1, z1, x2, z2, inner, edge="black_carpet"):
    r.fill(x1, 1, z1, x2, 1, z2, edge)
    r.fill(x1 + 1, 1, z1 + 1, x2 - 1, 1, z2 - 1, inner)


def chair(x, z, back, wood="dark_oak"):
    """A chair is a stair with its back away from the table; `back` is the side the back is on."""
    r.set(x, 1, z, f"{wood}_stairs[facing={back},half=bottom]")
    r.seat(x, 1, z, {"north": "south", "south": "north", "east": "west", "west": "east"}[back])


def pendant(x, z, low=7):
    for y in range(low + 1, 9):
        r.set(x, y, z, "iron_chain[axis=y]")
    if r.get(x, 9, z) == "minecraft:air":
        r.set(x, 9, z, "iron_chain[axis=y]")
    r.set(x, low, z, "lantern[hanging=true]")


def framed_screen(x, y, z, w, h, game=None):
    """A live screen on the north wall (looking south) with a dark oak frame round it."""
    for i in range(-1, w + 1):
        r.set(x + i, y + 1, z, "stripped_dark_oak_wood"); r.set(x + i, y - h, z, "stripped_dark_oak_wood")
    for j in range(y - h, y + 2):
        r.set(x - 1, j, z, "stripped_dark_oak_wood"); r.set(x + w, j, z, "stripped_dark_oak_wood")
    r.screen(x, y, z, facing="south", w=w, h=h, kind="screen", game=game)


# ---- Poker tables (north): oval green felt, dark oak rail, 8 chairs, cards and chips --------------------------------
def poker_table(cx, cz, n):
    rug(cx - 6, cz - 4, cx + 6, cz + 4, "red_carpet")
    cells = [(x, z) for z in range(cz - 2, cz + 3) for x in range(cx - 4, cx + 5)
             if not (abs(z - cz) == 2 and abs(x - cx) == 4)]
    cs = set(cells)
    for x, z in cells:
        rim = any((x + a, z + b) not in cs for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        r.set(x, 1, z, "stripped_dark_oak_wood" if rim else "green_wool")
    for x in (cx - 2, cx, cx + 2):
        chair(x, cz - 3, "north"); chair(x, cz + 3, "south")
        r.set(x, 2, cz - 1, "white_carpet"); r.set(x, 2, cz + 1, "white_carpet")      # a hand at each seat
    chair(cx - 5, cz, "west"); chair(cx + 5, cz, "east")
    r.set(cx - 3, 2, cz, "white_carpet"); r.set(cx + 3, 2, cz, "white_carpet")
    r.set(cx - 1, 2, cz, "heavy_weighted_pressure_plate"); r.set(cx + 1, 2, cz, "light_weighted_pressure_plate")  # the pot
    r.use(cx, 1, cz, game="poker", label=f"Poker table {n}")
    pendant(cx - 2, cz); pendant(cx + 2, cz)
    # ACE Link matches a screen's game= to the FIRST live table of that game, which is always Poker table 1. So only
    # table 1's screen follows "poker"; table 2's shows the room's tables (Poker table 2 with its seats is listed there).
    framed_screen(cx - 1, 6, 1, 3, 2, game="poker" if n == 1 else None)


# ---- Canasta tables (south): square felt for four, decoration only ---------------------------------------------------
def canasta_table(cx, cz, n, wall_x, facing):
    """wall_x: the wall block the label goes on (words sit flat on its face)."""
    rug(cx - 4, cz - 4, cx + 4, cz + 4, "green_carpet", edge="brown_carpet")
    for x in range(cx - 2, cx + 3):
        for z in range(cz - 2, cz + 3):
            rim = abs(x - cx) == 2 or abs(z - cz) == 2
            r.set(x, 1, z, "stripped_dark_oak_wood" if rim else "green_wool")
    chair(cx, cz - 3, "north"); chair(cx, cz + 3, "south"); chair(cx - 3, cz, "west"); chair(cx + 3, cz, "east")
    for x, z in ((cx, cz - 1), (cx, cz + 1), (cx - 1, cz), (cx + 1, cz)):
        r.set(x, 2, z, "white_carpet")
    r.set(cx, 2, cz, "red_carpet")                                                     # the discard pile
    pendant(cx, cz)
    r.text(wall_x, 5, cz, f"Canasta {n}", facing=facing, size=0.8, colour="#d8b46a")


poker_table(13, 11, 1)
poker_table(W - 1 - 13, 11, 2)
canasta_table(13, 25, 1, 0, "east")
canasta_table(W - 1 - 13, 25, 2, W - 1, "west")

# ---- Main board: big live screen in the middle of the north wall ---------------------------------------------------
framed_screen(MID - 2, 8, 1, 5, 3)
pendant(MID, 4, low=8)

# ---- Fireplace lounge (west wall) ----------------------------------------------------------------------------------
r.fill(1, 1, 14, 2, 9, 20, "bricks")
r.fill(2, 1, 15, 2, 2, 19, "air")                             # the firebox
r.fill(1, 1, 15, 1, 1, 19, "shroomlight")                     # embers
r.fill(1, 2, 15, 1, 2, 19, "polished_blackstone")             # soot
r.fill(2, 1, 16, 2, 1, 18, "stripped_spruce_log[axis=z]")     # logs on the grate
r.set(2, 1, 15, "iron_bars"); r.set(2, 1, 19, "iron_bars")
r.fill(3, 0, 14, 3, 0, 20, "polished_blackstone_bricks")      # hearth
r.fill(3, 3, 14, 3, 3, 20, "dark_oak_slab[type=top]")         # mantel
r.set(3, 4, 15, "white_candle[candles=3,lit=true]"); r.set(3, 4, 19, "white_candle[candles=3,lit=true]")
r.set(3, 4, 17, "red_candle[candles=2,lit=true]")
r.text(2, 6, 17, "♠ ♥ ♣ ♦", facing="east", size=0.8, colour="#efe6d2")
r.fill(4, 1, 14, 6, 1, 20, "brown_carpet")
for z in (15, 19):                                            # armchairs facing the fire
    r.set(5, 1, z, "spruce_stairs[facing=east,half=bottom]")
    r.seat(5, 1, z, "west")
    r.set(5, 1, z - 1, "spruce_trapdoor[facing=south,half=bottom,open=true]")
    r.set(5, 1, z + 1, "spruce_trapdoor[facing=north,half=bottom,open=true]")
r.set(5, 1, 17, "dark_oak_fence"); r.set(5, 2, 17, "dark_oak_pressure_plate")   # side table

# ---- Bar (east wall) -----------------------------------------------------------------------------------------------
BX = W - 5                                                     # counter line x = 42
r.fill(BX, 1, 12, BX, 1, 22, "stripped_dark_oak_wood")
r.fill(BX, 2, 12, BX, 2, 22, "polished_deepslate_slab[type=bottom]")
for z in (12, 22):
    r.fill(BX + 1, 1, z, BX + 2, 1, z, "stripped_dark_oak_wood")
    r.fill(BX + 1, 2, z, BX + 2, 2, z, "polished_deepslate_slab[type=bottom]")
r.fill(BX + 1, 0, 13, BX + 3, 0, 21, "polished_deepslate")    # behind the bar
r.fill(W - 1, 1, 11, W - 1, 8, 23, "dark_oak_planks")         # back-bar panelling
r.fill(W - 2, 1, 13, W - 2, 1, 21, "dark_oak_planks")         # back-bar cabinet
r.fill(W - 2, 2, 13, W - 2, 2, 21, "polished_deepslate")
r.fill(W - 2, 5, 13, W - 2, 5, 21, "dark_oak_slab[type=top]")  # bottle shelf
BOTTLES = ("green_candle", "brown_candle", "lime_candle", "orange_candle", "red_candle", "yellow_candle")
for i, z in enumerate(range(13, 22)):
    r.set(W - 2, 3, z, f"{BOTTLES[i % 6]}[candles={1 + i % 3},lit=false]")
    r.set(W - 2, 6, z, f"{BOTTLES[(i + 3) % 6]}[candles={1 + (i + 1) % 3},lit=false]")
r.text(W - 1, 7, 17, "Bar", facing="west", size=0.8, colour="#d8b46a")
for z in (14, 17, 20):
    r.set(BX - 1, 1, z, "dark_oak_fence"); r.set(BX - 1, 2, z, "red_carpet")            # stools
    r.seat(BX - 1, 2, z, "east")
    pendant(BX, z)

# ---- Bookcases in the corners and along the south wall, plants by the door ------------------------------------------
def bookcase(x1, z1, x2, z2):
    r.fill(x1, 1, z1, x2, 4, z2, "bookshelf")
    r.fill(x1, 5, z1, x2, 5, z2, "dark_oak_slab[type=bottom]")
bookcase(2, 1, 6, 1); bookcase(1, 2, 1, 5)
bookcase(W - 7, 1, W - 3, 1); bookcase(W - 2, 2, W - 2, 5)
bookcase(8, D - 2, 17, D - 2); bookcase(W - 18, D - 2, W - 9, D - 2)
r.text(12, 7, D - 1, ["ACE", "Card Room · est. 2026"], facing="north", size=0.9, colour="#d8b46a")
for x in (MID - 3, MID + 3):
    r.set(x, 1, D - 3, "potted_flowering_azalea_bush")
for x, z in ((2, D - 3), (W - 3, D - 3), (2, 30), (W - 3, 30)):
    r.set(x, 1, z, "potted_fern")

# ---- Even light: invisible light blocks at y = 4, every 4 blocks, wherever there's air (lanterns alone leave dark gaps)
for x, z in LIGHTS:
    if r.get(x, 4, z) == "minecraft:air":
        r.set(x, 4, z, "light[level=14]")

r.spawn(MID - 3, 1, 31, facing="north")              # beside the runner (carpet counts as a block)
r.save()
