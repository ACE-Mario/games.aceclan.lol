"""ACE Bomb Squad: a talk-it-through co-op defusal game for live rooms.

Each round one player is the Defuser: they see the bomb (a casing with a timer and a set of
modules) but not the rules. Everyone else is an Expert: they see the field manual but not the
bomb. The group talks it through on Discord before the clock runs out. A wrong move is a strike
(and knocks time off the clock); too many strikes and it goes bang. The Defuser role moves round
the table every bomb.

Every game prints a fresh edition of the manual: the rule lists, tables, charts and codes are all
drawn at random from the game's seed, so nobody can learn the answers by heart. The rules are
generated and checked here; the page only draws what it's sent. The Defuser's view never carries
the answers or the manual, and the Experts' view never carries the bomb.

Modules: Cables, Runes, Word Lock, Switches, Radio, Valve, Star Chart, Math Lock, Patch Panel, Fuse Box, Dial Lock,
Gear Train, Cipher Wheel, plus the needy Pressure Vent on Hard and Expert, which wakes up now and then and must be answered.

Dec 29 deep pass added:
- "Split the manual": each Expert holds only some pages (dealt fresh every bomb), so with 3+ players everyone has a
  job and the Defuser has to find who holds the page they need. The casing page is always shared.
- The Experts' notepad: one shared set of casing notes (stamp, cells, stickers, antenna, colour). Every "if ..."
  line in the manual that depends on the casing shows whether the notes say yes or no. Notes come only from what the
  Experts typed, so a wrong note gives a wrong tick (the game never peeks at the bomb for them).
- "Defuser is here": the last module the Defuser touched lights up its manual tab for the Experts.
- A debrief: how long each module took and how many strikes it cost, kept in the history for the end screen.
- Squad records: the best defuse times for each level, kept on the PC in server/saved/bomb_records.json.
"""
import json
import os
import random
import string
import threading
import time
from collections import Counter

from .base import SeatedGame

# ---- Settings --------------------------------------------------------------------------------
LEVELS = {
    #            modules, seconds, strikes allowed, vent, module pool (None = all)
    "training": (3, 300, 3, False, ["cables", "word", "stars", "switches", "runes"]),
    "standard": (5, 300, 3, False, None),
    "hard":     (7, 360, 3, True, None),
    "expert":   (9, 420, 2, True, None),
}
LEVEL_NAMES = {"training": "Training", "standard": "Standard", "hard": "Hard", "expert": "Expert"}
MODULES = ["cables", "runes", "word", "switches", "radio", "valve", "stars", "math", "patch", "fuses", "dial",
           "gears", "cipher"]
MODULE_NAMES = {
    "cables": "Cables", "runes": "Runes", "word": "Word Lock", "switches": "Switches", "radio": "Radio",
    "valve": "Valve", "stars": "Star Chart", "math": "Math Lock", "patch": "Patch Panel", "vent": "Pressure Vent",
    "fuses": "Fuse Box", "dial": "Dial Lock", "gears": "Gear Train", "cipher": "Cipher Wheel",
}
STRIKE_PENALTY = 15          # seconds knocked off the clock by each strike
BRIEF_SECONDS = 5            # "bomb incoming" countdown before the clock starts
RESULT_SECONDS = 25          # the results card stays up this long, then the next bomb comes in
VENT_FIRST = (35, 55)        # seconds into the bomb before the vent first wakes
VENT_GAP = (30, 50)          # seconds between vent alarms
VENT_WINDOW = 30             # seconds to answer a vent alarm
TOUCH_SECONDS = 25           # how long the "Defuser is here" light stays on a manual tab after the last touch
RECORD_KEEP = 5              # best defuses kept per level

# Squad records live on the PC next to the other saved game data (an env var lets tests use a throwaway file).
SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RECORDS = os.environ.get("ACE_BOMB_RECORDS") or os.path.join(SITE, "server", "saved", "bomb_records.json")
_rec_lock = threading.Lock()

# ---- Words and pictures shared with the page ---------------------------------------------------
CABLE_COLOURS = ["red", "blue", "yellow", "white", "black"]
STICKER_COLOURS = ["red", "blue", "green", "yellow"]
CASINGS = ["steel", "olive", "navy", "orange"]
LAMP_COLOURS = ["red", "blue", "green", "yellow"]
JACK_COLOURS = ["red", "blue", "green", "yellow", "purple", "orange"]
JACK_LETTERS = list("ABCDEFGH")
MATH_SYMBOLS = ["triangle", "circle", "square", "diamond", "club"]
MATH_SHOW = {"triangle": "▲", "circle": "●", "square": "■", "diamond": "◆", "club": "♣"}
FUSE_AMPS = [5, 10, 15, 20, 25, 30]
FUSE_COUNT = 6
DIAL_SIZE = 40              # the Dial Lock's numbers go 0 to 39
DIAL_LETTERS = "ABDEFGHKLMNPRSTVWXZ"
RUNE_COUNT = 24              # the page draws rune pictures 0-23 (bomb/bomb.js RUNES)
WAVE_SHAPES = ["sine", "square", "saw", "triangle"]
STAR_SIZE = 6
VOWELS = set("AEIOU")
STAMP_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXZ"         # no I/O/Y, so nobody mixes them up with 1/0
# Word Lock words: lots of sound-alikes, so the Defuser has to spell them out.
WORDS = ["THERE", "THEIR", "THEYRE", "RIGHT", "WRITE", "RITE", "KNIGHT", "NIGHT", "FLOUR", "FLOWER",
         "WAIT", "WEIGHT", "FOUR", "FOR", "FORE", "TWO", "TOO", "READ", "RED", "REED", "HEAR", "HERE",
         "SEA", "SEE", "WON", "ONE", "NO", "KNOW", "ATE", "EIGHT", "BLUE", "BLEW"]
ORD = ["first", "second", "third", "fourth", "fifth", "sixth"]
# Gear Train: the tooth counts a gear can have, and the last-gear speeds the manual can ask for. Every speed in
# GEAR_TARGETS has several (motor speed, first teeth, last teeth) answers, so bombs vary (checked in tools/check.py).
GEAR_TEETH = [8, 10, 12, 15, 16, 20, 24, 30]
GEAR_TARGETS = [2, 3, 4, 5, 6, 8]
GEAR_SPEEDS = range(1, 10)  # the motor's speed lever goes 1 to 9
# Cipher Wheel: the plain 3-letter words a coded word can turn out to be (the manual lists them all, so the
# Experts can tell when their sums have gone wrong).
CIPHER_WORDS = ["ACE", "BOX", "CUP", "DOG", "ELF", "FOX", "GEM", "HAT", "INK", "JAM", "KEY", "LOG", "MAP", "NET",
                "OAK", "PEN", "RAY", "SUN", "TOP", "VAN", "WAX", "YAK", "ZIP", "OWL", "BUG", "CAT", "EGG", "FIG",
                "HUT", "ICE"]
ALPHA = string.ascii_uppercase


