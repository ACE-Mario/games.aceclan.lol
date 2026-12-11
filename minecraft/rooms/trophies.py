"""The Trophy Room, hand-built for the Minecraft Hangout map. python minecraft/rooms/trophies.py

A club trophy room: spruce parquet, dark oak panelling under olive-green walls, gilt trim and pilasters. Every bay
round the walls has a glass trophy niche (velvet back, lit from the top) with a plaque and a member banner over it.
The big ACE cup stands on a stepped plinth in the middle inside a fence ring, under a light well. The east wall has
the door to the Lounge with two live leaderboard screens and benches either side, and the west wall has the big
Hall of Fame board.
"""
from lib import Room

W, H, D = 43, 14, 51                 # 2 blocks a metre: the web room is 22 x 7 x 26 m
CX, CZ = W // 2, D // 2              # 21, 25: the middle of the room
X0, X1, Z0, Z1 = 3, W - 4, 3, D - 4  # inside the 3 block thick walls

PARQ = "stripped_spruce_log"
PANEL, PANEL_DARK = "dark_oak_planks", "stripped_dark_oak_wood"
GILT = "stripped_oak_wood"
PAPER = "green_terracotta"
PILLAR = "stripped_dark_oak_log[axis=y]"
VELVET = "red_wool"
CUPS = ["gold_block", "iron_block", "waxed_copper_block", "gold_block", "diamond_block", "gold_block", "iron_block", "emerald_block"]
BANNERS = ["red", "blue", "purple", "yellow", "green", "cyan", "orange", "magenta", "light_blue", "lime", "white", "pink"]
OPP = {"north": "south", "south": "north", "east": "west", "west": "east"}

r = Room("trophies", "Trophy Room", w=W, h=H, d=D)


def wall_block(y):
    if y <= 3:
        return PANEL                 # wainscot
    if y == 4:
        return GILT                  # the brass rail
    if y <= 11:
        return PAPER
    return PANEL                     # cornice


