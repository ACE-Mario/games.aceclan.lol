"""History Hall: a long museum gallery of the clan's League history, month by month.

The door (south) is "now"; walking north goes back in time to a dais with the main board at the far end.
Each bay between quartz pillars is a recessed plaque niche with a live screen. A year gate (blackstone arch with
banners and a screen on each face) splits the hall in two. Two chart ribbons run along the walls like the web
room's: green on the west wall (win rate), blue on the east wall (games played).

    python minecraft/rooms/history.py
"""
from lib import Room

W, H, D = 23, 12, 62
r = Room("history", "History Hall", w=W, h=H, d=D)

CEIL = H - 1                     # ceiling layer
BEAM = CEIL - 1                  # beams just under it
PILLARS = [8, 16, 24, 40, 48, 56]
GATE = 32                        # the year gate (an arch across the hall)
BAYS = [12, 20, 28, 36, 44, 52]  # plaque niches, centred between pillars
WEST_IN, EAST_IN = 1, W - 2      # inner wall faces
DOOR_AT = W // 2                 # 11

# ---- Shell -----------------------------------------------------------------------------------------------------------
r.floor("polished_deepslate")
r.walls("deepslate_bricks", ceiling="dark_oak_planks")

# Inner wall layer: skirting, dark wood panelling, chart band, pale upper wall.
for x in (WEST_IN, EAST_IN):
    r.fill(x, 1, 1, x, 1, D - 2, "polished_deepslate")
    r.fill(x, 2, 1, x, 6, D - 2, "stripped_dark_oak_wood")
    r.fill(x, 7, 1, x, 8, D - 2, "polished_blackstone")
    r.fill(x, 9, 1, x, BEAM, D - 2, "calcite")
# North and south walls get the same treatment.
for z in (1, D - 2):
    r.fill(2, 1, z, W - 3, 1, z, "polished_deepslate")
    r.fill(2, 2, z, W - 3, 6, z, "stripped_dark_oak_wood")
    r.fill(2, 7, z, W - 3, 8, z, "polished_blackstone")
    r.fill(2, 9, z, W - 3, BEAM, z, "calcite")

# Floor: tiled border, a gold-edged inlay strip down the middle (under the runner).
for z in range(1, D - 1):
    for x in range(2, W - 2):
        if x in (2, W - 3) or z in (2, D - 3):
            r.set(x, 0, z, "deepslate_tiles")
        elif (x + z) % 2 == 0 and 4 <= x <= W - 5:
            r.set(x, 0, z, "polished_deepslate")
        else:
            r.set(x, 0, z, "deepslate_tiles")
r.fill(8, 0, 6, 8, 0, D - 4, "polished_blackstone_bricks")
r.fill(14, 0, 6, 14, 0, D - 4, "polished_blackstone_bricks")
r.fill(9, 0, 6, 13, 0, D - 4, "polished_deepslate")
# Red runner from the entrance mosaic back to the dais.
r.fill(10, 1, 6, 12, 1, D - 8, "red_carpet")

# ---- Plaque niches (one per month) -----------------------------------------------------------------------------------
# Slot 0 is this month (the west niche nearest the door), then east, then the next pair north: twelve months back.
SLOT = {}
for i, c in enumerate(sorted(BAYS, reverse=True)):
    SLOT[(c, "east")], SLOT[(c, "west")] = 2 * i, 2 * i + 1


def history_screen(feed, slot):
    """Mark the screen just hung as a History Hall screen. ACE Link draws that month (or year) from the games server's
    /api/hangout/lookup/history; an older plugin shows the room's live board on it instead."""
    r.screens[-1].update(feed=feed, slot=slot)


for c in BAYS:
    for x, out, face in ((WEST_IN, WEST_IN - 1, "east"), (EAST_IN, EAST_IN + 1, "west")):
        # carve the niche one block into the panelling
        r.clear(x, 1, c - 2, x, 6, c + 2)
        r.fill(x, 0, c - 2, x, 0, c + 2, "polished_deepslate")
        r.fill(out, 1, c - 2, out, 6, c + 2, "dark_oak_planks")
        # dark lintel over the niche
        r.fill(x, 7, c - 2, x, 7, c + 2, "polished_blackstone")
        # a shelf with candles under the plaque
        r.fill(x, 2, c - 1, x, 2, c + 1, "dark_oak_slab[type=top]")
        r.set(x, 3, c - 1, "candle[candles=3,lit=true]")
        r.set(x, 3, c + 1, "candle[candles=2,lit=true]")
        r.set(x, 1, c - 2, "polished_deepslate_wall"); r.set(x, 1, c + 2, "polished_deepslate_wall")
        r.set(x, 6, c, "light[level=13]")
        # the plaque: a 3 x 2 live screen on the niche's back wall
        if face == "east":            # frames run north from the top-left
            r.screen(x, 5, c + 1, facing="east", w=3, h=2, kind="screen")
        else:                          # frames run south from the top-left
            r.screen(x, 5, c - 1, facing="west", w=3, h=2, kind="screen")
        history_screen("history-month", SLOT[(c, face)])

