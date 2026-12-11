"""Town of ACE Square for the Minecraft Hangout map: an outdoor village square inside a low stone town wall.
Sixteen houses (one per Town of ACE seat) stand in a ring facing a cobbled square, the gallows in the middle, the town
hall with its bell tower and live notice board on the north side, lamp posts, benches and trees. One gate in the south
wall leads back to the Hallway.  python minecraft/rooms/townsquare.py"""
import math
import random

from lib import Room, FACES

W = D = 95                     # outdoors, so no ceiling: just the ground and a town wall round the edge
H = 24
C = 47                         # the middle of the square (the gallows)
rnd = random.Random(20261211)

r = Room("townsquare", "Town of ACE Square", w=W, h=H, d=D)

OPP = {"north": "south", "south": "north", "east": "west", "west": "east"}
NAME = {v: k for k, v in FACES.items()}


def dist(x, z):
    return math.hypot(x - C, z - C)


# ---- Ground --------------------------------------------------------------------------------------------------------
for x in range(W):
    for z in range(D):
        d = dist(x, z)
        if d <= 9.5:            # the gallows yard: old cobbles
            b = rnd.choice(["cobblestone", "cobblestone", "mossy_cobblestone", "andesite"])
        elif d <= 10.5:
            b = "polished_andesite"
        elif d <= 27.5:         # the square: worn stone bricks
            b = rnd.choice(["stone_bricks"] * 5 + ["cracked_stone_bricks", "andesite", "cobblestone"])
        elif d <= 28.6:
            b = "polished_andesite"
        else:
            b = "grass_block"
        r.set(x, 0, z, b)

# a cross of darker paving through the square
for t in range(-27, 28):
    for (x, z) in ((C + t, C), (C, C + t)):
        if 10.5 < dist(x, z) <= 27.5:
            r.set(x, 0, z, "polished_andesite" if abs(t) % 6 else "chiseled_stone_bricks")


# ---- The town wall -------------------------------------------------------------------------------------------------
def wall_block():
    return rnd.choice(["stone_bricks"] * 4 + ["mossy_stone_bricks", "cracked_stone_bricks", "cobblestone"])


WALL_TOP = 5                   # solid to y = 5, battlements on top: high enough to hide most of the rooms next door
for i in range(W):
    for (x, z) in ((i, 0), (i, D - 1), (0, i), (W - 1, i)):
        for y in range(1, WALL_TOP + 1):
            r.set(x, y, z, wall_block())
        r.set(x, WALL_TOP + 1, z, "stone_brick_wall" if i % 2 == 0 else "air")       # battlements
for (x, z) in ((0, 0), (W - 1, 0), (0, D - 1), (W - 1, D - 1)):          # corner towers
    r.fill(x - 1, 1, z - 1, x + 1, WALL_TOP + 3, z + 1, "stone_bricks")
    for (dx, dz) in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        r.set(x + dx, WALL_TOP + 4, z + dz, "stone_brick_wall")
    r.set(x, WALL_TOP + 4, z, "lantern")
for i in range(8, W - 8, 16):                                             # buttress steps along the wall
    for (x, z, f) in ((i, 1, "south"), (i, D - 2, "north"), (1, i, "east"), (W - 2, i, "west")):
        if abs(i - C) > 6:
            r.set(x, 1, z, "stone_brick_stairs[facing=%s,half=bottom]" % OPP[f])

# the gate back to the Hallway: a gatehouse with two towers. Walking into the gate takes you to the Hallway. Its doors
# stay shut, so nobody looks out of the gap into the empty world beyond the town wall.
r.door("south", at=C, to="hallway")
for gx in (C - 3, C + 3):                                                 # towers either side, 3 x 3, out into the square
    r.fill(gx - 1, 1, D - 3, gx + 1, WALL_TOP + 3, D - 1, "stone_bricks")
    for (dx, dz) in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        r.set(gx + dx, WALL_TOP + 4, D - 3 + (dz + 1), "stone_brick_wall")
    r.fill(gx - 1, 1, D - 3, gx + 1, 1, D - 3, "polished_andesite")
    r.set(gx, WALL_TOP + 1, D - 4, "spruce_fence")                         # a lantern on a bracket over each tower foot
    r.set(gx, WALL_TOP, D - 4, "lantern[hanging=true]")
