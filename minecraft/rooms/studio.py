"""ACE Game Show Studio, hand-built for the Minecraft Hangout map. python minecraft/rooms/studio.py

A TV studio: a raised stage along the north wall with three show sets (Big Board on the left, the host desk and
Trivia in the middle under the main board, Summit and its money ladder on the right), a floor with three TV cameras,
a sound desk and the Hall of Fame, and tiered audience seating up to the door from the Hallway (south)."""
from lib import Room

W, H, D = 65, 20, 56
CX = W // 2                       # 32: the centre line (door, aisle, host desk, main board)
STAGE_Z = 20                      # stage runs z 1..STAGE_Z, one block up (people stand at y = 2)
SEATS_Z = 30                      # first audience tier
AISLE = (CX - 2, CX + 2)          # floor-level aisle from the door to the stage

r = Room("studio", "Game Show Studio", w=W, h=H, d=D)

# ---- Shell: plank floor, walnut wainscot, copper rail, dark upper walls, timber ceiling -------------------------------
r.floor("dark_oak_planks")
r.walls("black_concrete", ceiling="dark_oak_planks")
for y in range(1, 4):                                                    # wainscot
    for x in range(W):
        r.set(x, y, D - 1, "dark_oak_planks")
    for z in range(D):
        r.set(0, y, z, "dark_oak_planks"); r.set(W - 1, y, z, "dark_oak_planks")
for x in range(W):                                                       # brass rail
    r.set(x, 4, D - 1, "waxed_cut_copper")
for z in range(STAGE_Z + 1, D):
    r.set(0, 4, z, "waxed_cut_copper"); r.set(W - 1, 4, z, "waxed_cut_copper")
for z in range(STAGE_Z + 3, D - 1, 6):                                   # pilasters along the side walls
    for y in range(1, H - 1):
        r.set(0, y, z, "stripped_dark_oak_log[axis=y]"); r.set(W - 1, y, z, "stripped_dark_oak_log[axis=y]")
for x in list(range(4, AISLE[0] - 2, 6)) + list(range(AISLE[1] + 4, W - 2, 6)):
    for y in range(1, H - 1):
        r.set(x, y, D - 1, "stripped_dark_oak_log[axis=y]")
# upper walls: deepslate with wool acoustic panels between the pilasters, and warm sconces on each pilaster
for z in range(1, D - 1):
    for x in (0, W - 1):
        for y in range(5, H - 1):
            if r.get(x, y, z) == "minecraft:black_concrete":
                r.set(x, y, z, "deepslate_tiles")
for x in range(1, W - 1):
    for y in range(5, H - 1):
        if r.get(x, y, D - 1) == "minecraft:black_concrete":
            r.set(x, y, D - 1, "deepslate_tiles")
for z in range(STAGE_Z + 4, D - 2, 6):                                     # panels between side pilasters
    for x in (0, W - 1):
        r.fill(x, 7, z, x, 13, z + 4, "gray_wool")
        r.fill(x, 8, z + 1, x, 12, z + 3, "black_wool")
for z in range(STAGE_Z + 3, D - 1, 6):                                     # sconces set into the pilasters
    r.set(0, 6, z, "ochre_froglight"); r.set(W - 1, 6, z, "ochre_froglight")
    r.set(1, 6, z, "dark_oak_trapdoor[facing=east,half=top,open=true]")
    r.set(W - 2, 6, z, "dark_oak_trapdoor[facing=west,half=top,open=true]")
# coffered ceiling: walnut beams every 6 blocks with soft froglights between
for x in range(0, W, 6):
    r.fill(x, H - 1, 0, x, H - 1, D - 1, "stripped_dark_oak_log[axis=z]")
for z in range(0, D, 6):
    r.fill(0, H - 1, z, W - 1, H - 1, z, "stripped_dark_oak_log[axis=x]")
for x in range(3, W, 6):
    for z in range(3, D, 6):
        r.set(x, H - 1, z, "pearlescent_froglight" if z <= STAGE_Z else "ochre_froglight")

