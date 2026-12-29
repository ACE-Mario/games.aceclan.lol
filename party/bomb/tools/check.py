"""ACE Bomb Squad rules check. Runs in a few seconds, no server or browser:

    python party/bomb/tools/check.py

Checks:
  1. Gear Train and Cipher Wheel: over 3,000 random manuals + bombs, an Expert working only from the printed
     manual page (what the page shows) and the casing (what the Defuser reads out) gets the same answer as the game.
  2. A whole bomb of every level can be defused by playing the answers, and a wrong answer is a strike that
     the debrief puts on the right module.
  3. What each player is sent: the Defuser never gets the manual or answers, the Experts never get the bomb.
  4. Split manual: every page is dealt to exactly one Expert, each Expert only gets their own pages, and the
     pages are dealt again when the Defuser changes or someone joins.
  5. The Experts' notepad: notes that match the casing give the right yes/no for every casing rule in the manual,
     and blank notes say "don't know".
  6. Squad records keep the best defuses per level, most time left first.
"""
import os
import random
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.path.insert(0, os.path.join(ROOT, "server"))
os.environ["ACE_BOMB_RECORDS"] = os.path.join(tempfile.mkdtemp(), "bomb_records.json")   # never the real file

from games import bomb as B                                # noqa: E402

FAILS = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room: players (all here), state, who leads."""
    def __init__(self, n):
        self.players = {f"p{i}": {"name": f"P{i}", "sids": {"x"}, "bot": False, "role": "player", "team": None}
                        for i in range(n)}
        self.state = None

    def is_host(self, pid):
        return pid == "p0"


def new_game(n=3, **opts):
    g = B.Bomb()
    room = Room(n)
    s = room.state = g.new_state({"level": "standard", "rounds": "1", **opts})
    s["seats"] = list(room.players)
    s["started"] = True
    g.begin(room, s)
    return g, room, s


# ---- 1. Independent Expert solvers, working only from the printed page ---------------------------------
def page_cond(text, e):
    """Work out a casing rule from its printed words, as an Expert would (no peeking at the game's rule data)."""
    last = int(e["stamp"][-1])
    if text == "the last digit of the stamp is odd":
        return last % 2 == 1
    if text == "the last digit of the stamp is even":
        return last % 2 == 0
    if text == "the stamp has a vowel in it":
        return any(ch in "AEIOU" for ch in e["stamp"])
    if text == "the bomb has no power cells":
        return e["cells"] == 0
    if text.startswith("the bomb has ") and text.endswith(" or more power cells"):
        return e["cells"] >= int(text.split()[3])
    if text.startswith("there's a ") and text.endswith(" sticker on the casing"):
        return text.split()[2] in e["stickers"]
    if text == "the bomb has an antenna":
        return e["antenna"]
    if text == "the bomb has no antenna":
        return not e["antenna"]
    if text.startswith("the casing is "):
        return e["casing"] == text.split()[-1]
    raise ValueError(text)


def expert_gears(page, pub, e):
    row = next(r for r in page["rows"] if r[0] == pub["lamp"])
    target, way = row[1], row[2]
    if page_cond(page["flip"], e):
        way = "CCW" if way == "CW" else "CW"
    speed = target * pub["teeth"][-1] / pub["teeth"][0]       # motor speed = target x last teeth / first teeth
    last = 1 if way == "CW" else -1
    return {"spd": speed, "dir": last if len(pub["teeth"]) % 2 else -last}


def expert_cipher(page, pub, e):
    key = dict(page["keys"])[e["casing"]]
    shift = int(e["stamp"][-1]) + key
    step = shift if page_cond(page["flip"], e) else -shift  # count back, or forward when the flip is true
    abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    word = "".join(abc[(abc.index(ch) + step) % 26] for ch in pub["code"])
    return word if word in page["words"] else None


def part1():
    print("1. Gear Train + Cipher Wheel, worked from the printed page")
    bad_g = bad_c = 0
    speeds = set()
    for n in range(3000):
        rng = random.Random(n)
        m = B.new_manual(rng.randrange(10 ** 9))
        pages = B.manual_pages(m)
        e = B.new_casing(rng)
        g = B.build_module("gears", m, e, rng)
        if expert_gears(pages["gears"], g["pub"], e) != g["sol"]:
            bad_g += 1
        speeds.add(g["sol"]["spd"])
        c = B.build_module("cipher", m, e, rng)
        if expert_cipher(pages["cipher"], c["pub"], e) != c["sol"]:
            bad_c += 1
    check(bad_g == 0, f"Gear Train: 0 mismatches over 3,000 (got {bad_g})")
    check(len(speeds) >= 8, f"Gear Train answers use {len(speeds)} different motor speeds")
    check(bad_c == 0, f"Cipher Wheel: 0 mismatches over 3,000 (got {bad_c})")
    check(all(B.gear_combos(t) for t in B.GEAR_TARGETS), "every Gear Train target speed has answers")


# ---- 2. Play a whole bomb with the answers -----------------------------------------------------------------
def answer_moves(mod):
    """The moves that solve a module, from its answer."""
    k, pub, sol = mod["type"], mod["pub"], mod["sol"]
    if k == "cables":
        return [{"op": "cut", "k": sol}]
    if k == "runes":
        return [{"op": "press", "k": x} for x in sol]
    if k in ("word", "math"):
        return [{"op": "enter", "code": sol}]
    if k == "switches":
        return [{"op": "flip", "k": b} for b in range(5) if (pub["pos"] ^ sol) >> b & 1] + [{"op": "set"}]
    if k == "radio":
        d = 1 if sol > pub["at"] else -1
        return [{"op": "tune", "d": d}] * abs(sol - pub["at"]) + [{"op": "tx"}]
    if k == "valve":
        return [{"op": "turn", "d": 1 if sol > 0 else -1}] * abs(sol) + [{"op": "seal"}]
    if k == "stars":
        return [{"op": "press", "k": sol}]
    if k == "patch":
        return [{"op": "link", "a": a, "b": r} for a, r in enumerate(sol)] + [{"op": "set"}]
    if k == "fuses":
        return [{"op": "pull", "k": x} for x in sol] + [{"op": "set"}]
    if k == "dial":
        out, at = [], pub["at"]
        for want in sol:
            while at != want:
                d = max(-5, min(5, ((want - at + 20) % 40) - 20)) or 1
                out.append({"op": "turn", "d": d})
                at = (at + d) % 40
            out.append({"op": "click"})
        return out
    if k == "gears":
        d = 1 if sol["spd"] > pub["spd"] else -1
        return [{"op": "speed", "d": d}] * abs(sol["spd"] - pub["spd"]) + [{"op": "dir", "d": sol["dir"]}, {"op": "engage"}]
    if k == "cipher":
        return [{"op": "set", "w": w, "l": ch} for w, ch in enumerate(sol)] + [{"op": "open"}]
    raise ValueError(k)


def wrong_move(mod):
    k, sol = mod["type"], mod["sol"]
    if k == "gears":
        return [{"op": "dir", "d": -sol["dir"]}, {"op": "speed", "d": 0}, {"op": "engage"}]
    if k == "cipher":
        return [{"op": "set", "w": 0, "l": "Q" if sol[0] != "Q" else "R"}, {"op": "open"}]
    return None


def part2():
    print("2. Whole bombs, played with the answers")
    for level in B.LEVELS:
        for trial in range(40):
            g, room, s = new_game(3, level=level)
            g._arm(s, time.time())
            d = s["defuser"]
            for i, mod in enumerate(list(s["bomb"]["mods"])):
                for mv in answer_moves(mod):
                    err = g.play(room, s, d, "mod", {"i": i, **mv})
                    if err:
                        check(False, f"{level}: {mod['type']} move {mv} refused: {err}")
                        return
            if s["phase"] != "result" or not s["history"][-1]["ok"]:
                check(False, f"{level}: bomb not defused after every answer (phase {s['phase']})")
                return
            h = s["history"][-1]
            if h["strikes"] or any(x["strikes"] for x in h["breakdown"]) or any(x["solved"] and x["at"] is None for x in h["breakdown"] if x["type"] != "vent"):
                check(False, f"{level}: debrief wrong after a clean defuse: {h['breakdown']}")
                return
    check(True, "every level defuses with the answers, 0 strikes, every module timed (160 bombs)")

    hit = {"gears": 0, "cipher": 0}
    for trial in range(200):
        g, room, s = new_game(3, level="expert")
        g._arm(s, time.time())
        mods = s["bomb"]["mods"]
        for i, mod in enumerate(mods):
            moves = wrong_move(mod)
            if not moves or s["phase"] != "live":
                continue
            for mv in moves:
                g.play(room, s, s["defuser"], "mod", {"i": i, **mv})
            if mod["strikes"] == 1 and not mod["solved"]:
                hit[mod["type"]] += 1
    check(hit["gears"] > 0 and hit["cipher"] > 0, f"wrong Gear Train / Cipher Wheel answers strike, on the right module ({hit})")

    g, room, s = new_game(3, level="hard")
    g._arm(s, time.time())
    v = s["bomb"]["vent"]
    v.update(on=True, alarm={"lamp": "red", "reading": 50, "sol": "vent"}, until=time.time() + 30)
    g.play(room, s, s["defuser"], "mod", {"vent": "hold"})
    check(v["strikes"] == 1 and s["bomb"]["strikes"] == 1, "a wrong vent answer is put on the vent in the debrief")


# ---- 3. Who sees what ------------------------------------------------------------------------------------------
def part3():
    print("3. What each player is sent")
    g, room, s = new_game(4, level="expert")
    g._arm(s, time.time())
    d = s["defuser"]
    dv = g.game_view(room, s, d)
    check("manual" not in dv and "notes" not in dv and "checks" not in dv, "the Defuser gets no manual, notes or checks")
    sols = repr([m["sol"] for m in s["bomb"]["mods"]])
    check("'sol'" not in repr(dv.get("bomb")), "the Defuser's bomb carries no answers")
    ex = next(p for p in s["seats"] if p != d)
    ev = g.game_view(room, s, ex)
    check("bomb" not in ev and "manual" in ev, "an Expert gets the manual and no bomb")
    check(sols not in repr(ev), "an Expert's view holds no answers")
    g.play(room, s, d, "mod", {"i": 0, "op": "look"})
    check(g.game_view(room, s, ex).get("touch") == s["bomb"]["mods"][0]["type"], "the Defuser looking at a module lights its tab")
    check(g.play(room, s, d, "note", {"k": "cells", "v": 2}) is not None, "the Defuser can't write in the Experts' notepad")


# ---- 4. Split manual -----------------------------------------------------------------------------------------
def part4():
    print("4. Split manual")
    for n in (3, 4, 6, 10):
        g, room, s = new_game(n, level="expert", manual="split")
        held = s["held"]
        dealt = sorted(p for pages in held.values() for p in pages)
        want = sorted(g._pages_in_play(s))
        ok = dealt == want and s["defuser"] not in held and len(held) == n - 1
        sizes = sorted(len(v) for v in held.values())
        check(ok and sizes[-1] - sizes[0] <= 1, f"{n} players: every page dealt once, evenly, none to the Defuser {sizes}")
    g, room, s = new_game(4, level="standard", manual="split")
    ex = next(p for p in s["seats"] if p != s["defuser"])
    v = g.game_view(room, s, ex)
    check(set(v["manual"]) == set(s["held"][ex]) and v["split"] and set(v["holders"]) == set(g._pages_in_play(s)),
          "an Expert sees only their own pages, and who holds the rest")
    old = s["defuser"]
    g.skip(room, s)
    check(old in s["held"] and s["defuser"] not in s["held"], "after Skip the old Defuser gets pages and the new one gives theirs up")
    room.players["p9"] = {"name": "P9", "sids": {"x"}, "bot": False, "role": "player", "team": None}
    g.joined(room, s, "p9")
    check("p9" in s["held"], "someone joining mid-bomb is dealt pages")
    g, room, s = new_game(2, level="standard", manual="split")
    check(not s["held"], "with one Expert the manual isn't split")
    g, room, s = new_game(4, level="standard")
    check(not s["held"], "the whole manual for everyone by default")


# ---- 5. Notepad ------------------------------------------------------------------------------------------------
def part5():
    print("5. Experts' notepad")
    bad = unknown = 0
    for n in range(500):
        rng = random.Random(n)
        m = B.new_manual(rng.randrange(10 ** 9))
        e = B.new_casing(rng)
        notes = {"stamp": e["stamp"], "cells": e["cells"], "stickers": list(e["stickers"]), "antenna": e["antenna"],
                 "casing": e["casing"]}
        for c in B.manual_conds(m):
            if B.note_true(c, notes) != B.edge_true(c, e):
                bad += 1
            if B.note_true(c, B.blank_notes()) is not None:
                unknown += 1
    check(bad == 0, f"right notes give the right answer for every casing rule ({bad} wrong)")
    check(unknown == 0, f"blank notes always say don't know ({unknown} guessed)")
    g, room, s = new_game(3)
    ex = next(p for p in s["seats"] if p != s["defuser"])
    g.play(room, s, ex, "note", {"k": "stamp", "v": "ab-12c9"})
    g.play(room, s, ex, "note", {"k": "stickers", "v": ["red", "pink"]})
    check(s["notes"]["stamp"] == "AB12C9" and s["notes"]["stickers"] == ["red"], "notes are cleaned (stamp letters, real sticker colours)")
    check(g.play(room, s, ex, "note", {"k": "cells", "v": 9}) is not None, "a silly power cell count is refused")
    pages_text = repr(s["pages"])
    missing = [t for t in g.game_view(room, s, ex)["checks"] if t not in pages_text]
    check(not missing, "every checked rule's words are on a manual page (so the page can show the tick)")


# ---- 6. Records ------------------------------------------------------------------------------------------------
def part6():
    print("6. Squad records")
    B.RECORDS = os.path.join(tempfile.mkdtemp(), "bomb_records.json")     # a clean board (part 2 filled the first)
    for k, left in enumerate([40.0, 120.5, 12.0, 99.0, 150.0, 5.0, 60.0]):
        B.add_record("hard", {"left": left, "strikes": 0, "names": [f"P{k}"], "day": "2026-12-29", "edition": 1000})
    rows = B.load_records()["hard"]
    check([r["left"] for r in rows] == [150.0, 120.5, 99.0, 60.0, 40.0], "keeps the best five, most time left first")
    check(B.add_record("hard", {"left": 1.0, "strikes": 2, "names": ["x"], "day": "d", "edition": 1}) is None, "a slow defuse doesn't make the board")
    check(B.add_record("hard", {"left": 151.0, "strikes": 0, "names": ["y"], "day": "d", "edition": 1}) == 1, "a new best is number 1")


def main():
    for part in (part1, part2, part3, part4, part5, part6):
        part()
    print()
    print("All good." if not FAILS else f"{len(FAILS)} FAILED")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
