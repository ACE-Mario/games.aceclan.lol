"""The Chess Room, hand-built for the Minecraft Hangout map. python minecraft/rooms/chessroom.py

A quiet club room: a raised Grand Table under a chandelier in the middle, a West and East table on red and green rugs,
bookshelves floor to ceiling between dark oak pillars, armchairs by the door, and the live room board on the north wall.
The boards are 8 x 8 black and white concrete with candle "pieces" (more candles = bigger piece, kings are lit): the
Grand Table is set up, the West table is an Italian and the East table a Queen's Gambit, a few moves in.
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
for (a, b) in ((2, 7), (9, 13)):                      # two bays each side, mirrored round the middle
    shelf_bay(a, 1, b, 1)
    shelf_bay(W - 1 - b, 1, W - 1 - a, 1)
for x in (8, 14):
    r.fill(x, 1, 1, x, 9, 1, "dark_oak_log[axis=y]")
    r.fill(W - 1 - x, 1, 1, W - 1 - x, 9, 1, "dark_oak_log[axis=y]")
r.fill(15, 1, 1, 28, 2, 1, "dark_oak_planks")         # a low sideboard under the board
r.fill(15, 3, 1, 28, 3, 1, "dark_oak_slab[type=bottom]")
for x in (16, 27):
    r.set(x, 4, 1, "lantern[hanging=false]")
for x in (19, 24):
    r.set(x, 4, 1, "potted_fern")
r.fill(16, 9, 0, 27, 9, 0, "stripped_dark_oak_log[axis=x]")   # trim over the board
r.screen(17, 8, 1, facing="south", w=10, h=4, kind="screen")   # the room board: who's here + live tables
r.text(CX - 0.5, 9.5, 0, "The Chess Room", facing="south", size=0.9, colour="#e0b65a")   # on the trim, over the board

# ---- Chess tables ------------------------------------------------------------------------------------------------


def board(x0, y, z0, rim="dark_oak_planks"):
    """An 8 x 8 board with its a8 square at (x0, z0) (black at the north end), a dark oak rim round it."""
    r.box(x0 - 1, y, z0 - 1, x0 + 8, y, z0 + 8, rim)
    for i in range(8):
        for j in range(8):
            r.set(x0 + i, y, z0 + j, "white_concrete" if (i + j) % 2 == 0 else "black_concrete")
    for x, z in ((x0 - 1, z0 - 1), (x0 + 8, z0 - 1), (x0 - 1, z0 + 8), (x0 + 8, z0 + 8)):
        r.set(x, y + 1, z, "candle[candles=1,lit=false]")    # a little brass-ish corner post


def piece(x, y, z, colour, n, king=False):
    r.set(x, y, z, f"{colour}_candle[candles={n},lit={'true' if king else 'false'}]")   # kings wear a crown of flame


CANDLES = {"p": 1, "r": 2, "n": 3, "b": 3, "q": 4, "k": 4}     # more candles = bigger piece; kings are lit
GAMES = (  # board rows from the black (north) end, like a FEN; capitals are white
    # West: an Italian (Two Knights) a few moves in: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.O-O
    ["r.bqkb.r", "pppp.ppp", "..n..n..", "....p...", "..B.P...", ".....N..", "PPPP.PPP", "RNBQ.RK."],
    # East: a Queen's Gambit Declined: 1.d4 d5 2.c4 e6 3.Nc3 Nf6 4.Bg5 Be7
    ["rnbqk..r", "ppp.bppp", "....pn..", "...p..B.", "..PP....", "..N.....", "PP..PPPP", "R..QKBNR"],
)


def set_up(x0, y, z0, rows):
    for rk, row in enumerate(rows):
        for f, ch in enumerate(row):
            if ch != ".":
                piece(x0 + f, y, z0 + rk, "white" if ch.isupper() else "black", CANDLES[ch.lower()], king=ch in "kK")


def hang_lantern(x, z, low=7):
    """A lantern on a chain from the ceiling (or from the beam above, if there is one)."""
    top = H - 2
    while top > low and r.get(x, top, z) != "minecraft:air":
        top -= 1
    r.fill(x, low + 1, z, x, top, z, "iron_chain[axis=y]")
    r.set(x, low, z, "lantern[hanging=true]")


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
    r.set(x, 3, z, "white_candle[candles=3,lit=true]")
board(GX, 2, GZ, rim="stripped_dark_oak_wood")
set_up(GX, 3, GZ, ["rnbqkbnr", "pppppppp", "", "", "", "", "PPPPPPPP", "RNBQKBNR"])
chairs(GX, 2, GZ)
# chandelier: chains down from the beam, a ring of lanterns over the board
for (x, z) in ((20, 12), (23, 12), (20, 15), (23, 15)):
    r.fill(x, 8, z, x, H - 2, z, "iron_chain[axis=y]")
    r.set(x, 7, z, "lantern[hanging=true]")
r.fill(21, 9, 13, 22, 9, 14, "dark_oak_slab[type=top]")
r.fill(21, 10, 13, 22, H - 2, 14, "iron_chain[axis=y]")
for (x, z) in ((21, 13), (22, 13), (21, 14), (22, 14)):
    r.set(x, 8, z, "lantern[hanging=true]")

# The West and East tables, mid-game
SIDE = ((4, 20, "green_carpet", "lime_carpet"), (32, 20, "blue_carpet", "light_blue_carpet"))
for (x0, z0, inner, edge), rows in zip(SIDE, GAMES):
    rug(x0 - 2, z0 - 3, x0 + 9, z0 + 10, 1, inner, edge)
    board(x0, 1, z0)
    set_up(x0, 2, z0, rows)
    chairs(x0, 1, z0)
    for x in (x0 + 1, x0 + 6):                          # two lanterns hanging over each side table
        hang_lantern(x, z0 + 4)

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
# The doorway is a dark passage, not a hole onto the sky outside the room: walking up to it (anywhere within a block
# and a half of the wall) takes you to the Hallway before you'd reach it.
r.fill(CX - 1, 1, D - 1, CX + 1, 4, D - 1, "black_concrete")
for x in (CX - 3, CX + 3):                            # sconces either side of the door
    r.set(x, 3, D - 2, "lantern[hanging=true]")
r.set(CX - 3, 4, D - 2, "dark_oak_slab[type=top]"); r.set(CX + 3, 4, D - 2, "dark_oak_slab[type=top]")
for z in (8, 32):                                     # lanterns hanging from the beams over the walkways
    for x in (8, 17, 26, 35):
        hang_lantern(x, z)
for x in (8, 35):
    hang_lantern(x, 16)
for x in range(3, W - 2, 5):                          # hidden light just over head height so no corner is dark
    for z in range(3, D - 2, 5):
        if r.get(x, 4, z) == "minecraft:air":
            r.set(x, 4, z, "light[level=14]")
r.spawn(CX, 1, 34, facing="north")
r.save()
