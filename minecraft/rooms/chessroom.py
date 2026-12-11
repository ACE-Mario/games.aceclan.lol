"""The Chess Room, hand-built for the Minecraft Hangout map. python minecraft/rooms/chessroom.py

A quiet club room: a raised Grand Table under a chandelier in the middle, a West and East table on red and green rugs,
bookshelves floor to ceiling between dark oak pillars, armchairs by the door, and the live room board on the north wall.
The boards are 8 x 8 black and white concrete with candle "pieces" (more candles = bigger piece).
Web reference: hangout/rooms/chessroom.js (22 x 20 m, so 44 x 40 blocks here).
"""
from lib import Room

W, H, D = 44, 12, 40
r = Room("chessroom", "Chess Room", w=W, h=H, d=D)
CX = 22                                            # the room's middle line (the door is here)

# ---- Shell: parquet floor, dark oak wainscot, spruce panels, beamed ceiling ------------------------------------------
r.floor("spruce_planks")
for x in range(W):
    for z in range(D):
        if (x + z) % 4 == 0 or x in (1, W - 2) or z in (1, D - 2):
            r.set(x, 0, z, "dark_oak_planks")            # diagonal parquet strips + a dark border
r.walls("spruce_planks", ceiling="dark_oak_planks")
for x in range(W):
    for z in (0, D - 1):
        for y in (1, 2, 3):
            r.set(x, y, z, "dark_oak_planks")
        r.set(x, 4, z, "stripped_dark_oak_log[axis=x]")
for z in range(D):
    for x in (0, W - 1):
        for y in (1, 2, 3):
            r.set(x, y, z, "dark_oak_planks")
        r.set(x, 4, z, "stripped_dark_oak_log[axis=z]")
for z in range(0, D, 8):                               # ceiling beams
    r.fill(0, H - 2, z, W - 1, H - 2, z, "dark_oak_log[axis=x]")
r.fill(0, H - 2, 0, W - 1, H - 2, 0, "dark_oak_log[axis=x]")
r.fill(0, H - 2, D - 1, W - 1, H - 2, D - 1, "dark_oak_log[axis=x]")

# ---- Bookshelves between pillars on the west, east and north walls -------------------------------------------------
def shelf_bay(x1, z1, x2, z2):
    r.fill(x1, 1, z1, x2, 7, z2, "bookshelf")
    r.fill(x1, 8, z1, x2, 8, z2, "dark_oak_slab[type=bottom]")

for z0 in range(2, D - 3, 6):                         # side walls: 5-wide shelf bays, pillar between
    z1 = min(z0 + 4, D - 3)
    for x in (1, W - 2):
        shelf_bay(x, z0, x, z1)
    for x in (1, W - 2):
        if z0 + 5 <= D - 3:
            r.fill(x, 1, z0 + 5, x, 9, z0 + 5, "dark_oak_log[axis=y]")
for x in (1, W - 2):
    r.fill(x, 1, 1, x, 9, 1, "dark_oak_log[axis=y]")
    r.fill(x, 1, D - 2, x, 9, D - 2, "dark_oak_log[axis=y]")
# wall lanterns on the pillars (sit on a little dark oak ledge)
for z in range(7, D - 3, 6):
    for x in (2, W - 3):
        r.set(x, 5, z, "dark_oak_slab[type=top]")
        r.set(x, 6, z, "lantern[hanging=false]")

# north wall: shelves either side of the board, panelled frame round the screen
for x1 in (2, 30):
    for xb in range(x1, x1 + 12, 6):
        shelf_bay(xb, 1, min(xb + 4, x1 + 11), 1)
        if xb + 5 < x1 + 12:
            r.fill(xb + 5, 1, 1, xb + 5, 9, 1, "dark_oak_log[axis=y]")
r.fill(14, 1, 1, 14, 9, 1, "dark_oak_log[axis=y]")
r.fill(29, 1, 1, 29, 9, 1, "dark_oak_log[axis=y]")
r.fill(15, 1, 1, 28, 2, 1, "dark_oak_planks")         # a low sideboard under the board
r.fill(15, 3, 1, 28, 3, 1, "dark_oak_slab[type=bottom]")
for x in (16, 27):
    r.set(x, 4, 1, "lantern[hanging=false]")
