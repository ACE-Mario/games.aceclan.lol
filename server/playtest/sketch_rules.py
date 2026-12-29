"""Rules test for Sketch & Guess (server/games/sketch.py). Runs in about a second, no server or browser needed:

    python server/playtest/sketch_rules.py

Checks:
  1. Guess matching: "a cat", "cats", "CAT!" count; "catapult" doesn't; one letter off is "close".
  2. The word picker offers an easy, a medium and a hard word when it can, and never repeats a word in one game.
  3. Hard words score more than easy ones (TIER_BONUS) for the guesser and the drawer.
  4. Letter hints: the drawer's button and the automatic ones share one cap, and two letters always stay hidden.
  5. A drawer who draws nothing for IDLE_SECONDS loses the turn; one who draws doesn't.
  6. The word memory: drawn words are remembered, words drawn lately go to the back of the next game's pile, and
     a word's real guess rate sets its difficulty once enough people have seen it.
  7. A whole game finishes with awards, and the reveal shows who got it with their time.
The word memory goes to a throwaway file (ACE_SKETCH_WORDS), never server/saved/.
"""
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs
TMP = tempfile.mkdtemp(prefix="ace-sketch-")
os.environ["ACE_SKETCH_WORDS"] = os.path.join(TMP, "sketch_words.json")

from games import sketch as sk                              # noqa: E402

