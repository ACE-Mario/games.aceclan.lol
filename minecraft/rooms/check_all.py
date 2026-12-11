"""Check every built room file (minecraft/rooms/<id>.json) against Minecraft 26.x block names: python check_all.py"""
import glob
import json
import os
import sys

from blocks import fix

HERE = os.path.dirname(os.path.abspath(__file__))
bad = 0
for path in sorted(glob.glob(os.path.join(HERE, "*.json"))):
    if os.path.basename(path).startswith(("_", "blocks")):
        continue
    with open(path, encoding="utf-8") as f:
        room = json.load(f)
    for state in room.get("palette", []):
        try:
            _, note = fix(state)
            if note:
                print(f"{room['id']}: {state}: {note} (the server fixes this one when it pastes)")
        except ValueError as e:
            bad += 1
            print(f"{room['id']}: {state}: {e}")
print("all room blocks are OK" if not bad else f"{bad} blocks would paste as white concrete")
sys.exit(1 if bad else 0)