# ---- Shell: floor, three-thick walls, ceiling ----------------------------------------------------------------------
for x in range(W):
    for z in range(D):
        inner = X0 <= x <= X1 and Z0 <= z <= Z1
        if not inner:
            r.set(x, 0, z, PANEL)
        elif x in (X0, X1) or z in (Z0, Z1):
            r.set(x, 0, z, PANEL)                                       # border round the parquet
        else:
            axis = "x" if ((x - X0) // 2 + (z - Z0) // 2) % 2 else "z"     # 2 x 2 parquet tiles
            r.set(x, 0, z, f"{PARQ}[axis={axis}]")
for y in range(1, H - 1):
    b = wall_block(y)
    for x in range(W):
        for z in range(D):
            if not (X0 <= x <= X1 and Z0 <= z <= Z1):
                r.set(x, y, z, b)
r.fill(0, H - 1, 0, W - 1, H - 1, D - 1, "spruce_planks")


# Wall helpers. A wall is walked along with `a` (x for north/south walls, z for east/west); these give the block in the
# wall's inner face (depth 0), the one behind (depth 1) and the outer one (depth 2), and the air just in front (-1).
def at(wall, a, depth):
    return {"north": (a, Z0 - 1 - depth), "south": (a, Z1 + 1 + depth),
            "west": (X0 - 1 - depth, a), "east": (X1 + 1 + depth, a)}[wall]


def put(wall, a, y, depth, block):
    x, z = at(wall, a, depth)
    r.set(x, y, z, block)


def pane(wall):
    return "glass_pane[east=true,west=true]" if wall in ("north", "south") else "glass_pane[north=true,south=true]"


def pilaster(wall, a, sconce=True):
    out = OPP[wall]                                                     # the way the wall faces, into the room
    for y in range(1, 12):
        for depth in (0, 1):
            put(wall, a, y, depth, PILLAR)
    put(wall, a, 1, -1, f"dark_oak_stairs[facing={wall},half=bottom]")    # plinth
    put(wall, a, 11, -1, f"dark_oak_stairs[facing={wall},half=top]")      # capital
    if sconce:
        put(wall, a, 7, -1, f"dark_oak_stairs[facing={wall},half=top]")
        put(wall, a, 6, -1, "lantern[hanging=true]")
    return out


def niche(wall, a, n, cup, banner):
    """A glass trophy case set into the wall, n blocks wide, with a cup in the middle, a plaque and a banner above."""
    half = n // 2
    top = 4 if n == 3 else 6
    out = OPP[wall]
    for i in range(-half, half + 1):
        for y in range(2, top + 1):
            put(wall, a + i, y, 1, "air")                                # the case
            put(wall, a + i, y, 0, pane(wall))                           # its glass front
            put(wall, a + i, y, 2, VELVET)                               # velvet back
        put(wall, a + i, 1, 1, PANEL_DARK)                               # shelf
        put(wall, a + i, 1, 0, GILT)                                     # sill
        put(wall, a + i, top + 1, 1, "ochre_froglight")                   # lit from the top
        put(wall, a + i, top + 1, 0, GILT)                               # lintel
    for y in range(1, top + 2):                                          # gilt sides
        put(wall, a - half - 1, y, 0, GILT)
        put(wall, a + half + 1, y, 0, GILT)
    # the cup: a dark stem and a metal bowl (the big case gets a taller one with a rim)
    put(wall, a, 2, 1, "polished_blackstone_wall")
    if n == 3:
        put(wall, a, 3, 1, cup)
        put(wall, a - 1, 2, 1, "light_weighted_pressure_plate")          # a medal either side
        put(wall, a + 1, 2, 1, "light_weighted_pressure_plate")
    else:
        put(wall, a, 3, 1, "polished_blackstone_wall")
        put(wall, a, 4, 1, cup)
        for i in (-1, 0, 1):
            put(wall, a + i, 5, 1, cup)
        for i in (-1, 1):
            put(wall, a + i, 6, 1, cup)
        for i in (-2, 2):
            put(wall, a + i, 2, 1, "yellow_candle[candles=3,lit=true]")
    # a plaque on the wall above (open trapdoors flat against it) and the member's banner over that
    ptop = top + 3
    for i in range(-half, half + 1):
        put(wall, a + i, ptop, -1, f"spruce_trapdoor[facing={out},half=bottom,open=true]")
        put(wall, a + i, ptop - 1, -1, f"spruce_trapdoor[facing={out},half=bottom,open=true]")
    if n == 3:
        put(wall, a, 11, -1, f"{banner}_wall_banner[facing={out}]")


# ---- North and south walls: 4 cases each, a big case in the middle with banners either side -----------------------
cup_i, ban_i = 0, 0
for wall in ("north", "south"):
    for a in (X0, CX - 12, CX - 6, CX + 6, CX + 12, X1):
        pilaster(wall, a, sconce=a not in (X0, X1))
    for a in (CX - 15, CX - 9, CX + 9, CX + 15):
        niche(wall, a, 3, CUPS[cup_i % len(CUPS)], BANNERS[ban_i % len(BANNERS)])
        cup_i += 1; ban_i += 1
    niche(wall, CX, 5, "gold_block", None)
    for a in (CX - 4, CX + 4):
        put(wall, a, 11, -1, f"{BANNERS[ban_i % len(BANNERS)]}_wall_banner[facing={OPP[wall]}]")
        put(wall, a, 7, -1, f"{BANNERS[ban_i % len(BANNERS)]}_wall_banner[facing={OPP[wall]}]")
        ban_i += 1

# ---- West wall: 4 cases and the big Hall of Fame board in the middle ---------------------------------------------
for a in (Z0, CZ - 16, CZ - 10, CZ + 10, CZ + 16, Z1):
    pilaster("west", a, sconce=a not in (Z0, Z1))
for a in (CZ - 19, CZ - 13, CZ + 13, CZ + 19):
    niche("west", a, 3, CUPS[cup_i % len(CUPS)], BANNERS[ban_i % len(BANNERS)])
    cup_i += 1; ban_i += 1
# board: 7 x 4 live screen, gilt frame round it, banners either side
sx = X0
for z in range(CZ - 4, CZ + 5):
    r.set(sx, 10, z, GILT); r.set(sx, 5, z, GILT)
for y in range(5, 11):
    r.set(sx, y, CZ - 4, GILT); r.set(sx, y, CZ + 4, GILT)
r.screen(sx, 9, CZ + 3, facing="east", w=7, h=4, kind="screen")
r.screens[-1]["feed"] = "clan-records"                                  # the clan's records (see the PR notes)
for z in range(CZ - 3, CZ + 4):                                          # a dark name plate on top of the frame
    r.set(sx, 11, z, PANEL_DARK)
r.set(sx, 11, CZ - 4, GILT); r.set(sx, 11, CZ + 4, GILT)
r.text(sx, 11.55, CZ, "HALL OF FAME", facing="east", size=0.8, colour="#e9c46a")   # on the plate's face
for z in (CZ - 7, CZ + 7):
    put("west", z, 11, -1, f"{BANNERS[ban_i % len(BANNERS)]}_wall_banner[facing=east]")
    put("west", z, 8, -1, f"{BANNERS[ban_i % len(BANNERS)]}_wall_banner[facing=east]")
    ban_i += 1

# ---- East wall: the door to the Lounge, a leaderboard and a bench either side, cases at the ends ------------------
for a in (Z0, CZ - 16, CZ - 10, CZ + 10, CZ + 16, Z1):
    pilaster("east", a, sconce=a not in (Z0, Z1))
for a in (CZ - 19, CZ - 13, CZ + 13, CZ + 19):
    niche("east", a, 3, CUPS[cup_i % len(CUPS)], BANNERS[ban_i % len(BANNERS)])
    cup_i += 1; ban_i += 1
r.door("east", at=CZ, to="lounge")
# The wall is 3 thick, and the plugin hangs the door's name 0.6 in from its outer face at head height + 4.3, so the
# passage through the wall is 6 high: the "Lounge" name sits on the dark panel over the real doorway, in plain view.
r.clear(X1 + 1, 1, CZ - 1, W - 2, 6, CZ + 1)
for x in range(X1 + 1, W):
    r.set(x, 0, CZ - 1, PANEL); r.set(x, 0, CZ, PANEL); r.set(x, 0, CZ + 1, PANEL)
for z in range(CZ - 1, CZ + 2):
    r.set(W - 1, 5, z, PANEL_DARK); r.set(W - 1, 6, z, PANEL_DARK)     # behind the door's name
    r.set(W - 2, 7, z, PANEL); r.set(W - 3, 7, z, PANEL)               # passage ceiling
r.set(W - 3, 6, CZ - 1, "light[level=13]")
for y in range(1, 8):                                                    # a gilt architrave round it
    for z in (CZ - 2, CZ + 2):
        r.set(X1, y, z, PILLAR); r.set(X1 + 1, y, z, PILLAR)
for z in range(CZ - 2, CZ + 3):
    r.set(X1, 7, z, GILT)
    r.set(X1, 8, z, "dark_oak_slab[type=bottom]")
r.set(X1, 8, CZ, "gold_block")
for zc in (CZ - 6, CZ + 6):                                              # leaderboards, 5 x 3
    for z in range(zc - 3, zc + 4):
        r.set(X1, 9, z, GILT); r.set(X1, 5, z, GILT)
    for y in range(5, 10):
        r.set(X1, y, zc - 3, GILT); r.set(X1, y, zc + 3, GILT)
    r.screen(X1, 8, zc - 2, facing="west", w=5, h=3, kind="screen")
    r.screens[-1]["feed"] = "clan-leaderboard"                            # a leaderboard each, taking turns
    r.screens[-1]["page"] = 0 if zc < CZ else 1
    # a bench facing the board
    bx = X1 - 6
    r.set(bx, 1, zc - 2, "dark_oak_trapdoor[facing=north,half=bottom,open=true]")
    r.set(bx, 1, zc + 2, "dark_oak_trapdoor[facing=south,half=bottom,open=true]")
    for z in range(zc - 1, zc + 2):
        r.set(bx, 1, z, "dark_oak_stairs[facing=west,half=bottom]")
        r.seat(bx, 1, z, "east")

# ---- The big cup on its plinth in the middle ---------------------------------------------------------------------
def octo(y, rad, block, edge=None):
    for dx in range(-rad, rad + 1):
        for dz in range(-rad, rad + 1):
            if abs(dx) == rad and abs(dz) == rad:
                continue                                                 # cut the corners
            b = block
            if edge and (abs(dx) == rad or abs(dz) == rad):
                if abs(dx) == rad and abs(dz) >= rad - 1 or abs(dz) == rad and abs(dx) >= rad - 1:
                    b = block                                            # the cut corners stay full blocks
                else:
                    facing = "west" if dx == rad else "east" if dx == -rad else "north" if dz == rad else "south"
                    b = f"{edge}[facing={facing},half=bottom]"
            r.set(CX + dx, y, CZ + dz, b)


octo(1, 4, "polished_blackstone_bricks", edge="polished_blackstone_brick_stairs")
octo(2, 3, PANEL, edge="dark_oak_stairs")
octo(3, 1, "polished_blackstone")
for dx in (-2, 2):                                                       # gilt corners on the top step
    r.set(CX + dx, 2, CZ + dx, GILT); r.set(CX + dx, 2, CZ - dx, GILT)
G = "gold_block"
r.set(CX, 4, CZ, G); r.set(CX, 5, CZ, G)                                 # stem
octo(6, 1, G)                                                            # bowl
for dx in range(-2, 3):
    for dz in range(-2, 3):
        if abs(dx) == 2 and abs(dz) == 2:
            continue
        r.set(CX + dx, 7, CZ + dz, G)
        if abs(dx) == 2 or abs(dz) == 2:
            r.set(CX + dx, 8, CZ + dz, G)                                # rim
for s in (-1, 1):                                                        # handles with a hole through them
    for (ox, y) in ((2, 6), (3, 6), (4, 6), (4, 7), (4, 8), (3, 8)):
        r.set(CX + s * ox, y, CZ, G)
r.set(CX, 7, CZ, "glowstone")                                            # warm glow in the bowl
r.text(CX + 1, 3.75, CZ, "ACE CLAN", facing="east", size=0.5, colour="#e9c46a")   # on the plinth's top block
r.text(CX - 1, 3.75, CZ, "ACE CLAN", facing="west", size=0.5, colour="#e9c46a")

# a fence ring round it with lanterns on the corners
RAD = 7
ring = set()
for d in range(-RAD, RAD + 1):
    ring |= {(CX + d, CZ - RAD), (CX + d, CZ + RAD), (CX - RAD, CZ + d), (CX + RAD, CZ + d)}
for (x, z) in ring:
    st = {k: ("true" if (x + dx, z + dz) in ring else "false") for k, (dx, dz) in
          {"north": (0, -1), "south": (0, 1), "east": (1, 0), "west": (-1, 0)}.items()}
    r.set(x, 1, z, "dark_oak_fence[" + ",".join(f"{k}={v}" for k, v in sorted(st.items())) + "]")
for x in (CX - RAD, CX + RAD):
    for z in (CZ - RAD, CZ + RAD):
        r.set(x, 2, z, "lantern[hanging=false]")
for x in (CX - RAD, CX + RAD):
    r.set(x, 2, CZ, "lantern[hanging=false]")
for z in (CZ - RAD, CZ + RAD):
    r.set(CX, 2, z, "lantern[hanging=false]")

# ---- Rugs: a runner from the door to the ring, and from the ring to the Hall of Fame board ------------------------
for (xa, xb) in ((X0 + 3, CX - RAD - 2), (CX + RAD + 2, X1 - 1)):
    for x in range(xa, xb + 1):
        for z in range(CZ - 2, CZ + 3):
            edge = abs(z - CZ) == 2 or x in (xa, xb)
            r.set(x, 1, z, "yellow_carpet" if edge else "red_carpet")

# ---- Benches facing the long walls -------------------------------------------------------------------------------
for (bz, face, back) in ((CZ - 13, "north", "south"), (CZ + 13, "south", "north")):
    r.set(CX - 4, 1, bz, "dark_oak_trapdoor[facing=west,half=bottom,open=true]")
    r.set(CX + 4, 1, bz, "dark_oak_trapdoor[facing=east,half=bottom,open=true]")
    for x in range(CX - 3, CX + 4):
        r.set(x, 1, bz, f"dark_oak_stairs[facing={back},half=bottom]")
        r.seat(x, 1, bz, face)

# ---- Four freestanding pedestals with smaller cups ----------------------------------------------------------------
for (x, z, cup) in ((CX - 10, CZ - 16, "iron_block"), (CX + 10, CZ - 16, "waxed_copper_block"),
                    (CX - 10, CZ + 16, "waxed_copper_block"), (CX + 10, CZ + 16, "iron_block")):
    r.set(x, 1, z, "polished_blackstone_bricks")
    for (dx, dz, f) in ((1, 0, "west"), (-1, 0, "east"), (0, 1, "north"), (0, -1, "south")):
        r.set(x + dx, 1, z + dz, f"polished_blackstone_brick_stairs[facing={f},half=bottom]")
    r.set(x, 2, z, GILT)
    r.set(x, 3, z, "polished_blackstone_wall")
    r.set(x, 4, z, cup)
    r.set(x, 5, z, "light_weighted_pressure_plate")

# ---- Big plants in the corners -----------------------------------------------------------------------------------
for (x, z) in ((X0 + 1, Z0 + 1), (X1 - 1, Z0 + 1), (X0 + 1, Z1 - 1), (X1 - 1, Z1 - 1)):
    r.set(x, 1, z, "polished_blackstone")
    r.set(x, 2, z, "azalea_leaves[persistent=true]")
    r.set(x, 3, z, "flowering_azalea_leaves[persistent=true]")
    r.set(x, 4, z, "azalea_leaves[persistent=true]")

# ---- Ceiling: coffers on the pilaster lines, crown moulding, a light well over the cup, two chandeliers ----------
for x in (CX - 12, CX - 6, CX + 6, CX + 12):
    r.fill(x, 12, Z0, x, 12, Z1, "stripped_dark_oak_log[axis=z]")
for z in (CZ - 16, CZ - 10, CZ + 10, CZ + 16):
    r.fill(X0, 12, z, X1, 12, z, "stripped_dark_oak_log[axis=x]")
for x in range(X0, X1 + 1):
    r.set(x, 12, Z0, "dark_oak_stairs[facing=north,half=top]") if r.get(x, 12, Z0) == "minecraft:air" else None
    r.set(x, 12, Z1, "dark_oak_stairs[facing=south,half=top]") if r.get(x, 12, Z1) == "minecraft:air" else None
for z in range(Z0, Z1 + 1):
    r.set(X0, 12, z, "dark_oak_stairs[facing=west,half=top]") if r.get(X0, 12, z) == "minecraft:air" else None
    r.set(X1, 12, z, "dark_oak_stairs[facing=east,half=top]") if r.get(X1, 12, z) == "minecraft:air" else None
for dx in range(-2, 3):                                                  # light well: gilt ring, froglights
    for dz in range(-2, 3):
        r.set(CX + dx, 13, CZ + dz, "pearlescent_froglight" if max(abs(dx), abs(dz)) < 2 else GILT)
r.set(CX, 10, CZ, "light[level=15]")


def chandelier(x, z):
    r.set(x, 12, z, "dark_oak_fence"); r.set(x, 11, z, "dark_oak_fence")
    r.set(x, 10, z, GILT)
    for (dx, dz, k) in ((1, 0, "east"), (-1, 0, "west"), (0, 1, "south"), (0, -1, "north")):
        r.set(x + dx, 10, z + dz, "dark_oak_fence[east=true,west=true]" if dx else "dark_oak_fence[north=true,south=true]")
        r.set(x + 2 * dx, 10, z + 2 * dz, "dark_oak_fence")
        r.set(x + 2 * dx, 9, z + 2 * dz, "lantern[hanging=true]")
        r.set(x + 2 * dx, 11, z + 2 * dz, "candle[candles=3,lit=true]")
    r.set(x, 9, z, "lantern[hanging=true]")


chandelier(CX, CZ - 13)
chandelier(CX, CZ + 13)

# fill light: invisible light blocks a little above head height, so the parquet is bright and the corners aren't dark
for x in range(X0 + 1, X1 + 1, 5):
    for z in range(Z0 + 1, Z1, 5):
        if r.get(x, 3, z) == "minecraft:air":
            r.set(x, 3, z, "light[level=15]")

r.spawn(X1 - 3, 1, CZ - 3, facing="west")
r.save()