# ---- Casing conditions ("edgework") --------------------------------------------------------------
def new_casing(rng):
    stamp = [rng.choice(STAMP_LETTERS + string.digits) for _ in range(5)] + [rng.choice(string.digits)]
    if not any(c.isalpha() for c in stamp[:5]):
        stamp[rng.randrange(5)] = rng.choice(STAMP_LETTERS)
    return {
        "stamp": "".join(stamp),
        "cells": rng.choice([0, 1, 1, 2, 2, 3, 4]),
        "stickers": sorted(rng.sample(STICKER_COLOURS, rng.choice([0, 1, 1, 2, 2, 3]))),
        "antenna": rng.random() < 0.5,
        "casing": rng.choice(CASINGS),
    }


def edge_cond(rng, avoid=()):
    """A random fact about the casing, for the manual to test."""
    while True:
        k = rng.choice(["odd", "even", "vowel", "cells_ge", "cells_0", "sticker", "antenna", "no_antenna", "casing"])
        c = {"k": k}
        if k == "cells_ge":
            c["n"] = rng.choice([2, 3])
        if k == "sticker":
            c["c"] = rng.choice(STICKER_COLOURS)
        if k == "casing":
            c["c"] = rng.choice(CASINGS)
        if c not in avoid:
            return c


def edge_true(c, e):
    k = c["k"]
    last = int(e["stamp"][-1])
    if k == "odd":
        return last % 2 == 1
    if k == "even":
        return last % 2 == 0
    if k == "vowel":
        return any(ch in VOWELS for ch in e["stamp"])
    if k == "cells_ge":
        return e["cells"] >= c["n"]
    if k == "cells_0":
        return e["cells"] == 0
    if k == "sticker":
        return c["c"] in e["stickers"]
    if k == "antenna":
        return e["antenna"]
    if k == "no_antenna":
        return not e["antenna"]
    if k == "casing":
        return e["casing"] == c["c"]
    return False


def edge_text(c):
    k = c["k"]
    return {
        "odd": "the last digit of the stamp is odd",
        "even": "the last digit of the stamp is even",
        "vowel": "the stamp has a vowel in it",
        "cells_ge": f"the bomb has {c.get('n')} or more power cells",
        "cells_0": "the bomb has no power cells",
        "sticker": f"there's a {c.get('c')} sticker on the casing",
        "antenna": "the bomb has an antenna",
        "no_antenna": "the bomb has no antenna",
        "casing": f"the casing is {c.get('c')}",
    }[k]


# ---- The manual: one random edition per game -----------------------------------------------------
def _cable_rules(rng, n):
    rules, used = [], []
    for _ in range(rng.choice([3, 4])):
        while True:
            kind = rng.choice(["none", "many", "one", "last", "first"] if n > 3 else ["none", "many", "one", "last", "first"])
            col = rng.choice(CABLE_COLOURS)
            if (kind, col) not in used:
                used.append((kind, col))
                break
        rule = {"kind": kind, "c": col}
        if rng.random() < 0.3:
            rule["edge"] = edge_cond(rng)
        has_col = kind in ("many", "one", "last", "first")
        if has_col and rng.random() < 0.55:
            rule["act"] = {"k": rng.choice(["last_of", "first_of"]), "c": col}
        else:
            rule["act"] = {"k": "pos", "n": rng.randrange(n)}
        rules.append(rule)
    return {"rules": rules, "else": {"k": "pos", "n": rng.randrange(n)}}


def _cable_cond_text(r):
    c = r["c"]
    t = {"none": f"there are no {c} cables", "many": f"there's more than one {c} cable",
         "one": f"there's exactly one {c} cable", "last": f"the last cable is {c}",
         "first": f"the first cable is {c}"}[r["kind"]]
    if r.get("edge"):
        t += " and " + edge_text(r["edge"])
    return t


def _cable_act_text(a, n):
    if a["k"] == "pos":
        return "cut the last cable" if a["n"] == n - 1 else f"cut the {ORD[a['n']]} cable"
    return f"cut the {'last' if a['k'] == 'last_of' else 'first'} {a['c']} cable"


def new_manual(seed):
    rng = random.Random(seed)
    m = {"edition": seed % 9000 + 1000}
    # Cables
    m["cables"] = {str(n): _cable_rules(rng, n) for n in range(3, 7)}
    # Runes
    values = rng.sample(range(10, 100), RUNE_COUNT)
    m["runes"] = {"values": values, "flip": edge_cond(rng)}
    # Word Lock
    codes = set()
    while len(codes) < len(WORDS):
        codes.add("".join(rng.choice(string.digits) for _ in range(4)))
    codes = list(codes)
    rng.shuffle(codes)
    m["word"] = {"codes": dict(zip(WORDS, codes)), "flip": edge_cond(rng)}
    # Switches
    pats = rng.sample(range(1, 32), 8)
    m["switches"] = {"rows": [[p, rng.randrange(1, 31)] for p in pats], "flip": edge_cond(rng)}
    # Radio
    freqs = sorted(rng.sample(range(500, 600, 5), len(WAVE_SHAPES) * 4))
    waves = [(sh, cy) for sh in WAVE_SHAPES for cy in range(1, 5)]
    order = list(range(len(waves)))
    rng.shuffle(order)
    m["radio"] = {"freqs": freqs, "waves": [[waves[i][0], waves[i][1], freqs[j]] for j, i in enumerate(order)]}
    # Valve
    kinds = rng.sample(["tens", "ones", "sum", "cells", "stamp", "diff"], len(LAMP_COLOURS))
    m["valve"] = {"rows": [[col, k, rng.choice("LR")] for col, k in zip(LAMP_COLOURS, kinds)], "flip": edge_cond(rng)}
    # Star Chart
    charts, seen = [], set()
    while len(charts) < 8:
        cells = rng.sample(range(STAR_SIZE * STAR_SIZE), 5)
        stars, target = sorted(cells[:4]), cells[4]
        if tuple(stars) in seen:
            continue
        seen.add(tuple(stars))
        charts.append({"stars": stars, "target": target})
    m["stars"] = {"charts": charts}
    # Math Lock
    m["math"] = {"rows": [[sym, _math_steps(rng)] for sym in MATH_SYMBOLS]}
    # Patch Panel
    cols = [rng.sample(JACK_LETTERS, len(JACK_COLOURS)) for _ in range(3)]
    c1, c2 = edge_cond(rng), None
    c2 = edge_cond(rng, avoid=[c1])
    m["patch"] = {"cols": cols, "rules": [[c1, 2], [c2, 3]]}
    # Fuse Box: a safe load for each casing colour
    m["fuses"] = {"loads": {c: rng.randrange(8, 16) * 5 for c in CASINGS}, "flip": edge_cond(rng)}
    # Dial Lock: a number for each letter, and which rule makes the third number
    nums = rng.sample(range(1, DIAL_SIZE), len(DIAL_LETTERS))
    m["dial"] = {"letters": dict(zip(DIAL_LETTERS, nums)), "swap": edge_cond(rng), "third": rng.choice(["sum", "diff", "cells"])}
    # Pressure Vent
    m["vent"] = {"rows": [[col, rng.randrange(30, 75), rng.choice(["above", "below"])] for col in LAMP_COLOURS],
                 "flip": edge_cond(rng)}
    # Gear Train: for each lamp colour, how fast and which way the LAST gear has to turn
    m["gears"] = {"rows": [[col, t, rng.choice(["CW", "CCW"])] for col, t in zip(LAMP_COLOURS, rng.sample(GEAR_TARGETS, 4))],
                  "flip": edge_cond(rng)}
    # Cipher Wheel: a key number for each casing colour (shift = last digit of the stamp + key)
    m["cipher"] = {"keys": {c: rng.randrange(1, 10) for c in CASINGS}, "flip": edge_cond(rng)}
    return m


