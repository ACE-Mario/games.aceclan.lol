"""Walk-in Dungeon: a vaulted stone crypt hall. Two rows of pillars with torches, a mossy cracked floor with a
dark path up the middle, a campaign map table on a plinth, a jail cell and a bone pit in the side aisles, and at
the far end a sealed iron-bound door to nowhere. One door: south to the Hallway.
python minecraft/rooms/dungeon.py"""
from lib import Room

W, H, D = 35, 14, 29
r = Room("dungeon", "Walk-in Dungeon", w=W, h=H, d=D)
MID = W // 2                                    # 17: the middle aisle


def noise(x, z, n):
    """A fixed scatter so the build is the same every run."""
    return ((x * 73856093) ^ (z * 19349663) ^ (n * 83492791)) % 100


# ---- Floor: worn stone bricks, a deepslate path up the middle -----------------------------------------------------
for x in range(W):
    for z in range(D):
        v = noise(x, z, 1)
        b = "stone_bricks"
        if v < 14:
            b = "cracked_stone_bricks"
        elif v < 24:
            b = "mossy_stone_bricks"
        elif v < 30:
            b = "andesite"
        r.set(x, 0, z, b)
for z in range(1, D - 1):
    for x in range(MID - 2, MID + 3):
        edge = x in (MID - 2, MID + 2)
        r.set(x, 0, z, "polished_deepslate" if edge else ("deepslate_tiles" if noise(x, z, 2) > 18 else "cracked_deepslate_tiles"))

# ---- Shell: blackstone footing, deepslate brick walls, stone brick upper, a vaulted ceiling -----------------------
r.walls("deepslate_bricks", ceiling="deepslate_tiles")
for x in range(W):
    for z in (0, D - 1):
        r.set(x, 1, z, "polished_blackstone_bricks")
        r.set(x, 6, z, "chiseled_deepslate" if x % 6 == 2 else "polished_deepslate")
        for y in range(7, H - 1):
            r.set(x, y, z, "stone_bricks" if noise(x, y, 3) > 20 else "cracked_stone_bricks")
for z in range(D):
    for x in (0, W - 1):
        r.set(x, 1, z, "polished_blackstone_bricks")
        r.set(x, 6, z, "chiseled_deepslate" if z % 6 == 2 else "polished_deepslate")
        for y in range(7, H - 1):
            r.set(x, y, z, "stone_bricks" if noise(z, y, 4) > 20 else "mossy_stone_bricks")
# wall buttresses between the pillar bays, with a step out at the bottom
for z in (4, 11, 18, 25):
    for x, f in ((1, "east"), (W - 2, "west")):
        r.fill(x, 1, z, x, H - 2, z, "polished_deepslate")
        r.set(x, 1, z, "polished_blackstone_bricks")
# lower the ceiling over the side aisles, leave the nave tall
r.fill(1, H - 3, 1, 5, H - 2, D - 2, "deepslate_tiles")
r.fill(W - 6, H - 3, 1, W - 2, H - 2, D - 2, "deepslate_tiles")
for z in range(1, D - 1):
    r.set(6, H - 3, z, "deepslate_tile_stairs[facing=west,half=top]")
    r.set(W - 7, H - 3, z, "deepslate_tile_stairs[facing=east,half=top]")

# ---- Pillars: 3 x 3, carved base and capital, arches between them --------------------------------------------------
PX = (7, 27)                                    # pillar centres across
PZ = (7, 14, 21)                                # pillar centres along
for cx in PX:
    for cz in PZ:
        r.fill(cx - 1, 1, cz - 1, cx + 1, H - 2, cz + 1, "deepslate_bricks")
        r.fill(cx - 1, 1, cz - 1, cx + 1, 1, cz + 1, "polished_blackstone_bricks")
        r.fill(cx - 1, 2, cz - 1, cx + 1, 2, cz + 1, "chiseled_deepslate")
        r.fill(cx - 1, 8, cz - 1, cx + 1, 8, cz + 1, "chiseled_stone_bricks")
        for (dx, dz, f) in ((0, -2, "south"), (0, 2, "north"), (-2, 0, "east"), (2, 0, "west")):
            r.set(cx + dx, 1, cz + dz, f"polished_blackstone_brick_stairs[facing={f},half=bottom]")
            r.set(cx + dx, 9, cz + dz, f"deepslate_brick_stairs[facing={f},half=top]")
            # a torch on each face at head height
            r.set(cx + dx, 5, cz + dz, f"wall_torch[facing={'north' if dz < 0 else 'south' if dz > 0 else 'west' if dx < 0 else 'east'}]")
