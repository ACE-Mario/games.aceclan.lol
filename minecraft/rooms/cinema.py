"""ACE Hangout Cinema, hand-built for the Minecraft Hangout map. python minecraft/rooms/cinema.py

A dark movie theatre: a huge live screen on the north wall behind a stage with red curtains, a flat front area where
you come in from the Hallway (west wall), then 13 rows of stadium seating stepping up to the back, a centre and two
side aisles with stair steps, a projection booth high in the back, and a snack counter by the stage.
"""
from lib import Room

W, H, D = 48, 22, 60
r = Room("cinema", "Cinema", w=W, h=H, d=D)

# ---- Shell ----------------------------------------------------------------------------------------------------------
r.floor("polished_blackstone")
r.walls("black_concrete", ceiling="black_concrete")
r.fill(1, 0, 7, W - 2, 0, 16, "red_wool")                       # front lobby: a red rug in front of the stage
r.fill(1, 0, 7, W - 2, 0, 7, "black_wool")                      # dark bands along its edges
r.fill(1, 0, 16, W - 2, 0, 16, "black_wool")

# Side walls: acoustic panels (red wool) between blackstone pilasters, dark oak dado rail
for x in (0, W - 1):
    r.fill(x, 2, 1, x, H - 3, D - 2, "red_wool")
    r.fill(x, 1, 1, x, 1, D - 2, "polished_blackstone_bricks")
    r.fill(x, H - 2, 1, x, H - 2, D - 2, "polished_blackstone_bricks")
    for z in range(4, D - 1, 6):
        r.fill(x, 1, z, x, H - 2, z, "polished_blackstone_bricks")
# Back wall: dark panels
r.fill(1, 1, D - 1, W - 2, H - 2, D - 1, "black_wool")
for x in range(4, W - 1, 6):
    r.fill(x, 1, D - 1, x, H - 2, D - 1, "polished_blackstone_bricks")

# Ceiling: dark oak beams across the room, hidden warm light between them
for z in range(3, D - 1, 6):
    r.fill(1, H - 2, z, W - 2, H - 2, z, "dark_oak_planks")
for x in range(1, W - 1, 4):
    r.fill(x, H - 2, 1, x, H - 2, D - 2, "dark_oak_planks")

# ---- Stage, curtains and the big screen (north wall) ----------------------------------------------------------------
r.fill(1, 1, 1, W - 2, 1, 5, "dark_oak_planks")                 # stage, one block up
for x in range(1, W - 1):
    r.set(x, 1, 6, "dark_oak_stairs[facing=north,half=bottom]")   # steps up onto the stage
r.fill(1, 0, 1, W - 2, 0, 6, "dark_oak_planks")

SX, SY, SW, SH = 16, 15, 16, 8                                  # screen: x 16..31, y 8..15, frames at z = 1
r.fill(SX - 1, SY - SH, 0, SX + SW, SY + 1, 0, "black_concrete")
for x in range(SX - 1, SX + SW + 1):                            # gold-trimmed frame round the screen
    r.set(x, SY + 1, 1, "polished_blackstone_brick_slab[type=bottom]")
    r.set(x, SY - SH, 1, "polished_blackstone_brick_slab[type=top]")
for y in range(SY - SH, SY + 2):
    r.set(SX - 1, y, 1, "polished_blackstone_brick_wall")
    r.set(SX + SW, y, 1, "polished_blackstone_brick_wall")
r.screen(SX, SY, 1, facing="south", w=SW, h=SH, kind="screen")  # the room's live board (who's here, what's on)

# Proscenium: dark oak columns, heavy red curtains pulled back to each side, a valance across the top
for x0, x1 in ((2, SX - 2), (SX + SW + 1, W - 3)):
    r.fill(x0, 2, 1, x1, H - 3, 2, "red_wool")
    for x in range(x0, x1 + 1, 2):                              # folds
        r.fill(x, 2, 2, x, H - 3, 2, "red_concrete")
r.fill(2, SY + 2, 1, W - 3, H - 3, 2, "red_wool")
for x in range(2, W - 2, 3):
    r.set(x, SY + 2, 2, "red_concrete")                         # scalloped valance edge
r.fill(1, 2, 1, 1, H - 2, 3, "dark_oak_log")
r.fill(W - 2, 2, 1, W - 2, H - 2, 3, "dark_oak_log")
r.fill(1, H - 2, 1, W - 2, H - 2, 3, "dark_oak_planks")
for x in (SX - 2, SX + SW + 1):                                 # gold tie-backs on the curtains
    r.set(x, 6, 3, "gold_block")

# Footlights along the stage front and light on the screen
for x in range(3, W - 3, 4):
    r.set(x, 2, 5, "lantern[hanging=false]")
for x in range(SX + 1, SX + SW, 4):
    for y in (9, 13):
        r.set(x, y, 4, "light[level=13]")

# ---- Stadium seating --------------------------------------------------------------------------------------------------
ROWS = 13
AISLES = [(1, 3), (23, 24), (44, 46)]                           # x ranges: west, centre, east aisle
SEATS = [(4, 22), (25, 43)]


def in_aisle(x):
    return any(a <= x <= b for a, b in AISLES)


