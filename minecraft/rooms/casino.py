"""ACE Casino, hand-built for the Minecraft Hangout map. python minecraft/rooms/casino.py

North (top of the preview): the money wheel on the wall with its betting counter, the High Rollers lounge (NW) and the
bar with three video poker machines (NE). West wall: two blackjack tables. East wall: two hold'em tables (the High
Rollers one has red felt). Middle: roulette, craps, baccarat and the jackpot tower. South wall: ten slot machines either
side of the door to the Lounge, the cashier's cage (SW) and a sitting corner with the room's live board (SE).
"""
import math

from lib import Room

W, H, D = 58, 13, 50
CEIL = H - 1
r = Room("casino", "Casino", w=W, h=H, d=D)

# ---- Shell -----------------------------------------------------------------------------------------------------------
r.floor("dark_oak_planks")
r.walls("red_wool", ceiling="dark_oak_planks")
for x in range(W):
    for z in (0, D - 1):
        for y in (1, 2):
            r.set(x, y, z, "dark_oak_planks")
        r.set(x, 3, z, "stripped_dark_oak_log[axis=x]")
        r.set(x, 10, z, "stripped_dark_oak_log[axis=x]")
        r.set(x, 11, z, "dark_oak_planks")
for z in range(D):
    for x in (0, W - 1):
        for y in (1, 2):
            r.set(x, y, z, "dark_oak_planks")
        r.set(x, 3, z, "stripped_dark_oak_log[axis=z]")
        r.set(x, 10, z, "stripped_dark_oak_log[axis=z]")
        r.set(x, 11, z, "dark_oak_planks")
# wall posts: dark wood columns in the walls, a warm froglight sconce in each
for x in range(3, W - 2, 6):
    for z in (0, D - 1):
        r.fill(x, 4, z, x, 9, z, "dark_oak_log")
        r.set(x, 7, z, "ochre_froglight")
for z in range(3, D - 2, 6):
    for x in (0, W - 1):
        r.fill(x, 4, z, x, 9, z, "dark_oak_log")
        r.set(x, 7, z, "ochre_froglight")

# coffered ceiling: beams running east-west and north-south
for z in range(8, D - 1, 8):
    r.fill(1, CEIL - 1, z, W - 2, CEIL - 1, z, "stripped_dark_oak_log[axis=x]")
for x in range(8, W - 1, 8):
    r.fill(x, CEIL - 1, 1, x, CEIL - 1, D - 2, "stripped_dark_oak_log[axis=z]")
for x in range(4, W - 1, 8):
    for z in range(4, D - 1, 8):
        r.set(x, CEIL, z, "pearlescent_froglight")        # a glowing panel in each coffer

# casino carpet: red with a black diamond lattice and gold where the lines cross
for x in range(1, W - 1):
    for z in range(1, D - 1):
        a, b = (x + z) % 6 == 0, (x - z) % 6 == 0
        r.set(x, 1, z, "yellow_carpet" if a and b else "black_carpet" if a or b else "red_carpet")

# the walk from the Lounge door to the wheel: polished stone with gold edges
for z in range(7, D - 1):
    for x in range(26, 33):
        r.set(x, 1, z, "air")
        r.set(x, 0, z, "gold_block" if x in (26, 32) else "polished_deepslate")

# ---- Helpers ---------------------------------------------------------------------------------------------------------
AWAY = lambda dx, dz: ("east" if dx > 0 else "west") if abs(dx) >= abs(dz) else ("south" if dz > 0 else "north")


def chair(x, z, facing_back, block="dark_oak_stairs"):
    """A chair whose back is on the `facing_back` side; you sit looking the other way."""
    r.set(x, 1, z, f"{block}[facing={facing_back},half=bottom]")
    look = {"north": "south", "south": "north", "east": "west", "west": "east"}[facing_back]
    r.seat(x, 1, z, look)


