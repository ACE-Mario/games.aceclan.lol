"""The Hallway, hand-built for the Minecraft Hangout map (see SPEC.md). python minecraft/rooms/hallway.py

A long hotel-style corridor: dark oak wainscot under pale calcite walls, a red runner with gold edges, a coffered dark
oak ceiling with chandeliers. Five pairs of doors (the web Hallway's order, south to north), a lounge arch at the south
end and a cinema foyer with a marquee and a live "who's here" board at the north end.
"""
from lib import Room

W, H, D = 17, 11, 85
MID = W // 2                                   # x = 8, the corridor's centre line
r = Room("hallway", "Hallway", w=W, h=H, d=D)

# Door pairs, south to north (west, east), like the web Hallway.
PAIRS = [(72, "tabletop", "studio"), (59, "maproom", "dubbooth"), (46, "history", "dungeon"),
         (33, "townsquare", "chessroom"), (20, "cardroom", "mcworld")]
DOOR_Z = [z for z, _, _ in PAIRS]
PILLARS = [(a + b) // 2 for a, b in zip(DOOR_Z, DOOR_Z[1:])]          # 65, 52, 39, 26: between door pairs


def near_door(z, pad=2):
    return any(abs(z - dz) <= pad for dz in DOOR_Z)


# ---- Shell -------------------------------------------------------------------------------------------------------------
r.floor("dark_oak_planks")
r.walls("calcite", ceiling="dark_oak_planks")
for z in range(D):                                  # a polished stone band round the floor edge
    r.set(1, 0, z, "polished_deepslate"); r.set(W - 2, 0, z, "polished_deepslate")
for x in range(W):
    r.set(x, 0, 1, "polished_deepslate"); r.set(x, 0, D - 2, "polished_deepslate")

# Wall layers, all four walls: deepslate skirting, dark oak wainscot, calcite above, a dark oak cornice line.
def wall_cells():
    for z in range(D):
        yield 0, z; yield W - 1, z
    for x in range(1, W - 1):
        yield x, 0; yield x, D - 1


for x, z in wall_cells():
    r.set(x, 1, z, "polished_deepslate")
    r.set(x, 2, z, "dark_oak_planks"); r.set(x, 3, z, "dark_oak_planks")
    r.set(x, 4, z, "stripped_dark_oak_wood")
    r.set(x, 8, z, "dark_oak_planks"); r.set(x, 9, z, "dark_oak_planks")

# Chair rail along the side walls (a closed top trapdoor reads as a thin moulding), and a cornice of upside-down stairs.
for z in range(2, D - 2):
    if not near_door(z):
        r.set(1, 4, z, "dark_oak_trapdoor[facing=east,half=bottom,open=false]")
        r.set(W - 2, 4, z, "dark_oak_trapdoor[facing=west,half=bottom,open=false]")
    r.set(1, 9, z, "dark_oak_stairs[facing=west,half=top]")
    r.set(W - 2, 9, z, "dark_oak_stairs[facing=east,half=top]")
for x in range(1, W - 1):
    r.set(x, 9, 1, "dark_oak_stairs[facing=north,half=top]")
    r.set(x, 9, D - 2, "dark_oak_stairs[facing=south,half=top]")

# Coffered ceiling: spruce panels between dark oak, with a log beam across at each pillar.
for z in range(2, D - 2):
    for x in range(3, W - 3):
        r.set(x, 10, z, "spruce_planks")
for z in PILLARS + [15, 77]:
    for zz in (z, z + 1) if z in PILLARS else (z,):
        for x in range(2, W - 2):
            r.set(x, 9, zz, "stripped_dark_oak_log[axis=x]")

# ---- Runner carpet ------------------------------------------------------------------------------------------------------
for z in range(2, 78):
    for x in range(MID - 3, MID + 4):
        r.set(x, 1, z, "yellow_carpet" if x in (MID - 3, MID + 3) else "red_carpet")
for z in range(78, D - 1):                            # the entrance from the Lounge: a stone floor with an inlay
    for x in range(1, W - 1):
        r.set(x, 0, z, "polished_deepslate")
for z in range(79, 83):
    for x in range(MID - 2, MID + 3):
        r.set(x, 0, z, "deepslate_tiles" if x in (MID - 2, MID + 2) or z in (79, 82) else "chiseled_deepslate")

# ---- Pillars between door pairs ---------------------------------------------------------------------------------------
for zp in PILLARS:
    for z in (zp, zp + 1):
        for x, out in ((0, 1), (W - 1, W - 2)):
            r.set(x, 1, z, "polished_deepslate")
            for y in range(2, 8):
                r.set(x, y, z, "stripped_dark_oak_log[axis=y]")
            r.set(out, 1, z, "polished_deepslate")
            for y in range(2, 8):
                r.set(out, y, z, "stripped_dark_oak_log[axis=y]")
            r.set(out, 8, z, "chiseled_deepslate")
    # a wall lamp on each pillar face: a fence bracket with a lantern under it
    for x, b in ((2, 2), (W - 3, W - 3)):
        for z in (zp, zp + 1):
            r.set(b, 7, z, "dark_oak_fence")
            r.set(b, 6, z, "lantern[hanging=true]")

# ---- Doors --------------------------------------------------------------------------------------------------------------
def casing(wall, zd, post="stripped_dark_oak_log[axis=y]", hood="dark_oak_slab[type=top]", sill="polished_deepslate"):
    """A door casing: posts standing out from the wall either side up to door height, and a hood over the doorway at
    y = 6. The plugin floats the door's name under the hood (about 5.3 to 5.7 blocks up, just inside the door), so
    nothing stands out from the wall between y = 5 and the hood: the name reads from down the corridor, not only from
    right in front of the door."""
    x = 1 if wall == "west" else W - 2
    for z in (zd - 2, zd + 2):
        r.set(x, 1, z, sill)
        for y in range(2, 5):
            r.set(x, y, z, post)
    for z in range(zd - 2, zd + 3):
        r.set(x, 6, z, hood)
    for z in range(zd - 1, zd + 2):                    # threshold inside the opening
        r.set(0 if wall == "west" else W - 1, 0, z, "polished_deepslate")
        r.set(0 if wall == "west" else W - 1, 1, z, "black_carpet")


for zd, west, east in PAIRS:
    r.door("west", at=zd, to=west, frame="dark_oak_planks")
    r.door("east", at=zd, to=east, frame="dark_oak_planks")
    casing("west", zd)
    if east == "mcworld":                              # the way out to the real Minecraft world: mossy, grassy, green
        casing("east", zd, post="mossy_stone_bricks", hood="mossy_cobblestone_slab[type=top]", sill="mossy_cobblestone")
        for z in range(zd - 2, zd + 3):                 # moss growing over the hood
            r.set(W - 2, 7, z, "moss_carpet")
        for y in range(1, 6):                           # the frame round the opening goes mossy too
            for z in (zd - 2, zd + 2):
                r.set(W - 1, y, z, "mossy_stone_bricks")
        for z in range(zd - 1, zd + 2):
            r.set(W - 1, 5, z, "mossy_stone_bricks")
        r.set(W - 3, 1, zd - 3, "potted_fern"); r.set(W - 3, 1, zd + 3, "potted_fern")
    else:
        casing("east", zd)
    # a chandelier over the runner between each pair
    r.set(MID, 9, zd, "iron_chain[axis=y]")
    for x, z in ((MID, zd), (MID - 1, zd), (MID + 1, zd), (MID, zd - 1), (MID, zd + 1)):
        r.set(x, 8, z, "dark_oak_fence")
    for x, z in ((MID - 1, zd), (MID + 1, zd), (MID, zd - 1), (MID, zd + 1)):
        r.set(x, 7, z, "lantern[hanging=true]")
    r.set(MID, 7, zd, "lantern[hanging=true]")        # (a candle here would float under the hub)

# ---- Bays between door pairs: a bench on one side, a side table on the other (alternating) -----------------------------
def bench(x, z1, z2, back):
    for z in range(z1, z2 + 1):
        r.set(x, 1, z, f"dark_oak_stairs[facing={back},half=bottom]")
    r.set(x, 1, z1 - 1, "dark_oak_trapdoor[facing=north,half=bottom,open=true]")
    r.set(x, 1, z2 + 1, "dark_oak_trapdoor[facing=south,half=bottom,open=true]")


def side_table(x, z1, z2):
    for z in range(z1, z2 + 1):
        r.set(x, 1, z, "stripped_dark_oak_wood")
        r.set(x, 2, z, "dark_oak_trapdoor[facing=north,half=bottom,open=false]")
    r.set(x, 2, z1, "potted_azalea_bush")
    r.set(x, 2, (z1 + z2) // 2, "candle[candles=3,lit=true]")
    r.set(x, 2, z2, "potted_flowering_azalea_bush")


for i, zp in enumerate(PILLARS):
    south = (zp + 2, zp + 4)                          # cells between the pillar and the next casing to the south
    north = (zp - 3, zp - 1)
    for j, (z1, z2) in enumerate((north, south)):
        if (i + j) % 2 == 0:
            bench(1, z1 + 1, z2 - 1, "west"); side_table(W - 2, z1, z2)
        else:
            side_table(1, z1, z2); bench(W - 2, z1 + 1, z2 - 1, "east")

# ---- South end: the arch from the Lounge -----------------------------------------------------------------------------
r.door("south", at=MID, to="lounge", frame="stripped_dark_oak_wood")
for x in (MID - 3, MID + 3):                          # a grand arch two blocks in front of the lounge door
    for y in range(1, 8):
        r.set(x, y, 78, "polished_deepslate" if y == 1 else "stripped_dark_oak_log[axis=y]")
for x in range(MID - 3, MID + 4):
    r.set(x, 8, 78, "dark_oak_planks")
r.set(MID - 2, 7, 78, "dark_oak_stairs[facing=east,half=top]")
r.set(MID + 2, 7, 78, "dark_oak_stairs[facing=west,half=top]")
for x in (2, W - 3):                                  # big plants in the corners
    r.set(x, 1, 82, "potted_flowering_azalea_bush")
    r.set(x, 1, 80, "potted_bamboo")
for x in (1, W - 2):
    for z in (80, 81, 82):
        r.set(x, 0, z, "polished_deepslate")
for x, b in ((2, 2), (W - 3, W - 3)):                 # wall lamps by the entrance
    r.set(b, 7, 82, "dark_oak_fence"); r.set(b, 6, 82, "lantern[hanging=true]")

# ---- North end: the cinema foyer ---------------------------------------------------------------------------------------
r.door("north", at=MID, to="cinema", frame="polished_blackstone_bricks")
for x in range(MID - 4, MID + 5):                     # marquee: a dark board with warm bulbs, above the label space
    r.set(x, 7, 0, "polished_blackstone")
    r.set(x, 8, 0, "polished_blackstone")
    r.set(x, 7, 1, "shroomlight" if (x - MID) % 2 == 0 else "polished_blackstone_slab[type=top]")
for y in range(1, 7):                                 # blackstone posts framing the cinema doors
    for x in (MID - 4, MID + 4):
        r.set(x, y, 1, "polished_blackstone_bricks")
for z in range(2, 15):                                # the runner turns black-and-gold in the foyer
    for x in range(MID - 3, MID + 4):
        r.set(x, 1, z, "yellow_carpet" if x in (MID - 3, MID + 3) else "black_carpet")
# velvet-rope posts leading to the cinema door
for z in (4, 7, 10):
    for x in (MID - 4, MID + 4):
        r.set(x, 1, z, "polished_blackstone_wall")
        r.set(x, 2, z, "light_weighted_pressure_plate")
for x in (MID - 4, MID + 4):                           # the rope between the posts
    for z in (5, 6, 8, 9):
        r.set(x, 1, z, "iron_chain[axis=z]")
# the main board: who's in the Hallway right now and the live tables (west wall), with a dark oak bezel. It hangs low
# enough (y = 4 to 5) to read standing at the rope line instead of craning up at it.
r.clear(1, 3, 6, 1, 6, 11)
for z in range(6, 12):
    r.set(1, 6, z, "dark_oak_planks"); r.set(1, 3, z, "dark_oak_planks")
for y in range(3, 7):
    r.set(1, y, 6, "dark_oak_planks"); r.set(1, y, 11, "dark_oak_planks")
r.screen(1, 5, 10, facing="east", w=4, h=2, kind="screen")
for z in (6, 11):
    r.set(2, 8, z, "dark_oak_fence"); r.set(2, 7, z, "lantern[hanging=true]")
# a seating nook opposite: two benches facing each other across a little table with plants
bench(W - 2, 5, 6, "east")
side_table(W - 2, 8, 8)
bench(W - 2, 10, 11, "east")
for x in (2, W - 3):
    r.set(x, 1, 13, "potted_flowering_azalea_bush")
# the arch into the foyer
for x in (2, W - 3):
    for y in range(1, 8):
        r.set(x, y, 15, "polished_deepslate" if y == 1 else "stripped_dark_oak_log[axis=y]")
r.set(3, 8, 15, "dark_oak_stairs[facing=east,half=top]"); r.set(W - 4, 8, 15, "dark_oak_stairs[facing=west,half=top]")
r.set(MID, 9, 8, "iron_chain[axis=y]")
for x, z in ((MID, 8), (MID - 1, 8), (MID + 1, 8), (MID, 7), (MID, 9)):
    r.set(x, 8, z, "dark_oak_fence")
for x, z in ((MID - 1, 8), (MID + 1, 8), (MID, 7), (MID, 9)):
    r.set(x, 7, z, "lantern[hanging=true]")

# ---- Soft fill light (invisible light blocks) ----------------------------------------------------------------------
# The lanterns hang 6 to 7 blocks up, so on their own the floor only gets light level 5 to 8 (dusk). Light blocks at
# head height along the runner and over the bays bring the floor up to about 9 to 12, like a lit hotel corridor.
for z in range(3, D - 3, 4):
    for x in (3, W - 4):
        if r.get(x, 8, z) == "minecraft:air":
            r.set(x, 8, z, "light[level=12]")
for z in range(4, D - 2, 6):
    if r.get(MID, 4, z) == "minecraft:air":
        r.set(MID, 4, z, "light[level=15]")
    for x in (3, W - 4):
        zz = z + 3
        if zz < D - 2 and r.get(x, 3, zz) == "minecraft:air":
            r.set(x, 3, zz, "light[level=13]")

r.spawn(MID, 1, 79, facing="north")
r.save()
