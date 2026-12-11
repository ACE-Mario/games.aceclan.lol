"""ACE Hangout Arcade, hand-built for the Minecraft Hangout map. python minecraft/rooms/arcade.py

A dark neon games hall, 44 x 52 blocks (the web room is 22 x 26 m). Same plan as the web Arcade:
  west wall   door to the Lounge, the Live now nook (sofa + live room screen) north of it
  north bay   party game cabinets (decoration), claw machines in the NW corner, the main live board above them
  east bay    cards and boards cabinets: Poker Night and Crown Quest are live stations
  south bay   game show cabinets: Clan Trivia, Big Board and Summit are live stations
  middle      a lit dance floor with the DJ booth on its east side
  corners     snack bar (NE), prize counter (SW), armchairs (SE)
Checked Dec 11: the doorway is closed with a dark panel (rooms sit in open void), the floor is at light 8+ everywhere,
station labels float in the gap under each marquee (not over the screens), live cabinets are 9 apart so their labels
don't overlap, and the Snacks / Prizes words sit flat on the wall.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import FACES, Room  # noqa: E402

W, H, D = 44, 12, 52
r = Room("arcade", "Arcade", w=W, h=H, d=D)
CEIL = H - 1

# ---- Shell --------------------------------------------------------------------------------------------------------
# arcade carpet: black with a neon diamond lattice
for x in range(W):
    for z in range(D):
        a, b = (x + z) % 8 == 0, (x - z) % 8 == 0
        r.set(x, 0, z, "cyan_concrete" if a and b else "purple_terracotta" if a or b else "black_concrete")

r.walls("polished_blackstone_bricks", ceiling="black_concrete")
for y in range(2, CEIL):                                   # smooth dark wall face above the brick skirting
    for x in range(1, W - 1):
        r.set(x, y, 0, "black_concrete"); r.set(x, y, D - 1, "black_concrete")
    for z in range(1, D - 1):
        r.set(0, y, z, "black_concrete"); r.set(W - 1, y, z, "black_concrete")
for x in range(W):                                         # neon band all the way round
    r.set(x, 6, 0, "pearlescent_froglight"); r.set(x, 6, D - 1, "pearlescent_froglight")
    r.set(x, CEIL - 1, 0, "purple_concrete"); r.set(x, CEIL - 1, D - 1, "purple_concrete")
for z in range(D):
    r.set(0, 6, z, "pearlescent_froglight"); r.set(W - 1, 6, z, "pearlescent_froglight")
    r.set(0, CEIL - 1, z, "purple_concrete"); r.set(W - 1, CEIL - 1, z, "purple_concrete")
for x in (0, W - 1):                                       # pillars break the walls into bays
    for z in range(0, D, 9):
        r.fill(x, 1, z, x, CEIL - 1, z, "polished_blackstone")
for z in (0, D - 1):
    for x in range(0, W, 9):
        r.fill(x, 1, z, x, CEIL - 1, z, "polished_blackstone")

# ceiling: neon strip lights in rows
for z in range(5, D - 2, 8):
    for x in range(3, W - 3):
        if x % 6 != 0:
            r.set(x, CEIL, z, "pearlescent_froglight" if (z // 8) % 2 else "sea_lantern")

# ---- West door to the Lounge -----------------------------------------------------------------------------------------
DOOR_Z = 26
r.door("west", at=DOOR_Z, to="lounge", frame="polished_blackstone")   # dark lintel: ACE Link writes "Lounge" over it
# The rooms sit in a row with open void between them, so a bare opening would show sky. Walking into the doorway moves
# you before you reach the wall line (ACE Link checks 1.4 blocks out), so the opening is closed with a dark "portal"
# set one block back inside a neon casing: it reads as a doorway, and nobody ever sees out.
r.fill(0, 1, DOOR_Z - 1, 0, 4, DOOR_Z + 1, "black_concrete")
for z in (DOOR_Z - 2, DOOR_Z + 2):                                          # neon posts standing out from the wall
    r.fill(1, 1, z, 1, 4, z, "pearlescent_froglight")
r.fill(1, 0, DOOR_Z - 2, 7, 0, DOOR_Z + 2, "purple_concrete")          # entrance runner
r.fill(1, 0, DOOR_Z - 1, 7, 0, DOOR_Z + 1, "black_concrete")
r.spawn(7, 1, DOOR_Z, facing="east")


# ---- Cabinets -------------------------------------------------------------------------------------------------------
def cabinet(bx, bz, facing, body, glow, game=None, label="", tint="sea_lantern"):
    """A 2 wide, 4 tall arcade cabinet (about 1.9 m, like a real one). (bx, bz) is its back-left column as you face
    it; it looks out `facing`. Front row: a control deck at hand height (a top slab at y 1), the screen recessed behind
    it at eye height (y 2), then open space under the lit marquee (y 3) where ACE Games floats the station's live
    label (it hangs 1.9 blocks over the clicked block). Live ones get a 2 x 1 live screen, and the deck is the block
    people right-click (ACE Link picks the block at floor level under the use point, so the deck sits at y 1)."""
    dx, dz = FACES[facing]
    rx, rz = dz, -dx
    cols = [(bx, bz), (bx + rx, bz + rz)]
    for (x, z) in cols:
        fx, fz = x + dx, z + dz
        r.fill(x, 1, z, x, 2, z, body)                                       # cabinet body (screen hangs on y 2)
        r.set(x, 3, z, glow)                                                 # marquee
        r.set(x, 4, z, "polished_blackstone_slab[type=bottom]")              # top
        r.set(fx, 1, fz, "polished_blackstone_slab[type=top]")               # control deck, hand height
        if not game:
            r.set(x, 2, z, tint)                                             # attract-mode screen, glowing
    for (x, z) in ((bx - rx, bz - rz), (bx + 2 * rx, bz + 2 * rz)):          # side panels in the cabinet's colour
        r.fill(x, 1, z, x, 4, z, body)                                       # (shared, so neighbours alternate)
        r.fill(x + dx, 1, z + dz, x + dx, 2, z + dz, body)
        r.set(x + dx, 3, z + dz, "polished_blackstone_slab[type=bottom]")
    if game:
        fx, fz = bx + dx, bz + dz
        r.screen(fx, 2, fz, facing, w=2, h=1, kind="screen", game=game)
        r.use(fx, 1, fz, game=game, label=label)


BODIES = ["purple_concrete", "magenta_concrete", "blue_concrete", "cyan_concrete", "red_concrete", "lime_concrete"]
GLOWS = ["pearlescent_froglight", "verdant_froglight", "ochre_froglight", "sea_lantern", "shroomlight"]
TINTS = ["sea_lantern", "verdant_froglight", "pearlescent_froglight", "sea_lantern", "ochre_froglight"]     # attract screens

# north bay: party games (decoration), facing south
for i in range(8):
    x = 9 + 3 * i
    cabinet(x, 1, "south", BODIES[i % 6], GLOWS[i % 5], tint=TINTS[i % 5])

# south bay: game shows, facing north (viewer looks south, so the back-left column is the east one)
SOUTH = [None, "summit", None, None, "bigboard", None, None, "trivia"]       # 9 apart, so their floating labels never overlap
SOUTH_LABEL = {"summit": "Play Summit", "bigboard": "Play Big Board", "trivia": "Play Clan Trivia"}
for i, g in enumerate(SOUTH):
    x = 10 + 3 * i
    cabinet(x, D - 2, "north", BODIES[(i + 2) % 6], GLOWS[(i + 1) % 5], game=g, label=SOUTH_LABEL.get(g, ""), tint=TINTS[(i + 2) % 5])

# east bay: cards and boards, facing west (viewer looks east, back-left column is the north one)
EAST = ["poker", None, None, "crown", None, None]                             # 9 apart too
EAST_LABEL = {"poker": "Play Poker Night", "crown": "Play Crown Quest"}
for i, g in enumerate(EAST):
    z = 15 + 3 * i
    cabinet(W - 2, z, "west", BODIES[(i + 4) % 6], GLOWS[(i + 3) % 5], game=g, label=EAST_LABEL.get(g, ""), tint=TINTS[(i + 1) % 5])

# main board above the north bay: who's here and what's live
r.screen(17, 9, 1, facing="south", w=8, h=3, kind="screen")

# ---- Claw machines (NW corner) ---------------------------------------------------------------------------------------
for x0, colour, prize in ((1, "red_concrete", "pink_wool"), (4, "yellow_concrete", "light_blue_wool")):
    r.fill(x0, 1, 1, x0 + 2, 1, 3, colour)                                    # base
    r.box(x0, 2, 1, x0 + 2, 3, 3, "glass", hollow=True)                       # glass box
    r.set(x0 + 1, 2, 2, prize)                                                # prize pile inside
    r.set(x0 + 1, 3, 2, "lightning_rod[facing=down]")                          # the claw
    r.fill(x0, 4, 1, x0 + 2, 4, 3, colour)                                    # lid
    r.set(x0 + 1, 4, 3, "ochre_froglight")                                    # sign light
for x0 in (1, 4):
    r.set(x0 + 1, 1, 4, "stone_button[face=floor,facing=south]")              # start button in front

# ---- Live now nook (west wall, north of the door) --------------------------------------------------------------------
for z in range(11, 17):
    r.set(1, 1, z, "crimson_stairs[facing=west]")
    r.seat(1, 1, z, "east")
r.set(1, 1, 10, "crimson_trapdoor[facing=north,open=true,half=bottom]")
r.set(1, 1, 17, "crimson_trapdoor[facing=south,open=true,half=bottom]")
r.fill(3, 1, 12, 4, 1, 15, "dark_oak_slab[type=top]")                         # coffee table
r.set(3, 2, 12, "potted_red_tulip")
r.fill(2, 0, 10, 6, 0, 17, "purple_concrete")                                 # rug edge
r.fill(3, 0, 11, 5, 0, 16, "magenta_concrete")
r.screen(1, 6, 16, facing="east", w=6, h=3, kind="screen")                  # live room board, clear of seated heads
r.set(2, CEIL - 1, 13, "lantern[hanging=true]")
r.set(2, CEIL - 1, 15, "lantern[hanging=true]")

# ---- Dance floor + DJ booth (middle) ---------------------------------------------------------------------------------
LIGHTS = ["pearlescent_froglight", "verdant_froglight", "ochre_froglight", "sea_lantern"]
for x in range(14, 28):
    for z in range(19, 33):
        if x in (14, 27) or z in (19, 32):
            r.set(x, 0, z, "polished_blackstone")
        else:
            r.set(x, 0, z, LIGHTS[((x // 2) + (z // 2)) % 4] if (x // 2 + z // 2) % 2 == 0 else "black_concrete")
for x in range(15, 27, 3):                                                    # end rod light bars over the floor
    for z in (20, 31):
        r.set(x, CEIL - 1, z, "end_rod[facing=down]")
for z in range(21, 31, 3):
    r.set(15, CEIL - 1, z, "end_rod[facing=down]"); r.set(26, CEIL - 1, z, "end_rod[facing=down]")

# DJ booth on the east side of the floor, facing west
r.fill(29, 1, 22, 33, 1, 29, "polished_blackstone")                         # raised stage
r.fill(29, 2, 23, 29, 2, 28, "polished_blackstone_bricks")                   # desk
for z in range(23, 29):
    r.set(29, 1, z, "pearlescent_froglight" if z % 2 else "purple_concrete")  # lit desk skirting
r.set(29, 3, 24, "black_carpet"); r.set(29, 3, 27, "black_carpet")          # decks
r.set(29, 3, 25, "light_gray_carpet"); r.set(29, 3, 26, "light_gray_carpet")  # mixer
r.set(29, 1, 22, "polished_blackstone_stairs[facing=east]")                  # steps up at each end
r.set(29, 1, 29, "polished_blackstone_stairs[facing=east]")
for z in (22, 29):                                                            # speaker stacks behind
    r.fill(33, 2, z, 33, 4, z, "note_block")
    r.set(33, 5, z, "black_concrete")
    r.set(33, 6, z, "verdant_froglight")
r.fill(33, 2, 23, 33, 6, 28, "black_concrete")                               # back wall of the booth
r.fill(33, 7, 23, 33, 7, 28, "pearlescent_froglight")
for z in range(23, 29):
    r.set(33, 3 + (z % 3), z, "pearlescent_froglight")                         # neon zigzag behind the DJ

# ---- Snack bar (NE corner) -------------------------------------------------------------------------------------------
r.fill(34, 0, 1, 42, 0, 9, "spruce_planks")
r.fill(35, 1, 8, 42, 1, 8, "stripped_dark_oak_log[axis=x]")                  # counter
r.fill(35, 2, 8, 42, 2, 8, "smooth_quartz_slab[type=bottom]")
r.fill(35, 1, 5, 35, 1, 7, "stripped_dark_oak_log[axis=z]")
r.fill(35, 2, 5, 35, 2, 7, "smooth_quartz_slab[type=bottom]")
for x in range(36, 43, 2):                                                    # stools, right up at the counter
    r.set(x, 1, 9, "dark_oak_fence")
    r.set(x, 2, 9, "red_carpet")
    r.seat(x, 2, 9, "north")
r.set(37, 3, 8, "cake"); r.set(40, 3, 8, "red_candle[candles=3,lit=true]")
r.fill(36, 1, 1, 42, 1, 1, "spruce_planks")                                  # back counter
r.fill(36, 2, 1, 42, 2, 1, "spruce_slab[type=bottom]")
r.fill(41, 1, 1, 42, 3, 1, "red_concrete"); r.fill(41, 2, 1, 42, 2, 1, "sea_lantern")   # soda machine
r.fill(36, 4, 1, 39, 4, 1, "spruce_slab[type=top]")                           # shelf of treats
for x, b in zip(range(36, 40), ("cake", "honey_block", "melon", "pumpkin")):
    r.set(x, 5, 1, b)
r.text(38, 7, 0, "Snacks", facing="south", size=0.8, colour="#ffd36e")   # flat on the wall
for x in (37, 40):
    r.set(x, CEIL - 1, 7, "lantern[hanging=true]")

# ---- Prize counter (SW corner) ---------------------------------------------------------------------------------------
r.fill(1, 0, 42, 7, 0, 49, "spruce_planks")
r.fill(1, 1, 43, 7, 1, 43, "white_concrete")                                  # display counter
r.fill(1, 2, 43, 7, 2, 43, "glass")
r.set(2, 3, 43, "amethyst_cluster[facing=up]"); r.set(5, 3, 43, "amethyst_cluster[facing=up]")
TOYS = ["pink_wool", "yellow_wool", "light_blue_wool", "lime_wool", "orange_wool", "magenta_wool", "white_wool"]
for x in range(1, 8):                                                         # prize shelves on the back walls
    r.set(x, 1, 49, "spruce_planks")
    r.set(x, 2, 49, TOYS[x % 7]); r.set(x, 3, 49, "spruce_slab[type=top]")
    r.set(x, 4, 49, TOYS[(x + 3) % 7]); r.set(x, 5, 49, "spruce_slab[type=top]")
r.fill(7, 1, 44, 7, 1, 46, "white_concrete")                                  # counter turns the corner
r.fill(7, 2, 44, 7, 2, 46, "glass")
r.set(7, 1, 47, "spruce_fence_gate[facing=east]")                             # staff gate
r.text(4, 7, D - 1, "Prizes", facing="north", size=0.8, colour="#ffd36e")
r.set(4, CEIL - 1, 46, "lantern[hanging=true]")

# ---- Armchairs (SE corner) -------------------------------------------------------------------------------------------
r.fill(35, 0, 41, 42, 0, 48, "purple_concrete")                              # rug
r.fill(36, 0, 42, 41, 0, 47, "magenta_concrete")
for (x, z, f) in ((37, 43, "south"), (40, 43, "south"), (37, 47, "north"), (40, 47, "north")):
    back = {"north": "south", "south": "north"}[f]
    r.set(x, 1, z, f"crimson_stairs[facing={back}]")
    r.set(x - 1, 1, z, "crimson_trapdoor[facing=west,open=true,half=bottom]")
    r.set(x + 1, 1, z, "crimson_trapdoor[facing=east,open=true,half=bottom]")
    r.seat(x, 1, z, f)
r.fill(37, 1, 45, 40, 1, 45, "dark_oak_slab[type=top]")                      # coffee table
r.set(38, 2, 45, "potted_blue_orchid")
r.set(42, 1, 49, "potted_bamboo"); r.set(35, 1, 49, "potted_bamboo")
r.set(38, CEIL - 1, 45, "lantern[hanging=true]")

# ---- Neon signs on the bare upper walls: a little lit diamond or plus in each bay between the pillars -------------------
ICONS = [[".o.", "o#o", ".o."], [".o.", "ooo", ".o."]]            # diamond (dark centre) and plus, 3 x 3
NEON = ["pearlescent_froglight", "verdant_froglight", "ochre_froglight", "sea_lantern"]
board = range(15, 27)                                                # the main board's frames hang on this stretch
for k, c in enumerate(range(4, max(W, D), 9)):
    for wall in ("north", "south", "east", "west"):
        if c > (W if wall in ("north", "south") else D) - 4 or (wall == "north" and c in board):
            continue
        if wall in ("north", "south") and any(abs(t["x"] - c) < 4 and t["nz"] == (1 if wall == "north" else -1) for t in r.texts):
            continue                                                 # leave the Snacks / Prizes words on plain wall
        glow = NEON[(k + ("north", "south", "east", "west").index(wall)) % 4]
        icon = ICONS[(k + len(wall)) % 2]
        for j, row in enumerate(icon):
            for i, ch in enumerate(row):
                if ch == ".":
                    continue
                b = glow if ch == "o" else "black_concrete"
                y, t = 9 - j, c - 1 + i
                if wall == "north":
                    r.set(t, y, 0, b)
                elif wall == "south":
                    r.set(t, y, D - 1, b)
                elif wall == "east":
                    r.set(W - 1, y, t, b)
                else:
                    r.set(0, y, t, b)

# ---- Light ------------------------------------------------------------------------------------------------------------
# A dark neon hall, but never dim where people walk: hidden light blocks just over head height (none in screen spots),
# so the floor is at light 8 or more everywhere (10-11 on average).
frames = {(s["x"] + s["rx"] * i, s["y"] - j, s["z"] + s["rz"] * i) for s in r.screens for i in range(s["w"]) for j in range(s["h"])}
for x in range(2, W - 1, 4):
    for z in range(2, D - 1, 4):
        if r.get(x, 4, z) == "minecraft:air" and (x, 4, z) not in frames:
            r.set(x, 4, z, "light[level=15]")

r.save()