def manual_conds(m):
    """Every casing condition this edition of the manual tests, so the Experts' notepad can tick them off."""
    conds = [m[k]["flip"] for k in ("runes", "word", "switches", "valve", "fuses", "vent", "gears", "cipher")]
    conds += [m["dial"]["swap"]] + [c for c, _ in m["patch"]["rules"]]
    for sec in m["cables"].values():
        conds += [r["edge"] for r in sec["rules"] if r.get("edge")]
    return conds


def note_true(c, n):
    """Is this casing condition true going by the Experts' notes? True / False, or None while the notes can't say."""
    k = c["k"]
    stamp = str(n.get("stamp") or "")
    full = len(stamp) == 6 and stamp[-1].isdigit()
    if k in ("odd", "even"):
        return None if not full else (int(stamp[-1]) % 2 == (1 if k == "odd" else 0))
    if k == "vowel":
        return True if any(ch in VOWELS for ch in stamp) else (False if full else None)
    if k in ("cells_ge", "cells_0"):
        cells = n.get("cells")
        if cells is None:
            return None
        return cells >= c["n"] if k == "cells_ge" else cells == 0
    if k == "sticker":
        return None if n.get("stickers") is None else c["c"] in n["stickers"]
    if k in ("antenna", "no_antenna"):
        ant = n.get("antenna")
        return None if ant is None else (ant if k == "antenna" else not ant)
    if k == "casing":
        return None if n.get("casing") is None else n["casing"] == c["c"]
    return None


def blank_notes():
    """Nothing noted yet: every field is "don't know" (None), which is different from "none" (0 cells, no stickers)."""
    return {"stamp": "", "cells": None, "stickers": None, "antenna": None, "casing": None}


def clean_note(k, v):
    """Check one notepad change from an Expert. Returns the cleaned value, or raises ValueError."""
    if k == "stamp":
        return "".join(ch for ch in str(v or "").upper() if ch.isalnum())[:6]
    if k == "cells":
        if v is None or v == "":
            return None
        v = int(v)
        if not 0 <= v <= 4:
            raise ValueError
        return v
    if k == "stickers":
        if v is None:
            return None
        if not isinstance(v, list):
            raise ValueError
        return sorted({str(x) for x in v if str(x) in STICKER_COLOURS})
    if k == "antenna":
        if v is None:
            return None
        return bool(v)
    if k == "casing":
        if v is None or v == "":
            return None
        if str(v) not in CASINGS:
            raise ValueError
        return str(v)
    raise ValueError


def gear_combos(target):
    """Every (motor speed, first teeth, last teeth) that makes the last gear turn at this speed."""
    return [(sp, a, c) for sp in GEAR_SPEEDS for a in GEAR_TEETH for c in GEAR_TEETH if a != c and sp * a == target * c]


def shift_word(word, n):
    """Move every letter n places along the alphabet (round from Z to A, or A to Z for a negative n)."""
    return "".join(ALPHA[(ALPHA.index(ch) + n) % 26] for ch in word)


def cipher_shift(m, e):
    return int(e["stamp"][-1]) + m["cipher"]["keys"][e["casing"]]


def _math_steps(rng):
    pool = [["add_cells"], ["add_last"], ["add", rng.choice([4, 6, 9, 12])], ["sub", rng.choice([3, 5, 8])],
            ["mul", rng.choice([2, 3])], ["sub_stickers"], ["antenna_add", rng.choice([7, 11])], ["half"]]
    steps = rng.sample(pool, rng.choice([2, 3]))
    return steps


def math_answer(steps, n, e):
    v = n
    for st in steps:
        k = st[0]
        if k == "add_cells":
            v += e["cells"]
        elif k == "add_last":
            v += int(e["stamp"][-1])
        elif k == "add":
            v += st[1]
        elif k == "sub":
            v -= st[1]
        elif k == "mul":
            v *= st[1]
        elif k == "sub_stickers":
            v -= 2 * len(e["stickers"])
        elif k == "antenna_add":
            v += st[1] if e["antenna"] else 0
        elif k == "half":
            v = int(v / 2)          # as people halve it: 7 -> 3, and -7 -> -3 (not -4)
    return abs(v)


def math_step_text(st):
    k = st[0]
    return {
        "add_cells": "Add the number of power cells.",
        "add_last": "Add the last digit of the stamp.",
        "add": f"Add {st[1] if len(st) > 1 else ''}.",
        "sub": f"Take away {st[1] if len(st) > 1 else ''}.",
        "mul": f"Multiply by {st[1] if len(st) > 1 else ''}.",
        "sub_stickers": "Take away 2 for every sticker on the casing.",
        "antenna_add": f"If the bomb has an antenna, add {st[1] if len(st) > 1 else ''}.",
        "half": "Halve it (round down).",
    }[k]


VALVE_TEXT = {
    "tens": "the first digit of the pressure",
    "ones": "the last digit of the pressure",
    "sum": "the last digit of (first digit + last digit)",
    "cells": "the number of power cells + 2",
    "stamp": "the last digit of the stamp",
    "diff": "the difference between the two digits of the pressure",
}


def valve_clicks(kind, pressure, e):
    t, o = divmod(pressure, 10)
    v = {"tens": t, "ones": o, "sum": (t + o) % 10, "cells": e["cells"] + 2, "stamp": int(e["stamp"][-1]),
         "diff": abs(t - o)}[kind]
    return v or 10


def fuse_load(m, e):
    return m["fuses"]["loads"][e["casing"]] - (10 if edge_true(m["fuses"]["flip"], e) else 0)


def fuse_pulls(amps, load):
    """Pull the biggest fuse left (leftmost first on a tie) until the rest add up to the load or less."""
    order = sorted(range(len(amps)), key=lambda i: (-amps[i], i))
    left, pulled = sum(amps), []
    for i in order:
        if left <= load:
            break
        pulled.append(i)
        left -= amps[i]
    return sorted(pulled)


DIAL_THIRD = {"sum": "the first two numbers added together", "diff": "the difference between the first two numbers",
              "cells": "the second number plus 5 for every power cell"}


def dial_combo(m, letters, e):
    a, b = (m["dial"]["letters"][ch] for ch in letters)
    if edge_true(m["dial"]["swap"], e):
        a, b = b, a
    third = {"sum": a + b, "diff": abs(a - b), "cells": b + 5 * e["cells"]}[m["dial"]["third"]] % DIAL_SIZE
    return [a, b, third]


