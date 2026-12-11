"""Dub Off Booth for the Minecraft Hangout map: a glass recording booth with six mics and a big screen, a crowd on
three tiers, a producer desk, scene posters, awards and a green room. python minecraft/rooms/dubbooth.py"""
from lib import Room

W, H, D = 48, 16, 52
r = Room("dubbooth", "Dub Off Booth", w=W, h=H, d=D)

# ---- Shell -----------------------------------------------------------------------------------------------------
r.floor("dark_oak_planks")
r.walls("gray_terracotta", ceiling="dark_oak_planks")
for y in range(1, 4):                                     # wood panelling up to a dark trim line
    for x in range(W):
        r.set(x, y, 0, "dark_oak_planks"); r.set(x, y, D - 1, "dark_oak_planks")
    for z in range(D):
        r.set(0, y, z, "dark_oak_planks"); r.set(W - 1, y, z, "dark_oak_planks")
for x in range(W):
    r.set(x, 4, 0, "polished_blackstone_bricks"); r.set(x, 4, D - 1, "polished_blackstone_bricks")
for z in range(D):
    r.set(0, 4, z, "polished_blackstone_bricks"); r.set(W - 1, 4, z, "polished_blackstone_bricks")
for z in range(0, D, 6):                                  # log pillars down the side walls
    r.fill(0, 1, z, 0, H - 2, z, "stripped_dark_oak_log[axis=y]")
    r.fill(W - 1, 1, z, W - 1, H - 2, z, "stripped_dark_oak_log[axis=y]")
for x in range(0, W, 6):
    r.fill(x, 1, D - 1, x, H - 2, D - 1, "stripped_dark_oak_log[axis=y]")
# ceiling beams and warm lights
for z in range(18, D, 6):
    r.fill(1, H - 2, z, W - 2, H - 2, z, "stripped_dark_oak_log[axis=x]")
for x in range(4, W - 2, 6):
    for z in range(21, D - 1, 6):
        r.set(x, H - 1, z, "ochre_froglight")
for x in (12, 24, 36):
    for z in (22, 28):
        r.set(x, H - 2, z, "chain"); r.set(x, H - 3, z, "lantern[hanging=true]")

# ---- The booth (north end, z 0..17, x 7..40) -------------------------------------------------------------------
BX1, BX2, BZ = 7, 40, 17
r.fill(BX1 + 1, 0, 1, BX2 - 1, 0, BZ - 1, "smooth_stone")
r.fill(BX1 + 1, 1, 1, BX2 - 1, 1, BZ - 1, "gray_carpet")
for x in range(BX1, BX2 + 1):                             # acoustic foam checker on the back wall
    for y in range(1, 9):
        r.set(x, y, 0, "black_wool" if (x + y) % 2 else "gray_wool")
for z in range(0, BZ + 1):                                # side walls, foam inside
    for y in range(1, 9):
        r.set(BX1, y, z, "polished_blackstone_bricks"); r.set(BX2, y, z, "polished_blackstone_bricks")
        if 1 <= z < BZ:
            r.set(BX1 + 1, y, z, "black_wool" if (z + y) % 2 else "gray_wool")
            r.set(BX2 - 1, y, z, "black_wool" if (z + y) % 2 else "gray_wool")
r.fill(BX1, 9, 0, BX2, 9, BZ, "polished_blackstone_bricks")   # booth roof
r.fill(BX1 + 2, 8, 2, BX2 - 2, 8, BZ - 1, "gray_wool")         # foam ceiling
for x in range(12, BX2 - 2, 6):
    for z in (5, 12):
        r.set(x, 8, z, "pearlescent_froglight")
# front: sill, glass, a solid header up to the status board
r.fill(BX1, 1, BZ, BX2, 1, BZ, "polished_blackstone")
r.fill(BX1, 2, BZ, BX2, 6, BZ, "glass")
r.fill(BX1, 7, BZ, BX2, 12, BZ, "black_concrete")
r.fill(BX1, 13, BZ, BX2, 13, BZ, "polished_blackstone_bricks")
for x in range(BX1, BX2 + 1, 6):
    r.fill(x, 1, BZ, x, 12, BZ, "polished_blackstone")