# ---- Stage ----------------------------------------------------------------------------------------------------------
r.fill(1, 1, 1, W - 2, 1, STAGE_Z, "polished_blackstone_bricks")
r.fill(1, 1, STAGE_Z, W - 2, 1, STAGE_Z, "waxed_cut_copper")              # brass lip along the front
for x in range(1, W - 1):                                                 # a step all along the front
    r.set(x, 1, STAGE_Z + 1, "dark_oak_stairs[facing=north,half=bottom]")
for x in range(AISLE[0], AISLE[1] + 1):                                   # and the main steps up from the aisle
    r.set(x, 1, STAGE_Z, "polished_blackstone_brick_stairs[facing=north,half=bottom]")
    r.set(x, 1, STAGE_Z + 1, "air")
    r.set(x, 0, STAGE_Z + 1, "purple_concrete")
# a big inlaid star-circle in front of the host desk
for x in range(CX - 7, CX + 8):
    for z in range(7, STAGE_Z):
        dd = ((x - CX) ** 2 + (z - 13) ** 2) ** 0.5
        if dd <= 6.5:
            r.set(x, 1, z, "smooth_quartz" if dd > 5.5 else ("purple_concrete" if dd > 4.5 else "polished_blackstone"))
        if 3.5 < dd <= 4.4:
            r.set(x, 1, z, "pearlescent_froglight")
# lights hidden in the stage edge
for x in range(3, W - 2, 4):
    r.set(x, 1, STAGE_Z - 1, "ochre_froglight")


def drape(x, z1, z2, y1=2, y2=H - 3, along="z"):
    """Pleated red velvet: alternating wool / terracotta columns."""
    for i, z in enumerate(range(z1, z2 + 1)):
        r.fill(x, y1, z, x, y2, z, "red_wool" if i % 2 == 0 else "red_terracotta")


def drape_x(z, x1, x2, y1=2, y2=H - 3):
    for i, x in enumerate(range(x1, x2 + 1)):
        r.fill(x, y1, z, x, y2, z, "red_wool" if i % 2 == 0 else "red_terracotta")


# the back wall: a black LED wall framed by velvet drapes between the three sets
drape_x(1, 1, 3); drape_x(1, W - 4, W - 2)
drape_x(1, 20, 23); drape_x(1, W - 24, W - 21)
for z1 in (3, 11):                                                         # drapes on the side walls of the stage
    for i, z in enumerate(range(z1, z1 + 5)):
        r.fill(1, 2, z, 1, H - 3, z, "red_wool" if i % 2 == 0 else "red_terracotta")
        r.fill(W - 2, 2, z, W - 2, H - 3, z, "red_wool" if i % 2 == 0 else "red_terracotta")
# proscenium: velvet valance across the top + gathered drapes at both sides of the stage mouth
for x in range(1, W - 1):
    r.fill(x, H - 5, STAGE_Z + 1, x, H - 3, STAGE_Z + 1, "red_wool" if x % 2 else "red_terracotta")
    r.set(x, H - 6, STAGE_Z + 1, "waxed_cut_copper" if x % 4 else "ochre_froglight")
for z in (STAGE_Z + 1,):
    for x0 in (1, W - 4):
        for x in range(x0, x0 + 3):
            r.fill(x, 2, z, x, H - 6, z, "red_wool" if x % 2 else "red_terracotta")
    r.set(4, 2, z, "dark_oak_fence"); r.set(W - 5, 2, z, "dark_oak_fence")      # tie-back posts
    r.set(4, 3, z, "lantern[hanging=false]"); r.set(W - 5, 3, z, "lantern[hanging=false]")

# lighting truss over the stage: iron bars with hanging lanterns
for z in (5, 15):
    r.fill(1, H - 4, z, W - 2, H - 4, z, "iron_bars")
    for x in range(2, W - 2, 4):
        r.set(x, H - 3, z, "chain[axis=y]")
        r.set(x, H - 5, z, "lantern[hanging=true]")
    for x in range(2, W - 2, 4):
        r.set(x, H - 3, z, "chain[axis=y]")