# arches along each row (between pillars) and across the nave
for cx in PX:
    for z1, z2 in ((8, 13), (15, 20)):
        r.fill(cx, H - 3, z1 + 1, cx, H - 2, z2 - 1, "deepslate_bricks")
        r.set(cx, H - 4, z1 + 1, "deepslate_brick_stairs[facing=north,half=top]")
        r.set(cx, H - 4, z2 - 1, "deepslate_brick_stairs[facing=south,half=top]")
for cz in PZ:
    r.fill(PX[0] + 2, H - 2, cz, PX[1] - 2, H - 2, cz, "polished_deepslate")
    r.set(PX[0] + 2, H - 3, cz, "deepslate_brick_stairs[facing=west,half=top]")
    r.set(PX[1] - 2, H - 3, cz, "deepslate_brick_stairs[facing=east,half=top]")
    for x in range(PX[0] + 3, PX[1] - 2):
        if x % 4 == 1:
            r.set(x, H - 3, cz, "iron_chain[axis=y]")

# ---- Chandeliers: iron chains with soul lanterns down the nave, warm lanterns in the aisles ----------------------
for cz in (10, 17, 24):
    for y in range(H - 4, H - 1):
        r.set(MID, y, cz, "iron_chain[axis=y]")
    r.set(MID, H - 5, cz, "lantern[hanging=true]")
    for dx in (-2, 2):
        r.set(MID + dx, H - 4, cz, "iron_chain[axis=y]")
        r.set(MID + dx, H - 5, cz, "soul_lantern[hanging=true]")
    r.fill(MID - 2, H - 4, cz, MID + 2, H - 4, cz, "iron_bars[east=true,west=true]")
    for dx in (-2, 0, 2):
        r.set(MID + dx, H - 4, cz, "iron_chain[axis=y]")
for z in (8, 15, 22):
    r.set(3, H - 4, z, "lantern[hanging=true]")
    r.set(W - 4, H - 4, z, "lantern[hanging=true]")
# hidden lights so nothing is pitch black (torchlight still sets the mood)
for x in (4, MID, W - 5):
    for z in (4, 11, 18, 25):
        if r.get(x, 7, z) == "minecraft:air":
            r.set(x, 7, z, "light[level=9]")

# the far corners sit between buttresses, out of the torchlight: a low glow so they aren't pitch black
for (x, z) in ((2, 2), (W - 3, 2), (2, D - 3), (W - 3, D - 3)):
    r.set(x, 3, z, "light[level=8]")

# ---- North end: the door to nowhere --------------------------------------------------------------------------------
# a raised dais, steps up, a big arch cut into the wall, and an iron-bound double door set in solid rock
r.fill(MID - 6, 1, 1, MID + 6, 1, 3, "polished_deepslate")
for x in range(MID - 6, MID + 7):
    r.set(x, 1, 4, "polished_deepslate_stairs[facing=south,half=bottom]")
r.fill(MID - 4, 2, 1, MID + 4, 2, 1, "polished_blackstone_bricks")       # plinth under the doorway
# the arch itself: a 5-wide, 7-tall frame of blackstone round the doors
r.fill(MID - 4, 2, 1, MID - 3, 10, 1, "polished_blackstone_bricks")
r.fill(MID + 3, 2, 1, MID + 4, 10, 1, "polished_blackstone_bricks")
r.fill(MID - 2, 9, 1, MID + 2, 10, 1, "polished_blackstone_bricks")
r.set(MID - 2, 8, 1, "polished_blackstone_brick_stairs[facing=east,half=top]")
r.set(MID + 2, 8, 1, "polished_blackstone_brick_stairs[facing=west,half=top]")
r.set(MID, 10, 1, "chiseled_polished_blackstone")
r.set(MID - 3, 10, 1, "gilded_blackstone"); r.set(MID + 3, 10, 1, "gilded_blackstone")
# behind the doors is just rock: a door to nowhere
r.fill(MID - 2, 3, 0, MID + 2, 7, 0, "deepslate")
# the doors, closed: a three-leaf iron-bound gate filling the middle of the arch, a half-raised portcullis above
for x, hinge in ((MID - 1, "left"), (MID, "left"), (MID + 1, "right")):
    r.set(x, 3, 1, f"dark_oak_door[facing=south,half=lower,hinge={hinge},open=false]")
    r.set(x, 4, 1, f"dark_oak_door[facing=south,half=upper,hinge={hinge},open=false]")
