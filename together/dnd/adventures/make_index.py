"""Rebuild index.json, the list behind "Ready-made adventures" on the ACE Tabletop start screen.

    python together/dnd/adventures/make_index.py

Every *.json campaign file in this folder is on the shelf. A file describes itself in a "shelf" block next to its
"campaign" (the Tabletop's import ignores that block, so the file is still a normal campaign file):

    "shelf": {
        "kind": "Murder mystery", "level": "Level 2", "players": "3 to 5 players",
        "length": "One session (about 4 hours)", "blurb": "What it's about, two or three sentences.",
        "preview": "goose-ground"        (optional: the map drawn on its card; default the first one)
    }

Next to <id>.json, <id>-guide.docx (DM guide) and <id>-handouts.docx (player handouts) get a button on the card if
they're there. The adventures' generators live outside this repo, on the PC (see README.md in this folder).
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))


def entry(path):
    """One shelf card's facts, read from a campaign file. None if it isn't an adventure."""
    with open(path, encoding="utf-8") as fh:
        f = json.load(fh)
    if f.get("ace_tabletop") != 1 or not isinstance(f.get("shelf"), dict):
        return None
    camp, shelf = f["campaign"], f["shelf"]
    stem = os.path.splitext(os.path.basename(path))[0]
    order = camp.get("order") or list(camp["scenes"])
    pick = camp["scenes"].get(shelf.get("preview")) or camp["scenes"][order[0]]
    e = {
        "id": stem,
        "name": camp["name"],
        "file": stem + ".json",
        "kind": shelf.get("kind", ""), "level": shelf.get("level", ""), "players": shelf.get("players", ""),
        "length": shelf.get("length", ""), "blurb": shelf.get("blurb", ""),
        "maps": len(camp["scenes"]),
        # The card draws this map's squares (one letter a square, the Tabletop's tile letters), so no picture file is needed.
        "preview": {"cols": pick["cols"], "rows": pick["rows"], "tiles": pick["tiles"]},
        "kb": round(os.path.getsize(path) / 1024),
    }
    for key, suffix in (("guide", "-guide.docx"), ("handouts", "-handouts.docx")):
        if os.path.exists(os.path.join(HERE, stem + suffix)):
            e[key] = stem + suffix
    return e


def main():
    cards = []
    for name in sorted(os.listdir(HERE)):
        if name.endswith(".json") and name != "index.json":
            e = entry(os.path.join(HERE, name))
            if e:
                cards.append(e)
    # Lowest level first, so the easiest place to start is at the front.
    cards.sort(key=lambda e: (e["level"], e["name"]))
    with open(os.path.join(HERE, "index.json"), "w", encoding="utf-8") as fh:
        json.dump({"adventures": cards}, fh, ensure_ascii=False, indent=1)
    print(f"index.json: {len(cards)} adventures: " + ", ".join(e["name"] for e in cards))


if __name__ == "__main__":
    main()