def frame_screen(x1, y1, x2, y2, z=1, block="waxed_cut_copper", lamp="ochre_froglight"):
    """A border round a north-wall screen area x1..x2, y2..y1 (top..bottom), built on the wall face at z."""
    for x in range(x1 - 1, x2 + 2):
        r.set(x, y1 + 1, z, block); r.set(x, y2 - 1, z, block)
    for y in range(y2 - 1, y1 + 2):
        r.set(x1 - 1, y, z, block); r.set(x2 + 1, y, z, block)
    for x, y in ((x1 - 1, y1 + 1), (x2 + 1, y1 + 1), (x1 - 1, y2 - 1), (x2 + 1, y2 - 1)):
        r.set(x, y, z, lamp)


def podium(x, z, colour, top="smooth_quartz_slab[type=bottom]"):
    """A contestant podium on the stage: coloured front, quartz top, glowing name strip."""
    r.set(x, 2, z, colour)
    r.set(x, 3, z, "sea_lantern")
    r.set(x, 4, z, top)
    r.set(x - 1, 2, z, "polished_blackstone_wall"); r.set(x + 1, 2, z, "polished_blackstone_wall")


# ---- Centre: main board, host desk (Trivia) ---------------------------------------------------------------------------
# main board: live screen of the whole room (who's here, live tables), 8 x 4
r.screen(CX - 4, 14, 1, facing="south", w=8, h=4, kind="screen")
frame_screen(CX - 4, 11, CX + 3, 14)
# trivia board under it
r.screen(CX - 2, 8, 1, facing="south", w=4, h=2, kind="screen", game="trivia")
frame_screen(CX - 2, 7, CX + 1, 8, block="purple_concrete", lamp="pearlescent_froglight")
r.text(CX, 16, 1, "ACE STUDIO", facing="south", size=1.2, colour="#ffd27a")
# host desk: a long walnut desk with a purple glowing front, curved ends
r.fill(CX - 5, 2, 9, CX + 5, 2, 9, "purple_concrete")
r.fill(CX - 5, 3, 9, CX + 5, 3, 9, "dark_oak_slab[type=bottom]")
for x in range(CX - 5, CX + 6, 2):
    r.set(x, 2, 9, "pearlescent_froglight")
for x in (CX - 6, CX + 6):
    r.set(x, 2, 8, "purple_concrete"); r.set(x, 3, 8, "dark_oak_slab[type=bottom]")
r.fill(CX - 5, 2, 8, CX + 5, 2, 8, "dark_oak_planks")                      # desk body (back side)
r.set(CX, 3, 9, "smooth_quartz_slab[type=bottom]")
r.set(CX, 3, 8, "dark_oak_slab[type=bottom]")
r.use(CX, 3, 9, game="trivia", label="ACE Trivia")
for x in (CX - 3, CX + 3):                                                # host chairs behind the desk
    r.set(x, 2, 6, "dark_oak_stairs[facing=north,half=bottom]")
    r.seat(x, 2, 6, "south")

# ---- Left: Big Board set ----------------------------------------------------------------------------------------------
BB = 12                                                                    # set centre x
r.screen(BB - 3, 11, 1, facing="south", w=6, h=3, kind="screen", game="bigboard")
frame_screen(BB - 3, 9, BB + 2, 11, block="blue_concrete", lamp="sea_lantern")
r.text(BB, 13, 1, "BIG BOARD", facing="south", size=0.9, colour="#7fb8ff")
# a blue-and-gold category grid flanking the screen
for x in (BB - 6, BB - 5, BB + 4, BB + 5):
    for y in range(3, 12):
        r.set(x, y, 1, "blue_concrete" if (x + y) % 2 else "yellow_concrete")
for i, x in enumerate((BB - 5, BB, BB + 5)):
    podium(x, 14, "blue_concrete")