r.fill(C - 1, 5, D - 1, C + 1, WALL_TOP + 2, D - 1, "stone_bricks")        # the wall over the gate (door name sits here)
r.fill(C - 1, WALL_TOP + 3, D - 1, C + 1, WALL_TOP + 3, D - 1, "stone_brick_wall")
for y in range(1, 5):                                                     # the gate itself: spruce leaves, iron-banded
    for x in range(C - 1, C + 2):
        r.set(x, y, D - 1, "stripped_spruce_log[axis=y]" if x == C else ("dark_oak_planks" if y in (2, 4) else "spruce_planks"))


# ---- Houses ---------------------------------------------------------------------------------------------------------
PALETTES = [  # walls, corner logs, roof stairs, roof full block, door, trim
    ("oak_planks", "spruce_log", "dark_oak_stairs", "dark_oak_planks", "spruce_door", "spruce_trapdoor"),
    ("white_terracotta", "dark_oak_log", "brick_stairs", "bricks", "dark_oak_door", "dark_oak_trapdoor"),
    ("spruce_planks", "stripped_spruce_log", "deepslate_tile_stairs", "deepslate_tiles", "oak_door", "oak_trapdoor"),
    ("birch_planks", "spruce_log", "spruce_stairs", "spruce_planks", "spruce_door", "spruce_trapdoor"),
    ("smooth_sandstone", "oak_log", "mud_brick_stairs", "mud_bricks", "oak_door", "oak_trapdoor"),
    ("stripped_birch_wood", "dark_oak_log", "dark_oak_stairs", "dark_oak_planks", "dark_oak_door", "dark_oak_trapdoor"),
    ("calcite", "spruce_log", "cobbled_deepslate_stairs", "cobbled_deepslate", "spruce_door", "spruce_trapdoor"),
    ("packed_mud", "oak_log", "spruce_stairs", "spruce_planks", "oak_door", "oak_trapdoor"),
]
FLOWERS = ["red_tulip", "orange_tulip", "white_tulip", "pink_tulip", "poppy", "dandelion", "cornflower", "azure_bluet", "oxeye_daisy", "allium"]
DOORS = []                    # (front step x, z, facing) of every house, for the paths


def house(n, ox, oz, F, pal):
    """House n: front wall centred on (ox, oz), front facing F (towards the square). 7 wide, 7 deep."""
    wall, log, stairs, roofb, door, trap = pal
    fx, fz = FACES[F]
    sx, sz = -fz, fx                                  # "a" axis along the front
    S, NS = NAME[(sx, sz)], NAME[(-sx, -sz)]

    def at(a, v):
        return ox + sx * a - fx * v, oz + sz * a - fz * v

    def put(a, y, v, b):
        x, z = at(a, v)
        r.set(x, y, z, b)

    for a in range(-3, 4):
        for v in range(0, 7):
            put(a, 0, v, "cobblestone" if a in (-3, 3) or v in (0, 6) else "spruce_planks")
            edge = a in (-3, 3) or v in (0, 6)
            for y in (1, 2, 3):
                if a in (-3, 3) and v in (0, 6):
                    put(a, y, v, log + "[axis=y]")
                elif edge:
                    put(a, y, v, wall)
                else:
                    put(a, y, v, "air")
        # top beam ring
        for v in range(0, 7):
            if a in (-3, 3) or v in (0, 6):
                put(a, 4, v, log + ("[axis=z]" if (fx == 0) == (a in (-3, 3)) else "[axis=x]"))
    # windows (panes along the wall)
    along = "%s=true,%s=true" % (S, NS)
    across = "%s=true,%s=true" % (F, OPP[F])
    for a in (-2, 2):
        put(a, 2, 0, "glass_pane[%s]" % along)
        put(a, 1, -1, trap + "[facing=%s,half=top,open=false]" % F)      # flower box under it
        put(a, 2, -1, "potted_" + rnd.choice(["red_tulip", "poppy", "dandelion", "azure_bluet", "fern"]))
    for side in (-3, 3):
        for v in (2, 4):
            put(side, 2, v, "glass_pane[%s]" % across)
    put(0, 2, 6, "glass_pane[%s]" % along)
    # door + step + lantern
    put(0, 1, 0, door + "[facing=%s,half=lower,hinge=left,open=false]" % OPP[F])
    put(0, 2, 0, door + "[facing=%s,half=upper,hinge=left,open=false]" % OPP[F])
    put(0, 0, -1, "cobblestone_slab[type=top]")
    for a in (-1, 0, 1):                              # a little canopy over the step
        put(a, 4, -1, "%s[facing=%s,half=top,open=false]" % (trap, F))
    for a in (-1, 1):                                 # lanterns either side, so the house number stays clear
        put(a, 3, -1, "lantern[hanging=true]")
    put(0, 3, 0, "dark_oak_planks")                   # the house number plaque over the door
    # inside: a light, a table and a bed-like bench, seen through the windows
    put(0, 3, 3, "lantern[hanging=true]")
    put(0, 4, 3, roofb)
    put(-2, 1, 5, "%s[facing=%s,half=bottom]" % ("spruce_stairs", F))
    put(2, 1, 5, "crafting_table")
    put(2, 1, 4, "spruce_fence")
    put(2, 2, 4, "spruce_pressure_plate")
    # gable roof: ridge runs front to back, slopes down to the sides, 1 block overhang front and back
    for k in range(4):                                   # y 4..7, stairs stepping in from a = +-4 to +-1
        for v in range(-1, 8):
            put(-(4 - k), 4 + k, v, "%s[facing=%s,half=bottom]" % (stairs, S))
            put(4 - k, 4 + k, v, "%s[facing=%s,half=bottom]" % (stairs, NS))
    for v in range(-1, 8):
        put(0, 7, v, roofb)
        put(0, 8, v, stairs.replace("_stairs", "_slab") + "[type=bottom]")
    for y, span in ((5, 2), (6, 1)):                     # gable ends
        for a in range(-span, span + 1):
            for v in (0, 6):
                put(a, y, v, "glass_pane[%s]" % along if (a == 0 and y == 5) else wall)
    # roof inside needs the ceiling closed under the ridge: a plank loft at y=4 inside
    for a in range(-2, 3):
        for v in range(1, 6):
            put(a, 4, v, "spruce_planks")
    put(0, 4, 3, roofb)
    # chimney on every other house
    if n % 2 == 0:
        for y in range(4, 10):
            put(2, y, 5, "bricks")
        put(2, 10, 5, "brick_wall")
    # a little front garden: flowers either side of the step, hay or a bench
    for a in (-3, 3):
        x, z = at(a, -1)
    for a in (-2, 2):
        x, z = at(a, -2)
        if r.get(x, 0, z).endswith("grass_block"):
            r.set(x, 1, z, rnd.choice(FLOWERS))
    if n % 3 == 1:
        x, z = at(-3, -2)
        if r.get(x, 0, z).endswith("grass_block"):
            r.set(x, 1, z, "hay_block[axis=y]")
    x, z = at(0, -1)
    DOORS.append((x, z, F))
    # house number on the plaque over the door (flat on the wall; cream on dark oak)
    tx, tz = at(0, 0)
    r.text(tx, 3.5, tz, str(n), facing=F, size=0.5, colour="#fff2d8")