for k in range(ROWS):
    z0, z1 = 17 + 3 * k, 19 + 3 * k                             # tier k covers z0..z1, its top is at y = k
    zz1 = D - 2 if k == ROWS - 1 else z1                        # the last tier runs on to the back wall
    if k > 0:
        r.fill(1, 1, z0, W - 2, k, zz1, "polished_blackstone")
    for x in range(1, W - 1):
        top = "dark_oak_planks" if not in_aisle(x) else "polished_blackstone_bricks"
        if k > 0:
            r.fill(x, k, z0, x, k, zz1, top)
            r.set(x, k, z0, "polished_blackstone_brick_slab[type=top]" if not in_aisle(x) else top)
        if in_aisle(x) and k > 0:                               # aisle step: a stair onto this tier
            r.set(x, k, z0 - 1, "polished_blackstone_brick_stairs[facing=south,half=bottom]")
    # carpet the legroom, seats against the back of the tier
    for x in range(1, W - 1):
        if not in_aisle(x):
            r.fill(x, k + 1, z0, x, k + 1, z1 - 1, "red_carpet")
    for a, b in SEATS:
        for x in range(a, b + 1):
            r.set(x, k + 1, z1, "red_nether_brick_stairs[facing=south,half=bottom]")
        r.set(a, k + 1, z1, "dark_oak_fence")                   # arm-rest posts at row ends
        r.set(b, k + 1, z1, "dark_oak_fence")
    # little floor lights at each row end by the aisles
    if k > 0:
        for x in (4, 22, 25, 43):
            r.set(x, k, z0, "ochre_froglight")
    for a, b in AISLES:
        r.set((a + b) // 2, k + 1, z0 + 1, "light[level=7]")
# fix up tier 0's front: a step from the lobby
for x in range(1, W - 1):
    r.set(x, 0, 17, "polished_blackstone_bricks")

# Back walkway behind the last row with a rail
BACK_Y = ROWS - 1                                               # last tier top
r.fill(1, BACK_Y + 1, 56, W - 2, BACK_Y + 1, 58, "black_carpet")

# Projection booth high in the back wall, over the walkway
by = 16
r.fill(17, by, 55, 30, H - 2, 58, "black_concrete")
r.fill(18, by + 1, 55, 29, by + 3, 55, "black_stained_glass")
r.fill(18, by + 1, 56, 29, by + 3, 58, "air")
r.fill(18, by, 56, 29, by, 58, "dark_oak_planks")
for x in (21, 26):
    r.set(x, by + 1, 57, "polished_blackstone_bricks")
    r.set(x, by + 2, 57, "end_rod[facing=north]")
r.set(24, by + 3, 57, "lantern[hanging=true]")
r.fill(17, by - 1, 54, 30, by - 1, 54, "dark_oak_slab[type=top]")   # a lip under the booth window

# ---- Snack counter (front, east side) --------------------------------------------------------------------------------
cx0, cx1, cz0, cz1 = 37, 45, 9, 14
r.fill(cx0, 1, cz0, cx0, 1, cz1, "dark_oak_planks")
r.fill(cx0, 1, cz0, cx1, 1, cz0, "dark_oak_planks")
r.fill(cx0, 2, cz0, cx0, 2, cz1, "smooth_quartz_slab[type=bottom]")
r.fill(cx0, 2, cz0, cx1, 2, cz0, "smooth_quartz_slab[type=bottom]")
r.fill(cx0 + 1, 1, cz0 + 1, cx1, 1, cz1, "air")
r.fill(cx0 + 1, 0, cz0 + 1, cx1, 0, cz1, "spruce_planks")
r.fill(W - 2, 1, cz0, W - 2, 4, cz1, "dark_oak_planks")         # back shelf wall
r.fill(W - 2, 5, cz0, W - 2, 5, cz1, "dark_oak_slab[type=bottom]")
for z in range(cz0 + 1, cz1 + 1, 2):
    r.set(W - 2, 3, z, "yellow_glazed_terracotta")              # popcorn boxes on the shelf
r.set(cx0, 3, cz0 + 2, "candle_cake[lit=true]")
r.set(cx0 + 3, 3, cz0, "lantern[hanging=false]")
r.set(cx0, 3, cz1 - 1, "lantern[hanging=false]")
r.set(cx0 + 6, 3, cz0, "cake")

# ---- Lobby by the door (west) ----------------------------------------------------------------------------------------
# queue posts either side of the way in, lanterns on top
for z in (9, 15):
    for x in range(5, 12, 3):
        r.set(x, 1, z, "polished_blackstone_wall")
        r.set(x, 2, z, "lantern[hanging=false]")

# Wall sconces down both side walls (lantern on a little bracket at each pilaster)
for z in range(10, D - 1, 6):
    k = max(0, (z - 17) // 3) if z >= 17 else 0
    y = k + 6
    r.set(1, y, z, "dark_oak_slab[type=top]")
    r.set(1, y + 1, z, "lantern[hanging=false]")
    r.set(W - 2, y, z, "dark_oak_slab[type=top]")
    r.set(W - 2, y + 1, z, "lantern[hanging=false]")

# Soft hidden light over the seats
for z in range(20, D - 2, 8):
    for x in range(6, W - 4, 8):
        r.set(x, H - 3, z, "light[level=8]")

# ---- Door and spawn -------------------------------------------------------------------------------------------------
r.door("west", at=12, to="hallway", frame="dark_oak_log")
r.spawn(24, 1, 12, facing="north")
r.save()