r.use(BB, 2, 14, game="bigboard", label="ACE Big Board")

# ---- Right: Summit set with its money ladder ---------------------------------------------------------------------------
SM = W - 13                                                                # 52
r.screen(SM - 3, 11, 1, facing="south", w=6, h=3, kind="screen", game="summit")
frame_screen(SM - 3, 9, SM + 2, 11, block="cyan_terracotta", lamp="sea_lantern")
r.text(SM, 13, 1, "SUMMIT", facing="south", size=0.9, colour="#9be7ff")
# the money ladder: 15 glowing rungs up the wall, safe havens in gold, the summit at the top
lx = SM + 5
for i in range(15):
    y = 2 + i
    rung = "gold_block" if i in (4, 9, 14) else ("light_blue_stained_glass" if i % 2 else "white_stained_glass")
    r.set(lx, y, 1, rung); r.set(lx + 1, y, 1, rung)
    r.set(lx, y, 2, "air")
r.set(lx, H - 3, 1, "sea_lantern"); r.set(lx + 1, H - 3, 1, "sea_lantern")
# a snowy mountain backdrop on the left of the Summit screen
for i, h in enumerate((3, 5, 8, 10, 8, 6)):
    x = SM - 9 + i
    for y in range(2, 2 + h):
        r.set(x, y, 1, "snow_block" if y >= 2 + h - 2 else "calcite" if y > 4 else "stone")
for i, x in enumerate((SM - 5, SM, SM + 5)):
    podium(x, 14, "cyan_terracotta")
r.use(SM, 2, 14, game="summit", label="ACE Summit")

# ---- Studio floor: cameras, sound desk, Hall of Fame ------------------------------------------------------------------


def camera(x, z, facing="north", tall=False):
    """A TV camera on a tripod: blackstone wall legs, a black body, a tinted lens, a little red tally lamp."""
    r.set(x, 1, z, "polished_blackstone_wall")
    r.set(x, 2, z, "polished_blackstone_wall")
    y = 3
    if tall:
        r.set(x, 3, z, "polished_blackstone_wall"); y = 4
    r.set(x, y, z, "black_concrete")
    r.set(x, y, z - 1, "tinted_glass")
    r.set(x, y, z + 1, "polished_blackstone_button[face=wall,facing=south]")
    r.set(x, y + 1, z, "red_candle[candles=1,lit=true]")


camera(14, 25)
camera(CX, 26, tall=True)  # on the aisle line, between the stage steps and the audience
camera(W - 15, 25)
# the camera crane: a long arm over the floor on the right
r.fill(W - 8, 1, 26, W - 7, 1, 27, "polished_blackstone")
r.fill(W - 8, 2, 26, W - 8, 7, 26, "polished_blackstone_wall")
for i in range(6):
    r.set(W - 9 - i, 8, 26, "polished_blackstone_slab[type=bottom]")
r.set(W - 15, 7, 26, "black_concrete"); r.set(W - 15, 7, 25, "tinted_glass")
r.set(W - 7, 8, 26, "polished_blackstone"); r.set(W - 6, 8, 26, "iron_block")   # counterweight

# sound desk against the west wall: faders (daylight sensors), cue buttons (note blocks), monitors
r.fill(2, 1, 24, 2, 2, 29, "dark_oak_planks")
r.fill(3, 1, 24, 3, 1, 29, "dark_oak_planks")
for z in range(24, 30):
    r.set(3, 2, z, "daylight_detector" if z % 2 else "note_block")
r.fill(1, 3, 25, 1, 3, 28, "black_concrete")
r.set(2, 3, 25, "tinted_glass"); r.set(2, 3, 28, "tinted_glass")
r.set(5, 1, 26, "dark_oak_stairs[facing=east,half=bottom]"); r.seat(5, 1, 26, "west")
r.text(1, 5, 26, "SOUND", facing="east", size=0.6, colour="#ffd27a")