def manual_pages(m):
    """The manual as the Experts read it: words worked out here, tables and pictures as data."""
    pages = {}
    pages["cables"] = {"sections": [
        {"n": int(n), "rules": [{"if": _cable_cond_text(r), "then": _cable_act_text(r["act"], int(n)),
                                 "edge": edge_text(r["edge"]) if r.get("edge") else None} for r in sec["rules"]],
         "else": _cable_act_text(sec["else"], int(n))}
        for n, sec in sorted(m["cables"].items(), key=lambda kv: int(kv[0]))]}
    pages["runes"] = {"values": m["runes"]["values"], "flip": edge_text(m["runes"]["flip"])}
    pages["word"] = {"codes": sorted(m["word"]["codes"].items()), "flip": edge_text(m["word"]["flip"])}
    pages["switches"] = {"rows": m["switches"]["rows"], "flip": edge_text(m["switches"]["flip"])}
    pages["radio"] = {"waves": m["radio"]["waves"]}
    pages["valve"] = {"rows": [[col, VALVE_TEXT[k], d] for col, k, d in m["valve"]["rows"]],
                      "flip": edge_text(m["valve"]["flip"])}
    pages["stars"] = {"charts": m["stars"]["charts"], "size": STAR_SIZE}
    pages["math"] = {"rows": [[MATH_SHOW[sym], sym, [math_step_text(st) for st in steps]] for sym, steps in m["math"]["rows"]]}
    pages["patch"] = {"colours": JACK_COLOURS, "cols": m["patch"]["cols"],
                      "rules": [[edge_text(c), col] for c, col in m["patch"]["rules"]]}
    pages["vent"] = {"rows": m["vent"]["rows"], "flip": edge_text(m["vent"]["flip"])}
    pages["fuses"] = {"loads": [[c, m["fuses"]["loads"][c]] for c in CASINGS], "flip": edge_text(m["fuses"]["flip"])}
    pages["dial"] = {"letters": sorted(m["dial"]["letters"].items()), "swap": edge_text(m["dial"]["swap"]),
                     "third": DIAL_THIRD[m["dial"]["third"]], "size": DIAL_SIZE}
    pages["gears"] = {"rows": m["gears"]["rows"], "flip": edge_text(m["gears"]["flip"]), "speeds": [1, 9]}
    pages["cipher"] = {"keys": [[c, m["cipher"]["keys"][c]] for c in CASINGS], "flip": edge_text(m["cipher"]["flip"]),
                       "words": sorted(CIPHER_WORDS)}
    return pages


# ---- Building a bomb ----------------------------------------------------------------------------
def solve_cables(sec, cables, e):
    def count(c):
        return sum(1 for x in cables if x == c)

    for r in sec["rules"]:
        kind, c = r["kind"], r["c"]
        hit = {"none": count(c) == 0, "many": count(c) > 1, "one": count(c) == 1,
               "last": cables[-1] == c, "first": cables[0] == c}[kind]
        if hit and (not r.get("edge") or edge_true(r["edge"], e)):
            return _cable_target(r["act"], cables)
    return _cable_target(sec["else"], cables)


def _cable_target(a, cables):
    if a["k"] == "pos":
        return min(a["n"], len(cables) - 1)
    idx = [i for i, x in enumerate(cables) if x == a["c"]]
    return idx[-1] if a["k"] == "last_of" else idx[0]


def build_module(kind, m, e, rng):
    """{"type", "pub": what the Defuser sees, "sol": the answer (never sent), plus working state}."""
    if kind == "cables":
        n = rng.choice([3, 4, 4, 5, 5, 6])
        cables = [rng.choice(CABLE_COLOURS) for _ in range(n)]
        return {"pub": {"cables": cables, "cut": []}, "sol": solve_cables(m["cables"][str(n)], cables, e)}
    if kind == "runes":
        shown = rng.sample(range(RUNE_COUNT), 4)
        vals = m["runes"]["values"]
        order = sorted(range(4), key=lambda i: vals[shown[i]], reverse=edge_true(m["runes"]["flip"], e))
        return {"pub": {"runes": shown, "done": []}, "sol": order}
    if kind == "word":
        word = rng.choice(WORDS)
        code = m["word"]["codes"][word]
        if edge_true(m["word"]["flip"], e):
            code = code[::-1]
        return {"pub": {"word": word}, "sol": code}
    if kind == "switches":
        lamps, target = rng.choice(m["switches"]["rows"])
        if edge_true(m["switches"]["flip"], e):
            target ^= 31
        start = rng.randrange(32)
        while start == target:
            start = rng.randrange(32)
        return {"pub": {"lamps": lamps, "pos": start}, "sol": target}
    if kind == "radio":
        sh, cy, f = rng.choice(m["radio"]["waves"])
        freqs = m["radio"]["freqs"]
        return {"pub": {"shape": sh, "cycles": cy, "freqs": freqs, "at": rng.randrange(len(freqs))},
                "sol": freqs.index(f)}
    if kind == "valve":
        col, k, d = rng.choice(m["valve"]["rows"])
        pressure = rng.randrange(10, 100)
        clicks = valve_clicks(k, pressure, e)
        if edge_true(m["valve"]["flip"], e):
            d = "L" if d == "R" else "R"
        return {"pub": {"lamp": col, "pressure": pressure, "turn": 0}, "sol": clicks if d == "R" else -clicks}
    if kind == "stars":
        chart = rng.choice(m["stars"]["charts"])
        return {"pub": {"stars": chart["stars"], "size": STAR_SIZE, "wrong": []}, "sol": chart["target"]}
    if kind == "math":
        sym, steps = rng.choice(m["math"]["rows"])
        n = rng.randrange(12, 60)
        return {"pub": {"sym": MATH_SHOW[sym], "symName": sym, "n": n}, "sol": str(math_answer(steps, n, e))}
    if kind == "patch":
        col = 1
        for c, which in m["patch"]["rules"]:
            if edge_true(c, e):
                col = which
                break
        table = dict(zip(JACK_COLOURS, m["patch"]["cols"][col - 1]))
        jacks = rng.sample(JACK_COLOURS, 4)
        targets = [table[j] for j in jacks]
        decoy = rng.choice([x for x in JACK_LETTERS if x not in targets])
        right = targets + [decoy]
        rng.shuffle(right)
        return {"pub": {"left": jacks, "right": right, "links": [None] * 4},
                "sol": [right.index(t) for t in targets]}
    if kind == "fuses":
        load = fuse_load(m, e)
        while True:
            amps = [rng.choice(FUSE_AMPS) for _ in range(FUSE_COUNT)]
            pulled = fuse_pulls(amps, load)
            if 1 <= len(pulled) <= 4:
                break
        caps = [rng.choice(LAMP_COLOURS) for _ in range(FUSE_COUNT)]
        return {"pub": {"amps": amps, "caps": caps, "pulled": []}, "sol": pulled}
    if kind == "dial":
        letters = "".join(rng.sample(DIAL_LETTERS, 2))
        return {"pub": {"letters": letters, "at": rng.randrange(DIAL_SIZE), "set": [], "size": DIAL_SIZE},
                "sol": dial_combo(m, letters, e)}
    if kind == "gears":
        col, target, need = rng.choice(m["gears"]["rows"])
        if edge_true(m["gears"]["flip"], e):
            need = "CCW" if need == "CW" else "CW"
        n = rng.choice([3, 4, 4, 5])
        speed, first, last = rng.choice(gear_combos(target))
        teeth = [first] + [rng.choice(GEAR_TEETH) for _ in range(n - 2)] + [last]
        # gears that touch turn opposite ways: with an odd count the motor turns the same way as the last gear
        want = 1 if need == "CW" else -1
        motor = want if n % 2 else -want
        start = rng.choice([x for x in GEAR_SPEEDS if x != speed])
        return {"pub": {"teeth": teeth, "lamp": col, "spd": start, "dir": 0}, "sol": {"spd": speed, "dir": motor}}
    if kind == "cipher":
        word = rng.choice(CIPHER_WORDS)
        sh = cipher_shift(m, e)
        # the manual says "count back" to decode (or "count forward" when the flip is true), so the coded word
        # was made the other way round
        back = not edge_true(m["cipher"]["flip"], e)
        coded = shift_word(word, sh if back else -sh)
        wheels = [rng.randrange(26) for _ in range(3)]
        return {"pub": {"code": coded, "wheels": wheels}, "sol": word}
    raise ValueError(kind)