for x in (MID - 2, MID + 2):
    r.fill(x, 3, 1, x, 4, 1, "polished_blackstone_bricks")
r.fill(MID - 2, 5, 1, MID + 2, 5, 1, "polished_blackstone_bricks")
r.fill(MID - 2, 6, 1, MID + 2, 7, 1, "iron_bars[east=true,west=true]")
for x in (MID - 5, MID + 5):                    # braziers each side of the arch
    r.set(x, 2, 2, "polished_blackstone_wall")
    r.set(x, 3, 2, "soul_lantern[hanging=false]")
for x in (MID - 3, MID + 3):
    r.set(x, 2, 3, "skeleton_skull[rotation=8]")
    r.set(x, 5, 2, "wall_torch[facing=south]")
r.set(MID - 6, 2, 2, "cobweb"); r.set(MID + 6, 9, 1, "cobweb")
# banners hanging either side, high up
for x in (MID - 8, MID + 8):
    r.set(x, 9, 1, "black_wall_banner[facing=south]")
    r.set(x, 7, 1, "wall_torch[facing=south]")

# ---- Middle: the campaign map table on a plinth ------------------------------------------------------------------
TZ = 14
r.fill(MID - 3, 1, TZ - 2, MID + 3, 1, TZ + 2, "polished_blackstone_bricks")
for x in range(MID - 3, MID + 4):
    r.set(x, 1, TZ - 3, "polished_blackstone_brick_stairs[facing=south,half=bottom]")
    r.set(x, 1, TZ + 3, "polished_blackstone_brick_stairs[facing=north,half=bottom]")
for z in range(TZ - 2, TZ + 3):
    r.set(MID - 4, 1, z, "polished_blackstone_brick_stairs[facing=east,half=bottom]")
    r.set(MID + 4, 1, z, "polished_blackstone_brick_stairs[facing=west,half=bottom]")
r.fill(MID - 2, 2, TZ - 1, MID + 2, 2, TZ + 1, "dark_oak_planks")        # the table, waist high on the plinth
for x in (MID - 3, MID + 3):
    for z in (TZ - 1, TZ, TZ + 1):
        r.set(x, 2, z, f"dark_oak_stairs[facing={'east' if x < MID else 'west'},half=top]")
MAP = ["bglbg", "ggbll", "bgggb"]               # a little painted map in carpet: brown land, green woods, blue water
for j, row in enumerate(MAP):
    for i, c in enumerate(row):
        r.set(MID - 2 + i, 3, TZ - 1 + j, {"b": "brown_carpet", "g": "green_carpet", "l": "light_blue_carpet"}[c])
r.set(MID - 2, 3, TZ - 1, "white_candle[candles=3,lit=true]")
r.set(MID + 2, 3, TZ + 1, "white_candle[candles=2,lit=true]")
for x, z in ((MID - 3, TZ - 2), (MID + 3, TZ - 2), (MID - 3, TZ + 2), (MID + 3, TZ + 2)):
    r.set(x, 2, z, "polished_blackstone_wall")
    r.set(x, 3, z, "lantern[hanging=false]")

# ---- West aisle: a jail cell, chains on the wall ------------------------------------------------------------------
r.fill(1, 1, 13, 5, 1, 20, "cobblestone")
for z in range(13, 21):
    if noise(3, z, 5) < 40:
        r.set(2, 1, z, "mossy_cobblestone")
r.fill(1, 2, 13, 5, 2, 13, "iron_bars[east=true,west=true]")
r.fill(1, 2, 20, 5, 2, 20, "iron_bars[east=true,west=true]")
for z in range(13, 21):
    r.fill(5, 2, z, 5, 5, z, "iron_bars[north=true,south=true]")
r.fill(1, 2, 13, 5, 5, 13, "iron_bars[east=true,west=true]")
r.fill(1, 2, 20, 5, 5, 20, "iron_bars[east=true,west=true]")
r.fill(5, 2, 13, 5, 5, 13, "iron_bars[south=true,west=true]")    # corners: the front bars run south from here
r.fill(5, 2, 20, 5, 5, 20, "iron_bars[north=true,west=true]")
r.fill(1, 6, 13, 5, 6, 20, "polished_deepslate")
r.set(5, 2, 16, "iron_door[facing=west,half=lower,hinge=left,open=false]")
r.set(5, 3, 16, "iron_door[facing=west,half=upper,hinge=left,open=false]")
r.set(5, 4, 16, "polished_deepslate")
r.fill(5, 4, 16, 5, 5, 16, "iron_bars[north=true,south=true]")
for z in (15, 17):
    r.fill(1, 3, z, 1, 5, z, "iron_chain[axis=y]")
