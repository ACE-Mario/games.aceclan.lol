"""A small example room (not part of the map): shows every part of lib.py. python minecraft/rooms/_example.py"""
from lib import Room

r = Room("_example", "Example", w=20, h=9, d=16)
r.floor("dark_oak_planks")
r.walls("stone_bricks", ceiling="spruce_planks")
r.fill(1, 1, 1, 18, 1, 1, "red_carpet")                 # a rug along the north wall
r.door("south", at=10, to="hallway", frame="polished_blackstone")
r.door("east", at=8, to="lounge")
r.fill(8, 1, 5, 11, 1, 7, "green_terracotta")           # a table top on legs
r.fill(8, 0, 5, 11, 0, 7, "dark_oak_planks")
r.use(9, 1, 6, game="poker")                            # click the table: poker
r.screen(8, 5, 1, facing="south", w=4, h=2, kind="screen", game="poker")   # live screen on the north wall
for x in range(3, 18, 5):
    r.set(x, 7, 8, "lantern[hanging=true]")
r.text(15, 3, 1, "Example room", facing="south", size=0.8)
r.spawn(10, 1, 12, facing="north")
r.save()
