"""Check ACE Dub Off's original scenes (party/dub/scenes.json) before they reach a game.

    python -I party/dub/tools/check_scenes.py

Each scene needs a unique id, a background engine.js can draw, 2-3 characters with known shapes and hats, and lines
that are in time order, don't overlap (at least 0.3 s apart, so whole-scene takes can be cut into lines),
fit inside the scene, use a known tone, and belong to someone in the cast. Beats and sound effects must name things
engine.js knows. Exits with 1 and a list of problems if anything is wrong.
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DUB = os.path.dirname(HERE)

# What engine.js can draw and play: read from the code itself, so a new background or sound counts straight away.
ENGINE = open(os.path.join(DUB, "engine.js"), encoding="utf-8").read()


def block(name):
    """The keys of one `const NAME = { key(...) {...}, ... }` table in engine.js (BG, SFX, TONES)."""
    m = re.search(r"const " + name + r" = \{(.*?)\n  \};", ENGINE, re.S)
    return set(re.findall(r"^\s{4}([a-z]+)[(:]", m.group(1), re.M)) if m else set()


BGS = block("BG")
SFX = block("SFX")
TONES = block("TONES")
HATS = set(re.findall(r'case "([a-z]+)":', ENGINE)) | {"none"}
SHAPES = {"blob", "box", "tall", "bird"}
BEATS = {"jump", "shake", "lean", "exit", "enter", "flash", "zoom", "unzoom", "spot", "fall", "goose", "cat", "frog"}
MOODS = {"happy", "calm", "angry", "scared", "surprised", "sad", "evil"}


def main():
    with open(os.path.join(DUB, "scenes.json"), encoding="utf-8") as f:
        scenes = json.load(f)["scenes"]
    bad, seen = [], set()
    for sc in scenes:
        sid = sc.get("id", "?")
        say = lambda msg: bad.append(f"{sid}: {msg}")
        if sid in seen:
            say("id used twice")
        seen.add(sid)
        for key in ("title", "blurb", "bg", "dur", "cast", "lines"):
            if key not in sc:
                say(f"missing {key}")
        if sc.get("bg") not in BGS:
            say(f"unknown background {sc.get('bg')!r}")
        cast = {c.get("id"): c for c in sc.get("cast", [])}
        if not 2 <= len(cast) <= 3:
            say(f"{len(cast)} characters (2 or 3 fit the screen)")
        for c in cast.values():
            if c.get("shape") not in SHAPES:
                say(f"{c.get('name')}: unknown shape {c.get('shape')!r}")
            if c.get("hat", "none") not in HATS:
                say(f"{c.get('name')}: unknown hat {c.get('hat')!r}")
            if not re.fullmatch(r"#[0-9a-f]{6}", str(c.get("color", ""))):
                say(f"{c.get('name')}: colour should be #rrggbb")
        lines = sc.get("lines", [])
        if not 1 <= len(lines) <= 6:
            say(f"{len(lines)} lines")
        for k, ln in enumerate(lines):
            if ln.get("who") not in cast:
                say(f"line {k + 1}: {ln.get('who')!r} isn't in the cast")
            if ln.get("tone") not in TONES:
                say(f"line {k + 1}: unknown tone {ln.get('tone')!r}")
            if ln.get("mood") not in MOODS:
                say(f"line {k + 1}: unknown mood {ln.get('mood')!r}")
            if not 0.8 <= float(ln.get("d", 0)) <= 6:
                say(f"line {k + 1}: {ln.get('d')} s long")
            if not str(ln.get("text", "")).strip():
                say(f"line {k + 1}: no words")
            if k and ln["t"] < lines[k - 1]["t"] + lines[k - 1]["d"] + 0.3:
                say(f"line {k + 1} starts less than 0.3 s after line {k} ends")
        if lines and lines[-1]["t"] + lines[-1]["d"] > float(sc.get("dur", 0)):
            say("the last line runs past the end of the scene")
        for b in sc.get("beats", []):
            if b.get("do") not in BEATS:
                say(f"unknown beat {b.get('do')!r}")
            if "who" in b and b["who"] not in cast:
                say(f"beat {b.get('do')} for {b['who']!r}, who isn't in the cast")
        for x in sc.get("sfx", []):
            if x.get("s") not in SFX:
                say(f"unknown sound {x.get('s')!r}")
    if not BGS or not SFX or not TONES:
        bad.append("couldn't read the BG / SFX / TONES tables from engine.js (renamed?)")
    if bad:
        print("\n".join(bad))
        sys.exit(1)
    print(f"{len(scenes)} Dub Off scenes OK ({len(BGS)} backgrounds, {len(SFX)} sounds, {len(TONES)} tones)")


if __name__ == "__main__":
    main()