# ---- Pillars and ceiling beams ---------------------------------------------------------------------------------------
for z in PILLARS:
    for x in (2, W - 3):
        r.set(x, 1, z, "polished_deepslate")
        r.fill(x, 2, z, x, 7, z, "quartz_pillar")
        r.set(x, 8, z, "chiseled_quartz_block")
        r.fill(x, 9, z, x, BEAM - 1, z, "quartz_block")
    r.fill(1, BEAM, z, W - 2, BEAM, z, "dark_oak_log[axis=x]")
for x in (2, W - 3):
    r.fill(x, BEAM, 1, x, BEAM, D - 2, "stripped_dark_oak_log[axis=z]")

# Coffers: a glowing panel and a hanging lantern in each bay of the ceiling.
# The lanterns hang lower on chains so the light reaches the floor.
for c in BAYS:
    for x in (6, 11, 16):
        r.set(x, CEIL, c, "pearlescent_froglight" if x == 11 else "ochre_froglight")
        r.fill(x, BEAM - 1, c, x, BEAM, c, "iron_chain[axis=y]")
        r.set(x, BEAM - 2, c, "lantern[hanging=true]")
for z in (4, D - 6):
    for x in (6, 11, 16):
        r.set(x, CEIL, z, "ochre_froglight")
        r.set(x, BEAM, z, "lantern[hanging=true]")

# ---- Chart ribbons -------------------------------------------------------------------------------------------------
# The web room's two ribbon colours as a straight inlay along each wall's dark band (green west = win rate, blue
# east = games). The real numbers are on the plaques, so the ribbon doesn't pretend to be a chart.
for z in range(2, D - 2):
    r.set(WEST_IN, 8, z, "lime_concrete")
    r.set(EAST_IN, 8, z, "light_blue_concrete")

# ---- Year gate ------------------------------------------------------------------------------------------------------
for x1, x2 in ((1, 3), (W - 4, W - 2)):
    r.fill(x1, 1, GATE - 1, x2, BEAM, GATE + 1, "polished_blackstone_bricks")
    r.fill(x1, 1, GATE - 1, x2, 1, GATE + 1, "polished_blackstone")
r.fill(4, 9, GATE - 1, W - 5, BEAM, GATE + 1, "polished_blackstone_bricks")
r.fill(1, BEAM, GATE, W - 2, BEAM, GATE, "polished_blackstone_bricks")
# arch corners
for z in (GATE - 1, GATE, GATE + 1):
    r.set(4, 8, z, "polished_blackstone_brick_stairs[facing=west,half=top]")
    r.set(W - 5, 8, z, "polished_blackstone_brick_stairs[facing=east,half=top]")
    r.set(5, 8, z, "polished_blackstone_brick_slab[type=top]")
    r.set(W - 6, 8, z, "polished_blackstone_brick_slab[type=top]")
# gold trim
for z in (GATE - 1, GATE + 1):
    for x in (3, W - 4):
        r.set(x, 4, z, "gilded_blackstone")
# banners on both faces (the #yearinlol banners)
for z, f in ((GATE + 2, "south"), (GATE - 2, "north")):
    for x, colour in ((6, "red"), (W - 7, "red")):
        r.set(x, 9, z, f"{colour}_wall_banner[facing={f}]")
# a year board on each face of the gate: this year coming from the door, last year coming back from the dais
r.screen(DOOR_AT - 2, BEAM, GATE + 2, facing="south", w=5, h=2, kind="screen")
history_screen("history-year", 0)
r.screen(DOOR_AT + 2, BEAM, GATE - 2, facing="north", w=5, h=2, kind="screen")
history_screen("history-year", 1)
# lanterns standing on the gate's bases
for z in (GATE - 2, GATE + 2):
    for x in (2, W - 3):
        r.set(x, 1, z, "polished_blackstone_wall")
        r.set(x, 2, z, "lantern[hanging=false]")

# ---- Dais and main board at the far (north) end: where it all started -----------------------------------------------
r.fill(2, 1, 2, W - 3, 1, 4, "polished_deepslate")
r.fill(3, 1, 5, W - 4, 1, 5, "polished_deepslate_stairs[facing=north,half=bottom]")
r.fill(9, 1, 2, 13, 1, 4, "polished_blackstone_bricks")       # darker stage under the board
r.fill(2, 0, 5, 2, 1, 5, "polished_deepslate")
r.fill(W - 3, 0, 5, W - 3, 1, 5, "polished_deepslate")
# archive shelves either side of the board
for x1, x2 in ((2, 7), (W - 8, W - 3)):
    r.fill(x1, 2, 1, x2, 6, 1, "bookshelf")
    r.fill(x1, 7, 1, x2, 7, 1, "dark_oak_slab[type=bottom]")