# 16 houses (house n = Town of ACE seat n) in a ring round the square, numbered clockwise from the town hall
SPOTS = ([(72, 10, "south"), (83, 10, "south")] + [(86, z, "west") for z in (30, 41, 52, 63)]
         + [(72, 85, "north"), (61, 85, "north"), (33, 85, "north"), (22, 85, "north")]
         + [(8, z, "east") for z in (63, 52, 41, 30)] + [(11, 10, "south"), (22, 10, "south")])
for n, (hx, hz, F) in enumerate(SPOTS, 1):
    fx, fz = FACES[F]
    house(n, hx + fx * 3, hz + fz * 3, F, PALETTES[(n * 3) % len(PALETTES)])

# paths: from each front step straight out until we reach the square
for (x, z, F) in DOORS:
    fx, fz = FACES[F]
    for s in range(1, 30):
        px, pz = x + fx * s, z + fz * s
        if dist(px, pz) <= 28.6 or not r.inside(px, 0, pz):
            break
        for w in (0,):
            if r.get(px, 0, pz).endswith("grass_block") and r.get(px, 1, pz) in ("minecraft:air",) or r.get(px, 1, pz).split(":")[1] in FLOWERS:
                r.set(px, 0, pz, "dirt_path")
                r.set(px, 1, pz, "air")
# the road from the gate to the square
for z in range(int(C + 28), D - 1):
    for x in range(C - 1, C + 2):
        r.set(x, 0, z, "dirt_path" if x != C or z % 3 else "coarse_dirt")
        r.set(x, 1, z, "air")


