"""Rules test for ACE Winging It (server/games/wingit.py). Runs in a second or two, no server or browser needed:

    python server/playtest/wingit_rules.py

Checks:
  1. party/wingit/slides.txt reads: every section has enough lines for a long night, charts and quotes parse,
     every title template has exactly one ___.
  2. Prep: a title template can be swapped once (the fill is cleared), not twice.
  3. The crowd meter per slide: averages line up with the slide marks; the review names a favourite slide.
  4. Free play: talks go past 8 slides, Wrap up needs 3 slides, then the closing slide comes and ends the talk;
     nobody scores and there are no awards.
  5. A whole scored game (bots + two "people" on a fake clock) finishes with points, writer credit and highlights.
Bots also play whole games through preflight.py; this file checks the rules those games can't prove by finishing.
"""
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

from games import wingit as wi                             # noqa: E402

FAILS = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Clock:
    """Stands in for the time module inside wingit.py, so a whole game runs in a moment."""
    def __init__(self):
        self.now = 1_000_000.0

    def time(self):
        return self.now


class Room:
    """Just enough of server.py's Room: players (some bots), state, who leads."""
    def __init__(self, n, bots=()):
        self.players = {f"p{i}": {"name": f"P{i}", "sids": {"x"} if i not in bots else set(), "bot": i in bots,
                                  "role": "player", "team": None} for i in range(n)}
        self.state = None
        self._standing_in = None

    def is_host(self, pid):
        return pid == "p0"


def new_game(n=4, bots=(), **opts):
    g = wi.WingingIt()
    room = Room(n, bots)
    s = room.state = g.new_state({"talks": "1", **opts})
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    return g, room, s


def to_talk(g, room, s, clock):
    """Prep with everyone's titles filled, then the first title picked: the talk is on."""
    g._advance(room, s, clock.now)                       # ready -> prep
    for pid in s["entries"]:
        g.play(room, s, pid, "fill_for_me", {})
    g._advance(room, s, clock.now)                       # prep -> pick
    t = s["talk"]
    g.play(room, s, t["presenter"], "title", {"i": 0})
    g._advance(room, s, clock.now)                       # pick -> talk
    return s["talk"]