for x in (8, 14):
    r.set(x, 2, 1, "polished_deepslate")
    r.fill(x, 3, 1, x, 8, 1, "quartz_pillar")
    r.set(x, 9, 1, "chiseled_quartz_block")
r.fill(9, 9, 1, 13, 9, 1, "polished_blackstone_bricks")
r.set(DOOR_AT, 9, 1, "gold_block")
r.screen(9, 8, 2, facing="south", w=5, h=3, kind="screen")       # main board: who's here + live tables
r.fill(9, 2, 1, 13, 5, 1, "dark_oak_planks")
r.fill(9, 5, 1, 13, 5, 1, "polished_blackstone")
for x in (4, W - 5):
    r.set(x, 2, 3, "potted_azalea_bush")
for x in (9, 13):
    r.set(x, 2, 3, "candle[candles=4,lit=true]")

# ---- Benches facing the plaques -------------------------------------------------------------------------------------
for c in (20, 44):
    for x, f, look in ((5, "east", "west"), (W - 6, "west", "east")):
        r.fill(x, 1, c - 1, x, 1, c + 1, f"dark_oak_stairs[facing={f},half=bottom]")
        r.set(x, 1, c - 2, f"dark_oak_trapdoor[facing=north,half=bottom,open=true]")
        r.set(x, 1, c + 2, f"dark_oak_trapdoor[facing=south,half=bottom,open=true]")
        for z in (c - 1, c, c + 1):
            r.seat(x, 1, z, look)

# ---- Entrance: mosaic and two pedestals ----------------------------------------------------------------------------
for x in range(8, 15):
    for z in range(D - 7, D - 2):
        r.set(x, 0, z, "polished_blackstone_bricks")
r.set(DOOR_AT, 0, D - 5, "gold_block")
for x, z in ((DOOR_AT - 1, D - 5), (DOOR_AT + 1, D - 5), (DOOR_AT, D - 6), (DOOR_AT, D - 4)):
    r.set(x, 0, z, "gilded_blackstone")
for x in (5, W - 6):
    r.set(x, 1, D - 5, "polished_deepslate")
    r.set(x, 2, D - 5, "polished_deepslate_wall")
    r.set(x, 3, D - 5, "lantern[hanging=false]")

# ---- Fill light ------------------------------------------------------------------------------------------------------
# Invisible light blocks a little over head height, so the gallery is evenly lit like the web room (no dark aisles).
for z in range(3, D - 2, 3):
    for x in (4, 8, 11, 14, 18):
        if r.get(x, 3, z) == "minecraft:air":
            r.set(x, 3, z, "light[level=15]")

r.door("south", at=DOOR_AT, to="hallway", frame="polished_blackstone_bricks")
# The doorway is a recess through the panelling with tall closed doors at the back, so it never opens onto the sky
# outside the room. Stepping into the recess takes you to the Hallway. The recess runs up to y 6 so the plugin's
# "Hallway" label (about 5.3 up, just inside the door) sits on the dark door frame instead of inside the panelling.
r.clear(DOOR_AT - 1, 1, D - 2, DOOR_AT + 1, 6, D - 2)
r.fill(DOOR_AT - 2, 1, D - 2, DOOR_AT - 2, 6, D - 2, "polished_blackstone_bricks")
r.fill(DOOR_AT + 2, 1, D - 2, DOOR_AT + 2, 6, D - 2, "polished_blackstone_bricks")
r.fill(DOOR_AT - 2, 7, D - 2, DOOR_AT + 2, 7, D - 2, "polished_blackstone_bricks")
r.set(DOOR_AT, 7, D - 2, "gold_block")
for x, hinge in ((DOOR_AT - 1, "left"), (DOOR_AT + 1, "right")):
    r.set(x, 1, D - 1, f"iron_door[facing=north,half=lower,hinge={hinge},open=false]")
    r.set(x, 2, D - 1, f"iron_door[facing=north,half=upper,hinge={hinge},open=false]")
r.fill(DOOR_AT, 1, D - 1, DOOR_AT, 2, D - 1, "polished_blackstone_bricks")
r.fill(DOOR_AT - 1, 3, D - 1, DOOR_AT + 1, 4, D - 1, "polished_blackstone_bricks")
r.set(DOOR_AT, 3, D - 1, "gold_block")
for x in (DOOR_AT - 1, DOOR_AT + 1):
    r.set(x, 6, D - 2, "lantern[hanging=true]")      # hanging from the lintel, either side of the door label
r.spawn(DOOR_AT, 1, D - 5, facing="north")
r.save()
