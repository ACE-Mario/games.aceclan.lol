"""ACE Hangout Cinema, hand-built for the Minecraft Hangout map. python minecraft/rooms/cinema.py

A dark movie theatre: a huge live screen on the north wall behind a stage with red curtains, a flat front area where
you come in from the Hallway (west wall), then 9 rows of stadium seating stepping up to the back
(the same rows and rise as the web Cinema), a centre and two
side aisles with stair steps, a projection booth high in the back, and a snack counter by the stage. The web
Cinema's film posters hang along the side walls, its ACE CINEMA sign over the screen and its candy bar menu over the
snack counter; a small live board by the door says who's in.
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

SX, SY, SW, SH = 13, 15, 22, 12                                 # screen: x 13..34, y 4..15 (16:9), frames at z = 1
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
# Rows line up with the web Cinema's rows (8 rows + the sofa row at the back, each step 0.28 m up), so people from the
# web Hangout, who show up here as mannequins at their web height x 2, stand on the steps instead of inside them.
ROW_Z = [20, 23, 26, 30, 33, 36, 39, 42, 46]                    # where each row's step starts (north edge)
ROW_H = [round(0.56 * k) for k in range(len(ROW_Z))]            # its floor height: 0 1 1 2 2 3 3 4 4
SEAT_Z = [z - 1 for z in ROW_Z[1:]] + [50]                      # seats along the back of each step (sofa row at 50)
AISLES = [(1, 3), (23, 24), (44, 46)]                           # x ranges: west, centre, east aisle
SEATS = [(4, 22), (25, 43)]


def in_aisle(x):
    return any(a <= x <= b for a, b in AISLES)


def floor_h(z):
    """Floor height of the seating at z (0 in the lobby)."""
    h = 0
    for z0, hk in zip(ROW_Z, ROW_H):
        if z >= z0:
            h = hk
    return h


for k, z0 in enumerate(ROW_Z):
    hk = ROW_H[k]
    zz1 = ROW_Z[k + 1] - 1 if k + 1 < len(ROW_Z) else D - 2       # the last step runs on to the back wall
    z1 = SEAT_Z[k]
    rises = k > 0 and hk > ROW_H[k - 1]
    if hk > 0:
        r.fill(1, 1, z0, W - 2, hk, zz1, "polished_blackstone")
    for x in range(1, W - 1):
        top = "polished_blackstone_bricks" if in_aisle(x) else "dark_oak_planks"
        r.fill(x, hk, z0, x, hk, zz1, top)
        if rises:
            r.set(x, hk, z0, top if in_aisle(x) else "polished_blackstone_brick_slab[type=top]")   # step nosing
            if in_aisle(x):                                     # aisle step: a stair onto this row
                r.set(x, hk, z0 - 1, "polished_blackstone_brick_stairs[facing=south,half=bottom]")
    # carpet the legroom, seats against the back of the step
    for x in range(1, W - 1):
        if not in_aisle(x):
            r.fill(x, hk + 1, z0, x, hk + 1, z1 - 1, "red_carpet")
    for a, b in SEATS:
        for x in range(a, b + 1):
            r.set(x, hk + 1, z1, "red_nether_brick_stairs[facing=south,half=bottom]")
        r.set(a, hk + 1, z1, "dark_oak_fence")                  # arm-rest posts at row ends
        r.set(b, hk + 1, z1, "dark_oak_fence")
    for x in (4, 22, 25, 43):                                   # little floor lights at each row end by the aisles
        r.set(x, hk, z0, "ochre_froglight")
    for a, b in AISLES:
        r.set((a + b) // 2, hk + 1, z0 + 1, "light[level=9]")
# a brick edge between the lobby and the first row
r.fill(1, 0, 19, W - 2, 0, 19, "polished_blackstone_bricks")

# Back walkway behind the sofa row
BACK_Y = ROW_H[-1]
r.fill(1, BACK_Y + 1, SEAT_Z[-1] + 1, W - 2, BACK_Y + 1, D - 2, "black_carpet")

# Projection booth high in the back wall, over the walkway
by = 10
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
    y = floor_h(z) + 6
    r.set(1, y, z, "dark_oak_slab[type=top]")
    r.set(1, y + 1, z, "lantern[hanging=false]")
    r.set(W - 2, y, z, "dark_oak_slab[type=top]")
    r.set(W - 2, y + 1, z, "lantern[hanging=false]")

# Back wall sconces over the walkway (one per pilaster), and soft hidden light where you come in
for x in range(4, W - 1, 6):
    r.set(x, BACK_Y + 3, D - 2, "dark_oak_slab[type=top]")
    r.set(x, BACK_Y + 4, D - 2, "lantern[hanging=false]")
for x in range(10, 39, 4):
    for z in (9, 13, 17):
        r.set(x, 3, z, "light[level=12]")

# Soft hidden light over the seats
for z in range(20, D - 2, 8):
    for x in range(6, W - 4, 8):
        r.set(x, H - 3, z, "light[level=8]")

# ---- Door and spawn -------------------------------------------------------------------------------------------------
r.door("west", at=12, to="hallway", frame="dark_oak_log")
# Walking up to the doorway takes you to the Hallway. The map world is empty past the wall, so close the opening with a
# dark backing instead of showing sky: it reads as a dark passage under the gold "Hallway" label.
r.fill(0, 1, 11, 0, 4, 13, "black_concrete")

# ---- Pictures and screens (the web Cinema's own art, from hangout/export/img) ----------------------------------------
POSTERS = ["542ca0dee767d0ea6a8c09ca5b4031d50d6d7ac3.png",     # Return of the Baron
           "52deae2b339590a4f456c47b51f76daa342a6e57.png",     # Five Stack
           "f33e745df4df93e95b3d788e8f177fb5c01503c4.png",     # Nexus Down
           "70295dcd2b4e80beb3082727be7acb4b89d9867e.png"]     # The Last Buy Round
MARQUEE = "9f2d74f9982283cf64d20d6e91986c711a4f2148.png"        # ACE CINEMA
CANDY = "4fd8c113f7155c12298f52477568d32c2e151fa5.png"          # Candy bar menu
# film posters (3 x 4, like the 340 x 460 art) between the wall sconces, two on each side wall, 2 blocks above the step
for i, z in enumerate((23, 35)):
    top = floor_h(z + 2) + 6
    r.screen(1, top, z + 2, facing="east", w=3, h=4, kind="picture", img=POSTERS[i])            # west wall: top-left is the south end
    r.screen(W - 2, top, z, facing="west", w=3, h=4, kind="picture", img=POSTERS[2 + i])  # east wall: top-left is the north end
r.screen(19, 18, 3, facing="south", w=10, h=1, kind="picture", img=MARQUEE)  # on the valance, over the screen
r.screen(W - 2, 8, 11, facing="west", w=3, h=1, kind="picture", img=CANDY)    # over the snack shelf
r.screen(1, 4, 8, facing="east", w=3, h=2, kind="screen")                   # by the door: who's in, what's on
r.spawn(24, 1, 12, facing="north")
r.save()