def vent_alarm(m, e, rng):
    col, limit, way = rng.choice(m["vent"]["rows"])
    reading = rng.randrange(10, 100)
    while reading == limit:
        reading = rng.randrange(10, 100)
    vent = reading > limit if way == "above" else reading < limit
    if edge_true(m["vent"]["flip"], e):
        vent = not vent
    return {"lamp": col, "reading": reading, "sol": "vent" if vent else "hold"}


# ---- Squad records: the best defuses for each level ------------------------------------------------
def load_records():
    """{"training": [{"left", "names", "strikes", "day", "edition"}, ...best first], ...}. Empty if none yet."""
    try:
        with open(RECORDS, encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            return {k: v for k, v in data.items() if k in LEVELS and isinstance(v, list)}
    except (OSError, ValueError):
        pass
    return {}


def save_records(data):
    try:
        os.makedirs(os.path.dirname(RECORDS), exist_ok=True)
        tmp = RECORDS + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, RECORDS)                     # swap in whole, so a crash never leaves half a file
    except OSError:
        pass


def add_record(level, row):
    """A squad defused a bomb: keep it if it's one of the best for its level. Returns its place (1 = best) or None.
    Most time left wins; fewer strikes breaks a tie."""
    with _rec_lock:
        data = load_records()
        rows = data.get(level, [])
        rows.append(row)
        rows.sort(key=lambda r: (-r["left"], r["strikes"]))
        rows = rows[:RECORD_KEEP]
        data[level] = rows
        if row not in rows:
            return None
        save_records(data)
        return rows.index(row) + 1