def main():
    clock = Clock()
    wi.time = clock                                       # the rules read time.time() through this

    print("1. Slides file")
    bank = wi.load_bank()
    want = {"title": 100, "blank": 50, "fill": 60, "line": 110, "chart": 55, "close": 45, "comment": 40,
            "award": 40, "quote": 40, "twist": 30}
    for k, n in want.items():
        check(len(bank[k]) >= n, f"[{k}] has {len(bank[k])} lines (want {n}+ so a long night doesn't repeat)")
    for k in bank:
        texts = [x if isinstance(x, str) else repr(x) for x in bank[k]]
        check(len(set(texts)) == len(texts), f"[{k}] has no line twice")
    check(all(b.count("___") == 1 for b in bank["blank"]), "every title template has exactly one ___")

    print("2. Swapping a title template")
    g, room, s = new_game()
    g._advance(room, s, clock.now)                       # ready -> prep
    e = s["entries"]["p1"]
    g.play(room, s, "p1", "fill", {"fills": ["ducks", "", ""]})
    before = e["blanks"][0]
    err = g.play(room, s, "p1", "swap", {"i": 0})
    check(err is None and e["blanks"][0] != before, "a template swaps for a different one")
    check(e["fills"][0] == "", "and its fill is cleared")
    check(len(set(e["blanks"])) == wi.BLANKS, "the three templates are still all different")
    check(g.play(room, s, "p1", "swap", {"i": 0}) is not None, "the same one can't be swapped twice")
    check(g.play(room, s, "p1", "swap", {"i": 1}) is None, "but another one can")
    check(g.play(room, s, "p1", "swap", {"i": 7}) is not None, "a made-up row number is refused")

    print("3. Crowd meter per slide")
    t = {"deck": [{}, {}, {}], "graph": [50, 50, 80, 90, 100, 20, 30], "marks": [0, 2, 5]}
    per = wi.WingingIt._per_slide(t)
    check(per == [50.0, 90.0, 25.0], f"averages follow the slide marks ({per})")
    t = {"deck": [{}, {}], "graph": [60], "marks": [0, 1]}
    check(wi.WingingIt._per_slide(t) == [60.0, None], "a slide gone before a sample has no average")

    print("4. Free play")
    g, room, s = new_game(mode="free", twist="on")
    t = to_talk(g, room, s, clock)
    pres = t["presenter"]
    check(g.play(room, s, pres, "wrap", {}) is not None, "Wrap up needs a few slides first")
    for _ in range(9):
        clock.now += 2
        g.tick(room, clock.now)
        g.play(room, s, pres, "next", {})
    check(len(t["deck"]) == 10 and s["phase"] == "talk", "a free talk keeps going past 8 slides")
    check([d["k"] for d in t["deck"]][wi.FREE_TWIST_AT] == "twist", "plot twist on: slide 6 is the twist")
    check(g.play(room, s, pres, "wrap", {}) is None and g._slot(s) == "close", "Wrap up makes the next slide the closing")
    check(all(o["k"] == "close" for o in t["offer"]), "and the assistant now picks from two closings")
    g.play(room, s, pres, "next", {})
    check(t["deck"][-1]["k"] == "close" and g._slot(s) is None, "the closing slide goes up")
    g.play(room, s, pres, "next", {})
    check(s["phase"] in ("comment", "review"), "moving on from it ends the talk")
    check(all(v == 0 for v in s["scores"].values()), "nobody scores in free play")
    other = g.play(room, s, pres, "wrap", {})
    check(other is not None, "Wrap up is refused once the talk is over")
    g, room, s = new_game()
    t = to_talk(g, room, s, clock)
    check(g.play(room, s, t["presenter"], "wrap", {}) is not None, "Wrap up is refused in a scored game")

    print("5. A whole scored game on a fake clock")
    random.seed(7)
    g, room, s = new_game(n=5, bots=(2, 3, 4))
    g._advance(room, s, clock.now)
    for pid in ("p0", "p1"):                              # the two "people" write real titles
        g.play(room, s, pid, "fill", {"fills": ["Pigeons", "Tax", "Soup"]})
    steps = 0
    while not s["over"] and steps < 20000:
        steps += 1
        clock.now += 0.5
        t = s.get("talk")
        ph = s["phase"]
        # the people act like bots would: pick, line up, next, vote, comment, award
        for pid in ("p0", "p1"):
            if ph == "prep" and s["entries"].get(pid) and not s["entries"][pid]["safe"] and steps % 40 == 0:
                g.play(room, s, pid, "fill_for_me", {})
            elif ph == "pick" and t["presenter"] == pid and not t["title"]:
                g.play(room, s, pid, "title", {"i": 1})
            elif ph == "talk" and t["presenter"] == pid and steps % 8 == 0:
                g.play(room, s, pid, "next", {})
            elif ph == "talk" and t["assistant"] == pid and t["queued"] is None and t["offer"]:
                g.play(room, s, pid, "queue", {"i": 0})
            elif ph == "talk" and pid in g._voters(room, s):
                g.vote(room, s, pid, True, clock.now)
            elif ph == "comment" and pid in g._voters(room, s) and pid not in t["comments"]:
                g.play(room, s, pid, "comment", {"text": "Bring back slide four."})
            elif ph == "awards" and s["awards"].get(pid) and not s["awards"][pid]["to"]:
                to = next(x["presenter"] for x in s["talks"] if x["presenter"] != pid)
                g.play(room, s, pid, "award", {"name": "Best Pointing", "to": to})
        g.tick(room, clock.now)
    check(s["over"], f"the game finished ({steps} steps, {s.get('result')})")
    check(len(s["talks"]) == 2, f"both people gave a talk ({len(s['talks'])})")
    check(all(len(x["slides"]) == len(x["deck"]) for x in s["talks"]), "every talk has a meter average per slide")
    check(any(x.get("best") is not None for x in s["talks"]), "the review names a crowd favourite slide")
    people_titles = [x for x in s["talks"] if x.get("by")]
    check(bool(people_titles), "a title a person wrote got picked and credited")
    labels = [h["label"] for h in s["highlights"]]
    check("Crowd favourite" in labels and "Biggest fan" in labels, f"end-of-game highlights ({', '.join(labels)})")
    check(all(h["who"] in room.players for h in s["highlights"]), "every highlight names someone in the room")
    view = g.game_view(room, s, "p0")
    check(len(view.get("highlights", [])) == len(s["highlights"]) and all(h.get("name") for h in view["highlights"]),
          "the end screen gets the highlights with names")
    check(s["winners"] and sum(s["scores"].values()) > 0, "and somebody wins on points")

    print()
    if FAILS:
        print(f"{len(FAILS)} check(s) failed.")
        sys.exit(1)
    print("All Winging It rules checks passed.")


if __name__ == "__main__":
    main()