r.fill(BX1, 1, BZ, BX1, 13, BZ, "polished_blackstone"); r.fill(BX2, 1, BZ, BX2, 13, BZ, "polished_blackstone")
# booth door (east end of the glass)
r.set(37, 1, BZ, "dark_oak_door[facing=south,half=lower,hinge=left,open=false]")
r.set(37, 2, BZ, "dark_oak_door[facing=south,half=upper,hinge=left,open=false]")
r.fill(37, 3, BZ, 37, 6, BZ, "polished_blackstone")
r.set(37, 0, BZ + 1, "polished_blackstone"); r.set(37, 0, BZ - 1, "polished_blackstone")
# six mics on a line, a yellow tape mark and a script stand at each
MICS = [11, 15, 19, 28, 32, 36]
for i, x in enumerate(MICS):
    z = 9
    r.set(x, 1, z, "yellow_carpet")
    r.set(x, 1, z - 1, "polished_blackstone_wall")
    r.set(x, 2, z - 1, "chain")
    r.set(x, 3, z - 1, "lightning_rod[facing=up]")
    r.set(x, 4, z - 1, "end_rod[facing=up]")
    r.set(x + 1, 1, z - 2, "dark_oak_fence")
    r.set(x + 1, 2, z - 2, "dark_oak_trapdoor[facing=south,half=top,open=false]")
    r.text(x, 6, 1, f"MIC {i + 1}", facing="south", size=0.5)
# monitor speakers either side of the screen
for x in (17, 30):
    r.fill(x, 2, 1, x, 4, 1, "black_concrete")
    r.set(x, 3, 2, "polished_blackstone_button[face=wall,facing=south]")
# the booth's big screen on the foam wall (seen through the glass from the crowd)
r.screen(21, 7, 1, facing="south", w=6, h=3, kind="screen")
r.fill(20, 4, 1, 27, 4, 1, "polished_blackstone_bricks")
r.fill(20, 8, 1, 27, 8, 1, "polished_blackstone_bricks")
# outside the glass: ON AIR light and the status board
r.screen(22, 11, BZ + 1, facing="south", w=4, h=2, kind="screen")
r.fill(10, 10, BZ + 1, 14, 11, BZ + 1, "red_terracotta")
r.fill(11, 10, BZ + 1, 13, 11, BZ + 1, "shroomlight")
r.text(12, 9.2, BZ + 1, "ON AIR", facing="south", size=0.6, colour="#ff5a4a")
r.fill(33, 10, BZ + 1, 37, 11, BZ + 1, "dark_oak_planks")
r.text(35, 10.4, BZ + 2, "BOOTH", facing="south", size=0.6, colour="#ffd27a")

# ---- Crowd: three tiers facing the glass -----------------------------------------------------------------------
TIERS = [(21, 0), (25, 1), (29, 2)]
for row, (z, lift) in enumerate(TIERS):
    if lift:
        r.fill(8, 1, z - 1, 39, lift, 33, "dark_oak_planks")
        r.fill(8, lift, z - 1, 39, lift, z - 1, "polished_blackstone_bricks")   # step nosing
    for x in list(range(9, 22)) + list(range(26, 39)):
        r.set(x, lift + 1, z, "crimson_stairs[facing=south,half=bottom]")
        r.seat(x, lift + 1, z, "north")
    r.set(8, lift + 1, z, "dark_oak_trapdoor[facing=east,half=bottom,open=true]")
    r.set(39, lift + 1, z, "dark_oak_trapdoor[facing=west,half=bottom,open=true]")
    r.set(22, lift + 1, z, "dark_oak_trapdoor[facing=west,half=bottom,open=true]")
    r.set(25, lift + 1, z, "dark_oak_trapdoor[facing=east,half=bottom,open=true]")
# aisle steps up the middle and a red runner to the door
r.clear(23, 1, 23, 24, 2, 33)
for z in range(23, 34):
    lift = 0 if z < 24 else (1 if z < 28 else 2)
    if lift:
        r.fill(23, 1, z, 24, lift, z, "dark_oak_planks")
    r.set(23, lift + 1, z, "red_carpet"); r.set(24, lift + 1, z, "red_carpet")
for z in range(19, 23):
    r.set(23, 1, z, "red_carpet"); r.set(24, 1, z, "red_carpet")
r.set(23, 3, 34, "red_carpet"); r.set(24, 3, 34, "red_carpet")
r.fill(23, 1, 34, 24, 2, 34, "dark_oak_planks")
r.set(23, 2, 35, "dark_oak_stairs[facing=north,half=bottom]"); r.set(24, 2, 35, "dark_oak_stairs[facing=north,half=bottom]")
r.fill(23, 1, 35, 24, 1, 35, "dark_oak_planks")
r.set(23, 1, 36, "dark_oak_stairs[facing=north,half=bottom]"); r.set(24, 1, 36, "dark_oak_stairs[facing=north,half=bottom]")
r.fill(8, 1, 34, 22, 3, 34, "dark_oak_planks"); r.fill(25, 1, 34, 39, 3, 34, "dark_oak_planks")
for x in range(8, 40):
    if x not in (23, 24):
        r.set(x, 4, 34, "dark_oak_fence")
for z in range(37, D - 1):
    r.set(23, 1, z, "red_carpet"); r.set(24, 1, z, "red_carpet")