# ---- The game -------------------------------------------------------------------------------------
class Bomb(SeatedGame):
    id = "bomb"
    name = "ACE Bomb Squad"
    min_players = 2
    max_players = 10
    late_join = True        # someone joining mid-game becomes an Expert straight away
    lobby_text = "Take a seat (2 to 10 players), then the leader starts. One Defuser sees the bomb, everyone else reads the manual."
    options = {
        "level": [("standard", "Standard: 5 modules, 5 minutes"), ("training", "Training: 3 modules, 5 minutes"),
                  ("hard", "Hard: 7 modules + vent, 6 minutes"), ("expert", "Expert: 9 modules + vent, 7 minutes, 2 strikes")],
        "rounds": [("1", "Everyone defuses once"), ("2", "Everyone defuses twice"), ("0", "Just one bomb")],
        "manual": [("all", "Every Expert has the whole manual"), ("split", "Split the pages between the Experts")],
    }

    def new_state(self, options=None, old=None):
        s = super().new_state(options, old)
        s["phase"] = "lobby"
        return s

    # ---- Setup ----------------------------------------------------------------------------------
    def begin(self, room, s):
        seed = random.randrange(10 ** 9)
        n = len(s["seats"])
        rounds = int(s["options"]["rounds"])
        s.update({
            "seed": seed, "manual": new_manual(seed), "round": 0, "total": n * rounds if rounds else 1,
            "history": [], "defuser": None, "phase": "brief", "bomb": None, "turnN": 0,
        })
        s["pages"] = manual_pages(s["manual"])
        self._log(s, f"Field manual edition No. {s['manual']['edition']} is out. Experts, get reading!", "go")
        self._new_bomb(room, s)
        return None

    def _pick_defuser(self, room, s):
        """Whoever has had the bomb the fewest times so far, going round the table from the last Defuser.
        Late joiners and people skipped over (the leader's Skip) still get their go."""
        order = s["seats"]
        done = Counter(h["pid"] for h in s["history"])
        prev = s.get("defuser")
        start = order.index(prev) + 1 if prev in order else 0
        ring = [order[(start + i) % len(order)] for i in range(len(order))]
        here = [pid for pid in ring if room.players.get(pid, {}).get("role") == "player" and self.present(room, pid)]
        return min(here or ring, key=lambda pid: done[pid])

    def _add_seat(self, room, s, pid):
        """Someone sat down mid-game: they join the rota, and "everyone defuses once/twice" counts them too."""
        s["seats"].append(pid)
        s["total"] += int(s["options"]["rounds"])

    def _pages_in_play(self, s):
        """The manual pages this level can need (the casing page is always shared, so it isn't dealt)."""
        _, _, _, vent, pool = LEVELS[s["options"]["level"]]
        return list(pool or MODULES) + (["vent"] if vent else [])

    def _deal(self, room, s):
        """Split the manual: deal the pages round the Experts here now (the Defuser holds none). Dealt again
        whenever the Defuser changes or someone joins, so nobody is left holding pages for an empty chair."""
        s["held"] = {}
        if s["options"].get("manual") != "split":
            return
        experts = [pid for pid in s["seats"] if pid != s.get("defuser")
                   and room.players.get(pid, {}).get("role") == "player" and self.present(room, pid)]
        if len(experts) < 2:
            return                     # one Expert (or none here): they just get the whole manual
        pages = self._pages_in_play(s)
        random.shuffle(pages)
        random.shuffle(experts)        # so the same person doesn't always get the first (biggest) share
        for k, page in enumerate(pages):
            s["held"].setdefault(experts[k % len(experts)], []).append(page)

    def _new_bomb(self, room, s):
        for pid, p in room.players.items():           # anyone who took a seat since the last bomb joins the rota
            if p.get("role") == "player" and pid not in s["seats"]:
                self._add_seat(room, s, pid)
        lvl = LEVELS[s["options"]["level"]]
        count, seconds, strikes, vent, pool = lvl
        rng = random.Random()
        e = new_casing(rng)
        kinds = rng.sample(pool or MODULES, min(count, len(pool or MODULES)))
        # Browser tests can ask for certain modules on every bomb (ACE_BOMB_FORCE=gears,cipher); unset on the PC.
        force = [k for k in os.environ.get("ACE_BOMB_FORCE", "").split(",") if k in (pool or MODULES)]
        if force:
            kinds = (force + [k for k in kinds if k not in force])[:len(kinds)]
        mods = []
        for k in kinds:
            mod = build_module(k, s["manual"], e, rng)
            # at = seconds into the bomb it was solved, strikes = how many it cost (both for the debrief)
            mod.update({"type": k, "solved": False, "at": None, "strikes": 0})
            mods.append(mod)
        s["defuser"] = self._pick_defuser(room, s)
        s["bomb"] = {
            "casing": e, "mods": mods, "strikes": 0, "maxStrikes": strikes, "seconds": seconds,
            "vent": {"on": False, "due": None, "alarm": None, "until": None, "n": 0, "strikes": 0} if vent else None,
            "ends": None, "left": seconds, "start": None, "cause": None, "id": s["round"] + 1, "flash": None,
            "touch": None,            # {"type", "t"}: the module the Defuser touched last (lights its manual tab)
        }
        s["notes"] = blank_notes()    # the Experts' casing notes start blank for every bomb
        self._deal(room, s)
        s["phase"] = "brief"
        s["until"] = time.time() + BRIEF_SECONDS
        name = room.players.get(s["defuser"], {}).get("name", "Someone")
        self._log(s, f"Bomb {s['round'] + 1} of {s['total']}: {name} is on the bomb. Everyone else, open your manuals!", "go")

    def _arm(self, s, now):
        b = s["bomb"]
        b["start"] = now
        b["ends"] = now + b["seconds"]
        if b["vent"]:
            b["vent"]["due"] = now + random.uniform(*VENT_FIRST)
        s["phase"] = "live"
        s["until"] = None

    def _strike(self, room, s, why):
        b = s["bomb"]
        b["strikes"] += 1
        cur = b.get("cur")             # which module (or the vent) this strike came from, for the debrief
        if cur == "vent" and b["vent"]:
            b["vent"]["strikes"] = b["vent"].get("strikes", 0) + 1
        elif isinstance(cur, int):
            b["mods"][cur]["strikes"] = b["mods"][cur].get("strikes", 0) + 1
        b["flash"] = {"n": b["strikes"], "why": why, "t": time.time()}
        name = self.seat_name_pid(room, s["defuser"])
        if b["strikes"] >= b["maxStrikes"]:
            self._log(s, f"Strike {b['strikes']}! {why}", "bad")
            self._boom(room, s, f"Too many strikes ({why.rstrip('.')})")
            return
        b["ends"] -= STRIKE_PENALTY
        self._log(s, f"Strike {b['strikes']} for {name}: {why} The clock loses {STRIKE_PENALTY} seconds.", "bad")
        if b["ends"] <= time.time():
            self._boom(room, s, "The clock ran out")

    def seat_name_pid(self, room, pid):
        return room.players.get(pid, {}).get("name", "Someone")

    def _boom(self, room, s, cause):
        b = s["bomb"]
        b["cause"] = cause
        b["left"] = max(0, round(b["ends"] - time.time(), 1)) if b["ends"] else 0
        self._end_bomb(room, s, False)

    def _defused(self, room, s):
        b = s["bomb"]
        b["left"] = max(0, round(b["ends"] - time.time(), 1))
        self._end_bomb(room, s, True)

    def _end_bomb(self, room, s, ok):
        b = s["bomb"]
        b["ends"] = None
        if b["vent"]:
            b["vent"]["on"] = False
        name = self.seat_name_pid(room, s["defuser"])
        entry = {"n": s["round"] + 1, "who": name, "pid": s["defuser"], "ok": ok, "left": b["left"],
                 "strikes": b["strikes"], "cause": b["cause"], "level": s["options"]["level"],
                 "solved": sum(1 for x in b["mods"] if x["solved"]), "mods": len(b["mods"]),
                 # the debrief: each module's solve time and the strikes it cost (vent last, if there was one)
                 "breakdown": [{"type": x["type"], "solved": x["solved"], "at": x.get("at"), "strikes": x.get("strikes", 0)}
                               for x in b["mods"]] +
                              ([{"type": "vent", "solved": True, "at": None, "strikes": b["vent"].get("strikes", 0),
                                 "alarms": b["vent"]["n"]}] if b["vent"] else []),
                 "record": None}
        if ok:
            squad = [self.seat_name_pid(room, pid) for pid in s["seats"] if pid in room.players]
            entry["record"] = add_record(s["options"]["level"], {
                "left": b["left"], "strikes": b["strikes"], "names": [name] + [n for n in squad if n != name],
                "day": time.strftime("%Y-%m-%d"), "edition": s["manual"]["edition"]})
        s["history"].append(entry)
        s["phase"] = "result"
        s["until"] = time.time() + RESULT_SECONDS
        if ok:
            mins, secs = divmod(int(b["left"]), 60)
            self._log(s, f"Defused! {name} and the Experts stopped bomb {s['round'] + 1} with {mins}:{secs:02d} to spare.", "win")
            if entry["record"] == 1:
                self._log(s, f"New squad record for {LEVEL_NAMES[s['options']['level']]}!", "win")
            elif entry["record"]:
                self._log(s, f"That's number {entry['record']} on the {LEVEL_NAMES[s['options']['level']]} records board.", "win")
        else:
            self._log(s, f"BOOM! Bomb {s['round'] + 1} went off. {b['cause']}.", "bomb")

    def _next_round(self, room, s):
        s["round"] += 1
        if s["round"] >= s["total"]:
            won = sum(1 for h in s["history"] if h["ok"])
            s["teamWin"] = won * 2 >= len(s["history"])
            s["phase"] = "done"
            s["until"] = None
            verdict = "Clean sweep, the squad is unstoppable!" if won == len(s["history"]) else \
                "Not bad, squad." if s["teamWin"] else "The squad needs more training."
            self.finish(s, None, f"The squad defused {won} of {len(s['history'])} bomb{'s' if len(s['history']) != 1 else ''}. {verdict}",
                        "win" if s["teamWin"] else "bad")
            return
        self._new_bomb(room, s)

    # ---- Moves ------------------------------------------------------------------------------------
    def play(self, room, s, pid, action, data):
        phase = s.get("phase")
        if action == "next":
            if phase != "result":
                return "There's no bomb to move on from."
            if not room.is_host(pid) and pid != s["defuser"]:
                return "The leader or the Defuser moves on to the next bomb."
            self._next_round(room, s)
            return None
        if action == "ready":
            if phase != "brief":
                return None
            if pid != s["defuser"]:
                return "Only the Defuser can start the clock early."
            self._arm(s, time.time())
            return None
        if action == "note":
            return self._note(room, s, pid, data)
        if action != "mod":
            return "Unknown action."
        if pid != s["defuser"]:
            return "Only the Defuser can touch the bomb. Read them the manual!"
        if phase != "live":
            return "The bomb isn't armed right now."
        b = s["bomb"]
        if data.get("vent") is not None:
            b["cur"] = "vent"
            try:
                return self._vent_answer(room, s, str(data.get("vent")))
            finally:
                b["cur"] = None
        try:
            i = int(data.get("i"))
        except (TypeError, ValueError):
            return "Pick a module."
        if not 0 <= i < len(b["mods"]):
            return "Pick a module."
        mod = b["mods"][i]
        b["touch"] = {"type": mod["type"], "t": time.time()}
        op = str(data.get("op", ""))
        if op == "look":
            return None                # the Defuser is just looking at it (leaning in on the 3D bomb, tapping its name)
        if mod["solved"]:
            return "That module is already done."
        b["cur"] = i                   # so a strike knows which module it came from (for the debrief)
        try:
            err = self._module_move(room, s, mod, op, data)
        finally:
            b["cur"] = None
        if err:
            return err
        if s["phase"] == "live" and all(x["solved"] for x in b["mods"]):
            self._defused(room, s)
        return None

    def _note(self, room, s, pid, data):
        """An Expert changed the shared casing notes."""
        if s.get("phase") not in ("brief", "live"):
            return None
        if pid == s.get("defuser"):
            return "The notepad is for the Experts. Tell them what you see!"
        if pid not in s["seats"]:
            return "Take a seat to write in the notepad."
        s.setdefault("notes", blank_notes())
        k = str(data.get("k", ""))
        if k == "clear":
            s["notes"] = blank_notes()
            return None
        if k not in s["notes"]:
            return "That isn't on the notepad."
        try:
            s["notes"][k] = clean_note(k, data.get("v"))
        except (TypeError, ValueError):
            return "That doesn't fit there."
        return None

    def _solve(self, room, s, mod):
        mod["solved"] = True
        b = s["bomb"]
        if b["start"]:
            mod["at"] = round(time.time() - b["start"], 1)
        done = sum(1 for x in b["mods"] if x["solved"])
        if done < len(b["mods"]):
            self._log(s, f"{MODULE_NAMES[mod['type']]} done ({done} of {len(b['mods'])}).", "good")

    def _module_move(self, room, s, mod, op, data):
        kind, pub, sol = mod["type"], mod["pub"], mod["sol"]
        label = MODULE_NAMES[kind]

        def num(key, lo, hi):
            try:
                v = int(data.get(key))
            except (TypeError, ValueError):
                return None
            return v if lo <= v <= hi else None

        if kind == "cables":
            k = num("k", 0, len(pub["cables"]) - 1)
            if op != "cut" or k is None:
                return "Pick a cable to cut."
            if k in pub["cut"]:
                return "That cable is already cut."
            pub["cut"].append(k)
            if k == sol:
                self._solve(room, s, mod)
            else:
                self._strike(room, s, f"{label}: cut the wrong cable.")
            return None
        if kind == "runes":
            k = num("k", 0, 3)
            if op != "press" or k is None:
                return "Press a rune."
            if k in pub["done"]:
                return None
            if sol[len(pub["done"])] == k:
                pub["done"].append(k)
                if len(pub["done"]) == 4:
                    self._solve(room, s, mod)
            else:
                pub["done"] = []
                self._strike(room, s, f"{label}: pressed out of order.")
            return None
        if kind in ("word", "math"):
            code = "".join(ch for ch in str(data.get("code", "")) if ch.isdigit())[:4]
            if op != "enter" or not code:
                return "Type a number first."
            if code.lstrip("0") == sol.lstrip("0") or code == sol:
                self._solve(room, s, mod)
            else:
                self._strike(room, s, f"{label}: {code} is the wrong code.")
            return None
        if kind == "switches":
            if op == "flip":
                k = num("k", 0, 4)
                if k is None:
                    return "Pick a switch."
                pub["pos"] ^= 1 << k
                return None
            if op == "set":
                if pub["pos"] == sol:
                    self._solve(room, s, mod)
                else:
                    self._strike(room, s, f"{label}: wrong switch positions.")
                return None
            return "Flip the switches, then press Set."
        if kind == "radio":
            if op == "tune":
                d = num("d", -1, 1)
                if d is None:
                    return "Tune up or down."
                pub["at"] = max(0, min(len(pub["freqs"]) - 1, pub["at"] + d))
                return None
            if op == "tx":
                if pub["at"] == sol:
                    self._solve(room, s, mod)
                else:
                    self._strike(room, s, f"{label}: wrong frequency.")
                return None
            return "Tune the radio, then press TX."
        if kind == "valve":
            if op == "turn":
                d = num("d", -1, 1)
                if d is None:
                    return "Turn left or right."
                pub["turn"] = max(-15, min(15, pub["turn"] + d))
                return None
            if op == "seal":
                if pub["turn"] == sol:
                    self._solve(room, s, mod)
                else:
                    pub["turn"] = 0
                    self._strike(room, s, f"{label}: turned the wrong amount.")
                return None
            return "Turn the wheel, then press Seal."
        if kind == "stars":
            k = num("k", 0, STAR_SIZE * STAR_SIZE - 1)
            if op != "press" or k is None:
                return "Press a cell on the chart."
            if k == sol:
                self._solve(room, s, mod)
            else:
                if k not in pub["wrong"]:
                    pub["wrong"].append(k)
                self._strike(room, s, f"{label}: wrong cell.")
            return None
        if kind == "patch":
            if op == "link":
                a, r = num("a", 0, 3), num("b", 0, len(pub["right"]) - 1)
                if a is None or r is None:
                    return "Pick a plug and a socket."
                pub["links"] = [None if x == r else x for x in pub["links"]]
                pub["links"][a] = r
                return None
            if op == "unlink":
                a = num("a", 0, 3)
                if a is not None:
                    pub["links"][a] = None
                return None
            if op == "set":
                if None in pub["links"]:
                    return "Plug in all four leads first."
                if pub["links"] == sol:
                    self._solve(room, s, mod)
                else:
                    pub["links"] = [None] * 4
                    self._strike(room, s, f"{label}: wrong leads.")
                return None
            return "Plug in the leads, then press Set."
        if kind == "fuses":
            if op == "pull":
                k = num("k", 0, FUSE_COUNT - 1)
                if k is None:
                    return "Pick a fuse."
                if k in pub["pulled"]:
                    pub["pulled"].remove(k)
                else:
                    pub["pulled"].append(k)
                return None
            if op == "set":
                if sorted(pub["pulled"]) == sol:
                    self._solve(room, s, mod)
                else:
                    pub["pulled"] = []
                    self._strike(room, s, f"{label}: wrong fuses pulled.")
                return None
            return "Pull fuses, then press RESET."
        if kind == "dial":
            if op == "turn":
                d = num("d", -5, 5)
                if not d:
                    return "Turn the dial."
                pub["at"] = (pub["at"] + d) % DIAL_SIZE
                return None
            if op == "click":
                pub["set"].append(pub["at"])
                if pub["set"] != sol[:len(pub["set"])]:
                    pub["set"] = []
                    self._strike(room, s, f"{label}: wrong number.")
                elif len(pub["set"]) == len(sol):
                    self._solve(room, s, mod)
                return None
            return "Turn the dial, then press CLICK."
        if kind == "gears":
            if op == "speed":
                d = num("d", -1, 1)
                if not d:
                    return "Move the speed lever up or down."
                pub["spd"] = max(GEAR_SPEEDS[0], min(GEAR_SPEEDS[-1], pub["spd"] + d))
                return None
            if op == "dir":
                d = num("d", -1, 1)
                if not d:
                    return "Pick a way for the motor to turn."
                pub["dir"] = d
                return None
            if op == "engage":
                if not pub["dir"]:
                    return "Pick which way the motor turns first."
                if pub["spd"] == sol["spd"] and pub["dir"] == sol["dir"]:
                    self._solve(room, s, mod)
                else:
                    self._strike(room, s, f"{label}: the last gear turned the wrong {'way' if pub['spd'] == sol['spd'] else 'speed'}.")
                return None
            return "Set the motor, then press ENGAGE."
        if kind == "cipher":
            w = num("w", 0, 2)
            if op == "turn":
                d = num("d", -5, 5)
                if w is None or not d:
                    return "Turn a wheel."
                pub["wheels"][w] = (pub["wheels"][w] + d) % 26
                return None
            if op == "set":
                ch = str(data.get("l", "")).upper()[:1]
                if w is None or ch not in ALPHA:
                    return "Pick a letter."
                pub["wheels"][w] = ALPHA.index(ch)
                return None
            if op == "open":
                got = "".join(ALPHA[x] for x in pub["wheels"])
                if got == sol:
                    self._solve(room, s, mod)
                else:
                    self._strike(room, s, f"{label}: {got} is the wrong word.")
                return None
            return "Turn the wheels, then press OPEN."
        return "Unknown module."

    def _vent_answer(self, room, s, choice):
        v = s["bomb"]["vent"]
        if not v or not v["on"]:
            return "The vent is quiet right now."
        if choice not in ("vent", "hold"):
            return "Vent or hold?"
        self._vent_close(s, time.time())
        if choice == v["alarm"]["sol"]:
            self._log(s, "Pressure Vent: sorted.", "good")
        else:
            self._strike(room, s, f"Pressure Vent: should have pressed {v['alarm']['sol'].upper()}.")
        return None

    def _vent_close(self, s, now):
        v = s["bomb"]["vent"]
        v["on"] = False
        v["until"] = None
        v["due"] = now + random.uniform(*VENT_GAP)

    # ---- Clock ------------------------------------------------------------------------------------
    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        phase = s.get("phase")
        if phase == "brief" and now >= s["until"]:
            self._arm(s, now)
            return True
        if phase == "result" and now >= s["until"]:
            self._next_round(room, s)
            return True
        if phase in ("brief", "live") and not self.present(room, s["defuser"]):
            # the Defuser dropped out (closed the page, lost their connection): hand the bomb on rather than
            # leave everyone staring at a clock nobody can touch. Nothing happens if nobody else is here.
            gone = self.seat_name_pid(room, s["defuser"])
            if self.skip(room, s) is None:
                self._log(s, f"{gone} dropped out, so the bomb moved on.", "admin")
                return True
        if phase != "live":
            return False
        b = s["bomb"]
        if now >= b["ends"]:
            self._boom(room, s, "The clock ran out")
            return True
        v = b["vent"]
        if v:
            if v["on"] and now >= v["until"]:
                self._vent_close(s, now)
                b["cur"] = "vent"
                self._strike(room, s, "Pressure Vent: nobody answered the alarm.")
                b["cur"] = None
                return True
            if not v["on"] and now >= v["due"]:
                rng = random.Random()
                v["on"] = True
                v["n"] += 1
                v["alarm"] = vent_alarm(s["manual"], b["casing"], rng)
                v["until"] = now + VENT_WINDOW
                self._log(s, "The Pressure Vent alarm is going off!", "bad")
                return True
        return False

    def skip(self, room, s):
        """The leader's Skip: hand the bomb to the next player (the Defuser has gone away)."""
        if s.get("phase") not in ("brief", "live"):
            return "There's no bomb being defused right now."
        order = s["seats"]
        i = order.index(s["defuser"]) if s["defuser"] in order else -1
        for step in range(1, len(order) + 1):
            pid = order[(i + step) % len(order)]
            if pid != s["defuser"] and room.players.get(pid, {}).get("role") == "player" and self.present(room, pid):
                s["defuser"] = pid
                self._deal(room, s)            # the new Defuser's pages go to the Experts (the old Defuser gets some)
                self._log(s, f"{self.seat_name_pid(room, pid)} takes over the bomb.", "go")
                return None
        return "There's nobody else here to take over."

    def skip_label(self, room, s):
        return f"{self.seat_name_pid(room, s.get('defuser'))} as Defuser"

    def joined(self, room, s, pid):
        if self.in_game(s) and pid not in s["seats"]:
            self._add_seat(room, s, pid)
            if s.get("phase") in ("brief", "live"):
                self._deal(room, s)            # a split manual is dealt again so the newcomer holds some pages
            self._log(s, f"{self.seat_name_pid(room, pid)} joins the squad as an Expert.")

    # ---- What each player sees ----------------------------------------------------------------------
    def game_view(self, room, s, pid):
        out = {"levelNames": LEVEL_NAMES, "moduleNames": MODULE_NAMES, "records": load_records()}
        if not s["started"]:
            return out
        now = time.time()
        b = s.get("bomb")
        phase = s.get("phase")
        defuser = s.get("defuser")
        seated = pid in s["seats"] or room.players.get(pid, {}).get("role") == "player"
        role = "defuser" if pid == defuser else ("expert" if seated else "watcher")
        out.update({
            "phase": phase, "role": role, "round": s["round"], "total": s["total"], "history": s["history"],
            "defuser": defuser, "defuserName": self.seat_name_pid(room, defuser),
            "until": max(0.0, round(s["until"] - now, 2)) if s.get("until") else None,
            "edition": s["manual"]["edition"], "teamWin": s.get("teamWin"),
        })
        if b:
            out["clock"] = {
                "left": max(0.0, round(b["ends"] - now, 2)) if b["ends"] else b["left"],
                "running": bool(b["ends"]), "seconds": b["seconds"], "strikes": b["strikes"],
                "maxStrikes": b["maxStrikes"], "flash": b["flash"],
                "solved": sum(1 for x in b["mods"] if x["solved"]), "mods": len(b["mods"]),
                "vent": bool(b["vent"] and b["vent"]["on"]), "cause": b["cause"], "id": b["id"],
            }
        if role == "expert" or (phase in ("result", "done") and seated):
            out["manual"] = s["pages"]
            held = s.get("held") or {}
            if role == "expert" and phase in ("brief", "live") and held:
                # Split manual: only this Expert's own pages, plus who holds each of the others
                mine = held.get(pid, [])
                out["manual"] = {k: v for k, v in s["pages"].items() if k in mine}
                out["holders"] = {page: self.seat_name_pid(room, who) for who, pages in held.items() for page in pages}
            out["split"] = bool(held)
        if role == "expert" and phase in ("brief", "live"):
            notes = s.get("notes") or blank_notes()
            out["notes"] = notes
            # each casing condition in the manual (by its wording) -> true / false / unknown going by the notes
            out["checks"] = {edge_text(c): note_true(c, notes) for c in manual_conds(s["manual"])}
            t = b and b.get("touch")
            out["touch"] = t["type"] if t and now - t["t"] < TOUCH_SECONDS else None
        if b and (role in ("defuser", "watcher") or phase in ("result",)):
            v = b["vent"]
            out["bomb"] = {
                "casing": b["casing"],
                "mods": [{"type": x["type"], "solved": x["solved"], **x["pub"]} for x in b["mods"]],
                "vent": None if not v else {
                    "on": v["on"], "lamp": v["alarm"]["lamp"] if v["on"] else None,
                    "reading": v["alarm"]["reading"] if v["on"] else None,
                    "left": max(0.0, round(v["until"] - now, 2)) if v["on"] else None},
            }
        return out