# Hall of Fame cabinet against the east wall: gold trophies behind glass
HX = W - 2
r.fill(HX - 1, 1, 23, HX, 1, 29, "dark_oak_planks")
r.fill(HX - 1, 5, 23, HX, 5, 29, "dark_oak_slab[type=bottom]")
r.fill(HX - 1, 2, 23, HX - 1, 4, 29, "glass_pane[east=false,west=false,north=true,south=true]")
for z in range(23, 30):
    r.set(HX, 2, z, "gold_block" if z % 2 else "dark_oak_planks")
    r.set(HX, 3, z, "lantern[hanging=false]" if z % 2 else "air")
    r.set(HX, 4, z, "air")
for z in (23, 29):
    r.fill(HX - 1, 2, z, HX - 1, 4, z, "stripped_dark_oak_log[axis=y]")
r.text(HX - 1, 6, 26, "HALL OF FAME", facing="west", size=0.6, colour="#ffd27a")

# ---- Audience: six tiers each side of the aisle, red velvet seats ------------------------------------------------------
TIERS = 6
blocks = [(3, AISLE[0] - 1), (AISLE[1] + 1, W - 4)]
for t in range(TIERS):
    z0 = SEATS_Z + 3 * t
    for (x1, x2) in blocks:
        if t:
            r.fill(x1, 1, z0, x2, t, z0 + 2, "dark_oak_planks")
            r.fill(x1, t, z0, x2, t, z0, "stripped_dark_oak_log[axis=x]")          # tier nosing
        for x in range(x1, x2 + 1):
            if x in (x1, x2):
                r.set(x, t + 1, z0 + 2, "dark_oak_fence")
                continue
            r.set(x, t + 1, z0 + 2, "crimson_stairs[facing=south,half=bottom]")
            r.seat(x, t + 1, z0 + 2, "north")
        for x in range(x1 + 1, x2):
            r.set(x, t + 1, z0, "red_carpet" if t == 0 else "air")
        # aisle-side rail lamp
        r.set(x2 if x1 == 3 else x1, t + 2, z0 + 2, "lantern[hanging=false]")
# the back of the top tier: a walkway with a rail
TOP = SEATS_Z + 3 * TIERS                                                  # 48
for (x1, x2) in blocks:
    r.fill(x1, 1, TOP, x2, TIERS, TOP + 1, "dark_oak_planks")
    r.fill(x1, TIERS + 1, TOP + 1, x2, TIERS + 1, TOP + 1, "dark_oak_fence")
    for x in range(x1 + 2, x2, 6):
        r.set(x, TIERS + 2, TOP + 1, "lantern[hanging=false]")
    # face of the back stand (people walking in from the door see this): panelling + sconces
    for x in range(x1, x2 + 1):
        r.set(x, 1, TOP + 1, "stripped_dark_oak_log[axis=x]")
# the aisle: red runner, lamps at the ends of each tier
for z in range(STAGE_Z + 2, D - 1):
    for x in range(AISLE[0], AISLE[1] + 1):
        r.set(x, 0, z, "red_terracotta" if x in AISLE else "red_wool")

# ---- Entrance (south) -----------------------------------------------------------------------------------------------
r.door("south", at=CX, to="hallway", frame="stripped_dark_oak_log[axis=y]")
for x in (CX - 3, CX + 3):
    r.set(x, 5, D - 2, "lantern[hanging=false]")
# ON AIR light over the door, inside
r.fill(CX - 2, 7, D - 2, CX + 2, 7, D - 2, "red_concrete")
r.text(CX, 7, D - 2, "ON AIR", facing="north", size=0.7, colour="#ffffff")

# even fill light everywhere people walk (invisible light blocks)
for x in range(4, W - 3, 8):
    for z in range(4, D - 3, 8):
        for y in (6, 10):
            if r.get(x, y, z) == "minecraft:air":
                r.set(x, y, z, "light[level=12]")

r.spawn(CX, 1, D - 7, facing="north")
r.save()