# ---- The town hall (north) -------------------------------------------------------------------------------------------
HX1, HX2, HZ1, HZ2 = C - 10, C + 10, 4, 15         # 21 wide, 12 deep, front (south) wall at z = 15
r.fill(HX1 - 1, 0, HZ1 - 1, HX2 + 1, 0, HZ2 + 1, "stone_bricks")
for x in range(HX1, HX2 + 1):
    for z in range(HZ1, HZ2 + 1):
        edge = x in (HX1, HX2) or z in (HZ1, HZ2)
        corner = x in (HX1, HX2) and z in (HZ1, HZ2)
        pillar = edge and ((x - HX1) % 5 == 0 and z in (HZ1, HZ2) or (z - HZ1) % 4 == 0 and x in (HX1, HX2))
        for y in range(1, 10):
            if not edge:
                b = "air"
            elif corner or pillar:
                b = "stripped_dark_oak_log[axis=y]" if y >= 4 else "polished_andesite"
            elif y <= 3:
                b = "stone_bricks"
            elif y == 4 or y == 9:
                b = "dark_oak_log[axis=%s]" % ("x" if z in (HZ1, HZ2) else "z")
            else:
                b = "calcite"
            r.set(x, y, z, b)
        r.set(x, 0, z, "dark_oak_planks" if (x + z) % 2 else "spruce_planks")
        r.set(x, 4, z, r.get(x, 4, z) if edge else "dark_oak_planks")          # first floor (upstairs) floor
# tall windows
for x in range(HX1 + 2, HX2 - 1):
    if (x - HX1) % 5 in (2, 3) and abs(x - C) > 3:
        for z, f in ((HZ2, "south"), (HZ1, "north")):
            for y in (2, 3, 6, 7):
                r.set(x, y, z, "glass_pane[east=true,west=true]")
for z in range(HZ1 + 2, HZ2 - 1):
    if (z - HZ1) % 4 in (2,):
        for x in (HX1, HX2):
            for y in (2, 6, 7):
                r.set(x, y, z, "glass_pane[north=true,south=true]")
# roof: ridge east-west, slopes north and south
for k in range(0, 8):
    y = 10 + k
    zn, zs = HZ1 - 1 + k, HZ2 + 1 - k
    if zn > zs:
        break
    for x in range(HX1 - 1, HX2 + 2):
        if zn == zs:
            r.set(x, y, zn, "deepslate_tile_slab[type=bottom]")
            r.set(x, y - 1, zn, "deepslate_tiles")
            continue
        r.set(x, y, zn, "deepslate_tile_stairs[facing=south,half=bottom]")
        r.set(x, y, zs, "deepslate_tile_stairs[facing=north,half=bottom]")
        if k >= 1:
            for z in range(zn + 1, zs):
                for xe in (HX1, HX2):
                    r.set(xe, y, z, "calcite" if xe == x else r.get(xe, y, z))
        if k >= 1 and x in (HX1, HX2):
            r.set(x, y - 1, zn, "calcite"); r.set(x, y - 1, zs, "calcite")
    if zs - zn >= 2:
        for xe in (HX1, HX2):
            for z in range(zn + 1, zs):
                r.set(xe, y, z, "calcite")
