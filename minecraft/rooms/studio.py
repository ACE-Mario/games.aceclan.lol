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
        r.fill(x, 8, z + 1, x, 12, z + 3, "purple_terracotta")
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
        r.set(x, H - 3, z, "iron_chain[axis=y]")
        r.set(x, H - 5, z, "lantern[hanging=true]")


def frame_screen(x1, x2, top, bottom, z=1, block="waxed_cut_copper", lamp="ochre_froglight"):
    """A border round a north-wall screen that covers x1..x2 and rows top..bottom. The border goes AROUND the frames
    (one row above, one below, one column each side), never over them, so every map frame has air to hang in."""
    for x in range(x1 - 1, x2 + 2):
        r.set(x, top + 1, z, block); r.set(x, bottom - 1, z, block)
    for y in range(bottom, top + 1):
        r.set(x1 - 1, y, z, block); r.set(x2 + 1, y, z, block)
    for x, y in ((x1 - 1, top + 1), (x2 + 1, top + 1), (x1 - 1, bottom - 1), (x2 + 1, bottom - 1)):
        r.set(x, y, z, lamp)


def hole(x, z):
    """Hollow out the stage under a station block. ACE Link turns a use() into the block nearest (x, 1, z), and on a
    raised stage that would be the hidden stage block under it; with the stage block gone it's the one you can see."""
    r.set(x, 1, z, "air")


def podium(x, z, glass, plate, lamp="pearlescent_froglight"):
    """A contestant podium, three wide, facing the audience (south): a glowing coloured panel (stained glass with a
    froglight behind it) between walnut posts, a coloured name plate across the top with copper corners, a red buzzer,
    and a step + riser behind it so the contestant stands a block up, waist-high to the podium top."""
    r.set(x - 1, 2, z, "stripped_dark_oak_log[axis=y]"); r.set(x + 1, 2, z, "stripped_dark_oak_log[axis=y]")
    r.set(x, 2, z, glass)
    r.set(x - 1, 3, z, "waxed_cut_copper"); r.set(x + 1, 3, z, "waxed_cut_copper")
    r.set(x, 3, z, plate)
    r.set(x, 4, z, "crimson_button[face=floor,facing=south]")
    r.set(x - 1, 2, z - 1, "dark_oak_planks"); r.set(x, 2, z - 1, lamp); r.set(x + 1, 2, z - 1, "dark_oak_planks")   # riser
    for dx in (-1, 0, 1):
        r.set(x + dx, 2, z - 2, "dark_oak_stairs[facing=south,half=bottom]")                                  # step up
    r.set(x - 2, 2, z, "dark_oak_slab[type=bottom]"); r.set(x + 2, 2, z, "dark_oak_slab[type=bottom]")       # plinth ends


# ---- Centre: ACE STUDIO sign, main board, Trivia board, host desk (Trivia) ------------------------------------------
# main board: live screen of the whole room (who's here, live tables), 8 x 4, rows 15..12
r.screen(CX - 4, 15, 1, facing="south", w=8, h=4, kind="screen")
frame_screen(CX - 4, CX + 3, 15, 12)
# ACE STUDIO: a dark sign panel above the board with gold words flat on it
r.fill(CX - 5, 17, 1, CX + 4, 18, 1, "polished_blackstone")
for x in (CX - 6, CX + 5):
    r.fill(x, 17, 1, x, 18, 1, "waxed_cut_copper")
r.text(CX, 18.0, 1, "ACE STUDIO", facing="south", size=1.2, colour="#ffd27a")
# the Trivia board under it, 4 x 2, rows 9..8
r.screen(CX - 2, 9, 1, facing="south", w=4, h=2, kind="screen", game="trivia")
frame_screen(CX - 2, CX + 1, 9, 8, block="purple_concrete", lamp="pearlescent_froglight")
# host desk: a long walnut desk with a purple glowing front, curved ends; the host stands behind it (north)
r.fill(CX - 5, 2, 9, CX + 5, 2, 9, "purple_concrete")
r.fill(CX - 5, 3, 9, CX + 5, 3, 9, "dark_oak_slab[type=bottom]")
for x in range(CX - 5, CX + 6, 2):
    if x != CX:
        r.set(x, 2, 9, "pearlescent_froglight")
for x in (CX - 6, CX + 6):
    r.set(x, 2, 8, "purple_concrete"); r.set(x, 3, 8, "dark_oak_slab[type=bottom]")
r.fill(CX - 5, 2, 8, CX + 5, 2, 8, "dark_oak_planks")                      # desk body (back side)
r.set(CX, 3, 9, "polished_blackstone_slab[type=bottom]")
r.set(CX, 4, 9, "crimson_button[face=floor,facing=south]")                # the host's buzzer
hole(CX, 9)
r.use(CX, 2, 9, game="trivia", label="ACE Trivia")
for x in (CX - 3, CX + 3):                                                # host chairs behind the desk
    r.set(x, 2, 6, "dark_oak_stairs[facing=north,half=bottom]")
    r.seat(x, 2, 6, "south")