# ---- Producer desk (west, facing the booth) --------------------------------------------------------------------
r.fill(2, 1, 20, 6, 1, 20, "dark_oak_planks")
r.fill(2, 2, 20, 6, 2, 20, "smooth_stone_slab[type=bottom]")
for x in (2, 4, 6):
    r.set(x, 3, 20, "stone_button[face=floor,facing=north]")
for x, col in ((3, ["lime", "lime", "yellow", "red"]), (5, ["lime", "yellow", "yellow", "red"])):
    for i, c in enumerate(col):
        r.set(x, 2 + i, 19, f"{c}_stained_glass")
    r.set(x, 1, 19, "glowstone")
r.set(4, 1, 21, "dark_oak_stairs[facing=south,half=bottom]")
r.seat(4, 1, 21, "north")
r.fill(2, 1, 18, 6, 1, 18, "black_concrete")
r.screen(1, 7, 23, facing="east", w=3, h=2, kind="screen")
r.text(1, 4.6, 26, "CONTROL", facing="east", size=0.5, colour="#ffd27a")

# ---- Scene posters on the east wall ----------------------------------------------------------------------------
POSTERS = [(21, "orange", "yellow", "KITCHEN"), (27, "red", "black", "DO NOT TOUCH"), (33, "purple", "yellow", "ROYAL DECREE")]
for z0, bg, fg, title in POSTERS:
    r.fill(W - 1, 5, z0 - 2, W - 1, 10, z0 + 2, "dark_oak_planks")      # frame inset into the wall
    for z in range(z0 - 1, z0 + 2):
        for y in range(6, 10):
            r.set(W - 1, y, z, f"{bg}_wool")
    r.set(W - 1, 8, z0, f"{fg}_wool"); r.set(W - 1, 7, z0, f"{fg}_wool")
    r.text(W - 2, 4.5, z0, title, facing="west", size=0.45, colour="#ffe6b0")
    r.set(W - 2, 11, z0, "lantern[hanging=false]")
    r.set(W - 2, 10, z0, "dark_oak_slab[type=top]")

# ---- Awards shelf (south-west corner) --------------------------------------------------------------------------
r.fill(2, 1, 46, 14, 1, 49, "red_carpet")
for x, label in ((4, "BEST DUB"), (8, "MOST LAUGHS"), (12, "CROWD FAV")):
    r.set(x, 1, 49, "quartz_pillar[axis=y]")
    r.set(x, 2, 49, "gold_block")
    r.set(x, 3, 49, "yellow_candle[candles=3,lit=true]")
    r.text(x, 5, D - 2, label, facing="north", size=0.4, colour="#ffd27a")
r.set(2, 1, 44, "potted_fern"); r.set(14, 1, 44, "potted_fern")

# ---- Green room (south-east corner) ----------------------------------------------------------------------------
GX, GZ = 34, 40
r.fill(GX, 1, GZ, W - 2, 5, GZ, "stripped_dark_oak_log[axis=x]")
r.fill(GX, 1, GZ, GX, 5, D - 2, "stripped_dark_oak_log[axis=z]")
r.clear(GX, 1, 44, GX, 3, 46)                                         # its doorway
r.fill(GX + 1, 1, GZ + 1, W - 2, 1, D - 2, "green_carpet")
r.fill(GX + 1, 6, GZ, W - 2, 6, D - 2, "dark_oak_slab[type=bottom]")
for z in range(43, 49):                                               # sofa along the east wall
    r.set(W - 2, 1, z, "green_wool")
    r.set(W - 3, 1, z, "dark_oak_stairs[facing=east,half=bottom]" if z not in (43, 48) else "green_wool")
    if z not in (43, 48):
        r.seat(W - 3, 1, z, "west")
r.set(41, 1, 45, "dark_oak_fence"); r.set(41, 2, 45, "dark_oak_pressure_plate")
r.set(41, 1, 46, "dark_oak_fence"); r.set(41, 2, 46, "dark_oak_pressure_plate")
r.set(W - 2, 1, 49, "potted_bamboo"); r.set(GX + 1, 1, D - 2, "potted_fern")
r.set(W - 2, 2, 42, "lantern[hanging=false]"); r.set(W - 2, 1, 42, "dark_oak_planks")
r.screen(GX + 4, 4, D - 2, facing="north", w=3, h=2, kind="screen")
r.text(GX + 5, 5, GZ - 1, "GREEN ROOM", facing="south", size=0.45, colour="#b8f0b0")
r.set(GX + 6, 4, D - 2, "black_concrete")

# ---- Door and spawn --------------------------------------------------------------------------------------------
r.door("south", at=24, to="hallway", frame="polished_blackstone_bricks")
r.set(24, 7, D - 2, "lantern[hanging=false]"); r.set(24, 6, D - 2, "polished_blackstone_brick_slab[type=top]")
r.spawn(21, 1, 45, facing="north")
r.save()