FAILS = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room for the rules: connected players, state, who leads."""
    def __init__(self, n):
        self.players = {f"p{i}": {"name": f"P{i}", "sids": {"x"}, "role": "player"} for i in range(n)}
        self.state = None

    def is_host(self, pid):
        return pid == "p0"


def new_game(n=3, **opts):
    g = sk.Sketch()
    room = Room(n)
    s = room.state = g.new_state({"words": "everyday,hard", "rounds": "1", **opts})
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    return g, room, s


def draw_word(g, room, s, word, tier):
    """Skip the pick: the drawer is drawing `word` of difficulty `tier`, a fresh clock, one line on the paper."""
    s["choices"] = [word]
    g._choose(room, s, 0, time.time())
    s["tier"] = tier
    g.relay(room, g._drawer(s), {"k": "start", "c": "#000000", "w": 6, "x": 10, "y": 10})


def main():
    print("1. Guess matching")
    check(sk.same_word("a cat", "cat") and sk.same_word("Cats", "cat") and sk.same_word("CAT!", "cat"), "a cat / cats / CAT! match cat")
    check(not sk.same_word("catapult", "cat"), "catapult doesn't match cat")
    check(sk.same_word("ice cream", "ice cream") and sk.same_word("icecream", "ice cream"), "spaces don't matter")
    check(sk.one_off("lighthose", "lighthouse"), "one missing letter is close")

    print("2. Word picker")
    g, room, s = new_game(4, rounds="4")
    seen, mixed = [], 0
    for _ in range(12):
        picks = g._pick_words(s)
        tiers = {t for _, t, _ in g._tiers(s, picks)}
        mixed += tiers == {"easy", "medium", "hard"}
        seen += picks
    check(len(seen) == len(set(seen)), f"no word offered twice in 12 picks ({len(seen)} words)")
    check(mixed >= 9, f"easy + medium + hard offered together ({mixed}/12 picks)")

    print("3. Hard words score more")
    scores = {}
    for tier in ("easy", "hard"):
        g, room, s = new_game(3)
        drawer = g._drawer(s)
        draw_word(g, room, s, "lighthouse", tier)
        guesser = next(p for p in s["seats"] if p != drawer)
        g.play(room, s, guesser, "guess", {"text": "lighthouse"})
        g._reveal(room, s, time.time())
        scores[tier] = (s["scores"][guesser], s["scores"][drawer])
    check(scores["hard"][0] > scores["easy"][0] and scores["hard"][1] > scores["easy"][1],
          f"hard beats easy for guesser and drawer {scores}")

    print("4. Letter hints")
    g, room, s = new_game(3)
    drawer = g._drawer(s)
    draw_word(g, room, s, "lighthouse", "easy")                  # 10 letters, "2" style: cap round(3.4) = 3
    given = sum(g.play(room, s, drawer, "hint", {}) is None for _ in range(6))
    check(given == 3, f"drawer's button stops at the cap (gave {given})")
    s["asked"] -= s["limit"] * 0.9
    g._hint_letters(s, time.time())
    check(len(s["shown"]) == 3, "automatic hints don't go past the cap either")
    check(g.play(room, s, "p2" if drawer != "p2" else "p1", "hint", {}) is not None, "only the drawer can give a hint")
    g, room, s = new_game(3, hints="0")
    draw_word(g, room, s, "lighthouse", "easy")
    s["asked"] -= s["limit"] * 0.9
    g._hint_letters(s, time.time())
    check(not s["shown"], "No letter hints: none come by themselves")
    g, room, s = new_game(3, hints="lots")
    draw_word(g, room, s, "cat", "easy")
    for _ in range(5):
        g.play(room, s, g._drawer(s), "hint", {})
    check(len(s["shown"]) <= 1, "a short word keeps two letters hidden")

    print("5. Idle drawer")
    g, room, s = new_game(3)
    s["choices"] = ["kite"]
    g._choose(room, s, 0, time.time())
    s["asked"] -= sk.IDLE_SECONDS + 1
    g.tick(room, time.time())
    check(s["phase"] == "reveal", "nothing drawn: the turn ends")
    g, room, s = new_game(3)
    draw_word(g, room, s, "kite", "easy")
    s["asked"] -= sk.IDLE_SECONDS + 1
    g.tick(room, time.time())
    check(s["phase"] == "draw", "something drawn: the drawer keeps going")
    g._reveal(room, s, time.time())                            # kite goes in the word memory (it was drawn)

    print("6. Word memory")
    check(sk.drawn_lately("kite"), "a drawn word is remembered as drawn lately")
    check(not sk.drawn_lately("castle"), "an undrawn word isn't")
    g, room, s = new_game(3)
    check(s["pool"][-1] == "kite" or "kite" not in s["pool"][:-5], "the next game puts kite at the back of the pile")
    for _ in range(sk.RATE_AFTER):
        sk.remember_word("umbrella", 1, 0)
    check(sk.word_info("umbrella")[0] == "hard", "nobody ever gets it: hard, whatever its length")
    for _ in range(sk.RATE_AFTER):
        sk.remember_word("procrastination", 1, 1)
    check(sk.word_info("procrastination", True)[0] == "easy", "everyone gets it: easy, even from Hard mode")
    sk._words_cache = None                                     # read it back from disk
    check(sk.word_info("umbrella")[0] == "hard", "the memory survives a restart")

    print("7. A whole game")
    g, room, s = new_game(3)
    guard = 0
    while not s["over"] and guard < 50:
        guard += 1
        drawer = g._drawer(s)
        if s["phase"] == "choose":
            g.play(room, s, drawer, "choose", {"choice": 2})
            g.relay(room, drawer, {"k": "start", "c": "#000000", "w": 6, "x": 10, "y": 10})
            for p in s["seats"]:
                if p != drawer:
                    g.play(room, s, p, "guess", {"text": s["word"]})
            view = g.game_view(room, s, s["seats"][0])
            g.tick(room, time.time())                          # everyone got it: reveal
            view = g.game_view(room, s, s["seats"][0])
            if s["phase"] == "reveal":
                check(len(view["got"]) == 2 and all(r["secs"] is not None for r in view["got"]),
                      f"reveal lists who got it with times ({drawer} drew {s['word']})")
            s["until"] = 0
        g.tick(room, time.time())
    check(s["over"], "the game finishes")
    keys = {a["key"] for a in g.game_view(room, s, "p0")["awards"]}
    check({"fast", "sharp", "artist"} <= keys, f"awards handed out: {sorted(keys)}")

    print(f"\n{len(FAILS)} failed" if FAILS else "\nall ok")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