# ---- Left: Big Board set ----------------------------------------------------------------------------------------------
BB = 12                                                                    # set centre x
r.screen(BB - 3, 11, 1, facing="south", w=6, h=3, kind="screen", game="bigboard")
frame_screen(BB - 3, BB + 2, 11, 9, block="blue_concrete", lamp="sea_lantern")
# a blue-and-gold category grid flanking the screen
for x in (BB - 6, BB - 5, BB + 4, BB + 5):
    for y in range(3, 13):
        r.set(x, y, 1, "blue_concrete" if (x + y) % 2 else "yellow_concrete")
for x in (BB - 5, BB, BB + 5):
    podium(x, 14, "blue_stained_glass", "yellow_concrete", lamp="sea_lantern")
hole(BB, 14)
r.use(BB, 2, 14, game="bigboard", label="ACE Big Board")

# ---- Right: Summit set with its money ladder ---------------------------------------------------------------------------
SM = W - 13                                                                # 52
r.screen(SM - 3, 11, 1, facing="south", w=6, h=3, kind="screen", game="summit")
frame_screen(SM - 3, SM + 2, 11, 9, block="cyan_terracotta", lamp="sea_lantern")
# the money ladder: 15 rungs up the wall beside the screen, safe havens in gold, the summit at the top
lx = SM + 5
for i in range(15):
    y = 2 + i
    rung = "gold_block" if i in (4, 9, 14) else ("light_blue_stained_glass" if i % 2 else "white_stained_glass")
    r.set(lx, y, 1, rung); r.set(lx + 1, y, 1, rung)
r.set(lx, H - 3, 1, "sea_lantern"); r.set(lx + 1, H - 3, 1, "sea_lantern")
# a snowy mountain range along the wall under the Summit screen (below its frame)
for i, hgt in enumerate((2, 3, 5, 4, 6, 5, 3, 4, 2)):
    x = SM - 4 + i
    for y in range(2, 2 + hgt):
        r.set(x, y, 1, "snow_block" if y >= 2 + hgt - 1 else "calcite" if y >= 2 + hgt - 2 else "stone" if y > 3 else "deepslate")
for x in (SM - 5, SM, SM + 5):
    podium(x, 14, "light_blue_stained_glass", "cyan_terracotta", lamp="sea_lantern")
hole(SM, 14)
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
r.text(0, 5.5, 26, "SOUND", facing="east", size=0.6, colour="#ffd27a")          # flat on the wall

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
r.text(W - 1, 6.5, 26, "HALL OF FAME", facing="west", size=0.6, colour="#ffd27a")  # flat on the wall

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
    for x in range(x1 + 3, x2 - 1, 6):                                    # warm wall lights on it
        r.set(x, 4, TOP + 1, "ochre_froglight")
        r.set(x, 4, TOP + 2, "dark_oak_trapdoor[facing=south,half=top,open=true]")
# aisle step lights: a glowing block low in the side of each tier, like a theatre aisle
for t in range(1, TIERS + 1):
    z = SEATS_Z + 3 * t + 1 if t < TIERS else TOP
    for x in (AISLE[0] - 1, AISLE[1] + 1):
        if r.get(x, 1, z) != "minecraft:air":
            r.set(x, 1, z, "ochre_froglight")
# the aisle: red runner, lamps at the ends of each tier
for z in range(STAGE_Z + 2, D - 1):
    for x in range(AISLE[0], AISLE[1] + 1):
        r.set(x, 0, z, "red_terracotta" if x in AISLE else "red_wool")

# ---- Entrance (south) -----------------------------------------------------------------------------------------------
r.door("south", at=CX, to="hallway", frame="stripped_dark_oak_log[axis=y]")
# The rooms sit in a row in an empty world, so an open doorway would look out at the sky. Close the opening itself with
# a dark backdrop: it reads as an unlit passage, and you still go through, because ACE Link sends you to the Hallway as
# soon as you're within 1.4 blocks of the door's middle (the backdrop stops you 0.8 blocks from it).
r.fill(CX - 1, 1, D - 1, CX + 1, 4, D - 1, "black_concrete")
for x in (CX - 3, CX + 3):
    r.set(x, 5, D - 2, "lantern[hanging=false]")
# ON AIR light over the door, inside
r.fill(CX - 2, 7, D - 2, CX + 2, 7, D - 2, "red_concrete")
r.text(CX, 7.5, D - 2, "ON AIR", facing="north", size=0.7, colour="#ffffff")

# even fill light everywhere people walk: invisible light blocks 2 above the floor they light, every 4 blocks
def floor_top(x, z):
    """The y people stand at in this column (the first air above the highest solid block below y = 8)."""
    y = 1
    for yy in range(1, 8):
        if r.get(x, yy, z) not in ("minecraft:air",) and "carpet" not in r.get(x, yy, z) and "light" != r.get(x, yy, z)[10:15]:
            y = yy + 1
    return y


for x in range(3, W - 2, 4):
    for z in range(2, D - 2, 4):
        y = floor_top(x, z) + 2
        if r.get(x, y, z) == "minecraft:air":
            r.set(x, y, z, "light[level=14]")

r.spawn(CX, 1, D - 7, facing="north")
r.save()