def table(cells, felt, rim="stripped_dark_oak_wood"):
    """A table top at y = 1: felt inside, a wooden rim round the edge. Returns the felt cells."""
    cells = set(cells)
    inner = set()
    for (x, z) in cells:
        edge = any((x + dx, z + dz) not in cells for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        r.set(x, 1, z, rim if edge else felt)
        if not edge:
            inner.add((x, z))
    return inner


def board(x1, x2, z, y, h, game):
    """A screen hanging from the ceiling on chains, live on both sides (x1..x2 wide, at depth z, top row y)."""
    w = x2 - x1 + 1
    r.screen(x1, y, z + 1, facing="south", w=w, h=h, kind="screen", game=game)
    r.screen(x2, y, z - 1, facing="north", w=w, h=h, kind="screen", game=game)
    for x in range(x1 - 1, x2 + 2):                        # a dark frame round the board
        r.set(x, y + 1, z, "polished_blackstone")
        r.set(x, y - h, z, "polished_blackstone")
    for yy in range(y - h + 1, y + 1):
        r.set(x1 - 1, yy, z, "polished_blackstone")
        r.set(x2 + 1, yy, z, "polished_blackstone")
    for x in (x1, x2):
        hang(x, y + 2, z)


def hang(x, y0, z):
    """A chain from y0 up to the ceiling, stopping under a beam rather than cutting through it."""
    for y in range(y0, CEIL):
        if r.get(x, y, z) != "minecraft:air":
            break
        r.set(x, y, z, "iron_chain[axis=y]")


def chandelier(x, z, low=8):
    hang(x, low + 1, z)
    r.set(x, low, z, "gold_block")
    for dx, dz, ax in ((1, 0, "x"), (-1, 0, "x"), (0, 1, "z"), (0, -1, "z")):
        r.set(x + dx, low, z + dz, f"iron_chain[axis={ax}]")
        r.set(x + 2 * dx, low, z + 2 * dz, "iron_chain[axis=y]")
        r.set(x + 2 * dx, low - 1, z + 2 * dz, "lantern[hanging=true]")
    r.set(x, low - 1, z, "lantern[hanging=true]")


# ---- North: the money wheel ------------------------------------------------------------------------------------------
WX, WY = 29, 6                                                       # rim y 2..10, pointer at y 11 under the ceiling
SEG = ["yellow_wool", "red_wool", "blue_wool", "lime_wool", "white_wool", "purple_wool"]
for x in range(WX - 5, WX + 6):
    for y in range(WY - 5, WY + 6):
        dx, dy = x - WX, y - WY
        d = math.hypot(dx, dy)
        if d <= 1.0:
            r.set(x, y, 1, "gold_block")
        elif d <= 3.6:
            seg = int((math.atan2(dy, dx) + math.pi) / (2 * math.pi) * 12) % 12
            r.set(x, y, 1, SEG[seg % len(SEG)])
        elif d <= 4.6:
            r.set(x, y, 1, "gold_block" if (x + y) % 2 else "glowstone")
r.set(WX, WY + 5, 1, "lightning_rod[facing=down]")      # the pointer, just under the ceiling
r.fill(WX - 3, 1, 1, WX + 3, 1, 1, "polished_blackstone_bricks")   # the wheel's plinth
# betting counter in front of the wheel, with the wheel's colours laid out on the felt
counter = [(x, z) for x in range(WX - 5, WX + 6) for z in range(4, 7)]
felt = table(counter, "green_wool")
for i, x in enumerate(range(WX - 4, WX + 5)):
    r.set(x, 2, 5, SEG[i % len(SEG)].replace("wool", "carpet"))
r.set(WX, 2, 5, "air")                                               # the felt you click stays uncovered
r.use(WX, 1, 5, table="casino-wheel-1")
r.screen(21, 7, 1, facing="south", w=3, h=2, kind="screen", game="casino-wheel-1")
r.screen(35, 7, 1, facing="south", w=3, h=2, kind="screen", game="casino-wheel-1")

# ---- NW: High Rollers lounge -----------------------------------------------------------------------------------------
r.fill(3, 1, 2, 13, 1, 10, "black_carpet")
r.fill(4, 1, 3, 12, 1, 9, "red_carpet")
for x in range(3, 14):
    for z in (2, 10):
        r.set(x, 1, z, "yellow_carpet")
r.screen(5, 8, 1, facing="south", w=6, h=3, kind="screen")          # High Rollers: who's here and what's live
r.fill(4, 9, 0, 11, 9, 0, "gold_block")
r.fill(4, 5, 0, 11, 5, 0, "gold_block")
r.text(7.5, 9.5, 0, "High Rollers", facing="south", size=1.0, colour="#f6d03d")     # on the gold strip over the board
for x in range(5, 11):                                               # sofa facing the board
    chair(x, 9, "south", "crimson_stairs")
r.set(4, 1, 9, "crimson_stairs[facing=east,half=bottom]")
r.set(11, 1, 9, "crimson_stairs[facing=west,half=bottom]")
r.fill(6, 1, 6, 9, 1, 6, "dark_oak_slab[type=bottom]")              # coffee table
r.set(6, 2, 6, "white_candle[candles=3,lit=true]")
r.set(9, 2, 6, "red_candle[candles=2,lit=true]")
chair(3, 5, "west", "crimson_stairs")
chair(12, 5, "east", "crimson_stairs")
for x, z in ((2, 2), (14, 2), (2, 10), (14, 10)):
    r.set(x, 1, z, "potted_fern")
chandelier(8, 5)

# ---- NE: the bar, with video poker on the bar top ----------------------------------------------------------------------
BX1, BX2 = 42, 55
r.fill(BX1, 1, 1, BX2, 1, 2, "dark_oak_planks")                      # back bar
r.fill(BX1, 2, 1, BX2, 2, 2, "polished_deepslate_slab[type=bottom]")
colours = ["green", "brown", "yellow", "white", "red", "light_blue", "orange"]
for i, x in enumerate(range(BX1, BX2 + 1)):                          # "bottles" on the shelves
    r.set(x, 2, 1, f"{colours[i % len(colours)]}_candle[candles={1 + i % 4},lit=true]")
    r.set(x, 5, 1, "dark_oak_slab[type=top]")
    r.set(x, 6, 1, f"{colours[(i + 3) % len(colours)]}_candle[candles={1 + (i + 2) % 4},lit=true]")
r.fill(BX1, 3, 1, BX2, 4, 1, "glass")                                # the mirror behind the bottles
r.fill(BX1, 1, 3, BX2, 1, 4, "polished_deepslate")                   # bartender's floor
r.fill(BX1, 1, 5, BX2, 1, 5, "dark_oak_planks")                      # the counter
r.fill(BX1 - 1, 1, 3, BX1 - 1, 1, 5, "dark_oak_planks")
for x in range(BX1, BX2 + 1):
    r.set(x, 2, 5, "polished_deepslate_slab[type=bottom]")
for x in (46, 49, 52):
    # a video poker cabinet built into the bar: the screen on its face, the ledge below it is what you click
    # (ACE Games puts the station on the block at standing height and floats its label just above the cabinet)
    r.set(x, 1, 5, "polished_blackstone_stairs[facing=north,half=top]")
    r.set(x, 2, 5, "ochre_froglight")
    r.use(x, 1, 5, table="casino-videopoker")
    r.screen(x, 2, 6, facing="south", w=1, h=1, kind="screen", game="casino-videopoker")
    r.set(x - 1, 2, 5, "polished_blackstone_wall")
    r.set(x + 1, 2, 5, "polished_blackstone_wall")
    r.set(x, 1, 6, "air")                                            # no carpet in front, so the ledge's face is clear
for x in range(BX1, BX2 + 1, 3):                                     # bar stools, between the machines
    r.set(x, 1, 7, "dark_oak_fence")
    r.set(x, 2, 7, "red_carpet")
chandelier(48, 4, low=9)

# ---- West: blackjack -------------------------------------------------------------------------------------------------
for code, z0 in (("casino-blackjack-1", 16), ("casino-blackjack-2", 30)):
    cells = [(x, z) for x in range(3, 11) for z in range(z0 - 6, z0 + 7) if (x - 3) ** 2 + (z - z0) ** 2 <= 5.4 ** 2]
    table(cells, "green_wool")
    r.fill(1, 1, z0 - 2, 2, 1, z0 + 2, "polished_deepslate")       # dealer's spot
    for i, z in enumerate(range(z0 - 2, z0 + 3)):                   # the card arc in white
        r.set(4 + abs(z - z0) // 2, 2, z, "white_carpet")
    r.set(4, 2, z0, "black_carpet")                                 # the shoe
    r.use(5, 1, z0, table=code)
    for a in (-60, -30, 0, 30, 60):
        cx = 3 + round(7 * math.cos(math.radians(a)))
        cz = z0 + round(7 * math.sin(math.radians(a)))
        chair(cx, cz, AWAY(cx - 3, cz - z0))
    r.screen(1, 6, z0 + 1, facing="east", w=3, h=2, kind="screen", game=code)
    chandelier(6, z0 + 7, low=8)

# ---- East: hold'em -----------------------------------------------------------------------------------------------------
for code, z0, felt_block, rim in (("casino-holdem-1", 16, "green_wool", "stripped_dark_oak_wood"),
                                  ("casino-holdem-2", 32, "red_wool", "gold_block")):
    cx0 = 49
    cells = [(x, z) for x in range(cx0 - 5, cx0 + 6) for z in range(z0 - 7, z0 + 8)
             if ((x - cx0) / 3.6) ** 2 + ((z - z0) / 5.6) ** 2 <= 1]
    inner = table(cells, felt_block, rim)
    for x in range(cx0 - 1, cx0 + 2):                               # five cards down the middle
        r.set(x, 2, z0 - 2 + (x - cx0 + 1) * 2, "white_carpet")
    r.set(cx0, 2, z0, "white_carpet")
    r.use(cx0, 1, z0 + 1, table=code)                               # a bare bit of felt between the cards
    for a in range(30, 360, 40):
        if 340 <= a or a <= 20:
            continue
        a_r = math.radians(a)
        cx = cx0 + round(5.0 * math.cos(a_r))
        cz = z0 + round(7.0 * math.sin(a_r))
        chair(cx, cz, AWAY(cx - cx0, cz - z0), "dark_oak_stairs" if code.endswith("1") else "crimson_stairs")
    r.fill(55, 1, z0 - 2, 56 - 1, 1, z0 + 2, "polished_deepslate")  # dealer's spot by the wall
    r.screen(56, 6, z0 - 1, facing="west", w=3, h=2, kind="screen", game=code)
r.text(57, 7.6, 32, "High Rollers", facing="west", size=0.8, colour="#f6d03d")      # on the wall over its screen

# ---- Middle: roulette, craps, baccarat, the jackpot tower ----------------------------------------------------------
# roulette: a long table, the wheel at the west end and the numbers laid out in red and black
cells = [(x, z) for x in range(13, 26) for z in range(13, 20)]
table(cells, "green_wool")
for (x, z) in ((14, 15), (15, 15), (16, 15), (14, 16), (16, 16), (14, 17), (15, 17), (16, 17)):
    r.set(x, 1, z, "red_concrete" if (x + z) % 2 else "black_concrete")
r.set(15, 1, 16, "polished_blackstone")
r.set(15, 2, 16, "lightning_rod[facing=up]")                       # the wheel's spindle
for x in range(19, 25):
    for z in range(14, 19):
        r.set(x, 2, z, "lime_carpet" if x == 19 else ("red_carpet" if (x + z) % 2 else "black_carpet"))
r.use(18, 1, 16, table="casino-roulette-1")
for x in range(17, 25, 2):
    chair(x, 20, "south")
    chair(x, 12, "north")
board(17, 20, 16, 8, 2, "casino-roulette-1")

# craps: a sunken felt with a raised rail, the pass line and field marked out
cells = [(x, z) for x in range(33, 46) for z in range(13, 20)]
for (x, z) in cells:
    edge = x in (33, 45) or z in (13, 19)
    r.set(x, 1, z, "stripped_dark_oak_wood" if edge else "green_wool")
    if edge:
        r.set(x, 2, z, "dark_oak_slab[type=bottom]")
for x in range(35, 44):
    for z in (14, 18):
        r.set(x, 2, z, "white_carpet")                              # pass line
for x in range(37, 42):
    r.set(x, 2, 16, "yellow_carpet")                                # the field
r.set(39, 2, 15, "red_carpet")                                      # any seven
r.use(39, 1, 17, table="casino-craps-1")
board(38, 41, 16, 8, 2, "casino-craps-1")

# baccarat: a rounded table in blue felt
cells = [(x, z) for x in range(13, 26) for z in range(24, 34) if ((x - 19) / 6.2) ** 2 + ((z - 28.5) / 4.4) ** 2 <= 1]
table(cells, "blue_wool")
for x in (16, 19, 22):
    r.set(x, 2, 27, "white_carpet")
    r.set(x, 2, 30, "white_carpet")
r.use(19, 1, 28, table="casino-baccarat-1")
for x in range(15, 24, 2):
    chair(x, 34, "south")
for z in (27, 30):
    chair(12, z, "west")
    chair(26, z, "east")
board(17, 21, 28, 9, 2, "casino-baccarat-1")

# the jackpot tower: gold and black up to the ceiling, the slots' live screen on all four sides
r.fill(36, 1, 26, 41, 1, 31, "polished_blackstone_slab[type=bottom]")
r.fill(37, 1, 27, 40, 1, 30, "chiseled_polished_blackstone")
r.fill(37, 2, 27, 40, 3, 30, "gold_block")
r.fill(37, 4, 27, 40, 7, 30, "black_concrete")
r.fill(37, 8, 27, 40, 8, 30, "gold_block")
r.fill(37, 9, 27, 40, 10, 30, "ochre_froglight")
r.screen(38, 6, 31, facing="south", w=2, h=2, kind="screen", game="casino-slots")
r.screen(39, 6, 26, facing="north", w=2, h=2, kind="screen", game="casino-slots")
r.screen(41, 6, 29, facing="east", w=2, h=2, kind="screen", game="casino-slots")
r.screen(36, 6, 28, facing="west", w=2, h=2, kind="screen", game="casino-slots")
for tx, tz, face in ((38.5, 30, "south"), (39.5, 27, "north"), (40, 28.5, "east"), (37, 29.5, "west")):
    r.text(tx, 7.5, tz, "Jackpot", facing=face, size=0.6, colour="#f6d03d")         # over the screen on each side

# ---- South: slot machines either side of the door ----------------------------------------------------------------
for x in list(range(13, 24, 2)) + list(range(35, 46, 2)):
    if x in (13, 45):
        continue
    r.set(x, 1, 48, "polished_blackstone")
    r.set(x, 2, 48, "red_concrete")
    r.set(x, 3, 48, "ochre_froglight")
    r.set(x, 4, 48, "gold_block")
    r.set(x, 1, 47, "polished_blackstone_stairs[facing=south,half=top]")   # the button ledge you click
    r.use(x, 1, 47, table="casino-slots")
    r.screen(x, 2, 47, facing="north", w=1, h=1, kind="screen", game="casino-slots")
    r.set(x, 1, 45, "dark_oak_fence")                                      # stool
    r.set(x, 2, 45, "red_carpet")
for x in list(range(14, 24, 2)) + list(range(36, 45, 2)):
    r.set(x, 1, 48, "polished_blackstone_bricks")                          # dividers between machines
    r.set(x, 2, 48, "polished_blackstone_wall")
r.door("south", at=29, to="lounge", frame="gold_block")
r.fill(27, 6, D - 1, 31, 6, D - 1, "gold_block")
# Rooms are pasted with empty space between them, so a bare opening would show the sky. A dark panel fills it (ACE Link
# moves you on as you step up to the door), and the lintel behind the plugin's gold "Lounge" label is dark so it reads.
r.fill(28, 1, D - 1, 30, 4, D - 1, "black_concrete")
r.fill(28, 5, D - 1, 30, 5, D - 1, "polished_blackstone")

# ---- SW: the cashier's cage --------------------------------------------------------------------------------------------
r.fill(1, 1, 38, 6, 1, 47, "polished_deepslate")
for z in range(38, 48):
    r.set(7, 1, z, "dark_oak_planks")
    r.set(7, 2, z, "dark_oak_planks" if z in (38, 47) else "iron_bars")
    r.set(7, 3, z, "dark_oak_planks" if z in (38, 47) else "iron_bars")
    r.set(7, 4, z, "dark_oak_planks")
    r.set(7, 5, z, "stripped_dark_oak_log[axis=z]")
for x in range(1, 8):
    for y in range(1, 6):
        r.set(x, y, 37, "dark_oak_planks" if y < 5 else "stripped_dark_oak_log[axis=x]")
r.fill(8, 1, 40, 8, 1, 45, "dark_oak_slab[type=top]")                      # the window's ledge
for z in (40, 42, 44):
    r.set(7, 2, z, "air")                                                  # teller windows
r.set(8, 2, 42, "white_candle[candles=1,lit=true]")
r.fill(2, 1, 39, 3, 2, 40, "gold_block")                                   # the vault's stacks
r.fill(2, 1, 45, 3, 1, 46, "emerald_block")
r.set(2, 2, 45, "emerald_block")
r.set(4, 4, 42, "lantern[hanging=true]")
r.fill(4, 5, 42, 4, 5, 42, "iron_chain[axis=y]")
r.fill(1, 6, 38, 7, 6, 47, "dark_oak_planks")                              # the cage's roof
r.text(7, 5.5, 42.5, "Cashier", facing="east", size=0.6, colour="#f6d03d")        # on the beam over the windows

# ---- SE: sitting corner with the room's live board -------------------------------------------------------------------
r.fill(46, 1, 39, 55, 1, 47, "black_carpet")
r.fill(47, 1, 40, 54, 1, 46, "red_carpet")
r.screen(56, 7, 41, facing="west", w=5, h=3, kind="screen")              # who's in the casino and what's live
r.fill(56, 8, 40, 56, 8, 46, "gold_block")
r.fill(56, 4, 40, 56, 4, 46, "gold_block")
for z in range(41, 46):
    chair(49, z, "west", "crimson_stairs")
r.set(49, 1, 40, "crimson_stairs[facing=south,half=bottom]")
r.set(49, 1, 46, "crimson_stairs[facing=north,half=bottom]")
r.fill(51, 1, 42, 52, 1, 44, "dark_oak_slab[type=bottom]")
r.set(51, 2, 43, "yellow_candle[candles=3,lit=true]")
for x, z in ((46, 39), (46, 47), (55, 39), (55, 47)):
    r.set(x, 1, z, "potted_bamboo")
chandelier(51, 43, low=9)

# planters with flowering azaleas along the walk
for z in (10, 20, 30, 40):
    for x in (24, 34):
        if r.get(x, 1, z) in ("minecraft:red_carpet", "minecraft:black_carpet", "minecraft:yellow_carpet"):
            r.set(x, 1, z, "polished_blackstone_bricks")
            r.set(x, 2, z, "flowering_azalea")

# ---- Light -----------------------------------------------------------------------------------------------------------
for z in (12, 24, 36):
    chandelier(29, z)
chandelier(39, 22, low=9)
chandelier(19, 22, low=9)
chandelier(19, 39, low=9)
chandelier(39, 39, low=9)
for x in range(3, W - 2, 6):
    for z in range(3, D - 2, 6):
        if r.get(x, 10, z) == "minecraft:air":
            r.set(x, 10, z, "light[level=13]")

keep_clear = {(29, 47), (29, 43)}                                    # where people arrive
for x in range(2, W - 1, 4):
    for z in range(2, D - 1, 4):
        if (x, z) not in keep_clear and r.get(x, 3, z) == "minecraft:air":
            r.set(x, 3, z, "light[level=15]")

r.spawn(29, 1, 43, facing="north")
r.save()