for x in (19, 24):
    r.set(x, 4, 1, "potted_fern")
r.fill(16, 9, 0, 27, 9, 0, "stripped_dark_oak_log[axis=x]")   # trim over the board
r.screen(17, 8, 1, facing="south", w=10, h=4, kind="screen")   # the room board: who's here + live tables
r.text(CX - 0.5, 9.15, 1, "The Chess Room", facing="south", size=0.9, colour="#e0b65a")

# ---- Chess tables ------------------------------------------------------------------------------------------------
BACK = [2, 3, 3, 4, 4, 3, 3, 2]                         # candles per piece on the back rank: R N B Q K B N R


def board(x0, y, z0, rim="dark_oak_planks"):
    """An 8 x 8 board with its a8 square at (x0, z0) (black at the north end), a dark oak rim round it."""
    r.box(x0 - 1, y, z0 - 1, x0 + 8, y, z0 + 8, rim)
    for i in range(8):
        for j in range(8):
            r.set(x0 + i, y, z0 + j, "white_concrete" if (i + j) % 2 == 0 else "black_concrete")
    for x, z in ((x0 - 1, z0 - 1), (x0 + 8, z0 - 1), (x0 - 1, z0 + 8), (x0 + 8, z0 + 8)):
        r.set(x, y + 1, z, "candle[candles=1,lit=false]")    # a little brass-ish corner post


def piece(x, y, z, colour, n):
    r.set(x, y, z, f"{colour}_candle[candles={n},lit=false]")


def chairs(x0, y, z0):
    """Two-seat benches at the north (black) and south (white) ends of a board."""
    for x in (x0 + 3, x0 + 4):
        r.set(x, y, z0 - 2, "dark_oak_stairs[facing=north,half=bottom]")
        r.set(x, y, z0 + 9, "dark_oak_stairs[facing=south,half=bottom]")
    for z in (z0 - 2, z0 + 9):
        r.set(x0 + 2, y, z, "dark_oak_trapdoor[facing=west,half=bottom,open=true]")
        r.set(x0 + 5, y, z, "dark_oak_trapdoor[facing=east,half=bottom,open=true]")
    r.seat(x0 + 3, y, z0 - 2, "south")
    r.seat(x0 + 4, y, z0 + 9, "north")


def rug(x1, z1, x2, z2, y, inner, edge):
    r.fill(x1, y, z1, x2, y, z2, edge)
    r.fill(x1 + 1, y, z1 + 1, x2 - 1, y, z2 - 1, inner)


# The Grand Table: on a raised deepslate dais, set up and ready to play
GX, GZ = 18, 10
r.fill(14, 0, 5, 29, 0, 22, "polished_deepslate")
r.fill(15, 1, 6, 28, 1, 21, "polished_deepslate")
for x in range(14, 30):
    r.set(x, 1, 5, "polished_deepslate_slab[type=bottom]"); r.set(x, 1, 22, "polished_deepslate_slab[type=bottom]")
for z in range(5, 23):
    r.set(14, 1, z, "polished_deepslate_slab[type=bottom]"); r.set(29, 1, z, "polished_deepslate_slab[type=bottom]")
rug(15, 6, 28, 21, 2, "red_carpet", "black_carpet")
for (x, z) in ((15, 6), (28, 6), (15, 21), (28, 21)):           # dais corners: deepslate posts with candles
    r.set(x, 2, z, "polished_deepslate_wall")
    r.set(x, 3, z, "white_candle[candles=3,lit=false]")
board(GX, 2, GZ, rim="stripped_dark_oak_wood")
for i in range(8):
    piece(GX + i, 3, GZ, "black", BACK[i]); piece(GX + i, 3, GZ + 1, "black", 1)
    piece(GX + i, 3, GZ + 7, "white", BACK[i]); piece(GX + i, 3, GZ + 6, "white", 1)
chairs(GX, 2, GZ)
# chandelier: chains down from the beam, a ring of lanterns over the board
for (x, z) in ((20, 12), (23, 12), (20, 15), (23, 15)):
    r.fill(x, 8, z, x, H - 2, z, "iron_chain[axis=y]")
    r.set(x, 7, z, "lantern[hanging=true]")
r.fill(21, 9, 13, 22, 9, 14, "dark_oak_slab[type=top]")
for (x, z) in ((21, 13), (22, 13), (21, 14), (22, 14)):
    r.set(x, 8, z, "lantern[hanging=true]")