r.set(2, 2, 19, "skeleton_skull[rotation=6]")
r.set(2, 2, 18, "bone_block[axis=x]")
r.set(3, 2, 14, "hay_block[axis=y]")
r.set(1, 2, 17, "cobweb"); r.set(4, 5, 14, "cobweb")
r.set(4, 2, 19, "cauldron")

# ---- East aisle: a bone pit and an old altar ---------------------------------------------------------------------
r.fill(W - 5, 0, 13, W - 3, 0, 15, "soul_soil")
for (x, z) in ((W - 5, 13), (W - 3, 14), (W - 4, 15)):
    r.set(x, 1, z, "bone_block[axis=y]")
r.set(W - 4, 1, 13, "skeleton_skull[rotation=4]")
r.set(W - 3, 1, 15, "soul_lantern[hanging=false]")
for x in range(W - 6, W - 1):
    r.set(x, 1, 12, "polished_blackstone_wall")
    r.set(x, 1, 16, "polished_blackstone_wall")
r.set(W - 6, 1, 14, "polished_blackstone_wall")
# altar against the east wall
r.fill(W - 3, 1, 19, W - 2, 1, 21, "polished_blackstone_bricks")
r.fill(W - 3, 2, 19, W - 3, 2, 21, "polished_blackstone_brick_slab[type=bottom]")
r.set(W - 2, 2, 20, "chiseled_polished_blackstone")
r.set(W - 2, 3, 20, "wither_skeleton_skull[rotation=12]")
r.set(W - 3, 3, 19, "black_candle[candles=4,lit=true]")
r.set(W - 3, 3, 21, "black_candle[candles=2,lit=true]")
r.set(W - 2, 6, 20, "red_wall_banner[facing=west]")

# ---- Corners and walls: weapon racks of chains, cobwebs, skulls, rubble -----------------------------------------
for (x, z) in ((1, 1), (W - 2, 1), (1, D - 2), (W - 2, D - 2)):
    r.set(x, H - 3, z, "cobweb")
for (x, z, rot) in ((2, 6, 2), (W - 3, 7, 10), (3, 23, 0), (W - 4, 24, 8)):
    r.set(x, 1, z, f"skeleton_skull[rotation={rot}]")
for (x, z) in ((2, 9), (W - 3, 9), (3, 25), (W - 3, 3)):
    r.set(x, 1, z, "cobblestone_slab[type=bottom]")
for (x, z, f) in ((1, 7, "east"), (W - 2, 7, "west"), (1, 22, "east"), (W - 2, 22, "west")):
    r.set(x, 5, z, f"wall_torch[facing={f}]")
for z in (2, 9, 16, 23):
    r.set(0, 9, z, "polished_deepslate")

# ---- South end: the way back to the Hallway, and a live board over it ---------------------------------------------
r.door("south", at=MID, to="hallway", frame="polished_blackstone_bricks")
# The opening is the room's outer wall, so it would look straight out at the sky. Give it a deep stone porch instead
# (jambs and an arch one block in), with a dark passage at the back. You're taken to the Hallway as you step into the
# porch, before you reach the back.
r.fill(MID - 1, 1, D - 1, MID + 1, 4, D - 1, "black_concrete")
for x in (MID - 2, MID + 2):
    r.fill(x, 1, D - 2, x, 5, D - 2, "polished_blackstone_bricks")
    r.set(x, 1, D - 2, "chiseled_polished_blackstone")
r.fill(MID - 2, 6, D - 2, MID + 2, 6, D - 2, "polished_blackstone_bricks")    # keep y 5 open: the door's name label floats there
r.set(MID, 6, D - 2, "chiseled_polished_blackstone")
for x in (MID - 3, MID + 3):
    r.set(x, 4, D - 2, "wall_torch[facing=north]")
r.screen(MID + 2, 10, D - 2, facing="north", w=5, h=2, kind="screen")
# the room's name, flat on the wall between the arch and the board (z = the wall block, so it sits on its face)
r.text(MID, 7.6, D - 1, "Walk-in Dungeon", facing="north", size=0.6, colour="#f3d9a4")

r.spawn(MID, 1, D - 6, facing="north")
r.save()