# a round window in each gable
for xe in (HX1, HX2):
    r.set(xe, 12, (HZ1 + HZ2) // 2, "glass_pane[north=true,south=true]")
    r.set(xe, 12, (HZ1 + HZ2) // 2 + 1, "glass_pane[north=true,south=true]")
# bell tower over the front door
TX1, TX2, TZ1, TZ2 = C - 2, C + 2, HZ2 - 2, HZ2 + 2
for y in range(1, 21):
    for x in range(TX1, TX2 + 1):
        for z in range(TZ1, TZ2 + 1):
            if y < 10 and z <= HZ2:
                continue                       # inside the hall the tower only starts above the roof line
            edge = x in (TX1, TX2) or z in (TZ1, TZ2)
            corner = x in (TX1, TX2) and z in (TZ1, TZ2)
            if y <= 13:
                b = ("stripped_dark_oak_log[axis=y]" if corner else "calcite") if edge else "air"
                if y == 13 and edge:
                    b = "dark_oak_log[axis=%s]" % ("x" if z in (TZ1, TZ2) else "z") if not corner else "stripped_dark_oak_log[axis=y]"
            elif y <= 16:                      # open belfry
                b = "stripped_dark_oak_log[axis=y]" if corner else "air"
                if y == 14 and edge and not corner:
                    b = "dark_oak_fence"
            elif y == 17:
                b = "dark_oak_planks"
            else:
                b = None
            if b:
                r.set(x, y, z, b)
r.set(C, 16, HZ2, "dark_oak_planks"); r.set(C, 15, HZ2, "bell[attachment=ceiling,facing=south]")
r.set(C, 16, HZ2 - 1, "dark_oak_planks")
# tower spire
for k, y in enumerate(range(18, 22)):
    a = 2 - k if k < 3 else 0
    if a > 0:
        for x in range(C - a - 1, C + a + 2):
            r.set(x, y, C - C + TZ1 - 1 + k, "deepslate_tile_stairs[facing=south,half=bottom]")
            r.set(x, y, TZ2 + 1 - k, "deepslate_tile_stairs[facing=north,half=bottom]")
        for z in range(TZ1 - 1 + k + 1, TZ2 + 1 - k):
            r.set(C - a - 1, y, z, "deepslate_tile_stairs[facing=east,half=bottom]")
            r.set(C + a + 1, y, z, "deepslate_tile_stairs[facing=west,half=bottom]")
        r.fill(C - a, y, TZ1 + k, C + a, y, TZ2 - k, "deepslate_tiles")
    else:
        r.set(C, y, C - C + (TZ1 + TZ2) // 2, "lightning_rod")
r.set(C, 20, (TZ1 + TZ2) // 2, "deepslate_tiles"); r.set(C, 21, (TZ1 + TZ2) // 2, "lightning_rod")
r.clear(C - 1, 1, TZ2, C + 1, 3, TZ2)                 # an open arch through the foot of the tower
r.set(C - 1, 3, TZ2, "dark_oak_stairs[facing=east,half=top]"); r.set(C + 1, 3, TZ2, "dark_oak_stairs[facing=west,half=top]")
for x in (TX1, TX2):
    r.clear(x, 1, HZ2 + 1, x, 3, HZ2 + 1)              # side arches too
# the clock face high on the tower (the web square's own clock picture), and a dark oak name board over the arch
r.screen(C - 1, 12, TZ2 + 1, facing="south", w=3, h=3, kind="picture", img="299b1c3396871436799ab1d58c90b02dd07fcb2f.png")
r.fill(C - 1, 5, TZ2, C + 1, 6, TZ2, "dark_oak_planks")
r.fill(C - 1, 4, TZ2 - 1, C + 1, 4, TZ2 - 1, "dark_oak_planks")   # porch ceiling, so its lantern hangs from something
r.set(C, 3, TZ2 - 1, "lantern[hanging=true]")
# front door (3 wide) with a porch
for x in range(C - 1, C + 2):
    for y in (1, 2, 3):
        r.set(x, y, HZ2, "air")
r.set(C - 1, 1, HZ2, "dark_oak_door[facing=north,half=lower,hinge=left,open=false]")
r.set(C - 1, 2, HZ2, "dark_oak_door[facing=north,half=upper,hinge=left,open=false]")
r.set(C + 1, 1, HZ2, "dark_oak_door[facing=north,half=lower,hinge=right,open=false]")
r.set(C + 1, 2, HZ2, "dark_oak_door[facing=north,half=upper,hinge=right,open=false]")
r.set(C, 3, HZ2, "dark_oak_planks")
for x in range(C - 3, C + 4):
    r.set(x, 0, HZ2 + 1, "polished_andesite")
for x in range(C - 4, C + 5):
    r.set(x, 1, HZ2 + 3, "air")
# the notice board: a big live screen on the front wall, either side of the tower
r.fill(C - 9, 5, HZ2, C - 4, 8, HZ2, "dark_oak_planks")
r.fill(C + 4, 5, HZ2, C + 9, 8, HZ2, "dark_oak_planks")
r.screen(C - 8, 8, HZ2 + 1, facing="south", w=4, h=3, kind="screen")            # who's in the square + live tables
r.screen(C + 5, 8, HZ2 + 1, facing="south", w=4, h=3, kind="screen")
for x in (C - 5, C + 5):
    r.set(x, 3, HZ2 + 1, "lantern[hanging=true]")
    r.set(x, 4, HZ2 + 1, "dark_oak_fence")
# inside the hall: long table, benches, chandeliers
for z in range(HZ1 + 3, HZ2 - 2):
    for x in (C - 1, C, C + 1):
        r.set(x, 1, z, "dark_oak_planks" if x == C else "spruce_stairs[facing=%s,half=bottom]" % ("east" if x < C else "west"))
for x in (C - 6, C + 6):
    r.set(x, 3, (HZ1 + HZ2) // 2, "lantern[hanging=true]")
r.text(C, 6.0, TZ2, "TOWN HALL", facing="south", size=0.6, colour="#f3e2b8")     # flat on the name board

# the town bell on its own frame in front of the hall (right of the door, like the web square)
BX, BZ = C + 8, HZ2 + 6
for y in range(1, 5):
    r.set(BX - 1, y, BZ, "dark_oak_log[axis=y]"); r.set(BX + 1, y, BZ, "dark_oak_log[axis=y]")
r.fill(BX - 1, 5, BZ, BX + 1, 5, BZ, "dark_oak_slab[type=bottom]")
r.set(BX, 4, BZ, "dark_oak_planks")
r.set(BX, 3, BZ, "bell[attachment=ceiling,facing=south]")
r.fill(BX - 1, 0, BZ - 1, BX + 1, 0, BZ + 1, "polished_andesite")


# ---- The gallows in the middle -----------------------------------------------------------------------------------------
G1, G2 = C - 4, C + 4                                  # a 9 x 9 platform, deck at y = 3
for x in range(G1, G2 + 1):
    for z in range(G1, G2 + 1):
        edge = x in (G1, G2) or z in (G1, G2)
        corner = x in (G1, G2) and z in (G1, G2)
        if corner:
            r.fill(x, 1, z, x, 3, z, "spruce_log[axis=y]")
            r.set(x, 4, z, "spruce_fence"); r.set(x, 5, z, "lantern[hanging=false]")
            continue
        if edge:
            r.set(x, 1, z, "stripped_spruce_log[axis=%s]" % ("x" if z in (G1, G2) else "z"))
            r.set(x, 2, z, "spruce_planks" if (x + z) % 2 else "stripped_spruce_log[axis=%s]" % ("x" if z in (G1, G2) else "z"))
        r.set(x, 3, z, "spruce_planks" if (x + z) % 3 else "stripped_spruce_wood[axis=y]")
        if edge and not (z == G2 and abs(x - C) <= 1):
            r.set(x, 4, z, "spruce_fence")
# steps up from the south
for x in range(C - 1, C + 2):
    r.set(x, 1, G2 + 2, "spruce_stairs[facing=north,half=bottom]")
    r.set(x, 2, G2 + 1, "spruce_stairs[facing=north,half=bottom]")
    r.set(x, 1, G2 + 1, "spruce_planks")
# the post, the beam with a brace, and the rope over the trapdoor
for y in range(4, 12):
    r.set(C - 3, y, C - 1, "dark_oak_log[axis=y]")
r.fill(C - 3, 12, C - 1, C + 1, 12, C - 1, "dark_oak_log[axis=x]")
r.set(C - 2, 11, C - 1, "dark_oak_stairs[facing=west,half=top]")
for y in range(6, 12):                                  # the rope hangs to just over head height on the drop
    r.set(C + 1, y, C - 1, "iron_chain[axis=y]")
r.fill(C, 3, C - 2, C + 2, 3, C, "spruce_trapdoor[facing=north,half=top,open=false]")   # the drop
r.clear(C, 1, C - 2, C + 2, 2, C)
# a lever post for the hangman and a stool
r.set(C - 1, 4, C + 1, "spruce_fence"); r.set(C - 1, 5, C + 1, "lever[face=floor,facing=north,powered=false]")


# ---- Lamp posts, benches, trees, wells ---------------------------------------------------------------------------------
def lamp(x, z):
    r.set(x, 1, z, "stone_brick_wall[up=true]")
    r.set(x, 2, z, "spruce_fence"); r.set(x, 3, z, "spruce_fence")
    r.set(x, 4, z, "spruce_fence")
    for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        r.set(x + dx, 4, z + dz, "spruce_fence")
        r.set(x + dx, 3, z + dz, "lantern[hanging=true]")


for k in range(8):
    t = math.radians(22.5 + k * 45)
    lamp(round(C + 18 * math.sin(t)), round(C - 18 * math.cos(t)))
for k in range(4):                       # lamps at the gallows yard edge
    t = math.radians(45 + k * 90)
    lamp(round(C + 10 * math.sin(t)), round(C - 10 * math.cos(t)))


def bench(x, z, facing):
    fx, fz = FACES[facing]
    sx, sz = -fz, fx
    for a in (-1, 0, 1):
        r.set(x + sx * a, 1, z + sz * a, "spruce_stairs[facing=%s,half=bottom]" % OPP[facing])
        r.seat(x + sx * a, 1, z + sz * a, facing)
    for a in (-2, 2):
        r.set(x + sx * a, 1, z + sz * a, "spruce_trapdoor[facing=%s,half=bottom,open=true]" % (NAME[(sx * (1 if a > 0 else -1), sz * (1 if a > 0 else -1))]))


# benches round the gallows yard, facing it (leave the south stairs side and the north path open)
for (x, z, f) in ((C - 13, C - 5, "east"), (C - 13, C + 5, "east"), (C + 13, C - 5, "west"), (C + 13, C + 5, "west"),
                  (C - 5, C - 13, "south"), (C + 5, C - 13, "south"), (C - 5, C + 13, "north"), (C + 5, C + 13, "north")):
    bench(x, z, f)

# planters with small trees in the square
def planter(x, z):
    r.fill(x - 1, 1, z - 1, x + 1, 1, z + 1, "stone_brick_slab[type=bottom]")
    r.set(x, 1, z, "moss_block")
    for y in (2, 3):
        r.set(x, y, z, "oak_log[axis=y]")
    for dx in range(-1, 2):
        for dz in range(-1, 2):
            for y in (4, 5):
                if not (abs(dx) == 1 and abs(dz) == 1 and y == 5):
                    r.set(x + dx, y, z + dz, "flowering_azalea_leaves[persistent=true]" if rnd.random() < 0.35 else "azalea_leaves[persistent=true]")
    r.set(x, 6, z, "azalea_leaves[persistent=true]")


for k in range(4):
    t = math.radians(k * 90 + 0.0)
    for side in (-1, 1):
        tt = t + math.radians(side * 13)
        px, pz = round(C + 23 * math.sin(tt)), round(C - 23 * math.cos(tt))
        if not (abs(px - C) <= 3 and pz > C):
            planter(px, pz)


def tree(x, z, kind="oak", hgt=5):
    log, leaf = {"oak": ("oak_log", "oak_leaves"), "birch": ("birch_log", "birch_leaves"),
                 "spruce": ("spruce_log", "spruce_leaves"), "dark": ("dark_oak_log", "dark_oak_leaves")}[kind]
    for y in range(1, hgt + 1):
        r.set(x, y, z, log + "[axis=y]")
    if kind == "spruce":
        for i, y in enumerate(range(3, hgt + 4)):
            rad = max(0, 2 - (i // 2) + (1 if i % 2 == 0 and i < 4 else 0)) if i < hgt else 0
            for dx in range(-rad, rad + 1):
                for dz in range(-rad, rad + 1):
                    if abs(dx) + abs(dz) <= rad + (0 if rad < 2 else 1) and (dx or dz or y > hgt):
                        if r.get(x + dx, y, z + dz) == "minecraft:air":
                            r.set(x + dx, y, z + dz, leaf + "[persistent=true]")
        r.set(x, hgt + 2, z, leaf + "[persistent=true]")
        return
    cy = hgt + 1
    for dx in range(-3, 4):
        for dy in range(-2, 3):
            for dz in range(-3, 4):
                d = (dx * dx + dz * dz) / 7.5 + (dy * dy) / 3.2
                if d <= 1.0 + rnd.random() * 0.25 and r.get(x + dx, cy + dy, z + dz) == "minecraft:air":
                    r.set(x + dx, cy + dy, z + dz, leaf + "[persistent=true]")


def clear_for_tree(x, z, rad=3):
    for dx in range(-rad, rad + 1):
        for dz in range(-rad, rad + 1):
            for y in range(1, 6):
                if r.get(x + dx, y, z + dz) != "minecraft:air":
                    return False
            if not r.inside(x + dx, 1, z + dz) or x + dx <= 1 or z + dz <= 1 or x + dx >= W - 2 or z + dz >= D - 2:
                return False
    return True


# trees in the corners outside the ring of houses, and between houses near the wall
spots = []
for (x, z) in [(6, 6), (12, 5), (5, 13), (88, 6), (82, 5), (89, 13), (6, 88), (5, 81), (13, 89), (88, 88), (89, 81), (81, 89),
               (18, 9), (76, 9), (9, 22), (85, 22), (9, 72), (85, 72), (20, 85), (74, 85), (27, 90), (67, 90)]:
    spots.append((x, z))
for (x, z) in spots:
    if clear_for_tree(x, z, 2):
        tree(x, z, rnd.choice(["oak", "oak", "birch", "spruce", "dark"]), rnd.choice([4, 5, 6]))

# grass, ferns and flowers on the open grass, bushes along the wall
for x in range(1, W - 1):
    for z in range(1, D - 1):
        if r.get(x, 0, z) == "minecraft:grass_block" and r.get(x, 1, z) == "minecraft:air":
            near_wall = x <= 2 or z <= 2 or x >= W - 3 or z >= D - 3
            p = rnd.random()
            if near_wall and p < 0.35 and abs(x - C) > 3:
                r.set(x, 1, z, "oak_leaves[persistent=true]")
            elif p < 0.10:
                r.set(x, 1, z, "short_grass")
            elif p < 0.13:
                r.set(x, 1, z, "fern")
            elif p < 0.155:
                r.set(x, 1, z, rnd.choice(FLOWERS))

# market stalls on the corners of the square, opening towards the gallows
AWN = [("red_wool", "white_wool"), ("blue_wool", "white_wool"), ("yellow_wool", "white_wool"), ("green_wool", "white_wool")]
GOODS = ["pumpkin", "melon", "hay_block[axis=y]", "carved_pumpkin[facing=%s]", "potted_red_tulip", "potted_cornflower",
         "decorated_pot[facing=%s]", "cake[bites=0]", "candle[candles=3,lit=true]"]


def stall(x, z, F, k):
    fx, fz = FACES[F]
    sx, sz = -fz, fx
    for a in range(-2, 3):
        for v in range(0, 3):                         # v = 0 is the counter at the front, v = 2 the back
            px, pz = x + sx * a - fx * v, z + sz * a - fz * v
            if a in (-2, 2) and v in (0, 2):
                r.fill(px, 1, pz, px, 3, pz, "spruce_fence")
            elif v == 0:
                r.set(px, 1, pz, "stripped_spruce_wood[axis=y]")
                g = GOODS[(k * 3 + a) % len(GOODS)]
                r.set(px, 2, pz, g % F if "%s" in g else g)
            r.set(px, 4, pz, AWN[k][(a + 2) % 2])
        px, pz = x + sx * a + fx, z + sz * a + fz          # the awning hangs out over the counter
        r.set(px, 4, pz, "%s[facing=%s,half=top,open=true]" % ("spruce_trapdoor", F))
    px, pz = x - fx, z - fz
    r.set(px, 3, pz, "lantern[hanging=true]")


for k, (dx, dz) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
    F = ("south" if dz < 0 else "north")
    stall(C + dx * 15, C + dz * 15 + (2 if dz < 0 else -2) * 0, F, k)

# a well on the east side of the square
WX, WZ = C + 20, C + 9
r.fill(WX - 1, 1, WZ - 1, WX + 1, 1, WZ + 1, "cobblestone")
r.set(WX, 1, WZ, "cauldron")
for (dx, dz) in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
    r.fill(WX + dx, 2, WZ + dz, WX + dx, 3, WZ + dz, "spruce_fence")
r.fill(WX - 1, 4, WZ - 1, WX + 1, 4, WZ + 1, "spruce_slab[type=bottom]")
r.set(WX, 3, WZ, "lantern[hanging=true]")

# hay bales and a cart on the west side
for (x, z) in ((C - 21, C + 8), (C - 20, C + 9), (C - 21, C + 9)):
    r.set(x, 1, z, "hay_block[axis=y]")
r.set(C - 21, 2, C + 9, "hay_block[axis=x]")

# invisible light so the square isn't dark at night
for x in range(4, W - 4, 9):
    for z in range(4, D - 4, 9):
        for y in (5, 6, 7, 8, 9):
            if r.get(x, y, z) == "minecraft:air" and r.get(x, y - 1, z) == "minecraft:air":
                r.set(x, y, z, "light[level=13]")
                break


# ---- Fences, panes and walls join up with what's next to them ----------------------------------------------------------
def tidy():
    solid_hint = ("planks", "log", "wood", "bricks", "stone", "cobblestone", "terracotta", "calcite", "tiles", "andesite",
                  "glass", "leaves", "hay", "mud", "sandstone", "deepslate", "concrete", "wool")
    for (x, y, z), b in list(r.cells.items()):
        base = b.split("[")[0].replace("minecraft:", "")
        is_fence = base.endswith("_fence")
        is_pane = base.endswith("glass_pane")
        is_wall = base.endswith("_wall")
        if not (is_fence or is_pane or is_wall):
            continue
        if "[" in b and is_pane:
            continue                                        # panes set by hand
        props = []
        for name, (dx, dz) in FACES.items():
            n = r.get(x + dx, y, z + dz).replace("minecraft:", "")
            nb = n.split("[")[0]
            join = (nb.endswith("_fence") and is_fence) or (nb.endswith("glass_pane") and is_pane) or (nb.endswith("_wall") and is_wall) \
                or (any(h in nb for h in solid_hint) and "stairs" not in nb and "slab" not in nb and "wall" not in nb and "fence" not in nb and "pane" not in nb and "door" not in nb and "trapdoor" not in nb)
            if is_wall:
                props.append(f"{name}={'low' if join else 'none'}")
            else:
                props.append(f"{name}={'true' if join else 'false'}")
        if is_wall:
            props.append("up=true")
        r.set(x, y, z, base + "[" + ",".join(props) + "]")


tidy()
r.spawn(C, 1, D - 7, facing="north")
r.save()