# The West and East tables, mid-game
SIDE = ((4, 20, "green_carpet", "lime_carpet"), (32, 20, "blue_carpet", "light_blue_carpet"))
MID = {  # (file, rank from the black end): colour, candles  — a quiet Italian game a few moves in
    (0, 0): ("black", 2), (2, 0): ("black", 3), (3, 0): ("black", 4), (4, 0): ("black", 4), (7, 0): ("black", 2),
    (5, 2): ("black", 3), (2, 2): ("black", 3), (0, 1): ("black", 1), (1, 1): ("black", 1), (2, 1): ("black", 1),
    (3, 1): ("black", 1), (5, 1): ("black", 1), (6, 1): ("black", 1), (7, 1): ("black", 1), (4, 3): ("black", 1),
    (5, 0): ("black", 3),
    (0, 7): ("white", 2), (1, 7): ("white", 3), (2, 7): ("white", 3), (3, 7): ("white", 4), (5, 7): ("white", 2),
    (6, 7): ("white", 4), (5, 5): ("white", 3), (2, 4): ("white", 3), (0, 6): ("white", 1), (1, 6): ("white", 1),
    (2, 6): ("white", 1), (3, 6): ("white", 1), (5, 6): ("white", 1), (6, 6): ("white", 1), (7, 6): ("white", 1),
    (4, 4): ("white", 1),
}
for k, (x0, z0, inner, edge) in enumerate(SIDE):
    rug(x0 - 2, z0 - 3, x0 + 9, z0 + 10, 1, inner, edge)
    board(x0, 1, z0)
    for (f, rk), (c, n) in MID.items():
        if k == 1:
            f = 7 - f                                   # the East table is the mirror game
        piece(x0 + f, 2, z0 + rk, c, n)
    chairs(x0, 1, z0)
    for (x, z) in ((x0 + 1, z0 + 3), (x0 + 6, z0 + 3)):       # a lantern hanging over each side table
        r.fill(x, 8, z + 1, x, H - 2, z + 1, "iron_chain[axis=y]")
        r.set(x, 7, z + 1, "lantern[hanging=true]")

# ---- Armchairs by the door ---------------------------------------------------------------------------------------
def armchair(x, z, facing):
    back = {"north": "south", "south": "north", "east": "west", "west": "east"}[facing]
    r.set(x, 1, z, f"spruce_stairs[facing={back},half=bottom]")
    side = ("west", "east") if facing in ("north", "south") else ("north", "south")
    dx, dz = (1, 0) if facing in ("north", "south") else (0, 1)
    r.set(x - dx, 1, z - dz, f"spruce_trapdoor[facing={side[0]},half=bottom,open=true]")
    r.set(x + dx, 1, z + dz, f"spruce_trapdoor[facing={side[1]},half=bottom,open=true]")
    r.seat(x, 1, z, facing)


for (xa, xb, xt) in ((5, 9, 7), (34, 38, 36)):
    rug(xa - 2, 33, xb + 2, 37, 1, "brown_carpet", "black_carpet")
    armchair(xa, 35, "north")
    armchair(xb, 35, "north")
    r.set(xt, 1, 35, "spruce_fence")                   # a little side table with a lamp
    r.set(xt, 2, 35, "lantern[hanging=false]")
for (x, z) in ((3, 37), (40, 37), (3, 3), (40, 3)):
    r.set(x, 1, z, "potted_flowering_azalea_bush")

# ---- Door, lights, spawn -----------------------------------------------------------------------------------------
r.door("south", at=CX, to="hallway", frame="stripped_dark_oak_log[axis=y]")
for x in (CX - 3, CX + 3):                            # sconces either side of the door
    r.set(x, 3, D - 2, "lantern[hanging=true]")
r.set(CX - 3, 4, D - 2, "dark_oak_slab[type=top]"); r.set(CX + 3, 4, D - 2, "dark_oak_slab[type=top]")
for x in range(4, W - 3, 6):                          # soft hidden light so no corner is dark
    for z in range(4, D - 3, 6):
        if r.get(x, 9, z) == "minecraft:air":
            r.set(x, 9, z, "light[level=11]")
r.spawn(CX, 1, 34, facing="north")
r.save()
